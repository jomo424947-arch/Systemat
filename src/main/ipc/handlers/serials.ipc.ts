/**
 * معالجات IPC لتتبع أرقام المسلسلات و IMEI (Serials IPC Handlers)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { serialsService } from '../../services/serials.service';
import { requireAuthAndPermission } from '../security-guard';
import {
  CreateDeviceSerialInput,
  DeviceSerialFilters,
  DeviceSerialStatus,
} from '../../../shared/types/serials.types';

export function registerSerialsIpcHandlers(): void {
  // قائمة السيريالات
  ipcMain.handle(IPC_CHANNELS.SERIALS_LIST, async (_event, filters?: DeviceSerialFilters) => {
    try {
      requireAuthAndPermission();
      const data = await serialsService.list(filters);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // بحث سريع بالسيريال أو IMEI
  ipcMain.handle(IPC_CHANNELS.SERIALS_SEARCH, async (_event, query: string) => {
    try {
      requireAuthAndPermission();
      const data = await serialsService.search(query);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // تسجيل سيريال جديد
  ipcMain.handle(
    IPC_CHANNELS.SERIALS_CREATE,
    async (_event, params: { input: CreateDeviceSerialInput; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.PRODUCTS_MANAGE);
        const data = await serialsService.create(params.input, actor.id);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // تحديث حالة السيريال
  ipcMain.handle(
    IPC_CHANNELS.SERIALS_UPDATE_STATUS,
    async (_event, params: { id: number; status: DeviceSerialStatus; saleItemId?: number | null }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await serialsService.updateStatus(
          params.id,
          params.status,
          params.saleItemId,
          actor.id
        );
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );
}
