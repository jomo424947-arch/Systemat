/**
 * خدمة تتبع سيريال الأجهزة وأرقام IMEI (Device Serials & IMEI Tracking Service)
 * تدير: تسجيل الهواتف الفردية، التحقق من عدم تكرار IMEI، تتبع الضمان وصحة البطارية
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import {
  DeviceSerial,
  DeviceCondition,
  CreateDeviceSerialInput,
  DeviceSerialFilters,
  DeviceSerialStatus,
} from '../../shared/types/serials.types';
import { auditService as globalAuditService, AuditService } from './audit.service';

const ALLOWED_CONDITIONS = new Set<DeviceCondition>(['new', 'used_like_new', 'used_good', 'used_fair']);
const ALLOWED_STATUSES = new Set<DeviceSerialStatus>(['in_stock', 'sold', 'in_repair', 'returned', 'reserved']);

const SERIAL_SELECT_SQL = `
  SELECT 
    s.*,
    p.name_ar AS product_name,
    pv.name AS variant_name,
    (SELECT pb.barcode FROM product_barcodes pb WHERE pb.variant_id = pv.id ORDER BY pb.id ASC LIMIT 1) AS barcode,
    sl.created_at AS sold_at,
    sl.invoice_no AS invoice_no,
    c.name AS customer_name
  FROM device_serials s
  JOIN product_variants pv ON pv.id = s.variant_id
  JOIN products p ON p.id = pv.product_id
  LEFT JOIN sale_items si ON si.id = s.sale_item_id
  LEFT JOIN sales sl ON sl.id = si.sale_id AND sl.status = 'completed'
  LEFT JOIN customers c ON c.id = sl.customer_id
`;

function computeWarrantyExpiresAt(soldAt?: string | null, warrantyMonths?: number): string | null {
  if (!soldAt || !warrantyMonths || warrantyMonths <= 0) return null;
  const iso = soldAt.includes('T') ? soldAt : soldAt.replace(' ', 'T') + 'Z';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  d.setUTCMonth(d.getUTCMonth() + warrantyMonths);
  return d.toISOString().slice(0, 10);
}

export class SerialsService {
  private db?: Database.Database;
  private auditService: AuditService;

  constructor(db?: Database.Database, audit?: AuditService) {
    this.db = db;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  /**
   * جلب قائمة السيريالات مع الفلاتر وبيانات البيع والضمان
   */
  public async list(filters?: DeviceSerialFilters): Promise<DeviceSerial[]> {
    const db = this.getDb();
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    if (filters?.variantId) {
      conditions.push('s.variant_id = ?');
      params.push(filters.variantId);
    }

    if (filters?.status) {
      conditions.push('s.status = ?');
      params.push(filters.status);
    }

    if (filters?.condition) {
      conditions.push('s.condition = ?');
      params.push(filters.condition);
    }

    if (filters?.search && filters.search.trim().length > 0) {
      const term = `%${filters.search.trim()}%`;
      conditions.push(
        '(s.imei_1 LIKE ? OR s.imei_2 LIKE ? OR s.serial_no LIKE ? OR p.name_ar LIKE ? OR sl.invoice_no LIKE ? OR c.name LIKE ?)'
      );
      params.push(term, term, term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, filters?.limit ?? 100);

    const sql = `
      ${SERIAL_SELECT_SQL}
      ${whereClause}
      ORDER BY s.id DESC
      LIMIT ?
    `;

    params.push(limit);

    const rows = db.prepare(sql).all(...params) as any[];
    return rows.map((r) => this.mapRow(r));
  }

  /**
   * جلب سيريال واحد بالمعرف
   */
  public async getById(id: number): Promise<DeviceSerial | null> {
    const db = this.getDb();
    const row = db.prepare(`${SERIAL_SELECT_SQL} WHERE s.id = ?`).get(id) as any;
    return row ? this.mapRow(row) : null;
  }

  /**
   * بحث سريع برقم IMEI أو السيريال
   */
  public async search(query: string): Promise<DeviceSerial[]> {
    if (!query || query.trim().length === 0) return [];
    return this.list({ search: query, limit: 20 });
  }

  /**
   * البحث عن سيريال بواسطة IMEI 1 أو IMEI 2 أو السيريال
   */
  public async getByImei(imei: string): Promise<DeviceSerial | null> {
    const db = this.getDb();
    const clean = imei.trim();
    if (!clean) return null;
    const row = db
      .prepare(`${SERIAL_SELECT_SQL} WHERE s.imei_1 = ? OR s.imei_2 = ? OR s.serial_no = ?`)
      .get(clean, clean, clean) as any;

    return row ? this.mapRow(row) : null;
  }

  /**
   * تسجيل سيريال / IMEI جديد لجهاز مع التحقق الكامل من عدم التكرار وصحة البيانات
   */
  public async create(input: CreateDeviceSerialInput, userId: number): Promise<DeviceSerial> {
    const db = this.getDb();

    if (!input.variantId || input.variantId <= 0) {
      throw new Error('يرجى تحديد المنتج / الجهاز المرتبط بهذا الـ IMEI');
    }

    const variant = db
      .prepare('SELECT id FROM product_variants WHERE id = ?')
      .get(input.variantId) as { id: number } | undefined;
    if (!variant) {
      throw new Error(`الصنف المحدد رقم ${input.variantId} غير موجود`);
    }

    const imei1 = input.imei1?.trim();
    if (!imei1) {
      throw new Error('رقم IMEI الأساسي مطلوب');
    }

    const imei2 = input.imei2?.trim() || null;
    if (imei2 && imei2 === imei1) {
      throw new Error('لا يمكن أن يتطابق رقم IMEI 2 مع رقم IMEI 1');
    }

    const condition: DeviceCondition = input.condition ?? 'new';
    if (!ALLOWED_CONDITIONS.has(condition)) {
      throw new Error('حالة الجهاز غير صالحة');
    }

    const batteryHealth =
      input.batteryHealth !== undefined && input.batteryHealth !== null
        ? Math.round(Number(input.batteryHealth))
        : null;
    if (batteryHealth !== null && (!Number.isFinite(batteryHealth) || batteryHealth < 0 || batteryHealth > 100)) {
      throw new Error('نسبة صحة البطارية يجب أن تكون بين 0 و 100');
    }

    const warrantyMonths =
      input.warrantyMonths !== undefined && input.warrantyMonths !== null
        ? Math.round(Number(input.warrantyMonths))
        : 12;
    if (!Number.isFinite(warrantyMonths) || warrantyMonths < 0) {
      throw new Error('مدة الضمان يجب أن تكون صفراً أو أكبر');
    }

    // فحص عدم تكرار IMEI 1 أو IMEI 2
    const existing1 = db
      .prepare('SELECT id FROM device_serials WHERE imei_1 = ? OR imei_2 = ?')
      .get(imei1, imei1);
    if (existing1) {
      throw new Error(`رقم IMEI (${imei1}) مسجل مسبقاً في النظام`);
    }

    if (imei2) {
      const existing2 = db
        .prepare('SELECT id FROM device_serials WHERE imei_1 = ? OR imei_2 = ?')
        .get(imei2, imei2);
      if (existing2) {
        throw new Error(`رقم IMEI 2 (${imei2}) مسجل مسبقاً في النظام`);
      }
    }

    const result = db.prepare(`
      INSERT INTO device_serials (
        uuid, variant_id, imei_1, imei_2, serial_no, battery_health,
        condition, status, warranty_months, notes, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, 'in_stock', ?, ?, datetime('now'), datetime('now')
      )
    `).run(
      crypto.randomUUID(),
      input.variantId,
      imei1,
      imei2,
      input.serialNo?.trim() || null,
      batteryHealth,
      condition,
      warrantyMonths,
      input.notes?.trim() || null
    );

    const newId = Number(result.lastInsertRowid);

    await this.auditService.log({
      userId,
      action: 'serial:create',
      entityType: 'device_serials',
      entityId: newId,
      details: {
        imei1,
        imei2,
        variantId: input.variantId,
        condition,
        warrantyMonths,
      },
    });

    const created = await this.getById(newId);
    return created!;
  }

  /**
   * تحديث حالة السيريال (عند البيع، المرتجع، الصيانة، أو إعادة الإتاحة بالمخزن)
   */
  public async updateStatus(
    id: number,
    status: DeviceSerialStatus,
    saleItemId?: number | null,
    userId?: number
  ): Promise<DeviceSerial> {
    const db = this.getDb();
    if (!ALLOWED_STATUSES.has(status)) {
      throw new Error('حالة السيريال المطلوبة غير صالحة');
    }

    const existing = await this.getById(id);
    if (!existing) {
      throw new Error(`السيريال رقم ${id} غير موجود`);
    }

    const shouldClearSaleLink =
      saleItemId === null || (saleItemId === undefined && (status === 'in_stock' || status === 'returned'));

    if (shouldClearSaleLink) {
      db.prepare(`
        UPDATE device_serials
        SET status = ?, sale_item_id = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(status, id);
    } else {
      db.prepare(`
        UPDATE device_serials
        SET status = ?, sale_item_id = COALESCE(?, sale_item_id), updated_at = datetime('now')
        WHERE id = ?
      `).run(status, saleItemId ?? null, id);
    }

    if (userId) {
      await this.auditService.log({
        userId,
        action: 'serial:update_status',
        entityType: 'device_serials',
        entityId: id,
        details: {
          imei1: existing.imei1,
          oldStatus: existing.status,
          newStatus: status,
          saleItemId: shouldClearSaleLink ? null : (saleItemId ?? existing.saleItemId),
        },
      });
    }

    return (await this.getById(id))!;
  }

  private mapRow(row: any): DeviceSerial {
    const warrantyMonths = row.warranty_months ?? 12;
    const soldAt = row.sold_at ?? null;
    return {
      id: row.id,
      variantId: row.variant_id,
      productName: row.product_name,
      variantName: row.variant_name,
      barcode: row.barcode,
      imei1: row.imei_1,
      imei2: row.imei_2,
      serialNo: row.serial_no,
      batteryHealth: row.battery_health,
      condition: row.condition,
      status: row.status,
      warrantyMonths,
      saleItemId: row.sale_item_id,
      soldAt,
      invoiceNo: row.invoice_no ?? null,
      customerName: row.customer_name ?? null,
      warrantyExpiresAt: computeWarrantyExpiresAt(soldAt, warrantyMonths),
      notes: row.notes,
      createdAt: row.created_at,
    };
  }
}

export const serialsService = new SerialsService();
