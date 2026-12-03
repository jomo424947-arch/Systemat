-- ============================================================================
-- Migration: 20261128000000_systemat_security_and_isolation_fixes.sql
-- إصلاحات الحماية السيادية وعزل المتاجر ومنع تصعيد الصلاحيات وابتلاع الـ UUID
-- ============================================================================

-- 1. حماية الأعمدة السيادية في جدول public.tenants من التعديل المباشر بواسطة العميل
CREATE OR REPLACE FUNCTION public.systemat_guard_tenant_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- السماح الكامل للسوبر أدمن أو العمليات الداخلية (Service Role / Security Definer)
    IF auth.uid() IS NULL OR public.systemat_is_super_admin() THEN
        RETURN NEW;
    END IF;

    -- منع مالك المتجر من التلاعب بحالة الاشتراك أو الصلاحية أو عدد الأجهزة أو البريد المعتمد
    IF NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
       OR NEW.plan_name IS DISTINCT FROM OLD.plan_name
       OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
       OR NEW.subscription_ends_at IS DISTINCT FROM OLD.subscription_ends_at
       OR NEW.max_devices IS DISTINCT FROM OLD.max_devices
       OR NEW.enabled_modules IS DISTINCT FROM OLD.enabled_modules
       OR NEW.license_key IS DISTINCT FROM OLD.license_key
       OR NEW.owner_auth_id IS DISTINCT FROM OLD.owner_auth_id
       OR LOWER(NEW.owner_email) IS DISTINCT FROM LOWER(OLD.owner_email)
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
       OR NEW.business_type IS DISTINCT FROM OLD.business_type
    THEN
        RAISE EXCEPTION 'FORBIDDEN_FIELD_MODIFICATION: غير مصرح بتعديل بيانات الاشتراك أو الترخيص إلا من خلال إدارة سيستمات';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenants_sovereign_guard ON public.tenants;
CREATE TRIGGER trg_tenants_sovereign_guard
    BEFORE UPDATE ON public.tenants
    FOR EACH ROW EXECUTE FUNCTION public.systemat_guard_tenant_update();

-- 2. تحديث دالة الرفع المجمع للمزامنة لمنع ابتلاع البيانات عند تعارض الـ UUID وفحص صلاحية الاشتراك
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
    v_tenant public.tenants%ROWTYPE;
    v_foreign_owner BOOLEAN;
    v_cols TEXT;
    v_updates TEXT;
    v_row JSONB;
BEGIN
    IF NOT (public.systemat_user_owns_tenant(p_tenant_id) OR public.systemat_is_super_admin()) THEN
        RETURN jsonb_build_object('error', 'FORBIDDEN', 'message', 'غير مصرح بالمزامنة لهذا المتجر');
    END IF;

    SELECT * INTO v_tenant
    FROM public.tenants WHERE id = p_tenant_id AND deleted_at IS NULL;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('error', 'TENANT_NOT_FOUND', 'message', 'المتجر غير موجود');
    END IF;

    IF v_tenant.subscription_status = 'suspended' THEN
        RETURN jsonb_build_object('error', 'TENANT_SUSPENDED', 'message', 'تم إيقاف الاشتراك مؤقتاً من قبل الإدارة');
    END IF;

    IF v_tenant.subscription_status = 'pending_approval' THEN
        RETURN jsonb_build_object('error', 'PENDING_APPROVAL', 'message', 'المتجر بانتظار تفعيل الإدارة لبدء المزامنة السحابية');
    END IF;

    -- السماح بفترة سماح 30 يوماً بعد انتهاء الاشتراك قبل إيقاف الرفع السحابي
    IF v_tenant.subscription_status = 'expired'
       AND COALESCE(v_tenant.subscription_ends_at, v_tenant.trial_ends_at, now()) < (now() - interval '30 days')
    THEN
        RETURN jsonb_build_object('error', 'SUBSCRIPTION_EXPIRED', 'message', 'انتهت صلاحية الاشتراك وفترة السماح — يرجى التجديد لاستمرار المزامنة السحابية');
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
                -- فحص صريح لعدم ملكية هذا الـ UUID لمتجر آخر (لمنع الابتلاع الصامت للسجلات)
                IF v_table <> 'store_settings' THEN
                    EXECUTE format(
                        'SELECT EXISTS (SELECT 1 FROM public.%I WHERE id = $1 AND tenant_id <> $2)',
                        v_table
                    ) INTO v_foreign_owner USING v_rec_uuid, p_tenant_id;

                    IF v_foreign_owner THEN
                        RAISE EXCEPTION 'UUID_TENANT_CONFLICT: السجل % ينتمي لمتجر آخر معزول', v_rec_uuid;
                    END IF;
                END IF;

                v_row := v_payload || jsonb_build_object(
                    'id', v_rec_uuid,
                    'tenant_id', p_tenant_id,
                    'client_updated_at', v_client_ts,
                    'updated_at', timezone('utc'::text, now())
                );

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

-- 3. تحديث دالة السحب التدريجي للمزامنة (منع المتاجر الموقوفة + ترتيب حتمي مستقر للصفحات)
CREATE OR REPLACE FUNCTION public.systemat_sync_pull(
    p_tenant_id UUID,
    p_since TIMESTAMPTZ DEFAULT '1970-01-01T00:00:00Z'::timestamptz,
    p_tables TEXT[] DEFAULT NULL,
    p_limit INTEGER DEFAULT 1000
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
    v_status TEXT;
    v_tbl TEXT;
    v_rows JSONB;
    v_changes JSONB := '{}'::jsonb;
    v_total_count INTEGER := 0;
    v_row_count INTEGER := 0;
BEGIN
    IF NOT (public.systemat_user_owns_tenant(p_tenant_id) OR public.systemat_is_super_admin()) THEN
        RETURN jsonb_build_object('error', 'FORBIDDEN', 'message', 'غير مصرح بسحب بيانات هذا المتجر');
    END IF;

    SELECT subscription_status INTO v_status
    FROM public.tenants WHERE id = p_tenant_id AND deleted_at IS NULL;

    IF v_status = 'suspended' THEN
        RETURN jsonb_build_object('error', 'TENANT_SUSPENDED', 'message', 'هذا المتجر موقوف من قبل الإدارة');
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
                 ORDER BY updated_at ASC, id ASC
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
