-- ============================================================================
-- Migration: 20261205000000_activation_codes_and_oauth.sql
-- نظام أكواد التفعيل المسبقة (Activation Codes) والتحقق الآمن عبر RPC
--
-- الصق هذا الملف في Supabase SQL Editor واضغط RUN:
-- https://supabase.com/dashboard/project/juhhqychhdhxonmvkvpt/sql/new
-- ============================================================================

-- 1. جدول أكواد التفعيل المُصدرة من لوحة السوبر أدمن
CREATE TABLE IF NOT EXISTS public.activation_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    business_type TEXT CHECK (business_type IS NULL OR business_type IN ('mobile_shop', 'vet_pharmacy', 'general_retail')),
    plan_name TEXT NOT NULL DEFAULT 'pro',
    duration_days INTEGER NOT NULL DEFAULT 365 CHECK (duration_days >= 1),
    max_devices INTEGER NOT NULL DEFAULT 2 CHECK (max_devices >= 1),
    enabled_modules TEXT[],
    status TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'redeemed', 'revoked')),
    note TEXT,
    redeemed_tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
    redeemed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_activation_codes_status ON public.activation_codes(status);
CREATE INDEX IF NOT EXISTS idx_activation_codes_code_upper ON public.activation_codes(UPPER(code));

DROP TRIGGER IF EXISTS trg_activation_codes_updated_at ON public.activation_codes;
CREATE TRIGGER trg_activation_codes_updated_at
    BEFORE UPDATE ON public.activation_codes
    FOR EACH ROW EXECUTE FUNCTION public.systemat_touch_updated_at();

ALTER TABLE public.activation_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "super_admin_full_activation_codes" ON public.activation_codes;
CREATE POLICY "super_admin_full_activation_codes"
    ON public.activation_codes
    FOR ALL
    USING (public.systemat_is_super_admin())
    WITH CHECK (public.systemat_is_super_admin());

-- 2. دالة فحص صلاحية كود التفعيل أو كود اشتراك متجر قائم بدون كشف أي بيانات حساسة
CREATE OR REPLACE FUNCTION public.systemat_inspect_activation_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean TEXT;
    v_code_row public.activation_codes%ROWTYPE;
    v_tenant public.tenants%ROWTYPE;
BEGIN
    v_clean := UPPER(REGEXP_REPLACE(TRIM(COALESCE(p_code, '')), '\s+', '', 'g'));
    IF LENGTH(v_clean) < 6 OR LENGTH(v_clean) > 64 THEN
        RETURN jsonb_build_object(
            'valid', false,
            'error', 'INVALID_FORMAT',
            'message', 'صيغة كود التفعيل غير صحيحة'
        );
    END IF;

    -- البحث أولاً في أكواد التفعيل الصادرة من الإدارة
    SELECT * INTO v_code_row
    FROM public.activation_codes
    WHERE UPPER(code) = v_clean
    LIMIT 1;

    IF FOUND THEN
        IF v_code_row.status = 'revoked' THEN
            RETURN jsonb_build_object(
                'valid', false,
                'error', 'CODE_REVOKED',
                'message', 'تم إلغاء كود التفعيل هذا من قبل الإدارة'
            );
        END IF;

        IF v_code_row.status = 'unused' THEN
            IF v_code_row.expires_at IS NOT NULL AND v_code_row.expires_at < timezone('utc'::text, now()) THEN
                RETURN jsonb_build_object(
                    'valid', false,
                    'error', 'CODE_EXPIRED',
                    'message', 'انتهت صلاحية كود التفعيل قبل استخدامه'
                );
            END IF;

            RETURN jsonb_build_object(
                'valid', true,
                'mode', 'new_code',
                'code', v_code_row.code,
                'business_type', v_code_row.business_type,
                'plan_name', v_code_row.plan_name,
                'duration_days', v_code_row.duration_days,
                'max_devices', v_code_row.max_devices
            );
        END IF;

        -- إذا كان الكود مُستخدم مسبقاً نتحقق من المتجر المرتبط به لتفعيل جهاز إضافي
        IF v_code_row.redeemed_tenant_id IS NOT NULL THEN
            SELECT * INTO v_tenant
            FROM public.tenants
            WHERE id = v_code_row.redeemed_tenant_id AND deleted_at IS NULL
            LIMIT 1;
        END IF;
    END IF;

    -- البحث المباشر بكود الاشتراك في جدول المتاجر (license_key)
    IF v_tenant.id IS NULL THEN
        SELECT * INTO v_tenant
        FROM public.tenants
        WHERE UPPER(COALESCE(license_key, '')) = v_clean
          AND deleted_at IS NULL
        LIMIT 1;
    END IF;

    IF v_tenant.id IS NOT NULL THEN
        IF v_tenant.subscription_status = 'suspended' THEN
            RETURN jsonb_build_object(
                'valid', false,
                'error', 'TENANT_SUSPENDED',
                'message', 'تم إيقاف اشتراك هذا المتجر من قبل إدارة سيستمات'
            );
        END IF;

        IF v_tenant.subscription_status = 'pending_approval' THEN
            RETURN jsonb_build_object(
                'valid', false,
                'error', 'PENDING_APPROVAL',
                'message', 'هذا الاشتراك بانتظار موافقة وتفعيل الإدارة'
            );
        END IF;

        RETURN jsonb_build_object(
            'valid', true,
            'mode', 'existing_tenant',
            'code', COALESCE(v_tenant.license_key, v_clean),
            'store_name', v_tenant.store_name,
            'business_type', v_tenant.business_type,
            'plan_name', v_tenant.plan_name,
            'max_devices', v_tenant.max_devices,
            'subscription_status', v_tenant.subscription_status
        );
    END IF;

    RETURN jsonb_build_object(
        'valid', false,
        'error', 'CODE_NOT_FOUND',
        'message', 'كود التفعيل غير مسجل أو غير صحيح. تأكد من كتابته بشكل سليم.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_inspect_activation_code(TEXT) TO anon, authenticated;
