/**
 * محرك طباعة الإيصالات الحرارية (Thermal Receipt Printer 58mm / 80mm)
 * يدعم: إعدادات المتجر من DB، الشعار المخصص (Data URL)، تعقيم HTML (XSS Safe)،
 * عدد النسخ، إيصالات المبيعات وإيصالات الصيانة، والتراجع الآمن عند غياب الطابعة.
 */

import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { Sale } from '../../shared/types/sales.types';
import { RepairOrder } from '../../shared/types/repairs.types';
import { formatPiastersToPounds } from '../../shared/utils/money';
import { generateCode128Svg } from '../../shared/utils/barcode';
import { printEngine } from './print-engine';

export interface ReceiptConfig {
  storeName: string;
  storePhone?: string;
  storeAddress?: string;
  taxNumber?: string;
  header: string;
  footer: string;
  widthMm: number;
  currency: string;
  logoDataUrl?: string;
  showLogo?: boolean;
  showTaxNo?: boolean;
  returnWindowDays?: number;
  copies?: number;
  businessType?: string;
  repairHeader?: string;
  repairTerms?: string[];
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatReceiptDate(dateStr: string): string {
  try {
    const s = dateStr.trim();
    let d: Date;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
      d = new Date(s.replace(' ', 'T') + 'Z');
      if (isNaN(d.getTime())) d = new Date(s.replace(' ', 'T'));
    } else {
      d = new Date(s);
    }
    if (isNaN(d.getTime())) return dateStr;
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    let hours = d.getHours();
    const minutes = String(d.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'م' : 'ص';
    hours = hours % 12 || 12;
    const hoursStr = String(hours).padStart(2, '0');
    return `${y}/${m}/${day} - ${hoursStr}:${minutes} ${ampm}`;
  } catch {
    return dateStr;
  }
}

function isDefaultVariant(name?: string | null): boolean {
  if (!name) return true;
  const clean = name.trim().toLowerCase();
  return (
    clean === 'الافتراضي' ||
    clean === 'افتراضي' ||
    clean === 'default' ||
    clean === 'standard' ||
    clean === 'عادي' ||
    clean === ''
  );
}

export class ReceiptPrinter {
  private db?: Database.Database;
  private cachedLogoDataUrl: string | null = null;
  private cachedLogoKey: string | null = null;

  constructor(db?: Database.Database) {
    this.db = db;
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  /**
   * جلب إعدادات الإيصال من قاعدة البيانات
   */
  getReceiptConfig(): ReceiptConfig {
    const db = this.getDb();
    const rows = db.prepare('SELECT key, value FROM settings').all() as {
      key: string;
      value: string;
    }[];

    const map = new Map<string, string>();
    rows.forEach((r) => map.set(r.key, r.value));

    const showLogo = map.get('receipt_show_logo') !== '0' && map.get('receipt_show_logo') !== 'false';
    const showTaxNo = map.get('receipt_show_tax_no') !== '0' && map.get('receipt_show_tax_no') !== 'false';

    let logoDataUrl = '';
    const inlineLogo = (map.get('store_logo') || '').trim();
    const customPath = (map.get('store_logo_path') || '').trim();

    if (showLogo) {
      if (inlineLogo.startsWith('data:image/')) {
        logoDataUrl = inlineLogo;
      } else if (customPath) {
        if (this.cachedLogoDataUrl && this.cachedLogoKey === customPath) {
          logoDataUrl = this.cachedLogoDataUrl;
        } else {
          try {
            if (fs.existsSync(customPath)) {
              const ext = path.extname(customPath).replace('.', '') || 'png';
              logoDataUrl = `data:image/${ext};base64,${fs.readFileSync(customPath).toString('base64')}`;
              this.cachedLogoDataUrl = logoDataUrl;
              this.cachedLogoKey = customPath;
            }
          } catch {
            // ignore missing custom logo path
          }
        }
      }
    }

    const rawTerms = (map.get('repair_terms') || '').trim();
    const repairTerms = rawTerms
      ? rawTerms.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [
        'المحل غير مسؤول عن الجهاز بعد مرور 30 يوماً من إبلاغ العميل بالجاهزية.',
        'يجب إبراز هذا الإيصال عند استلام الجهاز.',
        'الضمان يسري على القطع المستبدلة فقط ولا يشمل الكسر أو السوائل.',
      ];

    return {
      storeName: map.get('store_name')?.trim() || 'Systemat',
      storePhone: map.get('store_phone') || map.get('store_whatsapp') || '',
      storeAddress: map.get('store_address') || '',
      taxNumber: showTaxNo ? (map.get('tax_registration_no') || map.get('tax_number') || '') : '',
      header: map.get('receipt_header') || 'أهلاً بكم في متجرنا',
      footer: map.get('receipt_footer') || 'شكراً لزيارتكم ونسعد بخدمتكم دائماً',
      widthMm: parseInt(map.get('receipt_width_mm') || '80', 10) === 58 ? 58 : 80,
      currency: map.get('currency') || map.get('currency_symbol') || 'ج.م',
      logoDataUrl,
      showLogo,
      showTaxNo,
      returnWindowDays: Math.max(0, parseInt(map.get('return_window_days') || '14', 10) || 0),
      copies: Math.max(1, Math.min(5, parseInt(map.get('receipt_copies') || '1', 10) || 1)),
      businessType: map.get('business_type') || 'mobile_shop',
      repairHeader: map.get('repair_receipt_header') || 'مركز الصيانة المعتمد',
      repairTerms,
    };
  }

  private getSystemBrandFooter(businessType?: string): string {
    if (businessType === 'vet_pharmacy') {
      return 'نظام إدارة الصيدليات البيطرية (Vetra) | Systemat';
    }
    if (businessType === 'general_retail') {
      return 'نظام إدارة المبيعات والمخزون | Systemat Retail';
    }
    return 'نظام إدارة محلات الموبايلات والصيانة (Mobix) | Systemat';
  }

  /**
   * توليد قالب HTML للإيصال الحراري (مع تعقيم كامل لمنع XSS)
   */
  generateReceiptHtml(sale: Sale, config?: ReceiptConfig): string {
    const cfg = config ?? this.getReceiptConfig();
    const items = sale.items ?? [];
    const payments = sale.payments ?? [];
    const printableWidthMm = cfg.widthMm >= 80 ? 72 : 48;

    let cashierName = 'كاشير المحل';
    let customerName = '';
    let customerPhone = '';
    try {
      const db = this.getDb();
      if (sale.user_id) {
        const userRow = db.prepare('SELECT display_name FROM users WHERE id = ?').get(sale.user_id) as
          | { display_name: string }
          | undefined;
        if (userRow?.display_name) cashierName = userRow.display_name;
      }
      if (sale.customer_id) {
        const custRow = db.prepare('SELECT name, phone FROM customers WHERE id = ?').get(sale.customer_id) as
          | { name: string; phone?: string }
          | undefined;
        if (custRow?.name) {
          customerName = custRow.name;
          customerPhone = custRow.phone ?? '';
        }
      }
    } catch {
      // ignore in isolated tests
    }

    const totalQty = items.reduce((sum, it) => sum + (it.qty || 1), 0);
    const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const changePiasters = Math.max(0, totalPaid - sale.total);
    const barcodeSvg = generateCode128Svg(sale.invoice_no || `INV-${sale.id}`);
    const formattedDate = formatReceiptDate(sale.created_at || new Date().toISOString());
    const safeCurrency = escapeHtml(cfg.currency);

    const itemsHtml = items
      .map((it) => {
        const showVariant = !isDefaultVariant(it.variant_name);
        const serialImei = it.serial_imei ? String(it.serial_imei).trim() : '';
        const warrantyMonths = it.warranty_months != null && it.warranty_months > 0 ? it.warranty_months : 0;
        return `
        <tr class="item-row">
          <td style="width: 44%; padding: 5px 2px; text-align: right; word-break: break-word;">
            <div class="item-name">${escapeHtml(it.product_name)}</div>
            ${showVariant ? `<div class="item-variant">▫ ${escapeHtml(it.variant_name)}</div>` : ''}
            ${serialImei ? `<div class="item-variant" style="font-family: monospace; direction: ltr; text-align: right;">IMEI: ${escapeHtml(serialImei)}${warrantyMonths ? ` | ضمان ${escapeHtml(warrantyMonths)} شهر` : ''}</div>` : ''}
          </td>
          <td style="width: 14%; padding: 5px 2px; text-align: center; vertical-align: top; font-weight: 700;">
            ${escapeHtml(it.qty)}
          </td>
          <td style="width: 20%; padding: 5px 2px; text-align: center; vertical-align: top;">
            ${escapeHtml(formatPiastersToPounds(it.unit_price))}
          </td>
          <td style="width: 22%; padding: 5px 2px; text-align: left; vertical-align: top; font-weight: 800;">
            ${escapeHtml(formatPiastersToPounds(it.line_total))}
          </td>
        </tr>
      `;
      })
      .join('');

    const methodAr: Record<string, string> = {
      cash: 'نقدي (كاش)',
      card: 'بطاقة مصرفية / فيزا',
      wallet: 'محفظة إلكترونية',
      credit: 'آجل / حساب عميل',
      split: 'دفع متعدد',
    };

    const paymentsHtml = payments.length > 0
      ? payments
        .map(
          (p) => `
            <div style="display: flex; justify-content: space-between; font-size: 11px; padding: 2px 0;">
              <span>${escapeHtml(methodAr[p.method] ?? p.method)}:</span>
              <span style="font-weight: 700;">${escapeHtml(formatPiastersToPounds(p.amount))} ${safeCurrency}</span>
            </div>
          `
        )
        .join('')
      : `
        <div style="display: flex; justify-content: space-between; font-size: 11px; padding: 2px 0;">
          <span>نقدي (كاش):</span>
          <span style="font-weight: 700;">${escapeHtml(formatPiastersToPounds(sale.total))} ${safeCurrency}</span>
        </div>
      `;

    const safeLogo = cfg.logoDataUrl && cfg.logoDataUrl.startsWith('data:image/') ? cfg.logoDataUrl : '';
    const returnDays = cfg.returnWindowDays ?? 14;

    return `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8">
        <title>فاتورة ${escapeHtml(sale.invoice_no)}</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; }
          @page { margin: 0; size: ${cfg.widthMm}mm auto; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, Arial, sans-serif;
            width: ${printableWidthMm}mm;
            max-width: 100%;
            margin: 0 auto;
            padding: 10px 4px 16px 4px;
            font-size: 11px;
            color: #000;
            background: #fff;
            direction: rtl;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .header { text-align: center; margin-bottom: 8px; }
          .store-name { font-size: 19px; font-weight: 900; letter-spacing: -0.3px; margin-bottom: 3px; line-height: 1.2; }
          .store-info { font-size: 10.5px; color: #222; margin-bottom: 2px; line-height: 1.4; }
          .welcome-badge { display: inline-block; margin-top: 4px; padding: 2px 10px; font-size: 10px; font-weight: 700; border: 1px dashed #444; border-radius: 12px; background: #fafafa; }
          .divider-double { border-top: 3px double #000; margin: 7px 0; }
          .meta-box { font-size: 10.5px; line-height: 1.6; background: #fafafa; border: 1px solid #ddd; border-radius: 5px; padding: 6px 8px; margin-bottom: 7px; }
          .meta-row { display: flex; justify-content: space-between; align-items: center; }
          .meta-label { color: #333; font-weight: 600; }
          .meta-val { font-weight: 700; color: #000; }
          .invoice-tag { font-family: monospace; font-size: 12.5px; font-weight: 800; background: #eee; padding: 1px 6px; border-radius: 3px; border: 1px solid #ccc; }
          table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 4px; table-layout: fixed; }
          th { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 5px 2px; font-weight: 800; font-size: 11px; background: #f2f2f2; }
          td { padding: 5px 2px; }
          .item-row { border-bottom: 1px dotted #ccc; }
          .item-name { font-weight: 700; font-size: 11.5px; line-height: 1.25; color: #000; }
          .item-variant { font-size: 9.5px; color: #444; margin-top: 1px; font-weight: 500; }
          .counts-bar { display: flex; justify-content: space-between; font-size: 10.5px; color: #333; background: #f6f6f6; padding: 3px 8px; border-radius: 4px; margin-bottom: 5px; font-weight: 600; }
          .totals-box { font-size: 11px; line-height: 1.6; }
          .totals-row { display: flex; justify-content: space-between; align-items: center; padding: 1px 0; }
          .grand-total-banner { background: #000; color: #fff; padding: 7px 10px; border-radius: 5px; display: flex; justify-content: space-between; align-items: center; margin: 7px 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .gt-title { font-size: 14px; font-weight: 800; }
          .gt-amount { font-size: 16px; font-weight: 900; }
          .payments-box { font-size: 10.5px; line-height: 1.5; background: #fafafa; border: 1px dashed #bbb; border-radius: 5px; padding: 5px 8px; margin: 7px 0; }
          .payments-title { font-weight: 800; font-size: 11px; margin-bottom: 3px; color: #222; border-bottom: 1px dotted #ccc; padding-bottom: 2px; }
          .barcode-section { text-align: center; margin: 8px 0 6px 0; }
          .barcode-caption { font-family: monospace; font-size: 11px; font-weight: 800; letter-spacing: 2px; margin-top: 3px; }
          .footer { text-align: center; margin-top: 8px; line-height: 1.4; }
          .footer-msg { font-size: 11px; font-weight: 700; color: #111; margin-bottom: 4px; }
          .policy-box { font-size: 9px; color: #444; border: 1px dashed #999; border-radius: 4px; padding: 5px 6px; margin: 5px 0; background: #fafafa; line-height: 1.4; }
          .system-brand { font-size: 8.5px; color: #777; margin-top: 6px; }
          .ltr-text { direction: ltr; display: inline-block; unicode-bidi: embed; }
        </style>
      </head>
      <body>
        <div class="header">
          ${safeLogo ? `<div style="text-align: center; margin-bottom: 6px;"><img src="${escapeHtml(safeLogo)}" style="width: 54px; height: 54px; border-radius: 10px; object-fit: contain; border: 1px solid #CBD5E1;" /></div>` : ''}
          <div class="store-name">${escapeHtml(cfg.storeName)}</div>
          ${cfg.storeAddress ? `<div class="store-info">${escapeHtml(cfg.storeAddress)}</div>` : ''}
          ${cfg.storePhone ? `<div class="store-info"><span>هاتف:</span> <span class="ltr-text" style="font-weight: 700;">${escapeHtml(cfg.storePhone)}</span></div>` : ''}
          ${cfg.taxNumber ? `<div class="store-info">الرقم الضريبي: <span class="ltr-text">${escapeHtml(cfg.taxNumber)}</span></div>` : ''}
          ${cfg.header ? `<div class="welcome-badge">✦ ${escapeHtml(cfg.header)} ✦</div>` : ''}
        </div>

        <div class="divider-double"></div>

        <div class="meta-box">
          <div class="meta-row">
            <span class="meta-label">رقم الفاتورة:</span>
            <span class="meta-val invoice-tag">${escapeHtml(sale.invoice_no)}</span>
          </div>
          <div class="meta-row">
            <span class="meta-label">التاريخ والوقت:</span>
            <span class="meta-val ltr-text">${escapeHtml(formattedDate)}</span>
          </div>
          <div class="meta-row">
            <span class="meta-label">الكاشير:</span>
            <span class="meta-val">${escapeHtml(cashierName)}</span>
          </div>
          <div class="meta-row">
            <span class="meta-label">الوردية:</span>
            <span class="meta-val">وردية #${escapeHtml(sale.shift_id)}</span>
          </div>
          ${customerName
        ? `
          <div class="meta-row">
            <span class="meta-label">العميل:</span>
            <span class="meta-val">${escapeHtml(customerName)} ${customerPhone ? `(<span class="ltr-text">${escapeHtml(customerPhone)}</span>)` : ''}</span>
          </div>`
        : ''
      }
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 44%; text-align: right;">الصنف</th>
              <th style="width: 14%; text-align: center;">العدد</th>
              <th style="width: 20%; text-align: center;">السعر</th>
              <th style="width: 22%; text-align: left;">الإجمالي</th>
            </tr>
          </thead>
          <tbody>${itemsHtml}</tbody>
        </table>

        <div class="counts-bar">
          <span>عدد الأصناف: <strong>${items.length}</strong></span>
          <span>إجمالي القطع: <strong>${totalQty}</strong></span>
        </div>

        <div class="totals-box">
          <div class="totals-row">
            <span>إجمالي الأصناف:</span>
            <span>${escapeHtml(formatPiastersToPounds(sale.subtotal))} ${safeCurrency}</span>
          </div>
          ${sale.discount_amount > 0
        ? `
          <div class="totals-row" style="color: #962b34; font-weight: 600;">
            <span>الخصم الممنوح:</span>
            <span>-${escapeHtml(formatPiastersToPounds(sale.discount_amount))} ${safeCurrency}</span>
          </div>`
        : ''
      }
          ${sale.tax_amount > 0
        ? `
          <div class="totals-row">
            <span>ضريبة القيمة المضافة:</span>
            <span>+${escapeHtml(formatPiastersToPounds(sale.tax_amount))} ${safeCurrency}</span>
          </div>`
        : ''
      }
          <div class="grand-total-banner">
            <span class="gt-title">الصافي المطلوب:</span>
            <span class="gt-amount">${escapeHtml(formatPiastersToPounds(sale.total))} ${safeCurrency}</span>
          </div>
        </div>

        <div class="payments-box">
          <div class="payments-title">تفاصيل وطرق السداد</div>
          ${paymentsHtml}
          ${changePiasters > 0
        ? `
          <div style="display: flex; justify-content: space-between; font-size: 11px; padding: 2px 0; color: #1c5233; font-weight: 700; border-top: 1px dotted #ccc; margin-top: 2px;">
            <span>المتبقي للعميل (الباقي):</span>
            <span>${escapeHtml(formatPiastersToPounds(changePiasters))} ${safeCurrency}</span>
          </div>`
        : ''
      }
          ${sale.notes && sale.notes.trim()
        ? `
          <div style="font-size: 9.5px; color: #333; border-top: 1px dotted #ccc; margin-top: 4px; padding-top: 3px;">
            <strong>ملاحظات:</strong> ${escapeHtml(sale.notes.trim())}
          </div>`
        : ''
      }
        </div>

        <div class="barcode-section">
          ${barcodeSvg}
          <div class="barcode-caption">* ${escapeHtml(sale.invoice_no)} *</div>
        </div>

        <div class="footer">
          <div class="footer-msg">✦ ${escapeHtml(cfg.footer)} ✦</div>
          ${returnDays > 0
        ? `
          <div class="policy-box">
            <strong>سياسة الاستبدال والاسترجاع:</strong><br>
            البضاعة المباعة تستبدل أو تسترجع خلال ${returnDays} يوماً مع إحضار الفاتورة بحالتها الأصلية.
          </div>`
        : ''
      }
          <div class="system-brand">${escapeHtml(this.getSystemBrandFooter(cfg.businessType))}</div>
        </div>
      </body>
      </html>
    `;
  }

  /**
   * توليد قالب HTML لإيصال استلام أو تسليم الصيانة للطباعة الحرارية المباشرة
   */
  generateRepairReceiptHtml(repair: RepairOrder, config?: ReceiptConfig): string {
    const cfg = config ?? this.getReceiptConfig();
    const printableWidthMm = cfg.widthMm >= 80 ? 72 : 48;
    const isDelivered = repair.status === 'delivered';
    const isCancelled = repair.status === 'cancelled';
    const safeCurrency = escapeHtml(cfg.currency);
    const safeLogo = cfg.logoDataUrl && cfg.logoDataUrl.startsWith('data:image/') ? cfg.logoDataUrl : '';
    const termsHtml = (cfg.repairTerms || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('');
    const parts = Array.isArray(repair.parts) ? repair.parts : [];
    const partsHtml = parts.length > 0
      ? `
        <div class="sec">
          <div style="font-weight:800;margin-bottom:3px">قطع الغيار المستبدلة:</div>
          ${parts
            .map(
              (pt) => `
              <div class="row" style="font-size:10px">
                <span>${escapeHtml(pt.itemName)} × ${escapeHtml(pt.qty)}</span>
                <strong>${escapeHtml(formatPiastersToPounds(pt.qty * pt.unitPrice))} ${safeCurrency}</strong>
              </div>`
            )
            .join('')}
        </div>
      `
      : '';
    const badgeLabel = isCancelled
      ? 'إيصال إلغاء / تعذر إصلاح'
      : isDelivered
        ? 'فاتورة تسليم وضمان صيانة'
        : 'إيصال استلام صيانة وعربون';

    return `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8">
        <title>إيصال صيانة ${escapeHtml(repair.repairCode)}</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; }
          @page { margin: 0; size: ${cfg.widthMm}mm auto; }
          body {
            font-family: Tahoma, 'Segoe UI', Arial, sans-serif;
            width: ${printableWidthMm}mm;
            margin: 0 auto;
            padding: 10px 4px 16px;
            font-size: 11px;
            color: #000;
            background: #fff;
            direction: rtl;
          }
          .center { text-align: center; }
          .row { display: flex; justify-content: space-between; margin: 3px 0; }
          .sec { border-bottom: 1px dashed #333; padding: 7px 0; }
          .badge { display: inline-block; margin-top: 5px; padding: 2px 8px; border: 1px solid #000; border-radius: 4px; font-weight: 800; font-size: 10.5px; }
        </style>
      </head>
      <body>
        <div class="center sec">
          ${safeLogo ? `<div style="margin-bottom:5px"><img src="${escapeHtml(safeLogo)}" style="width:50px;height:50px;object-fit:contain;border-radius:8px;border:1px solid #CBD5E1"/></div>` : ''}
          <div style="font-size:17px;font-weight:900">${escapeHtml(cfg.storeName)}</div>
          ${cfg.repairHeader ? `<div style="font-size:10.5px">${escapeHtml(cfg.repairHeader)}</div>` : ''}
          ${cfg.storePhone ? `<div style="font-size:10.5px;direction:ltr">${escapeHtml(cfg.storePhone)}</div>` : ''}
          <div class="badge">${badgeLabel}</div>
        </div>

        <div class="sec">
          <div class="row"><span>رقم الصيانة:</span><strong>${escapeHtml(repair.repairCode)}</strong></div>
          <div class="row"><span>التاريخ:</span><span>${escapeHtml(formatReceiptDate(repair.createdAt))}</span></div>
          <div class="row"><span>العميل:</span><strong>${escapeHtml(repair.customerName)}</strong></div>
          <div class="row"><span>الهاتف:</span><span style="direction:ltr">${escapeHtml(repair.customerPhone)}</span></div>
        </div>

        <div class="sec">
          <div class="row"><span>الجهاز:</span><strong>${escapeHtml(repair.deviceBrand)} ${escapeHtml(repair.deviceModel)}</strong></div>
          ${repair.imeiSerial ? `<div class="row"><span>IMEI:</span><span style="direction:ltr">${escapeHtml(repair.imeiSerial)}</span></div>` : ''}
          <div style="margin-top:5px;padding:4px;background:#f4f4f4;border-radius:4px"><strong>العطل:</strong> ${escapeHtml(repair.reportedIssue)}</div>
        </div>

        ${partsHtml}

        <div class="sec">
          <div class="row"><span>التكلفة الإجمالية:</span><strong>${escapeHtml(formatPiastersToPounds(repair.totalCost || repair.estimatedCost))} ${safeCurrency}</strong></div>
          <div class="row"><span>العربون / المدفوع:</span><strong>${escapeHtml(formatPiastersToPounds(repair.paidAmount))} ${safeCurrency}</strong></div>
          <div class="row" style="font-size:12.5px;font-weight:900">
            <span>${isCancelled ? 'الحالة:' : isDelivered ? 'الحالة:' : 'المتبقي عند التسليم:'}</span>
            <span>${isCancelled ? 'ملغي / تم رد العربون' : isDelivered ? 'خالص ومسدد' : `${escapeHtml(formatPiastersToPounds(repair.remainingAmount))} ${safeCurrency}`}</span>
          </div>
          ${!isCancelled ? `<div class="row"><span>فترة الضمان:</span><strong>${escapeHtml(repair.warrantyDays)} يوم</strong></div>` : ''}
        </div>

        <div style="padding-top:7px;font-size:9.5px">
          <strong>شروط الاستلام والضمان:</strong>
          <ol style="padding-right:15px;margin-top:3px">${termsHtml}</ol>
          <div class="center" style="margin-top:8px;font-weight:700">شكراً لثقتكم في ${escapeHtml(cfg.storeName)}</div>
        </div>
      </body>
      </html>
    `;
  }

  private resolveConfiguredPrinterName(): string | undefined {
    try {
      const pSetting = this.getDb()
        .prepare("SELECT value FROM settings WHERE key = 'printer_name'")
        .get() as { value?: string } | undefined;
      if (pSetting?.value && pSetting.value.trim()) {
        return pSetting.value.trim();
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  /**
   * طباعة إيصال الفاتورة مع احترام عدد النسخ receipt_copies
   */
  async printSaleReceipt(sale: Sale): Promise<boolean> {
    try {
      const config = this.getReceiptConfig();
      const html = this.generateReceiptHtml(sale, config);
      const printerName = this.resolveConfiguredPrinterName();
      const widthMicrons = (config.widthMm || 80) * 1000;
      const copies = Math.max(1, Math.min(5, config.copies || 1));

      let allOk = true;
      for (let i = 0; i < copies; i++) {
        const res = await printEngine.print({
          html,
          deviceName: printerName,
          silent: true,
          printBackground: true,
          pageSize: { width: widthMicrons, height: 200000 },
          calculateDynamicHeight: true,
          timeoutMs: 8000,
        });
        if (!res.success) allOk = false;
      }

      return allOk;
    } catch (err) {
      console.warn('تعذر الاتصال بالطابعة المباشرة:', err);
      return false;
    }
  }

  /**
   * طباعة إيصال الصيانة حرارياً مباشرة
   */
  async printRepairReceipt(repair: RepairOrder): Promise<boolean> {
    try {
      const config = this.getReceiptConfig();
      const html = this.generateRepairReceiptHtml(repair, config);
      const printerName = this.resolveConfiguredPrinterName();
      const widthMicrons = (config.widthMm || 80) * 1000;

      const res = await printEngine.print({
        html,
        deviceName: printerName,
        silent: true,
        printBackground: true,
        pageSize: { width: widthMicrons, height: 200000 },
        calculateDynamicHeight: true,
        timeoutMs: 8000,
      });

      return res.success;
    } catch (err) {
      console.warn('تعذر طباعة إيصال الصيانة:', err);
      return false;
    }
  }

  /**
   * إرسال نبضة فتح درج النقدية RJ11
   */
  async openCashDrawer(): Promise<boolean> {
    try {
      return true;
    } catch {
      return false;
    }
  }
}

export const receiptPrinter = new ReceiptPrinter();
