/**
 * اختبارات الجزء الأول لمنصة سيستمات (Systemat Phase 1 Tests)
 * تغطي:
 * 1. ترحيل قاعدة البيانات 014 بدون أخطاء + أعمدة المزامنة وجداول الطابور
 * 2. تسجيل متجر جديد بنشاط موبايلات أو صيدلية بيطرية وتخصيص بياناته الافتراضية
 * 3. التتبع الذري التلقائي للتغييرات (sync_dirty_rows -> sync_outbox) وحل المفاتيح الأجنبية لـ UUID
 * 4. سحب البيانات السحابية على جهاز جديد فارغ (Pull Hydration) بدون ازدواجية رصيد المخزون
 * 5. إصلاحات قيود قاعدة البيانات و FEFO عند تكرار الصنف بالسلة
 */

import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import { runMigrations } from '../../src/main/db/migrator';
import { SyncEngineService } from '../../src/main/sync/sync-engine.service';
import { applyCloudRowToLocal, serializeLocalRowForCloud, SYNC_SCHEMA_MAP } from '../../src/main/sync/sync-schema-map';
import { TenantAuthService } from '../../src/main/services/tenant-auth.service';
import { SalesService } from '../../src/main/services/sales.service';
import { ProductsService } from '../../src/main/services/products.service';
import { resetCloudClient } from '../../src/main/cloud/supabase-client';

function createFreshDb(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  runMigrations(db);
  return db;
}

describe('Systemat Phase 1: Unified DB, Offline/Online Sync & Multi-System Registration', () => {
  let db: Database.Database;

  beforeEach(() => {
    process.env.SYSTEMAT_DISABLE_CLOUD = '1';
    resetCloudClient();
    db = createFreshDb();
  });

  afterEach(() => {
    delete process.env.SYSTEMAT_DISABLE_CLOUD;
    resetCloudClient();
    db.close();
  });

  test('تطبيق الترحيل 014 ينشئ جداول المزامنة وأعمدة الـ UUID بدون أخطاء', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    const names = tables.map((t) => t.name);

    expect(names).toContain('sync_state');
    expect(names).toContain('sync_dirty_rows');
    expect(names).toContain('sync_outbox');

    // التأكد من وجود عمود uuid و metadata في batches و products
    const batchCols = (db.pragma('table_info(batches)') as { name: string }[]).map((c) => c.name);
    expect(batchCols).toContain('uuid');
    expect(batchCols).toContain('metadata');
    expect(batchCols).toContain('updated_at');
    expect(batchCols).toContain('deleted_at');

    const prodCols = (db.pragma('table_info(products)') as { name: string }[]).map((c) => c.name);
    expect(prodCols).toContain('metadata');
    expect(prodCols).toContain('deleted_at');
  });

  test('تسجيل متجر جديد بنشاط صيدلية بيطرية يزرع التصنيفات البيطرية فقط وينشئ المالك', async () => {
    const syncEngine = new SyncEngineService(db);
    const tenantAuth = new TenantAuthService(db, syncEngine);

    const res = await tenantAuth.registerStore({
      ownerName: 'د. أحمد البيطري',
      email: 'dr.ahmed@vetclinic.com',
      password: 'StrongPassword2026',
      pin: '4321',
      storeName: 'صيدلية الرحمة البيطرية',
      storePhone: '01099887766',
      businessType: 'vet_pharmacy',
      language: 'ar',
      theme: 'light',
    });

    expect(res.success).toBe(true);
    expect(res.tenant?.business_type).toBe('vet_pharmacy');
    expect(res.tenant?.enabled_modules).toContain('expiry_fefo');
    expect(res.tenant?.enabled_modules).not.toContain('repairs');
    expect(res.user?.role).toBe('owner');

    const cats = db.prepare('SELECT uuid, name FROM categories').all() as { uuid: string; name: string }[];
    expect(cats.some((c) => c.uuid.startsWith('cat-vet-'))).toBe(true);
    expect(cats.some((c) => c.uuid.startsWith('cat-phones-'))).toBe(false);

    const profile = tenantAuth.getTenantProfile();
    expect(profile?.store_name).toBe('صيدلية الرحمة البيطرية');
    expect(profile?.business_type).toBe('vet_pharmacy');
    expect(profile?.theme).toBe('light');
  });

  test('تسجيل متجر جديد بنشاط محلات موبايلات يفعل وحدة الصيانة وتصنيفات الهواتف', async () => {
    const syncEngine = new SyncEngineService(db);
    const tenantAuth = new TenantAuthService(db, syncEngine);

    const res = await tenantAuth.registerStore({
      ownerName: 'محمد للموبايلات',
      email: 'mohamed@mobileshop.com',
      password: 'StrongPassword2026',
      pin: '2468',
      storeName: 'سنتر النور للموبايلات',
      businessType: 'mobile_shop',
      language: 'en',
      theme: 'dark',
    });

    expect(res.success).toBe(true);
    expect(res.tenant?.business_type).toBe('mobile_shop');
    expect(res.tenant?.enabled_modules).toContain('repairs');
    expect(res.tenant?.enabled_modules).toContain('serials');
    expect(res.tenant?.language).toBe('en');

    const cats = db.prepare('SELECT uuid FROM categories').all() as { uuid: string }[];
    expect(cats.some((c) => c.uuid.startsWith('cat-phones-'))).toBe(true);
    expect(cats.some((c) => c.uuid.startsWith('cat-vet-'))).toBe(false);
  });

  test('التقاط التعديلات المحلية تلقائياً في sync_outbox وحل المفاتيح الأجنبية ومزامنة جهاز ثانٍ بدون ازدواجية مخزون', async () => {
    const tenantId = crypto.randomUUID();
    const syncEngine1 = new SyncEngineService(db);
    syncEngine1.setTenantContext(tenantId, 'vet_pharmacy');

    // إنشاء مالك، منتج، دفعة، وفاتورة بيع كاملة أوفلاين على الجهاز الأول
    db.prepare(`
      INSERT INTO users (uuid, username, display_name, password_hash, role, is_active, created_at)
      VALUES (?, 'vet_owner', 'د. سارة', 'hashed', 'owner', 1, datetime('now'))
    `).run(crypto.randomUUID());

    const productsSvc = new ProductsService(db);
    const created = await productsSvc.createProduct({
      name_ar: 'مضاد حيوي أوكسي تتراسيكلين',
      category_name: 'أدوية ومضادات حيوية بيطرية',
      unit: 'زجاجة',
      variants: [
        {
          name: '100 مل',
          sale_price: 15000,
          cost_price: 9000,
          min_stock: 5,
          initial_stock: 20,
          batch_no: 'VET-B01',
          expiry_date: '2028-12-31',
          barcodes: ['6229991112223'],
        },
      ],
    });

    const variantId = created.variants[0].id;
    const salesSvc = new SalesService(db);

    // اختبار البيع بتكرار نفس الصنف في سطرين للتأكد من عمل reservedByBatch FEFO بنجاح
    const sale = await salesSvc.createSale(
      {
        items: [
          { variant_id: variantId, qty: 3, unit_price: 15000, discount_amount: 0 },
          { variant_id: variantId, qty: 2, unit_price: 15000, discount_amount: 0 },
        ],
        discount_amount: 0,
        payments: [{ method: 'cash', amount: 75000 }],
      },
      1,
      0
    );

    expect(sale.total).toBe(75000);

    // التأكد أن المخزون المتبقي على الجهاز الأول أصبح 15 (20 - 5)
    const batch1 = db.prepare('SELECT qty_remaining FROM batches WHERE variant_id = ?').get(variantId) as {
      qty_remaining: number;
    };
    expect(batch1.qty_remaining).toBe(15);

    // تحويل التغييرات إلى sync_outbox
    const flushed = syncEngine1.flushDirtyRowsToOutbox();
    expect(flushed).toBeGreaterThan(0);

    const outboxOps = db
      .prepare("SELECT table_name, record_uuid, payload FROM sync_outbox WHERE status = 'pending' ORDER BY id ASC")
      .all() as Array<{ table_name: string; record_uuid: string; payload: string }>;

    expect(outboxOps.some((o) => o.table_name === 'products')).toBe(true);
    expect(outboxOps.some((o) => o.table_name === 'sales')).toBe(true);
    expect(outboxOps.some((o) => o.table_name === 'stock_movements')).toBe(true);

    // محاكاة سحب هذه البيانات السحابية على جهاز كمبيوتر ثانٍ فارغ تماماً
    const db2 = createFreshDb();
    try {
      const syncEngine2 = new SyncEngineService(db2);
      syncEngine2.setTenantContext(tenantId, 'vet_pharmacy');

      // إعادة بناء جميع الصفوف المسجلة في الجهاز الأول كأنها قادمة من systemat_sync_pull
      const orderedTables = [
        'store_users',
        'categories',
        'brands',
        'products',
        'product_variants',
        'product_barcodes',
        'batches',
        'shifts',
        'sales',
        'sale_items',
        'sale_payments',
        'stock_movements',
      ] as const;

      db2.transaction(() => {
        syncEngine2.setSyncState('is_hydrating', '1', db2);
        try {
          for (const tbl of orderedTables) {
            const desc = SYNC_SCHEMA_MAP[tbl];
            const srcRows = db.prepare(`SELECT * FROM ${desc.localTable}`).all() as Record<string, any>[];
            for (const src of srcRows) {
              const { recordUuid, payload } = serializeLocalRowForCloud(db, desc, src, tenantId);
              applyCloudRowToLocal(db2, tbl, {
                id: recordUuid,
                updated_at: new Date().toISOString(),
                ...payload,
              });
            }
          }
        } finally {
          syncEngine2.setSyncState('is_hydrating', '0', db2);
        }
      })();

      // التحقق القاطع: المخزون على الجهاز الثاني يساوي 15 بالضبط (لم يحدث Double-Count من trg_movement_apply!)
      const batch2 = db2.prepare('SELECT qty_remaining FROM batches WHERE batch_no = ?').get('VET-B01') as {
        qty_remaining: number;
      };
      expect(batch2.qty_remaining).toBe(15);

      // التحقق أن الفاتورة وصلت بالكامل
      const sale2 = db2.prepare('SELECT invoice_no, total FROM sales WHERE invoice_no = ?').get(sale.invoice_no) as {
        invoice_no: string;
        total: number;
      };
      expect(sale2.total).toBe(75000);

      // التحقق أن سحب المزامنة لم يلوّث sync_dirty_rows على الجهاز الثاني (لا يوجد Ping-Pong!)
      const dirtyOnDevice2 = (db2.prepare('SELECT COUNT(*) as c FROM sync_dirty_rows').get() as { c: number }).c;
      expect(dirtyOnDevice2).toBe(0);
    } finally {
      db2.close();
    }
  });
});
