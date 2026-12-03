/**
 * معالجات IPC للمحافظ الإلكترونية وشراء الأجهزة المستعملة (Wallets & Used Phones IPC)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { walletsService } from '../../services/wallets.service';
import { usedPhonesService } from '../../services/used-phones.service';
import { requireAuthAndPermission } from '../security-guard';

export function registerWalletsAndUsedPhonesIpcHandlers(): void {
  // قائمة معاملات المحافظ
  ipcMain.handle(IPC_CHANNELS.WALLETS_LIST, async (_event, filters?: any) => {
    try {
      requireAuthAndPermission();
      const data = walletsService.list(filters);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تسجيل معاملة محفظة إلكترونية
  ipcMain.handle(IPC_CHANNELS.WALLETS_CREATE, async (_event, input: any) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
      const data = walletsService.create({ ...input, user_id: actor.id });
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // ملخص المحافظ والعمولات
  ipcMain.handle(IPC_CHANNELS.WALLETS_SUMMARY, async (_event, shiftId?: number) => {
    try {
      requireAuthAndPermission();
      const data = walletsService.getSummary(shiftId);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // قائمة عقود شراء الأجهزة المستعملة
  ipcMain.handle(IPC_CHANNELS.USED_PHONES_LIST, async (_event, filters?: any) => {
    try {
      requireAuthAndPermission();
      const data = usedPhonesService.list(filters);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تسجيل عقد شراء جهاز مستعمل
  ipcMain.handle(IPC_CHANNELS.USED_PHONES_CREATE, async (_event, input: any) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
      const data = usedPhonesService.create({ ...input, user_id: actor.id });
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
