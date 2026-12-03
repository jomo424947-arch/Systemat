/**
 * جسر HTTP مؤمّن بـ TypeScript (Zero Native Dependencies) لخادم Vite التطويري والمعاينة
 * يتيح فتح لوحة الإدارة المركزية داخل التطبيق من المتصفح أو الموبايل أيضاً بنفس مصادقة .env
 */

import type { IncomingMessage, ServerResponse } from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Plugin } from 'vite';

interface SessionState {
  token: string;
  email: string;
  username: string;
  hasServiceRole: boolean;
  loggedInAt: string;
  expiresAt: string;
}

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

function readEnvFile(rootDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const envPath = path.join(rootDir, '.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) out[key] = val;
    }
  }
  return out;
}

function getVar(envMap: Record<string, string>, key: string): string {
  return (process.env[key] || envMap[key] || '').trim();
}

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

function readJson(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function supabaseReq(
  supabaseUrl: string,
  serviceKey: string,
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
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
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
            resolve({ status: res.statusCode || 200, data: data ? JSON.parse(data) : {}, headers: res.headers });
          } catch {
            resolve({ status: res.statusCode || 200, data, headers: res.headers });
          }
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined && body !== null) req.write(JSON.stringify(body));
    req.end();
  });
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
  const bytes = crypto.randomBytes(8);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) p2 += chars[bytes[i] % chars.length];
  return `SYS-${new Date().getFullYear()}-${p1}-${p2}`;
}

export function superAdminViteBridgePlugin(rootDir: string): Plugin {
  const sessions = new Map<string, SessionState>();
  let failedAttempts = 0;
  let lockedUntilMs = 0;

  const getValidSession = (req: IncomingMessage): SessionState | null => {
    const token = String(req.headers['x-super-admin-token'] || '');
    if (!token) return null;
    const s = sessions.get(token);
    if (!s) return null;
    if (Date.now() > new Date(s.expiresAt).getTime()) {
      sessions.delete(token);
      return null;
    }
    return s;
  };

  const handleRequest = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url || '';
    if (!rawUrl.startsWith('/api/super-admin/')) return next();

    const url = new URL(rawUrl, 'http://localhost');
    const action = url.pathname.replace('/api/super-admin/', '');
    const envMap = readEnvFile(rootDir);
    const supabaseUrl = getVar(envMap, 'SUPABASE_URL');
    const supabaseAnon = getVar(envMap, 'SUPABASE_ANON_KEY') || getVar(envMap, 'SUPABASE_PUBLISHABLE_KEY');
    const serviceKey = getVar(envMap, 'SUPABASE_SERVICE_ROLE_KEY');
    const adminEmail = getVar(envMap, 'SUPER_ADMIN_EMAIL');
    const adminUser = getVar(envMap, 'SUPER_ADMIN_USERNAME');
    const adminPass = getVar(envMap, 'SUPER_ADMIN_PASSWORD');
    const adminPin = getVar(envMap, 'SUPER_ADMIN_PIN');

    try {
      if (action === 'env-info' && req.method === 'GET') {
        let host: string | null = null;
        try { host = supabaseUrl ? new URL(supabaseUrl).host : null; } catch { host = supabaseUrl || null; }
        return sendJson(res, 200, {
          success: true,
          data: {
            isEnvConfigured: Boolean((adminEmail || adminUser) && adminPass),
            requiresPin: Boolean(adminPin),
            hasSupabaseUrl: Boolean(supabaseUrl),
            hasSupabaseAnonKey: Boolean(supabaseAnon),
            hasServiceRoleKey: Boolean(serviceKey),
            supabaseHost: host,
            configuredIdentifierHint: maskId(adminEmail || adminUser),
          },
        });
      }

      if (action === 'session' && req.method === 'GET') {
        const s = getValidSession(req);
        return sendJson(res, 200, {
          success: true,
          data: s
            ? {
                authenticated: true,
                email: s.email,
                username: s.username,
                authMode: 'env',
                hasServiceRole: s.hasServiceRole,
                loggedInAt: s.loggedInAt,
                expiresAt: s.expiresAt,
              }
            : null,
        });
      }

      if (action === 'login' && req.method === 'POST') {
        if (lockedUntilMs > Date.now()) {
          return sendJson(res, 429, {
            success: false,
            error: 'تم تجميد الدخول مؤقتاً بسبب تكرار المحاولات الخاطئة.',
          });
        }
        const body = await readJson(req);
        const identifier = String(body.identifier || '').trim().toLowerCase();
        const password = String(body.password || '');
        const pin = String(body.pin || '').trim();

        const emailOk = adminEmail ? identifier === adminEmail.toLowerCase() : false;
        const userOk = adminUser ? identifier === adminUser.toLowerCase() : false;
        const passOk = adminPass ? timingSafeEq(password, adminPass) : false;
        const pinOk = !adminPin || timingSafeEq(pin, adminPin);

        if ((emailOk || userOk) && passOk && pinOk) {
          failedAttempts = 0;
          const token = crypto.randomBytes(32).toString('hex');
          const now = new Date();
          const exp = new Date(now.getTime() + SESSION_DURATION_MS);
          const sess: SessionState = {
            token,
            email: adminEmail || identifier,
            username: adminUser || identifier,
            hasServiceRole: Boolean(serviceKey),
            loggedInAt: now.toISOString(),
            expiresAt: exp.toISOString(),
          };
          sessions.set(token, sess);
          return sendJson(res, 200, {
            success: true,
            token,
            session: {
              authenticated: true,
              email: sess.email,
              username: sess.username,
              authMode: 'env',
              hasServiceRole: sess.hasServiceRole,
              loggedInAt: sess.loggedInAt,
              expiresAt: sess.expiresAt,
            },
          });
        }

        failedAttempts += 1;
        if (failedAttempts >= 5) {
          lockedUntilMs = Date.now() + 10 * 60 * 1000;
          failedAttempts = 0;
        }
        return sendJson(res, 401, {
          success: false,
          error: 'بيانات الدخول غير صحيحة. تحقق من قيم SUPER_ADMIN_* في ملف .env.',
        });
      }

      if (action === 'logout' && req.method === 'POST') {
        const token = String(req.headers['x-super-admin-token'] || '');
        if (token) sessions.delete(token);
        return sendJson(res, 200, { success: true });
      }

      // جميع المسارات التالية تتطلب جلسة سوبر أدمن نشطة
      const session = getValidSession(req);
      if (!session) {
        return sendJson(res, 401, { success: false, error: 'SUPER_ADMIN_UNAUTHORIZED' });
      }
      if (!supabaseUrl || !serviceKey) {
        return sendJson(res, 500, {
          success: false,
          error: 'يجب ضبط SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY في ملف .env.',
        });
      }

      const payload = req.method === 'POST' || req.method === 'PATCH' ? await readJson(req) : {};

      if (action === 'overview' && req.method === 'GET') {
        const t0 = Date.now();
        const [tR, archR, dR, bR, sR, aR, evR] = await Promise.all([
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/tenants?deleted_at=is.null&select=*&order=created_at.desc'),
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/tenants?deleted_at=not.is.null&select=*&order=deleted_at.desc'),
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/tenant_devices?select=*&order=last_seen_at.desc'),
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/tenant_backups?select=*&order=created_at.desc&limit=300'),
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/platform_settings?select=*&order=key.asc'),
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/admin_users?select=*&order=created_at.desc'),
          supabaseReq(supabaseUrl, serviceKey, 'GET', '/rest/v1/sync_events?select=*&order=applied_at.desc&limit=100'),
        ]);
        return sendJson(res, 200, {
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

      if (action === 'tenants/create' && req.method === 'POST') {
        const ownerEmail = String(payload.owner_email || '').trim().toLowerCase();
        const storeName = String(payload.store_name || '').trim();
        const ownerName = String(payload.owner_name || storeName).trim();
        const businessType = String(payload.business_type || 'mobile_shop');
        const password = String(payload.password || '').trim() || `Sys@${crypto.randomBytes(4).toString('hex')}`;
        const durationMonths = Math.max(1, Number(payload.duration_months) || 12);
        const endDate = new Date();
        endDate.setMonth(endDate.getMonth() + durationMonths);

        let ownerAuthId: string | null = null;
        const authRes = await supabaseReq(supabaseUrl, serviceKey, 'POST', '/auth/v1/admin/users', {
          email: ownerEmail,
          password,
          email_confirm: true,
          user_metadata: { full_name: ownerName, store_name: storeName, business_type: businessType },
        });
        if (authRes.status >= 200 && authRes.status < 300 && authRes.data?.id) {
          ownerAuthId = authRes.data.id;
        }
        const ins = await supabaseReq(supabaseUrl, serviceKey, 'POST', '/rest/v1/tenants', {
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
        if (ins.status >= 400) return sendJson(res, ins.status, { success: false, error: ins.data?.message || 'فشل الإنشاء' });
        return sendJson(res, 200, {
          success: true,
          data: { tenant: Array.isArray(ins.data) ? ins.data[0] : ins.data, passwordUsed: password },
        });
      }

      if (action === 'tenants/update' && req.method === 'POST') {
        const patch = { ...(payload.patch || {}) };
        if (patch.business_type && !patch.enabled_modules) {
          patch.enabled_modules = defaultModulesFor(patch.business_type);
        }
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PATCH',
          `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`,
          patch
        );
        if (r.status >= 400) return sendJson(res, r.status, { success: false, error: r.data?.message || 'فشل التحديث' });
        return sendJson(res, 200, { success: true, data: Array.isArray(r.data) ? r.data[0] : r.data });
      }

      if (action === 'tenants/regen-license' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PATCH',
          `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`,
          { license_key: genLicenseKey() }
        );
        return sendJson(res, 200, { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
      }

      if (action === 'tenants/delete' && req.method === 'POST') {
        const ep = `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`;
        const r = payload.hard
          ? await supabaseReq(supabaseUrl, serviceKey, 'DELETE', ep)
          : await supabaseReq(supabaseUrl, serviceKey, 'PATCH', ep, {
              deleted_at: new Date().toISOString(),
              subscription_status: 'suspended',
            });
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      if (action === 'tenants/restore' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PATCH',
          `/rest/v1/tenants?id=eq.${encodeURIComponent(payload.id)}`,
          { deleted_at: null, subscription_status: 'active' }
        );
        return sendJson(res, 200, { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
      }

      if (action === 'tenants/approve-all' && req.method === 'POST') {
        const nextY = new Date();
        nextY.setFullYear(nextY.getFullYear() + 1);
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PATCH',
          '/rest/v1/tenants?subscription_status=eq.pending_approval&deleted_at=is.null',
          { subscription_status: 'active', plan_name: 'pro', subscription_ends_at: nextY.toISOString() }
        );
        return sendJson(res, 200, { success: r.status < 400, data: { count: Array.isArray(r.data) ? r.data.length : 0 } });
      }

      if (action === 'tenants/inspect' && req.method === 'POST') {
        const tid = encodeURIComponent(payload.tenantId);
        const [usersR, salesR, repairsR, settingsR, auditR, syncR] = await Promise.all([
          supabaseReq(supabaseUrl, serviceKey, 'GET', `/rest/v1/store_users?tenant_id=eq.${tid}&deleted_at=is.null&select=id,username,display_name,role,is_active,last_login,created_at&limit=50`),
          supabaseReq(supabaseUrl, serviceKey, 'GET', `/rest/v1/sales?tenant_id=eq.${tid}&deleted_at=is.null&select=id,invoice_no,total,discount_amount,status,created_at&order=created_at.desc&limit=30`),
          supabaseReq(supabaseUrl, serviceKey, 'GET', `/rest/v1/repair_orders?tenant_id=eq.${tid}&deleted_at=is.null&select=id,repair_code,customer_name,device_brand,device_model,status,total_cost,created_at&order=created_at.desc&limit=30`),
          supabaseReq(supabaseUrl, serviceKey, 'GET', `/rest/v1/store_settings?tenant_id=eq.${tid}&deleted_at=is.null&select=setting_key,setting_value,updated_at&limit=100`),
          supabaseReq(supabaseUrl, serviceKey, 'GET', `/rest/v1/audit_log?tenant_id=eq.${tid}&select=id,action,entity_type,entity_ref,details,created_at&order=created_at.desc&limit=40`),
          supabaseReq(supabaseUrl, serviceKey, 'GET', `/rest/v1/sync_events?tenant_id=eq.${tid}&select=*&order=applied_at.desc&limit=40`),
        ]);
        return sendJson(res, 200, {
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

      if (action === 'devices/toggle' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PATCH',
          `/rest/v1/tenant_devices?id=eq.${encodeURIComponent(payload.deviceId)}`,
          { is_active: Boolean(payload.isActive) }
        );
        return sendJson(res, 200, { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
      }

      if (action === 'devices/unbind' && req.method === 'POST') {
        const filter = payload.deviceId
          ? `tenant_id=eq.${encodeURIComponent(payload.tenantId)}&id=eq.${encodeURIComponent(payload.deviceId)}`
          : `tenant_id=eq.${encodeURIComponent(payload.tenantId)}`;
        const r = await supabaseReq(supabaseUrl, serviceKey, 'DELETE', `/rest/v1/tenant_devices?${filter}`);
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      if (action === 'backups/delete' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'DELETE',
          `/rest/v1/tenant_backups?id=eq.${encodeURIComponent(payload.backupId)}`
        );
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      if (action === 'auth-users/list' && req.method === 'GET') {
        const r = await supabaseReq(supabaseUrl, serviceKey, 'GET', '/auth/v1/admin/users?page=1&per_page=500');
        return sendJson(res, 200, { success: r.status < 400, data: Array.isArray(r.data?.users) ? r.data.users : [] });
      }

      if (action === 'auth-users/create' && req.method === 'POST') {
        const r = await supabaseReq(supabaseUrl, serviceKey, 'POST', '/auth/v1/admin/users', {
          email: String(payload.email || '').trim().toLowerCase(),
          password: payload.password,
          email_confirm: true,
          user_metadata: payload.fullName ? { full_name: payload.fullName } : {},
        });
        return sendJson(res, 200, { success: r.status < 400, data: r.data, error: r.data?.msg || r.data?.message });
      }

      if (action === 'auth-users/reset-password' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PUT',
          `/auth/v1/admin/users/${encodeURIComponent(payload.authUserId)}`,
          { password: payload.newPassword, email_confirm: true }
        );
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 }, error: r.data?.msg });
      }

      if (action === 'auth-users/toggle-ban' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'PUT',
          `/auth/v1/admin/users/${encodeURIComponent(payload.authUserId)}`,
          { ban_duration: payload.ban ? '87600h' : 'none' }
        );
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      if (action === 'auth-users/delete' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'DELETE',
          `/auth/v1/admin/users/${encodeURIComponent(payload.authUserId)}`
        );
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      if (action === 'admin-users/add' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'POST',
          '/rest/v1/admin_users?on_conflict=email',
          [{ email: String(payload.email || '').trim().toLowerCase(), role: payload.role || 'super_admin' }],
          { Prefer: 'resolution=merge-duplicates,return=representation' }
        );
        return sendJson(res, 200, { success: r.status < 400, data: Array.isArray(r.data) ? r.data[0] : r.data });
      }

      if (action === 'admin-users/remove' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'DELETE',
          `/rest/v1/admin_users?email=eq.${encodeURIComponent(String(payload.email || '').trim().toLowerCase())}`
        );
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      if (action === 'platform-settings/upsert' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'POST',
          '/rest/v1/platform_settings?on_conflict=key',
          payload.entries || [],
          { Prefer: 'resolution=merge-duplicates,return=representation' }
        );
        return sendJson(res, 200, { success: r.status < 400, data: Array.isArray(r.data) ? r.data : [] });
      }

      if (action === 'platform-settings/delete' && req.method === 'POST') {
        const r = await supabaseReq(
          supabaseUrl,
          serviceKey,
          'DELETE',
          `/rest/v1/platform_settings?key=eq.${encodeURIComponent(payload.key)}`
        );
        return sendJson(res, 200, { success: r.status < 400, data: { ok: r.status < 400 } });
      }

      return sendJson(res, 404, { success: false, error: `Unknown endpoint: ${action}` });
    } catch (err: any) {
      return sendJson(res, 500, { success: false, error: err?.message || 'Internal Server Error' });
    }
  };

  return {
    name: 'systemat-super-admin-bridge',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        handleRequest(req, res, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        handleRequest(req, res, next);
      });
    },
  };
}
