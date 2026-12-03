/**
 * معالجات IPC لعمليات البيع والفواتير والإيصالات الحرارية (محمية بـ RBAC والوردية الإلزامية)
 */

import { ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../../shared/constants/ipc-channels';
import { PERMISSIONS } from '../../../shared/constants/permissions';
import { createSaleSchema } from '../../../shared/schemas/sales.schema';
import { salesService } from '../../services/sales.service';
import { cashService } from '../../services/cash.service';
import { receiptPrinter } from '../../printing/receipt-printer';
import { auditService } from '../../services/audit.service';
import { settingsService } from '../../services/settings.service';
import { requireAuthAndPermission } from '../security-guard';

export function registerSalesIpcHandlers(): void {
  // إنشاء فاتورة جديدة
  ipcMain.handle(
    IPC_CHANNELS.SALES_CREATE,
    async (_event, input, _userId, shiftId, overrideToken?: string) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_SCAN_AND_SELL);
        const parsed = createSaleSchema.safeParse(input);
        if (!parsed.success) {
          return {
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'بيانات الفاتورة غير صحيحة',
              details: parsed.error.format(),
            },
          };
        }

        // التحقق من سقف خصم الكاشير على مستوى الخادم
        const subtotal = parsed.data.items.reduce(
          (sum, item) => sum + Math.round(item.unit_price * item.qty),
          0
        );
        const itemsDiscount = parsed.data.items.reduce(
          (sum, item) => sum + (item.discount_amount || 0),
          0
        );
        const totalDiscount = itemsDiscount + (parsed.data.discount_amount || 0);

        if (actor.role === 'cashier' && subtotal > 0 && totalDiscount > 0) {
          const maxPct = Number(
            settingsService.get('max_cashier_discount') ??
              settingsService.get('max_cashier_discount_percent') ??
              '5'
          );
          const discountPct = (totalDiscount / subtotal) * 100;
          if (Number.isFinite(maxPct) && discountPct > maxPct + 0.01) {
            requireAuthAndPermission(PERMISSIONS.POS_APPLY_DISCOUNT_HIGH, { overrideToken });
          }
        }

        // إلزام وجود وردية مفتوحة للمستخدم الحالي لمنع اختلاط العهدة بين الكاشيرات
        let resolvedShiftId: number | undefined;
        const ownActiveShift = await cashService.getActiveShift(actor.id);
        if (ownActiveShift) {
          resolvedShiftId = ownActiveShift.id;
        } else if (shiftId && (actor.role === 'owner' || actor.role === 'manager')) {
          const specifiedShift = await cashService.getActiveShift();
          if (specifiedShift && specifiedShift.id === shiftId) {
            resolvedShiftId = specifiedShift.id;
          }
        }

        if (!resolvedShiftId) {
          return {
            success: false,
            error:
              'لا توجد وردية مفتوحة باسمك حالياً. يرجى فتح وردية جديدة برصيد بداية الدرج أولاً من شاشة الخزنة قبل إتمام البيع.',
          };
        }

        const sale = await salesService.createSale(parsed.data, actor.id, resolvedShiftId);
        return { success: true, data: sale };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // جلب فاتورة بواسطة المعرف
  ipcMain.handle(IPC_CHANNELS.SALES_GET_BY_ID, async (_event, id) => {
    try {
      requireAuthAndPermission();
      const sale = salesService.getSaleById(id);
      return { success: true, data: sale };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // قائمة الفواتير مع فلاتر
  ipcMain.handle(IPC_CHANNELS.SALES_LIST, async (_event, options) => {
    try {
      requireAuthAndPermission();
      const sales = await salesService.listSales(options);
      return { success: true, data: sales };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // تعليق فاتورة
  ipcMain.handle(
    IPC_CHANNELS.SALES_HOLD,
    async (_event, cartData, shiftId, _userId, customerName) => {
      try {
        const actor = requireAuthAndPermission(PERMISSIONS.POS_HOLD_RESUME);
        const holdId = await salesService.holdSale(cartData, shiftId, actor.id, customerName);
        return { success: true, data: { holdId } };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  // قائمة الفواتير المعلقة
  ipcMain.handle(IPC_CHANNELS.SALES_GET_HELD, async () => {
    try {
      requireAuthAndPermission(PERMISSIONS.POS_HOLD_RESUME);
      const held = await salesService.getHeldSales();
      return { success: true, data: held };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // استئناف فاتورة معلقة
  ipcMain.handle(IPC_CHANNELS.SALES_RESUME_HELD, async (_event, holdId) => {
    try {
      requireAuthAndPermission(PERMISSIONS.POS_HOLD_RESUME);
      const resumed = await salesService.resumeHeldSale(holdId);
      return { success: true, data: resumed };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // حذف فاتورة معلقة دون استئنافها
  ipcMain.handle(IPC_CHANNELS.SALES_DELETE_HELD, async (_event, holdId) => {
    try {
      requireAuthAndPermission(PERMISSIONS.POS_HOLD_RESUME);
      const deleted = await salesService.deleteHeldSale(holdId);
      return { success: true, data: deleted };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // إلغاء فاتورة مبيعات (ممنوع وفق مصفوفة RBAC — التصحيح عبر مرتجع فقط)
  ipcMain.handle(IPC_CHANNELS.SALES_VOID, async (_event, saleId, _userId, reason) => {
    try {
      const actor = requireAuthAndPermission(PERMISSIONS.POS_VOID_SAVED_SALE);
      const voided = await salesService.voidSale(saleId, actor.id, reason);
      return { success: true, data: voided };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // إعادة طباعة إيصال
  ipcMain.handle(IPC_CHANNELS.SALES_PRINT_RECEIPT, async (_event, saleOrId) => {
    try {
      const actor = requireAuthAndPermission();
      const sale = typeof saleOrId === 'number' ? salesService.getSaleById(saleOrId) : saleOrId;
      if (!sale) {
        return { success: false, error: 'الفاتورة غير موجودة' };
      }
      const printed = await receiptPrinter.printSaleReceipt(sale);
      if (!printed) {
        return {
          success: false,
          error:
            'تعذر إرسال الفاتورة للطابعة الحرارية. يرجى التحقق من توصيل الطابعة وتشغيلها أو فك تعليق المهام.',
          data: { printed: false },
        };
      }

      try {
        auditService.log({
          userId: actor.id,
          action: 'PRINT_RECEIPT',
          entityType: 'sale',
          entityId: sale.id,
          details: {
            invoiceNo: sale.invoice_no,
            total: sale.total,
          },
        });
      } catch {
        // ignore secondary audit error
      }

      return { success: true, data: { printed: true } };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
