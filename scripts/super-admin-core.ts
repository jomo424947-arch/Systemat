/**
 * نواة API لوحة السوبر أدمن لمنصة سيستمات (Stateless Production Core)
 * تعمل بسلاسة في:
 * - Vercel Serverless Functions (/api/super-admin/*) على الدومين أو الساب دومين (admin.domain.com)
 * - خادم Vite التطويري والمعاينة (scripts/admin-vite-bridge.ts)
 *
 * المزايا الأمنية والمعمارية:
 * - توكنات جلسة موقعة بـ HMAC-SHA256 بدون حالة في الذاكرة (Stateless) صالحة 8 ساعات
 * - مقارنة آمنة ضد Timing Attacks لكلمة المرور والـ PIN والتوقيع
 * - ربط فوري وشامل عند حظر أو إيقاف أو حذف أي حساب:
 *   تحديث tenants + إيقاف tenant_devices + حظر/حذف حساب Supabase Auth لضمان التزامن الفوري ومسح الحساب محلياً عند أول اتصال بالإنترنت
 */

import crypto from 'crypto';
import https from 'https';

export interface SuperAdminEnvConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  serviceRoleKey: string;
  adminEmail: string;
  adminUsername: string;
  adminPassword: string;
  adminPin: string;
}

export interface SignedAdminSession {
  authenticated: true;
  email: string;
  username: string;
  authMode: 'env' | 'supabase_rls';
  hasServiceRole: boolean;
  loggedInAt: string;
  expiresAt: string;
  supabaseAccessToken?: string;
}

export interface SuperAdminApiResponse {
  status: number;
  body: Record<string, unknown>;
}

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000; // 8 hours

function timingSafeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) {
    crypto.timingSafeEqual(Buffer.alloc(bb.length), bb);
    return false;
  }
  return crypto.timingSafeEqual(ba, bb);
}

function maskId(id: string): string {
  if (!id) return '';
  if (id.includes('@')) {
    const [l, d] = id.split('@');
    return `${l.slice(0, 2)}***@${d}`;
  }
  return `${id.slice(0, 2)}***`;
}

function getSigningSecret(env: SuperAdminEnvConfig): string {
  const seed = `${env.adminPassword}|${env.serviceRoleKey}|${env.supabaseUrl}|systemat-super-admin-v2`;
  return crypto.createHash('sha256').update(seed).digest('hex');
}

export function signAdminToken(session: SignedAdminSession, env: SuperAdminEnvConfig): string {
  const payloadB64 = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret(env))
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyAdminToken(token: string, env: SuperAdminEnvConfig): SignedAdminSession | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret(env))
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeEq(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SignedAdminSession;
    if (!parsed.authenticated || !parsed.expiresAt) return null;
    if (Date.now() > new Date(parsed.expiresAt).getTime()) return null;
    return parsed;
  } catch {
    return null;
  }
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

function genLicenseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) p2 += chars[bytes[i] % chars.length];
  return `SYS-${new Date().getFullYear()}-${p1}-${p2}`;
}

function rawSupabaseReq(
  supabaseUrl: string,
  apiKey: string,
  bearerToken: string,
  method: string,
  endpoint: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; data: any; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const fullUrl = new URL(endpoint, supabaseUrl);
    const req = https.request(
      fullUrl,
      {
        method,
        headers: Object.assign(
          {
            apikey: apiKey,
            Authorization: `Bearer ${bearerToken}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          extraHeaders
        ),
        timeout: 20000,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve({
              status: res.statusCode || 200,
              data: data ? JSON.parse(data) : {},
              headers: res.headers,
            });
          } catch {
            resolve({ status: res.statusCode || 200, data, headers: res.headers });
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بالخادم السحابي')));
    req.on('error', reject);
    if (body !== undefined && body !== null) req.write(JSON.stringify(body));
    req.end();
  });
}

async function resolveOwnerAuthId(
  sbReq: (method: string, ep: string, body?: unknown, extra?: Record<string, string>) => Promise<{ status: number; data: any }>,
  ownerAuthId: string | null | undefined,
  ownerEmail: string | null | undefined
): Promise<string | null> {
  if (ownerAuthId) return ownerAuthId;
  const cleanEmail = String(ownerEmail || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    const list = await sbReq('GET', '/auth/v1/admin/users?page=1&per_page=500');
    const users = Array.isArray(list.data?.users) ? list.data.users : [];
    const match = users.find((u: any) => String(u.email || '').toLowerCase() === cleanEmail);
    return match?.id || null;
  } catch {
    return null;
  }
}

async function isProtectedAdminEmail(
  sbReq: (method: string, ep: string, body?: unknown, extra?: Record<string, string>) => Promise<{ status: number; data: any }>,
  email: string | null | undefined,
  env: SuperAdminEnvConfig
): Promise<boolean> {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  if (env.adminEmail && clean === env.adminEmail.toLowerCase()) return true;
  try {
    const res = await sbReq('GET', `/rest/v1/admin_users?email=ilike.${encodeURIComponent(clean)}&select=email`);
    return Array.isArray(res.data) && res.data.length > 0;
  } catch {
    return false;
  }
}

async function cascadeTenantBanState(
  sbReq: (method: string, ep: string, body?: unknown, extra?: Record<string, string>) => Promise<{ status: number; data: any }>,
  env: SuperAdminEnvConfig,
  tenant: { id: string; owner_auth_id?: string | null; owner_email?: string | null },
  ban: boolean
): Promise<void> {
  // 1. إيقاف أو إعادة تفعيل جميع الأجهزة المرتبطة بالمتجر فوراً
  await sbReq(
    'PATCH',
    `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(tenant.id)}`,
    { is_active: !ban }
  ).catch(() => {});

  // 2. حظر أو فك حظر حساب Supabase Auth للمالك (ما لم يكن سوبر أدمن)
  if (!env.serviceRoleKey) return;
  const protectedAdmin = await isProtectedAdminEmail(sbReq, tenant.owner_email, env);
  if (protectedAdmin && ban) return;

  const authId = await resolveOwnerAuthId(sbReq, tenant.owner_auth_id, tenant.owner_email);
  if (authId) {
    await sbReq('PUT', `/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
      ban_duration: ban ? '87600h' : 'none',
    }).catch(() => {});
  }
}

export async function handleSuperAdminAction(params: {
  action: string;
  method: string;
  token: string;
  payload: any;
  env: SuperAdminEnvConfig;
}): Promise<SuperAdminApiResponse> {
  const { action, method, token, payload = {}, env } = params;
  const upperMethod = method.toUpperCase();

  try {
    if (action === 'env-info' && upperMethod === 'GET') {
      let host: string | null = null;
      try {
        host = env.supabaseUrl ? new URL(env.supabaseUrl).host : null;
      } catch {
        host = env.supabaseUrl || null;
      }
      return {
        status: 200,
        body: {
          success: true,
          data: {
            isEnvConfigured: Boolean((env.adminEmail || env.adminUsername) && env.adminPassword),
            requiresPin: Boolean(env.adminPin),
            hasSupabaseUrl: Boolean(env.supabaseUrl),
            hasSupabaseAnonKey: Boolean(env.supabaseAnonKey),
            hasServiceRoleKey: Boolean(env.serviceRoleKey),
            supabaseHost: host,
            configuredIdentifierHint: maskId(env.adminEmail || env.adminUsername),
          },
        },
      };
    }

    if (action === 'session' && upperMethod === 'GET') {
      const s = verifyAdminToken(token, env);
      return {
        status: 200,
        body: {
          success: true,
          data: s
            ? {
                authenticated: true,
                email: s.email,
                username: s.username,
                authMode: s.authMode,
                hasServiceRole: s.hasServiceRole,
                loggedInAt: s.loggedInAt,
                expiresAt: s.expiresAt,
              }
            : null,
        },
      };
    }

    if (action === 'login' && upperMethod === 'POST') {
      const identifier = String(payload.identifier || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const pin = String(payload.pin || '').trim();

      if (!identifier || !password) {
        return { status: 400, body: { success: false, error: 'يرجى إدخال البريد أو اسم المستخدم وكلمة المرور.' } };
      }

      const isEnvConfigured = Boolean((env.adminEmail || env.adminUsername) && env.adminPassword);
      if (isEnvConfigured) {
        const emailOk = env.adminEmail ? identifier === env.adminEmail.toLowerCase() : false;
        const userOk = env.adminUsername ? identifier === env.adminUsername.toLowerCase() : false;
        const passOk = timingSafeEq(password, env.adminPassword);
        const pinOk = !env.adminPin || timingSafeEq(pin, env.adminPin);

        if ((emailOk || userOk) && passOk && pinOk) {
          const now = new Date();
          const exp = new Date(now.getTime() + SESSION_DURATION_MS);
          const sess: SignedAdminSession = {
            authenticated: true,
            email: env.adminEmail || identifier,
            username: env.adminUsername || identifier,
            authMode: 'env',
            hasServiceRole: Boolean(env.serviceRoleKey),
            loggedInAt: now.toISOString(),
            expiresAt: exp.toISOString(),
          };
          const signedToken = signAdminToken(sess, env);
          return {
            status: 200,
            body: {
              success: true,
              token: signedToken,
              session: sess,
            },
          };
        }
      }

      // Fallback: التحقق عبر Supabase Auth لحساب مسجل في admin_users
      if (env.supabaseUrl && env.supabaseAnonKey && identifier.includes('@')) {
        try {
          const authResp = await rawSupabaseReq(
            env.supabaseUrl,
            env.supabaseAnonKey,
            env.supabaseAnonKey,
            'POST',
            '/auth/v1/token?grant_type=password',
            { email: identifier, password }
          );
          if (authResp.status >= 200 && authResp.status < 300 && authResp.data?.access_token) {
            const accessToken = String(authResp.data.access_token);
            const userEmail = String(authResp.data.user?.email || identifier).toLowerCase();
            const checkResp = await rawSupabaseReq(
              env.supabaseUrl,
              env.supabaseAnonKey,
              accessToken,
              'GET',
              `/rest/v1/admin_users?email=ilike.${encodeURIComponent(userEmail)}&select=email,role`
            );
            const isSuper =
              (Array.isArray(checkResp.data) && checkResp.data.length > 0) ||
              ['admin', 'super_admin'].includes(String(authResp.data.user?.app_metadata?.role || ''));

            if (isSuper) {
              const now = new Date();
              const exp = new Date(now.getTime() + SESSION_DURATION_MS);
              const sess: SignedAdminSession = {
                authenticated: true,
                email: userEmail,
                username: userEmail.split('@')[0],
                authMode: 'supabase_rls',
                hasServiceRole: Boolean(env.serviceRoleKey),
                loggedInAt: now.toISOString(),
                expiresAt: exp.toISOString(),
                supabaseAccessToken: env.serviceRoleKey ? undefined : accessToken,
              };
              const signedToken = signAdminToken(sess, env);
              const { supabaseAccessToken: _omit, ...publicSession } = sess;
              return {
                status: 200,
                body: { success: true, token: signedToken, session: publicSession },
              };
            }
          }
        } catch {
          // handled below
        }
      }

      return {
        status: 401,
        body: {
          success: false,
          error: 'بيانات الدخول غير صحيحة. تحقق من البريد وكلمة المرور ورمز PIN.',
        },
      };
    }

    if (action === 'logout' && upperMethod === 'POST') {
      return { status: 200, body: { success: true } };
    }

    // المسارات التالية تتطلب جلسة سوبر أدمن صالحة
    const session = verifyAdminToken(token, env);
    if (!session) {
      return { status: 401, body: { success: false, error: 'SUPER_ADMIN_UNAUTHORIZED' } };
    }

    const authKey = env.serviceRoleKey || session.supabaseAccessToken || '';
    const apiKey = env.serviceRoleKey || env.supabaseAnonKey;
    if (!env.supabaseUrl || !apiKey || !authKey) {
      return {
        status: 500,
        body: {
          success: false,
          error: 'يجب ضبط SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY في متغيرات البيئة.',
        },
      };
    }

    const sbReq = (m: string, ep: string, b?: unknown, extra: Record<string, string> = {}) =>
      rawSupabaseReq(env.supabaseUrl, apiKey, authKey, m, ep, b, extra);

    if (action === 'overview' && upperMethod === 'GET') {
      const t0 = Date.now();
      const [tR, archR, dR, bR, sR, aR, evR] = await Promise.all([
        sbReq('GET', '/rest/v1/tenants?deleted_at=is.null&select=*&order=created_at.desc'),
        sbReq('GET', '/rest/v1/tenants?deleted_at=not.is.null&select=*&order=deleted_at.desc'),
        sbReq('GET', '/rest/v1/tenant_devices?select=*&order=last_seen_at.desc'),
        sbReq('GET', '/rest/v1/tenant_backups?select=*&order=created_at.desc&limit=300'),
        sbReq('GET', '/rest/v1/platform_settings?select=*&order=key.asc'),
        sbReq('GET', '/rest/v1/admin_users?select=*&order=created_at.desc'),
        sbReq('GET', '/rest/v1/sync_events?select=*&order=applied_at.desc&limit=100'),
      ]);
      return {
        status: 200,
        body: {
          success: true,
          data: {
            tenants: Array.isArray(tR.data) ? tR.data : [],
            archivedTenants: Array.isArray(archR.data) ? archR.data : [],
            devices: Array.isArray(dR.data) ? dR.data : [],
            backups: Array.isArray(bR.data) ? bR.data : [],
            platformSettings: Array.isArray(sR.data) ? sR.data : [],
            adminUsers: Array.isArray(aR.data) ? aR.data : [],
            recentSyncEvents: Array.isArray(evR.data) ? evR.data : [],
            cloudReachable: tR.status >= 200 && tR.status < 300,
            cloudLatencyMs: Date.now() - t0,
            fetchedAt: new Date().toISOString(),
          },
        },
      };
    }

    if (action === 'tenants/create' && upperMethod === 'POST') {
      const ownerEmail = String(payload.owner_email || '').trim().toLowerCase();
      const storeName = String(payload.store_name || '').trim();
      const ownerName = String(payload.owner_name || storeName).trim();
      const businessType = String(payload.business_type || 'mobile_shop');
      const password = String(payload.password || '').trim() || `Sys@${crypto.randomBytes(4).toString('hex')}`;
      const durationMonths = Math.max(1, Number(payload.duration_months) || 12);
      const endDate = new Date();
      endDate.setMonth(endDate.getMonth() + durationMonths);

      if (!storeName || !ownerEmail) {
        return { status: 400, body: { success: false, error: 'يرجى إدخال اسم المتجر والبريد الإلكتروني.' } };
      }

      let ownerAuthId: string | null = null;
      if (env.serviceRoleKey) {
        const authRes = await sbReq('POST', '/auth/v1/admin/users', {
          email: ownerEmail,
          password,
          email_confirm: true,
          user_metadata: { full_name: ownerName, store_name: storeName, business_type: businessType },
        });
        if (authRes.status >= 200 && authRes.status < 300 && authRes.data?.id) {
          ownerAuthId = authRes.data.id;
        } else {
          ownerAuthId = await resolveOwnerAuthId(sbReq, null, ownerEmail);
          if (ownerAuthId && payload.password) {
            await sbReq('PUT', `/auth/v1/admin/users/${encodeURIComponent(ownerAuthId)}`, {
              password: String(payload.password).trim(),
              email_confirm: true,
              ban_duration: 'none',
            }).catch(() => {});
          }
        }
      }

      const ins = await sbReq('POST', '/rest/v1/tenants', {
        owner_auth_id: ownerAuthId,
        owner_name: ownerName,
        owner_email: ownerEmail,
        store_name: storeName,
        store_phone: payload.store_phone || null,
        store_address: payload.store_address || null,
        business_type: businessType,
        language: payload.language || 'ar',
        theme: payload.theme || 'light',
        currency: payload.currency || 'ج.م',
        enabled_modules:
          Array.isArray(payload.enabled_modules) && payload.enabled_modules.length > 0
            ? payload.enabled_modules
            : defaultModulesFor(businessType),
        subscription_status: payload.subscription_status || 'active',
        plan_name: payload.plan_name || (payload.subscription_status === 'trial' ? 'trial' : 'pro'),
        trial_ends_at: payload.subscription_status === 'trial' ? endDate.toISOString() : null,
        subscription_ends_at: endDate.toISOString(),
        license_key: genLicenseKey(),
        max_devices: Math.max(1, Number(payload.max_devices) || 2),
      });
      if (ins.status >= 400) {
        return { status: ins.status, body: { success: false, error: ins.data?.message || 'فشل إنشاء المتجر' } };
      }
      return {
        status: 200,
        body: {
          success: true,
          data: { tenant: Array.isArray(ins.data) ? ins.data[0] : ins.data, passwordUsed: password },
        },
      };
    }

    if (action === 'tenants/update' && upperMethod === 'POST') {
      const patch = { ...(payload.patch || {}) };
      if (patch.business_type && !patch.enabled_modules) {
        patch.enabled_modules = defaultModulesFor(patch.business_type);
      }
      const r = await sbReq(
        'PATCH',
        `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`,
        patch
      );
      if (r.status >= 400) {
        return { status: r.status, body: { success: false, error: r.data?.message || 'فشل التحديث' } };
      }
      const updated = Array.isArray(r.data) ? r.data[0] : r.data;
      if (updated && patch.subscription_status === 'suspended') {
        await cascadeTenantBanState(sbReq, env, updated, true);
      } else if (updated && (patch.subscription_status === 'active' || patch.subscription_status === 'trial')) {
        await cascadeTenantBanState(sbReq, env, updated, false);
      }
      return { status: 200, body: { success: true, data: updated } };
    }

    if (action === 'tenants/regen-license' && upperMethod === 'POST') {
      const r = await sbReq('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`, {
        license_key: genLicenseKey(),
      });
      return {
        status: 200,
        body: { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data },
      };
    }

    if (action === 'tenants/delete' && upperMethod === 'POST') {
      const ep = `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`;
      const existingResp = await sbReq('GET', `${ep}&select=id,owner_auth_id,owner_email`);
      const existing = Array.isArray(existingResp.data) ? existingResp.data[0] : null;

      if (existing) {
        // أولاً: حظر الأجهزة والحساب وإرسال إشارة suspended فورية عبر Realtime قبل الحذف
        await sbReq('PATCH', ep, { subscription_status: 'suspended' }).catch(() => {});
        await cascadeTenantBanState(sbReq, env, existing, true);
      }

      if (payload.hard) {
        const r = await sbReq('DELETE', ep);
        if (existing && env.serviceRoleKey) {
          const protectedAdmin = await isProtectedAdminEmail(sbReq, existing.owner_email, env);
          if (!protectedAdmin) {
            const authId = await resolveOwnerAuthId(sbReq, existing.owner_auth_id, existing.owner_email);
            if (authId) {
              await sbReq('DELETE', `/auth/v1/admin/users/${encodeURIComponent(authId)}`).catch(() => {});
            }
          }
        }
        return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
      }

      const r = await sbReq('PATCH', ep, {
        deleted_at: new Date().toISOString(),
        subscription_status: 'suspended',
      });
      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'tenants/restore' && upperMethod === 'POST') {
      const r = await sbReq('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`, {
        deleted_at: null,
        subscription_status: 'active',
      });
      const restored = Array.isArray(r.data) ? r.data[0] : r.data;
      if (restored) {
        await cascadeTenantBanState(sbReq, env, restored, false);
      }
      return { status: 200, body: { success: r.status < 400, data: restored } };
    }

    if (action === 'tenants/approve-all' && upperMethod === 'POST') {
      const nextY = new Date();
      nextY.setFullYear(nextY.getFullYear() + 1);
      const r = await sbReq(
        'PATCH',
        '/rest/v1/tenants?subscription_status=eq.pending_approval&deleted_at=is.null',
        { subscription_status: 'active', plan_name: 'pro', subscription_ends_at: nextY.toISOString() }
      );
      return {
        status: 200,
        body: { success: r.status < 400, data: { count: Array.isArray(r.data) ? r.data.length : 0 } },
      };
    }

    if (action === 'tenants/inspect' && upperMethod === 'POST') {
      const tid = encodeURIComponent(payload.tenantId);
      const countTables = [
        'products',
        'product_variants',
        'batches',
        'customers',
        'suppliers',
        'sales',
        'purchases',
        'returns',
        'repair_orders',
        'device_serials',
        'shifts',
        'expenses',
        'store_users',
        'audit_log',
      ];
      const [countPairs, usersR, salesR, repairsR, settingsR, auditR, syncR] = await Promise.all([
        Promise.all(
          countTables.map(async (tbl) => {
            try {
              const r = await sbReq(
                'HEAD',
                `/rest/v1/${tbl}?tenant_id=eq.${tid}&deleted_at=is.null&select=id`,
                undefined,
                { Prefer: 'count=exact' }
              );
              const range = String(r.headers?.['content-range'] || '');
              const totalStr = range.split('/')[1];
              const count = totalStr && totalStr !== '*' ? parseInt(totalStr, 10) : 0;
              return [tbl, Number.isFinite(count) ? count : 0] as const;
            } catch {
              return [tbl, 0] as const;
            }
          })
        ),
        sbReq(
          'GET',
          `/rest/v1/store_users?tenant_id=eq.${tid}&deleted_at=is.null&select=id,username,display_name,role,is_active,last_login,created_at&limit=50`
        ),
        sbReq(
          'GET',
          `/rest/v1/sales?tenant_id=eq.${tid}&deleted_at=is.null&select=id,invoice_no,total,discount_amount,status,created_at&order=created_at.desc&limit=30`
        ),
        sbReq(
          'GET',
          `/rest/v1/repair_orders?tenant_id=eq.${tid}&deleted_at=is.null&select=id,repair_code,customer_name,device_brand,device_model,status,total_cost,created_at&order=created_at.desc&limit=30`
        ),
        sbReq(
          'GET',
          `/rest/v1/store_settings?tenant_id=eq.${tid}&deleted_at=is.null&select=setting_key,setting_value,updated_at&limit=100`
        ),
        sbReq(
          'GET',
          `/rest/v1/audit_log?tenant_id=eq.${tid}&select=id,action,entity_type,entity_ref,details,created_at&order=created_at.desc&limit=40`
        ),
        sbReq('GET', `/rest/v1/sync_events?tenant_id=eq.${tid}&select=*&order=applied_at.desc&limit=40`),
      ]);
      return {
        status: 200,
        body: {
          success: true,
          data: {
            tenantId: payload.tenantId,
            counts: Object.fromEntries(countPairs),
            storeUsers: Array.isArray(usersR.data) ? usersR.data : [],
            recentSales: Array.isArray(salesR.data) ? salesR.data : [],
            recentRepairs: Array.isArray(repairsR.data) ? repairsR.data : [],
            storeSettings: Array.isArray(settingsR.data) ? settingsR.data : [],
            recentAuditLogs: Array.isArray(auditR.data) ? auditR.data : [],
            recentSyncEvents: Array.isArray(syncR.data) ? syncR.data : [],
          },
        },
      };
    }

    if (action === 'devices/toggle' && upperMethod === 'POST') {
      const r = await sbReq(
        'PATCH',
        `/rest/v1/tenant_devices?id=eq.${encodeURIComponent(payload.deviceId)}`,
        { is_active: Boolean(payload.isActive) }
      );
      return {
        status: 200,
        body: { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data },
      };
    }

    if (action === 'devices/unbind' && upperMethod === 'POST') {
      const filter = payload.deviceId
        ? `tenant_id=eq.${encodeURIComponent(payload.tenantId)}&id=eq.${encodeURIComponent(payload.deviceId)}`
        : `tenant_id=eq.${encodeURIComponent(payload.tenantId)}`;
      const r = await sbReq('DELETE', `/rest/v1/tenant_devices?${filter}`);
      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'backups/delete' && upperMethod === 'POST') {
      if (payload.storagePath) {
        await sbReq(
          'DELETE',
          `/storage/v1/object/systemat-backups/${String(payload.storagePath).split('/').map(encodeURIComponent).join('/')}`
        ).catch(() => {});
      }
      const r = await sbReq('DELETE', `/rest/v1/tenant_backups?id=eq.${encodeURIComponent(payload.backupId)}`);
      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'auth-users/list' && upperMethod === 'GET') {
      const r = await sbReq('GET', '/auth/v1/admin/users?page=1&per_page=500');
      return {
        status: 200,
        body: { success: r.status < 400, data: Array.isArray(r.data?.users) ? r.data.users : [] },
      };
    }

    if (action === 'auth-users/create' && upperMethod === 'POST') {
      const r = await sbReq('POST', '/auth/v1/admin/users', {
        email: String(payload.email || '').trim().toLowerCase(),
        password: payload.password,
        email_confirm: true,
        user_metadata: payload.fullName ? { full_name: payload.fullName } : {},
      });
      return {
        status: 200,
        body: { success: r.status < 400, data: r.data, error: r.data?.msg || r.data?.message },
      };
    }

    if (action === 'auth-users/reset-password' && upperMethod === 'POST') {
      const r = await sbReq('PUT', `/auth/v1/admin/users/${encodeURIComponent(payload.authUserId)}`, {
        password: payload.newPassword,
        email_confirm: true,
      });
      return {
        status: 200,
        body: { success: r.status < 400, data: { ok: r.status < 400 }, error: r.data?.msg },
      };
    }

    if (action === 'auth-users/toggle-ban' && upperMethod === 'POST') {
      const ban = Boolean(payload.ban);
      const authUserId = String(payload.authUserId || '').trim();
      const userInfo = await sbReq('GET', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`).catch(
        () => ({ status: 404, data: null })
      );
      const email = String(userInfo.data?.email || '').trim().toLowerCase();

      const r = await sbReq('PUT', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
        ban_duration: ban ? '87600h' : 'none',
      });

      // ربط الحظر فوراً مع جدول المتاجر والأجهزة لضمان مسح الحساب محلياً عند أول اتصال بالإنترنت
      if (r.status < 400) {
        const filterParts = [`owner_auth_id.eq.${authUserId}`];
        if (email) filterParts.push(`owner_email.ilike.${email}`);
        const matchingTenantsResp = await sbReq(
          'GET',
          `/rest/v1/tenants?or=(${encodeURIComponent(filterParts.join(','))})&select=id,subscription_status,deleted_at`
        ).catch(() => ({ status: 500, data: [] }));
        const matchingTenants = Array.isArray(matchingTenantsResp.data) ? matchingTenantsResp.data : [];
        for (const t of matchingTenants) {
          if (ban) {
            await sbReq('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
              subscription_status: 'suspended',
            }).catch(() => {});
            await sbReq('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`, {
              is_active: false,
            }).catch(() => {});
          } else if (!t.deleted_at && t.subscription_status === 'suspended') {
            await sbReq('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
              subscription_status: 'active',
            }).catch(() => {});
            await sbReq('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`, {
              is_active: true,
            }).catch(() => {});
          }
        }
      }

      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'auth-users/delete' && upperMethod === 'POST') {
      const authUserId = String(payload.authUserId || '').trim();
      const userInfo = await sbReq('GET', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`).catch(
        () => ({ status: 404, data: null })
      );
      const email = String(userInfo.data?.email || '').trim().toLowerCase();

      // إيقاف وأرشفة أي متجر مرتبط بهذا الحساب فوراً قبل الحذف
      const filterParts = [`owner_auth_id.eq.${authUserId}`];
      if (email) filterParts.push(`owner_email.ilike.${email}`);
      const matchingTenantsResp = await sbReq(
        'GET',
        `/rest/v1/tenants?or=(${encodeURIComponent(filterParts.join(','))})&select=id`
      ).catch(() => ({ status: 500, data: [] }));
      const matchingTenants = Array.isArray(matchingTenantsResp.data) ? matchingTenantsResp.data : [];
      for (const t of matchingTenants) {
        await sbReq('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
          subscription_status: 'suspended',
          deleted_at: new Date().toISOString(),
        }).catch(() => {});
        await sbReq('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`, {
          is_active: false,
        }).catch(() => {});
      }

      const r = await sbReq('DELETE', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`);
      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'admin-users/add' && upperMethod === 'POST') {
      const r = await sbReq(
        'POST',
        '/rest/v1/admin_users?on_conflict=email',
        [{ email: String(payload.email || '').trim().toLowerCase(), role: payload.role || 'super_admin' }],
        { Prefer: 'resolution=merge-duplicates,return=representation' }
      );
      return {
        status: 200,
        body: { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data },
      };
    }

    if (action === 'admin-users/remove' && upperMethod === 'POST') {
      const r = await sbReq(
        'DELETE',
        `/rest/v1/admin_users?email=eq.${encodeURIComponent(String(payload.email || '').trim().toLowerCase())}`
      );
      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'platform-settings/upsert' && upperMethod === 'POST') {
      const r = await sbReq(
        'POST',
        '/rest/v1/platform_settings?on_conflict=key',
        payload.entries || [],
        { Prefer: 'resolution=merge-duplicates,return=representation' }
      );
      return {
        status: 200,
        body: { success: r.status < 400, data: Array.isArray(r.data) ? r.data : [] },
      };
    }

    if (action === 'platform-settings/delete' && upperMethod === 'POST') {
      const r = await sbReq(
        'DELETE',
        `/rest/v1/platform_settings?key=eq.${encodeURIComponent(payload.key)}`
      );
      return { status: 200, body: { success: r.status < 400, data: { ok: r.status < 400 } } };
    }

    if (action === 'activation-codes/list' && upperMethod === 'GET') {
      const r = await sbReq('GET', '/rest/v1/activation_codes?select=*&order=created_at.desc&limit=200');
      if (r.status >= 400) {
        return {
          status: 200,
          body: {
            success: false,
            error:
              r.data?.message ||
              'جدول activation_codes غير موجود بعد في Supabase — نفّذ ملف الترحيل 20261205000000_activation_codes_and_oauth.sql',
          },
        };
      }
      return { status: 200, body: { success: true, data: Array.isArray(r.data) ? r.data : [] } };
    }

    if (action === 'activation-codes/create' && upperMethod === 'POST') {
      const count = Math.min(25, Math.max(1, Number(payload.count || 1)));
      const bType =
        payload.business_type === 'mobile_shop' ||
        payload.business_type === 'vet_pharmacy' ||
        payload.business_type === 'general_retail'
          ? payload.business_type
          : null;
      const planName = String(payload.plan_name || 'pro').trim() || 'pro';
      const durationDays = Math.min(3650, Math.max(1, Number(payload.duration_days || 365)));
      const maxDevices = Math.min(20, Math.max(1, Number(payload.max_devices || 2)));
      const note = String(payload.note || '').trim() || null;

      const rows = Array.from({ length: count }, () => ({
        code: genLicenseKey(),
        business_type: bType,
        plan_name: planName,
        duration_days: durationDays,
        max_devices: maxDevices,
        enabled_modules: bType ? defaultModulesFor(bType) : null,
        status: 'unused',
        note,
        created_by: session.email || session.username || 'superadmin',
      }));

      const r = await sbReq('POST', '/rest/v1/activation_codes', rows);
      if (r.status >= 400) {
        return {
          status: 200,
          body: {
            success: false,
            error: r.data?.message || 'فشل توليد أكواد التفعيل في قاعدة البيانات السحابية.',
          },
        };
      }
      return { status: 200, body: { success: true, data: Array.isArray(r.data) ? r.data : [r.data] } };
    }

    if (action === 'activation-codes/revoke' && upperMethod === 'POST') {
      const id = String(payload.id || '').trim();
      if (!id) return { status: 400, body: { success: false, error: 'معرف الكود مطلوب' } };
      const r = await sbReq(
        'PATCH',
        `/rest/v1/activation_codes?id=eq.${encodeURIComponent(id)}`,
        { status: 'revoked' }
      );
      return {
        status: 200,
        body: { success: r.status < 400, data: { ok: r.status < 400 }, error: r.data?.message },
      };
    }

    return { status: 404, body: { success: false, error: `Unknown endpoint: ${action}` } };
  } catch (err: any) {
    return { status: 500, body: { success: false, error: err?.message || 'Internal Server Error' } };
  }
}
