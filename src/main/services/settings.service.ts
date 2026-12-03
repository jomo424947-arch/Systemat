/**
 * خدمة الإعدادات العامة (Settings Service)
 * تدير: CRUD إعدادات المحل والنظام وسياسات البيع وتهيئة نقطة البيع والعملة الديناميكية
 * وتوحد المفاتيح المترادفة دون أي نصوص ثابتة موروثة من قوالب الموبايلات أو التجميل
 */

import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { SettingItem, SettingsMap, SettingUpdate } from '../../shared/types/settings.types';
import { auditService as globalAuditService, AuditService } from './audit.service';
import { configureMoneyFormat } from '../../shared/utils/money';

const KEY_ALIASES: Record<string, string[]> = {
  tax_number: ['tax_registration_no'],
  tax_registration_no: ['tax_number'],
  max_failed_attempts: ['max_login_attempts'],
  max_login_attempts: ['max_failed_attempts'],
  lockout_duration_minutes: ['lockout_minutes'],
  lockout_minutes: ['lockout_duration_minutes'],
  max_cashier_discount: ['max_cashier_discount_percent'],
  max_cashier_discount_percent: ['max_cashier_discount'],
  currency: ['currency_symbol'],
  currency_symbol: ['currency'],
};

export class SettingsService {
  private db?: Database.Database;
  private auditService: AuditService;

  constructor(db?: Database.Database, audit?: AuditService) {
    this.db = db;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  getAll(): SettingsMap {
    const db = this.getDb();
    const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    const map: SettingsMap = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }

    // مزامنة تنسيق العملة النشط في الذاكرة
    if (map.currency || map.decimal_places) {
      configureMoneyFormat(
        map.currency || map.currency_symbol || 'ج.م',
        map.decimal_places !== undefined ? parseInt(map.decimal_places, 10) : 2
      );
    }

    return map;
  }

  getAllDetailed(): SettingItem[] {
    const db = this.getDb();
    return db.prepare('SELECT key, value, updated_at FROM settings ORDER BY key ASC').all() as SettingItem[];
  }

  get(key: string): string | null {
    const db = this.getDb();
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    if (row?.value !== undefined && row.value !== '') {
      return row.value;
    }
    const aliases = KEY_ALIASES[key];
    if (aliases) {
      for (const alias of aliases) {
        const alt = db.prepare('SELECT value FROM settings WHERE key = ?').get(alias) as { value: string } | undefined;
        if (alt?.value !== undefined && alt.value !== '') return alt.value;
      }
    }
    return row?.value ?? null;
  }

  getNumber(key: string, defaultValue: number = 0): number {
    const val = this.get(key);
    if (val === null || val === '') return defaultValue;
    const parsed = Number(val);
    return isNaN(parsed) ? defaultValue : parsed;
  }

  getBoolean(key: string, defaultValue: boolean = false): boolean {
    const val = this.get(key);
    if (val === null || val === '') return defaultValue;
    return val === '1' || val === 'true';
  }

  set(key: string, value: string, userId?: number): void {
    const db = this.getDb();
    const oldValue = this.get(key);

    const upsertStmt = db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);

    upsertStmt.run(key, value);

    // توحيد المفاتيح المترادفة تلقائياً لمنع التعارض بين المكونات والخدمات
    const aliases = KEY_ALIASES[key];
    if (aliases) {
      for (const alias of aliases) {
        upsertStmt.run(alias, value);
      }
    }

    if (key === 'currency' || key === 'currency_symbol') {
      configureMoneyFormat(value);
    } else if (key === 'decimal_places') {
      configureMoneyFormat(undefined, parseInt(value, 10));
    }

    if (userId) {
      this.auditService.log({
        userId,
        action: 'UPDATE_SETTING',
        entityType: 'settings',
        entityId: 0,
        details: { key, old_value: oldValue, new_value: value },
      });
    }
  }

  bulkUpdate(updates: SettingUpdate[], userId?: number): void {
    const db = this.getDb();
    const bulkTx = db.transaction(() => {
      for (const update of updates) {
        this.set(update.key, update.value, userId);
      }
    });
    bulkTx();
  }

  delete(key: string, userId?: number): boolean {
    const db = this.getDb();
    const result = db.prepare('DELETE FROM settings WHERE key = ?').run(key);

    if (userId && result.changes > 0) {
      this.auditService.log({
        userId,
        action: 'DELETE_SETTING',
        entityType: 'settings',
        entityId: 0,
        details: { key },
      });
    }

    return result.changes > 0;
  }

  resetDefaults(): void {
    const db = this.getDb();
    const currentName = this.get('store_name');
    const defaults: Record<string, string> = {
      store_name: currentName && currentName.trim() ? currentName : 'متجري — سيستمات',
      store_name_en: 'My Store',
      store_phone: '',
      store_whatsapp: '',
      store_address: '',
      store_logo: '',
      store_logo_path: '',
      receipt_show_logo: '1',
      currency: 'ج.م',
      currency_symbol: 'ج.م',
      tax_rate: '0',
      tax_number: '',
      tax_registration_no: '',
      commercial_register_no: '',
      receipt_header: 'أهلاً بكم في متجرنا',
      receipt_footer: 'شكراً لزيارتكم ونسعد بخدمتكم دائماً',
      receipt_width_mm: '80',
      receipt_copies: '1',
      receipt_show_tax_no: '0',
      auto_print_receipt: '1',
      printer_name: '',
      barcode_printer_name: '',
      barcode_label_width_mm: '38',
      barcode_label_height_mm: '25',
      auto_open_drawer_on_cash_sale: '1',
      barcode_scan_increase_qty: '1',
      allow_zero_stock_sale: '0',
      max_cashier_discount: '5',
      max_cashier_discount_percent: '5',
      low_stock_threshold: '5',
      expiry_alert_days: '30,60,90',
      return_window_days: '14',
      require_manager_return: '1',
      dead_stock_days: '90',
      warranty_default_days: '30',
      auto_lock_minutes: '5',
      max_login_attempts: '5',
      max_failed_attempts: '5',
      lockout_minutes: '15',
      lockout_duration_minutes: '15',
      backup_retention_days: '30',
      audit_retention_days: '90',
      theme: 'dark',
      decimal_places: '2',
      auto_backup_enabled: '1',
      auto_backup_path: '',
      backup_interval_hours: '24',
      max_cashier_expense_limit: '10000',
    };

    const tx = db.transaction(() => {
      for (const [key, value] of Object.entries(defaults)) {
        db.prepare(`
          INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `).run(key, value);
      }
    });

    tx();
  }
}

export const settingsService = new SettingsService();
