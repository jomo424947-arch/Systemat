/**
 * الأنواع المشتركة للوحة الإدارة المركزية المدمجة (Systemat Super-Admin Types)
 * تغطي: المصادقة عبر .env، المتاجر، الاشتراكات، الوحدات، الأجهزة، النسخ الاحتياطية،
 * مستخدمي Supabase Auth، مسؤولي المنصة، سياسات المنصة، مراقبة المزامنة، والتحكم بالنظام المحلي.
 */

import { AppLanguage, AppTheme, BusinessType, SubscriptionStatus } from './systemat.types';

export interface SuperAdminSession {
  authenticated: boolean;
  email: string;
  username: string;
  authMode: 'env' | 'supabase_rls';
  hasServiceRole: boolean;
  loggedInAt: string;
  expiresAt: string;
}

export interface SuperAdminLoginInput {
  identifier: string; // email or username from .env
  password: string;
  pin?: string;
}

export interface SuperAdminLoginResult {
  success: boolean;
  session?: SuperAdminSession;
  requiresPin?: boolean;
  error?: string;
  lockedUntil?: string;
}

export interface SuperAdminEnvInfo {
  isEnvConfigured: boolean;
  requiresPin: boolean;
  hasSupabaseUrl: boolean;
  hasSupabaseAnonKey: boolean;
  hasServiceRoleKey: boolean;
  supabaseHost: string | null;
  configuredIdentifierHint: string; // e.g. "ad***@systemat.com"
}

export interface AdminTenantRecord {
  id: string;
  owner_auth_id: string | null;
  owner_name: string;
  owner_email: string;
  store_name: string;
  store_phone: string | null;
  store_address: string | null;
  business_type: BusinessType;
  language: AppLanguage;
  theme: AppTheme;
  currency: string;
  enabled_modules: string[];
  subscription_status: SubscriptionStatus;
  plan_name: string;
  trial_ends_at: string | null;
  subscription_ends_at: string | null;
  license_key: string | null;
  max_devices: number;
  last_sync_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface AdminDeviceRecord {
  id: string;
  tenant_id: string;
  machine_id: string;
  device_name: string | null;
  platform: string | null;
  app_version: string | null;
  is_active: boolean;
  last_seen_at: string;
  created_at: string;
}

export interface AdminBackupRecord {
  id: string;
  tenant_id: string;
  machine_id: string | null;
  size_bytes: number;
  storage_path: string;
  app_version: string | null;
  created_at: string;
}

export interface AdminPlatformSettingRecord {
  key: string;
  value: unknown;
  updated_at?: string;
}

export interface AdminUserRecord {
  email: string;
  role: 'super_admin' | 'support';
  created_at: string;
}

export interface AdminActivationCodeRecord {
  id: string;
  code: string;
  business_type: BusinessType | null;
  plan_name: string;
  duration_days: number;
  max_devices: number;
  status: 'unused' | 'redeemed' | 'revoked';
  note: string | null;
  redeemed_tenant_id: string | null;
  redeemed_at: string | null;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface AdminCreateActivationCodesInput {
  count?: number;
  business_type?: BusinessType | null;
  plan_name?: string;
  duration_days?: number;
  max_devices?: number;
  note?: string;
}

export interface AdminSyncEventRecord {
  tenant_id: string;
  op_id: string;
  table_name: string;
  record_uuid: string;
  operation: 'upsert' | 'delete';
  machine_id: string | null;
  applied_at: string;
}

export interface SupabaseAuthUserSummary {
  id: string;
  email: string;
  phone?: string | null;
  email_confirmed_at?: string | null;
  last_sign_in_at?: string | null;
  created_at: string;
  banned_until?: string | null;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

export interface AdminOverviewPayload {
  tenants: AdminTenantRecord[];
  archivedTenants: AdminTenantRecord[];
  devices: AdminDeviceRecord[];
  backups: AdminBackupRecord[];
  platformSettings: AdminPlatformSettingRecord[];
  adminUsers: AdminUserRecord[];
  recentSyncEvents: AdminSyncEventRecord[];
  cloudReachable: boolean;
  cloudLatencyMs: number | null;
  fetchedAt: string;
}

export interface AdminCreateTenantInput {
  store_name: string;
  owner_name: string;
  owner_email: string;
  password?: string;
  store_phone?: string;
  store_address?: string;
  business_type: BusinessType;
  subscription_status: SubscriptionStatus;
  plan_name?: string;
  duration_months: number;
  max_devices: number;
  language?: AppLanguage;
  theme?: AppTheme;
  currency?: string;
  enabled_modules?: string[];
}

export interface AdminUpdateTenantInput {
  store_name?: string;
  owner_name?: string;
  owner_email?: string;
  store_phone?: string | null;
  store_address?: string | null;
  business_type?: BusinessType;
  subscription_status?: SubscriptionStatus;
  plan_name?: string;
  trial_ends_at?: string | null;
  subscription_ends_at?: string | null;
  max_devices?: number;
  language?: AppLanguage;
  theme?: AppTheme;
  currency?: string;
  enabled_modules?: string[];
  license_key?: string;
  deleted_at?: string | null;
}

export interface AdminTenantDataSnapshot {
  tenantId: string;
  counts: Record<string, number>;
  storeUsers: Array<Record<string, unknown>>;
  recentSales: Array<Record<string, unknown>>;
  recentRepairs: Array<Record<string, unknown>>;
  storeSettings: Array<Record<string, unknown>>;
  recentAuditLogs: Array<Record<string, unknown>>;
  recentSyncEvents: AdminSyncEventRecord[];
}

export interface LocalStoreDatabaseInfo {
  fileName: string;
  fullPath: string;
  tenantId: string | null;
  sizeBytes: number;
  modifiedAt: string;
  isActive: boolean;
}

export interface LocalMachineOverview {
  appVersion: string;
  platform: string;
  hostname: string;
  baseDataDir: string;
  activeDbPath: string;
  activeTenantId: string | null;
  isUnlinked: boolean;
  localDatabases: LocalStoreDatabaseInfo[];
  localUsers: Array<{
    id: number;
    username: string;
    display_name: string;
    role: string;
    is_active: number;
    locked_until: string | null;
    last_login: string | null;
  }>;
  localSettings: Record<string, string>;
  syncPendingCount: number;
  syncFailedCount: number;
  envStatus: SuperAdminEnvInfo;
}

export const ALL_SYSTEMAT_MODULES: ReadonlyArray<{
  id: string;
  labelAr: string;
  labelEn: string;
  group: 'core' | 'mobile' | 'vet' | 'cloud';
}> = [
  { id: 'pos', labelAr: 'نقطة البيع (POS)', labelEn: 'Point of Sale', group: 'core' },
  { id: 'invoices', labelAr: 'الفواتير والمبيعات', labelEn: 'Invoices & Sales', group: 'core' },
  { id: 'customers', labelAr: 'العملاء والآجل', labelEn: 'Customers & Credit', group: 'core' },
  { id: 'products', labelAr: 'المنتجات والباركود', labelEn: 'Products & Barcodes', group: 'core' },
  { id: 'inventory', labelAr: 'المخزون والجرد', labelEn: 'Inventory & Stock', group: 'core' },
  { id: 'purchases', labelAr: 'المشتريات والموردون', labelEn: 'Purchases & Suppliers', group: 'core' },
  { id: 'returns', labelAr: 'المرتجعات والاستبدال', labelEn: 'Returns & Exchanges', group: 'core' },
  { id: 'cash', labelAr: 'الخزنة والورديات', labelEn: 'Cash & Shifts', group: 'core' },
  { id: 'reports', labelAr: 'التقارير والأرباح', labelEn: 'Reports & Profit', group: 'core' },
  { id: 'repairs', labelAr: 'ورشة الصيانة', labelEn: 'Repair Workshop', group: 'mobile' },
  { id: 'imei_tracking', labelAr: 'تتبع IMEI والضمان', labelEn: 'IMEI & Warranty', group: 'mobile' },
  { id: 'wallets', labelAr: 'المحافظ الإلكترونية', labelEn: 'E-Wallets', group: 'mobile' },
  { id: 'used_phones', labelAr: 'شراء وبيع المستعمل', labelEn: 'Used Phones Trade-In', group: 'mobile' },
  { id: 'batches_fefo', labelAr: 'التشغيلات والصلاحية FEFO', labelEn: 'Batches & FEFO Expiry', group: 'vet' },
  { id: 'vet_prescriptions', labelAr: 'البيانات البيطرية وفترة السحب', labelEn: 'Vet Metadata & Withdrawal', group: 'vet' },
  { id: 'cloud_sync', labelAr: 'المزامنة السحابية الثنائية', labelEn: 'Cloud Bidirectional Sync', group: 'cloud' },
  { id: 'cloud_backup', labelAr: 'النسخ الاحتياطي السحابي', labelEn: 'Encrypted Cloud Backups', group: 'cloud' },
];
