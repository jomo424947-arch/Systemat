/**
 * أداة فحص وتنظيف والتحقق من جاهزية قاعدة بيانات Supabase لمنصة سيستمات (Systemat)
 * الاستخدام:
 *   node scripts/verify-supabase-schema.js           -> فحص الجداول والدوال والحاويات الحالية
 *   node scripts/verify-supabase-schema.js --purge-legacy -> حذف صفوف الجداول القديمة (licenses / backups) عبر REST قبل تطبيق SQL الجديد
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq !== -1) {
      const k = t.slice(0, eq).trim();
      const v = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (k && !(k in process.env)) process.env[k] = v;
    }
  }
}

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SERVICE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('❌ يرجى التأكد من وجود SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY في ملف .env');
  process.exit(1);
}

function apiReq(method, endpoint, body) {
  return new Promise((resolve, reject) => {
    const full = new URL(endpoint, SUPABASE_URL);
    const req = https.request(
      full,
      {
        method,
        headers: {
          apikey: SERVICE_KEY,
          Authorization: `Bearer ${SERVICE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: data ? JSON.parse(data) : null });
          } catch {
            resolve({ status: res.statusCode, raw: data });
          }
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

const REQUIRED_TABLES = [
  'platform_settings',
  'admin_users',
  'tenants',
  'tenant_devices',
  'tenant_backups',
  'sync_events',
  'store_settings',
  'store_users',
  'categories',
  'brands',
  'customers',
  'suppliers',
  'products',
  'product_variants',
  'product_barcodes',
  'batches',
  'shifts',
  'sales',
  'sale_items',
  'sale_payments',
  'stock_movements',
  'purchases',
  'purchase_items',
  'supplier_payments',
  'purchase_returns',
  'purchase_return_items',
  'customer_payments',
  'returns',
  'return_items',
  'cash_movements',
  'expenses',
  'promotions',
  'promotion_items',
  'product_price_history',
  'stock_counts',
  'stock_count_items',
  'device_serials',
  'repair_orders',
  'repair_parts',
  'repair_status_logs',
  'wallet_transactions',
  'used_phone_purchases',
  'audit_log',
];

const REQUIRED_RPCS = [
  '/rpc/systemat_register_tenant',
  '/rpc/systemat_get_my_tenant',
  '/rpc/systemat_sync_push',
  '/rpc/systemat_sync_pull',
];

const LEGACY_TABLES = ['licenses', 'backups'];

(async () => {
  const purgeLegacy = process.argv.includes('--purge-legacy');

  console.log(`🔍 فحص اتصال Supabase: ${SUPABASE_URL}`);
  const specRes = await apiReq('GET', '/rest/v1/');
  if (specRes.status !== 200 || !specRes.data) {
    console.error('❌ فشل قراءة مخطط Supabase:', specRes.status, specRes.raw || specRes.data);
    process.exit(1);
  }

  const paths = Object.keys(specRes.data.paths || {});
  const defs = Object.keys(specRes.data.definitions || {});

  const foundLegacy = LEGACY_TABLES.filter((t) => defs.includes(t));
  const missingTables = REQUIRED_TABLES.filter((t) => !defs.includes(t));
  const missingRpcs = REQUIRED_RPCS.filter((r) => !paths.includes(r));

  console.log(`📊 إجمالي الجداول المكتشفة في public: ${defs.length}`);

  if (purgeLegacy && foundLegacy.length > 0) {
    console.log('🧹 جاري تفريغ بيانات الجداول القديمة (licenses / backups)...');
    for (const tbl of foundLegacy) {
      const del = await apiReq('DELETE', `/rest/v1/${tbl}?id=not.is.null`);
      console.log(`   - تفريغ ${tbl}: status ${del.status}`);
    }
    const delBucket = await apiReq('DELETE', '/storage/v1/bucket/backups');
    console.log(`   - إزالة حاوية التخزين القديمة backups: status ${delBucket.status}`);
  }

  if (foundLegacy.length > 0) {
    console.log(`⚠️ جداول قديمة ما زالت موجودة: ${foundLegacy.join(', ')}`);
  } else {
    console.log('✅ لا توجد أي جداول قديمة من Mobix.');
  }

  if (missingTables.length === 0 && missingRpcs.length === 0) {
    console.log(`✅ جميع جداول سيستمات (${REQUIRED_TABLES.length} جدولاً) والدوال السحابية (${REQUIRED_RPCS.length} RPCs) مثبتة وتعمل بنجاح!`);
  } else {
    console.log(`⚠️ جداول سيستمات المطلوب تطبيقها: ${missingTables.length}/${REQUIRED_TABLES.length}`);
    console.log(`⚠️ دوال RPC المطلوب تطبيقها: ${missingRpcs.length}/${REQUIRED_RPCS.length}`);
    console.log('\n📋 لتطبيق التصفير والمخطط الجديد بنقرة واحدة:');
    console.log('   1. افتح الملف: supabase/migrations/20261127000000_systemat_unified_schema.sql');
    console.log('   2. انسخ محتواه بالكامل إلى Supabase SQL Editor واضغط RUN');
    console.log('   3. أعد تشغيل هذا السكريبت للتحقق: node scripts/verify-supabase-schema.js');
  }

  const bucketsRes = await apiReq('GET', '/storage/v1/bucket');
  const buckets = Array.isArray(bucketsRes.data) ? bucketsRes.data.map((b) => b.id) : [];
  console.log(`📦 حاويات التخزين (Storage Buckets): ${buckets.join(', ') || 'لا يوجد'}`);
})();
