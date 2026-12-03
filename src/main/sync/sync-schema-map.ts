/**
 * خريطة الربط والتحويل بين جداول SQLite المحلية وجداول Supabase السحابية
 * تضمن تحويل المفاتيح الأجنبية (Integer ID <-> Global UUID)، وتطبيع التواريخ والـ Booleans والـ JSON
 * دون أي تضارب أو كسر قيود في PostgreSQL أو SQLite
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { SYNC_TABLES_ORDERED, SyncTableName } from '../../shared/types/systemat.types';

export interface FkMapping {
  localCol: string;
  cloudCol: string;
  parentLocalTable: string;
}

export interface TableSyncDescriptor {
  cloudTable: SyncTableName;
  localTable: string;
  appendOnly?: boolean;
  /** أعمدة نسخ مباشر (نفس الاسم محلياً وسحابياً) */
  scalarCols: string[];
  /** تحويلات أسماء خاصة { localCol -> cloudCol } */
  renameCols?: Record<string, string>;
  /** أعمدة منطقية (SQLite 0/1 <-> Postgres boolean) */
  boolCols?: string[];
  /** أعمدة JSON (SQLite TEXT <-> Postgres JSONB) */
  jsonCols?: string[];
  /** أعمدة تواريخ ISO (SQLite datetime <-> Postgres TIMESTAMPTZ) */
  tsCols?: string[];
  /** روابط المفاتيح الأجنبية للتحويل بين id محلي و uuid عالمي */
  fks?: FkMapping[];
}

/**
 * قائمة مفاتيح الإعدادات القابلة للمزامنة السحابية (مع استثناء إعدادات الجهاز المحلي)
 */
export const SYNCED_SETTING_KEYS = new Set<string>([
  'store_name',
  'store_name_en',
  'store_phone',
  'store_whatsapp',
  'store_address',
  'store_logo',
  'receipt_show_logo',
  'tax_number',
  'tax_registration_no',
  'commercial_register_no',
  'tax_rate',
  'currency',
  'currency_symbol',
  'decimal_places',
  'receipt_header',
  'receipt_footer',
  'receipt_width_mm',
  'receipt_copies',
  'receipt_show_tax_no',
  'auto_open_drawer_on_cash_sale',
  'barcode_scan_increase_qty',
  'max_cashier_discount',
  'max_cashier_discount_percent',
  'max_cashier_expense_limit',
  'low_stock_threshold',
  'expiry_alert_days',
  'return_window_days',
  'require_manager_return',
  'allow_open_product_return',
  'dead_stock_days',
  'warranty_default_days',
  'repair_receipt_header',
  'repair_terms',
  'auto_lock_minutes',
  'max_login_attempts',
  'lockout_minutes',
  'backup_retention_days',
  'audit_retention_days',
  'allow_zero_stock_sale',
  'auto_print_receipt',
  'business_type',
  'language',
  'theme',
]);

/**
 * توليد UUIDv4 حتمي صالح 100% لـ PostgreSQL من أي بذرة نصية (للإعدادات أو الجداول Append-Only)
 */
export function deterministicUuid(seed: string): string {
  const hash = crypto.createHash('sha256').update(seed).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    '8' + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join('-');
}

export function isValidUuid(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
  );
}

/**
 * تحويل تواريخ SQLite ('YYYY-MM-DD HH:MM:SS') إلى ISO-8601 UTC صالحة لـ PostgreSQL TIMESTAMPTZ
 */
export function toIsoTimestamp(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;
  if (str.includes('T')) {
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  const normalized = str.includes(' ') ? str.replace(' ', 'T') + 'Z' : str + 'T00:00:00Z';
  const d = new Date(normalized);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export function toSqliteTimestamp(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;
  const d = new Date(str);
  if (isNaN(d.getTime())) return str;
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

export function parseJsonSafe(val: unknown, fallback: Record<string, unknown> | null = {}): unknown {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(String(val));
  } catch {
    return fallback;
  }
}

export const SYNC_SCHEMA_MAP: Record<SyncTableName, TableSyncDescriptor> = {
  store_settings: {
    cloudTable: 'store_settings',
    localTable: 'settings',
    scalarCols: [],
  },
  store_users: {
    cloudTable: 'store_users',
    localTable: 'users',
    scalarCols: ['username', 'display_name', 'password_hash', 'pin_hash', 'role', 'is_active', 'last_login', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    tsCols: ['last_login', 'created_at', 'deleted_at'],
  },
  categories: {
    cloudTable: 'categories',
    localTable: 'categories',
    scalarCols: ['name', 'is_active', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    tsCols: ['created_at', 'deleted_at'],
  },
  brands: {
    cloudTable: 'brands',
    localTable: 'brands',
    scalarCols: ['name', 'is_active', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    tsCols: ['created_at', 'deleted_at'],
  },
  customers: {
    cloudTable: 'customers',
    localTable: 'customers',
    scalarCols: ['name', 'phone', 'credit_limit', 'balance', 'notes', 'metadata', 'is_active', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    jsonCols: ['metadata'],
    tsCols: ['created_at', 'deleted_at'],
  },
  suppliers: {
    cloudTable: 'suppliers',
    localTable: 'suppliers',
    scalarCols: ['name', 'phone', 'address', 'balance', 'is_active', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    tsCols: ['created_at', 'deleted_at'],
  },
  products: {
    cloudTable: 'products',
    localTable: 'products',
    scalarCols: ['name_ar', 'name_en', 'unit', 'image_path', 'metadata', 'is_active', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    jsonCols: ['metadata'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'category_id', cloudCol: 'category_uuid', parentLocalTable: 'categories' },
      { localCol: 'brand_id', cloudCol: 'brand_uuid', parentLocalTable: 'brands' },
    ],
  },
  product_variants: {
    cloudTable: 'product_variants',
    localTable: 'product_variants',
    scalarCols: ['name', 'sku', 'sale_price', 'min_stock', 'is_active', 'deleted_at'],
    boolCols: ['is_active'],
    tsCols: ['deleted_at'],
    fks: [{ localCol: 'product_id', cloudCol: 'product_uuid', parentLocalTable: 'products' }],
  },
  product_barcodes: {
    cloudTable: 'product_barcodes',
    localTable: 'product_barcodes',
    scalarCols: ['barcode', 'is_internal', 'deleted_at'],
    boolCols: ['is_internal'],
    tsCols: ['deleted_at'],
    fks: [{ localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' }],
  },
  batches: {
    cloudTable: 'batches',
    localTable: 'batches',
    scalarCols: ['batch_no', 'expiry_date', 'unit_cost', 'qty_remaining', 'metadata', 'received_at', 'deleted_at'],
    jsonCols: ['metadata'],
    tsCols: ['received_at', 'deleted_at'],
    fks: [{ localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' }],
  },
  shifts: {
    cloudTable: 'shifts',
    localTable: 'shifts',
    scalarCols: ['opening_balance', 'closing_balance', 'expected_balance', 'difference', 'status', 'opened_at', 'closed_at', 'notes', 'deleted_at'],
    tsCols: ['opened_at', 'closed_at', 'deleted_at'],
    fks: [{ localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' }],
  },
  sales: {
    cloudTable: 'sales',
    localTable: 'sales',
    scalarCols: ['seq_no', 'invoice_no', 'subtotal', 'discount_amount', 'tax_amount', 'total', 'status', 'void_reason', 'notes', 'metadata', 'created_at', 'deleted_at'],
    jsonCols: ['metadata'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
      { localCol: 'shift_id', cloudCol: 'shift_uuid', parentLocalTable: 'shifts' },
      { localCol: 'customer_id', cloudCol: 'customer_uuid', parentLocalTable: 'customers' },
    ],
  },
  sale_items: {
    cloudTable: 'sale_items',
    localTable: 'sale_items',
    scalarCols: ['product_name', 'variant_name', 'qty', 'unit_price', 'unit_cost', 'discount_amount', 'line_total', 'deleted_at'],
    tsCols: ['deleted_at'],
    fks: [
      { localCol: 'sale_id', cloudCol: 'sale_uuid', parentLocalTable: 'sales' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'batch_id', cloudCol: 'batch_uuid', parentLocalTable: 'batches' },
    ],
  },
  sale_payments: {
    cloudTable: 'sale_payments',
    localTable: 'sale_payments',
    scalarCols: ['method', 'amount', 'deleted_at'],
    tsCols: ['deleted_at'],
    fks: [{ localCol: 'sale_id', cloudCol: 'sale_uuid', parentLocalTable: 'sales' }],
  },
  stock_movements: {
    cloudTable: 'stock_movements',
    localTable: 'stock_movements',
    appendOnly: true,
    scalarCols: ['type', 'qty', 'ref_type', 'note', 'created_at', 'deleted_at'],
    renameCols: { ref_id: 'ref_uuid' },
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'batch_id', cloudCol: 'batch_uuid', parentLocalTable: 'batches' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  purchases: {
    cloudTable: 'purchases',
    localTable: 'purchases',
    scalarCols: ['invoice_no', 'subtotal', 'discount', 'tax', 'total', 'paid', 'payment_method', 'status', 'note', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'supplier_id', cloudCol: 'supplier_uuid', parentLocalTable: 'suppliers' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  purchase_items: {
    cloudTable: 'purchase_items',
    localTable: 'purchase_items',
    scalarCols: ['qty', 'unit_cost', 'total_cost', 'expiry_date', 'suggested_price', 'deleted_at'],
    tsCols: ['deleted_at'],
    fks: [
      { localCol: 'purchase_id', cloudCol: 'purchase_uuid', parentLocalTable: 'purchases' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'batch_id', cloudCol: 'batch_uuid', parentLocalTable: 'batches' },
    ],
  },
  supplier_payments: {
    cloudTable: 'supplier_payments',
    localTable: 'supplier_payments',
    scalarCols: ['amount', 'payment_method', 'note', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'supplier_id', cloudCol: 'supplier_uuid', parentLocalTable: 'suppliers' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  purchase_returns: {
    cloudTable: 'purchase_returns',
    localTable: 'purchase_returns',
    scalarCols: ['total_refund', 'note', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'purchase_id', cloudCol: 'purchase_uuid', parentLocalTable: 'purchases' },
      { localCol: 'supplier_id', cloudCol: 'supplier_uuid', parentLocalTable: 'suppliers' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  purchase_return_items: {
    cloudTable: 'purchase_return_items',
    localTable: 'purchase_return_items',
    scalarCols: ['qty', 'unit_cost', 'deleted_at'],
    tsCols: ['deleted_at'],
    fks: [
      { localCol: 'return_id', cloudCol: 'return_uuid', parentLocalTable: 'purchase_returns' },
      { localCol: 'purchase_item_id', cloudCol: 'purchase_item_uuid', parentLocalTable: 'purchase_items' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'batch_id', cloudCol: 'batch_uuid', parentLocalTable: 'batches' },
    ],
  },
  customer_payments: {
    cloudTable: 'customer_payments',
    localTable: 'customer_payments',
    scalarCols: ['amount', 'payment_method', 'note', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'customer_id', cloudCol: 'customer_uuid', parentLocalTable: 'customers' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  returns: {
    cloudTable: 'returns',
    localTable: 'returns',
    scalarCols: ['total_refund', 'refund_method', 'reason', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'sale_id', cloudCol: 'sale_uuid', parentLocalTable: 'sales' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  return_items: {
    cloudTable: 'return_items',
    localTable: 'return_items',
    scalarCols: ['qty', 'condition', 'deleted_at'],
    tsCols: ['deleted_at'],
    fks: [
      { localCol: 'return_id', cloudCol: 'return_uuid', parentLocalTable: 'returns' },
      { localCol: 'sale_item_id', cloudCol: 'sale_item_uuid', parentLocalTable: 'sale_items' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'batch_id', cloudCol: 'batch_uuid', parentLocalTable: 'batches' },
    ],
  },
  cash_movements: {
    cloudTable: 'cash_movements',
    localTable: 'cash_movements',
    scalarCols: ['type', 'amount', 'ref_type', 'note', 'created_at', 'deleted_at'],
    renameCols: { ref_id: 'ref_uuid' },
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'shift_id', cloudCol: 'shift_uuid', parentLocalTable: 'shifts' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  expenses: {
    cloudTable: 'expenses',
    localTable: 'expenses',
    scalarCols: ['category', 'amount', 'note', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'shift_id', cloudCol: 'shift_uuid', parentLocalTable: 'shifts' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  promotions: {
    cloudTable: 'promotions',
    localTable: 'promotions',
    scalarCols: ['name', 'code', 'type', 'discount_value', 'min_qty', 'start_date', 'end_date', 'is_active', 'notes', 'created_at', 'deleted_at'],
    boolCols: ['is_active'],
    tsCols: ['created_at', 'deleted_at'],
  },
  promotion_items: {
    cloudTable: 'promotion_items',
    localTable: 'promotion_items',
    scalarCols: ['deleted_at'],
    tsCols: ['deleted_at'],
    fks: [
      { localCol: 'promotion_id', cloudCol: 'promotion_uuid', parentLocalTable: 'promotions' },
      { localCol: 'product_id', cloudCol: 'product_uuid', parentLocalTable: 'products' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'category_id', cloudCol: 'category_uuid', parentLocalTable: 'categories' },
    ],
  },
  product_price_history: {
    cloudTable: 'product_price_history',
    localTable: 'product_price_history',
    scalarCols: ['old_price', 'new_price', 'reason', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  stock_counts: {
    cloudTable: 'stock_counts',
    localTable: 'stock_counts',
    scalarCols: ['scope', 'status', 'created_at', 'completed_at', 'deleted_at'],
    tsCols: ['created_at', 'completed_at', 'deleted_at'],
    fks: [
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
      { localCol: 'approved_by', cloudCol: 'approved_by_uuid', parentLocalTable: 'users' },
    ],
  },
  stock_count_items: {
    cloudTable: 'stock_count_items',
    localTable: 'stock_count_items',
    scalarCols: ['system_qty', 'counted_qty', 'difference', 'note', 'deleted_at'],
    tsCols: ['deleted_at'],
    fks: [
      { localCol: 'count_id', cloudCol: 'count_uuid', parentLocalTable: 'stock_counts' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
    ],
  },
  device_serials: {
    cloudTable: 'device_serials',
    localTable: 'device_serials',
    scalarCols: ['imei_1', 'imei_2', 'serial_no', 'battery_health', 'condition', 'status', 'warranty_months', 'notes', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'sale_item_id', cloudCol: 'sale_item_uuid', parentLocalTable: 'sale_items' },
    ],
  },
  repair_orders: {
    cloudTable: 'repair_orders',
    localTable: 'repair_orders',
    scalarCols: [
      'seq_no', 'repair_code', 'customer_name', 'customer_phone',
      'device_brand', 'device_model', 'device_color', 'imei_serial', 'passcode_pattern',
      'reported_issue', 'inspection_notes', 'device_condition', 'received_accessories',
      'estimated_cost', 'deposit_amount', 'labor_cost', 'parts_cost', 'total_cost', 'paid_amount',
      'deposit_method', 'delivery_method', 'status', 'warranty_days',
      'created_at', 'ready_at', 'delivered_at', 'notes', 'deleted_at',
    ],
    tsCols: ['created_at', 'ready_at', 'delivered_at', 'deleted_at'],
    fks: [
      { localCol: 'customer_id', cloudCol: 'customer_uuid', parentLocalTable: 'customers' },
      { localCol: 'technician_id', cloudCol: 'technician_uuid', parentLocalTable: 'users' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
      { localCol: 'shift_id', cloudCol: 'shift_uuid', parentLocalTable: 'shifts' },
      { localCol: 'deposit_invoice_id', cloudCol: 'deposit_invoice_uuid', parentLocalTable: 'sales' },
      { localCol: 'delivery_invoice_id', cloudCol: 'delivery_invoice_uuid', parentLocalTable: 'sales' },
    ],
  },
  repair_parts: {
    cloudTable: 'repair_parts',
    localTable: 'repair_parts',
    scalarCols: ['item_name', 'qty', 'unit_cost', 'unit_price', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'repair_id', cloudCol: 'repair_uuid', parentLocalTable: 'repair_orders' },
      { localCol: 'variant_id', cloudCol: 'variant_uuid', parentLocalTable: 'product_variants' },
      { localCol: 'batch_id', cloudCol: 'batch_uuid', parentLocalTable: 'batches' },
    ],
  },
  repair_status_logs: {
    cloudTable: 'repair_status_logs',
    localTable: 'repair_status_logs',
    scalarCols: ['old_status', 'new_status', 'note', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'repair_id', cloudCol: 'repair_uuid', parentLocalTable: 'repair_orders' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  wallet_transactions: {
    cloudTable: 'wallet_transactions',
    localTable: 'wallet_transactions',
    scalarCols: ['wallet_type', 'tx_type', 'customer_phone', 'amount', 'fee_commission', 'notes', 'created_at', 'deleted_at'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'shift_id', cloudCol: 'shift_uuid', parentLocalTable: 'shifts' },
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
    ],
  },
  used_phone_purchases: {
    cloudTable: 'used_phone_purchases',
    localTable: 'used_phone_purchases',
    scalarCols: [
      'seq_no', 'purchase_code', 'seller_name', 'seller_national_id', 'seller_phone',
      'device_brand', 'device_model', 'imei_1', 'imei_2', 'serial_no', 'device_condition',
      'purchase_price', 'suggested_sale_price', 'notes', 'created_at', 'deleted_at',
    ],
    tsCols: ['created_at', 'deleted_at'],
    fks: [
      { localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' },
      { localCol: 'shift_id', cloudCol: 'shift_uuid', parentLocalTable: 'shifts' },
    ],
  },
  audit_log: {
    cloudTable: 'audit_log',
    localTable: 'audit_log',
    appendOnly: true,
    scalarCols: ['action', 'entity_type', 'details', 'created_at', 'deleted_at'],
    renameCols: { entity_id: 'entity_ref' },
    jsonCols: ['details'],
    tsCols: ['created_at', 'deleted_at'],
    fks: [{ localCol: 'user_id', cloudCol: 'user_uuid', parentLocalTable: 'users' }],
  },
};

export function getTableDependencyRank(cloudTable: string): number {
  const idx = (SYNC_TABLES_ORDERED as readonly string[]).indexOf(cloudTable);
  return idx === -1 ? 999 : idx;
}

/**
 * ضمان وجود UUID صالح لأي سجل محلي قبل الرفع (دون كسر الجداول Append-Only)
 */
export function ensureRowUuid(
  db: Database.Database,
  descriptor: TableSyncDescriptor,
  row: Record<string, any>,
  tenantId: string
): string {
  if (isValidUuid(row.uuid)) {
    return row.uuid;
  }

  // الجداول المحصنة ضد التعديل (Append-Only) نولد لها UUID حتمياً ثابتاً دون تنفيذ UPDATE
  if (descriptor.appendOnly || descriptor.localTable === 'sales') {
    return deterministicUuid(`${tenantId}:${descriptor.localTable}:${row.id}:${row.created_at || ''}`);
  }

  const newUuid = crypto.randomUUID();
  try {
    db.prepare(`UPDATE ${descriptor.localTable} SET uuid = ? WHERE id = ?`).run(newUuid, row.id);
    row.uuid = newUuid;
  } catch {
    return deterministicUuid(`${tenantId}:${descriptor.localTable}:${row.id}`);
  }
  return newUuid;
}

/**
 * البحث عن UUID السجل الأب انطلاقاً من id محلي
 */
function resolveParentUuid(
  db: Database.Database,
  parentLocalTable: string,
  localId: number | null | undefined,
  tenantId: string
): string | null {
  if (!localId) return null;
  const parentRow = db
    .prepare(`SELECT id, uuid FROM ${parentLocalTable} WHERE id = ?`)
    .get(localId) as { id: number; uuid?: string | null } | undefined;
  if (!parentRow) return null;
  if (isValidUuid(parentRow.uuid)) return parentRow.uuid;

  const fallback = deterministicUuid(`${tenantId}:${parentLocalTable}:${parentRow.id}`);
  // حفظ الـ UUID إن لم يكن جدولاً محصناً
  if (parentLocalTable !== 'stock_movements' && parentLocalTable !== 'audit_log' && parentLocalTable !== 'sales') {
    try {
      db.prepare(`UPDATE ${parentLocalTable} SET uuid = ? WHERE id = ?`).run(fallback, parentRow.id);
    } catch {
      // ignore
    }
  }
  return fallback;
}

/**
 * تحويل صف محلي من SQLite إلى حمولة JSON نظيفة ومطابقة 100% لجدول PostgreSQL في Supabase
 */
export function serializeLocalRowForCloud(
  db: Database.Database,
  descriptor: TableSyncDescriptor,
  row: Record<string, any>,
  tenantId: string
): { recordUuid: string; payload: Record<string, unknown> } {
  const recordUuid = ensureRowUuid(db, descriptor, row, tenantId);
  const payload: Record<string, unknown> = {};

  const boolSet = new Set(descriptor.boolCols || []);
  const jsonSet = new Set(descriptor.jsonCols || []);
  const tsSet = new Set(descriptor.tsCols || []);

  for (const col of descriptor.scalarCols) {
    if (!(col in row)) continue;
    const raw = row[col];
    if (boolSet.has(col)) {
      payload[col] = Boolean(raw);
    } else if (jsonSet.has(col)) {
      payload[col] = parseJsonSafe(raw, col === 'metadata' ? {} : null);
    } else if (tsSet.has(col)) {
      payload[col] = toIsoTimestamp(raw);
    } else {
      payload[col] = raw === undefined ? null : raw;
    }
  }

  if (descriptor.renameCols) {
    for (const [localCol, cloudCol] of Object.entries(descriptor.renameCols)) {
      const val = row[localCol];
      payload[cloudCol] = val !== null && val !== undefined ? String(val) : null;
    }
  }

  if (descriptor.fks) {
    for (const fk of descriptor.fks) {
      payload[fk.cloudCol] = resolveParentUuid(db, fk.parentLocalTable, row[fk.localCol], tenantId);
    }
  }

  return { recordUuid, payload };
}

/**
 * تطبيق صف قادم من Supabase داخل قاعدة SQLite المحلية أثناء السحب (Pull Hydration)
 * يتعامل بأمان تام مع المفاتيح الأجنبية والجداول الـ Append-Only
 */
export function applyCloudRowToLocal(
  db: Database.Database,
  cloudTable: SyncTableName,
  cloudRow: Record<string, any>
): boolean {
  if (cloudTable === 'store_settings') {
    const key = cloudRow.setting_key;
    if (!key || !SYNCED_SETTING_KEYS.has(key)) return false;
    const val = String(cloudRow.setting_value ?? '');
    const ts = toSqliteTimestamp(cloudRow.updated_at) || new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, val, ts);

    // مزامنة فورية لملف الهوية tenant_profile_json عند سحب إعدادات الهوية على جهاز ثانٍ
    if (
      key === 'store_name' ||
      key === 'store_phone' ||
      key === 'store_address' ||
      key === 'store_logo' ||
      key === 'currency' ||
      key === 'language' ||
      key === 'theme'
    ) {
      try {
        const profRow = db
          .prepare("SELECT value FROM sync_state WHERE key = 'tenant_profile_json'")
          .get() as { value: string } | undefined;
        if (profRow?.value) {
          const parsed = JSON.parse(profRow.value);
          if (key === 'store_name' && val) parsed.store_name = val;
          else if (key === 'store_phone') parsed.store_phone = val || null;
          else if (key === 'store_address') parsed.store_address = val || null;
          else if (key === 'store_logo') parsed.store_logo = val || null;
          else if (key === 'currency' && val) parsed.currency = val;
          else if (key === 'language' && (val === 'ar' || val === 'en')) parsed.language = val;
          else if (key === 'theme' && (val === 'dark' || val === 'light')) parsed.theme = val;
          db.prepare(
            "UPDATE sync_state SET value = ?, updated_at = datetime('now') WHERE key = 'tenant_profile_json'"
          ).run(JSON.stringify(parsed));
        }
      } catch {
        // ignore profile sync parse issues
      }
    }
    return true;
  }

  const descriptor = SYNC_SCHEMA_MAP[cloudTable];
  if (!descriptor) return false;

  const recordUuid = cloudRow.id;
  if (!isValidUuid(recordUuid)) return false;

  // البحث هل السجل موجود مسبقاً محلياً بالـ UUID
  const existing = db
    .prepare(`SELECT id FROM ${descriptor.localTable} WHERE uuid = ?`)
    .get(recordUuid) as { id: number } | undefined;

  // الجداول المحصنة ضد التعديل (Append-Only) أو المبيعات المكتملة لا تُحدث إذا كانت موجودة مسبقاً
  if (existing && (descriptor.appendOnly || descriptor.localTable === 'sales')) {
    return false;
  }

  const boolSet = new Set(descriptor.boolCols || []);
  const jsonSet = new Set(descriptor.jsonCols || []);
  const tsSet = new Set(descriptor.tsCols || []);

  const colMap: Record<string, unknown> = {
    uuid: recordUuid,
    updated_at: toSqliteTimestamp(cloudRow.updated_at) || new Date().toISOString().replace('T', ' ').slice(0, 19),
  };

  for (const col of descriptor.scalarCols) {
    if (!(col in cloudRow)) continue;
    const val = cloudRow[col];
    if (boolSet.has(col)) {
      colMap[col] = val ? 1 : 0;
    } else if (jsonSet.has(col)) {
      colMap[col] = val !== null && val !== undefined ? JSON.stringify(val) : null;
    } else if (tsSet.has(col)) {
      colMap[col] = toSqliteTimestamp(val);
    } else {
      colMap[col] = val ?? null;
    }
  }

  if (descriptor.renameCols) {
    for (const [localCol, cloudCol] of Object.entries(descriptor.renameCols)) {
      const val = cloudRow[cloudCol];
      if (val !== null && val !== undefined && /^\d+$/.test(String(val))) {
        colMap[localCol] = parseInt(String(val), 10);
      } else {
        colMap[localCol] = null;
      }
    }
  }

  // حلّ المفاتيح الأجنبية من UUID سحابي إلى id محلي
  if (descriptor.fks) {
    for (const fk of descriptor.fks) {
      const parentUuid = cloudRow[fk.cloudCol];
      if (!parentUuid) {
        colMap[fk.localCol] = null;
        continue;
      }
      const parentLocal = db
        .prepare(`SELECT id FROM ${fk.parentLocalTable} WHERE uuid = ?`)
        .get(parentUuid) as { id: number } | undefined;
      colMap[fk.localCol] = parentLocal ? parentLocal.id : null;
    }
  }

  // معالجة التعارضات الفريدة على أسماء فريدة محلياً (username / category name / brand name / barcode / sku)
  let targetId = existing?.id;
  if (!targetId) {
    if (descriptor.localTable === 'users' && colMap.username) {
      const byName = db.prepare('SELECT id FROM users WHERE username = ?').get(colMap.username) as { id: number } | undefined;
      if (byName) targetId = byName.id;
    } else if (descriptor.localTable === 'categories' && colMap.name) {
      const byName = db.prepare('SELECT id FROM categories WHERE name = ?').get(colMap.name) as { id: number } | undefined;
      if (byName) targetId = byName.id;
    } else if (descriptor.localTable === 'brands' && colMap.name) {
      const byName = db.prepare('SELECT id FROM brands WHERE name = ?').get(colMap.name) as { id: number } | undefined;
      if (byName) targetId = byName.id;
    } else if (descriptor.localTable === 'product_barcodes' && colMap.barcode) {
      const byCode = db.prepare('SELECT id FROM product_barcodes WHERE barcode = ?').get(colMap.barcode) as { id: number } | undefined;
      if (byCode) targetId = byCode.id;
    } else if (descriptor.localTable === 'device_serials' && colMap.imei_1) {
      const byImei = db.prepare('SELECT id FROM device_serials WHERE imei_1 = ?').get(colMap.imei_1) as { id: number } | undefined;
      if (byImei) targetId = byImei.id;
    }
  }

  const cols = Object.keys(colMap);
  const vals = cols.map((c) => colMap[c]);

  if (targetId) {
    const setClause = cols.map((c) => `${c} = ?`).join(', ');
    db.prepare(`UPDATE ${descriptor.localTable} SET ${setClause} WHERE id = ?`).run(...vals, targetId);
  } else {
    const placeholders = cols.map(() => '?').join(', ');
    db.prepare(`INSERT INTO ${descriptor.localTable} (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals);
  }

  return true;
}
