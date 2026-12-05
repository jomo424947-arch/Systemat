/**
 * معالجات IPC للوحة الإدارة المركزية المدمجة (Embedded Super-Admin IPC Handlers)
 * - محمية بمصادقة ملف .env داخل superAdminService
 * - كل استدعاء يُغلف برد موحد { success, data, error }
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { superAdminService } from '../../services/super-admin.service';
import {
  AdminCreateActivationCodesInput,
  AdminCreateTenantInput,
  AdminUpdateTenantInput,
  SuperAdminLoginInput,
} from '../../../shared/types/admin.types';

function wrap<T>(fn: () => Promise<T> | T) {
  return async () => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'حدث خطأ غير متوقع في لوحة الإدارة' };
    }
  };
}

export function registerSuperAdminIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.ADMIN_GET_ENV_INFO, wrap(() => superAdminService.getEnvInfo()));
  ipcMain.handle(IPC_CHANNELS.ADMIN_GET_SESSION, wrap(() => superAdminService.getSession()));
  ipcMain.handle(IPC_CHANNELS.ADMIN_LOGIN, async (_event, input: SuperAdminLoginInput) => {
    try {
      return await superAdminService.login(input);
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل تسجيل الدخول' };
    }
  });
  ipcMain.handle(IPC_CHANNELS.ADMIN_LOGOUT, wrap(() => superAdminService.logout()));

  ipcMain.handle(IPC_CHANNELS.ADMIN_GET_OVERVIEW, wrap(() => superAdminService.getOverview()));

  ipcMain.handle(IPC_CHANNELS.ADMIN_CREATE_TENANT, async (_event, input: AdminCreateTenantInput) => {
    try {
      const data = await superAdminService.createTenant(input);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل إنشاء المتجر' };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_UPDATE_TENANT,
    async (_event, payload: { id: string; patch: AdminUpdateTenantInput }) => {
      try {
        const data = await superAdminService.updateTenant(payload.id, payload.patch);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل تحديث المتجر' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_REGEN_LICENSE, async (_event, id: string) => {
    try {
      const data = await superAdminService.regenerateLicenseKey(id);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل إعادة توليد كود الترخيص' };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_DELETE_TENANT,
    async (_event, payload: { id: string; hard?: boolean }) => {
      try {
        const data = await superAdminService.deleteTenant(payload.id, Boolean(payload.hard));
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل حذف المتجر' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_RESTORE_TENANT, async (_event, id: string) => {
    try {
      const data = await superAdminService.restoreTenant(id);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل استعادة المتجر' };
    }
  });

  ipcMain.handle(IPC_CHANNELS.ADMIN_APPROVE_ALL_PENDING, wrap(() => superAdminService.approveAllPending()));

  ipcMain.handle(IPC_CHANNELS.ADMIN_INSPECT_TENANT, async (_event, tenantId: string) => {
    try {
      const data = await superAdminService.inspectTenantCloudData(tenantId);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل فحص بيانات المتجر السحابية' };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_TOGGLE_DEVICE,
    async (_event, payload: { deviceId: string; isActive: boolean }) => {
      try {
        const data = await superAdminService.toggleDeviceActive(payload.deviceId, payload.isActive);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل تحديث حالة الجهاز' };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_UNBIND_DEVICES,
    async (_event, payload: { tenantId: string; deviceId?: string }) => {
      try {
        const data = await superAdminService.unbindDevices(payload.tenantId, payload.deviceId);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل فك ربط الجهاز' };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_DELETE_CLOUD_BACKUP,
    async (_event, payload: { backupId: string; storagePath?: string }) => {
      try {
        const data = await superAdminService.deleteCloudBackup(payload.backupId, payload.storagePath);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل حذف النسخة السحابية' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_LIST_AUTH_USERS, wrap(() => superAdminService.listAuthUsers()));

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_CREATE_AUTH_USER,
    async (_event, input: { email: string; password: string; fullName?: string }) => {
      try {
        const data = await superAdminService.createAuthUser(input);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل إنشاء حساب Auth' };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_RESET_AUTH_PASSWORD,
    async (_event, payload: { authUserId: string; newPassword: string }) => {
      try {
        const data = await superAdminService.resetAuthUserPassword(payload.authUserId, payload.newPassword);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل إعادة تعيين كلمة المرور' };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_TOGGLE_AUTH_BAN,
    async (_event, payload: { authUserId: string; ban: boolean }) => {
      try {
        const data = await superAdminService.toggleAuthUserBan(payload.authUserId, payload.ban);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل تغيير حالة الحظر' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_DELETE_AUTH_USER, async (_event, authUserId: string) => {
    try {
      const data = await superAdminService.deleteAuthUser(authUserId);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل حذف المستخدم السحابي' };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_ADD_ADMIN_USER,
    async (_event, payload: { email: string; role: 'super_admin' | 'support' }) => {
      try {
        const data = await superAdminService.addAdminUser(payload.email, payload.role);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل إضافة مسؤول المنصة' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_REMOVE_ADMIN_USER, async (_event, email: string) => {
    try {
      const data = await superAdminService.removeAdminUser(email);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل إزالة مسؤول المنصة' };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_UPSERT_PLATFORM_SETTINGS,
    async (_event, entries: Array<{ key: string; value: unknown }>) => {
      try {
        const data = await superAdminService.upsertPlatformSettings(entries);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل حفظ إعدادات المنصة' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_DELETE_PLATFORM_SETTING, async (_event, key: string) => {
    try {
      const data = await superAdminService.deletePlatformSetting(key);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل حذف الإعداد' };
    }
  });

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_LIST_ACTIVATION_CODES,
    wrap(() => superAdminService.listActivationCodes())
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_CREATE_ACTIVATION_CODES,
    async (_event, input: AdminCreateActivationCodesInput) => {
      try {
        const data = await superAdminService.createActivationCodes(input);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل توليد أكواد التفعيل' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_REVOKE_ACTIVATION_CODE, async (_event, id: string) => {
    try {
      const data = await superAdminService.revokeActivationCode(id);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل إلغاء كود التفعيل' };
    }
  });

  ipcMain.handle(IPC_CHANNELS.ADMIN_LOCAL_OVERVIEW, wrap(() => superAdminService.getLocalMachineOverview()));

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_LOCAL_UPDATE_SETTING,
    async (_event, payload: { key: string; value: string }) => {
      try {
        const data = superAdminService.updateLocalSetting(payload.key, payload.value);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل تحديث الإعداد المحلي' };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_LOCAL_UPDATE_USER,
    async (
      _event,
      payload: {
        userId: number;
        password?: string;
        pin?: string;
        is_active?: boolean;
        unlock?: boolean;
      }
    ) => {
      try {
        const { userId, ...opts } = payload;
        const data = superAdminService.updateLocalUser(userId, opts);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل تحديث المستخدم المحلي' };
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.ADMIN_LOCAL_MAINTENANCE,
    async (_event, action: 'backup' | 'integrity' | 'sync_now' | 'sync_full_pull') => {
      try {
        const data = await superAdminService.runLocalMaintenance(action);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err?.message || 'فشل تنفيذ أمر الصيانة المحلية' };
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.ADMIN_LOCAL_SWITCH_DB, async (_event, tenantId: string) => {
    try {
      const data = superAdminService.switchLocalDatabase(tenantId);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'فشل تبديل قاعدة البيانات المحلية' };
    }
  });
}
