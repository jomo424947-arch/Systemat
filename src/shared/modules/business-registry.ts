/**
 * سجل وحدات الأنشطة التجارية لمنصة سيستمات (Systemat Business Module Registry)
 * المصدر الوحيد الموحد الذي يحدد الشاشات، التصنيفات، الوحدات، الحقول والمسميات لكل نوع نشاط
 * يسمح بإضافة أي نظام تجاري جديد مستقبلاً في دقائق دون تعديل قلب النظام
 */

import { AppLanguage, BusinessType } from '../types/systemat.types';

export type AppNavTabId =
  | 'pos'
  | 'invoices'
  | 'repairs'
  | 'mobile-hub'
  | 'customers'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'returns'
  | 'cash'
  | 'reports'
  | 'settings';

export interface BusinessModuleConfig {
  id: BusinessType;
  labelAr: string;
  labelEn: string;
  shortTagAr: string;
  shortTagEn: string;
  visibleTabs: AppNavTabId[];
  features: {
    repairs: boolean;
    imeiSerials: boolean;
    expiryFefo: boolean;
    vetMetadata: boolean;
    usedPhoneTradeIn: boolean;
  };
  defaultCategories: string[];
  defaultUnits: string[];
  defaultProductPlaceholderAr: string;
  defaultProductPlaceholderEn: string;
  terms: {
    productsNavAr: string;
    productsNavEn: string;
    inventoryNavAr: string;
    inventoryNavEn: string;
    productSingularAr: string;
    productSingularEn: string;
    brandLabelAr: string;
    brandLabelEn: string;
  };
}

export const BUSINESS_MODULE_REGISTRY: Record<BusinessType, BusinessModuleConfig> = {
  mobile_shop: {
    id: 'mobile_shop',
    labelAr: 'محلات الموبايلات والصيانة',
    labelEn: 'Mobile & Repair Shop',
    shortTagAr: 'موبايلات وصيانة',
    shortTagEn: 'Mobile & Repairs',
    visibleTabs: [
      'pos',
      'invoices',
      'repairs',
      'mobile-hub',
      'customers',
      'products',
      'inventory',
      'purchases',
      'returns',
      'cash',
      'reports',
      'settings',
    ],
    features: {
      repairs: true,
      imeiSerials: true,
      expiryFefo: false,
      vetMetadata: false,
      usedPhoneTradeIn: true,
    },
    defaultCategories: [
      'هواتف ذكية (Smartphones)',
      'هواتف مستعملة ومجددة (Used Phones)',
      'شواحن وكابلات شحن (Chargers & Cables)',
      'سماعات وايرلس وسلكية (Headphones & Audio)',
      'جرابات واسكرينات حماية (Cases & Screen Protectors)',
      'باور بانك وبطاريات (Power Banks & Batteries)',
      'قطع غيار وشاشات (Spare Parts & Screens)',
      'ساعات وسوارات ذكية (Smart Watches & Bands)',
      'خدمات الصيانة والورشة (Repairs & Services)',
      'خدمات دفع وشحن محافظ (Electronic Wallets)',
    ],
    defaultUnits: ['قطعة', 'جهاز', 'علبة', 'طقم', 'كابل', 'خدمة'],
    defaultProductPlaceholderAr: 'مثال: شاحن Anker 20W أو iPhone 15 Pro',
    defaultProductPlaceholderEn: 'e.g. Anker 20W Charger or iPhone 15 Pro',
    terms: {
      productsNavAr: 'الأجهزة والمنتجات',
      productsNavEn: 'Devices & Products',
      inventoryNavAr: 'المخزون والضمان',
      inventoryNavEn: 'Inventory & Warranty',
      productSingularAr: 'منتج / جهاز',
      productSingularEn: 'Product / Device',
      brandLabelAr: 'الماركة (Brand)',
      brandLabelEn: 'Brand',
    },
  },
  vet_pharmacy: {
    id: 'vet_pharmacy',
    labelAr: 'الصيدليات والوحدات البيطرية',
    labelEn: 'Veterinary Pharmacy',
    shortTagAr: 'صيدلية بيطرية',
    shortTagEn: 'Vet Pharmacy',
    visibleTabs: [
      'pos',
      'invoices',
      'customers',
      'products',
      'inventory',
      'purchases',
      'returns',
      'cash',
      'reports',
      'settings',
    ],
    features: {
      repairs: false,
      imeiSerials: false,
      expiryFefo: true,
      vetMetadata: true,
      usedPhoneTradeIn: false,
    },
    defaultCategories: [
      'أدوية ومضادات حيوية بيطرية',
      'تحصينات ولقاحات بيطرية',
      'فيتامينات ومعادن ومكملات',
      'مضادات طفيليات وديدان',
      'مطهرات ومستلزمات جراحية',
      'أعلاف وإضافات أعلاف',
      'رعاية الحيوانات الأليفة',
      'أدوية دواجن ومزارع',
      'مستلزمات عامة وصيدلانية',
    ],
    defaultUnits: [
      'زجاجة / قارورة',
      'أمبول',
      'علبة',
      'كيس / ساشيت',
      'شريط',
      'لتر / مل',
      'كجم / جرام',
      'جرعة / حقنة',
      'قطعة',
    ],
    defaultProductPlaceholderAr: 'مثال: أوكسي تتراسيكلين 20% — 100 مل',
    defaultProductPlaceholderEn: 'e.g. Oxytetracycline 20% - 100ml',
    terms: {
      productsNavAr: 'الأدوية والمستحضرات',
      productsNavEn: 'Medicines & Stock',
      inventoryNavAr: 'التشغيلات والصلاحية (FEFO)',
      inventoryNavEn: 'Batches & Expiry (FEFO)',
      productSingularAr: 'دواء / مستحضر بيطري',
      productSingularEn: 'Medicine / Product',
      brandLabelAr: 'الشركة المنتجة / الماركة',
      brandLabelEn: 'Manufacturer / Brand',
    },
  },
  general_retail: {
    id: 'general_retail',
    labelAr: 'تجارة وتجزئة عامة',
    labelEn: 'General Retail',
    shortTagAr: 'تجارة وتجزئة',
    shortTagEn: 'General Retail',
    visibleTabs: [
      'pos',
      'invoices',
      'customers',
      'products',
      'inventory',
      'purchases',
      'returns',
      'cash',
      'reports',
      'settings',
    ],
    features: {
      repairs: false,
      imeiSerials: false,
      expiryFefo: true,
      vetMetadata: false,
      usedPhoneTradeIn: false,
    },
    defaultCategories: [
      'منتجات عامة',
      'أصناف الأكثر مبيعاً',
      'عروض وباقات',
      'مستلزمات وإكسسوارات',
    ],
    defaultUnits: ['قطعة', 'علبة', 'كرتونة', 'كجم', 'لتر', 'طقم'],
    defaultProductPlaceholderAr: 'مثال: اسم الصنف أو المنتج',
    defaultProductPlaceholderEn: 'e.g. Product name',
    terms: {
      productsNavAr: 'المنتجات والباركود',
      productsNavEn: 'Products & Barcodes',
      inventoryNavAr: 'المخزون والجرد',
      inventoryNavEn: 'Inventory & Stock',
      productSingularAr: 'صنف / منتج',
      productSingularEn: 'Product / Item',
      brandLabelAr: 'العلامة التجارية',
      brandLabelEn: 'Brand',
    },
  },
};

export function getBusinessConfig(type?: BusinessType | null): BusinessModuleConfig {
  if (type && BUSINESS_MODULE_REGISTRY[type]) {
    return BUSINESS_MODULE_REGISTRY[type];
  }
  return BUSINESS_MODULE_REGISTRY.mobile_shop;
}

export function getBusinessLabel(type: BusinessType, lang: AppLanguage): string {
  const cfg = getBusinessConfig(type);
  return lang === 'en' ? cfg.labelEn : cfg.labelAr;
}
