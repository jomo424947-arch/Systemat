/**
 * معالجات IPC للمرتجعات والاستبدال (محمية بسياسات المرتجع وصلاحيات RBAC)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { returnsService } from '../../services/returns.service';
import { settingsService } from '../../services/settings.service';
import { requireAuthAndPermission } from '../security-guard';
import { CreateReturnInput, ExchangeInput } from '../../../shared/types/returns.types';

export function registerReturnsIpcHandlers(): void {
  const handleReturn = async (
    _event: unknown,
    input: CreateReturnInput & { overrideToken?: string }
  ) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.POS_REFUND_WITH_RECEIPT);
      const requireMgr = settingsService.get('require_manager_return') === '1';
      if (requireMgr && actor.role === 'cashier') {
        requireAuthAndPermission(PERMISSIONS.POS_APPLY_DISCOUNT_HIGH, {
          overrideToken: input?.overrideToken,
        });
      }
      const data = await returnsService.createReturn({ ...input, user_id: actor.id });
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  ipcMain.handle(IPC_CHANNELS.RETURNS_CREATE, handleReturn);
  ipcMain.handle(IPC_CHANNELS.RETURNS_PROCESS, handleReturn);

  // عملية استبدال بضاعة
  ipcMain.handle(
    IPC_CHANNELS.RETURNS_EXCHANGE,
    async (_event, input: ExchangeInput & { overrideToken?: string }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_REFUND_WITH_RECEIPT);
        const requireMgr = settingsService.get('require_manager_return') === '1';
        if (requireMgr && actor.role === 'cashier') {
          requireAuthAndPermission(PERMISSIONS.POS_APPLY_DISCOUNT_HIGH, {
            overrideToken: input?.overrideToken,
          });
        }
        const data = await returnsService.createExchange({ ...input, user_id: actor.id });
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // جلب مرتجعات فاتورة مبيعات معينة
  ipcMain.handle(IPC_CHANNELS.RETURNS_GET_BY_SALE, async (_event, saleId: number) => {
    try {
      requireAuthAndPermission();
      const data = await returnsService.getBySaleId(saleId);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // جلب مرتجع بالمعرف
  ipcMain.handle(IPC_CHANNELS.RETURNS_GET, async (_event, id: number) => {
    try {
      requireAuthAndPermission();
      const data = await returnsService.getById(id);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // قائمة المرتجعات مع الفلاتر
  ipcMain.handle(
    IPC_CHANNELS.RETURNS_LIST,
    async (
      _event,
      filters?: {
        saleId?: number;
        customerId?: number;
        startDate?: string;
        endDate?: string;
        limit?: number;
      }
    ) => {
      try {
        requireAuthAndPermission();
        const data = await returnsService.list(filters);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );
}
