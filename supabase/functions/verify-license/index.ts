import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import { getSupabaseAdmin, findTenantByKeyOrEmail } from '../_shared/supabaseAdmin.ts';

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', message: 'الطريقة غير مسموح بها' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { license_id, machine_id } = body;

    if (!license_id || typeof license_id !== 'string') {
      return jsonResponse({ error: 'INVALID_LICENSE_ID', message: 'معرف الترخيص مطلوب وغير صالح' }, 400);
    }

    if (!machine_id || typeof machine_id !== 'string') {
      return jsonResponse({ error: 'INVALID_MACHINE_ID', message: 'معرف الجهاز مطلوب' }, 400);
    }

    const rawKey = license_id.trim();
    if (!rawKey || rawKey.length > 150 || /[,()*%\\]/.test(rawKey)) {
      return jsonResponse(
        { error: 'INVALID_LICENSE_FORMAT', message: 'صيغة البريد أو كود الترخيص غير صالحة' },
        400
      );
    }

    const supabase = getSupabaseAdmin();
    const tenant = await findTenantByKeyOrEmail(supabase, rawKey);

    if (!tenant) {
      return jsonResponse(
        { error: 'LICENSE_NOT_FOUND', message: 'المتجر أو كود الترخيص غير مسجل لدى الإدارة' },
        404
      );
    }

    if (tenant.subscription_status === 'suspended') {
      return jsonResponse(
        {
          error: 'LICENSE_REVOKED',
          message: 'تم إيقاف اشتراك هذا المتجر من قبل الإدارة',
          status: 'revoked',
          updates_until: tenant.subscription_ends_at || tenant.trial_ends_at,
        },
        403
      );
    }

    if (tenant.subscription_status === 'pending_approval') {
      return jsonResponse(
        {
          error: 'TENANT_PENDING_APPROVAL',
          message: 'الحساب بانتظار موافقة وتفعيل الإدارة',
          status: 'pending_approval',
        },
        403
      );
    }

    // التحقق من عدد الأجهزة المسموحة في tenant_devices
    const maxDevices = Math.max(1, Number(tenant.max_devices || 2));
    const { data: devices } = await supabase
      .from('tenant_devices')
      .select('id, machine_id')
      .eq('tenant_id', tenant.id);

    const trimmedMachine = machine_id.trim();
    const existingDevice = (devices || []).find((d: any) => d.machine_id === trimmedMachine);

    if (!existingDevice) {
      if ((devices || []).length >= maxDevices) {
        return jsonResponse(
          {
            error: 'MACHINE_MISMATCH',
            message: `تم بلوغ الحد الأقصى للأجهزة المسموحة لهذا الاشتراك (${maxDevices}). يرجى إدارة الأجهزة من لوحة الإدارة.`,
          },
          403
        );
      }

      await supabase.from('tenant_devices').insert({
        tenant_id: tenant.id,
        machine_id: trimmedMachine,
        device_name: 'Systemat Desktop',
        last_seen_at: new Date().toISOString(),
      });
    } else {
      await supabase
        .from('tenant_devices')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', existingDevice.id);
    }

    return jsonResponse(
      {
        valid: true,
        license_id: tenant.id,
        tenant_id: tenant.id,
        license_key: tenant.license_key || tenant.id,
        customer_email: tenant.owner_email,
        status: tenant.subscription_status === 'expired' ? 'expired' : 'active',
        subscription_status: tenant.subscription_status,
        customer_name: tenant.store_name,
        business_type: tenant.business_type,
        features: ['cloud_backup', 'cloud_sync'],
        updates_until: tenant.subscription_ends_at || tenant.trial_ends_at,
        machine_id: trimmedMachine,
      },
      200
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: 'INTERNAL_ERROR', message: msg }, 500);
  }
});
