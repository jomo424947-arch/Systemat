-- ============================================================================
-- تحديث سريع لدالة التسجيل الذاتي في سيستمات (إزالة الاعتماد على امتداد pgcrypto واستخدام gen_random_uuid المدمجة)
-- شغل هذا الملف في Supabase SQL Editor لتفعيل التسجيل الذاتي المباشر بدون أي أخطاء
-- ============================================================================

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
    v_rand_hex TEXT;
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

    SELECT * INTO v_tenant
    FROM public.tenants
    WHERE (owner_auth_id = v_uid OR LOWER(owner_email) = v_email)
      AND deleted_at IS NULL
    LIMIT 1;

    IF FOUND THEN
        IF v_tenant.owner_auth_id IS NULL THEN
            UPDATE public.tenants SET owner_auth_id = v_uid WHERE id = v_tenant.id RETURNING * INTO v_tenant;
        END IF;
        RETURN jsonb_build_object('ok', true, 'already_exists', true, 'tenant', to_jsonb(v_tenant));
    END IF;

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

    IF p_business_type = 'mobile_shop' THEN
        v_modules := ARRAY['pos','invoices','repairs','imei_tracking','wallets','used_phones','customers','products','inventory','purchases','returns','cash','reports','cloud_sync','cloud_backup'];
    ELSIF p_business_type = 'vet_pharmacy' THEN
        v_modules := ARRAY['pos','invoices','customers','products','inventory','batches_fefo','vet_prescriptions','purchases','returns','cash','reports','cloud_sync','cloud_backup'];
    ELSE
        v_modules := ARRAY['pos','invoices','customers','products','inventory','purchases','returns','cash','reports','cloud_sync','cloud_backup'];
    END IF;

    v_rand_hex := UPPER(REPLACE(gen_random_uuid()::text, '-', ''));
    v_license_key := 'SYS-' || to_char(now(), 'YYYY') || '-' || SUBSTR(v_rand_hex, 1, 4) || '-' || SUBSTR(v_rand_hex, 5, 4);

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
