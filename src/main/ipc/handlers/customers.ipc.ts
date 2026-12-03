/**
 * معالجات IPC للعملاء وحسابات الآجل (محمية بالجلسة والصلاحيات)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { customersService } from '../../services/customers.service';
import { requireAuthAndPermission } from '../security-guard';
import {
  CreateCustomerInput,
  UpdateCustomerInput,
} from '../../../shared/types/customers.types';

export function registerCustomersIpcHandlers(): void {
  // قائمة العملاء
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_LIST,
    async (_event, filters?: { search?: string; isActive?: boolean; limit?: number }) => {
      try {
        requireAuthAndPermission();
        const data = await customersService.list(filters);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // تفاصيل عميل
  ipcMain.handle(IPC_CHANNELS.CUSTOMERS_GET, async (_event, id: number) => {
    try {
      requireAuthAndPermission();
      const data = await customersService.getById(id);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // إنشاء عميل
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_CREATE,
    async (_event, params: { data: CreateCustomerInput; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await customersService.create(params.data, actor.id);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // تحديث بيانات عميل (تعديل حد الائتمان مقتصر على المدير أو المالك)
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_UPDATE,
    async (_event, params: { id: number; data: UpdateCustomerInput; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        if (params?.data?.credit_limit !== undefined && actor.role === 'cashier') {
          throw new Error('تعديل الحد الائتماني للعملاء مقتصر على المدير أو المالك فقط');
        }
        const data = await customersService.update(params.id, params.data, actor.id);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // أرشفة عميل (مدير ومالك فقط)
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_ARCHIVE,
    async (_event, params: { id: number; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL, {
          allowedRoles: ['owner', 'manager'],
        });
        await customersService.archive(params.id, actor.id);
        return { success: true };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // سداد دفعة آجل من العميل
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_PAY,
    async (
      _event,
      params: {
        customerId: number;
        amount: number;
        paymentMethod: string;
        note?: string | null;
        userId?: number;
        shiftId?: number | null;
      }
    ) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await customersService.recordPayment({
          ...params,
          userId: actor.id,
        });
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // كشف حساب العميل
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_STATEMENT,
    async (
      _event,
      params: { customerId: number; dateRange?: { from?: string; to?: string } }
    ) => {
      try {
        requireAuthAndPermission();
        const data = await customersService.getStatement(params.customerId, params.dateRange);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // سجل مشتريات العميل
  ipcMain.handle(
    IPC_CHANNELS.CUSTOMERS_HISTORY,
    async (_event, params: { customerId: number; limit?: number }) => {
      try {
        requireAuthAndPermission();
        const data = await customersService.getPurchaseHistory(params.customerId, params.limit);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );
}
