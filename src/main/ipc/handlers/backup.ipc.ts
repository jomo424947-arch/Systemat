/**
 * معالجات IPC للنسخ الاحتياطي والاسترجاع وإدارة المخاطر (محمية بالصلاحيات والتحقق الإلزامي)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { backupService } from '../../services/backup.service';
import { authService } from '../../services/auth.service';
import { requireAuthAndPermission } from '../security-guard';

export function registerBackupIpcHandlers(): void {
  // إنشاء نسخة احتياطية (المدير أو المالك)
  ipcMain.handle(IPC_CHANNELS.BACKUP_CREATE, async (_event, destPath?: string) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const result = await backupService.createBackup(destPath, actor.id);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // استعادة من نسخة احتياطية (المالك فقط مع تحقق إلزامي بكلمة المرور أو رمز PIN)
  ipcMain.handle(
    IPC_CHANNELS.BACKUP_RESTORE,
    async (
      _event,
      payload: { backupFilePath: string; ownerPassword?: string; ownerPin?: string }
    ) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.BACKUP_RESTORE, {
          allowedRoles: ['owner'],
        });

        const ownerPassword = payload?.ownerPassword?.trim();
        const ownerPin = payload?.ownerPin?.trim();

        if (!ownerPassword && !ownerPin) {
          throw new Error(
            'يرجى إدخال كلمة مرور المالك أو رمز PIN الخاص بك لتأكيد استعادة النسخة الاحتياطية'
          );
        }

        const verified = authService.verifyOwnerCredential(actor.id, {
          password: ownerPassword,
          pin: ownerPin,
        });
        if (!verified) {
          throw new Error(
            'بيانات التحقق (كلمة المرور أو رمز PIN) غير صحيحة، تم إلغاء الاستعادة لحماية البيانات'
          );
        }

        const ok = await backupService.restoreBackup(payload.backupFilePath, actor.id);
        return { success: true, data: { restored: ok } };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // عرض قائمة النسخ الاحتياطية المتوفرة
  ipcMain.handle(IPC_CHANNELS.BACKUP_LIST, async (_event, backupDir?: string) => {
    try {
      requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const list = backupService.listBackups(backupDir);
      return { success: true, data: list };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تصدير لفلاشة USB أو مسار خارجي
  ipcMain.handle(IPC_CHANNELS.BACKUP_EXPORT_USB, async (_event, targetPath: string) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const result = await backupService.exportToPath(targetPath, actor.id);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // التحقق من سلامة قاعدة البيانات
  ipcMain.handle(IPC_CHANNELS.BACKUP_VERIFY_INTEGRITY, async () => {
    try {
      requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const result = backupService.verifyIntegrity();
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تنفيذ تدوير النسخ وحذف الأقدم من فترة الاحتفاظ
  ipcMain.handle(IPC_CHANNELS.BACKUP_ROTATE, async (_event, maxAgeDays?: number) => {
    try {
      requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const result = backupService.rotateBackups(maxAgeDays ?? 30);
      return { success: true, data: result };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // جلب ملخص وحالة جدولة النسخ الاحتياطي
  ipcMain.handle(IPC_CHANNELS.BACKUP_SCHEDULE_STATUS, async () => {
    try {
      requireAuthAndPermission(PERMISSIONS.BACKUP_CREATE);
      const status = backupService.getBackupScheduleStatus();
      return { success: true, data: status };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
