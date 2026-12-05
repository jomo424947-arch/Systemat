/**
 * الأنواع المشتركة لمنصة سيستمات (Systemat Unified Platform Types)
 * تغطي: أنواع الأنشطة التجارية، الاشتراكات، ملفات المتاجر، والمزامنة ثنائية الاتجاه
 */

export type BusinessType = 'mobile_shop' | 'vet_pharmacy' | 'general_retail';

export type SubscriptionStatus =
  | 'trial'
  | 'active'
  | 'pending_approval'
  | 'suspended'
  | 'expired';

export type RegistrationMode = 'auto_trial' | 'admin_approval';

export type AppLanguage = 'ar' | 'en';
export type AppTheme = 'light' | 'dark';

export interface BusinessTypeInfo {
  id: BusinessType;
  nameAr: string;
  nameEn: string;
  taglineAr: string;
  taglineEn: string;
  defaultModules: string[];
}

export const BUSINESS_TYPE_DEFINITIONS: Record<BusinessType, BusinessTypeInfo> = {
  mobile_shop: {
    id: 'mobile_shop',
    nameAr: 'محلات الموبايلات والصيانة',
    nameEn: 'Mobile & Repair Shops',
    taglineAr: 'نقطة بيع، ورشة صيانة، تتبع IMEI والضمان، أجهزة مستعملة ومحافظ إلكترونية',
    taglineEn: 'POS, Repair Workshop, IMEI & Warranty tracking, Used Phones & Wallets',
    defaultModules: [
      'pos',
      'invoices',
      'repairs',
      'serials',
      'customers',
      'products',
      'inventory',
      'purchases',
      'returns',
      'cash',
      'reports',
      'cloud_sync',
      'cloud_backup',
    ],
  },
  vet_pharmacy: {
    id: 'vet_pharmacy',
    nameAr: 'الصيدليات والوحدات البيطرية',
    nameEn: 'Veterinary Pharmacies & Clinics',
    taglineAr: 'إدارة الأدوية واللقاحات، التشغيلات وصلاحية FEFO، تنبيهات وإهلاك المنتهي',
    taglineEn: 'Medicines & Vaccines, Batches & FEFO Expiry Alerts, Write-offs & Dosage',
    defaultModules: [
      'pos',
      'invoices',
      'customers',
      'products',
      'inventory',
      'expiry_fefo',
      'purchases',
      'returns',
      'cash',
      'reports',
      'cloud_sync',
      'cloud_backup',
    ],
  },
  general_retail: {
    id: 'general_retail',
    nameAr: 'تجارة وتجزئة عامة',
    nameEn: 'General Retail & Stores',
    taglineAr: 'نقطة بيع سريعة، مخزون وباركود، موردين وعملاء، تقارير أرباح وخزينة',
    taglineEn: 'Fast POS, Inventory & Barcodes, Suppliers & Customers, Reports & Cash',
    defaultModules: [
      'pos',
      'invoices',
      'customers',
      'products',
      'inventory',
      'purchases',
      'returns',
      'cash',
      'reports',
      'cloud_sync',
      'cloud_backup',
    ],
  },
};

export interface TenantProfile {
  id: string;
  store_name: string;
  store_phone: string | null;
  store_address: string | null;
  store_logo?: string | null;
  owner_name: string;
  owner_email: string;
  business_type: BusinessType;
  language: AppLanguage;
  theme: AppTheme;
  currency: string;
  subscription_status: SubscriptionStatus;
  plan_name: string;
  trial_ends_at: string | null;
  subscription_ends_at: string | null;
  license_key: string | null;
  enabled_modules: string[];
  machine_id: string;
  max_devices: number;
  last_sync_at: string | null;
  is_cloud_linked: boolean;
  created_at: string;
  updated_at: string;
}

export interface RegisterStoreInput {
  ownerName: string;
  email: string;
  password: string;
  username?: string;
  pin: string;
  storeName: string;
  storePhone?: string;
  storeAddress?: string;
  storeLogo?: string;
  currency?: string;
  activationCode?: string;
  offlineOnly?: boolean;
  businessType: BusinessType;
  language?: AppLanguage;
  theme?: AppTheme;
}

export interface CloudLoginInput {
  email: string;
  password: string;
  localPin?: string;
}

/**
 * التسجيل / الدخول بحساب جوجل
 * - register: إنشاء محل جديد (أو استرجاع المحل لو الحساب مربوط بمحل بالفعل)
 * - login: استرجاع محل موجود فقط
 */
export interface GoogleAuthInput {
  mode: 'register' | 'login';
  pin: string;
  localPassword?: string;
  ownerName?: string;
  storeName?: string;
  storePhone?: string;
  storeAddress?: string;
  storeLogo?: string;
  currency?: string;
  businessType?: BusinessType;
  language?: AppLanguage;
  theme?: AppTheme;
  /** استخدام جلسة جوجل التي تم تأكيدها مسبقاً بدون فتح المتصفح مرة ثانية */
  useVerifiedSession?: boolean;
}

export interface GoogleVerifyResult {
  success: boolean;
  email?: string;
  fullName?: string;
  avatarUrl?: string;
  emailVerified?: boolean;
  hasExistingTenant?: boolean;
  existingStoreName?: string;
  cancelled?: boolean;
  error?: string;
}

export interface ActivationCodeInspectResult {
  success: boolean;
  valid?: boolean;
  mode?: 'new_code' | 'existing_tenant';
  code?: string;
  business_type?: BusinessType | null;
  plan_name?: string;
  duration_days?: number;
  max_devices?: number;
  store_name?: string;
  subscription_status?: SubscriptionStatus;
  error?: string;
}

export interface ActivationCodeAuthInput {
  code: string;
  pin: string;
  ownerName?: string;
  storeName?: string;
  storePhone?: string;
  storeAddress?: string;
  storeLogo?: string;
  currency?: string;
  businessType?: BusinessType;
  language?: AppLanguage;
  theme?: AppTheme;
}

export interface StoreAuthResult {
  success: boolean;
  tenant?: TenantProfile;
  user?: {
    id: number;
    uuid: string;
    username: string;
    display_name: string;
    role: 'owner' | 'manager' | 'cashier';
    is_active: number;
    created_at: string;
  };
  pendingApproval?: boolean;
  emailConfirmationRequired?: boolean;
  restoredExisting?: boolean;
  accountEmail?: string;
  offlineMode?: boolean;
  error?: string;
}

/**
 * الجداول المشمولة بالمزامنة ثنائية الاتجاه بترتيب الاعتمادية الصحيح
 */
export const SYNC_TABLES_ORDERED = [
  'store_settings',
  'store_users',
  'categories',
  'brands',
  'customers',
  'suppliers',
  'products',
  'product_variants',
  'product_barcodes',
  'batches',
  'shifts',
  'sales',
  'sale_items',
  'sale_payments',
  'stock_movements',
  'purchases',
  'purchase_items',
  'supplier_payments',
  'purchase_returns',
  'purchase_return_items',
  'customer_payments',
  'returns',
  'return_items',
  'cash_movements',
  'expenses',
  'promotions',
  'promotion_items',
  'product_price_history',
  'stock_counts',
  'stock_count_items',
  'device_serials',
  'repair_orders',
  'repair_parts',
  'repair_status_logs',
  'wallet_transactions',
  'used_phone_purchases',
  'audit_log',
] as const;

export type SyncTableName = (typeof SYNC_TABLES_ORDERED)[number];

export type SyncOperationType = 'upsert' | 'delete';

export interface SyncOutboxOperation {
  op_id: string;
  table_name: SyncTableName;
  record_uuid: string;
  operation: SyncOperationType;
  payload: Record<string, unknown>;
  client_updated_at: string;
}

export interface SyncStatusSnapshot {
  state: 'idle' | 'syncing' | 'offline' | 'error' | 'unconfigured';
  isOnline: boolean;
  isConfigured: boolean;
  tenantId: string | null;
  pendingCount: number;
  failedCount: number;
  lastSyncedAt: string | null;
  lastPulledAt: string | null;
  lastError: string | null;
}

export interface SyncRunResult {
  success: boolean;
  pushedCount: number;
  pulledCount: number;
  failedCount: number;
  serverTime?: string;
  error?: string;
}

export type TenantRevocationReason =
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_BANNED'
  | 'ACCOUNT_DELETED'
  | 'DEVICE_REVOKED';

export interface TenantRevokedEvent {
  reason: TenantRevocationReason;
  message: string;
  tenantId: string | null;
  storeName: string | null;
  wipedAt: string;
}

export interface TenantAccessCheckResult {
  allowed: boolean;
  offline?: boolean;
  wiped?: boolean;
  reason?: TenantRevocationReason;
  message?: string;
}
