import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/db/migrator';
import { AuthService } from '../../src/main/services/auth.service';
import { CashService } from '../../src/main/services/cash.service';
import { ProductsService } from '../../src/main/services/products.service';
import { RepairsService } from '../../src/main/services/repairs.service';
import { SerialsService } from '../../src/main/services/serials.service';
import { SalesService } from '../../src/main/services/sales.service';
import { ReturnsService } from '../../src/main/services/returns.service';
import { UsedPhonesService } from '../../src/main/services/used-phones.service';
import { WalletsService } from '../../src/main/services/wallets.service';
import { ReportsService } from '../../src/main/services/reports.service';
import { ReceiptPrinter } from '../../src/main/printing/receipt-printer';
import { USER_ROLES } from '../../src/shared/constants/roles';

describe('Mobix Full System Audit Regression Suite', () => {
  let db: Database.Database;
  let userId: number;
  let shiftId: number;

  let cashSvc: CashService;
  let productsSvc: ProductsService;
  let repairsSvc: RepairsService;
  let serialsSvc: SerialsService;
  let salesSvc: SalesService;
  let returnsSvc: ReturnsService;
  let usedPhonesSvc: UsedPhonesService;
  let walletsSvc: WalletsService;
  let reportsSvc: ReportsService;
  let printer: ReceiptPrinter;

  beforeEach(async () => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);

    const authSvc = new AuthService(db);
    const user = authSvc.createUser({
      username: 'mobix_manager',
      display_name: 'مدير موبيكس',
      password: 'Password123!',
      pin: '1234',
      role: USER_ROLES.MANAGER,
    });
    userId = user.id;

    cashSvc = new CashService(db);
    productsSvc = new ProductsService(db);
    repairsSvc = new RepairsService(db);
    serialsSvc = new SerialsService(db);
    salesSvc = new SalesService(db);
    returnsSvc = new ReturnsService(db);
    usedPhonesSvc = new UsedPhonesService(db);
    walletsSvc = new WalletsService(db);
    reportsSvc = new ReportsService(db);
    printer = new ReceiptPrinter(db);

    const shift = await cashSvc.openShift(userId, 500000);
    shiftId = shift.id;
  });

  afterEach(() => {
    db.close();
  });

  it('voids deposit invoice, refunds into active open shift, restores parts, and locks cancelled repairs', async () => {
    const screenProd = await productsSvc.createProduct(
      {
        name_ar: 'شاشة ايفون 13 أصلية',
        category_name: 'قطع غيار',
        variants: [
          {
            name: 'أصلي',
            sale_price: 250000,
            cost_price: 150000,
            initial_stock: 3,
            min_stock: 1,
            barcodes: ['SCR-IP13-001'],
          },
        ],
      } as any,
      userId
    );
    const variantId = screenProd.variants[0].id;

    // 1. استلام أمر صيانة بعربون 500 ج.م في الوردية الأولى
    const order = await repairsSvc.create(
      {
        customerName: 'عميل اختبار الإلغاء',
        customerPhone: '01000000001',
        deviceBrand: 'Apple',
        deviceModel: 'iPhone 13',
        reportedIssue: 'كسر شاشة',
        estimatedCost: 300000,
        depositAmount: 50000,
        depositMethod: 'cash',
      },
      userId,
      shiftId
    );

    // إضافة قطعة غيار (تخصم 1 من المخزون)
    await repairsSvc.addPart(
      {
        repairId: order.id,
        variantId,
        itemName: 'شاشة ايفون 13 أصلية',
        qty: 1,
        unitCost: 150000,
        unitPrice: 250000,
      },
      userId
    );
    expect(productsSvc.getProductDetails(screenProd.id).variants[0].total_stock).toBe(2);

    // 2. إغلاق الوردية الأولى وفتح وردية ثانية قبل الإلغاء
    await cashSvc.closeShift(shiftId, 550000, 'إغلاق الوردية الأولى', userId);
    const shift2 = await cashSvc.openShift(userId, 100000, 'الوردية الثانية');

    // 3. إلغاء أمر الصيانة
    const cancelled = await repairsSvc.updateStatus(order.id, 'cancelled', userId, 'تعذر الإصلاح');
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.paidAmount).toBe(0);
    expect(cancelled.partsCost).toBe(0);
    expect(cancelled.totalCost).toBe(0);

    // التحقق من إلغاء فاتورة العربون في sales (عدم تضخم الإيرادات)
    const depSale = db.prepare('SELECT status FROM sales WHERE id = ?').get(order.depositInvoiceId) as any;
    expect(depSale.status).toBe('voided');

    // التحقق من رجوع قطعة الغيار للمخزون
    expect(productsSvc.getProductDetails(screenProd.id).variants[0].total_stock).toBe(3);

    // التحقق من تسجيل رد العربون في الوردية المفتوحة الثانية وليس الأولى المغلقة
    const refundRow = db
      .prepare("SELECT shift_id, amount FROM cash_movements WHERE ref_type = 'repair_cancel' AND ref_id = ?")
      .get(order.id) as any;
    expect(refundRow).toBeDefined();
    expect(refundRow.shift_id).toBe(shift2.id);
    expect(refundRow.amount).toBe(-50000);

    // التحقق من أن تقرير التدفق النقدي لا يخصم repair_cancel بشكل مزدوج
    const today = new Date().toISOString().slice(0, 10);
    const cashFlow = reportsSvc.getCashFlowSummary({ startDate: today, endDate: today });
    expect(cashFlow.inflows.cash_sales).toBe(0);
    expect(cashFlow.outflows.cash_refunds).toBe(0);

    // منع تسليم أو تعديل أو إعادة فتح الأمر الملغي
    await expect(
      repairsSvc.deliverAndSettle({ id: order.id, userId, shiftId: shift2.id })
    ).rejects.toThrow();
    await expect(repairsSvc.updateStatus(order.id, 'in_progress', userId)).rejects.toThrow();
    await expect(repairsSvc.update(order.id, { laborCost: 10000 }, userId)).rejects.toThrow();
  });

  it('handles overpayment refund on delivery, COGS on prepaid repairs, FIFO multi-batch parts, and excludes REPAIR-SRV', async () => {
    const partProd = await productsSvc.createProduct(
      {
        name_ar: 'بطارية سامسونج S23',
        category_name: 'قطع غيار',
        variants: [
          {
            name: 'أصلي',
            sale_price: 50000,
            cost_price: 20000,
            initial_stock: 2,
            barcodes: ['BAT-S23-001'],
          },
        ],
      } as any,
      userId
    );
    const variantId = partProd.variants[0].id;
    // إضافة دفعة ثانية بسعر تكلفة مختلف لاختبار FIFO
    db.prepare(
      `INSERT INTO batches (uuid, variant_id, batch_no, unit_cost, qty_remaining, received_at, updated_at)
       VALUES ('b2-uuid', ?, 'B2', 30000, 3, datetime('now', '+1 minute'), datetime('now'))`
    ).run(variantId);

    // 1. أمر صيانة مدفوع عربونه بالكامل 1000 ج.م
    const prepaidOrder = await repairsSvc.create(
      {
        customerName: 'سارة محمود',
        customerPhone: '01098765432',
        deviceBrand: 'Samsung',
        deviceModel: 'S23',
        reportedIssue: 'تغيير بطارية',
        estimatedCost: 100000,
        depositAmount: 100000,
        depositMethod: 'cash',
      },
      userId,
      shiftId
    );

    // التحقق من استبعاد صنف REPAIR-SRV من نتائج searchProducts
    const searchAll = await productsSvc.searchProducts('');
    expect(searchAll.some((p) => p.variants.some((v) => v.sku === 'REPAIR-SRV'))).toBe(false);

    // خصم 3 بطاريات (2 من الدفعة الأولى بتكلفة 20000 + 1 من الدفعة الثانية بتكلفة 30000 = 70000)
    await repairsSvc.addPart(
      {
        repairId: prepaidOrder.id,
        variantId,
        itemName: 'بطارية سامسونج S23',
        qty: 3,
        unitCost: 0,
        unitPrice: 20000,
      },
      userId
    );
    expect(productsSvc.getProductDetails(partProd.id).variants[0].total_stock).toBe(2);

    // محاولة خصم كمية أكبر من المتاح تُرجع رسالة واضحة
    await expect(
      repairsSvc.addPart(
        {
          repairId: prepaidOrder.id,
          variantId,
          itemName: 'بطارية سامسونج S23',
          qty: 5,
          unitCost: 0,
          unitPrice: 20000,
        },
        userId
      )
    ).rejects.toThrow(/الرصيد المتاح/);

    // تسليم الأمر مع خصم يجعل الصافي (60000 + 20000 - 0 = 80000) أقل من العربون (100000) -> رد فائض 20000
    const delivered = await repairsSvc.deliverAndSettle({
      id: prepaidOrder.id,
      finalLaborCost: 20000,
      discountAmount: 0,
      paymentMethod: 'cash',
      userId,
      shiftId,
    });
    expect(delivered.status).toBe('delivered');
    expect(delivered.totalCost).toBe(80000);
    expect(delivered.paidAmount).toBe(80000);
    expect(delivered.remainingAmount).toBe(0);

    // التحقق من حركة رد الفائض 20000
    const overpayRow = db
      .prepare("SELECT amount FROM cash_movements WHERE ref_type = 'repair_overpayment_refund' AND ref_id = ?")
      .get(prepaidOrder.id) as any;
    expect(overpayRow).toBeDefined();
    expect(overpayRow.amount).toBe(-20000);

    // التحقق من تسجيل تكلفة قطع الغيار (COGS = 70000) على بند فاتورة العربون
    const depItem = db
      .prepare('SELECT unit_cost FROM sale_items WHERE sale_id = ?')
      .get(prepaidOrder.depositInvoiceId) as any;
    expect(depItem.unit_cost).toBe(70000);

    // منع تعديل أو إلغاء الأمر بعد التسليم
    await expect(repairsSvc.updateStatus(prepaidOrder.id, 'cancelled', userId)).rejects.toThrow();
    await expect(repairsSvc.update(prepaidOrder.id, { laborCost: 0 }, userId)).rejects.toThrow();
  });

  it('tracks full IMEI lifecycle across Serials, POS barcode scan, Sales, Returns, Void, and Receipts', async () => {
    const phoneProd = await productsSvc.createProduct(
      {
        name_ar: 'آيفون 15 برو ماكس 256 جيجا',
        category_name: 'هواتف ذكية',
        variants: [
          {
            name: 'تيتانيوم طبيعي',
            sale_price: 5500000,
            cost_price: 4900000,
            initial_stock: 2,
            barcodes: ['IPH15PM-SKU'],
          },
        ],
      } as any,
      userId
    );
    const variantId = phoneProd.variants[0].id;

    // 1. تسجيل سيريال مع فحص قواعد التحقق
    const serial = await serialsSvc.create(
      {
        variantId,
        imei1: '356789012345678',
        imei2: '356789012345679',
        condition: 'new',
        batteryHealth: 100,
        warrantyMonths: 12,
      },
      userId
    );
    expect(serial.status).toBe('in_stock');

    // رفض تكرار IMEI أو تطابق IMEI1 و IMEI2 أو بطارية غير صالحة
    await expect(
      serialsSvc.create({ variantId, imei1: '356789012345678' }, userId)
    ).rejects.toThrow();
    await expect(
      serialsSvc.create({ variantId, imei1: '356789012345999', imei2: '356789012345999' }, userId)
    ).rejects.toThrow();
    await expect(
      serialsSvc.create({ variantId, imei1: '356789012345888', batteryHealth: 150 }, userId)
    ).rejects.toThrow();

    // 2. مسح الـ IMEI في نقطة البيع POS عبر getProductByBarcode
    const lookup = await productsSvc.getProductByBarcode('356789012345678');
    expect(lookup).not.toBeNull();
    expect(lookup!.matched_serial?.id).toBe(serial.id);
    expect(lookup!.matched_serial?.imei1).toBe('356789012345678');
    expect(lookup!.matched_serial?.warrantyMonths).toBe(12);

    // 3. بيع الجهاز عبر SalesService مع ملاحظة محفظة إلكترونية
    const sale = await salesSvc.createSale(
      {
        items: [
          {
            variant_id: variantId,
            qty: 1,
            unit_price: 5500000,
            discount_amount: 0,
            serial_id: serial.id,
            serial_imei: serial.imei1,
          },
        ],
        payments: [{ method: 'wallet', amount: 5500000, note: 'فودافون كاش (01011223344)' }],
        discount_amount: 0,
      },
      userId,
      shiftId
    );

    expect(sale.items?.[0].serial_imei).toBe('356789012345678');
    expect(sale.items?.[0].warranty_months).toBe(12);
    expect(sale.notes).toContain('فودافون كاش (01011223344)');

    // التحقق من تحول حالة السيريال إلى sold وربطه بالفاتورة وحساب تاريخ انتهاء الضمان
    const soldSerial = await serialsSvc.getById(serial.id);
    expect(soldSerial?.status).toBe('sold');
    expect(soldSerial?.invoiceNo).toBe(sale.invoice_no);
    expect(soldSerial?.warrantyExpiresAt).toBeTruthy();

    // التحقق من طباعة IMEI والضمان في قالب الإيصال الحراري
    const receiptHtml = printer.generateReceiptHtml(sale);
    expect(receiptHtml).toContain('356789012345678');
    expect(receiptHtml).toContain('ضمان 12 شهر');
    expect(receiptHtml).toContain('فودافون كاش');

    // منع بيع نفس الـ IMEI مجدداً
    await expect(productsSvc.getProductByBarcode('356789012345678')).rejects.toThrow(/غير متاح للبيع/);

    // 4. إرجاع الجهاز بحالة سليمة -> يعود السيريال إلى in_stock ويُصفّر sale_item_id
    await returnsSvc.createReturn({
      sale_id: sale.id,
      user_id: userId,
      shift_id: shiftId,
      refund_method: 'cash',
      reason: 'استبدال',
      items: [{ sale_item_id: sale.items![0].id, qty: 1, condition: 'good' }],
    });
    const restockedSerial = await serialsSvc.getById(serial.id);
    expect(restockedSerial?.status).toBe('in_stock');
    expect(restockedSerial?.saleItemId).toBeNull();

    // 5. بيع نفس الجهاز مرة ثانية ثم إلغاء الفاتورة (voidSale) -> يعود السيريال إلى in_stock
    const sale2 = await salesSvc.createSale(
      {
        items: [{ variant_id: variantId, qty: 1, unit_price: 5500000, discount_amount: 0, serial_id: serial.id }],
        payments: [{ method: 'cash', amount: 5500000 }],
        discount_amount: 0,
      },
      userId,
      shiftId
    );
    expect((await serialsSvc.getById(serial.id))?.status).toBe('sold');

    await salesSvc.voidSale(sale2.id, userId, 'إلغاء تجربة');
    const afterVoidSerial = await serialsSvc.getById(serial.id);
    expect(afterVoidSerial?.status).toBe('in_stock');
    expect(afterVoidSerial?.saleItemId).toBeNull();
  });

  it('enforces used phone KYC rules, buy-back reactivation, wallet validation, and cash-flow categorization', async () => {
    // 1. التحقق من رفض العمولات السالبة أو عمولة سحب أكبر من المبلغ
    expect(() =>
      walletsSvc.create({
        wallet_type: 'vodafone_cash',
        tx_type: 'cash_in',
        amount: 10000,
        fee_commission: -500,
        user_id: userId,
        shift_id: shiftId,
      })
    ).toThrow();

    expect(() =>
      walletsSvc.create({
        wallet_type: 'vodafone_cash',
        tx_type: 'cash_out',
        amount: 10000,
        fee_commission: 15000,
        user_id: userId,
        shift_id: shiftId,
      })
    ).toThrow();

    // 2. شراء هاتف مستعمل (USE-1001)
    const used1 = usedPhonesSvc.create({
      seller_name: 'محمد أحمد علي',
      seller_phone: '01112223334',
      seller_national_id: '29501011234567',
      device_brand: 'Apple',
      device_model: 'iPhone 12',
      imei_1: '359000111222333',
      device_condition: 'بطارية 88%',
      purchase_price: 1200000,
      suggested_sale_price: 1450000,
      deduct_from_cash: true,
      add_to_inventory: true,
      user_id: userId,
      shift_id: shiftId,
    });
    expect(used1.purchase_code).toBe('USE-1001');

    // منع شراء نفس الـ IMEI وهو ما زال بالمخزون
    expect(() =>
      usedPhonesSvc.create({
        seller_name: 'شخص آخر',
        seller_phone: '01200000000',
        device_brand: 'Apple',
        device_model: 'iPhone 12',
        imei_1: '359000111222333',
        purchase_price: 1100000,
        suggested_sale_price: 1350000,
        user_id: userId,
        shift_id: shiftId,
      })
    ).toThrow(/مسجل بالفعل ومتاح في المخزون/);

    // تصنيف شراء الهاتف المستعمل ضمن cash_purchases في تقرير التدفق النقدي
    const today = new Date().toISOString().slice(0, 10);
    const cf = reportsSvc.getCashFlowSummary({ startDate: today, endDate: today });
    expect(cf.outflows.cash_purchases).toBe(1200000);
    expect(cf.outflows.cash_withdrawals).toBe(0);

    // بيع الهاتف المستعمل عبر POS (يرتبط بالسيريال تلقائياً) ثم إعادة شرائه من عميل آخر
    const foundUsed = await productsSvc.getProductByBarcode('359000111222333');
    expect(foundUsed).not.toBeNull();
    await salesSvc.createSale(
      {
        items: [{ variant_id: foundUsed!.variant.id, qty: 1, unit_price: 1450000, discount_amount: 0 }],
        payments: [{ method: 'cash', amount: 1450000 }],
        discount_amount: 0,
      },
      userId,
      shiftId
    );
    const soldUsedSerial = (await serialsSvc.list({ search: '359000111222333' }))[0];
    expect(soldUsedSerial.status).toBe('sold');

    // إعادة شراء نفس الهاتف المستعمل (Buy-back) يُعيد تفعيل السيريال لحالة in_stock بنجاح
    const used2 = usedPhonesSvc.create({
      seller_name: 'عميل عائد',
      seller_phone: '01555666777',
      device_brand: 'Apple',
      device_model: 'iPhone 12',
      imei_1: '359000111222333',
      purchase_price: 1050000,
      suggested_sale_price: 1300000,
      deduct_from_cash: true,
      add_to_inventory: true,
      user_id: userId,
      shift_id: shiftId,
    });
    expect(used2.purchase_code).toBe('USE-1002');
    const reactivatedSerial = (await serialsSvc.list({ search: '359000111222333' }))[0];
    expect(reactivatedSerial.status).toBe('in_stock');
    expect(reactivatedSerial.saleItemId).toBeNull();
  });

  it('renders repair receipt parts and cancelled badge cleanly', async () => {
    const order = await repairsSvc.create(
      {
        customerName: 'عميل طباعة',
        customerPhone: '01012312312',
        deviceBrand: 'Xiaomi',
        deviceModel: 'Note 13',
        reportedIssue: 'سوكت شحن',
        estimatedCost: 25000,
        depositAmount: 10000,
      },
      userId,
      shiftId
    );
    const cancelled = await repairsSvc.updateStatus(order.id, 'cancelled', userId);
    const html = printer.generateRepairReceiptHtml(cancelled);
    expect(html).toContain('إيصال إلغاء / تعذر إصلاح');
    expect(html).toContain('ملغي / تم رد العربون');
  });
});
