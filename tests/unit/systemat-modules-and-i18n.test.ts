/**
 * اختبارات الجزء الثاني لمنصة سيستمات (Systemat Phase 2 Tests)
 * تغطي:
 * 1. سجل وحدات الأنشطة (BusinessModuleRegistry): موبايلات vs صيدلية بيطرية vs تجزئة عامة
 * 2. تطابق قاموس الترجمة العربي/الإنجليزي 100% ودعم المتغيرات
 * 3. حفظ واسترجاع البيانات البيطرية الإضافية (metadata) والتشغيلات وتواريخ الصلاحية
 */

import { describe, test, expect } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/db/migrator';
import { ProductsService } from '../../src/main/services/products.service';
import { BUSINESS_MODULE_REGISTRY, getBusinessConfig } from '../../src/shared/modules/business-registry';
import { TRANSLATIONS, translate } from '../../src/renderer/i18n/translations';

describe('Systemat Phase 2: Multi-System Registry, Bilingual i18n & Vet Metadata', () => {
  test('سجل الأنشطة يخصص الشاشات والميزات بدقة لكل نشاط تجاري', () => {
    const mobile = getBusinessConfig('mobile_shop');
    expect(mobile.visibleTabs).toContain('repairs');
    expect(mobile.features.repairs).toBe(true);
    expect(mobile.features.imeiSerials).toBe(true);
    expect(mobile.features.vetMetadata).toBe(false);

    const vet = getBusinessConfig('vet_pharmacy');
    expect(vet.visibleTabs).not.toContain('repairs');
    expect(vet.features.repairs).toBe(false);
    expect(vet.features.expiryFefo).toBe(true);
    expect(vet.features.vetMetadata).toBe(true);
    expect(vet.defaultUnits).toContain('أمبول');
    expect(vet.defaultCategories).toContain('تحصينات ولقاحات بيطرية');

    const retail = getBusinessConfig('general_retail');
    expect(retail.visibleTabs).not.toContain('repairs');
    expect(Object.keys(BUSINESS_MODULE_REGISTRY)).toHaveLength(3);
  });

  test('قاموس اللغتين العربية والإنجليزية متطابق بنسبة 100% ويدعم استبدال القيم', () => {
    const arKeys = Object.keys(TRANSLATIONS.ar).sort();
    const enKeys = Object.keys(TRANSLATIONS.en).sort();

    expect(enKeys).toEqual(arKeys);
    for (const key of arKeys) {
      expect((TRANSLATIONS.ar as Record<string, string>)[key].trim().length).toBeGreaterThan(0);
      expect((TRANSLATIONS.en as Record<string, string>)[key].trim().length).toBeGreaterThan(0);
    }

    expect(translate('ar', 'inv.daysLeft', { days: 12 })).toBe('متبقي 12 يوم');
    expect(translate('en', 'inv.daysLeft', { days: 12 })).toBe('12d left');
  });

  test('حفظ واسترجاع البيانات البيطرية الإضافية (metadata) والتشغيلة والصلاحية في المنتجات', async () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);

    try {
      const productsSvc = new ProductsService(db);
      const created = await productsSvc.createProduct({
        name_ar: 'إيفرمكتين 1% للحقن',
        name_en: 'Ivermectin 1% Injection',
        category_name: 'مضادات طفيليات وديدان',
        unit: 'زجاجة / قارورة',
        metadata: {
          active_ingredient: 'Ivermectin 10mg/ml',
          target_species: 'أبقار وأغنام',
          withdrawal_days: 28,
        },
        variants: [
          {
            name: '50 مل',
            sale_price: 18500,
            cost_price: 12000,
            initial_stock: 12,
            batch_no: 'IVM-2026-09',
            expiry_date: '2028-09-01',
            barcodes: ['6224445556667'],
          },
        ],
      });

      const rawProd = db.prepare('SELECT metadata, name_en FROM products WHERE id = ?').get(created.id) as {
        metadata: string;
        name_en: string;
      };
      expect(rawProd.name_en).toBe('Ivermectin 1% Injection');
      const parsed = JSON.parse(rawProd.metadata);
      expect(parsed.active_ingredient).toBe('Ivermectin 10mg/ml');
      expect(parsed.withdrawal_days).toBe(28);

      const batch = db.prepare('SELECT batch_no, expiry_date, qty_remaining FROM batches WHERE variant_id = ?').get(
        created.variants[0].id
      ) as { batch_no: string; expiry_date: string; qty_remaining: number };
      expect(batch.batch_no).toBe('IVM-2026-09');
      expect(batch.expiry_date).toBe('2028-09-01');
      expect(batch.qty_remaining).toBe(12);
    } finally {
      db.close();
    }
  });
});
