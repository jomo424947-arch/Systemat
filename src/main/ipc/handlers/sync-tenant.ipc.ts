/**
 * معالجات IPC لإدارة المتجر الموحد والمصادقة السحابية والمزامنة ثنائية الاتجاه (Systemat)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { tenantAuthService } from '../../services/tenant-auth.service';
import { authService } from '../../services/auth.service';
import { syncEngineService } from '../../sync';
import { cancelGoogleSignIn } from '../../cloud/google-oauth.service';
import { requireAuthAndPermission } from '../security-guard';
import {
  ActivationCodeAuthInput,
  AppLanguage,
  AppTheme,
  CloudLoginInput,
  GoogleAuthInput,
  RegisterStoreInput,
} from '../../../shared/types/systemat.types';

export function registerSyncAndTenantIpcHandlers(): void {
  // جلب ملف المتجر الحالي ونوع نشاطه وإعداداته
  ipcMain.handle(IPC_CHANNELS.TENANT_GET_PROFILE, async () => {
    try {
      const profile = tenantAuthService.getTenantProfile();
      return { success: true, data: profile };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تسجيل متجر جديد من داخل النظام (مع اختيار نوع النشاط)
  ipcMain.handle(IPC_CHANNELS.TENANT_REGISTER, async (_event, input: RegisterStoreInput) => {
    try {
      const res = await tenantAuthService.registerStore(input);
      if (res?.success && res.tenant?.is_cloud_linked) {
        syncEngineService.startBackgroundWorker(15000);
        syncEngineService.startRealtimeWatch(res.tenant.id);
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تسجيل الدخول السحابي لمتجر موجود واستعادة بياناته
  ipcMain.handle(IPC_CHANNELS.TENANT_CLOUD_LOGIN, async (_event, input: CloudLoginInput) => {
    try {
      const res = await tenantAuthService.cloudSignInStore(input);
      if (res?.success && res.tenant?.is_cloud_linked) {
        syncEngineService.startBackgroundWorker(15000);
        syncEngineService.startRealtimeWatch(res.tenant.id);
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تأكيد حساب جوجل مسبقاً والتحقق من البريد الموثق قبل إنشاء المتجر
  ipcMain.handle(IPC_CHANNELS.TENANT_GOOGLE_VERIFY, async () => {
    try {
      return await tenantAuthService.verifyGoogleAccount();
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تسجيل / دخول بحساب جوجل
  ipcMain.handle(IPC_CHANNELS.TENANT_GOOGLE_AUTH, async (_event, input: GoogleAuthInput) => {
    try {
      const res = await tenantAuthService.googleAuthStore(input);
      if (res?.success && res.tenant?.is_cloud_linked) {
        syncEngineService.startBackgroundWorker(15000);
        syncEngineService.startRealtimeWatch(res.tenant.id);
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(IPC_CHANNELS.TENANT_GOOGLE_CANCEL, async () => {
    cancelGoogleSignIn();
    return { success: true };
  });

  // فحص صلاحية كود التفعيل
  ipcMain.handle(IPC_CHANNELS.TENANT_INSPECT_ACTIVATION_CODE, async (_event, code: string) => {
    try {
      return await tenantAuthService.inspectActivationCode(code);
    } catch (err: any) {
      return { success: false, valid: false, error: err.message };
    }
  });

  // التفعيل أو الدخول بكود الاشتراك
  ipcMain.handle(
    IPC_CHANNELS.TENANT_ACTIVATE_WITH_CODE,
    async (_event, input: ActivationCodeAuthInput) => {
      try {
        const res = await tenantAuthService.activateWithCode(input);
        if (res?.success && res.tenant?.is_cloud_linked) {
          syncEngineService.startBackgroundWorker(15000);
          syncEngineService.startRealtimeWatch(res.tenant.id);
        }
        return res;
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // تحديث ملف المتجر والاشتراك من السحابة
  ipcMain.handle(IPC_CHANNELS.TENANT_REFRESH_PROFILE, async () => {
    try {
      const profile = await tenantAuthService.refreshTenantProfileOnline();
      return { success: true, data: profile };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تحديث تفضيلات اللغة والمظهر
  ipcMain.handle(
    IPC_CHANNELS.TENANT_UPDATE_PREFERENCES,
    async (_event, prefs: { language?: AppLanguage; theme?: AppTheme }) => {
      try {
        return await tenantAuthService.updatePreferences(prefs);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // تسجيل الخروج من الجلسة السحابية (محمي للمالك)
  ipcMain.handle(IPC_CHANNELS.TENANT_SIGN_OUT_CLOUD, async () => {
    try {
      requireAuthAndPermission(PERMISSIONS.SETTINGS_MANAGE, { allowedRoles: ['owner'] });
      return await tenantAuthService.signOutCloudStore();
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // فك ربط المتجر الحالي وتبديل المتجر بأمان (محمي بالمصادقة الإلزامية للمالك + فحص pendingCount)
  ipcMain.handle(
    IPC_CHANNELS.TENANT_UNLINK_STORE,
    async (
      _event,
      payload?: {
        ownerPassword?: string;
        ownerPin?: string;
        password?: string;
        pin?: string;
        forceUnlink?: boolean;
      }
    ) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.SETTINGS_MANAGE, {
          allowedRoles: ['owner'],
        });

        const password = (payload?.ownerPassword ?? payload?.password)?.trim();
        const pin = (payload?.ownerPin ?? payload?.pin)?.trim();
        if (!password && !pin) {
          return {
            success: false,
            error: 'يرجى إدخال كلمة مرور المالك أو رمز PIN لتأكيد تبديل المتجر وفك ربط الجهاز',
          };
        }

        const verified = authService.verifyOwnerCredential(actor.id, { password, pin });
        if (!verified) {
          return {
            success: false,
            error: 'كلمة المرور أو رمز PIN غير صحيح؛ تم إلغاء عملية تبديل المتجر',
          };
        }

        return await tenantAuthService.signOutCloudStore({
          unlinkLocalStore: true,
          forceUnlink: Boolean(payload?.forceUnlink),
        });
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // حالة محرك المزامنة اللحظية
  ipcMain.handle(IPC_CHANNELS.SYNC_GET_STATUS, async () => {
    try {
      const status = syncEngineService.getStatus();
      return { success: true, data: status };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تنفيذ مزامنة فورية (Push + Pull)
  ipcMain.handle(IPC_CHANNELS.SYNC_NOW, async () => {
    try {
      requireAuthAndPermission();
      const result = await syncEngineService.syncNow();
      return { success: result.success, data: result, error: result.error };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // سحب كامل للبيانات السحابية (المدير أو المالك)
  ipcMain.handle(IPC_CHANNELS.SYNC_FULL_PULL, async () => {
    try {
      requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const result = await syncEngineService.syncNow({ fullPull: true });
      return { success: result.success, data: result, error: result.error };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // فحص فوري لحالة الحظر أو الحذف (بدون اشتراط جلسة مستخدم محلي، يعمل فور فتح البرنامج أو عودة الإنترنت)
  ipcMain.handle(IPC_CHANNELS.TENANT_VERIFY_ACCESS, async () => {
    try {
      const data = await tenantAuthService.verifyTenantAccessOnline();
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // إشعار فوري من الواجهة عند عودة اتصال الإنترنت: فحص الحظر أولاً ثم المزامنة الفورية وتشغيل Realtime
  ipcMain.handle(IPC_CHANNELS.SYNC_NETWORK_ONLINE, async () => {
    try {
      const access = await tenantAuthService.verifyTenantAccessOnline();
      if (!access.allowed) {
        return { success: true, data: { access, synced: false } };
      }
      const tid = syncEngineService.getTenantId();
      if (tid) {
        syncEngineService.startRealtimeWatch(tid);
        const syncRes = await syncEngineService.syncNow();
        return { success: true, data: { access, synced: syncRes.success, syncRes } };
      }
      return { success: true, data: { access, synced: false } };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
