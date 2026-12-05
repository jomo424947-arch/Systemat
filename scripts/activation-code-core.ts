/**
 * نواة التحقق والتفعيل بأكواد الاشتراك (Activation Code Core)
 * تدعم وضعين آمنين:
 * 1) inspect: التحقق الفوري من صلاحية الكود ومعرفة هل هو كود تفعيل جديد أم كود متجر قائم
 * 2) activate:
 *    - لكود تفعيل جديد غير مُستخدم (activation_codes): ينشئ حساباً سحابياً مؤكداً + متجراً نشطاً + يربط الجهاز + يصدر جلسة Supabase حقيقية
 *    - لكود متجر قائم (tenants.license_key): يتحقق من حالة الاشتراك وحد الأجهزة + يربط الجهاز + يصدر جلسة Supabase لاسترجاع البيانات والمزامنة
 */

import crypto from 'crypto';
import https from 'https';

export interface ActivationCodeEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  serviceRoleKey: string;
}

export interface ActivationActionResult {
  status: number;
  body: Record<string, unknown>;
}

// Rate limiter بسيط بالذاكرة لحماية نقطة التفعيل من التخمين العشوائي
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientKey: string, limit = 20, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const bucket = rateLimitBuckets.get(clientKey);
  if (!bucket || now > bucket.resetAt) {
    rateLimitBuckets.set(clientKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function normalizeCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9-]/g, '');
}

function defaultModulesFor(businessType: string): string[] {
  const core = [
    'pos',
    'invoices',
    'customers',
    'products',
    'inventory',
    'purchases',
    'returns',
    'cash',
    'reports',
    'cloud_sync',
    'cloud_backup',
  ];
  if (businessType === 'mobile_shop') return [...core, 'repairs', 'imei_tracking', 'wallets', 'used_phones'];
  if (businessType === 'vet_pharmacy') return [...core, 'batches_fefo', 'vet_prescriptions'];
  return core;
}

function supabaseReq(
  supabaseUrl: string,
  apiKey: string,
  bearer: string,
  method: string,
  endpoint: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const fullUrl = new URL(endpoint, supabaseUrl);
    const req = https.request(
      fullUrl,
      {
        method,
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
          ...extraHeaders,
        },
        timeout: 20000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 200, data: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode || 200, data: { raw } });
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بالخادم السحابي')));
    req.on('error', reject);
    if (body !== undefined && body !== null) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function mintSupabaseSessionForEmail(
  env: ActivationCodeEnv,
  email: string
): Promise<{ access_token: string; refresh_token: string; user?: any } | null> {
  try {
    const linkRes = await supabaseReq(
      env.supabaseUrl,
      env.serviceRoleKey,
      env.serviceRoleKey,
      'POST',
      '/auth/v1/admin/generate_link',
      {
        type: 'magiclink',
        email,
      }
    );
    if (linkRes.status >= 400) return null;

    const hashedToken =
      linkRes.data?.hashed_token || linkRes.data?.properties?.hashed_token || '';
    if (!hashedToken) return null;

    const verifyRes = await supabaseReq(
      env.supabaseUrl,
      env.supabaseAnonKey,
      env.supabaseAnonKey,
      'POST',
      '/auth/v1/verify',
      {
        type: 'magiclink',
        token_hash: hashedToken,
      }
    );

    if (
      verifyRes.status < 400 &&
      verifyRes.data?.access_token &&
      verifyRes.data?.refresh_token
    ) {
      return {
        access_token: verifyRes.data.access_token,
        refresh_token: verifyRes.data.refresh_token,
        user: verifyRes.data.user,
      };
    }
    return null;
  } catch {
    return null;
  }
}

async function ensureAuthUserForTenant(
  env: ActivationCodeEnv,
  tenant: any
): Promise<{ authId: string; email: string } | null> {
  const cleanEmail = String(tenant.owner_email || '').trim().toLowerCase();
  const targetEmail =
    cleanEmail && cleanEmail.includes('@')
      ? cleanEmail
      : `store-${String(tenant.id).slice(0, 8)}@activate.systemat.app`;

  // إذا كان هناك owner_auth_id موجود بالفعل نستخدم البريد مباشرة
  if (tenant.owner_auth_id && cleanEmail.includes('@')) {
    return { authId: tenant.owner_auth_id, email: targetEmail };
  }

  // محاولة إنشاء مستخدم Auth مؤكد أو إيجاده
  const createRes = await supabaseReq(
    env.supabaseUrl,
    env.serviceRoleKey,
    env.serviceRoleKey,
    'POST',
    '/auth/v1/admin/users',
    {
      email: targetEmail,
      password: `Sys#${crypto.randomBytes(16).toString('hex')}`,
      email_confirm: true,
      user_metadata: {
        full_name: tenant.owner_name || 'Owner',
        store_name: tenant.store_name || 'Systemat Store',
        auth_method: 'activation_code',
      },
    }
  );

  if (createRes.status < 400 && createRes.data?.id) {
    return { authId: createRes.data.id, email: targetEmail };
  }

  // إذا كان البريد مسجلاً مسبقاً في Auth نبحث عنه
  const listRes = await supabaseReq(
    env.supabaseUrl,
    env.serviceRoleKey,
    env.serviceRoleKey,
    'GET',
    '/auth/v1/admin/users?page=1&per_page=500'
  );
  const users = Array.isArray(listRes.data?.users) ? listRes.data.users : [];
  const matched = users.find((u: any) => String(u.email || '').toLowerCase() === targetEmail);
  if (matched?.id) {
    return { authId: matched.id, email: targetEmail };
  }

  return null;
}

async function bindTenantDevice(
  env: ActivationCodeEnv,
  tenant: any,
  machineId: string,
  deviceName: string,
  platform: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanMachine = machineId.trim();
  if (!cleanMachine) return { ok: true };

  const devRes = await supabaseReq(
    env.supabaseUrl,
    env.serviceRoleKey,
    env.serviceRoleKey,
    'GET',
    `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(tenant.id)}&select=id,machine_id,is_active`
  );
  const devices = Array.isArray(devRes.data) ? devRes.data : [];
  const existing = devices.find((d: any) => d.machine_id === cleanMachine);

  if (existing) {
    if (existing.is_active === false) {
      return { ok: false, error: 'تم إيقاف وحظر هذا الجهاز من قبل إدارة سيستمات.' };
    }
    await supabaseReq(
      env.supabaseUrl,
      env.serviceRoleKey,
      env.serviceRoleKey,
      'PATCH',
      `/rest/v1/tenant_devices?id=eq.${encodeURIComponent(existing.id)}`,
      {
        last_seen_at: new Date().toISOString(),
        device_name: deviceName || undefined,
        platform: platform || undefined,
        app_version: '3.0.0',
      }
    );
    return { ok: true };
  }

  const activeCount = devices.filter((d: any) => d.is_active !== false).length;
  const maxDevices = Math.max(1, Number(tenant.max_devices || 2));
  if (activeCount >= maxDevices) {
    return {
      ok: false,
      error: `تم الوصول للحد الأقصى للأجهزة المسموحة لهذا الكود (${maxDevices} أجهزة). تواصل مع الإدارة لفك ربط جهاز قديم.`,
    };
  }

  await supabaseReq(
    env.supabaseUrl,
    env.serviceRoleKey,
    env.serviceRoleKey,
    'POST',
    '/rest/v1/tenant_devices',
    {
      tenant_id: tenant.id,
      machine_id: cleanMachine,
      device_name: deviceName || 'Systemat Device',
      platform: platform || 'web',
      app_version: '3.0.0',
      is_active: true,
      last_seen_at: new Date().toISOString(),
    }
  );
  return { ok: true };
}

export async function handleActivationCodeAction(params: {
  payload: any;
  env: ActivationCodeEnv;
  clientIp?: string;
}): Promise<ActivationActionResult> {
  const { payload = {}, env, clientIp = 'unknown' } = params;

  if (!checkRateLimit(clientIp)) {
    return {
      status: 429,
      body: {
        success: false,
        error: 'تم تجاوز عدد محاولات إدخال كود التفعيل. انتظر بضع دقائق وحاول مجدداً.',
      },
    };
  }

  if (!env.supabaseUrl || !env.supabaseAnonKey || !env.serviceRoleKey) {
    return {
      status: 503,
      body: {
        success: false,
        error: 'خدمة التفعيل بالكود غير مهيأة بالكامل على الخادم (يرجى التحقق من SUPABASE_SERVICE_ROLE_KEY).',
      },
    };
  }

  const action = String(payload.action || 'inspect').trim().toLowerCase();
  const code = normalizeCode(payload.code || '');

  if (code.length < 6 || code.length > 64) {
    return {
      status: 400,
      body: {
        success: false,
        error: 'صيغة كود التفعيل غير صحيحة (مثال: SYS-2026-XXXX-XXXX).',
      },
    };
  }

  try {
    // 1. البحث في جدول activation_codes أولاً (قد لا يكون الجدول مُطبَّقاً بعد في Supabase)
    let codeRow: any = null;
    const codeLookup = await supabaseReq(
      env.supabaseUrl,
      env.serviceRoleKey,
      env.serviceRoleKey,
      'GET',
      `/rest/v1/activation_codes?code=ilike.${encodeURIComponent(code)}&select=*&limit=1`
    );
    if (codeLookup.status < 400 && Array.isArray(codeLookup.data) && codeLookup.data[0]) {
      codeRow = codeLookup.data[0];
    }

    // 2. البحث عن متجر قائم بنفس الـ license_key (أو مربوط بالكود المُستخدم)
    let existingTenant: any = null;
    if (codeRow?.redeemed_tenant_id) {
      const tById = await supabaseReq(
        env.supabaseUrl,
        env.serviceRoleKey,
        env.serviceRoleKey,
        'GET',
        `/rest/v1/tenants?id=eq.${encodeURIComponent(codeRow.redeemed_tenant_id)}&deleted_at=is.null&select=*&limit=1`
      );
      if (tById.status < 400 && Array.isArray(tById.data) && tById.data[0]) {
        existingTenant = tById.data[0];
      }
    }

    if (!existingTenant) {
      const tLookup = await supabaseReq(
        env.supabaseUrl,
        env.serviceRoleKey,
        env.serviceRoleKey,
        'GET',
        `/rest/v1/tenants?license_key=ilike.${encodeURIComponent(code)}&deleted_at=is.null&select=*&limit=1`
      );
      if (tLookup.status < 400 && Array.isArray(tLookup.data) && tLookup.data[0]) {
        existingTenant = tLookup.data[0];
      }
    }

    // 3. فحص الحالات المرفوضة
    if (codeRow && codeRow.status === 'revoked') {
      return {
        status: 403,
        body: { success: false, error: 'تم إلغاء كود التفعيل هذا من قبل إدارة سيستمات.' },
      };
    }

    if (codeRow && codeRow.status === 'unused') {
      if (codeRow.expires_at && new Date(codeRow.expires_at).getTime() < Date.now()) {
        return {
          status: 403,
          body: { success: false, error: 'انتهت صلاحية كود التفعيل قبل استخدامه.' },
        };
      }

      if (action === 'inspect') {
        return {
          status: 200,
          body: {
            success: true,
            valid: true,
            mode: 'new_code',
            code: codeRow.code,
            business_type: codeRow.business_type || null,
            plan_name: codeRow.plan_name || 'pro',
            duration_days: Number(codeRow.duration_days || 365),
            max_devices: Number(codeRow.max_devices || 2),
          },
        };
      }

      // تنفيذ تفعيل كود جديد وإنشاء المتجر
      const storeName = String(payload.storeName || '').trim();
      const ownerName = String(payload.ownerName || '').trim();
      const businessType =
        codeRow.business_type ||
        (payload.businessType === 'vet_pharmacy' || payload.businessType === 'general_retail'
          ? payload.businessType
          : 'mobile_shop');
      const language = payload.language === 'en' ? 'en' : 'ar';
      const theme = payload.theme === 'dark' ? 'dark' : 'light';
      const currency = String(payload.currency || 'ج.م').trim() || 'ج.م';
      const machineId = String(payload.machineId || '').trim();
      const deviceName = String(payload.deviceName || 'Systemat Device').trim();
      const platform = String(payload.platform || 'web').trim();

      if (storeName.length < 2) {
        return { status: 400, body: { success: false, error: 'يرجى إدخال اسم المحل أو الصيدلية.' } };
      }
      if (ownerName.length < 2) {
        return { status: 400, body: { success: false, error: 'يرجى إدخال اسم صاحب المحل.' } };
      }

      // إنشاء مستخدم Auth مؤكد للمتجر لتفعيل المزامنة السحابية الآمنة عبر RLS
      const slug = code.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-12) || crypto.randomBytes(4).toString('hex');
      const ownerEmail = `store-${slug}@activate.systemat.app`;
      const authUserRes = await supabaseReq(
        env.supabaseUrl,
        env.serviceRoleKey,
        env.serviceRoleKey,
        'POST',
        '/auth/v1/admin/users',
        {
          email: ownerEmail,
          password: `Sys#${crypto.randomBytes(16).toString('hex')}`,
          email_confirm: true,
          user_metadata: {
            full_name: ownerName,
            store_name: storeName,
            business_type: businessType,
            activation_code: codeRow.code,
          },
        }
      );

      let ownerAuthId: string | null = authUserRes.data?.id || null;
      if (!ownerAuthId) {
        const fallback = await ensureAuthUserForTenant(env, {
          id: slug,
          owner_email: ownerEmail,
          owner_name: ownerName,
          store_name: storeName,
        });
        ownerAuthId = fallback?.authId || null;
      }

      const durationDays = Math.max(1, Number(codeRow.duration_days || 365));
      const subscriptionEndsAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
      const enabledModules =
        Array.isArray(codeRow.enabled_modules) && codeRow.enabled_modules.length > 0
          ? codeRow.enabled_modules
          : defaultModulesFor(businessType);

      // تحديث الكود ذرياً بشرط أنه لا يزال unused (منع الاستخدام المزدوج المتزامن)
      const lockRes = await supabaseReq(
        env.supabaseUrl,
        env.serviceRoleKey,
        env.serviceRoleKey,
        'PATCH',
        `/rest/v1/activation_codes?id=eq.${encodeURIComponent(codeRow.id)}&status=eq.unused`,
        {
          status: 'redeemed',
          redeemed_at: new Date().toISOString(),
        }
      );
      if (lockRes.status >= 400 || !Array.isArray(lockRes.data) || lockRes.data.length === 0) {
        return {
          status: 409,
          body: { success: false, error: 'تم استخدام كود التفعيل هذا للتو. أعد المحاولة.' },
        };
      }

      const insertTenantRes = await supabaseReq(
        env.supabaseUrl,
        env.serviceRoleKey,
        env.serviceRoleKey,
        'POST',
        '/rest/v1/tenants',
        {
          owner_auth_id: ownerAuthId,
          owner_name: ownerName,
          owner_email: ownerEmail,
          store_name: storeName,
          store_phone: String(payload.storePhone || '').trim() || null,
          store_address: String(payload.storeAddress || '').trim() || null,
          business_type: businessType,
          language,
          theme,
          currency,
          enabled_modules: enabledModules,
          subscription_status: 'active',
          plan_name: codeRow.plan_name || 'pro',
          trial_ends_at: null,
          subscription_ends_at: subscriptionEndsAt,
          license_key: codeRow.code,
          max_devices: Number(codeRow.max_devices || 2),
        }
      );

      const newTenant = Array.isArray(insertTenantRes.data) ? insertTenantRes.data[0] : insertTenantRes.data;
      if (insertTenantRes.status >= 400 || !newTenant?.id) {
        // التراجع عن حالة الكود إذا فشل إنشاء المتجر
        await supabaseReq(
          env.supabaseUrl,
          env.serviceRoleKey,
          env.serviceRoleKey,
          'PATCH',
          `/rest/v1/activation_codes?id=eq.${encodeURIComponent(codeRow.id)}`,
          { status: 'unused', redeemed_at: null }
        ).catch(() => {});
        return {
          status: 500,
          body: {
            success: false,
            error: insertTenantRes.data?.message || 'تعذر إنشاء المتجر بكود التفعيل حالياً.',
          },
        };
      }

      // ربط الكود بالمتجر الجديد
      await supabaseReq(
        env.supabaseUrl,
        env.serviceRoleKey,
        env.serviceRoleKey,
        'PATCH',
        `/rest/v1/activation_codes?id=eq.${encodeURIComponent(codeRow.id)}`,
        { redeemed_tenant_id: newTenant.id }
      ).catch(() => {});

      await bindTenantDevice(env, newTenant, machineId, deviceName, platform);
      const session = await mintSupabaseSessionForEmail(env, ownerEmail);

      return {
        status: 200,
        body: {
          success: true,
          mode: 'new_code',
          tenant: newTenant,
          session,
        },
      };
    }

    // 4. كود اشتراك لمتجر قائم (existing tenant license_key)
    if (existingTenant) {
      if (existingTenant.subscription_status === 'suspended') {
        return {
          status: 403,
          body: { success: false, error: 'تم حظر وإيقاف اشتراك هذا المتجر من قبل إدارة سيستمات.' },
        };
      }
      if (existingTenant.subscription_status === 'pending_approval') {
        return {
          status: 403,
          body: { success: false, error: 'حساب هذا المتجر بانتظار موافقة وتفعيل الإدارة.' },
        };
      }

      if (action === 'inspect') {
        return {
          status: 200,
          body: {
            success: true,
            valid: true,
            mode: 'existing_tenant',
            code: existingTenant.license_key || code,
            store_name: existingTenant.store_name,
            business_type: existingTenant.business_type,
            plan_name: existingTenant.plan_name,
            max_devices: existingTenant.max_devices,
            subscription_status: existingTenant.subscription_status,
          },
        };
      }

      const machineId = String(payload.machineId || '').trim();
      const deviceName = String(payload.deviceName || 'Systemat Device').trim();
      const platform = String(payload.platform || 'web').trim();

      const bindRes = await bindTenantDevice(env, existingTenant, machineId, deviceName, platform);
      if (!bindRes.ok) {
        return { status: 403, body: { success: false, error: bindRes.error } };
      }

      const authInfo = await ensureAuthUserForTenant(env, existingTenant);
      if (authInfo && !existingTenant.owner_auth_id) {
        await supabaseReq(
          env.supabaseUrl,
          env.serviceRoleKey,
          env.serviceRoleKey,
          'PATCH',
          `/rest/v1/tenants?id=eq.${encodeURIComponent(existingTenant.id)}`,
          { owner_auth_id: authInfo.authId }
        ).catch(() => {});
        existingTenant.owner_auth_id = authInfo.authId;
      }

      const session = authInfo ? await mintSupabaseSessionForEmail(env, authInfo.email) : null;

      return {
        status: 200,
        body: {
          success: true,
          mode: 'existing_tenant',
          restoredExisting: true,
          tenant: existingTenant,
          session,
        },
      };
    }

    return {
      status: 404,
      body: {
        success: false,
        error: 'كود التفعيل غير مسجل أو غير صحيح. تأكد من الحروف والأرقام وحاول مرة أخرى.',
      },
    };
  } catch (err: any) {
    return {
      status: 500,
      body: {
        success: false,
        error: err?.message || 'حدث خطأ أثناء التحقق من كود التفعيل.',
      },
    };
  }
}
