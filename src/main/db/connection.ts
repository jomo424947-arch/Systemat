/**
 * مدير اتصال وتكوين قاعدة بيانات SQLite (Better-SQLite3) مع عزل فيزيائي كامل لكل متجر (Multi-Tenant Isolation)
 * - يوفر اتصالاً آمناً وسريعاً مضبوطاً بـ WAL Mode و Foreign Keys و Synchronous FULL
 * - يعزل بيانات كل عميل/متجر في ملف مستقل `stores/systemat_<tenantId>.db` لمنع اختلاط البيانات نهائياً
 * - يدعم الترحيل الآمن من `systemat.db` السابق وقواعد الاختبارات (In-Memory)
 */

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { runMigrations, MigrationResult } from './migrator';
import { authService } from '../services/auth.service';

export interface DatabaseConnectionOptions {
  filename?: string;
  verbose?: boolean;
  migrationsDir?: string;
  autoMigrate?: boolean;
}

interface ActiveTenantRegistry {
  activeTenantId: string | null;
  unlinked?: boolean;
  updatedAt: string;
}

let dbInstance: Database.Database | null = null;
let currentDbPath: string | null = null;

/**
 * المجلد الأساسي لتخزين قواعد بيانات المنصة محلياً
 */
export function getBaseDataDirectory(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function' && app.isReady?.()) {
      return app.getPath('userData');
    }
    if (app && typeof app.getPath === 'function') {
      try {
        return app.getPath('userData');
      } catch {
        // fallback below
      }
    }
  } catch {
    // بيئة Node أو الاختبارات
  }
  return process.cwd();
}

export function sanitizeTenantDbKey(tenantId: string): string {
  return tenantId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'default';
}

export function getActiveTenantRegistryPath(): string {
  return path.join(getBaseDataDirectory(), 'active-tenant.json');
}

export function readActiveTenantRegistry(): ActiveTenantRegistry | null {
  try {
    const regPath = getActiveTenantRegistryPath();
    if (!fs.existsSync(regPath)) return null;
    const raw = fs.readFileSync(regPath, 'utf-8');
    return JSON.parse(raw) as ActiveTenantRegistry;
  } catch {
    return null;
  }
}

function writeActiveTenantRegistry(reg: ActiveTenantRegistry): void {
  const regPath = getActiveTenantRegistryPath();
  const dir = path.dirname(regPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(regPath, JSON.stringify(reg, null, 2), 'utf-8');
}

export function getTenantDatabasePath(tenantId: string): string {
  const safeKey = sanitizeTenantDbKey(tenantId);
  return path.join(getBaseDataDirectory(), 'stores', `systemat_${safeKey}.db`);
}

/**
 * الحصول على المسار الفعلي لقاعدة البيانات النشطة حالياً
 */
export function getDefaultDatabasePath(): string {
  const baseDir = getBaseDataDirectory();
  const reg = readActiveTenantRegistry();

  if (reg?.unlinked) {
    return path.join(baseDir, 'stores', 'systemat_uninitialized.db');
  }

  if (reg?.activeTenantId) {
    return getTenantDatabasePath(reg.activeTenantId);
  }

  return path.join(baseDir, 'systemat.db');
}

/**
 * فتح اتصال قاعدة البيانات مع ضبط الـ PRAGMAs الأساسية للأداء والنزاهة المالية
 */
export function getDatabase(options?: DatabaseConnectionOptions): Database.Database {
  const requestedPath = options?.filename || getDefaultDatabasePath();

  if (dbInstance && (!options?.filename || currentDbPath === requestedPath)) {
    return dbInstance;
  }

  if (dbInstance && options?.filename && currentDbPath !== requestedPath) {
    closeDatabase();
  }

  if (requestedPath !== ':memory:') {
    const dir = path.dirname(requestedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  dbInstance = new Database(requestedPath, {
    verbose: options?.verbose ? console.log : undefined,
  });
  currentDbPath = requestedPath;

  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('foreign_keys = ON');
  dbInstance.pragma('synchronous = FULL');
  dbInstance.pragma('busy_timeout = 15000');
  dbInstance.pragma('wal_autocheckpoint = 1000');
  dbInstance.pragma('cache_size = -64000');
  dbInstance.pragma('temp_store = MEMORY');

  return dbInstance;
}

/**
 * التبديل الآمن والمعزول فيزيائياً إلى قاعدة بيانات خاصة بمتجر محدد
 * - إذا كانت قاعدة `systemat.db` القديمة تخص نفس المتجر بالضبط ولم تُنقل بعد، ينقلها بأمان عبر VACUUM INTO
 * - إذا كان متجراً جديداً أو مختلفاً، يفتح ملفاً معزولاً نظيفاً 100% تحت `stores/systemat_<tenantId>.db`
 */
export function switchToTenantDatabase(tenantId: string): Database.Database {
  const cleanId = tenantId.trim();
  if (!cleanId) {
    throw new Error('معرف المتجر مطلوب لفتح قاعدة البيانات المعزولة');
  }

  const targetPath = getTenantDatabasePath(cleanId);
  const legacyPath = path.join(getBaseDataDirectory(), 'systemat.db');

  // إذا كنا متصلين بالفعل بنفس ملف المتجر المعزول
  if (dbInstance && currentDbPath === targetPath) {
    writeActiveTenantRegistry({
      activeTenantId: cleanId,
      unlinked: false,
      updatedAt: new Date().toISOString(),
    });
    return dbInstance;
  }

  // فحص ما إذا كانت القاعدة الموروثة systemat.db تخص نفس المتجر الحالي لترقيتها دون فقد بياناته
  if (!fs.existsSync(targetPath) && fs.existsSync(legacyPath)) {
    try {
      const checkDb = dbInstance && currentDbPath === legacyPath ? dbInstance : new Database(legacyPath, { readonly: true });
      let legacyTenantId = '';
      try {
        const row = checkDb
          .prepare("SELECT value FROM sync_state WHERE key = 'tenant_id'")
          .get() as { value: string } | undefined;
        legacyTenantId = (row?.value || '').trim();
      } catch {
        // ignore if table missing
      }

      if (legacyTenantId && legacyTenantId === cleanId) {
        const targetDir = path.dirname(targetPath);
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }
        checkDb.exec(`VACUUM INTO '${targetPath.replace(/'/g, "''")}'`);
      }

      if (checkDb !== dbInstance) {
        checkDb.close();
      }
    } catch {
      // في حال فشل القراءة، يُنشأ ملف المتجر الجديد نظيفاً
    }
  }

  closeDatabase();

  writeActiveTenantRegistry({
    activeTenantId: cleanId,
    unlinked: false,
    updatedAt: new Date().toISOString(),
  });

  const db = getDatabase({ filename: targetPath });
  runMigrations(db);
  return db;
}

/**
 * إلغاء ربط المتجر النشط على هذا الجهاز والتحول إلى قاعدة مبدئية فارغة ونظيفة
 * (دون حذف ملف المتجر السابق من مجلد stores حتى لا تضيع بياناته إن عاد لتسجيل الدخول)
 */
export function unlinkActiveTenantDatabase(): Database.Database {
  closeDatabase();

  const uninitPath = path.join(getBaseDataDirectory(), 'stores', 'systemat_uninitialized.db');
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${uninitPath}${suffix}`;
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
  }

  writeActiveTenantRegistry({
    activeTenantId: null,
    unlinked: true,
    updatedAt: new Date().toISOString(),
  });

  const db = getDatabase({ filename: uninitPath });
  runMigrations(db);
  return db;
}

/**
 * الحذف الفيزيائي الفوري لقاعدة بيانات متجر محظور/محذوف من الجهاز (Remote Ban/Delete Wipe)
 * يحذف ملف SQLite الخاص بالمتجر مع ملفات WAL/SHM والنسخ المحلية، ويعيد الجهاز لحالة نظيفة تماماً
 */
export function purgeTenantDatabasePermanently(tenantId?: string | null): Database.Database {
  const baseDir = getBaseDataDirectory();
  const prevDbPath = currentDbPath;
  closeDatabase();

  const removeSqliteSet = (filePath: string) => {
    for (const suffix of ['', '-wal', '-shm']) {
      const p = `${filePath}${suffix}`;
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore if already removed
        }
      }
    }
  };

  if (tenantId && tenantId.trim()) {
    removeSqliteSet(getTenantDatabasePath(tenantId.trim()));
  }
  if (prevDbPath && prevDbPath !== ':memory:') {
    removeSqliteSet(prevDbPath);
  }

  // حذف قاعدة systemat.db الموروثة إن كانت لا تزال موجودة
  removeSqliteSet(path.join(baseDir, 'systemat.db'));

  // تنظيف النسخ الاحتياطية المحلية لعدم السماح باسترجاع حساب محظور أو محذوف
  for (const backupDir of [path.join(baseDir, 'stores', 'backups'), path.join(baseDir, 'backups')]) {
    if (fs.existsSync(backupDir)) {
      try {
        fs.rmSync(backupDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }

  const uninitPath = path.join(baseDir, 'stores', 'systemat_uninitialized.db');
  removeSqliteSet(uninitPath);

  writeActiveTenantRegistry({
    activeTenantId: null,
    unlinked: true,
    updatedAt: new Date().toISOString(),
  });

  const db = getDatabase({ filename: uninitPath });
  runMigrations(db);
  return db;
}

/**
 * تطهير كامل للبيانات التشغيلية داخل اتصال SQLite واحد (يُستخدم عند حقن DB مخصصة بالذاكرة في الاختبارات لتبديل المتجر)
 */
export function wipeOperationalDataInPlace(db: Database.Database): void {
  db.pragma('foreign_keys = OFF');
  try {
    const wipeTx = db.transaction(() => {
      db.exec(`
        DROP TRIGGER IF EXISTS trg_movement_no_delete;
        DROP TRIGGER IF EXISTS trg_prevent_sale_delete;
        DROP TRIGGER IF EXISTS trg_audit_log_no_delete;
      `);

      const tablesToClear = [
        'sync_dirty_rows',
        'sync_outbox',
        'repair_parts',
        'repair_status_logs',
        'repair_orders',
        'device_serials',
        'wallet_transactions',
        'used_phone_purchases',
        'stock_count_items',
        'stock_counts',
        'product_price_history',
        'promotion_items',
        'promotions',
        'return_items',
        'returns',
        'purchase_return_items',
        'purchase_returns',
        'supplier_payments',
        'purchase_items',
        'purchases',
        'customer_payments',
        'sale_payments',
        'sale_items',
        'sales',
        'held_sales',
        'cash_movements',
        'expenses',
        'shifts',
        'stock_movements',
        'batches',
        'product_barcodes',
        'product_variants',
        'products',
        'customers',
        'suppliers',
        'categories',
        'brands',
        'users',
        'audit_log',
      ];

      for (const tbl of tablesToClear) {
        try {
          db.prepare(`DELETE FROM ${tbl}`).run();
        } catch {
          // ignore if optional table missing
        }
      }

      db.prepare('UPDATE counters SET value = 0').run();
      db.prepare('DELETE FROM sync_state').run();
      db.prepare(`
        INSERT INTO sync_state (key, value, updated_at) VALUES
          ('is_hydrating', '0', datetime('now')),
          ('tenant_id', '', datetime('now')),
          ('business_type', 'mobile_shop', datetime('now')),
          ('last_pulled_at', '1970-01-01T00:00:00.000Z', datetime('now')),
          ('last_pushed_at', '', datetime('now'))
      `).run();

      db.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_movement_no_delete
        BEFORE DELETE ON stock_movements
        BEGIN
            SELECT RAISE(ABORT, 'stock_movements is append-only');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_prevent_sale_delete
        BEFORE DELETE ON sales
        BEGIN
            SELECT RAISE(ABORT, 'فواتير البيع غير قابلة للحذف نهائياً');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_audit_log_no_delete
        BEFORE DELETE ON audit_log
        BEGIN
            SELECT RAISE(ABORT, 'audit_log is append-only');
        END;
      `);
    });
    wipeTx();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

/**
 * تهيئة قاعدة البيانات بالكامل (فتح الاتصال + تطبيق الترحيلات + ترقية المسار لملف معزول إن وُجد tenant_id سابق)
 */
export function initializeDatabase(options?: DatabaseConnectionOptions): {
  db: Database.Database;
  migrationResult: MigrationResult;
} {
  let db = getDatabase(options);

  let migrationResult = runMigrations(db, {
    migrationsDir: options?.migrationsDir,
  });

  // ترقية تلقائية للتثبيتات السابقة التي كانت على systemat.db إلى ملف معزول باسم المتجر
  if (!options?.filename) {
    try {
      const reg = readActiveTenantRegistry();
      if (!reg) {
        const row = db
          .prepare("SELECT value FROM sync_state WHERE key = 'tenant_id'")
          .get() as { value: string } | undefined;
        const existingTenantId = (row?.value || '').trim();
        if (existingTenantId) {
          db = switchToTenantDatabase(existingTenantId);
          migrationResult = runMigrations(db, {
            migrationsDir: options?.migrationsDir,
          });
        }
      }
    } catch {
      // المتابعة بأمان
    }
  }

  try {
    const isInit = db
      .prepare("SELECT value FROM settings WHERE key = 'system_initialized'")
      .get() as { value: string } | undefined;
    if (isInit && isInit.value === '1') {
      if (authService && typeof authService.seedDefaultOwnerIfNone === 'function') {
        authService.seedDefaultOwnerIfNone();
      }
    }
  } catch (err) {
    console.error('تنبيه أثناء التحقق من الحسابات الإدارية:', err);
  }

  return {
    db,
    migrationResult,
  };
}

/**
 * إغلاق اتصال قاعدة البيانات الحالي وتحرير الذاكرة
 */
export function closeDatabase(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } finally {
      dbInstance = null;
      currentDbPath = null;
    }
  }
}
