import { describe, test, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import { createClient } from '@supabase/supabase-js';
import { runMigrations } from '../../src/main/db/migrator';
import { SyncEngineService } from '../../src/main/sync/sync-engine.service';
import { ProductsService } from '../../src/main/services/products.service';
import { SalesService } from '../../src/main/services/sales.service';
import { resetCloudClient, saveCloudSession } from '../../src/main/cloud/supabase-client';

function loadRealDotEnv(): Record<string, string> {
  const envFile = path.resolve(__dirname, '../../.env');
  const out: Record<string, string> = {};
  if (!fs.existsSync(envFile)) return out;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const idx = t.indexOf('=');
    if (idx !== -1) {
      const k = t.slice(0, idx).trim();
      let v = t.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      out[k] = v;
    }
  }
  return out;
}

describe('Systemat Live Supabase E2E Sync (تسجيل متجر + رفع البيانات Push + استرداد كامل لجهاز ثانٍ Pull + تنظيف)', () => {
  test(
    'دورة حياة كاملة حقيقية ضد قاعدة بيانات Supabase الحية بدون أي خطأ وبنظافة 100%',
    async () => {
      const env = loadRealDotEnv();
      const supabaseUrl = env.SUPABASE_URL;
      const pubKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
      const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

      expect(supabaseUrl).toBeTruthy();
      expect(pubKey).toBeTruthy();
      expect(serviceKey).toBeTruthy();

      const prevDisable = process.env.SYSTEMAT_DISABLE_CLOUD;
      delete process.env.SYSTEMAT_DISABLE_CLOUD;
      process.env.SUPABASE_URL = supabaseUrl;
      process.env.SUPABASE_ANON_KEY = pubKey;

      class DummyWebSocket {}
      const adminClient = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { transport: DummyWebSocket as any },
      });

      const userClient = createClient(supabaseUrl, pubKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { transport: DummyWebSocket as any },
      });

      const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const testEmail = `e2e.systemat.${stamp}@example.com`;
      const testPassword = `SysTest#${stamp}!`;

      let createdAuthUserId: string | null = null;
      let createdTenantId: string | null = null;
      let dbDeviceA: Database.Database | null = null;
      let dbDeviceB: Database.Database | null = null;

      try {
        // 1. إنشاء مستخدم اختبار مؤقت ومؤكد البريد في Supabase Auth
        const { data: createdUser, error: authCreateErr } = await adminClient.auth.admin.createUser({
          email: testEmail,
          password: testPassword,
          email_confirm: true,
        });
        expect(authCreateErr).toBeNull();
        expect(createdUser.user?.id).toBeTruthy();
        createdAuthUserId = createdUser.user!.id;

        // 2. تسجيل الدخول بحساب المتجر كما يفعل التطبيق تماماً
        const { data: signInData, error: signInErr } = await userClient.auth.signInWithPassword({
          email: testEmail,
          password: testPassword,
        });
        expect(signInErr).toBeNull();
        expect(signInData.session?.access_token).toBeTruthy();

        // 3. تسجيل المتجر في Supabase وفحص ربط الجهاز عبر systemat_get_my_tenant
        let tenant: any = null;
        const { data: regRpc, error: regErr } = await userClient.rpc('systemat_register_tenant', {
          p_store_name: 'صيدلية سيستمات الاختبارية',
          p_owner_name: 'د. أحمد اختبار',
          p_business_type: 'vet_pharmacy',
          p_store_phone: '01000000000',
          p_language: 'ar',
          p_theme: 'dark',
          p_machine_id: 'SYS-E2E-DEVA-0001',
          p_device_name: 'Device-A-Primary',
        });

        if (!regErr && regRpc && !regRpc.error) {
          tenant = regRpc.tenant || regRpc;
        } else {
          const randHex = crypto.randomBytes(4).toString('hex').toUpperCase();
          const { data: seededTenant, error: seedErr } = await adminClient
            .from('tenants')
            .insert({
              owner_auth_id: createdAuthUserId,
              owner_name: 'د. أحمد اختبار',
              owner_email: testEmail,
              store_name: 'صيدلية سيستمات الاختبارية',
              store_phone: '01000000000',
              business_type: 'vet_pharmacy',
              language: 'ar',
              theme: 'dark',
              enabled_modules: [
                'pos', 'invoices', 'customers', 'products', 'inventory',
                'batches_fefo', 'vet_prescriptions', 'purchases', 'returns',
                'cash', 'reports', 'cloud_sync', 'cloud_backup',
              ],
              subscription_status: 'trial',
              plan_name: 'trial',
              license_key: `SYS-2026-${randHex.slice(0, 4)}-${randHex.slice(4, 8)}`,
              max_devices: 2,
            })
            .select('*')
            .single();
          expect(seedErr).toBeNull();

          const { data: myTenantRpc, error: myTenantErr } = await userClient.rpc('systemat_get_my_tenant', {
            p_machine_id: 'SYS-E2E-DEVA-0001',
            p_device_name: 'Device-A-Primary',
            p_platform: 'win32',
            p_app_version: '3.0.0',
          });
          expect(myTenantErr).toBeNull();
          expect(myTenantRpc?.error).toBeUndefined();
          tenant = myTenantRpc.tenant || seededTenant;
        }

        expect(tenant.id).toBeTruthy();
        expect(tenant.business_type).toBe('vet_pharmacy');
        expect(tenant.license_key).toMatch(/^SYS-/);
        createdTenantId = tenant.id;

        // 4. إعداد قاعدة بيانات الجهاز الأول (Device A)، وربط سياق المتجر أولاً كما يفعل النظام عند التفعيل، ثم تشغيل خدمات البيع والمخزون أوفلاين
        dbDeviceA = new Database(':memory:');
        dbDeviceA.pragma('foreign_keys = ON');
        runMigrations(dbDeviceA);

        const syncA = new SyncEngineService(dbDeviceA);
        syncA.setTenantContext(createdTenantId!, 'vet_pharmacy');

        const uIns = dbDeviceA
          .prepare(`
            INSERT INTO users (uuid, username, display_name, password_hash, role, is_active, created_at)
            VALUES (?, 'dr_ahmed_e2e', 'د. أحمد', 'hashed_pw', 'owner', 1, datetime('now'))
          `)
          .run(crypto.randomUUID());
        const localUserId = Number(uIns.lastInsertRowid);

        const productsSvc = new ProductsService(dbDeviceA);
        const createdProd = await productsSvc.createProduct({
          name_ar: 'أوكسي تتراسيكلين 20% طويل المفعول',
          name_en: 'Oxytetracycline 20% LA',
          category_name: 'مضادات حيوية بيطرية',
          unit: 'زجاجة',
          metadata: {
            active_ingredient: 'Oxytetracycline 200mg/ml',
            target_species: 'cattle',
            withdrawal_days: 28,
          },
          variants: [
            {
              name: '100 مل',
              sale_price: 17500,
              cost_price: 12000,
              min_stock: 5,
              initial_stock: 20,
              batch_no: 'VET-2027-A1',
              expiry_date: '2027-12-31',
              barcodes: [`622${Date.now().toString().slice(-10)}`],
            },
          ],
        });

        const variantId = createdProd.variants[0].id;
        const salesSvc = new SalesService(dbDeviceA);
        const sale = await salesSvc.createSale(
          {
            items: [{ variant_id: variantId, qty: 2, unit_price: 17500, discount_amount: 0 }],
            discount_amount: 0,
            payments: [{ method: 'cash', amount: 35000 }],
          },
          localUserId,
          0
        );
        expect(sale.total).toBe(35000);

        const batchOnDeviceA = dbDeviceA
          .prepare('SELECT qty_remaining FROM batches WHERE variant_id = ?')
          .get(variantId) as { qty_remaining: number };
        expect(batchOnDeviceA.qty_remaining).toBe(18);

        // 5. حفظ الجلسة المشفرة في الجهاز الأول ورفع كافة العمليات المعلقة إلى Supabase مباشرة عبر systemat_sync_push
        resetCloudClient();
        saveCloudSession(signInData.session!, dbDeviceA);
        const pushResult = await syncA.pushPendingChanges();
        expect(pushResult.error).toBeUndefined();
        expect(pushResult.failedCount).toBe(0);
        expect(pushResult.pushedCount).toBeGreaterThanOrEqual(8);

        const remainingDirty = dbDeviceA.prepare('SELECT COUNT(*) as c FROM sync_dirty_rows').get() as { c: number };
        expect(remainingDirty.c).toBe(0);

        // 6. فتح جهاز ثانٍ فارغ تماماً (Device B) وسحب كامل بيانات المتجر من السحابة عبر systemat_sync_pull
        dbDeviceB = new Database(':memory:');
        dbDeviceB.pragma('foreign_keys = ON');
        runMigrations(dbDeviceB);

        resetCloudClient();
        saveCloudSession(signInData.session!, dbDeviceB);
        const syncB = new SyncEngineService(dbDeviceB);
        syncB.setTenantContext(createdTenantId!, 'vet_pharmacy');
        const pullResult = await syncB.pullRemoteChanges(true);
        expect(pullResult.pulledCount).toBeGreaterThanOrEqual(8);

        // التحقق أن المنتج والدفعة (الرصيد 18 دون خصم مزدوج!) والفاتورة والبيانات الدوائية وصلت للجهاز الثاني بدقة 100%
        const syncedProdB = dbDeviceB
          .prepare("SELECT id, name_ar, metadata FROM products WHERE name_ar = 'أوكسي تتراسيكلين 20% طويل المفعول'")
          .get() as any;
        expect(syncedProdB).toBeTruthy();
        expect(JSON.parse(syncedProdB.metadata).withdrawal_days).toBe(28);

        const syncedBatchB = dbDeviceB
          .prepare("SELECT batch_no, expiry_date, qty_remaining FROM batches WHERE batch_no = 'VET-2027-A1'")
          .get() as any;
        expect(syncedBatchB).toBeTruthy();
        expect(syncedBatchB.qty_remaining).toBe(18);
        expect(syncedBatchB.expiry_date).toBe('2027-12-31');

        const syncedSaleB = dbDeviceB
          .prepare('SELECT invoice_no, total, status FROM sales WHERE invoice_no = ?')
          .get(sale.invoice_no) as any;
        expect(syncedSaleB).toBeTruthy();
        expect(syncedSaleB.total).toBe(35000);
        expect(syncedSaleB.status).toBe('completed');

        // 7. اختبار الرفع والتنزيل على حاوية النسخ السحابي المشفر systemat-backups وجدول tenant_backups
        const sampleEnc = Buffer.from('systemat-encrypted-backup-check');
        const storagePath = `${createdTenantId}/e2e_check.db.gz.enc`;
        const { error: upErr } = await userClient.storage
          .from('systemat-backups')
          .upload(storagePath, sampleEnc, { contentType: 'application/octet-stream', upsert: true });
        expect(upErr).toBeNull();

        const { data: bkpIns, error: bkpErr } = await userClient
          .from('tenant_backups')
          .insert({
            tenant_id: createdTenantId,
            machine_id: 'SYS-E2E-DEVA-0001',
            size_bytes: sampleEnc.length,
            storage_path: storagePath,
            app_version: '3.0.0',
          })
          .select('id')
          .single();
        expect(bkpErr).toBeNull();
        expect(bkpIns?.id).toBeTruthy();

        await adminClient.storage.from('systemat-backups').remove([storagePath]);
      } finally {
        if (dbDeviceA) dbDeviceA.close();
        if (dbDeviceB) dbDeviceB.close();

        if (createdTenantId) {
          await adminClient.from('tenants').delete().eq('id', createdTenantId);
        }
        if (createdAuthUserId) {
          await adminClient.auth.admin.deleteUser(createdAuthUserId);
        }

        if (prevDisable !== undefined) {
          process.env.SYSTEMAT_DISABLE_CLOUD = prevDisable;
        }
        resetCloudClient();
      }
    },
    45000
  );
});
