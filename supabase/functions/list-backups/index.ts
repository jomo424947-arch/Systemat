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
    const { license_id } = body;

    if (!license_id || typeof license_id !== 'string') {
      return jsonResponse({ error: 'INVALID_LICENSE_ID', message: 'معرف المتجر مطلوب' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const tenant = await findTenantByKeyOrEmail(supabase, license_id);

    if (!tenant) {
      return jsonResponse({ error: 'LICENSE_NOT_FOUND', message: 'المتجر غير موجود' }, 404);
    }

    if (tenant.subscription_status === 'suspended' || tenant.subscription_status === 'pending_approval') {
      return jsonResponse({ error: 'LICENSE_INACTIVE', message: 'الاشتراك غير نشط' }, 403);
    }

    const { data: backups, error: backupsError } = await supabase
      .from('tenant_backups')
      .select('id, tenant_id, machine_id, file_name, created_at, size_bytes, storage_path, app_version')
      .eq('tenant_id', tenant.id)
      .order('created_at', { ascending: false });

    if (backupsError) {
      return jsonResponse(
        {
          error: 'LIST_FAILED',
          message: backupsError.message || 'فشل جلب قائمة النسخ الاحتياطية',
        },
        500
      );
    }

    return jsonResponse(
      {
        success: true,
        backups: backups || [],
      },
      200
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: 'INTERNAL_ERROR', message: msg }, 500);
  }
});
