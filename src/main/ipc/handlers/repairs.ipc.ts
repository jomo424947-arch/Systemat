/**
 * معالجات IPC لخدمات الصيانة والورشة (Repairs IPC Handlers)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { repairsService } from '../../services/repairs.service';
import { receiptPrinter } from '../../printing/receipt-printer';
import { requireAuthAndPermission } from '../security-guard';
import {
  CreateRepairOrderInput,
  DeliverRepairInput,
  UpdateRepairOrderInput,
  AddRepairPartInput,
  RepairFilterOptions,
  RepairStatus,
} from '../../../shared/types/repairs.types';

export function registerRepairsIpcHandlers(): void {
  // قائمة أوامر الصيانة
  ipcMain.handle(IPC_CHANNELS.REPAIRS_LIST, async (_event, filters?: RepairFilterOptions) => {
    try {
      requireAuthAndPermission();
      const data = await repairsService.list(filters);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // تفاصيل أمر صيانة
  ipcMain.handle(IPC_CHANNELS.REPAIRS_GET, async (_event, id: number) => {
    try {
      requireAuthAndPermission();
      const data = await repairsService.getById(id);
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // إنشاء أمر صيانة جديد
  ipcMain.handle(
    IPC_CHANNELS.REPAIRS_CREATE,
    async (_event, params: { input: CreateRepairOrderInput; userId?: number; shiftId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await repairsService.create(params.input, actor.id, params.shiftId);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // تحديث بيانات أمر صيانة
  ipcMain.handle(
    IPC_CHANNELS.REPAIRS_UPDATE,
    async (_event, params: { id: number; input: UpdateRepairOrderInput; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await repairsService.update(params.id, params.input, actor.id);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // تحديث حالة أمر الصيانة
  ipcMain.handle(
    IPC_CHANNELS.REPAIRS_UPDATE_STATUS,
    async (_event, params: { id: number; status: RepairStatus; userId?: number; note?: string }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await repairsService.updateStatus(
          params.id,
          params.status,
          actor.id,
          params.note
        );
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // تسليم الجهاز والمحاسبة النهائية
  ipcMain.handle(IPC_CHANNELS.REPAIRS_DELIVER, async (_event, params: DeliverRepairInput) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
      const data = await repairsService.deliverAndSettle({ ...params, userId: actor.id });
      return { success: true, data };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // إضافة قطعة غيار
  ipcMain.handle(
    IPC_CHANNELS.REPAIRS_ADD_PART,
    async (_event, params: { input: AddRepairPartInput; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await repairsService.addPart(params.input, actor.id);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // حذف قطعة غيار
  ipcMain.handle(
    IPC_CHANNELS.REPAIRS_REMOVE_PART,
    async (_event, params: { partId: number; userId?: number }) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const data = await repairsService.removePart(params.partId, actor.id);
        return { success: true, data };
      } catch (err: unknown) {
        return { success: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  // طباعة إيصال استلام / تسليم صيانة حرارياً
  ipcMain.handle(IPC_CHANNELS.REPAIRS_PRINT_RECEIPT, async (_event, repairOrId: any) => {
    try {
      requireAuthAndPermission();
      const repair =
        typeof repairOrId === 'number' ? await repairsService.getById(repairOrId) : repairOrId;
      if (!repair) {
        return { success: false, error: 'أمر الصيانة غير موجود' };
      }
      const printFn = (receiptPrinter as any).printRepairReceipt;
      if (typeof printFn !== 'function') {
        return { success: false, error: 'وحدة طباعة إيصالات الصيانة غير جاهزة' };
      }
      const printed = await printFn.call(receiptPrinter, repair);
      return { success: Boolean(printed), data: { printed: Boolean(printed) } };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}
