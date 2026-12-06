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

  private resolveUserId(db: Database.Database, proposedUserId?: number): number {
    if (proposedUserId && proposedUserId > 0) {
      const u = db.prepare('SELECT id FROM users WHERE id = ?').get(proposedUserId) as { id: number } | undefined;
      if (u) return u.id;
    }
    const firstUser = db.prepare('SELECT id FROM users ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    return firstUser ? firstUser.id : 1;
  }

  public create(input: CreateUsedPhonePurchaseInput): UsedPhonePurchase {
    const db = this.getDb();

    if (!input.seller_name?.trim()) {
      throw new Error('اسم البائع مطلوب لتوثيق عقد الشراء');
    }
    if (!input.seller_phone?.trim()) {
      throw new Error('رقم هاتف البائع مطلوب');
    }
    let cleanNid: string | null = null;
    if (input.seller_national_id?.trim()) {
      cleanNid = input.seller_national_id.trim().replace(/\s+/g, '');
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
    const imei2 = input.imei_2?.trim() || null;
    if (imei2 && imei2 === imei1) {
      throw new Error('لا يمكن أن يتطابق رقم IMEI 2 مع رقم IMEI 1');
    }
    if (!Number.isFinite(input.purchase_price) || input.purchase_price < 0) {
      throw new Error('سعر الشراء غير صالح');
    }
    if (
      input.suggested_sale_price !== undefined &&
      (!Number.isFinite(input.suggested_sale_price) || input.suggested_sale_price < 0)
    ) {
      throw new Error('سعر البيع المقترح غير صالح');
    }

    const purchasePrice = Math.round(input.purchase_price);
    const suggestedSalePrice = Math.round(
      input.suggested_sale_price !== undefined && input.suggested_sale_price > 0
        ? input.suggested_sale_price
        : purchasePrice
    );

    return db.transaction(() => {
      const effectiveUserId = this.resolveUserId(db, input.user_id);

      // منع شراء نفس الجهاز المستعمل وهو لا يزال متاحاً بالمخزون بالفعل
      const existingSerial = db
        .prepare('SELECT id, status FROM device_serials WHERE imei_1 = ? OR imei_2 = ?')
        .get(imei1, imei1) as { id: number; status: string } | undefined;
      if (input.add_to_inventory !== false && existingSerial && existingSerial.status === 'in_stock') {
        throw new Error(`الجهاز برقم IMEI (${imei1}) مسجل بالفعل ومتاح في المخزون حالياً`);
      }

      // توليد كود عقد الشراء التسلسلي المحصن ضد التصادم (يبدأ من USE-1001)
      const maxRow = db
        .prepare('SELECT COALESCE(MAX(seq_no), 0) AS max_seq FROM used_phone_purchases')
        .get() as { max_seq: number };
      const counterRow = db
        .prepare("SELECT value FROM counters WHERE name = 'used_purchase_seq'")
        .get() as { value: number } | undefined;
      let seqNo = Math.max(1001, (counterRow?.value ?? 0) + 1, maxRow.max_seq + 1);
      while (
        db
          .prepare('SELECT 1 FROM used_phone_purchases WHERE seq_no = ? OR purchase_code = ?')
          .get(seqNo, `USE-${seqNo}`)
      ) {
        seqNo++;
      }
      db.prepare("INSERT OR REPLACE INTO counters (name, value) VALUES ('used_purchase_seq', ?)").run(seqNo);
      const purchaseCode = `USE-${seqNo}`;
      const uuid = crypto.randomUUID();

      let shiftId = input.shift_id ?? null;
      if (shiftId) {
        const openCheck = db
          .prepare("SELECT id FROM shifts WHERE id = ? AND status = 'open'")
          .get(shiftId) as { id: number } | undefined;
        if (!openCheck) shiftId = null;
      }
      if (input.deduct_from_cash !== false && purchasePrice > 0) {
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
            .run(crypto.randomUUID(), effectiveUserId);
          shiftId = Number(shiftRes.lastInsertRowid);
        }
      }

      const res = db
        .prepare(`
          INSERT INTO used_phone_purchases (
            uuid, seq_no, purchase_code, seller_name, seller_national_id, seller_phone,
            device_brand, device_model, imei_1, imei_2, serial_no, device_condition,
            purchase_price, suggested_sale_price, user_id, shift_id, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        `)
        .run(
          uuid,
          seqNo,
          purchaseCode,
          input.seller_name.trim(),
          cleanNid,
          input.seller_phone.trim(),
          input.device_brand.trim(),
          input.device_model.trim(),
          imei1,
          imei2,
          input.serial_no?.trim() || null,
          input.device_condition?.trim() || 'مستعمل بحالة جيدة',
          purchasePrice,
          suggestedSalePrice,
          effectiveUserId,
          shiftId,
          input.notes?.trim() || null
        );
      const purchaseId = Number(res.lastInsertRowid);

      // خصم قيمة شراء الجهاز المستعمل من الدرج النقدي
      if (input.deduct_from_cash !== false && purchasePrice > 0 && shiftId) {
        db.prepare(`
          INSERT INTO cash_movements (uuid, shift_id, user_id, type, amount, ref_type, ref_id, note, created_at, updated_at)
          VALUES (?, ?, ?, 'withdrawal', ?, 'used_phone_purchase', ?, ?, datetime('now'), datetime('now'))
        `).run(
          crypto.randomUUID(),
          shiftId,
          effectiveUserId,
          -Math.abs(purchasePrice),
          purchaseId,
          `شراء جهاز مستعمل [${purchaseCode}]: ${input.device_brand.trim()} ${input.device_model.trim()} - ${input.seller_name.trim()}`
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
            .prepare("INSERT INTO categories (uuid, name, is_active, created_at, updated_at) VALUES (?, ?, 1, datetime('now'), datetime('now'))")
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
            INSERT INTO product_variants (uuid, product_id, name, sku, sale_price, min_stock, is_active, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, 1, datetime('now'))
          `)
          .run(
            crypto.randomUUID(),
            productId,
            input.device_condition?.trim() || 'مستعمل',
            purchaseCode,
            suggestedSalePrice
          );
        const variantId = Number(varRes.lastInsertRowid);

        // ربط الباركود بالـ IMEI (أو تحريره لو كان مربوطاً بصنف قديم نفد مخزونه، وإضافة كود العقد كبديل احتياطي)
        const existingBarcode = db
          .prepare('SELECT id, variant_id FROM product_barcodes WHERE barcode = ?')
          .get(imei1) as { id: number; variant_id: number } | undefined;
        if (existingBarcode) {
          const oldStock = db
            .prepare('SELECT COALESCE(SUM(qty_remaining), 0) AS qty FROM batches WHERE variant_id = ?')
            .get(existingBarcode.variant_id) as { qty: number };
          if ((oldStock?.qty ?? 0) <= 0) {
            db.prepare(
              "UPDATE product_barcodes SET variant_id = ?, updated_at = datetime('now') WHERE id = ?"
            ).run(variantId, existingBarcode.id);
          } else {
            db.prepare(
              "INSERT OR IGNORE INTO product_barcodes (uuid, variant_id, barcode, is_internal, updated_at) VALUES (?, ?, ?, 1, datetime('now'))"
            ).run(crypto.randomUUID(), variantId, purchaseCode);
          }
        } else {
          db.prepare(
            "INSERT INTO product_barcodes (uuid, variant_id, barcode, is_internal, updated_at) VALUES (?, ?, ?, 1, datetime('now'))"
          ).run(crypto.randomUUID(), variantId, imei1);
        }

        const batchRes = db
          .prepare(`
            INSERT INTO batches (uuid, variant_id, batch_no, expiry_date, unit_cost, qty_remaining, received_at, updated_at)
            VALUES (?, ?, ?, NULL, ?, 0, datetime('now'), datetime('now'))
          `)
          .run(crypto.randomUUID(), variantId, purchaseCode, purchasePrice);
        const batchId = Number(batchRes.lastInsertRowid);

        db.prepare(`
          INSERT INTO stock_movements (uuid, batch_id, type, qty, ref_type, ref_id, user_id, note, created_at)
          VALUES (?, ?, 'purchase', 1, 'used_phone_purchase', ?, ?, ?, datetime('now'))
        `).run(
          crypto.randomUUID(),
          batchId,
          purchaseId,
          effectiveUserId,
          `إدخال جهاز مستعمل للمخزون [${purchaseCode}]`
        );

        // تسجيل في سجل السيريالات أو إعادة تفعيله إذا كان الجهاز مباعاً سابقاً وأعيد شراؤه مستعملاً
        if (existingSerial) {
          db.prepare(`
            UPDATE device_serials
            SET variant_id = ?,
                imei_2 = COALESCE(?, imei_2),
                serial_no = COALESCE(?, serial_no),
                condition = 'used_good',
                status = 'in_stock',
                warranty_months = 0,
                sale_item_id = NULL,
                notes = ?,
                updated_at = datetime('now')
            WHERE id = ?
          `).run(
            variantId,
            imei2,
            input.serial_no?.trim() || null,
            `إعادة شراء مستعمل ${purchaseCode} - البائع: ${input.seller_name.trim()}`,
            existingSerial.id
          );
        } else {
          db.prepare(`
            INSERT INTO device_serials (
              uuid, variant_id, imei_1, imei_2, serial_no, condition, status, warranty_months, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'used_good', 'in_stock', 0, ?, datetime('now'), datetime('now'))
          `).run(
            crypto.randomUUID(),
            variantId,
            imei1,
            imei2,
            input.serial_no?.trim() || null,
            `عقد شراء مستعمل ${purchaseCode} - البائع: ${input.seller_name.trim()}`
          );
        }
      }

      this.auditService.log(
        {
          userId: effectiveUserId,
          action: 'USED_PHONE_PURCHASED',
          entityType: 'used_phone_purchases',
          entityId: purchaseId,
          details: {
            purchase_code: purchaseCode,
            imei_1: imei1,
            purchase_price: purchasePrice,
            seller_name: input.seller_name.trim(),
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
