import { BusinessType } from '../../../shared/types/systemat.types';

export interface SystemProductMeta {
  id: BusinessType;
  brandName: string;
  pillAr: string;
  pillEn: string;
  isMintPill?: boolean;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  chipsAr: string[];
  chipsEn: string[];
  featuresAr: string[];
  featuresEn: string[];
}

export const SYSTEM_PRODUCTS: SystemProductMeta[] = [
  {
    id: 'mobile_shop',
    brandName: 'Mobix',
    pillAr: 'محلات الموبايلات والصيانة',
    pillEn: 'Mobile & Repair',
    titleAr: 'إدارة كاملة للمبيعات وورشة الصيانة',
    titleEn: 'Complete Sales & Repair Workshop',
    descAr: 'بيع موبايلات وإكسسوارات، استلام وتسليم الصيانة، ومتابعة كل جهاز بالسيريال والضمان من غير دوخة.',
    descEn: 'Sell phones and accessories, run your repair bench, and track every IMEI & warranty.',
    chipsAr: ['كاشير وفواتير', 'ورشة صيانة', 'سيريال وضمان', 'مستعمل ومحافظ'],
    chipsEn: ['Fast POS', 'Repair Bench', 'IMEI & Warranty', 'Trade-in & Wallets'],
    featuresAr: [
      'تسجيل كل جهاز بالرقم التسلسلي وحالة البطارية ومدة الضمان في ثواني',
      'إيصالات استلام وتسليم لورشة الصيانة ومتابعة حالة الجهاز خطوة بخطوة',
      'خصم قطع الغيار أوتوماتيك من المخزن أول ما تتركب في الجهاز',
      'عقود بيع وشراء المستعمل وحسابات المحافظ الإلكترونية منظمة',
      'تقارير أرباح يومية تفصّل مكسب المبيعات عن مكسب الصيانة',
    ],
    featuresEn: [
      'Register every device with serial number, battery health, and warranty',
      'Clean intake & delivery tickets with step-by-step repair status',
      'Automatic spare-part deduction from stock when fitted in repairs',
      'Used-phone trade-in records and electronic wallet tracking',
      'Clear daily profit breakdown separating sales from repairs',
    ],
  },
  {
    id: 'vet_pharmacy',
    brandName: 'Vetra',
    pillAr: 'الصيدليات البيطرية',
    pillEn: 'Veterinary',
    isMintPill: true,
    titleAr: 'ضبط الأدوية والتحصينات وتواريخ الصلاحية',
    titleEn: 'Medicines, Vaccines & Expiry Control',
    descAr: 'تنبيهات بدري قبل ما أي دواء ينتهي، صرف الأقرب صلاحية أوتوماتيك، وحسابات العيادات والمزارع.',
    descEn: 'Early expiry alerts, automatic FEFO batch rotation, and clinic & farm accounts.',
    chipsAr: ['تنبيهات صلاحية', 'أدوية وتحصينات', 'وحدات بيطرية', 'مخزون مضبوط'],
    chipsEn: ['FEFO Expiry', 'Vaccines', 'Vet Units', 'Batch Stock'],
    featuresAr: [
      'صرف العبوات الأقرب انتهاءً أوتوماتيك ومنع بيع أي دواء منتهي الصلاحية',
      'تنبيهات مبكرة قبل الانتهاء بوقت كافي وسجل مرتب للتوالف',
      'حفظ المادة الفعالة ونوع الحيوان وفترة السحب لكل صنف',
      'وحدات جاهزة للشغل البيطري (أمبول، زجاجة، شريط، جرعة، علبة)',
      'كشوف حسابات واضحة للمزارع والعملاء والموردين',
    ],
    featuresEn: [
      'Automatic nearest-expiry dispensing and expired-batch lock',
      'Early expiry alerts and clean damaged-stock logs',
      'Store active ingredient, animal species, and withdrawal period',
      'Built-in veterinary units (ampoule, vial, strip, dose, box)',
      'Accurate statements for farms, clinics, and suppliers',
    ],
  },
  {
    id: 'general_retail',
    brandName: 'Systemat Retail',
    pillAr: 'المحلات والتجارة',
    pillEn: 'Retail & Stores',
    isMintPill: true,
    titleAr: 'كاشير سريع وجرد دقيق لكل المحلات',
    titleEn: 'Fast Checkout & Inventory for Retail',
    descAr: 'كاشير بالباركود للمستحضرات والإكسسوارات والتجزئة، بيقفّل ورديتك ويطلعلك صافي مكسبك يوم بيوم.',
    descEn: 'Fast barcode POS for retail, cosmetics, and general stores with clear daily profit.',
    chipsAr: ['كاشير سريع', 'طباعة باركود', 'جرد ومخزون', 'عملاء وموردين'],
    chipsEn: ['Barcode POS', 'Label Print', 'Stocktaking', 'Ledgers'],
    featuresAr: [
      'شاشة بيع سريعة بالباركود مع طباعة الفواتير واستيكرات الأسعار',
      'جرد مخزن سريع وتنبيهات قبل ما أي صنف يخلص من عندك',
      'تقفيل وردية وخزينة منظم آخر اليوم من غير عجز أو لخبطة',
      'متابعة حسابات العملاء الآجل وفواتير الموردين والمصاريف',
      'تقارير مبيعات وصافي أرباح واضحة تورّيك مكسبك الحقيقي كل يوم',
    ],
    featuresEn: [
      'Fast barcode sales with thermal receipt and price-tag printing',
      'Quick stocktaking and early low-stock reorder alerts',
      'Clean end-of-day shift and cash-drawer closing',
      'Track customer credit balances, supplier bills, and expenses',
      'Daily sales and net profit reports showing real store margins',
    ],
  },
];

export interface JobTabContent {
  id: string;
  tabAr: string;
  tabEn: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  bulletsAr: string[];
  bulletsEn: string[];
  tableHeadersAr: string[];
  tableHeadersEn: string[];
  rows: Array<{
    cellsAr: string[];
    cellsEn: string[];
    statusAr: string;
    statusEn: string;
    warn?: boolean;
  }>;
}

export const JOB_TABS: JobTabContent[] = [
  {
    id: 'pos',
    tabAr: 'البيع والكاشير',
    tabEn: 'Run the store',
    titleAr: 'كاشير واحد يشتغل بلمسة — أي موظف يتعلمه في دقايق.',
    titleEn: 'One clean POS, learned in minutes.',
    descAr: 'بيع بالباركود أو بالبحث السريع، احسب الخصومات، واطبع الفاتورة حتى لو النت قاطع طول اليوم.',
    descEn: 'Scan barcodes or tap items, apply discounts, and print receipts even when offline.',
    bulletsAr: [
      'مسح باركود فوري وطباعة فواتير 80mm',
      'شغّال أوفلاين بالكامل ويرفع البيانات أوتوماتيك',
      'صلاحيات واضحة للمالك والمدير والكاشير',
    ],
    bulletsEn: [
      'Instant barcode checkout & thermal receipt printing',
      'Full offline mode with automatic cloud sync',
      'Role-based permissions for owner, manager & cashier',
    ],
    tableHeadersAr: ['الصنف', 'الكمية', 'السعر', 'الحالة'],
    tableHeadersEn: ['Item', 'Qty', 'Price', 'Status'],
    rows: [
      { cellsAr: ['سماعة أصلية', '1', '450 ج.م'], cellsEn: ['Wireless Buds', '1', 'EGP 450'], statusAr: 'تم البيع', statusEn: 'Sold' },
      { cellsAr: ['شاحن سريع 20W', '2', '360 ج.م'], cellsEn: ['Fast Charger 20W', '2', 'EGP 360'], statusAr: 'تم البيع', statusEn: 'Sold' },
      { cellsAr: ['جراب حماية', '1', '120 ج.م'], cellsEn: ['Protective Case', '1', 'EGP 120'], statusAr: 'معلّقة', statusEn: 'Parked', warn: true },
      { cellsAr: ['اسكرينة زجاج', '3', '150 ج.م'], cellsEn: ['Glass Screen', '3', 'EGP 150'], statusAr: 'تم البيع', statusEn: 'Sold' },
    ],
  },
  {
    id: 'stock',
    tabAr: 'المخزن والجرد',
    tabEn: 'Run the stock',
    titleAr: 'بضاعتك تحت عينك — تنبيه قبل ما الصنف يخلص أو تنتهي صلاحيته.',
    titleEn: 'Stock visibility before shelves run empty.',
    descAr: 'كل بيعة أو فاتورة مشتريات بتحدّث الرصيد لحظتها. عارف اللي باقي في المخزن من غير ما تنزل تعد.',
    descEn: 'Every sale and supplier invoice updates stock automatically with early reorder alerts.',
    bulletsAr: [
      'متابعة الصلاحية والتشغيلات (FEFO) للصيدليات',
      'أوامر شراء للموردين وحساب التكلفة بدقة',
      'جرد سريع وتعديل فروقات المخزون في ثواني',
    ],
    bulletsEn: [
      'Batch and FEFO expiry tracking for pharmacies',
      'Supplier purchase orders and unit-cost tracking',
      'Fast stock counts with clean variance logs',
    ],
    tableHeadersAr: ['المنتج', 'الرصيد', 'التنبيه'],
    tableHeadersEn: ['Product', 'In stock', 'Alert'],
    rows: [
      { cellsAr: ['تحصين بيطري A', '42 عبوة'], cellsEn: ['Vet Vaccine A', '42 units'], statusAr: 'متوفر', statusEn: 'OK' },
      { cellsAr: ['جراب موبايل X', '6 قطع'], cellsEn: ['Phone Case X', '6 pcs'], statusAr: 'قرب يخلص', statusEn: 'Low', warn: true },
      { cellsAr: ['سيروم عناية', '31 علبة'], cellsEn: ['Care Serum', '31 pcs'], statusAr: 'متوفر', statusEn: 'OK' },
      { cellsAr: ['كابل شحن أصلي', '3 قطع'], cellsEn: ['USB-C Cable', '3 pcs'], statusAr: 'قرب يخلص', statusEn: 'Low', warn: true },
    ],
  },
  {
    id: 'profit',
    tabAr: 'الأرباح والخزينة',
    tabEn: 'Know the numbers',
    titleAr: 'ارقام واضحة تخلّيك عارف مكسبك الحقيقي كل يوم.',
    titleEn: 'Real daily margins you can trust.',
    descAr: 'مبيعات اليوم، صافي الربح بعد المصاريف، وحركة الدرج والكاش والفيزا في ملخص واحد مريح.',
    descEn: 'Daily sales, net profit after expenses, and cash drawer summary in one clear place.',
    bulletsAr: [
      'صافي الربح لكل صنف ولكل وردية',
      'تسجيل المصروفات وتقفيل الدرج اليومي',
      'كشف حساب العملاء الآجل والموردين',
    ],
    bulletsEn: [
      'Net profit per item and per cashier shift',
      'Daily expenses and shift cash closing',
      'Customer credit & supplier balance tracking',
    ],
    tableHeadersAr: ['البند', 'اليوم', 'الصافي'],
    tableHeadersEn: ['Metric', 'Today', 'Net'],
    rows: [
      { cellsAr: ['إجمالي المبيعات', '18,450 ج.م'], cellsEn: ['Total Sales', 'EGP 18,450'], statusAr: '+14%', statusEn: '+14%' },
      { cellsAr: ['تكلفة البضاعة', '13,200 ج.م'], cellsEn: ['Cost of Goods', 'EGP 13,200'], statusAr: 'مضبوط', statusEn: 'Synced' },
      { cellsAr: ['المصاريف اليومية', '450 ج.م'], cellsEn: ['Expenses', 'EGP 450'], statusAr: 'مسجل', statusEn: 'Logged', warn: true },
      { cellsAr: ['صافي المكسب', '4,800 ج.م'], cellsEn: ['Net Profit', 'EGP 4,800'], statusAr: 'صافي اليوم', statusEn: 'Net Today' },
    ],
  },
  {
    id: 'workshop',
    tabAr: 'الصيانة والصلاحية',
    tabEn: 'Specialized tools',
    titleAr: 'تفاصيل متفصلة على مقاس شغلك، من غير زحمة.',
    titleEn: 'Built around your exact workflow.',
    descAr: 'ورشة صيانة بسيريال وضمان لمحلات الموبايل، أو متابعة تشغيلات وصلاحية دقيقة للصيدليات البيطرية.',
    descEn: 'IMEI repair workshop for phone shops, or strict expiry & batch controls for vet pharmacies.',
    bulletsAr: [
      'إيصال صيانة بالعربون والمتبقي وحالة الجهاز',
      'منع بيع أي صنف منتهي الصلاحية أوتوماتيك',
      'نسخ احتياطي سحابي معزول 100% لكل محل',
    ],
    bulletsEn: [
      'Repair tickets with deposit, balance & live status',
      'Automatic block on expired medicine sales',
      '100% isolated cloud backup per store',
    ],
    tableHeadersAr: ['المتابعة', 'التفاصيل', 'الحالة'],
    tableHeadersEn: ['Record', 'Detail', 'Status'],
    rows: [
      { cellsAr: ['تذكرة #1042', 'تغيير شاشة + بطارية'], cellsEn: ['Ticket #1042', 'Screen & Battery'], statusAr: 'جاهز للتسليم', statusEn: 'Ready' },
      { cellsAr: ['تشغيلة #B-209', 'تنتهي خلال 25 يوم'], cellsEn: ['Batch #B-209', 'Expires in 25d'], statusAr: 'تنبيه مبكر', statusEn: 'Alert', warn: true },
      { cellsAr: ['جهاز مستعمل', 'توثيق بطاقة وضمان'], cellsEn: ['Trade-in', 'Verified KYC'], statusAr: 'موثق', statusEn: 'Verified' },
      { cellsAr: ['نسخ سحابي', 'مزامنة تلقائية'], cellsEn: ['Cloud Backup', 'Auto Sync'], statusAr: 'محفوظ', statusEn: 'Safe' },
    ],
  },
];
