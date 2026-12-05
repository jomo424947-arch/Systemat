-- ============================================================================
-- Migration: 20261204000000_realtime_ban_enforcement.sql
-- تفعيل التحقق الفوري من الحظر والمزامنة اللحظية (Realtime Ban & Sync Enforcement)
--
-- المزايا:
-- 1. دالة systemat_check_tenant_access للتحقق الفوري من حالة الحساب والجهاز والحظر
--    حتى لو انتهت صلاحية التوكن أثناء فترة الأوفلاين
-- 2. إصلاح systemat_get_my_tenant لمنع إعادة تفعيل جهاز موقوف تلقائياً ورفض المتاجر المحظورة فوراً
-- 3. تفعيل Supabase Realtime على جداول tenants و tenant_devices و sync_events للمزامنة الفورية
--
-- الصق هذا الملف في Supabase SQL Editor واضغط RUN:
-- https://supabase.com/dashboard/project/juhhqychhdhxonmvkvpt/sql/new
-- ============================================================================

-- 1. دالة فحص الوصول السريع للمتجر والجهاز (تُستدعى فور التقاط الإنترنت أو عبر Realtime)
CREATE OR REPLACE FUNCTION public.systemat_check_tenant_access(
    p_tenant_id UUID,
    p_machine_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_tenant public.tenants%ROWTYPE;
    v_auth_banned_until TIMESTAMPTZ;
    v_auth_exists BOOLEAN;
    v_device_active BOOLEAN;
BEGIN
    IF p_tenant_id IS NULL THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'action', 'wipe',
            'reason', 'ACCOUNT_DELETED',
            'message', 'معرف المتجر غير صالح أو تم حذفه.',
            'server_time', timezone('utc'::text, now())
        );
    END IF;

    SELECT * INTO v_tenant
    FROM public.tenants
    WHERE id = p_tenant_id
    LIMIT 1;

    -- المتجر غير موجود نهائياً أو تم أرشفته/حذفه
    IF NOT FOUND OR v_tenant.deleted_at IS NOT NULL THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'action', 'wipe',
            'reason', 'ACCOUNT_DELETED',
            'message', 'تم حذف أو إزالة هذا الحساب من قبل إدارة سيستمات.',
            'server_time', timezone('utc'::text, now())
        );
    END IF;

    -- المتجر محظور / موقوف من لوحة السوبر أدمن
    IF v_tenant.subscription_status = 'suspended' THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'action', 'wipe',
            'reason', 'ACCOUNT_SUSPENDED',
            'message', 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات. تم مسح البيانات المحلية من هذا الجهاز.',
            'server_time', timezone('utc'::text, now())
        );
    END IF;

    -- فحص حالة حساب المالك في auth.users (محظور أو محذوف)
    IF v_tenant.owner_auth_id IS NOT NULL THEN
        SELECT true, u.banned_until
        INTO v_auth_exists, v_auth_banned_until
        FROM auth.users u
        WHERE u.id = v_tenant.owner_auth_id;

        IF NOT FOUND OR v_auth_exists IS NOT TRUE THEN
            RETURN jsonb_build_object(
                'allowed', false,
                'action', 'wipe',
                'reason', 'ACCOUNT_DELETED',
                'message', 'تم حذف حساب المالك من النظام بواسطة إدارة سيستمات.',
                'server_time', timezone('utc'::text, now())
            );
        END IF;

        IF v_auth_banned_until IS NOT NULL AND v_auth_banned_until > timezone('utc'::text, now()) THEN
            RETURN jsonb_build_object(
                'allowed', false,
                'action', 'wipe',
                'reason', 'ACCOUNT_BANNED',
                'message', 'تم حظر حسابك من قبل إدارة سيستمات.',
                'server_time', timezone('utc'::text, now())
            );
        END IF;
    END IF;

    -- فحص ما إذا كان هذا الجهاز تحديداً قد تم تعطيله من لوحة السوبر أدمن
    IF p_machine_id IS NOT NULL AND TRIM(p_machine_id) <> '' THEN
        SELECT d.is_active INTO v_device_active
        FROM public.tenant_devices d
        WHERE d.tenant_id = v_tenant.id
          AND d.machine_id = TRIM(p_machine_id)
        LIMIT 1;

        IF FOUND AND v_device_active = false THEN
            RETURN jsonb_build_object(
                'allowed', false,
                'action', 'wipe',
                'reason', 'DEVICE_REVOKED',
                'message', 'تم حظر وإيقاف هذا الجهاز من قبل إدارة سيستمات.',
                'server_time', timezone('utc'::text, now())
            );
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'allowed', true,
        'action', 'allow',
        'subscription_status', v_tenant.subscription_status,
        'plan_name', v_tenant.plan_name,
        'enabled_modules', v_tenant.enabled_modules,
        'subscription_ends_at', v_tenant.subscription_ends_at,
        'trial_ends_at', v_tenant.trial_ends_at,
        'max_devices', v_tenant.max_devices,
        'server_time', timezone('utc'::text, now())
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_check_tenant_access(UUID, TEXT) TO anon, authenticated;

-- 2. تحديث systemat_get_my_tenant لمنع إعادة تفعيل جهاز موقوف ورفض المتاجر المحظورة فوراً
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
    v_device_rec RECORD;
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
        RETURN jsonb_build_object('error', 'TENANT_NOT_FOUND', 'message', 'لا يوجد متجر مرتبط بهذا الحساب أو تم حذفه من الإدارة');
    END IF;

    IF v_tenant.subscription_status = 'suspended' THEN
        RETURN jsonb_build_object(
            'error', 'TENANT_SUSPENDED',
            'status', 'suspended',
            'message', 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات.',
            'tenant', to_jsonb(v_tenant)
        );
    END IF;

    IF v_tenant.owner_auth_id IS NULL THEN
        UPDATE public.tenants SET owner_auth_id = v_uid WHERE id = v_tenant.id RETURNING * INTO v_tenant;
    END IF;

    IF v_tenant.subscription_status = 'trial' AND v_tenant.trial_ends_at IS NOT NULL AND v_tenant.trial_ends_at < now() THEN
        UPDATE public.tenants SET subscription_status = 'expired' WHERE id = v_tenant.id RETURNING * INTO v_tenant;
    ELSIF v_tenant.subscription_status = 'active' AND v_tenant.subscription_ends_at IS NOT NULL AND v_tenant.subscription_ends_at < now() THEN
        UPDATE public.tenants SET subscription_status = 'expired' WHERE id = v_tenant.id RETURNING * INTO v_tenant;
    END IF;

    IF p_machine_id IS NOT NULL AND TRIM(p_machine_id) <> '' THEN
        SELECT id, is_active INTO v_device_rec
        FROM public.tenant_devices
        WHERE tenant_id = v_tenant.id AND machine_id = TRIM(p_machine_id)
        LIMIT 1;

        IF FOUND THEN
            -- منع إعادة تفعيل جهاز تم تعطيله من لوحة السوبر أدمن
            IF v_device_rec.is_active = false THEN
                RETURN jsonb_build_object(
                    'error', 'DEVICE_REVOKED',
                    'message', 'تم إيقاف وحظر هذا الجهاز من قبل إدارة سيستمات.'
                );
            END IF;

            UPDATE public.tenant_devices
            SET last_seen_at = timezone('utc'::text, now()),
                app_version = COALESCE(p_app_version, app_version)
            WHERE id = v_device_rec.id;
        ELSE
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
            VALUES (v_tenant.id, TRIM(p_machine_id), p_device_name, p_platform, p_app_version, true);
        END IF;
    END IF;

    RETURN jsonb_build_object('ok', true, 'tenant', to_jsonb(v_tenant));
END;
$$;

GRANT EXECUTE ON FUNCTION public.systemat_get_my_tenant(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 3. تفعيل المزامنة اللحظية (Supabase Realtime) على جداول الحالة والأجهزة وأحداث المزامنة
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tenants'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.tenants;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tenant_devices'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.tenant_devices;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'sync_events'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.sync_events;
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Realtime publication already configured or skipped: %', SQLERRM;
END;
$$;
