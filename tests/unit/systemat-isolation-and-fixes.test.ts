import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/db/migrator';
import {
  getTenantDatabasePath,
  wipeOperationalDataInPlace,
  closeDatabase,
} from '../../src/main/db/connection';
import { AuthService } from '../../src/main/services/auth.service';
import { CashService } from '../../src/main/services/cash.service';
import { ProductsService } from '../../src/main/services/products.service';
import { SettingsService } from '../../src/main/services/settings.service';
import { WalletsService } from '../../src/main/services/wallets.service';
import { UsedPhonesService } from '../../src/main/services/used-phones.service';
import { SerialsService } from '../../src/main/services/serials.service';
import { SalesService } from '../../src/main/services/sales.service';
import { ReturnsService } from '../../src/main/services/returns.service';
import { ReceiptPrinter } from '../../src/main/printing/receipt-printer';
import { formatMoney, configureMoneyFormat } from '../../src/shared/utils/money';
import { USER_ROLES } from '../../src/shared/constants/roles';

describe('Systemat Audit Fixes — Isolation, Domain Services, Financials & Printing', () => {
  let db: Database.Database;
  let userId: number;
  let shiftId: number;

  beforeEach(async () => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);

    const authSvc = new AuthService(db);
    const user = authSvc.createUser({
      username: 'manager_test',
      display_name: 'مدير الاختبار',
      password: 'password123',
      pin: '4321',
      role: USER_ROLES.MANAGER,
    });
    userId = user.id;

    const cashSvc = new CashService(db);
    const shift = await cashSvc.openShift(userId, 100000);
    shiftId = shift.id;
  });

  afterEach(() => {
    db.close();
    configureMoneyFormat('ج.م', 2);
  });

  it('isolates per-tenant SQLite file paths and cleans operational tables cleanly', () => {
    const pathA = getTenantDatabasePath('tenant-store-A');
    const pathB = getTenantDatabasePath('tenant-store-B');
    expect(pathA).not.toBe(pathB);
    expect(pathA).toContain('stores');
    expect(pathB).toContain('stores');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'systemat-iso-'));
    try {
      const fileA = path.join(tmpDir, 'store_a.db');
      const fileB = path.join(tmpDir, 'store_b.db');

      const dbA = new Database(fileA);
      const dbB = new Database(fileB);
      runMigrations(dbA);
      runMigrations(dbB);

      dbA
        .prepare(
          `INSERT INTO customers (uuid, name, phone, created_at, updated_at)
           VALUES ('c-a', 'عميل المتجر أ', '01011111111', datetime('now'), datetime('now'))`
        )
        .run();
      const countInB = (dbB.prepare('SELECT COUNT(*) AS cnt FROM customers').get() as { cnt: number }).cnt;
      expect(countInB).toBe(0);

      wipeOperationalDataInPlace(dbA);
      const countAfterWipe = (dbA.prepare('SELECT COUNT(*) AS cnt FROM customers').get() as { cnt: number }).cnt;
      expect(countAfterWipe).toBe(0);

      dbA.close();
      dbB.close();
      closeDatabase();
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Windows temp cleanup fallback
      }
    }
  });

  it('syncs settings key aliases bidirectionally and applies dynamic currency format', () => {
    const settingsSvc = new SettingsService(db);
    settingsSvc.set('tax_number', 'TAX-998877', userId);
    expect(settingsSvc.get('tax_registration_no')).toBe('TAX-998877');

    settingsSvc.set('max_failed_attempts', '7', userId);
    expect(settingsSvc.get('max_login_attempts')).toBe('7');

    settingsSvc.set('currency', 'ر.س', userId);
    settingsSvc.set('decimal_places', '2', userId);
    expect(formatMoney(12550)).toContain('ر.س');
  });

  it('records wallet transactions with cash drawer integration and accurate summary', () => {
    const walletsSvc = new WalletsService(db);
    walletsSvc.create({
      wallet_type: 'vodafone_cash',
      tx_type: 'cash_in',
      amount: 50000,
      fee_commission: 500,
      customer_phone: '01099998888',
      user_id: userId,
      shift_id: shiftId,
    });
    walletsSvc.create({
      wallet_type: 'instapay',
      tx_type: 'cash_out',
      amount: 20000,
      fee_commission: 300,
      customer_phone: '01077776666',
      user_id: userId,
      shift_id: shiftId,
    });

    const summary = walletsSvc.getSummary(shiftId);
    expect(summary.total_cash_in).toBe(50000);
    expect(summary.total_cash_out).toBe(20000);
    expect(summary.total_commissions).toBe(800);
    expect(summary.transactions_count).toBe(2);
  });

  it('records used phone KYC purchase, deducts cash, and creates stock + device serial', async () => {
    const usedSvc = new UsedPhonesService(db);
    const serialsSvc = new SerialsService(db);

    const record = usedSvc.create({
      seller_name: 'أحمد علي',
      seller_national_id: '29901011234567',
      seller_phone: '01122334455',
      device_brand: 'Apple',
      device_model: 'iPhone 14 Pro',
      imei_1: '356789012345678',
      device_condition: 'بطارية 91% بحالة ممتازة',
      purchase_price: 2800000,
      suggested_sale_price: 3150000,
      deduct_from_cash: true,
      add_to_inventory: true,
      user_id: userId,
      shift_id: shiftId,
    });

    expect(record.id).toBeGreaterThan(0);
    expect(record.imei_1).toBe('356789012345678');

    // التأكد أن SerialsService.list() و getByImei() لا ينهاران بسبب pv.variant_name
    const allSerials = await serialsSvc.list({ search: '356789012345678' });
    expect(allSerials.length).toBe(1);
    const found = await serialsSvc.getByImei('356789012345678');
    expect(found?.imei1).toBe('356789012345678');
    expect(found?.productName).toContain('iPhone 14 Pro');
  });

  it('prorates global invoice discount on returns and blocks voiding a sale after return', async () => {
    const productsSvc = new ProductsService(db);
    const categoryId = productsSvc.getOrCreateCategory('إكسسوارات');
    const createdProduct = await productsSvc.createProduct(
      {
        name_ar: 'شاحن أصلي 20W',
        category_id: categoryId,
        unit: 'قطعة',
        variants: [
          {
            variant_name: 'الافتراضي',
            selling_price: 10000,
            cost_price: 6000,
          },
        ],
      },
      userId
    );
    const variantId = createdProduct.variants![0].id;
    db.prepare(
      `INSERT INTO batches (variant_id, batch_no, unit_cost, qty_remaining, received_at)
       VALUES (?, 'BATCH-ISO-10', 6000, 10, datetime('now'))`
    ).run(variantId);

    const salesSvc = new SalesService(db);
    const returnsSvc = new ReturnsService(db);

    // بيع قطعتين × 100 جنيه = 200 جنيه مع خصم كلي 20 جنيه => صافي 180 جنيه
    const sale = salesSvc.createSaleSync(
      {
        items: [{ variant_id: variantId, qty: 2, unit_price: 10000, discount_amount: 0 }],
        discount_amount: 2000,
        payments: [{ method: 'cash', amount: 18000 }],
      },
      userId,
      shiftId
    );
    expect(sale.total).toBe(18000);

    // إرجاع قطعة واحدة => يجب أن يكون المسترد 90 جنيه (9000 قرش) وليس 100 جنيه!
    const saleItemId = sale.items![0].id;
    const ret = await returnsSvc.createReturn({
      sale_id: sale.id,
      items: [{ sale_item_id: saleItemId, qty: 1, condition: 'good' }],
      refund_method: 'cash',
      reason: 'تغيير رغبة العميل',
      user_id: userId,
      shift_id: shiftId,
    });
    expect(ret.total_refund).toBe(9000);

    // منع إلغاء الفاتورة بعد وجود مرتجع عليها
    await expect(salesSvc.voidSale(sale.id, userId, 'محاولة إلغاء بعد مرتجع')).rejects.toThrow();
  });

  it('escapes HTML/XSS in receipts and supports inline Data URL store_logo cleanly', () => {
    const settingsSvc = new SettingsService(db);
    const fakeLogo =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    settingsSvc.set('store_name', 'محل <script>alert(1)</script> النور', userId);
    settingsSvc.set('store_logo', fakeLogo, userId);
    settingsSvc.set('receipt_show_logo', '1', userId);
    settingsSvc.set('business_type', 'vet_pharmacy', userId);

    const printer = new ReceiptPrinter(db);
    const html = printer.generateReceiptHtml({
      id: 1,
      uuid: 'sale-xss',
      invoice_no: 'INV-100',
      shift_id: shiftId,
      user_id: userId,
      subtotal: 10000,
      discount_amount: 0,
      tax_amount: 0,
      total: 10000,
      status: 'completed',
      created_at: new Date().toISOString(),
      items: [
        {
          id: 1,
          sale_id: 1,
          variant_id: 1,
          product_name: 'دواء <img src=x onerror=alert(1)>',
          variant_name: 'الافتراضي',
          qty: 1,
          unit_price: 10000,
          discount_amount: 0,
          line_total: 10000,
        },
      ],
      payments: [{ id: 1, sale_id: 1, method: 'cash', amount: 10000 }],
    } as any);

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain(fakeLogo);
    expect(html).toContain('Vetra');
    expect(html).not.toContain('#FF95A5');
  });
});
