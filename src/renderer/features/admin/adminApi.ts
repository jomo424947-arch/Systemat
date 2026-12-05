/**
 * عميل TypeScript الموحد للوحة الإدارة المركزية (Super-Admin Client Bridge)
 * - يدعم التشغيل كـ Subdomain مستقل على الدومين (مثل admin.systemat.com) أو مسار (/super-admin و /admin مثل CCMS)
 * - يستخدم IPC الآمن مباشرة داخل Electron (عند توفر ملف .env المحلي)
 * - ويستخدم /api/super-admin/* على Vercel / Vite Dev مع تحول تلقائي ذكي إلى Supabase Edge Function
 *   (functions/v1/super-admin/*) إذا استُضيفت الواجهة على استضافة ثابتة بدون Serverless API
 */

import {
  AdminActivationCodeRecord,
  AdminCreateActivationCodesInput,
  AdminCreateTenantInput,
  AdminOverviewPayload,
  AdminPlatformSettingRecord,
  AdminTenantDataSnapshot,
  AdminTenantRecord,
  AdminUpdateTenantInput,
  AdminUserRecord,
  LocalMachineOverview,
  SuperAdminEnvInfo,
  SuperAdminLoginInput,
  SuperAdminLoginResult,
  SuperAdminSession,
  SupabaseAuthUserSummary,
} from '../../../shared/types/admin.types';

import { getPublicCloudConfig as getSharedPublicCloudConfig } from '../../../shared/config/cloud.config';

const TOKEN_STORAGE_KEY = 'systemat_super_admin_web_token';
let resolvedWebBackendMode: 'api' | 'edge' | null = null;

interface ApiResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export function isAdminSubdomain(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host.startsWith('admin.') ||
    host.startsWith('super-admin.') ||
    host.startsWith('superadmin.') ||
    host.includes('-admin.')
  );
}

export function isAdminRouteLocation(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAdminSubdomain()) return true;
  const pathname = window.location.pathname.toLowerCase();
  if (
    pathname === '/super-admin' ||
    pathname.startsWith('/super-admin/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/')
  ) {
    return true;
  }
  const hash = window.location.hash.toLowerCase();
  if (hash.includes('super-admin') || hash.includes('admin')) {
    return true;
  }
  return new URLSearchParams(window.location.search).get('admin') === '1';
}

export function getMainAppUrlFromSubdomain(): string | null {
  if (typeof window === 'undefined' || !isAdminSubdomain()) return null;
  const { protocol, hostname, port } = window.location;
  const rootHost = hostname.replace(/^(admin|super-admin|superadmin)\./i, '');
  if (!rootHost || rootHost === hostname) return null;
  return `${protocol}//${rootHost}${port ? `:${port}` : ''}/`;
}

function getPublicCloudConfig(): { url: string; anonKey: string } {
  const cfg = getSharedPublicCloudConfig();
  return {
    url: cfg.url,
    anonKey: cfg.anonKey,
  };
}

function isElectronAdminAvailable(): boolean {
  const w = typeof window !== 'undefined' ? (window as any) : null;
  return Boolean(w?.electron?.adminGetEnvInfo && !w?.electron?.isWebBridge);
}

function getStoredWebToken(): string {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredWebToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function tryJsonFetch<T>(
  url: string,
  method: 'GET' | 'POST',
  headers: Record<string, string>,
  body?: unknown
): Promise<{
  okJson: boolean;
  status: number;
  json: (ApiResult<T> & { token?: string; session?: SuperAdminSession }) | null;
}> {
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return { okJson: false, status: res.status, json: null };
  }
  const json = await res.json().catch(() => null);
  return { okJson: Boolean(json && typeof json === 'object'), status: res.status, json };
}

async function webFetch<T>(
  endpoint: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown
): Promise<ApiResult<T> & { token?: string; session?: SuperAdminSession }> {
  const token = getStoredWebToken();
  const baseHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) baseHeaders['X-Super-Admin-Token'] = token;

  const customApiBase = ((import.meta as any).env?.VITE_ADMIN_API_URL || '').trim().replace(/\/+$/, '');
  const apiUrl = customApiBase
    ? `${customApiBase}/${endpoint}`
    : `/api/super-admin/${endpoint}`;

  const cloud = getPublicCloudConfig();
  const edgeUrl = `${cloud.url}/functions/v1/super-admin/${endpoint}`;
  const edgeHeaders: Record<string, string> = {
    ...baseHeaders,
    apikey: cloud.anonKey,
    Authorization: `Bearer ${cloud.anonKey}`,
  };

  // 1. المحاولة عبر /api/super-admin/* (Vercel Serverless أو Vite Dev Bridge)
  if (resolvedWebBackendMode !== 'edge') {
    try {
      const primary = await tryJsonFetch<T>(apiUrl, method, baseHeaders, body);
      if (primary.okJson && primary.json) {
        resolvedWebBackendMode = 'api';
        if (primary.status >= 400 && primary.json.success !== false) {
          return { success: false, error: primary.json.error || `HTTP ${primary.status}` };
        }
        return primary.json;
      }
    } catch {
      // fall through to edge fallback
    }
  }

  // 2. التحول التلقائي إلى Supabase Edge Function عند غياب /api/super-admin (الاستضافة الثابتة)
  try {
    const fallback = await tryJsonFetch<T>(edgeUrl, method, edgeHeaders, body);
    if (fallback.okJson && fallback.json) {
      resolvedWebBackendMode = 'edge';
      if (fallback.status >= 400 && fallback.json.success !== false) {
        return { success: false, error: fallback.json.error || `HTTP ${fallback.status}` };
      }
      return fallback.json;
    }
  } catch {
    // handled below
  }

  return {
    success: false,
    error:
      'تعذر الاتصال بخادم لوحة الإدارة (/api/super-admin). تأكد من ضبط متغيرات البيئة في Vercel أو نشر دالة super-admin على Supabase.',
  };
}

export const superAdminApi = {
  isDesktopMode(): boolean {
    return isElectronAdminAvailable();
  },

  isSubdomainMode(): boolean {
    return isAdminSubdomain();
  },

  async getEnvInfo(): Promise<ApiResult<SuperAdminEnvInfo>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminGetEnvInfo();
    return webFetch<SuperAdminEnvInfo>('env-info', 'GET');
  },

  async getSession(): Promise<ApiResult<SuperAdminSession | null>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminGetSession();
    return webFetch<SuperAdminSession | null>('session', 'GET');
  },

  async login(input: SuperAdminLoginInput): Promise<SuperAdminLoginResult> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminLogin(input);
    const res = await webFetch<SuperAdminSession>('login', 'POST', input);
    if (res.success && res.token) {
      setStoredWebToken(res.token);
    }
    return {
      success: Boolean(res.success),
      session: res.session || res.data,
      error: res.error,
    };
  },

  async logout(): Promise<ApiResult<{ success: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminLogout();
    const res = await webFetch<{ success: boolean }>('logout', 'POST');
    setStoredWebToken(null);
    return res;
  },

  async getOverview(): Promise<ApiResult<AdminOverviewPayload>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminGetOverview();
    return webFetch<AdminOverviewPayload>('overview', 'GET');
  },

  async createTenant(
    input: AdminCreateTenantInput
  ): Promise<ApiResult<{ tenant: AdminTenantRecord; passwordUsed: string }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminCreateTenant(input);
    return webFetch('tenants/create', 'POST', input);
  },

  async updateTenant(id: string, patch: AdminUpdateTenantInput): Promise<ApiResult<AdminTenantRecord>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminUpdateTenant(id, patch);
    return webFetch('tenants/update', 'POST', { id, patch });
  },

  async regenerateLicense(id: string): Promise<ApiResult<AdminTenantRecord>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminRegenerateLicense(id);
    return webFetch('tenants/regen-license', 'POST', { id });
  },

  async deleteTenant(id: string, hard = false): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminDeleteTenant(id, hard);
    return webFetch('tenants/delete', 'POST', { id, hard });
  },

  async restoreTenant(id: string): Promise<ApiResult<AdminTenantRecord>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminRestoreTenant(id);
    return webFetch('tenants/restore', 'POST', { id });
  },

  async approveAllPending(): Promise<ApiResult<{ count: number }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminApproveAllPending();
    return webFetch('tenants/approve-all', 'POST');
  },

  async inspectTenant(tenantId: string): Promise<ApiResult<AdminTenantDataSnapshot>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminInspectTenant(tenantId);
    return webFetch('tenants/inspect', 'POST', { tenantId });
  },

  async toggleDevice(deviceId: string, isActive: boolean): Promise<ApiResult<unknown>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminToggleDevice(deviceId, isActive);
    return webFetch('devices/toggle', 'POST', { deviceId, isActive });
  },

  async unbindDevices(tenantId: string, deviceId?: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminUnbindDevices(tenantId, deviceId);
    return webFetch('devices/unbind', 'POST', { tenantId, deviceId });
  },

  async deleteCloudBackup(backupId: string, storagePath?: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminDeleteCloudBackup(backupId, storagePath);
    return webFetch('backups/delete', 'POST', { backupId, storagePath });
  },

  async listAuthUsers(): Promise<ApiResult<SupabaseAuthUserSummary[]>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminListAuthUsers();
    return webFetch('auth-users/list', 'GET');
  },

  async createAuthUser(input: {
    email: string;
    password: string;
    fullName?: string;
  }): Promise<ApiResult<SupabaseAuthUserSummary>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminCreateAuthUser(input);
    return webFetch('auth-users/create', 'POST', input);
  },

  async resetAuthPassword(authUserId: string, newPassword: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminResetAuthPassword(authUserId, newPassword);
    return webFetch('auth-users/reset-password', 'POST', { authUserId, newPassword });
  },

  async toggleAuthBan(authUserId: string, ban: boolean): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminToggleAuthBan(authUserId, ban);
    return webFetch('auth-users/toggle-ban', 'POST', { authUserId, ban });
  },

  async deleteAuthUser(authUserId: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminDeleteAuthUser(authUserId);
    return webFetch('auth-users/delete', 'POST', { authUserId });
  },

  async addAdminUser(email: string, role: 'super_admin' | 'support'): Promise<ApiResult<AdminUserRecord>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminAddAdminUser(email, role);
    return webFetch('admin-users/add', 'POST', { email, role });
  },

  async removeAdminUser(email: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminRemoveAdminUser(email);
    return webFetch('admin-users/remove', 'POST', { email });
  },

  async upsertPlatformSettings(
    entries: Array<{ key: string; value: unknown }>
  ): Promise<ApiResult<AdminPlatformSettingRecord[]>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminUpsertPlatformSettings(entries);
    return webFetch('platform-settings/upsert', 'POST', { entries });
  },

  async deletePlatformSetting(key: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminDeletePlatformSetting(key);
    return webFetch('platform-settings/delete', 'POST', { key });
  },

  async listActivationCodes(): Promise<ApiResult<AdminActivationCodeRecord[]>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminListActivationCodes();
    return webFetch<AdminActivationCodeRecord[]>('activation-codes/list', 'GET');
  },

  async createActivationCodes(
    input: AdminCreateActivationCodesInput
  ): Promise<ApiResult<AdminActivationCodeRecord[]>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminCreateActivationCodes(input);
    return webFetch<AdminActivationCodeRecord[]>('activation-codes/create', 'POST', input);
  },

  async revokeActivationCode(id: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminRevokeActivationCode(id);
    return webFetch<{ ok: boolean }>('activation-codes/revoke', 'POST', { id });
  },

  async getLocalOverview(): Promise<ApiResult<LocalMachineOverview>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminGetLocalOverview();
    return { success: false, error: 'التحكم بقاعدة SQLite المحلية متاح داخل تطبيق سطح المكتب (Electron) فقط.' };
  },

  async updateLocalSetting(key: string, value: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminUpdateLocalSetting(key, value);
    return { success: false, error: 'يتطلب تطبيق سطح المكتب (Electron).' };
  },

  async updateLocalUser(payload: {
    userId: number;
    password?: string;
    pin?: string;
    is_active?: boolean;
    unlock?: boolean;
  }): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminUpdateLocalUser(payload);
    return { success: false, error: 'يتطلب تطبيق سطح المكتب (Electron).' };
  },

  async runLocalMaintenance(
    action: 'backup' | 'integrity' | 'sync_now' | 'sync_full_pull'
  ): Promise<ApiResult<{ ok: boolean; message: string }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminRunLocalMaintenance(action);
    return { success: false, error: 'يتطلب تطبيق سطح المكتب (Electron).' };
  },

  async switchLocalDb(tenantId: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminSwitchLocalDb(tenantId);
    return { success: false, error: 'يتطلب تطبيق سطح المكتب (Electron).' };
  },
};
