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
    const { license_id, machine_id, file_name, size_bytes, app_version, retention_count } = body;

    if (!license_id || typeof license_id !== 'string') {
      return jsonResponse({ error: 'INVALID_LICENSE_ID', message: 'معرف المتجر مطلوب' }, 400);
    }
    if (!machine_id || typeof machine_id !== 'string') {
      return jsonResponse({ error: 'INVALID_MACHINE_ID', message: 'معرف الجهاز مطلوب' }, 400);
    }
    if (!file_name || typeof file_name !== 'string') {
      return jsonResponse({ error: 'INVALID_FILE_NAME', message: 'اسم الملف مطلوب' }, 400);
    }

    const supabase = getSupabaseAdmin();
    const tenant = await findTenantByKeyOrEmail(supabase, license_id);

    if (!tenant) {
      return jsonResponse({ error: 'LICENSE_NOT_FOUND', message: 'المتجر غير موجود' }, 404);
    }

    if (tenant.subscription_status === 'suspended' || tenant.subscription_status === 'pending_approval') {
      return jsonResponse({ error: 'LICENSE_INACTIVE', message: 'الاشتراك غير نشط أو موقوف' }, 403);
    }

    const maxBackups = typeof retention_count === 'number' && retention_count > 0 ? retention_count : 10;
    const { data: existingBackups } = await supabase
      .from('tenant_backups')
      .select('id, storage_path')
      .eq('tenant_id', tenant.id)
      .order('created_at', { ascending: false });

    if (existingBackups && existingBackups.length >= maxBackups) {
      const toPrune = existingBackups.slice(maxBackups - 1);
      const pathsToRemove = toPrune.map((b: any) => b.storage_path).filter(Boolean);
      const idsToRemove = toPrune.map((b: any) => b.id);

      if (pathsToRemove.length > 0) {
        await supabase.storage.from('systemat-backups').remove(pathsToRemove);
      }
      if (idsToRemove.length > 0) {
        await supabase.from('tenant_backups').delete().in('id', idsToRemove);
      }
    }

    const safeFileName = file_name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${tenant.id}/${Date.now()}_${safeFileName}`;

    const { data: uploadData, error: uploadUrlError } = await supabase.storage
      .from('systemat-backups')
      .createSignedUploadUrl(storagePath);

    if (uploadUrlError || !uploadData) {
      return jsonResponse(
        {
          error: 'SIGNED_URL_FAILED',
          message: uploadUrlError?.message || 'فشل توليد رابط الرفع الموقّع',
        },
        500
      );
    }

    const { data: backupRecord, error: insertError } = await supabase
      .from('tenant_backups')
      .insert({
        tenant_id: tenant.id,
        machine_id: machine_id.trim(),
        file_name: safeFileName,
        size_bytes: typeof size_bytes === 'number' ? size_bytes : 0,
        storage_path: storagePath,
        app_version: typeof app_version === 'string' ? app_version : null,
      })
      .select('id, created_at, storage_path, size_bytes')
      .single();

    if (insertError || !backupRecord) {
      return jsonResponse(
        {
          error: 'DATABASE_RECORD_FAILED',
          message: insertError?.message || 'فشل تسجيل بيانات النسخة الاحتياطية',
        },
        500
      );
    }

    return jsonResponse(
      {
        success: true,
        backup_id: backupRecord.id,
        storage_path: storagePath,
        signed_url: uploadData.signedUrl,
        token: uploadData.token,
        created_at: backupRecord.created_at,
      },
      200
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonResponse({ error: 'INTERNAL_ERROR', message: msg }, 500);
  }
});
