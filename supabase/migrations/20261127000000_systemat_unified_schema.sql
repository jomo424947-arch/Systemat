-- ============================================================================
-- SYSTEMAT (سيستمات) — Unified Multi-Tenant Cloud Schema & Offline/Online Sync
-- Version: 20261127000000_systemat_unified_schema.sql
--
-- تنفيذ نظيف وشامل:
-- 1. حذف كافة الجداول والدوال والسياسات القديمة الخاصة بـ Mobix لمنع أي تعارض
-- 2. إنشاء بنية متعددة المتاجر (Multi-Tenant) تدعم كل الأنظمة (موبايلات، صيدلية بيطرية، تجزئة...)
-- 3. جداول تشغيلية موحدة بمعرفات UUID + tenant_id + updated_at + deleted_at للمزامنة الصفرية الأخطاء
-- 4. سياسات عزل صارمة Row Level Security (RLS) لكل متجر على حدة
-- 5. دوال RPC ذرية للتسجيل والمزامنة ثنائية الاتجاه (Push / Pull) والتحقق من الأجهزة
--
-- الصق هذا الملف بالكامل في Supabase SQL Editor واضغط RUN:
-- https://supabase.com/dashboard/project/juhhqychhdhxonmvkvpt/sql/new
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- STEP 0: تنظيف وإزالة جميع الجداول والدوال القديمة بالكامل (Clean Slate)
-- ============================================================================
DROP FUNCTION IF EXISTS public.verify_license(TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.is_admin_user() CASCADE;
DROP FUNCTION IF EXISTS public.systemat_is_super_admin() CASCADE;
DROP FUNCTION IF EXISTS public.systemat_register_tenant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.systemat_get_my_tenant(TEXT, TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.systemat_sync_push(UUID, TEXT, JSONB) CASCADE;
DROP FUNCTION IF EXISTS public.systemat_sync_pull(UUID, TIMESTAMPTZ, TEXT[], INTEGER) CASCADE;
DROP FUNCTION IF EXISTS public.systemat_touch_updated_at() CASCADE;

-- حذف الجداول القديمة من نظام Mobix
DROP TABLE IF EXISTS public.backups CASCADE;
DROP TABLE IF EXISTS public.licenses CASCADE;
DROP TABLE IF EXISTS public.admin_users CASCADE;

-- حذف أي جداول قديمة من تشغيل سابق لـ Systemat لضمان بناء نظيف 100%
DROP TABLE IF EXISTS public.sync_events CASCADE;
DROP TABLE IF EXISTS public.audit_log CASCADE;
DROP TABLE IF EXISTS public.used_phone_purchases CASCADE;
DROP TABLE IF EXISTS public.wallet_transactions CASCADE;
DROP TABLE IF EXISTS public.repair_status_logs CASCADE;
DROP TABLE IF EXISTS public.repair_parts CASCADE;
DROP TABLE IF EXISTS public.repair_orders CASCADE;
DROP TABLE IF EXISTS public.device_serials CASCADE;
DROP TABLE IF EXISTS public.stock_count_items CASCADE;
DROP TABLE IF EXISTS public.stock_counts CASCADE;
DROP TABLE IF EXISTS public.product_price_history CASCADE;
DROP TABLE IF EXISTS public.promotion_items CASCADE;
DROP TABLE IF EXISTS public.promotions CASCADE;
DROP TABLE IF EXISTS public.expenses CASCADE;
DROP TABLE IF EXISTS public.cash_movements CASCADE;
DROP TABLE IF EXISTS public.return_items CASCADE;
DROP TABLE IF EXISTS public.returns CASCADE;
DROP TABLE IF EXISTS public.customer_payments CASCADE;
DROP TABLE IF EXISTS public.purchase_return_items CASCADE;
DROP TABLE IF EXISTS public.purchase_returns CASCADE;
DROP TABLE IF EXISTS public.supplier_payments CASCADE;
DROP TABLE IF EXISTS public.purchase_items CASCADE;
DROP TABLE IF EXISTS public.purchases CASCADE;
DROP TABLE IF EXISTS public.stock_movements CASCADE;
DROP TABLE IF EXISTS public.sale_payments CASCADE;
DROP TABLE IF EXISTS public.sale_items CASCADE;
DROP TABLE IF EXISTS public.sales CASCADE;
DROP TABLE IF EXISTS public.shifts CASCADE;
DROP TABLE IF EXISTS public.batches CASCADE;
DROP TABLE IF EXISTS public.product_barcodes CASCADE;
DROP TABLE IF EXISTS public.product_variants CASCADE;
DROP TABLE IF EXISTS public.products CASCADE;
DROP TABLE IF EXISTS public.suppliers CASCADE;
DROP TABLE IF EXISTS public.customers CASCADE;
DROP TABLE IF EXISTS public.brands CASCADE;
DROP TABLE IF EXISTS public.categories CASCADE;
DROP TABLE IF EXISTS public.store_users CASCADE;
DROP TABLE IF EXISTS public.store_settings CASCADE;
DROP TABLE IF EXISTS public.tenant_backups CASCADE;
DROP TABLE IF EXISTS public.tenant_devices CASCADE;
DROP TABLE IF EXISTS public.tenants CASCADE;
DROP TABLE IF EXISTS public.platform_settings CASCADE;

-- ============================================================================
-- STEP 1: دوال مساعدة وجداول إدارة منصة «سيستمات»
-- ============================================================================
CREATE OR REPLACE FUNCTION public.systemat_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := timezone('utc'::text, now());
    RETURN NEW;
END;
$$;

-- 1.1 إعدادات المنصة العامة (يتحكم بها السوبر أدمن)
CREATE TABLE public.platform_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

INSERT INTO public.platform_settings (key, value) VALUES
    ('registration_mode', '"auto_trial"'::jsonb),
    ('default_trial_days', '14'::jsonb),
    ('default_max_devices', '2'::jsonb),
    ('available_systems', '["mobile_shop", "vet_pharmacy", "general_retail"]'::jsonb),
    ('platform_name', '{"ar": "سيستمات", "en": "Systemat"}'::jsonb);

-- 1.2 مسؤولو المنصة (Super Admins)
CREATE TABLE public.admin_users (
    email TEXT PRIMARY KEY,
    role TEXT NOT NULL DEFAULT 'super_admin' CHECK (role IN ('super_admin', 'support')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- اعتماد حسابات الأدمن المسجلة حالياً في Supabase Auth
INSERT INTO public.admin_users (email, role) VALUES
    ('dev@gmail.com', 'super_admin'),
    ('admin@jokerphone.com', 'super_admin')
ON CONFLICT (email) DO NOTHING;

CREATE OR REPLACE FUNCTION public.systemat_is_super_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN (
        (auth.jwt() -> 'app_metadata' ->> 'role') IN ('admin', 'super_admin')
        OR EXISTS (
            SELECT 1 FROM public.admin_users
            WHERE LOWER(email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
        )
    );
END;
$$;

-- 1.3 جدول المتاجر والاشتراكات الموحد (Tenants)
CREATE TABLE public.tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_auth_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    owner_name TEXT NOT NULL,
    owner_email TEXT NOT NULL,
    store_name TEXT NOT NULL,
    store_phone TEXT,
    store_address TEXT,
    business_type TEXT NOT NULL DEFAULT 'mobile_shop'
        CHECK (business_type IN ('mobile_shop', 'vet_pharmacy', 'general_retail')),
    language TEXT NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
    theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('light', 'dark')),
    currency TEXT NOT NULL DEFAULT 'ج.م',
    enabled_modules TEXT[] NOT NULL DEFAULT ARRAY[
        'pos', 'invoices', 'customers', 'products', 'inventory',
        'purchases', 'returns', 'cash', 'reports', 'cloud_sync', 'cloud_backup'
    ]::TEXT[],
    subscription_status TEXT NOT NULL DEFAULT 'trial'
        CHECK (subscription_status IN ('trial', 'active', 'pending_approval', 'suspended', 'expired')),
    plan_name TEXT NOT NULL DEFAULT 'trial',
    trial_ends_at TIMESTAMPTZ,
    subscription_ends_at TIMESTAMPTZ,
    license_key TEXT UNIQUE,
    max_devices INTEGER NOT NULL DEFAULT 2 CHECK (max_devices >= 1),
    last_sync_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX idx_tenants_unique_email
    ON public.tenants (LOWER(owner_email))
    WHERE deleted_at IS NULL;
CREATE INDEX idx_tenants_owner_auth ON public.tenants(owner_auth_id);
CREATE INDEX idx_tenants_business_type ON public.tenants(business_type);
CREATE INDEX idx_tenants_status ON public.tenants(subscription_status);

CREATE TRIGGER trg_tenants_updated_at
    BEFORE UPDATE ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION public.systemat_touch_updated_at();

-- دالة مساعدة سريعة لفحص ملكية المتجر داخل سياسات RLS
CREATE OR REPLACE FUNCTION public.systemat_user_owns_tenant(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.tenants t
        WHERE t.id = p_tenant_id
          AND t.deleted_at IS NULL
          AND (
              t.owner_auth_id = auth.uid()
              OR LOWER(t.owner_email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))
          )
    );
$$;

-- 1.4 الأجهزة المرتبطة بكل متجر (Hardware Binding & Multi-Device Control)
CREATE TABLE public.tenant_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    machine_id TEXT NOT NULL,
    device_name TEXT,
    platform TEXT,
    app_version TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    UNIQUE (tenant_id, machine_id)
);

CREATE INDEX idx_tenant_devices_tenant ON public.tenant_devices(tenant_id);

-- 1.5 النسخ الاحتياطية المشفرة لكل متجر
CREATE TABLE public.tenant_backups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    machine_id TEXT,
    size_bytes BIGINT NOT NULL DEFAULT 0,
    storage_path TEXT NOT NULL,
    app_version TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX idx_tenant_backups_tenant ON public.tenant_backups(tenant_id, created_at DESC);

-- 1.6 سجل منع تكرار عمليات المزامنة (Idempotency Ledger)
CREATE TABLE public.sync_events (
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    op_id TEXT NOT NULL,
    table_name TEXT NOT NULL,
    record_uuid UUID NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
    machine_id TEXT,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    PRIMARY KEY (tenant_id, op_id)
);

-- ============================================================================
-- STEP 2: جداول التشغيل الموحدة متعددة المتاجر (Synced Operational Tables)
-- كل جدول يحمل: id (UUID العالمي)، tenant_id، client_updated_at، updated_at، deleted_at
-- ============================================================================

-- 2.1 إعدادات المتجر القابلة للمزامنة
CREATE TABLE public.store_settings (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    setting_key TEXT NOT NULL,
    setting_value TEXT NOT NULL DEFAULT '',
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ,
    UNIQUE (tenant_id, setting_key)
);

-- 2.2 مستخدمو المتجر المحليون (الكاشير والمديرون والمالك)
CREATE TABLE public.store_users (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    pin_hash TEXT,
    role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    last_login TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ,
    UNIQUE (tenant_id, username)
);

-- 2.3 التصنيفات
CREATE TABLE public.categories (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.4 الماركات والشركات المنتجة
CREATE TABLE public.brands (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.5 العملاء
CREATE TABLE public.customers (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT,
    credit_limit BIGINT NOT NULL DEFAULT 0,
    balance BIGINT NOT NULL DEFAULT 0,
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.6 الموردون وشركات الأدوية / الموزعون
CREATE TABLE public.suppliers (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    balance BIGINT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.7 المنتجات / الأدوية
CREATE TABLE public.products (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL,
    name_en TEXT,
    category_uuid UUID,
    brand_uuid UUID,
    unit TEXT NOT NULL DEFAULT 'قطعة',
    image_path TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.8 درجات / أحجام / تركيزات المنتجات
CREATE TABLE public.product_variants (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    product_uuid UUID NOT NULL,
    name TEXT,
    sku TEXT,
    sale_price BIGINT NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
    min_stock INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.9 الباركودات
CREATE TABLE public.product_barcodes (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    variant_uuid UUID NOT NULL,
    barcode TEXT NOT NULL,
    is_internal BOOLEAN NOT NULL DEFAULT false,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.10 دفعات التوريد وتواريخ الصلاحية (Batches - FEFO)
CREATE TABLE public.batches (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    variant_uuid UUID NOT NULL,
    batch_no TEXT,
    expiry_date TEXT,
    unit_cost BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    qty_remaining INTEGER NOT NULL DEFAULT 0 CHECK (qty_remaining >= 0),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    received_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.11 الورديات
CREATE TABLE public.shifts (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    user_uuid UUID,
    opening_balance BIGINT NOT NULL DEFAULT 0,
    closing_balance BIGINT,
    expected_balance BIGINT,
    difference BIGINT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    closed_at TIMESTAMPTZ,
    notes TEXT,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.12 فواتير المبيعات
CREATE TABLE public.sales (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    seq_no INTEGER NOT NULL,
    invoice_no TEXT NOT NULL,
    user_uuid UUID,
    shift_uuid UUID,
    customer_uuid UUID,
    subtotal BIGINT NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_amount BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total BIGINT NOT NULL DEFAULT 0 CHECK (total >= 0),
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided', 'held')),
    void_reason TEXT,
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.13 بنود المبيعات
CREATE TABLE public.sale_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    sale_uuid UUID NOT NULL,
    variant_uuid UUID,
    batch_uuid UUID,
    product_name TEXT NOT NULL,
    variant_name TEXT,
    qty INTEGER NOT NULL CHECK (qty > 0),
    unit_price BIGINT NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    unit_cost BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    discount_amount BIGINT NOT NULL DEFAULT 0,
    line_total BIGINT NOT NULL DEFAULT 0,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.14 مدفوعات الفاتورة
CREATE TABLE public.sale_payments (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    sale_uuid UUID NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'wallet', 'credit')),
    amount BIGINT NOT NULL CHECK (amount > 0),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.15 حركات المخزون (Append-Only Ledger)
CREATE TABLE public.stock_movements (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    batch_uuid UUID,
    type TEXT NOT NULL CHECK (type IN (
        'purchase', 'sale', 'sale_return', 'purchase_return',
        'adjust_in', 'adjust_out', 'expired', 'tester'
    )),
    qty INTEGER NOT NULL CHECK (qty <> 0),
    ref_type TEXT,
    ref_uuid TEXT,
    user_uuid UUID,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.16 المشتريات وبنودها ومدفوعات ومرتجعات الموردين
CREATE TABLE public.purchases (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    invoice_no TEXT,
    supplier_uuid UUID,
    subtotal BIGINT NOT NULL DEFAULT 0,
    discount BIGINT NOT NULL DEFAULT 0,
    tax BIGINT NOT NULL DEFAULT 0,
    total BIGINT NOT NULL DEFAULT 0 CHECK (total >= 0),
    paid BIGINT NOT NULL DEFAULT 0 CHECK (paid >= 0),
    payment_method TEXT,
    status TEXT NOT NULL DEFAULT 'completed',
    user_uuid UUID,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.purchase_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    purchase_uuid UUID NOT NULL,
    variant_uuid UUID,
    batch_uuid UUID,
    qty INTEGER NOT NULL CHECK (qty > 0),
    unit_cost BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    total_cost BIGINT NOT NULL DEFAULT 0,
    expiry_date TEXT,
    suggested_price BIGINT,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.supplier_payments (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    supplier_uuid UUID,
    amount BIGINT NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL,
    note TEXT,
    user_uuid UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.purchase_returns (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    purchase_uuid UUID,
    supplier_uuid UUID,
    total_refund BIGINT NOT NULL DEFAULT 0 CHECK (total_refund >= 0),
    user_uuid UUID,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.purchase_return_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    return_uuid UUID NOT NULL,
    purchase_item_uuid UUID,
    variant_uuid UUID,
    batch_uuid UUID,
    qty INTEGER NOT NULL CHECK (qty > 0),
    unit_cost BIGINT NOT NULL DEFAULT 0,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.17 مدفوعات العملاء والمرتجعات
CREATE TABLE public.customer_payments (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    customer_uuid UUID,
    amount BIGINT NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL,
    note TEXT,
    user_uuid UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.returns (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    sale_uuid UUID,
    user_uuid UUID,
    total_refund BIGINT NOT NULL DEFAULT 0 CHECK (total_refund >= 0),
    refund_method TEXT NOT NULL CHECK (refund_method IN ('cash', 'credit', 'exchange')),
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.return_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    return_uuid UUID NOT NULL,
    sale_item_uuid UUID,
    variant_uuid UUID,
    batch_uuid UUID,
    qty INTEGER NOT NULL CHECK (qty > 0),
    condition TEXT NOT NULL CHECK (condition IN ('good', 'damaged')),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.18 حركات الخزينة والمصروفات
CREATE TABLE public.cash_movements (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    shift_uuid UUID,
    user_uuid UUID,
    type TEXT NOT NULL CHECK (type IN ('sale', 'refund', 'expense', 'deposit', 'withdrawal')),
    amount BIGINT NOT NULL,
    ref_type TEXT,
    ref_uuid TEXT,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.expenses (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    shift_uuid UUID,
    user_uuid UUID,
    category TEXT NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.19 العروض الترويجية وتاريخ الأسعار والجرد
CREATE TABLE public.promotions (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    code TEXT,
    type TEXT NOT NULL CHECK (type IN ('percentage', 'fixed_amount', 'bogo', 'bundle')),
    discount_value BIGINT NOT NULL DEFAULT 0,
    min_qty INTEGER NOT NULL DEFAULT 1,
    start_date TEXT,
    end_date TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.promotion_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    promotion_uuid UUID NOT NULL,
    product_uuid UUID,
    variant_uuid UUID,
    category_uuid UUID,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.product_price_history (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    variant_uuid UUID NOT NULL,
    old_price BIGINT NOT NULL,
    new_price BIGINT NOT NULL,
    user_uuid UUID,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.stock_counts (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    scope TEXT NOT NULL CHECK (scope IN ('all', 'category', 'brand', 'manual')),
    scope_uuid UUID,
    status TEXT NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress', 'reviewed', 'approved', 'cancelled')),
    user_uuid UUID,
    approved_by_uuid UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    completed_at TIMESTAMPTZ,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.stock_count_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    count_uuid UUID NOT NULL,
    variant_uuid UUID NOT NULL,
    system_qty INTEGER NOT NULL,
    counted_qty INTEGER,
    difference INTEGER,
    note TEXT,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.20 جداول وحدة محلات الموبايلات والصيانة (IMEI, Repairs, Wallets, Used Phones)
CREATE TABLE public.device_serials (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    variant_uuid UUID,
    imei_1 TEXT NOT NULL,
    imei_2 TEXT,
    serial_no TEXT,
    battery_health INTEGER,
    condition TEXT NOT NULL DEFAULT 'new'
        CHECK (condition IN ('new', 'used_like_new', 'used_good', 'used_fair')),
    status TEXT NOT NULL DEFAULT 'in_stock'
        CHECK (status IN ('in_stock', 'sold', 'in_repair', 'returned', 'reserved')),
    warranty_months INTEGER NOT NULL DEFAULT 12,
    sale_item_uuid UUID,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.repair_orders (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    seq_no INTEGER NOT NULL,
    repair_code TEXT NOT NULL,
    customer_uuid UUID,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    technician_uuid UUID,
    user_uuid UUID,
    shift_uuid UUID,
    device_brand TEXT NOT NULL,
    device_model TEXT NOT NULL,
    device_color TEXT,
    imei_serial TEXT,
    passcode_pattern TEXT,
    reported_issue TEXT NOT NULL,
    inspection_notes TEXT,
    device_condition TEXT,
    received_accessories TEXT,
    estimated_cost BIGINT NOT NULL DEFAULT 0,
    deposit_amount BIGINT NOT NULL DEFAULT 0,
    labor_cost BIGINT NOT NULL DEFAULT 0,
    parts_cost BIGINT NOT NULL DEFAULT 0,
    total_cost BIGINT NOT NULL DEFAULT 0,
    paid_amount BIGINT NOT NULL DEFAULT 0,
    deposit_invoice_uuid UUID,
    delivery_invoice_uuid UUID,
    deposit_method TEXT DEFAULT 'cash',
    delivery_method TEXT DEFAULT 'cash',
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN (
        'received', 'inspecting', 'pending_approval',
        'in_progress', 'ready', 'delivered', 'cancelled'
    )),
    warranty_days INTEGER NOT NULL DEFAULT 30,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    ready_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    notes TEXT,
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.repair_parts (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    repair_uuid UUID NOT NULL,
    variant_uuid UUID,
    batch_uuid UUID,
    item_name TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
    unit_cost BIGINT NOT NULL DEFAULT 0,
    unit_price BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.repair_status_logs (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    repair_uuid UUID NOT NULL,
    old_status TEXT,
    new_status TEXT NOT NULL,
    user_uuid UUID,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.wallet_transactions (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    shift_uuid UUID,
    user_uuid UUID,
    wallet_type TEXT NOT NULL CHECK (wallet_type IN (
        'vodafone_cash', 'instapay', 'orange_cash', 'etisalat_cash', 'we_pay', 'other'
    )),
    tx_type TEXT NOT NULL CHECK (tx_type IN ('cash_in', 'cash_out')),
    customer_phone TEXT,
    amount BIGINT NOT NULL CHECK (amount > 0),
    fee_commission BIGINT NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE public.used_phone_purchases (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    seq_no INTEGER NOT NULL,
    purchase_code TEXT NOT NULL,
    seller_name TEXT NOT NULL,
    seller_national_id TEXT,
    seller_phone TEXT NOT NULL,
    device_brand TEXT NOT NULL,
    device_model TEXT NOT NULL,
    imei_1 TEXT NOT NULL,
    imei_2 TEXT,
    serial_no TEXT,
    device_condition TEXT,
    purchase_price BIGINT NOT NULL CHECK (purchase_price >= 0),
    suggested_sale_price BIGINT NOT NULL CHECK (suggested_sale_price >= 0),
    user_uuid UUID,
    shift_uuid UUID,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- 2.21 سجل التدقيق الأمني
CREATE TABLE public.audit_log (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    user_uuid UUID,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_ref TEXT,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    client_updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    deleted_at TIMESTAMPTZ
);

-- ============================================================================
-- STEP 3: الفهارس الموحدة وسياسات Row Level Security (RLS) على كافة الجداول
-- ============================================================================
DO $$
DECLARE
    v_tbl TEXT;
    v_synced_tables TEXT[] := ARRAY[
        'store_settings', 'store_users', 'categories', 'brands', 'customers', 'suppliers',
        'products', 'product_variants', 'product_barcodes', 'batches', 'shifts',
        'sales', 'sale_items', 'sale_payments', 'stock_movements',
        'purchases', 'purchase_items', 'supplier_payments', 'purchase_returns', 'purchase_return_items',
        'customer_payments', 'returns', 'return_items', 'cash_movements', 'expenses',
        'promotions', 'promotion_items', 'product_price_history', 'stock_counts', 'stock_count_items',
        'device_serials', 'repair_orders', 'repair_parts', 'repair_status_logs',
        'wallet_transactions', 'used_phone_purchases', 'audit_log'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_synced_tables LOOP
        -- فهرس تسريع السحب التدريجي للمزامنة
        EXECUTE format(
            'CREATE INDEX IF NOT EXISTS idx_%I_tenant_updated ON public.%I (tenant_id, updated_at)',
            v_tbl, v_tbl
        );
        -- تفعيل RLS
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
        -- سياسة وصول مالك المتجر لبياناته فقط
        EXECUTE format(
            'CREATE POLICY "tenant_owner_access" ON public.%I FOR ALL TO authenticated
             USING (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin())
             WITH CHECK (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin())',
            v_tbl
        );
    END LOOP;
END;
$$;

-- RLS لجداول المنصة الأساسية
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "platform_settings_read_all" ON public.platform_settings
    FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "platform_settings_admin_write" ON public.platform_settings
    FOR ALL TO authenticated
    USING (public.systemat_is_super_admin())
    WITH CHECK (public.systemat_is_super_admin());

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_users_super_admin" ON public.admin_users
    FOR ALL TO authenticated
    USING (public.systemat_is_super_admin())
    WITH CHECK (public.systemat_is_super_admin());

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenants_owner_select" ON public.tenants
    FOR SELECT TO authenticated
    USING (
        (deleted_at IS NULL AND (owner_auth_id = auth.uid() OR LOWER(owner_email) = LOWER(COALESCE(auth.jwt() ->> 'email', ''))))
        OR public.systemat_is_super_admin()
    );
CREATE POLICY "tenants_owner_update" ON public.tenants
    FOR UPDATE TO authenticated
    USING (
        (deleted_at IS NULL AND owner_auth_id = auth.uid())
        OR public.systemat_is_super_admin()
    )
    WITH CHECK (
        (deleted_at IS NULL AND owner_auth_id = auth.uid())
        OR public.systemat_is_super_admin()
    );
CREATE POLICY "tenants_super_admin_all" ON public.tenants
    FOR ALL TO authenticated
    USING (public.systemat_is_super_admin())
    WITH CHECK (public.systemat_is_super_admin());

ALTER TABLE public.tenant_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_devices_access" ON public.tenant_devices
    FOR ALL TO authenticated
    USING (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin())
    WITH CHECK (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin());

ALTER TABLE public.tenant_backups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_backups_access" ON public.tenant_backups
    FOR ALL TO authenticated
    USING (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin())
    WITH CHECK (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin());

ALTER TABLE public.sync_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "sync_events_access" ON public.sync_events
    FOR ALL TO authenticated
    USING (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin())
    WITH CHECK (public.systemat_user_owns_tenant(tenant_id) OR public.systemat_is_super_admin());

-- ============================================================================
-- STEP 4: الدوال السحابية الذرية (RPCs: Registration, Login/Device, Sync Push/Pull)
-- ============================================================================

-- 4.1 تسجيل متجر جديد ذرياً بعد إنشاء حساب المستخدم في Supabase Auth
CREATE OR REPLACE FUNCTION public.systemat_register_tenant(
    p_store_name TEXT,
    p_owner_name TEXT,
    p_business_type TEXT,
    p_store_phone TEXT DEFAULT NULL,
    p_store_address TEXT DEFAULT NULL,
    p_language TEXT DEFAULT 'ar',
    p_theme TEXT DEFAULT 'dark',
    p_machine_id TEXT DEFAULT NULL,
    p_device_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_email TEXT;
    v_mode TEXT;
    v_trial_days INTEGER;
    v_max_devices INTEGER;
    v_status TEXT;
    v_trial_end TIMESTAMPTZ;
    v_modules TEXT[];
    v_license_key TEXT;
    v_tenant public.tenants%ROWTYPE;
BEGIN
    v_uid := auth.uid();
    v_email := LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')));

    IF v_uid IS NULL OR v_email = '' THEN
        RETURN jsonb_build_object('error', 'UNAUTHORIZED', 'message', 'يجب تسجيل الدخول أولاً لإنشاء المتجر');
    END IF;

    IF p_business_type NOT IN ('mobile_shop', 'vet_pharmacy', 'general_retail') THEN
        RETURN jsonb_build_object('error', 'INVALID_BUSINESS_TYPE', 'message', 'نوع النشاط المختار غير مدعوم');
    END IF;

    -- التحقق من عدم وجود متجر سابق لنفس الحساب
    SELECT * INTO v_tenant
    FROM public.tenants
    WHERE (owner_auth_id = v_uid OR LOWER(owner_email) = v_email)
      AND deleted_at IS NULL
    LIMIT 1;

    IF FOUND THEN
        -- ربط owner_auth_id إذا كان مضافاً مسبقاً من لوحة الأدمن
        IF v_tenant.owner_auth_id IS NULL THEN
            UPDATE public.tenants SET owner_auth_id = v_uid WHERE id = v_tenant.id RETURNING * INTO v_tenant;
        END IF;
        RETURN jsonb_build_object('ok', true, 'already_exists', true, 'tenant', to_jsonb(v_tenant));
    END IF;

    -- قراءة سياسة التسجيل من إعدادات المنصة
    SELECT COALESCE(value #>> '{}', 'auto_trial') INTO v_mode
    FROM public.platform_settings WHERE key = 'registration_mode';

    SELECT COALESCE((value #>> '{}')::INTEGER, 14) INTO v_trial_days
    FROM public.platform_settings WHERE key = 'default_trial_days';

    SELECT COALESCE((value #>> '{}')::INTEGER, 2) INTO v_max_devices
    FROM public.platform_settings WHERE key = 'default_max_devices';

    IF v_mode = 'admin_approval' THEN
        v_status := 'pending_approval';
        v_trial_end := NULL;
    ELSE
        v_status := 'trial';
        v_trial_end := timezone('utc'::text, now()) + make_interval(days => GREATEST(v_trial_days, 1));
    END IF;

    -- تحديد الوحدات الافتراضية حسب نوع النشاط
    IF p_business_type = 'mobile_shop' THEN
        v_modules := ARRAY['pos','invoices','repairs','imei_tracking','wallets','used_phones','customers','products','inventory','purchases','returns','cash','reports','cloud_sync','cloud_backup'];
    ELSIF p_business_type = 'vet_pharmacy' THEN
        v_modules := ARRAY['pos','invoices','customers','products','inventory','batches_fefo','vet_prescriptions','purchases','returns','cash','reports','cloud_sync','cloud_backup'];
    ELSE
        v_modules := ARRAY['pos','invoices','customers','products','inventory','purchases','returns','cash','reports','cloud_sync','cloud_backup'];
    END IF;

    v_license_key := 'SYS-' || to_char(now(), 'YYYY') || '-' ||
                     UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 4)) || '-' ||
                     UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 5, 4));

    INSERT INTO public.tenants (
        owner_auth_id, owner_name, owner_email, store_name, store_phone, store_address,
        business_type, language, theme, enabled_modules, subscription_status, plan_name,
        trial_ends_at, license_key, max_devices
    ) VALUES (
        v_uid,
        TRIM(p_owner_name),
        v_email,
        TRIM(p_store_name),
        NULLIF(TRIM(COALESCE(p_store_phone, '')), ''),
        NULLIF(TRIM(COALESCE(p_store_address, '')), ''),
        p_business_type,
        CASE WHEN p_language IN ('ar', 'en') THEN p_language ELSE 'ar' END,
        CASE WHEN p_theme IN ('light', 'dark') THEN p_theme ELSE 'dark' END,
        v_modules,
        v_status,
        CASE WHEN v_status = 'trial' THEN 'trial' ELSE 'pending' END,
        v_trial_end,
        v_license_key,
        v_max_devices
    )
    RETURNING * INTO v_tenant;

    IF p_machine_id IS NOT NULL AND TRIM(p_machine_id) <> '' THEN
        INSERT INTO public.tenant_devices (tenant_id, machine_id, device_name, is_active)
        VALUES (v_tenant.id, TRIM(p_machine_id), COALESCE(p_device_name, 'Main PC'), true)
        ON CONFLICT (tenant_id, machine_id) DO UPDATE
        SET last_seen_at = timezone('utc'::text, now()), is_active = true;
    END IF;

    RETURN jsonb_build_object('ok', true, 'already_exists', false, 'tenant', to_jsonb(v_tenant));
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_register_tenant(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 4.2 جلب ملف المتجر للمستخدم الحالي وتسجيل/التحقق من الجهاز
CREATE OR REPLACE FUNCTION public.systemat_get_my_tenant(
    p_machine_id TEXT DEFAULT NULL,
    p_device_name TEXT DEFAULT NULL,
    p_platform TEXT DEFAULT NULL,
    p_app_version TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_email TEXT;
    v_tenant public.tenants%ROWTYPE;
    v_active_devices INTEGER;
    v_existing_device BOOLEAN;
BEGIN
    v_uid := auth.uid();
    v_email := LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')));

    IF v_uid IS NULL THEN
        RETURN jsonb_build_object('error', 'UNAUTHORIZED', 'message', 'الجلسة غير مصرح بها');
    END IF;

    SELECT * INTO v_tenant
    FROM public.tenants
    WHERE (owner_auth_id = v_uid OR LOWER(owner_email) = v_email)
      AND deleted_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('error', 'TENANT_NOT_FOUND', 'message', 'لا يوجد متجر مرتبط بهذا الحساب بعد');
    END IF;

    -- ربط auth.uid إذا كان المتجر أنشئ مسبقاً من لوحة الأدمن بالبريد الإلكتروني
    IF v_tenant.owner_auth_id IS NULL THEN
        UPDATE public.tenants SET owner_auth_id = v_uid WHERE id = v_tenant.id RETURNING * INTO v_tenant;
    END IF;

    -- تحديث حالة انتهاء الفترة التجريبية أو الاشتراك تلقائياً
    IF v_tenant.subscription_status = 'trial' AND v_tenant.trial_ends_at IS NOT NULL AND v_tenant.trial_ends_at < now() THEN
        UPDATE public.tenants SET subscription_status = 'expired' WHERE id = v_tenant.id RETURNING * INTO v_tenant;
    ELSIF v_tenant.subscription_status = 'active' AND v_tenant.subscription_ends_at IS NOT NULL AND v_tenant.subscription_ends_at < now() THEN
        UPDATE public.tenants SET subscription_status = 'expired' WHERE id = v_tenant.id RETURNING * INTO v_tenant;
    END IF;

    -- التحقق من ربط الجهاز ضمن الحد المسموح
    IF p_machine_id IS NOT NULL AND TRIM(p_machine_id) <> '' THEN
        SELECT EXISTS (
            SELECT 1 FROM public.tenant_devices
            WHERE tenant_id = v_tenant.id AND machine_id = TRIM(p_machine_id) AND is_active = true
        ) INTO v_existing_device;

        IF NOT v_existing_device THEN
            SELECT COUNT(*) INTO v_active_devices
            FROM public.tenant_devices
            WHERE tenant_id = v_tenant.id AND is_active = true;

            IF v_active_devices >= v_tenant.max_devices THEN
                RETURN jsonb_build_object(
                    'error', 'MAX_DEVICES_REACHED',
                    'message', 'تم الوصول للحد الأقصى لعدد الأجهزة المسموح بها لهذا الاشتراك. يرجى فك ربط جهاز قديم من لوحة الأدمن.',
                    'tenant', to_jsonb(v_tenant)
                );
            END IF;

            INSERT INTO public.tenant_devices (tenant_id, machine_id, device_name, platform, app_version, is_active)
            VALUES (v_tenant.id, TRIM(p_machine_id), p_device_name, p_platform, p_app_version, true)
            ON CONFLICT (tenant_id, machine_id) DO UPDATE
            SET is_active = true,
                device_name = COALESCE(EXCLUDED.device_name, public.tenant_devices.device_name),
                platform = COALESCE(EXCLUDED.platform, public.tenant_devices.platform),
                app_version = COALESCE(EXCLUDED.app_version, public.tenant_devices.app_version),
                last_seen_at = timezone('utc'::text, now());
        ELSE
            UPDATE public.tenant_devices
            SET last_seen_at = timezone('utc'::text, now()),
                app_version = COALESCE(p_app_version, app_version)
            WHERE tenant_id = v_tenant.id AND machine_id = TRIM(p_machine_id);
        END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'tenant', to_jsonb(v_tenant));
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_get_my_tenant(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 4.3 دالة الرفع المجمع الآمن للمزامنة (Idempotent Batch Push RPC)
CREATE OR REPLACE FUNCTION public.systemat_sync_push(
    p_tenant_id UUID,
    p_machine_id TEXT,
    p_ops JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_op JSONB;
    v_op_id TEXT;
    v_table TEXT;
    v_rec_uuid UUID;
    v_operation TEXT;
    v_payload JSONB;
    v_client_ts TIMESTAMPTZ;
    v_synced_ids JSONB := '[]'::jsonb;
    v_failed_ops JSONB := '[]'::jsonb;
    v_allowed_tables TEXT[] := ARRAY[
        'store_settings', 'store_users', 'categories', 'brands', 'customers', 'suppliers',
        'products', 'product_variants', 'product_barcodes', 'batches', 'shifts',
        'sales', 'sale_items', 'sale_payments', 'stock_movements',
        'purchases', 'purchase_items', 'supplier_payments', 'purchase_returns', 'purchase_return_items',
        'customer_payments', 'returns', 'return_items', 'cash_movements', 'expenses',
        'promotions', 'promotion_items', 'product_price_history', 'stock_counts', 'stock_count_items',
        'device_serials', 'repair_orders', 'repair_parts', 'repair_status_logs',
        'wallet_transactions', 'used_phone_purchases', 'audit_log'
    ];
    v_tenant_status TEXT;
    v_cols TEXT;
    v_updates TEXT;
    v_row JSONB;
BEGIN
    -- التحقق من الملكية والصلاحية
    IF NOT (public.systemat_user_owns_tenant(p_tenant_id) OR public.systemat_is_super_admin()) THEN
        RETURN jsonb_build_object('error', 'FORBIDDEN', 'message', 'غير مصرح بالمزامنة لهذا المتجر');
    END IF;

    SELECT subscription_status INTO v_tenant_status
    FROM public.tenants WHERE id = p_tenant_id AND deleted_at IS NULL;

    IF v_tenant_status = 'suspended' THEN
        RETURN jsonb_build_object('error', 'TENANT_SUSPENDED', 'message', 'تم إيقاف الاشتراك مؤقتاً من قبل الإدارة');
    END IF;

    IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
        RETURN jsonb_build_object('ok', true, 'synced_op_ids', '[]'::jsonb, 'failed_ops', '[]'::jsonb, 'server_time', timezone('utc'::text, now()));
    END IF;

    FOR v_op IN SELECT * FROM jsonb_array_elements(p_ops) LOOP
        v_op_id := COALESCE(v_op ->> 'op_id', '');
        v_table := COALESCE(v_op ->> 'table_name', '');
        v_operation := COALESCE(v_op ->> 'operation', 'upsert');
        v_payload := COALESCE(v_op -> 'payload', '{}'::jsonb);

        BEGIN
            IF v_op_id = '' OR NOT (v_table = ANY(v_allowed_tables)) THEN
                RAISE EXCEPTION 'Invalid op_id or table_name: %', v_table;
            END IF;

            v_rec_uuid := (v_op ->> 'record_uuid')::UUID;
            v_client_ts := COALESCE((v_op ->> 'client_updated_at')::TIMESTAMPTZ, timezone('utc'::text, now()));

            -- فحص منع التكرار (Idempotency)
            IF EXISTS (SELECT 1 FROM public.sync_events WHERE tenant_id = p_tenant_id AND op_id = v_op_id) THEN
                v_synced_ids := v_synced_ids || to_jsonb(v_op_id);
                CONTINUE;
            END IF;

            IF v_operation = 'delete' THEN
                EXECUTE format(
                    'UPDATE public.%I SET deleted_at = timezone(''utc''::text, now()), updated_at = timezone(''utc''::text, now()) WHERE id = $1 AND tenant_id = $2',
                    v_table
                ) USING v_rec_uuid, p_tenant_id;
            ELSE
                -- حقن المعرفات السيادية الإجبارية في JSON الصف لمنع أي تلاعب بـ tenant_id
                v_row := v_payload || jsonb_build_object(
                    'id', v_rec_uuid,
                    'tenant_id', p_tenant_id,
                    'client_updated_at', v_client_ts,
                    'updated_at', timezone('utc'::text, now())
                );

                -- بناء قائمة الأعمدة الصالحة فقط الموجودة فعلياً في الجدول المستهدف
                SELECT
                    string_agg(quote_ident(c.column_name), ', '),
                    string_agg(
                        format('%I = EXCLUDED.%I', c.column_name, c.column_name),
                        ', '
                    ) FILTER (WHERE c.column_name NOT IN ('id', 'tenant_id', 'created_at'))
                INTO v_cols, v_updates
                FROM information_schema.columns c
                WHERE c.table_schema = 'public'
                  AND c.table_name = v_table
                  AND v_row ? c.column_name;

                IF v_cols IS NULL THEN
                    RAISE EXCEPTION 'No valid columns for table %', v_table;
                END IF;

                -- معالجة خاصة لجدول store_settings (القيد الفريد على tenant_id + setting_key)
                IF v_table = 'store_settings' THEN
                    INSERT INTO public.store_settings (id, tenant_id, setting_key, setting_value, client_updated_at, updated_at, deleted_at)
                    VALUES (
                        v_rec_uuid,
                        p_tenant_id,
                        v_row ->> 'setting_key',
                        COALESCE(v_row ->> 'setting_value', ''),
                        v_client_ts,
                        timezone('utc'::text, now()),
                        (v_row ->> 'deleted_at')::TIMESTAMPTZ
                    )
                    ON CONFLICT (tenant_id, setting_key) DO UPDATE
                    SET setting_value = EXCLUDED.setting_value,
                        client_updated_at = EXCLUDED.client_updated_at,
                        updated_at = timezone('utc'::text, now()),
                        deleted_at = EXCLUDED.deleted_at;
                ELSIF v_table = 'store_users' THEN
                    EXECUTE format(
                        'INSERT INTO public.store_users (%s) SELECT %s FROM jsonb_populate_record(NULL::public.store_users, $1)
                         ON CONFLICT (id) DO UPDATE SET %s WHERE public.store_users.tenant_id = $2',
                        v_cols, v_cols, v_updates
                    ) USING v_row, p_tenant_id;
                ELSE
                    EXECUTE format(
                        'INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)
                         ON CONFLICT (id) DO UPDATE SET %s WHERE public.%I.tenant_id = $2',
                        v_table, v_cols, v_cols, v_table, v_updates, v_table
                    ) USING v_row, p_tenant_id;
                END IF;
            END IF;

            INSERT INTO public.sync_events (tenant_id, op_id, table_name, record_uuid, operation, machine_id)
            VALUES (p_tenant_id, v_op_id, v_table, v_rec_uuid, v_operation, p_machine_id)
            ON CONFLICT (tenant_id, op_id) DO NOTHING;

            v_synced_ids := v_synced_ids || to_jsonb(v_op_id);
        EXCEPTION WHEN OTHERS THEN
            v_failed_ops := v_failed_ops || jsonb_build_object(
                'op_id', v_op_id,
                'table_name', v_table,
                'error', SQLERRM
            );
        END;
    END LOOP;

    UPDATE public.tenants
    SET last_sync_at = timezone('utc'::text, now())
    WHERE id = p_tenant_id;

    RETURN jsonb_build_object(
        'ok', true,
        'synced_op_ids', v_synced_ids,
        'failed_ops', v_failed_ops,
        'server_time', timezone('utc'::text, now())
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_sync_push(UUID, TEXT, JSONB) TO authenticated;

-- 4.4 دالة السحب التدريجي للمزامنة (Incremental Pull RPC)
CREATE OR REPLACE FUNCTION public.systemat_sync_pull(
    p_tenant_id UUID,
    p_since TIMESTAMPTZ DEFAULT '1970-01-01T00:00:00Z'::timestamptz,
    p_tables TEXT[] DEFAULT NULL,
    p_limit INTEGER DEFAULT 500
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ordered_tables TEXT[] := ARRAY[
        'store_settings', 'store_users', 'categories', 'brands', 'customers', 'suppliers',
        'products', 'product_variants', 'product_barcodes', 'batches', 'shifts',
        'sales', 'sale_items', 'sale_payments', 'stock_movements',
        'purchases', 'purchase_items', 'supplier_payments', 'purchase_returns', 'purchase_return_items',
        'customer_payments', 'returns', 'return_items', 'cash_movements', 'expenses',
        'promotions', 'promotion_items', 'product_price_history', 'stock_counts', 'stock_count_items',
        'device_serials', 'repair_orders', 'repair_parts', 'repair_status_logs',
        'wallet_transactions', 'used_phone_purchases', 'audit_log'
    ];
    v_tbl TEXT;
    v_rows JSONB;
    v_changes JSONB := '{}'::jsonb;
    v_total_count INTEGER := 0;
    v_row_count INTEGER := 0;
BEGIN
    IF NOT (public.systemat_user_owns_tenant(p_tenant_id) OR public.systemat_is_super_admin()) THEN
        RETURN jsonb_build_object('error', 'FORBIDDEN', 'message', 'غير مصرح بسحب بيانات هذا المتجر');
    END IF;

    FOREACH v_tbl IN ARRAY v_ordered_tables LOOP
        IF p_tables IS NOT NULL AND NOT (v_tbl = ANY(p_tables)) THEN
            CONTINUE;
        END IF;

        EXECUTE format(
            'SELECT COALESCE(jsonb_agg(to_jsonb(t)), ''[]''::jsonb), COUNT(*)
             FROM (
                 SELECT * FROM public.%I
                 WHERE tenant_id = $1 AND updated_at > $2
                 ORDER BY updated_at ASC
                 LIMIT $3
             ) t',
            v_tbl
        ) INTO v_rows, v_row_count USING p_tenant_id, COALESCE(p_since, '1970-01-01T00:00:00Z'::timestamptz), GREATEST(p_limit, 1);

        IF v_row_count > 0 THEN
            v_changes := v_changes || jsonb_build_object(v_tbl, v_rows);
            v_total_count := v_total_count + v_row_count;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'ok', true,
        'changes', v_changes,
        'total_count', v_total_count,
        'server_time', timezone('utc'::text, now())
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_sync_pull(UUID, TIMESTAMPTZ, TEXT[], INTEGER) TO authenticated;

-- ============================================================================
-- STEP 5: حاوية التخزين السحابي الخاصة للنسخ الاحتياطية المشفرة
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'systemat-backups',
    'systemat-backups',
    false,
    524288000,
    ARRAY['application/octet-stream', 'application/gzip', 'application/x-sqlite3']
)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Deny direct public access to systemat-backups bucket" ON storage.objects;
CREATE POLICY "Deny direct public access to systemat-backups bucket"
    ON storage.objects FOR ALL TO anon
    USING (bucket_id = 'systemat-backups' AND false)
    WITH CHECK (bucket_id = 'systemat-backups' AND false);

DROP POLICY IF EXISTS "Tenant owner backup bucket access" ON storage.objects;
CREATE POLICY "Tenant owner backup bucket access"
    ON storage.objects FOR ALL TO authenticated
    USING (
        bucket_id = 'systemat-backups'
        AND (
            public.systemat_is_super_admin()
            OR (
                split_part(name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                AND public.systemat_user_owns_tenant(split_part(name, '/', 1)::uuid)
            )
        )
    )
    WITH CHECK (
        bucket_id = 'systemat-backups'
        AND (
            public.systemat_is_super_admin()
            OR (
                split_part(name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                AND public.systemat_user_owns_tenant(split_part(name, '/', 1)::uuid)
            )
        )
    );
