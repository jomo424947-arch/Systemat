/**
 * معالجات IPC للخزنة والورديات والمصروفات ودرج النقدية (مع العد الأعمى الحقيقي للكاشير)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { cashService } from '../../services/cash.service';
import { settingsService } from '../../services/settings.service';
import { receiptPrinter } from '../../printing/receipt-printer';
import { requireAuthAndPermission } from '../security-guard';

export function registerCashIpcHandlers(): void {
  // جلب الوردية النشطة (الكاشير يرى ورديته فقط؛ المدير/المالك يمكنه الاستعلام)
  ipcMain.handle(IPC_CHANNELS.CASH_GET_ACTIVE_SHIFT, async (_event, userId?: number) => {
    try {
      const actor = requireAuthAndPermission();
      const targetUserId = actor.role === 'cashier' ? actor.id : userId ?? actor.id;
      const shift = await cashService.getActiveShift(targetUserId);
      return { success: true, data: shift };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // فتح وردية جديدة
  ipcMain.handle(
    IPC_CHANNELS.CASH_OPEN_SHIFT,
    async (_event, _userId: number, openingCash: number, notes?: string) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const shift = await cashService.openShift(actor.id, openingCash, notes);
        return { success: true, data: shift };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // إغلاق وردية بالعد الأعمى
  ipcMain.handle(
    IPC_CHANNELS.CASH_CLOSE_SHIFT,
    async (_event, shiftId: number, actualCash: number, notes?: string) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const summary = await cashService.closeShift(shiftId, actualCash, notes, actor.id);
        return { success: true, data: summary };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // تسجيل مصروف (مع تطبيق سقف مصروفات الكاشير)
  ipcMain.handle(IPC_CHANNELS.CASH_RECORD_EXPENSE, async (_event, input, overrideToken?: string) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.POS_RECORD_PETTY_EXPENSE);
      if (actor.role === 'cashier') {
        const maxLimit = Number(settingsService.get('max_cashier_expense_limit') ?? '10000');
        if (Number.isFinite(maxLimit) && maxLimit > 0 && Number(input?.amount || 0) > maxLimit) {
          requireAuthAndPermission(PERMISSIONS.SETTINGS_MANAGE, { overrideToken });
        }
      }
      const expense = await cashService.recordExpense({
        ...input,
        user_id: actor.id,
      });
      return { success: true, data: expense };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // فتح درج النقدية (بدون بيع: يتطلب صلاحية أو موافقة مدير)
  ipcMain.handle(
    IPC_CHANNELS.CASH_DRAWER_OPEN,
    async (_event, shiftId?: number, _userId?: number, reason?: string, overrideToken?: string) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_OPEN_DRAWER_NOSALE, {
          overrideToken,
        });
        const opened = await receiptPrinter.openCashDrawer();
        if (shiftId) {
          await cashService.logDrawerOpen(shiftId, actor.id, reason);
        }
        return { success: true, data: { opened } };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // تسجيل إيداع نقدي
  ipcMain.handle(
    IPC_CHANNELS.CASH_DEPOSIT,
    async (_event, shiftId: number, _userId: number, amount: number, note?: string) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL, {
          allowedRoles: ['owner', 'manager'],
        });
        const movement = await cashService.recordDeposit(shiftId, actor.id, amount, note);
        return { success: true, data: movement };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // تسجيل سحب نقدي للخزنة الرئيسية (Cash Drop) - مدير ومالك فقط
  ipcMain.handle(
    IPC_CHANNELS.CASH_WITHDRAWAL,
    async (_event, shiftId: number, _userId: number, amount: number, note?: string) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL, {
          allowedRoles: ['owner', 'manager'],
        });
        const movement = await cashService.recordWithdrawal(shiftId, actor.id, amount, note);
        return { success: true, data: movement };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // جلب حركات النقدية للوردية
  ipcMain.handle(
    IPC_CHANNELS.CASH_GET_MOVEMENTS,
    async (_event, filter: { shift_id: number; type?: any }) => {
      try {
        requireAuthAndPermission();
        const movements = await cashService.getCashMovements(filter);
        return { success: true, data: movements };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // استعراض المصروفات
  ipcMain.handle(IPC_CHANNELS.CASH_GET_EXPENSES, async (_event, filter?: any) => {
    try {
      requireAuthAndPermission();
      const expenses = await cashService.getExpenses(filter);
      return { success: true, data: expenses };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // سجل الورديات
  ipcMain.handle(IPC_CHANNELS.CASH_GET_SHIFTS, async (_event, options?: any) => {
    try {
      const actor = requireAuthAndPermission();
      const scopedOptions =
        actor.role === 'cashier' ? { ...(options || {}), userId: actor.id } : options;
      const shifts = await cashService.getShiftHistory(scopedOptions);
      return { success: true, data: shifts };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // ملخص الوردية (Z-Report) — إخفاء الرصيد المتوقع عن الكاشير أثناء الوردية المفتوحة (Blind Close)
  ipcMain.handle(IPC_CHANNELS.CASH_GET_SHIFT_SUMMARY, async (_event, shiftId: number) => {
    try {
      const actor = requireAuthAndPermission();
      const summary = cashService.getShiftSummary(shiftId);
      if (actor.role === 'cashier' && summary?.shift?.status === 'open') {
        return {
          success: true,
          data: {
            ...summary,
            expected_balance: null,
            blind_mode: true,
          },
        };
      }
      return { success: true, data: summary };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // جلب تصنيفات المصروفات
  ipcMain.handle(IPC_CHANNELS.CASH_GET_EXPENSE_CATEGORIES, async () => {
    try {
      requireAuthAndPermission();
      const categories = cashService.getExpenseCategories();
      return { success: true, data: categories };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
