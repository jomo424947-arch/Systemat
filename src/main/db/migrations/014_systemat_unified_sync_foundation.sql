-- ============================================================================
-- Migration 014: Systemat Unified Platform & Offline-First Sync Foundation
-- إعادة هيكلة قاعدة البيانات المحلية لتصبح أساساً موحداً لمنصة «سيستمات — Systemat»
-- - إضافة أعمدة المزامنة (uuid, updated_at, deleted_at, metadata) لجميع الجداول
-- - إنشاء جداول المزامنة الذرية (sync_state, sync_dirty_rows, sync_outbox)
-- - جعل مشغل المخزون (trg_movement_apply) آمناً ضد التكرار أثناء سحب المزامنة (is_hydrating)
-- - إنشاء مشغلات تتبع التعديلات التلقائية (Dirty Row Trackers)
-- - تنظيف بقايا القوالب القديمة وإضافة إعدادات سيستمات الأساسية
-- ============================================================================

-- 1. جداول حالة وطابور المزامنة ثنائية الاتجاه
CREATE TABLE IF NOT EXISTS sync_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO sync_state (key, value, updated_at) VALUES
    ('is_hydrating', '0', datetime('now')),
    ('tenant_id', '', datetime('now')),
    ('business_type', 'mobile_shop', datetime('now')),
    ('last_pulled_at', '1970-01-01T00:00:00.000Z', datetime('now')),
    ('last_pushed_at', '', datetime('now'));

CREATE TABLE IF NOT EXISTS sync_dirty_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT NOT NULL,
    row_id INTEGER NOT NULL,
    operation TEXT NOT NULL DEFAULT 'upsert' CHECK (operation IN ('upsert', 'delete')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (table_name, row_id)
);

CREATE TABLE IF NOT EXISTS sync_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    op_id TEXT NOT NULL UNIQUE,
    tenant_id TEXT NOT NULL,
    table_name TEXT NOT NULL,
    record_uuid TEXT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_flight', 'synced', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sync_outbox_status ON sync_outbox(status, id);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_table ON sync_outbox(table_name, record_uuid);

-- 2. إضافة أعمدة المزامنة والبيانات المرنة (metadata) لكافة الجداول المحلية
ALTER TABLE users ADD COLUMN updated_at TEXT;
ALTER TABLE users ADD COLUMN deleted_at TEXT;

ALTER TABLE categories ADD COLUMN updated_at TEXT;
ALTER TABLE categories ADD COLUMN deleted_at TEXT;

ALTER TABLE brands ADD COLUMN updated_at TEXT;
ALTER TABLE brands ADD COLUMN deleted_at TEXT;

ALTER TABLE customers ADD COLUMN metadata TEXT DEFAULT '{}';
ALTER TABLE customers ADD COLUMN updated_at TEXT;
ALTER TABLE customers ADD COLUMN deleted_at TEXT;

ALTER TABLE suppliers ADD COLUMN updated_at TEXT;
ALTER TABLE suppliers ADD COLUMN deleted_at TEXT;

ALTER TABLE products ADD COLUMN metadata TEXT DEFAULT '{}';
ALTER TABLE products ADD COLUMN deleted_at TEXT;

ALTER TABLE product_variants ADD COLUMN deleted_at TEXT;

ALTER TABLE product_barcodes ADD COLUMN uuid TEXT;
ALTER TABLE product_barcodes ADD COLUMN updated_at TEXT;
ALTER TABLE product_barcodes ADD COLUMN deleted_at TEXT;

ALTER TABLE batches ADD COLUMN uuid TEXT;
ALTER TABLE batches ADD COLUMN metadata TEXT DEFAULT '{}';
ALTER TABLE batches ADD COLUMN updated_at TEXT;
ALTER TABLE batches ADD COLUMN deleted_at TEXT;

ALTER TABLE shifts ADD COLUMN updated_at TEXT;
ALTER TABLE shifts ADD COLUMN deleted_at TEXT;

ALTER TABLE sales ADD COLUMN metadata TEXT DEFAULT '{}';
ALTER TABLE sales ADD COLUMN updated_at TEXT;
ALTER TABLE sales ADD COLUMN deleted_at TEXT;

ALTER TABLE sale_items ADD COLUMN uuid TEXT;
ALTER TABLE sale_items ADD COLUMN updated_at TEXT;
ALTER TABLE sale_items ADD COLUMN deleted_at TEXT;

ALTER TABLE sale_payments ADD COLUMN uuid TEXT;
ALTER TABLE sale_payments ADD COLUMN updated_at TEXT;
ALTER TABLE sale_payments ADD COLUMN deleted_at TEXT;

ALTER TABLE stock_movements ADD COLUMN uuid TEXT;
ALTER TABLE stock_movements ADD COLUMN updated_at TEXT;
ALTER TABLE stock_movements ADD COLUMN deleted_at TEXT;

ALTER TABLE purchases ADD COLUMN updated_at TEXT;
ALTER TABLE purchases ADD COLUMN deleted_at TEXT;

ALTER TABLE purchase_items ADD COLUMN uuid TEXT;
ALTER TABLE purchase_items ADD COLUMN updated_at TEXT;
ALTER TABLE purchase_items ADD COLUMN deleted_at TEXT;

ALTER TABLE supplier_payments ADD COLUMN updated_at TEXT;
ALTER TABLE supplier_payments ADD COLUMN deleted_at TEXT;

ALTER TABLE purchase_returns ADD COLUMN updated_at TEXT;
ALTER TABLE purchase_returns ADD COLUMN deleted_at TEXT;

ALTER TABLE purchase_return_items ADD COLUMN uuid TEXT;
ALTER TABLE purchase_return_items ADD COLUMN updated_at TEXT;
ALTER TABLE purchase_return_items ADD COLUMN deleted_at TEXT;

ALTER TABLE customer_payments ADD COLUMN updated_at TEXT;
ALTER TABLE customer_payments ADD COLUMN deleted_at TEXT;

ALTER TABLE returns ADD COLUMN updated_at TEXT;
ALTER TABLE returns ADD COLUMN deleted_at TEXT;

ALTER TABLE return_items ADD COLUMN uuid TEXT;
ALTER TABLE return_items ADD COLUMN updated_at TEXT;
ALTER TABLE return_items ADD COLUMN deleted_at TEXT;

ALTER TABLE cash_movements ADD COLUMN uuid TEXT;
ALTER TABLE cash_movements ADD COLUMN updated_at TEXT;
ALTER TABLE cash_movements ADD COLUMN deleted_at TEXT;

ALTER TABLE expenses ADD COLUMN updated_at TEXT;
ALTER TABLE expenses ADD COLUMN deleted_at TEXT;

ALTER TABLE promotions ADD COLUMN deleted_at TEXT;

ALTER TABLE promotion_items ADD COLUMN uuid TEXT;
ALTER TABLE promotion_items ADD COLUMN updated_at TEXT;
ALTER TABLE promotion_items ADD COLUMN deleted_at TEXT;

ALTER TABLE product_price_history ADD COLUMN uuid TEXT;
ALTER TABLE product_price_history ADD COLUMN updated_at TEXT;
ALTER TABLE product_price_history ADD COLUMN deleted_at TEXT;

ALTER TABLE stock_counts ADD COLUMN updated_at TEXT;
ALTER TABLE stock_counts ADD COLUMN deleted_at TEXT;

ALTER TABLE stock_count_items ADD COLUMN uuid TEXT;
ALTER TABLE stock_count_items ADD COLUMN updated_at TEXT;
ALTER TABLE stock_count_items ADD COLUMN deleted_at TEXT;

ALTER TABLE device_serials ADD COLUMN uuid TEXT;
ALTER TABLE device_serials ADD COLUMN updated_at TEXT;
ALTER TABLE device_serials ADD COLUMN deleted_at TEXT;

ALTER TABLE repair_orders ADD COLUMN updated_at TEXT;
ALTER TABLE repair_orders ADD COLUMN deleted_at TEXT;

ALTER TABLE repair_parts ADD COLUMN uuid TEXT;
ALTER TABLE repair_parts ADD COLUMN updated_at TEXT;
ALTER TABLE repair_parts ADD COLUMN deleted_at TEXT;

ALTER TABLE repair_status_logs ADD COLUMN uuid TEXT;
ALTER TABLE repair_status_logs ADD COLUMN updated_at TEXT;
ALTER TABLE repair_status_logs ADD COLUMN deleted_at TEXT;

ALTER TABLE wallet_transactions ADD COLUMN uuid TEXT;
ALTER TABLE wallet_transactions ADD COLUMN updated_at TEXT;
ALTER TABLE wallet_transactions ADD COLUMN deleted_at TEXT;

ALTER TABLE used_phone_purchases ADD COLUMN updated_at TEXT;
ALTER TABLE used_phone_purchases ADD COLUMN deleted_at TEXT;

ALTER TABLE audit_log ADD COLUMN uuid TEXT;
ALTER TABLE audit_log ADD COLUMN updated_at TEXT;
ALTER TABLE audit_log ADD COLUMN deleted_at TEXT;

-- 3. تعبئة الـ UUID للسجلات الموجودة في الجداول القابلة للتحديث وإنشاء فهارس فريدة للـ UUID
UPDATE product_barcodes SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE batches SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE sale_items SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE sale_payments SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE purchase_items SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE purchase_return_items SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE return_items SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE cash_movements SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE promotion_items SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE product_price_history SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE stock_count_items SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE device_serials SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE repair_parts SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE repair_status_logs SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;
UPDATE wallet_transactions SET uuid = lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-a'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))) WHERE uuid IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_barcodes_uuid ON product_barcodes(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_batches_uuid ON batches(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sale_items_uuid ON sale_items(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sale_payments_uuid ON sale_payments(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_uuid ON stock_movements(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_items_uuid ON purchase_items(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_return_items_uuid ON purchase_return_items(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_return_items_uuid ON return_items(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_movements_uuid ON cash_movements(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_promotion_items_uuid ON promotion_items(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_price_history_uuid ON product_price_history(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_count_items_uuid ON stock_count_items(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_device_serials_uuid ON device_serials(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_repair_parts_uuid ON repair_parts(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_repair_status_logs_uuid ON repair_status_logs(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_transactions_uuid ON wallet_transactions(uuid) WHERE uuid IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_log_uuid ON audit_log(uuid) WHERE uuid IS NOT NULL;

-- 4. فهارس الأداء المفقودة (مدمجة من تحسينات VETRA)
CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_return_items_return ON return_items(return_id);
CREATE INDEX IF NOT EXISTS idx_return_items_sale_item ON return_items(sale_item_id);
CREATE INDEX IF NOT EXISTS idx_purchase_return_items_return ON purchase_return_items(return_id);
CREATE INDEX IF NOT EXISTS idx_purchase_return_items_item ON purchase_return_items(purchase_item_id);
CREATE INDEX IF NOT EXISTS idx_shifts_user_status ON shifts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_cash_movements_created ON cash_movements(created_at);
CREATE INDEX IF NOT EXISTS idx_cash_movements_type ON cash_movements(type);
CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at);
CREATE INDEX IF NOT EXISTS idx_returns_created ON returns(created_at);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_created ON supplier_payments(created_at);
CREATE INDEX IF NOT EXISTS idx_promotion_items_product ON promotion_items(product_id);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON batches(expiry_date);

-- 5. تحديث مشغل المخزون ليكون آمناً تماماً أثناء سحب المزامنة (Hydration-Safe)
DROP TRIGGER IF EXISTS trg_movement_apply;
CREATE TRIGGER trg_movement_apply
AFTER INSERT ON stock_movements
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
BEGIN
    UPDATE batches
    SET qty_remaining = qty_remaining + NEW.qty,
        updated_at = datetime('now')
    WHERE id = NEW.batch_id;
END;

-- 6. مشغلات تتبع التعديلات التلقائية للطابور المحلي (تعمل فقط عندما يكون هناك tenant_id مربوط وليس أثناء السحب)
CREATE TRIGGER IF NOT EXISTS trg_sync_users_ins AFTER INSERT ON users
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('store_users', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_users_upd AFTER UPDATE ON users
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('store_users', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_categories_ins AFTER INSERT ON categories
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('categories', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_categories_upd AFTER UPDATE ON categories
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('categories', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_brands_ins AFTER INSERT ON brands
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('brands', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_brands_upd AFTER UPDATE ON brands
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('brands', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_customers_ins AFTER INSERT ON customers
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('customers', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_customers_upd AFTER UPDATE ON customers
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('customers', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_suppliers_ins AFTER INSERT ON suppliers
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('suppliers', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_suppliers_upd AFTER UPDATE ON suppliers
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('suppliers', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_products_ins AFTER INSERT ON products
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('products', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_products_upd AFTER UPDATE ON products
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('products', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_product_variants_ins AFTER INSERT ON product_variants
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('product_variants', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_product_variants_upd AFTER UPDATE ON product_variants
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('product_variants', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_product_barcodes_ins AFTER INSERT ON product_barcodes
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('product_barcodes', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_product_barcodes_upd AFTER UPDATE ON product_barcodes
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('product_barcodes', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_batches_ins AFTER INSERT ON batches
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('batches', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_batches_upd AFTER UPDATE ON batches
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('batches', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_shifts_ins AFTER INSERT ON shifts
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('shifts', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_shifts_upd AFTER UPDATE ON shifts
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('shifts', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_sales_ins AFTER INSERT ON sales
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('sales', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_sales_upd AFTER UPDATE ON sales
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('sales', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_sale_items_ins AFTER INSERT ON sale_items
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('sale_items', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_sale_payments_ins AFTER INSERT ON sale_payments
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('sale_payments', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_stock_movements_ins AFTER INSERT ON stock_movements
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('stock_movements', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_purchases_ins AFTER INSERT ON purchases
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('purchases', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_purchases_upd AFTER UPDATE ON purchases
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('purchases', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_purchase_items_ins AFTER INSERT ON purchase_items
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('purchase_items', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_supplier_payments_ins AFTER INSERT ON supplier_payments
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('supplier_payments', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_purchase_returns_ins AFTER INSERT ON purchase_returns
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('purchase_returns', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_purchase_return_items_ins AFTER INSERT ON purchase_return_items
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('purchase_return_items', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_customer_payments_ins AFTER INSERT ON customer_payments
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('customer_payments', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_returns_ins AFTER INSERT ON returns
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('returns', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_return_items_ins AFTER INSERT ON return_items
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('return_items', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_cash_movements_ins AFTER INSERT ON cash_movements
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('cash_movements', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_expenses_ins AFTER INSERT ON expenses
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('expenses', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_promotions_ins AFTER INSERT ON promotions
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('promotions', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_promotions_upd AFTER UPDATE ON promotions
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('promotions', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_promotion_items_ins AFTER INSERT ON promotion_items
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('promotion_items', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_price_history_ins AFTER INSERT ON product_price_history
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('product_price_history', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_stock_counts_ins AFTER INSERT ON stock_counts
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('stock_counts', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_stock_counts_upd AFTER UPDATE ON stock_counts
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('stock_counts', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_stock_count_items_ins AFTER INSERT ON stock_count_items
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('stock_count_items', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_device_serials_ins AFTER INSERT ON device_serials
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('device_serials', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_device_serials_upd AFTER UPDATE ON device_serials
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('device_serials', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_repair_orders_ins AFTER INSERT ON repair_orders
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('repair_orders', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_repair_orders_upd AFTER UPDATE ON repair_orders
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('repair_orders', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_repair_parts_ins AFTER INSERT ON repair_parts
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('repair_parts', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_repair_status_logs_ins AFTER INSERT ON repair_status_logs
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('repair_status_logs', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_wallet_tx_ins AFTER INSERT ON wallet_transactions
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('wallet_transactions', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_used_phones_ins AFTER INSERT ON used_phone_purchases
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('used_phone_purchases', NEW.id, 'upsert', datetime('now')); END;

CREATE TRIGGER IF NOT EXISTS trg_sync_audit_log_ins AFTER INSERT ON audit_log
WHEN COALESCE((SELECT value FROM sync_state WHERE key = 'is_hydrating'), '0') <> '1'
 AND COALESCE((SELECT value FROM sync_state WHERE key = 'tenant_id'), '') <> ''
BEGIN INSERT OR REPLACE INTO sync_dirty_rows (table_name, row_id, operation, created_at) VALUES ('audit_log', NEW.id, 'upsert', datetime('now')); END;

-- 7. تنظيف الإعدادات الموروثة وإضافة إعدادات منصة سيستمات الأساسية
DELETE FROM settings WHERE key IN ('allow_opened_cosmetics_return');

INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
    ('system_brand', 'Systemat', datetime('now')),
    ('business_type', 'mobile_shop', datetime('now')),
    ('language', 'ar', datetime('now')),
    ('theme', 'dark', datetime('now')),
    ('sync_enabled', '1', datetime('now'));
