/**
 * عميل TypeScript الموحد للوحة الإدارة المركزية (Super-Admin Client Bridge)
 * - يستخدم IPC الآمن مباشرة داخل تطبيق Electron
 * - ويستخدم جسر /api/super-admin/* المؤمّن تلقائياً عند الفتح من متصفح الويب أو الموبايل
 */

import {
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

const TOKEN_STORAGE_KEY = 'systemat_super_admin_web_token';

interface ApiResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

function isElectronAdminAvailable(): boolean {
  const w = typeof window !== 'undefined' ? (window as any) : null;
  return Boolean(w?.electron?.adminGetEnvInfo);
}

function getStoredWebToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredWebToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    else sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function webFetch<T>(endpoint: string, method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<ApiResult<T> & { token?: string; session?: SuperAdminSession }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getStoredWebToken();
  if (token) headers['X-Super-Admin-Token'] = token;

  const res = await fetch(`/api/super-admin/${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const json = await res.json().catch(() => ({ success: false, error: 'استجابة غير صالحة من الخادم' }));
  if (!res.ok && json.success !== false) {
    return { success: false, error: json.error || `HTTP ${res.status}` };
  }
  return json;
}

export const superAdminApi = {
  isDesktopMode(): boolean {
    return isElectronAdminAvailable();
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

  async createTenant(input: AdminCreateTenantInput): Promise<ApiResult<{ tenant: AdminTenantRecord; passwordUsed: string }>> {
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

  async createAuthUser(input: { email: string; password: string; fullName?: string }): Promise<ApiResult<SupabaseAuthUserSummary>> {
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

  async upsertPlatformSettings(entries: Array<{ key: string; value: unknown }>): Promise<ApiResult<AdminPlatformSettingRecord[]>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminUpsertPlatformSettings(entries);
    return webFetch('platform-settings/upsert', 'POST', { entries });
  },

  async deletePlatformSetting(key: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminDeletePlatformSetting(key);
    return webFetch('platform-settings/delete', 'POST', { key });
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

  async runLocalMaintenance(action: 'backup' | 'integrity' | 'sync_now' | 'sync_full_pull'): Promise<ApiResult<{ ok: boolean; message: string }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminRunLocalMaintenance(action);
    return { success: false, error: 'يتطلب تطبيق سطح المكتب (Electron).' };
  },

  async switchLocalDb(tenantId: string): Promise<ApiResult<{ ok: boolean }>> {
    if (isElectronAdminAvailable()) return (window as any).electron.adminSwitchLocalDb(tenantId);
    return { success: false, error: 'يتطلب تطبيق سطح المكتب (Electron).' };
  },
};
