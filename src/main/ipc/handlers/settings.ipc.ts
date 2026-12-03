/**
 * معالجات IPC للإعدادات العامة مع حماية الصلاحيات والمزامنة الفورية لهوية المتجر
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { settingsService } from '../../services/settings.service';
import { sessionService } from '../../services/session.service';
import { autoLockService } from '../../services/autolock.service';
import { tenantAuthService } from '../../services/tenant-auth.service';
import { requireAuthAndPermission } from '../security-guard';

const SENSITIVE_SETTING_KEYS = new Set([
  'cloud_auth_session_enc',
  'cloud_license_token',
  'license_key',
]);

export function registerSettingsIpcHandlers(): void {
  // جلب الإعدادات (تصفية المفاتيح الحساسة لغير المصادق عليهم أو غير الملاك)
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_ALL, async () => {
    try {
      const data = { ...settingsService.getAll() };
      const role = sessionService.getCurrentRole();
      if (role !== 'owner') {
        for (const key of SENSITIVE_SETTING_KEYS) {
          delete data[key];
        }
      }
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تحديث إعداد أو مجموعة إعدادات (محمي بصلاحية SETTINGS_MANAGE دائماً بدون استثناء)
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_UPDATE,
    async (
      _event,
      updates: { key: string; value: string }[],
      _userId?: number,
      overrideToken?: string
    ) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.SETTINGS_MANAGE, { overrideToken });
        settingsService.bulkUpdate(updates, actor.id);

        // تحديث مهلة القفل التلقائي فوراً بدون إعادة تشغيل
        autoLockService.refreshTimeoutFromSettings();

        // توحيد اسم المحل واللوجو والعملة والهاتف والعنوان في tenant_profile_json والسحابة فوراً
        const updatesMap: Record<string, string> = {};
        for (const item of updates) {
          if (item && typeof item.key === 'string') {
            updatesMap[item.key] = String(item.value ?? '');
          }
        }
        const tenantProfile = await tenantAuthService.syncBrandingFromSettings(updatesMap);

        return {
          success: true,
          data: settingsService.getAll(),
          tenant: tenantProfile,
        };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );
}
