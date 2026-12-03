/**
 * نقطة تسجيل جميع معالجات IPC مع تأكيد الحماية والتحقق
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/constants/ipc-channels';
import { registerAuthIpcHandlers } from './handlers/auth.ipc';
import { registerUsersIpcHandlers } from './handlers/users.ipc';
import { registerAuditIpcHandlers } from './handlers/audit.ipc';
import { registerProductsIpcHandlers } from './handlers/products.ipc';
import { registerSalesIpcHandlers } from './handlers/sales.ipc';
import { registerInventoryIpcHandlers } from './handlers/inventory.ipc';
import { registerPurchasesIpcHandlers } from './handlers/purchases.ipc';
import { registerCustomersIpcHandlers } from './handlers/customers.ipc';
import { registerReturnsIpcHandlers } from './handlers/returns.ipc';
import { registerCashIpcHandlers } from './handlers/cash.ipc';
import { registerReportsIpcHandlers } from './handlers/reports.ipc';
import { registerSettingsIpcHandlers } from './handlers/settings.ipc';
import { registerBackupIpcHandlers } from './handlers/backup.ipc';
import { registerDbInspectorIpcHandlers } from './handlers/db-inspector.ipc';
import { registerRepairsIpcHandlers } from './handlers/repairs.ipc';
import { registerSerialsIpcHandlers } from './handlers/serials.ipc';
import { registerCloudIpcHandlers } from './handlers/cloud.ipc';
import { registerSyncAndTenantIpcHandlers } from './handlers/sync-tenant.ipc';
import { registerWalletsAndUsedPhonesIpcHandlers } from './handlers/wallets-used.ipc';
import { registerSuperAdminIpcHandlers } from './handlers/super-admin.ipc';
import { autoLockService } from '../services/autolock.service';
import { sessionService } from '../services/session.service';
import { authService } from '../services/auth.service';

export function registerAllIpcHandlers(): void {
  registerAuthIpcHandlers();
  registerUsersIpcHandlers();
  registerAuditIpcHandlers();
  registerProductsIpcHandlers();
  registerSalesIpcHandlers();
  registerInventoryIpcHandlers();
  registerPurchasesIpcHandlers();
  registerCustomersIpcHandlers();
  registerReturnsIpcHandlers();
  registerCashIpcHandlers();
  registerReportsIpcHandlers();
  registerSettingsIpcHandlers();
  registerBackupIpcHandlers();
  registerDbInspectorIpcHandlers();
  registerRepairsIpcHandlers();
  registerSerialsIpcHandlers();
  registerCloudIpcHandlers();
  registerSyncAndTenantIpcHandlers();
  registerWalletsAndUsedPhonesIpcHandlers();
  registerSuperAdminIpcHandlers();

  // معالجات قفل الشاشة والنشاط
  ipcMain.handle(IPC_CHANNELS.SYSTEM_LOCK, () => {
    autoLockService.lock();
    return { success: true, isLocked: true };
  });

  // فك قفل الشاشة الآمن: يتطلب التحقق الفعلي من PIN أو كلمة مرور المستخدم صاحب الجلسة الحالية فقط
  ipcMain.handle(
    IPC_CHANNELS.SYSTEM_UNLOCK,
    async (_event, payload?: { pin?: string; password?: string; userId?: number } | string) => {
      try {
        const currentUser = sessionService.getCurrentUser();
        if (!currentUser) {
          return { success: false, isLocked: true, error: 'لا توجد جلسة نشطة لفك قفلها' };
        }

        const pin = typeof payload === 'string' ? payload : payload?.pin;
        const password = typeof payload === 'object' ? payload?.password : undefined;
        const requestedUserId = typeof payload === 'object' ? payload?.userId : undefined;

        if (requestedUserId && requestedUserId !== currentUser.id) {
          return {
            success: false,
            isLocked: true,
            error: 'لا يمكن فك قفل جلسة مستخدم آخر؛ يرجى إدخال رمز صاحب الجلسة أو تسجيل الخروج',
          };
        }

        if (!pin?.trim() && !password?.trim()) {
          return {
            success: false,
            isLocked: true,
            error: 'يرجى إدخال رمز PIN أو كلمة المرور لفك قفل الشاشة',
          };
        }

        const result = pin?.trim()
          ? await authService.loginWithPinDetailed(pin.trim(), currentUser.id)
          : await authService.loginWithPasswordDetailed(currentUser.username, password!.trim());

        if (!result.success) {
          return {
            success: false,
            isLocked: true,
            error: result.error || 'بيانات التحقق غير صحيحة',
            attemptsRemaining: result.attemptsRemaining,
            lockedUntil: result.lockedUntil,
          };
        }

        autoLockService.unlock();
        return { success: true, isLocked: false, user: result.user };
      } catch (err: any) {
        return { success: false, isLocked: true, error: err?.message || 'تعذر فك قفل الشاشة' };
      }
    }
  );

  ipcMain.on(IPC_CHANNELS.SYSTEM_ACTIVITY, () => {
    autoLockService.recordActivity();
  });
}
