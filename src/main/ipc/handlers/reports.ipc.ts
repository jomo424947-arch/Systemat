/**
 * معالجات IPC للتقارير ولوحة المؤشرات (محمية بصلاحيات REPORTS_VIEW_STANDARD / REPORTS_VIEW_PROFIT)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { reportsService } from '../../services/reports.service';
import { requireAuthAndPermission } from '../security-guard';

export function registerReportsIpcHandlers(): void {
  // لوحة المؤشرات (Dashboard KPIs) — إخفاء الأرباح عن غير المالك
  ipcMain.handle(IPC_CHANNELS.REPORTS_GET_DASHBOARD, async () => {
    try {
      const actor = requireAuthAndPermission();
      const data = reportsService.getDashboardKpis();
      if (actor.role !== 'owner') {
        return {
          success: true,
          data: {
            ...data,
            today_profit: 0,
            today_net_profit: 0,
          },
        };
      }
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تقرير المبيعات اليومي / الدوري
  ipcMain.handle(IPC_CHANNELS.REPORTS_GET_DAILY, async (_event, filter?: any) => {
    try {
      requireAuthAndPermission(PERMISSIONS.REPORTS_VIEW_STANDARD);
      let filterObj: any = filter;
      if (typeof filter === 'string') {
        filterObj = { startDate: filter, endDate: filter };
      }
      const data = reportsService.getDailySalesReport(filterObj);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تقرير الأرباح والخسائر (للمالك فقط)
  ipcMain.handle(
    IPC_CHANNELS.REPORTS_GET_PROFIT_LOSS,
    async (_event, filter: { startDate: string; endDate: string }) => {
      try {
        requireAuthAndPermission(PERMISSIONS.REPORTS_VIEW_PROFIT);
        const data = reportsService.getProfitLossReport(filter);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // تقرير طرق الدفع
  ipcMain.handle(IPC_CHANNELS.REPORTS_GET_PAYMENT_METHODS, async (_event, filter?: any) => {
    try {
      requireAuthAndPermission(PERMISSIONS.REPORTS_VIEW_STANDARD);
      const data = reportsService.getSalesByPaymentMethod(filter);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تقرير حركة وأداء الأصناف
  ipcMain.handle(IPC_CHANNELS.REPORTS_GET_PRODUCT_PERFORMANCE, async (_event, options?: any) => {
    try {
      requireAuthAndPermission(PERMISSIONS.REPORTS_VIEW_STANDARD);
      const data = reportsService.getProductPerformanceReport(options);
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // ملخص التدفق النقدي
  ipcMain.handle(
    IPC_CHANNELS.REPORTS_GET_CASH_FLOW,
    async (_event, filter: { startDate: string; endDate: string }) => {
      try {
        requireAuthAndPermission(PERMISSIONS.REPORTS_VIEW_STANDARD);
        const data = reportsService.getCashFlowSummary(filter);
        return { success: true, data };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );
}
