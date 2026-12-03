/**
 * خدمة شراء واستبدال الأجهزة المستعملة (Used Phones Trade-In & KYC Service)
 * تدير: توثيق عقود شراء الهواتف المستعملة ببيانات البائع والرقم القومي (14 رقماً)،
 * خصم المبلغ النقدي من الوردية المفتوحة اختيارياً، وإدخال الجهاز تلقائياً إلى المخزون وسجل السيريالات.
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { auditService as globalAuditService, AuditService } from './audit.service';

export interface UsedPhonePurchase {
  id: number;
  uuid: string;
  seq_no: number;
  purchase_code: string;
  seller_name: string;
  seller_national_id?: string | null;
  seller_phone: string;
  device_brand: string;
  device_model: string;
  imei_1: string;
  imei_2?: string | null;
  serial_no?: string | null;
  device_condition?: string | null;
  purchase_price: number; // بالقروش
  suggested_sale_price: number; // بالقروش
  user_id: number;
  user_name?: string;
  shift_id?: number | null;
  notes?: string | null;
  created_at: string;
}

export interface CreateUsedPhonePurchaseInput {
  seller_name: string;
  seller_national_id?: string | null;
  seller_phone: string;
  device_brand: string;
  device_model: string;
  imei_1: string;
  imei_2?: string | null;
  serial_no?: string | null;
  device_condition?: string | null;
  purchase_price: number; // بالقروش
  suggested_sale_price: number; // بالقروش
  deduct_from_cash?: boolean;
  add_to_inventory?: boolean;
  notes?: string | null;
  user_id: number;
  shift_id?: number | null;
}

export class UsedPhonesService {
  private db?: Database.Database;
  private auditService: AuditService;

  constructor(db?: Database.Database, audit?: AuditService) {
    this.db = db;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  public list(filters?: { search?: string; limit?: number }): UsedPhonePurchase[] {
    const db = this.getDb();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters?.search?.trim()) {
      const term = `%${filters.search.trim()}%`;
      conditions.push(
        '(u.purchase_code LIKE ? OR u.seller_name LIKE ? OR u.seller_national_id LIKE ? OR u.seller_phone LIKE ? OR u.imei_1 LIKE ? OR u.device_model LIKE ?)'
      );
      params.push(term, term, term, term, term, term);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, filters?.limit ?? 100);

    return db
      .prepare(`
        SELECT u.*, usr.display_name AS user_name
        FROM used_phone_purchases u
        LEFT JOIN users usr ON u.user_id = usr.id
        ${where}
        ORDER BY u.id DESC
        LIMIT ?
      `)
      .all(...params, limit) as UsedPhonePurchase[];
  }

  public create(input: CreateUsedPhonePurchaseInput): UsedPhonePurchase {
    const db = this.getDb();

    if (!input.seller_name?.trim()) {
      throw new Error('اسم البائع مطلوب لتوثيق عقد الشراء');
    }
    if (!input.seller_phone?.trim()) {
      throw new Error('رقم هاتف البائع مطلوب');
    }
    if (input.seller_national_id?.trim()) {
      const cleanNid = input.seller_national_id.trim().replace(/\s+/g, '');
      if (!/^\d{10,20}$/.test(cleanNid)) {
        throw new Error('الرقم القومي / رقم الهوية غير صالح (يرجى إدخال أرقام فقط، 14 رقماً للهوية المصرية)');
      }
    }
    if (!input.device_brand?.trim() || !input.device_model?.trim()) {
      throw new Error('ماركة وموديل الجهاز مطلوبان');
    }
    const imei1 = input.imei_1?.trim();
    if (!imei1) {
      throw new Error('رقم السيريال / IMEI الأساسي مطلوب');
    }
    if (!Number.isFinite(input.purchase_price) || input.purchase_price < 0) {
      throw new Error('سعر الشراء غير صالح');
    }

    return db.transaction(() => {
      // توليد كود عقد الشراء التسلسلي USE-1001
      db.prepare(`
        INSERT INTO counters (name, value) VALUES ('used_purchase_seq', 1001)
        ON CONFLICT(name) DO UPDATE SET value = value + 1
      `).run();
      const seqRow = db
        .prepare("SELECT value FROM counters WHERE name = 'used_purchase_seq'")
        .get() as { value: number };
      const seqNo = seqRow.value;
      const purchaseCode = `USE-${seqNo}`;
      const uuid = crypto.randomUUID();

      let shiftId = input.shift_id ?? null;
      if (input.deduct_from_cash !== false && input.purchase_price > 0) {
        if (!shiftId) {
          const openShift = db
            .prepare("SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
            .get() as { id: number } | undefined;
          shiftId = openShift?.id ?? null;
        }
        if (!shiftId) {
          const shiftRes = db
            .prepare(
              "INSERT INTO shifts (uuid, user_id, opening_balance, status, opened_at, notes) VALUES (?, ?, 0, 'open', datetime('now'), 'وردية تلقائية لشراء المستعمل')"
            )
            .run(crypto.randomUUID(), input.user_id);
          shiftId = Number(shiftRes.lastInsertRowid);
        }
      }

      const res = db
        .prepare(`
          INSERT INTO used_phone_purchases (
            uuid, seq_no, purchase_code, seller_name, seller_national_id, seller_phone,
            device_brand, device_model, imei_1, imei_2, serial_no, device_condition,
            purchase_price, suggested_sale_price, user_id, shift_id, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `)
        .run(
          uuid,
          seqNo,
          purchaseCode,
          input.seller_name.trim(),
          input.seller_national_id?.trim() || null,
          input.seller_phone.trim(),
          input.device_brand.trim(),
          input.device_model.trim(),
          imei1,
          input.imei_2?.trim() || null,
          input.serial_no?.trim() || null,
          input.device_condition?.trim() || 'مستعمل بحالة جيدة',
          Math.round(input.purchase_price),
          Math.round(input.suggested_sale_price || input.purchase_price),
          input.user_id,
          shiftId,
          input.notes?.trim() || null
        );
      const purchaseId = Number(res.lastInsertRowid);

      // خصم قيمة شراء الجهاز المستعمل من الدرج النقدي
      if (input.deduct_from_cash !== false && input.purchase_price > 0 && shiftId) {
        db.prepare(`
          INSERT INTO cash_movements (shift_id, user_id, type, amount, ref_type, ref_id, note, created_at)
          VALUES (?, ?, 'withdrawal', ?, 'used_phone_purchase', ?, ?, datetime('now'))
        `).run(
          shiftId,
          input.user_id,
          -Math.abs(Math.round(input.purchase_price)),
          purchaseId,
          `شراء جهاز مستعمل [${purchaseCode}]: ${input.device_brand} ${input.device_model} - ${input.seller_name}`
        );
      }

      // إدخال الجهاز تلقائياً إلى المخزون وسجل السيريالات (device_serials) ليكون جاهزاً للبيع
      if (input.add_to_inventory !== false) {
        const catName = 'هواتف مستعملة ومجددة (Used Phones)';
        let catRow = db.prepare('SELECT id FROM categories WHERE name = ?').get(catName) as
          | { id: number }
          | undefined;
        if (!catRow) {
          const catRes = db
            .prepare("INSERT INTO categories (uuid, name, is_active, created_at) VALUES (?, ?, 1, datetime('now'))")
            .run(crypto.randomUUID(), catName);
          catRow = { id: Number(catRes.lastInsertRowid) };
        }

        const productName = `${input.device_brand.trim()} ${input.device_model.trim()} (مستعمل ${purchaseCode})`;
        const prodRes = db
          .prepare(`
            INSERT INTO products (uuid, category_id, name_ar, unit, is_active, created_at, updated_at)
            VALUES (?, ?, ?, 'جهاز', 1, datetime('now'), datetime('now'))
          `)
          .run(crypto.randomUUID(), catRow.id, productName);
        const productId = Number(prodRes.lastInsertRowid);

        const varRes = db
          .prepare(`
            INSERT INTO product_variants (uuid, product_id, name, sku, sale_price, min_stock, is_active)
            VALUES (?, ?, ?, ?, ?, 0, 1)
          `)
          .run(
            crypto.randomUUID(),
            productId,
            input.device_condition?.trim() || 'مستعمل',
            purchaseCode,
            Math.round(input.suggested_sale_price || input.purchase_price)
          );
        const variantId = Number(varRes.lastInsertRowid);

        db.prepare('INSERT OR IGNORE INTO product_barcodes (variant_id, barcode, is_internal) VALUES (?, ?, 1)').run(
          variantId,
          imei1
        );

        const batchRes = db
          .prepare(`
            INSERT INTO batches (uuid, variant_id, batch_no, expiry_date, unit_cost, qty_remaining, received_at, updated_at)
            VALUES (?, ?, ?, NULL, ?, 0, datetime('now'), datetime('now'))
          `)
          .run(crypto.randomUUID(), variantId, purchaseCode, Math.round(input.purchase_price));
        const batchId = Number(batchRes.lastInsertRowid);

        db.prepare(`
          INSERT INTO stock_movements (uuid, batch_id, type, qty, ref_type, ref_id, user_id, note, created_at)
          VALUES (?, ?, 'purchase', 1, 'used_phone_purchase', ?, ?, ?, datetime('now'))
        `).run(
          crypto.randomUUID(),
          batchId,
          purchaseId,
          input.user_id,
          `إدخال جهاز مستعمل للمخزون [${purchaseCode}]`
        );

        // تسجيل في سجل السيريالات إذا لم يكن مكرراً
        const existingSerial = db.prepare('SELECT id FROM device_serials WHERE imei_1 = ?').get(imei1);
        if (!existingSerial) {
          db.prepare(`
            INSERT INTO device_serials (
              variant_id, imei_1, imei_2, serial_no, condition, status, warranty_months, notes, created_at
            ) VALUES (?, ?, ?, ?, 'used_good', 'in_stock', 0, ?, datetime('now'))
          `).run(
            variantId,
            imei1,
            input.imei_2?.trim() || null,
            input.serial_no?.trim() || null,
            `عقد شراء مستعمل ${purchaseCode} - البائع: ${input.seller_name}`
          );
        }
      }

      this.auditService.log(
        {
          userId: input.user_id,
          action: 'USED_PHONE_PURCHASED',
          entityType: 'used_phone_purchases',
          entityId: purchaseId,
          details: {
            purchase_code: purchaseCode,
            imei_1: imei1,
            purchase_price: input.purchase_price,
            seller_name: input.seller_name,
          },
        },
        db
      );

      return db
        .prepare(`
          SELECT u.*, usr.display_name AS user_name
          FROM used_phone_purchases u
          LEFT JOIN users usr ON u.user_id = usr.id
          WHERE u.id = ?
        `)
        .get(purchaseId) as UsedPhonePurchase;
    })();
  }
}

export const usedPhonesService = new UsedPhonesService();
