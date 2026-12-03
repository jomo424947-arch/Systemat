import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { handleCors, jsonResponse } from '../_shared/cors.ts';
import {
  getSupabaseAdmin,
  findTenantByKeyOrEmail,
  TenantBackupRow,
} from '../_shared/supabaseAdmin.ts';

serve(async (req: Request) => {
  const corsResponse = handleCors(req);
  if (corsResponse) return corsResponse;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'METHOD_NOT_ALLOWED', message: 'الطريقة غير مسموح بها' }, 405);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { license_id, backup_id } = body;

    if (!license_id || typeof license_id !== 'string') {
      return jsonResponse({ error: 'INVALID_LICENSE_ID', message: 'معرف المتجر مطلوب' }, 400);
    }
    if (!backup_id || typeof backup_id !== 'string') {
      return jsonResponse({ error: 'INVALID_BACKUP_ID', message: 'معرف النسخة الاحتياطية مطلوب' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const tenant = await findTenantByKeyOrEmail(supabase, license_id);

    if (!tenant) {
      return jsonResponse({ error: 'LICENSE_NOT_FOUND', message: 'المتجر غير موجود' }, 404);
    }

    if (tenant.subscription_status === 'suspended' || tenant.subscription_status === 'pending_approval') {
      return jsonResponse({ error: 'LICENSE_INACTIVE', message: 'الاشتراك غير نشط' }, 403);
    }

    const { data: backup, error: backupError } = await supabase
      .from('tenant_backups')
      .select('*')
      .eq('id', backup_id.trim())
      .eq('tenant_id', tenant.id)
      .single<TenantBackupRow>();

    if (backupError || !backup) {
      return jsonResponse(
        {
          error: 'BACKUP_NOT_FOUND',
          message: 'ملف النسخة الاحتياطية غير موجود أو لا ينتمي لهذا المتجر',
        },
        404
      );
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from('systemat-backups')
      .createSignedUrl(backup.storage_path, 300);

    if (signedError || !signedData?.signedUrl) {
      return jsonResponse(
        {
          error: 'SIGNED_URL_FAILED',
          message: signedError?.message || 'تعذر إنشاء رابط التحميل الموقّع',
        },
        500
      );
    }

    return jsonResponse(
      {
        success: true,
        download_url: signedData.signedUrl,
        backup: {
          id: backup.id,
          storage_path: backup.storage_path,
          size_bytes: backup.size_bytes,
          machine_id: backup.machine_id,
          created_at: backup.created_at,
          app_version: backup.app_version,
        },
      },
      200
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: 'INTERNAL_ERROR', message: msg }, 500);
  }
});
