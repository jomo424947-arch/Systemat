import { BusinessType } from '../../../shared/types/systemat.types';
import mobixPosImg from '../../assets/previews/mobix-pos.png';
import mobixRepairsImg from '../../assets/previews/mobix-repairs.png';
import vetraInventoryImg from '../../assets/previews/vetra-inventory.png';
import retailPosImg from '../../assets/previews/retail-pos.png';
import retailReportsImg from '../../assets/previews/retail-reports.png';

export type AuthEntryMethod = 'google' | 'code';

export interface SystemProductMeta {
  id: BusinessType;
  brandName: string;
  pillAr: string;
  pillEn: string;
  isEmeraldPill?: boolean;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  previewImg: string;
  secondaryImg: string;
  previewCaptionAr: string;
  previewCaptionEn: string;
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
    pillEn: 'Mobile & Repair Shops',
    titleAr: 'إدارة كاملة للمبيعات وورشة الصيانة',
    titleEn: 'Complete Sales & Repair Workshop',
    descAr:
      'بيع موبايلات وإكسسوارات بالباركود، استلام وتسليم الصيانة بإيصال منظم، وتتبع كل جهاز بالـ IMEI والضمان بدون لخبطة.',
    descEn:
      'Sell phones and accessories by barcode, run your repair bench with clean tickets, and track every IMEI & warranty.',
    previewImg: mobixPosImg,
    secondaryImg: mobixRepairsImg,
    previewCaptionAr: 'شاشة الكاشير والمبيعات — سنتر النور للموبايلات',
    previewCaptionEn: 'Cashier & POS Screen — Mobile & Repair',
    chipsAr: ['كاشير وفواتير', 'ورشة صيانة', 'سيريال IMEI وضمان', 'مستعمل ومحافظ'],
    chipsEn: ['Fast POS', 'Repair Bench', 'IMEI & Warranty', 'Trade-in & Wallets'],
    featuresAr: [
      'تسجيل كل جهاز برقم السيريال (IMEI 1 / IMEI 2) وحالة البطارية ومدة الضمان في ثواني',
      'إيصالات استلام وتسليم لورشة الصيانة بالعربون والمتبقي ومتابعة حالة الجهاز خطوة بخطوة',
      'خصم قطع الغيار أوتوماتيك من المخزن بمجرد تركيبها داخل تذكرة الصيانة',
      'عقود شراء وبيع الأجهزة المستعملة وحسابات المحافظ الإلكترونية (فودافون كاش وغيرها)',
      'تقارير أرباح يومية تفصل مكسب المبيعات عن مكسب ورشة الصيانة بدقة',
    ],
    featuresEn: [
      'Register every device with IMEI 1 / IMEI 2, battery health, and warranty duration',
      'Clean intake & delivery repair tickets tracking deposit, balance, and repair status',
      'Automatic spare-part stock deduction the moment a part is fitted in a repair',
      'Verified used-phone trade-in records and electronic wallet transaction ledger',
      'Daily profit reports separating device sales margins from repair workshop income',
    ],
  },
  {
    id: 'vet_pharmacy',
    brandName: 'Vetra',
    pillAr: 'الصيدليات والوحدات البيطرية',
    pillEn: 'Veterinary Pharmacies',
    isEmeraldPill: true,
    titleAr: 'ضبط الأدوية والتحصينات وتواريخ الصلاحية (FEFO)',
    titleEn: 'Medicines, Vaccines & FEFO Expiry Control',
    descAr:
      'صرف التشغيلات الأقرب انتهاءً تلقائياً، تنبيهات مبكرة قبل انتهاء أي دواء، ومنع بيع الأصناف المنتهية لحماية صيدليتك.',
    descEn:
      'Automatic nearest-expiry FEFO dispensing, early expiry alerts, and strict expired-batch lock to protect your pharmacy.',
    previewImg: vetraInventoryImg,
    secondaryImg: retailReportsImg,
    previewCaptionAr: 'سجل التشغيلات وتواريخ الصلاحية (FEFO) — صيدلية الرحمة البيطرية',
    previewCaptionEn: 'Batches & FEFO Expiry Control — Vet Pharmacy',
    chipsAr: ['صرف FEFO تلقائي', 'تنبيهات صلاحية', 'أدوية وتحصينات', 'حسابات مزارع'],
    chipsEn: ['FEFO Rotation', 'Expiry Alerts', 'Vaccines & Doses', 'Farm Accounts'],
    featuresAr: [
      'صرف العبوات الأقرب انتهاءً أوتوماتيكياً ومنع بيع أي تشغيلة منتهية الصلاحية',
      'تنبيهات مبكرة قبل الانتهاء بوقت كافٍ وسجل رسمي لإهلاك التوالف والمنتهي',
      'حفظ المادة الفعالة ونوع الحيوان وفترة السحب الدوائي لكل صنف بيطري',
      'وحدات جاهزة للشغل البيطري (أمبول، زجاجة، شريط، جرعة، علبة، كرتونة)',
      'كشوف حسابات واضحة للمزارع والعيادات والعملاء الآجل والموردين',
    ],
    featuresEn: [
      'Automatic nearest-expiry (FEFO) dispensing and hard block on expired batches',
      'Early expiry alerts with organized official write-off logs for damaged stock',
      'Record active ingredient, target species, and withdrawal period per item',
      'Built-in veterinary units (ampoule, vial, strip, dose, box, carton)',
      'Clear credit statements for farms, clinics, customers, and medicine suppliers',
    ],
  },
  {
    id: 'general_retail',
    brandName: 'Systemat Retail',
    pillAr: 'المحلات والتجارة العامة',
    pillEn: 'Retail & General Stores',
    isEmeraldPill: true,
    titleAr: 'كاشير سريع بالباركود وجرد دقيق لكل المحلات',
    titleEn: 'Fast Barcode Checkout & Inventory for Retail',
    descAr:
      'مصمم لمحلات المستحضرات والإكسسوارات والملابس والتجزئة: مسح باركود فوري، طباعة ملصقات أسعار، وتقفيل وردية بدون عجز.',
    descEn:
      'Built for cosmetics, accessories, apparel, and retail stores: instant barcode billing, label printing, and clean shift closing.',
    previewImg: retailPosImg,
    secondaryImg: retailReportsImg,
    previewCaptionAr: 'نقطة البيع السريعة بالباركود — Systemat Retail',
    previewCaptionEn: 'Fast Barcode Point of Sale — Systemat Retail',
    chipsAr: ['كاشير بالباركود', 'طباعة EAN-13', 'جرد ومخزون', 'أرباح وخزينة'],
    chipsEn: ['Barcode POS', 'EAN-13 Labels', 'Stocktaking', 'Profit & Cash'],
    featuresAr: [
      'شاشة بيع سريعة بالباركود مع طباعة فواتير 80mm واستيكرات أسعار EAN-13',
      'جرد مخزن سريع وتنبيهات تلقائية قبل ما أي صنف يخلص من عندك',
      'تقفيل وردية وخزينة منظم آخر اليوم يوضح الكاش والفيزا والمصاريف والفرق',
      'متابعة حسابات العملاء الآجل وفواتير الموردين والمرتجعات والاستبدال',
      'تقارير مبيعات وصافي أرباح واضحة تعرفك مكسبك الحقيقي كل يوم',
    ],
    featuresEn: [
      'High-speed barcode checkout with 80mm thermal receipts and EAN-13 price labels',
      'Quick stocktaking sessions with automatic low-stock reorder alerts',
      'Organized end-of-day shift closing across cash, card, wallets, and expenses',
      'Complete tracking for customer credit, supplier invoices, returns & exchanges',
      'Daily sales and net profit reports revealing your true store margins',
    ],
  },
];

export interface WorkflowTabContent {
  id: string;
  tabAr: string;
  tabEn: string;
  badgeAr: string;
  badgeEn: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  image: string;
  imageAltAr: string;
  imageAltEn: string;
  bulletsAr: string[];
  bulletsEn: string[];
  highlights: Array<{ value: string; labelAr: string; labelEn: string }>;
}

export const WORKFLOW_TABS: WorkflowTabContent[] = [
  {
    id: 'pos',
    tabAr: 'البيع والكاشير',
    tabEn: 'Fast POS',
    badgeAr: 'شاشة الكاشير اليومية',
    badgeEn: 'Daily Counter Screen',
    titleAr: 'فاتورة كاملة في 3 ثواني — أي موظف يشتغل عليها من أول يوم.',
    titleEn: 'Complete checkout in 3 seconds — any cashier masters it on day one.',
    descAr:
      'امسح الباركود أو ابحث بالاسم، طبّق الخصم المسموح، اختار الدفع (كاش، فيزا، محفظة، أو آجل)، واطبع الفاتورة حتى لو النت فاصل طول اليوم.',
    descEn:
      'Scan barcodes or tap products, apply role-limited discounts, accept cash, card, wallet, or credit, and print receipts even completely offline.',
    image: mobixPosImg,
    imageAltAr: 'لقطة حقيقية من شاشة الكاشير ونقطة البيع في سيستمات',
    imageAltEn: 'Real screenshot of Systemat POS cashier screen',
    bulletsAr: [
      'دعم مباشر لقارئ الباركود USB وطابعات الإيصالات الحرارية 80mm و58mm',
      'تعليق الفاتورة (Hold Sale) واسترجاعها بضغطة واحدة أثناء الزحمة',
      'تخصيم لحظي من المخزن وتحديث فوري لرصيد الوردية والخزينة',
    ],
    bulletsEn: [
      'Plug-and-play USB barcode scanner and 80mm / 58mm thermal receipt printer support',
      'Park busy customer carts (Hold Sale) and resume them in one tap',
      'Instant stock deduction and real-time shift cash drawer update',
    ],
    highlights: [
      { value: '< 3s', labelAr: 'متوسط وقت الفاتورة', labelEn: 'Avg. checkout' },
      { value: '80mm', labelAr: 'طباعة حرارية جاهزة', labelEn: 'Thermal ready' },
      { value: '100%', labelAr: 'بدون توقف أوفلاين', labelEn: 'Offline speed' },
    ],
  },
  {
    id: 'repairs',
    tabAr: 'ورشة الصيانة',
    tabEn: 'Repair Bench',
    badgeAr: 'تذاكر الصيانة والـ IMEI',
    badgeEn: 'Workshop & IMEI',
    titleAr: 'تابع كل جهاز في الورشة من لحظة الاستلام لحد التسليم والضمان.',
    titleEn: 'Track every repair device from intake to delivery and warranty.',
    descAr:
      'سجّل العطل وحالة الجهاز والعربون والـ IMEI واطبع للعميل إيصال استلام شيك، واربط قطع الغيار المسحوبة من المخزن أوتوماتيك.',
    descEn:
      'Log faults, device condition, deposits, and IMEI numbers, print customer intake receipts, and deduct spare parts straight from stock.',
    image: mobixRepairsImg,
    imageAltAr: 'لقطة حقيقية من شاشة ورشة الصيانة وتذاكر الأجهزة في Mobix',
    imageAltEn: 'Real screenshot of Mobix repair workshop screen',
    bulletsAr: [
      'مراحل واضحة للجهاز: مستلم ← قيد الفحص ← جاري الصيانة ← جاهز ← تم التسليم',
      'فصل كامل لتكلفة قطع الغيار عن المصنعية لمعرفة صافي ربح الورشة',
      'تسجيل مدة الضمان والبحث الفوري برقم الهاتف أو كود التذكرة أو السيريال',
    ],
    bulletsEn: [
      'Clear workflow stages: Received → Inspecting → In Progress → Ready → Delivered',
      'Separate spare-part cost from labor fees for exact workshop profit reporting',
      'Warranty tracking with instant lookup by phone, ticket code, or serial',
    ],
    highlights: [
      { value: 'IMEI', labelAr: 'تتبع السيريال والضمان', labelEn: 'Serial & warranty' },
      { value: 'Auto', labelAr: 'خصم قطع الغيار', labelEn: 'Parts deduction' },
      { value: '2x', labelAr: 'سرعة تسليم الأجهزة', labelEn: 'Faster handoff' },
    ],
  },
  {
    id: 'fefo',
    tabAr: 'المخزن والصلاحية',
    tabEn: 'Stock & FEFO',
    badgeAr: 'تشغيلات وصلاحية FEFO',
    badgeEn: 'FEFO Batch Control',
    titleAr: 'اعرف اللي قرب ينتهي أو يخلص قبل ما يخسّرك جنيه واحد.',
    titleEn: 'Catch expiring batches and low stock before they cost you money.',
    descAr:
      'نظام تشغيلات دقيق يصرف الأقرب انتهاءً أولاً (FEFO)، وينبّهك بالألوان قبل الانتهاء بفترة كافية، ويمنع الكاشير من بيع أي دواء منتهي.',
    descEn:
      'Strict batch tracking dispenses nearest-expiry first (FEFO), highlights upcoming expiries by color, and blocks expired sales automatically.',
    image: vetraInventoryImg,
    imageAltAr: 'لقطة حقيقية من شاشة التشغيلات وتواريخ الصلاحية FEFO في Vetra',
    imageAltEn: 'Real screenshot of Vetra FEFO expiry tracking screen',
    bulletsAr: [
      'تنبيهات ملونة واضحة للدفعات الآمنة، القريبة من الانتهاء، والمنتهية',
      'تسجيل إهلاك رسمي للتالف والمنتهي مع حفظ اسم الموظف والسبب والتاريخ',
      'جرد مخزني سريع يكشف الفروقات ويوثّق حركة كل صنف ببطاقة صنف كاملة',
    ],
    bulletsEn: [
      'Color-coded batch indicators for safe, expiring-soon, and expired stock',
      'Official damaged/expired write-offs logged with staff, reason, and date',
      'Fast inventory stocktakes with complete per-item movement history',
    ],
    highlights: [
      { value: 'FEFO', labelAr: 'الأقرب صلاحية أولاً', labelEn: 'First-Expired-Out' },
      { value: '0', labelAr: 'بيع للأدوية المنتهية', labelEn: 'Expired sales' },
      { value: 'Live', labelAr: 'تنبيهات نواقص فورية', labelEn: 'Low stock alerts' },
    ],
  },
  {
    id: 'reports',
    tabAr: 'الأرباح والخزينة',
    tabEn: 'Profit & Cash',
    badgeAr: 'تقارير المالك والورديات',
    badgeEn: 'Owner Reports & Shifts',
    titleAr: 'صافي مكسبك الحقيقي كل يوم — مش مجرد إجمالي مبيعات.',
    titleEn: 'Your true daily net profit — not just raw sales totals.',
    descAr:
      'اعرف مبيعاتك، تكلفة البضاعة المباعة، مصروفات اليوم، توزيع الكاش والفيزا والمحافظ، ومقارنة ربح كل وردية في لوحة واحدة واضحة.',
    descEn:
      'See total sales, cost of goods sold, daily expenses, cash vs. card breakdown, and shift-by-shift profitability on one clean dashboard.',
    image: retailReportsImg,
    imageAltAr: 'لقطة حقيقية من شاشة التقارير وصافي الأرباح في سيستمات',
    imageAltEn: 'Real screenshot of Systemat profit & sales reports screen',
    bulletsAr: [
      'حساب تلقائي لتكلفة كل دفعة ومكسب كل صنف ولكل وردية كاشير',
      'متابعة دقيقة للعملاء الآجل والموردين وسجل حركة الخزينة اليومية',
      'تقدر تتابع تقارير محلك من موبايلك الأندرويد أو الويب في أي وقت',
    ],
    bulletsEn: [
      'Automatic batch-cost calculation and exact profit margin per item and shift',
      'Full visibility into customer credit, supplier balances, and cash movements',
      'Monitor store numbers remotely from Android or Web anytime',
    ],
    highlights: [
      { value: 'Net', labelAr: 'صافي ربح لحظي', labelEn: 'Real net profit' },
      { value: 'RBAC', labelAr: 'صلاحيات المالك فقط', labelEn: 'Owner-only view' },
      { value: 'Sync', labelAr: 'متابعة من الموبايل', labelEn: 'Mobile sync' },
    ],
  },
];

export interface LaunchStepItem {
  num: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
}

export const LAUNCH_STEPS: LaunchStepItem[] = [
  {
    num: '1',
    titleAr: 'سجّل بجوجل أو كود التفعيل',
    titleEn: 'Sign in with Google or Code',
    descAr:
      'بدون نماذج طويلة ولا كلمات مرور منسية — ادخل بضغطة واحدة بحساب Google أو أدخل كود التفعيل الخاص بك.',
    descEn:
      'No long forms or forgotten passwords — sign in with one click using Google or activate directly with your license code.',
  },
  {
    num: '2',
    titleAr: 'اختار نشاطك واكتب اسم محلك',
    titleEn: 'Pick Your System & Store Name',
    descAr:
      'حدد نوع شغلك (Mobix أو Vetra أو Retail) وحدد كود PIN من 4 أرقام، والسيستم يجهّز شاشاتك وتصنيفاتك تلقائياً.',
    descEn:
      'Select Mobix, Vetra, or Retail and set your 4-digit quick PIN — screens, units, and categories configure themselves.',
  },
  {
    num: '3',
    titleAr: 'ابدأ البيع وتابع مكسبك',
    titleEn: 'Start Selling & Tracking Profit',
    descAr:
      'ضيف بضاعتك بالباركود واطبع أول فاتورة في أقل من دقيقة — وكل عملياتك بتتزامن أوتوماتيك بأمان.',
    descEn:
      'Add inventory with barcodes and print your first receipt in under a minute — with automatic encrypted cloud sync.',
  },
];

export interface FaqItem {
  qAr: string;
  qEn: string;
  aAr: string;
  aEn: string;
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    qAr: 'هل السيستم بيقف لو الإنترنت فصل في المحل؟',
    qEn: 'Does Systemat stop working if the store internet goes down?',
    aAr: 'نهائياً. سيستمات مصمم بمعمارية Offline-First — البيع، الطباعة، الجرد، وتقفيل الوردية شغالين على جهازك بكامل سرعتهم بدون نت، وأول ما النت يرجع بتتم المزامنة السحابية أوتوماتيك.',
    aEn: 'Never. Systemat is engineered offline-first — checkout, receipt printing, inventory, and shift closing run at full local speed with zero internet, and sync automatically once back online.',
  },
  {
    qAr: 'إيه الفرق بين التسجيل بجوجل والتسجيل بكود التفعيل؟',
    qEn: 'What is the difference between Google sign-in and an Activation Code?',
    aAr: 'حساب Google بيفتحلك حساب سحابي فوري باسم Systemat وتجربة سريعة، مع ربط بياناتك بحسابك لاسترجاعها على أي جهاز. أما كود التفعيل (SYS-2026-XXXX-XXXX) فبتاخده من الإدارة أو الموزع لتفعيل باقتك الكاملة فوراً أو لربط جهاز جديد على متجرك القائم.',
    aEn: 'Google sign-in creates a verified cloud store instantly under your Google account so you can restore on any device. An Activation Code (SYS-2026-XXXX-XXXX) activates a full subscription plan immediately or links an additional device to your existing store.',
  },
  {
    qAr: 'هل بيشتغل مع طابعات الفواتير الحرارية وسكانر الباركود العادي؟',
    qEn: 'Does it work with standard thermal receipt printers and barcode scanners?',
    aAr: 'نعم، متوافق مباشرة مع كل طابعات الإيصالات الحرارية 80mm و58mm وطابعات استيكرات الباركود EAN-13 وأي قارئ باركود USB أو لاسلكي بدون أي إعدادات معقدة.',
    aEn: 'Yes. It works out of the box with all 80mm and 58mm thermal receipt printers, EAN-13 label printers, and any USB or wireless barcode scanner.',
  },
  {
    qAr: 'لو الكمبيوتر حصل فيه مشكلة أو غيرت الجهاز، بيانات المحل بتضيع؟',
    qEn: 'What happens to my store data if my PC breaks or I switch computers?',
    aAr: 'بياناتك في أمان تام. كل محل له قاعدة بيانات معزولة 100% ومربوطة بنسخ احتياطي سحابي مشفر ومزامنة مستمرة — بمجرد تسجيل دخولك على الجهاز الجديد بحساب Google أو كود الاشتراك، بترجعلك كل بضاعتك وفواتيرك وحساباتك.',
    aEn: 'Your data stays completely safe. Each store has a 100% isolated database with encrypted cloud backups and automatic sync — sign in on a new PC with Google or your code to restore everything.',
  },
  {
    qAr: 'هل أقدر أتابع المحل من الموبايل؟',
    qEn: 'Can I monitor and operate my store from mobile?',
    aAr: 'أيوة! تقدر تستخدم تطبيق الأندرويد (APK) أو تفتح نسخة الويب المباشرة (PWA) على أي موبايل أو تابلت، وكل فاتورة أو حركة مخزون بتتزامن بين الكمبيوتر والموبايل تلقائياً.',
    aEn: 'Yes! Use the native Android APK or open the installable Web PWA from any phone or tablet — sales and inventory stay synced between desktop and mobile automatically.',
  },
  {
    qAr: 'إزاي أمنع الكاشير من تعديل الأسعار أو رؤية صافي الأرباح؟',
    qEn: 'How do I stop cashiers from editing prices or viewing net profits?',
    aAr: 'سيستمات فيه نظام صلاحيات متكامل (المالك، المدير، الكاشير). كل موظف بيدخل بكود PIN خاص بيه، وصلاحية الخصومات وتقارير الأرباح وتعديل الأسعار مقفولة للمالك والمدير فقط.',
    aEn: 'Systemat includes strict role-based access control (Owner, Manager, Cashier). Each staff member signs into shifts with their own 4-digit PIN, while profit reports, pricing, and settings stay locked to owners and managers.',
  },
];
