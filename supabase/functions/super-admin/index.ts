/**
 * Supabase Edge Function: super-admin
 * يعمل كـ Backend احتياطي/مباشر للوحة الإدارة المركزية على أي دومين أو ساب دومين (مثل admin.systemat.com)
 * أو في التطبيقات المجمّعة بدون ملف .env
 *
 * المتغيرات المطلوبة في Supabase Secrets:
 *   SUPABASE_URL (تلقائي)
 *   SUPABASE_ANON_KEY (تلقائي)
 *   SUPABASE_SERVICE_ROLE_KEY (تلقائي)
 *   SUPER_ADMIN_EMAIL
 *   SUPER_ADMIN_USERNAME
 *   SUPER_ADMIN_PASSWORD
 *   SUPER_ADMIN_PIN
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-super-admin-token',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
};

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getEnv(key: string): string {
  return (Deno.env.get(key) || '').trim();
}

function maskId(id: string): string {
  if (!id) return '';
  if (id.includes('@')) {
    const [l, d] = id.split('@');
    return `${l.slice(0, 2)}***@${d}`;
  }
  return `${id.slice(0, 2)}***`;
}

function toBase64Url(bytes: Uint8Array): string {
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u: string): Uint8Array {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const raw = atob(b64 + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function timingSafeStrEq(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

function getSigningSecret(): string {
  return `${getEnv('SUPER_ADMIN_PASSWORD')}|${getEnv('SUPABASE_SERVICE_ROLE_KEY')}|${getEnv('SUPABASE_URL')}|systemat-edge-v2`;
}

async function signSession(session: Record<string, unknown>): Promise<string> {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify(session)));
  const sig = await hmacSha256(getSigningSecret(), payload);
  return `${payload}.${sig}`;
}

async function verifySession(token: string): Promise<Record<string, any> | null> {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = await hmacSha256(getSigningSecret(), payload);
  if (!timingSafeStrEq(sig, expected)) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    if (!parsed?.authenticated || !parsed?.expiresAt) return null;
    if (Date.now() > new Date(parsed.expiresAt).getTime()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function defaultModulesFor(businessType: string): string[] {
  const core = [
    'pos', 'invoices', 'customers', 'products', 'inventory',
    'purchases', 'returns', 'cash', 'reports', 'cloud_sync', 'cloud_backup',
  ];
  if (businessType === 'mobile_shop') return [...core, 'repairs', 'imei_tracking', 'wallets', 'used_phones'];
  if (businessType === 'vet_pharmacy') return [...core, 'batches_fefo', 'vet_prescriptions'];
  return core;
}

function genLicenseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) p2 += chars[bytes[i] % chars.length];
  return `SYS-${new Date().getFullYear()}-${p1}-${p2}`;
}

async function sbReq(
  supabaseUrl: string,
  apiKey: string,
  bearer: string,
  method: string,
  endpoint: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
) {
  const res = await fetch(new URL(endpoint, supabaseUrl).toString(), {
    method,
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const action = url.pathname.replace(/^\/?(functions\/v1\/)?super-admin\/?/, '');
  const method = req.method.toUpperCase();
  const token = (req.headers.get('x-super-admin-token') || '').trim();

  const supabaseUrl = getEnv('SUPABASE_URL');
  const anonKey = getEnv('SUPABASE_ANON_KEY') || getEnv('SUPABASE_PUBLISHABLE_KEY');
  const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  const adminEmail = getEnv('SUPER_ADMIN_EMAIL');
  const adminUsername = getEnv('SUPER_ADMIN_USERNAME');
  const adminPassword = getEnv('SUPER_ADMIN_PASSWORD');
  const adminPin = getEnv('SUPER_ADMIN_PIN');

  try {
    if (action === 'env-info' && method === 'GET') {
      let host: string | null = null;
      try {
        host = supabaseUrl ? new URL(supabaseUrl).host : null;
      } catch {
        host = supabaseUrl || null;
      }
      return jsonRes({
        success: true,
        data: {
          isEnvConfigured: Boolean((adminEmail || adminUsername) && adminPassword),
          requiresPin: Boolean(adminPin),
          hasSupabaseUrl: Boolean(supabaseUrl),
          hasSupabaseAnonKey: Boolean(anonKey),
          hasServiceRoleKey: Boolean(serviceKey),
          supabaseHost: host,
          configuredIdentifierHint: maskId(adminEmail || adminUsername),
        },
      });
    }

    if (action === 'session' && method === 'GET') {
      const s = await verifySession(token);
      return jsonRes({ success: true, data: s || null });
    }

    const payload = method === 'POST' || method === 'PATCH' ? await req.json().catch(() => ({})) : {};

    if (action === 'login' && method === 'POST') {
      const identifier = String(payload.identifier || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const pin = String(payload.pin || '').trim();

      const emailOk = adminEmail ? identifier === adminEmail.toLowerCase() : false;
      const userOk = adminUsername ? identifier === adminUsername.toLowerCase() : false;
      const passOk = adminPassword ? timingSafeStrEq(password, adminPassword) : false;
      const pinOk = !adminPin || timingSafeStrEq(pin, adminPin);

      if ((emailOk || userOk) && passOk && pinOk) {
        const now = new Date();
        const exp = new Date(now.getTime() + SESSION_DURATION_MS);
        const session = {
          authenticated: true,
          email: adminEmail || identifier,
          username: adminUsername || identifier,
          authMode: 'env',
          hasServiceRole: Boolean(serviceKey),
          loggedInAt: now.toISOString(),
          expiresAt: exp.toISOString(),
        };
        const signed = await signSession(session);
        return jsonRes({ success: true, token: signed, session });
      }

      if (supabaseUrl && anonKey && identifier.includes('@')) {
        const authR = await sbReq(supabaseUrl, anonKey, anonKey, 'POST', '/auth/v1/token?grant_type=password', {
          email: identifier,
          password,
        });
        if (authR.status >= 200 && authR.status < 300 && authR.data?.access_token) {
          const userEmail = String(authR.data.user?.email || identifier).toLowerCase();
          const checkR = await sbReq(
            supabaseUrl,
            anonKey,
            authR.data.access_token,
            'GET',
            `/rest/v1/admin_users?email=ilike.${encodeURIComponent(userEmail)}&select=email,role`
          );
          const isSuper =
            (Array.isArray(checkR.data) && checkR.data.length > 0) ||
            ['admin', 'super_admin'].includes(String(authR.data.user?.app_metadata?.role || ''));
          if (isSuper) {
            const now = new Date();
            const exp = new Date(now.getTime() + SESSION_DURATION_MS);
            const session = {
              authenticated: true,
              email: userEmail,
              username: userEmail.split('@')[0],
              authMode: 'supabase_rls',
              hasServiceRole: Boolean(serviceKey),
              loggedInAt: now.toISOString(),
              expiresAt: exp.toISOString(),
            };
            const signed = await signSession(session);
            return jsonRes({ success: true, token: signed, session });
          }
        }
      }

      return jsonRes({ success: false, error: 'بيانات الدخول غير صحيحة.' }, 401);
    }

    if (action === 'logout' && method === 'POST') {
      return jsonRes({ success: true });
    }

    const session = await verifySession(token);
    if (!session) {
      return jsonRes({ success: false, error: 'SUPER_ADMIN_UNAUTHORIZED' }, 401);
    }
    if (!supabaseUrl || !serviceKey) {
      return jsonRes({ success: false, error: 'Missing Supabase service role configuration' }, 500);
    }

    const callSb = (m: string, ep: string, b?: unknown, extra?: Record<string, string>) =>
      sbReq(supabaseUrl, serviceKey, serviceKey, m, ep, b, extra);

    const cascadeBan = async (tenant: { id: string; owner_auth_id?: string | null; owner_email?: string | null }, ban: boolean) => {
      await callSb('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(tenant.id)}`, {
        is_active: !ban,
      }).catch(() => {});
      let authId = tenant.owner_auth_id || null;
      if (!authId && tenant.owner_email) {
        const list = await callSb('GET', '/auth/v1/admin/users?page=1&per_page=500').catch(() => ({ data: {} }));
        const match = (list.data?.users || []).find(
          (u: any) => String(u.email || '').toLowerCase() === String(tenant.owner_email).toLowerCase()
        );
        authId = match?.id || null;
      }
      if (authId) {
        await callSb('PUT', `/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
          ban_duration: ban ? '87600h' : 'none',
        }).catch(() => {});
      }
    };

    if (action === 'overview' && method === 'GET') {
      const t0 = Date.now();
      const [tR, archR, dR, bR, sR, aR, evR] = await Promise.all([
        callSb('GET', '/rest/v1/tenants?deleted_at=is.null&select=*&order=created_at.desc'),
        callSb('GET', '/rest/v1/tenants?deleted_at=not.is.null&select=*&order=deleted_at.desc'),
        callSb('GET', '/rest/v1/tenant_devices?select=*&order=last_seen_at.desc'),
        callSb('GET', '/rest/v1/tenant_backups?select=*&order=created_at.desc&limit=300'),
        callSb('GET', '/rest/v1/platform_settings?select=*&order=key.asc'),
        callSb('GET', '/rest/v1/admin_users?select=*&order=created_at.desc'),
        callSb('GET', '/rest/v1/sync_events?select=*&order=applied_at.desc&limit=100'),
      ]);
      return jsonRes({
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
      });
    }

    if (action === 'tenants/create' && method === 'POST') {
      const ownerEmail = String(payload.owner_email || '').trim().toLowerCase();
      const storeName = String(payload.store_name || '').trim();
      const ownerName = String(payload.owner_name || storeName).trim();
      const businessType = String(payload.business_type || 'mobile_shop');
      const password = String(payload.password || '').trim() || `Sys@${crypto.randomUUID().slice(0, 8)}`;
      const durationMonths = Math.max(1, Number(payload.duration_months) || 12);
      const endDate = new Date();
      endDate.setMonth(endDate.getMonth() + durationMonths);

      let ownerAuthId: string | null = null;
      const authRes = await callSb('POST', '/auth/v1/admin/users', {
        email: ownerEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: ownerName, store_name: storeName, business_type: businessType },
      });
      if (authRes.status < 300 && authRes.data?.id) ownerAuthId = authRes.data.id;

      const ins = await callSb('POST', '/rest/v1/tenants', {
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
      if (ins.status >= 400) return jsonRes({ success: false, error: ins.data?.message || 'فشل الإنشاء' }, ins.status);
      return jsonRes({
        success: true,
        data: { tenant: Array.isArray(ins.data) ? ins.data[0] : ins.data, passwordUsed: password },
      });
    }

    if (action === 'tenants/update' && method === 'POST') {
      const patch = { ...(payload.patch || {}) };
      if (patch.business_type && !patch.enabled_modules) patch.enabled_modules = defaultModulesFor(patch.business_type);
      const r = await callSb('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`, patch);
      if (r.status >= 400) return jsonRes({ success: false, error: r.data?.message || 'فشل التحديث' }, r.status);
      const updated = Array.isArray(r.data) ? r.data[0] : r.data;
      if (updated && patch.subscription_status === 'suspended') await cascadeBan(updated, true);
      else if (updated && (patch.subscription_status === 'active' || patch.subscription_status === 'trial')) {
        await cascadeBan(updated, false);
      }
      return jsonRes({ success: true, data: updated });
    }

    if (action === 'tenants/regen-license' && method === 'POST') {
      const r = await callSb('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`, {
        license_key: genLicenseKey(),
      });
      return jsonRes({ success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
    }

    if (action === 'tenants/delete' && method === 'POST') {
      const ep = `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`;
      const existingR = await callSb('GET', `${ep}&select=id,owner_auth_id,owner_email`);
      const existing = Array.isArray(existingR.data) ? existingR.data[0] : null;
      if (existing) {
        await callSb('PATCH', ep, { subscription_status: 'suspended' }).catch(() => {});
        await cascadeBan(existing, true);
      }
      if (payload.hard) {
        const r = await callSb('DELETE', ep);
        if (existing?.owner_auth_id) {
          await callSb('DELETE', `/auth/v1/admin/users/${encodeURIComponent(existing.owner_auth_id)}`).catch(() => {});
        }
        return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
      }
      const r = await callSb('PATCH', ep, { deleted_at: new Date().toISOString(), subscription_status: 'suspended' });
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    if (action === 'tenants/restore' && method === 'POST') {
      const r = await callSb('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`, {
        deleted_at: null,
        subscription_status: 'active',
      });
      const restored = Array.isArray(r.data) ? r.data[0] : r.data;
      if (restored) await cascadeBan(restored, false);
      return jsonRes({ success: r.status < 400, data: restored });
    }

    if (action === 'tenants/approve-all' && method === 'POST') {
      const nextY = new Date();
      nextY.setFullYear(nextY.getFullYear() + 1);
      const r = await callSb('PATCH', '/rest/v1/tenants?subscription_status=eq.pending_approval&deleted_at=is.null', {
        subscription_status: 'active',
        plan_name: 'pro',
        subscription_ends_at: nextY.toISOString(),
      });
      return jsonRes({ success: r.status < 400, data: { count: Array.isArray(r.data) ? r.data.length : 0 } });
    }

    if (action === 'tenants/inspect' && method === 'POST') {
      const tid = encodeURIComponent(payload.tenantId);
      const [usersR, salesR, repairsR, settingsR, auditR, syncR] = await Promise.all([
        callSb('GET', `/rest/v1/store_users?tenant_id=eq.${tid}&deleted_at=is.null&select=id,username,display_name,role,is_active,last_login,created_at&limit=50`),
        callSb('GET', `/rest/v1/sales?tenant_id=eq.${tid}&deleted_at=is.null&select=id,invoice_no,total,discount_amount,status,created_at&order=created_at.desc&limit=30`),
        callSb('GET', `/rest/v1/repair_orders?tenant_id=eq.${tid}&deleted_at=is.null&select=id,repair_code,customer_name,device_brand,device_model,status,total_cost,created_at&order=created_at.desc&limit=30`),
        callSb('GET', `/rest/v1/store_settings?tenant_id=eq.${tid}&deleted_at=is.null&select=setting_key,setting_value,updated_at&limit=100`),
        callSb('GET', `/rest/v1/audit_log?tenant_id=eq.${tid}&select=id,action,entity_type,entity_ref,details,created_at&order=created_at.desc&limit=40`),
        callSb('GET', `/rest/v1/sync_events?tenant_id=eq.${tid}&select=*&order=applied_at.desc&limit=40`),
      ]);
      return jsonRes({
        success: true,
        data: {
          tenantId: payload.tenantId,
          counts: {
            store_users: Array.isArray(usersR.data) ? usersR.data.length : 0,
            sales: Array.isArray(salesR.data) ? salesR.data.length : 0,
            repair_orders: Array.isArray(repairsR.data) ? repairsR.data.length : 0,
            store_settings: Array.isArray(settingsR.data) ? settingsR.data.length : 0,
            audit_log: Array.isArray(auditR.data) ? auditR.data.length : 0,
          },
          storeUsers: Array.isArray(usersR.data) ? usersR.data : [],
          recentSales: Array.isArray(salesR.data) ? salesR.data : [],
          recentRepairs: Array.isArray(repairsR.data) ? repairsR.data : [],
          storeSettings: Array.isArray(settingsR.data) ? settingsR.data : [],
          recentAuditLogs: Array.isArray(auditR.data) ? auditR.data : [],
          recentSyncEvents: Array.isArray(syncR.data) ? syncR.data : [],
        },
      });
    }

    if (action === 'devices/toggle' && method === 'POST') {
      const r = await callSb('PATCH', `/rest/v1/tenant_devices?id=eq.${encodeURIComponent(payload.deviceId)}`, {
        is_active: Boolean(payload.isActive),
      });
      return jsonRes({ success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
    }

    if (action === 'devices/unbind' && method === 'POST') {
      const filter = payload.deviceId
        ? `tenant_id=eq.${encodeURIComponent(payload.tenantId)}&id=eq.${encodeURIComponent(payload.deviceId)}`
        : `tenant_id=eq.${encodeURIComponent(payload.tenantId)}`;
      const r = await callSb('DELETE', `/rest/v1/tenant_devices?${filter}`);
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    if (action === 'backups/delete' && method === 'POST') {
      const r = await callSb('DELETE', `/rest/v1/tenant_backups?id=eq.${encodeURIComponent(payload.backupId)}`);
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    if (action === 'auth-users/list' && method === 'GET') {
      const r = await callSb('GET', '/auth/v1/admin/users?page=1&per_page=500');
      return jsonRes({ success: r.status < 400, data: Array.isArray(r.data?.users) ? r.data.users : [] });
    }

    if (action === 'auth-users/create' && method === 'POST') {
      const r = await callSb('POST', '/auth/v1/admin/users', {
        email: String(payload.email || '').trim().toLowerCase(),
        password: payload.password,
        email_confirm: true,
        user_metadata: payload.fullName ? { full_name: payload.fullName } : {},
      });
      return jsonRes({ success: r.status < 400, data: r.data, error: r.data?.msg || r.data?.message });
    }

    if (action === 'auth-users/reset-password' && method === 'POST') {
      const r = await callSb('PUT', `/auth/v1/admin/users/${encodeURIComponent(payload.authUserId)}`, {
        password: payload.newPassword,
        email_confirm: true,
      });
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 }, error: r.data?.msg });
    }

    if (action === 'auth-users/toggle-ban' && method === 'POST') {
      const ban = Boolean(payload.ban);
      const authUserId = String(payload.authUserId || '').trim();
      const userInfo = await callSb('GET', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`).catch(() => ({ data: null }));
      const email = String(userInfo.data?.email || '').trim().toLowerCase();
      const r = await callSb('PUT', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
        ban_duration: ban ? '87600h' : 'none',
      });
      if (r.status < 400) {
        const filterParts = [`owner_auth_id.eq.${authUserId}`];
        if (email) filterParts.push(`owner_email.ilike.${email}`);
        const mt = await callSb('GET', `/rest/v1/tenants?or=(${encodeURIComponent(filterParts.join(','))})&select=id,subscription_status,deleted_at`).catch(() => ({ data: [] }));
        for (const t of Array.isArray(mt.data) ? mt.data : []) {
          if (ban) {
            await callSb('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, { subscription_status: 'suspended' }).catch(() => {});
            await callSb('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`, { is_active: false }).catch(() => {});
          } else if (!t.deleted_at && t.subscription_status === 'suspended') {
            await callSb('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, { subscription_status: 'active' }).catch(() => {});
            await callSb('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`, { is_active: true }).catch(() => {});
          }
        }
      }
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    if (action === 'auth-users/delete' && method === 'POST') {
      const authUserId = String(payload.authUserId || '').trim();
      const userInfo = await callSb('GET', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`).catch(() => ({ data: null }));
      const email = String(userInfo.data?.email || '').trim().toLowerCase();
      const filterParts = [`owner_auth_id.eq.${authUserId}`];
      if (email) filterParts.push(`owner_email.ilike.${email}`);
      const mt = await callSb('GET', `/rest/v1/tenants?or=(${encodeURIComponent(filterParts.join(','))})&select=id`).catch(() => ({ data: [] }));
      for (const t of Array.isArray(mt.data) ? mt.data : []) {
        await callSb('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
          subscription_status: 'suspended',
          deleted_at: new Date().toISOString(),
        }).catch(() => {});
        await callSb('PATCH', `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`, { is_active: false }).catch(() => {});
      }
      const r = await callSb('DELETE', `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`);
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    if (action === 'admin-users/add' && method === 'POST') {
      const r = await callSb(
        'POST',
        '/rest/v1/admin_users?on_conflict=email',
        [{ email: String(payload.email || '').trim().toLowerCase(), role: payload.role || 'super_admin' }],
        { Prefer: 'resolution=merge-duplicates,return=representation' }
      );
      return jsonRes({ success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
    }

    if (action === 'admin-users/remove' && method === 'POST') {
      const r = await callSb('DELETE', `/rest/v1/admin_users?email=eq.${encodeURIComponent(String(payload.email || '').trim().toLowerCase())}`);
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    if (action === 'platform-settings/upsert' && method === 'POST') {
      const r = await callSb('POST', '/rest/v1/platform_settings?on_conflict=key', payload.entries || [], {
        Prefer: 'resolution=merge-duplicates,return=representation',
      });
      return jsonRes({ success: r.status < 400, data: Array.isArray(r.data) ? r.data : [] });
    }

    if (action === 'platform-settings/delete' && method === 'POST') {
      const r = await callSb('DELETE', `/rest/v1/platform_settings?key=eq.${encodeURIComponent(payload.key)}`);
      return jsonRes({ success: r.status < 400, data: { ok: r.status < 400 } });
    }

    return jsonRes({ success: false, error: `Unknown endpoint: ${action}` }, 404);
  } catch (err: any) {
    return jsonRes({ success: false, error: err?.message || 'Internal Server Error' }, 500);
  }
});
