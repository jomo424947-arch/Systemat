/**
 * خدمة الإدارة المركزية المدمجة لمنصة سيستمات (Systemat Super-Admin Service)
 * - تعمل بالكامل في العملية المركزية (Main Process / Node) بـ TypeScript
 * - تقرأ بيانات تسجيل الدخول والمفاتيح السيادية حصراً من ملف .env (لا تُسرب للـ Renderer إطلاقاً)
 * - تتحكم بالكامل في: المتاجر، الاشتراكات، الوحدات، التراخيص، الأجهزة، النسخ السحابية،
 *   مستخدمي Supabase Auth، مسؤولي المنصة، إعدادات المنصة العامة، سجل المزامنة، والماكينة المحلية.
 */

import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { loadCloudEnv } from '../cloud/env-loader';
import {
  getBaseDataDirectory,
  getDefaultDatabasePath,
  getDatabase,
  readActiveTenantRegistry,
  switchToTenantDatabase,
} from '../db/connection';
import { hashPassword, hashPin } from './auth.service';
import { backupService } from './backup.service';
import { syncEngineService } from '../sync';
import {
  AdminActivationCodeRecord,
  AdminBackupRecord,
  AdminCreateActivationCodesInput,
  AdminCreateTenantInput,
  AdminDeviceRecord,
  AdminOverviewPayload,
  AdminPlatformSettingRecord,
  AdminSyncEventRecord,
  AdminTenantDataSnapshot,
  AdminTenantRecord,
  AdminUpdateTenantInput,
  AdminUserRecord,
  LocalMachineOverview,
  LocalStoreDatabaseInfo,
  SuperAdminEnvInfo,
  SuperAdminLoginInput,
  SuperAdminLoginResult,
  SuperAdminSession,
  SupabaseAuthUserSummary,
} from '../../shared/types/admin.types';
import { BusinessType } from '../../shared/types/systemat.types';

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000; // 8 hours
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 10 * 60 * 1000; // 10 minutes

interface SupabaseHttpResponse {
  status: number;
  data: any;
  raw?: string;
  headers?: Record<string, string | string[] | undefined>;
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Still perform a dummy comparison to avoid trivial timing leak on empty vs non-empty
    const dummy = Buffer.alloc(bufB.length);
    crypto.timingSafeEqual(dummy, bufB);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function maskIdentifier(id: string): string {
  if (!id) return '';
  if (id.includes('@')) {
    const [local, domain] = id.split('@');
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
  return `${id.slice(0, 2)}***`;
}

export function getDefaultModulesForBusiness(businessType: BusinessType): string[] {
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
  if (businessType === 'mobile_shop') {
    return [...core, 'repairs', 'imei_tracking', 'wallets', 'used_phones'];
  }
  if (businessType === 'vet_pharmacy') {
    return [...core, 'batches_fefo', 'vet_prescriptions'];
  }
  return core;
}

export function generateSystematLicenseKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) p2 += chars[bytes[i] % chars.length];
  return `SYS-${new Date().getFullYear()}-${p1}-${p2}`;
}

export class SuperAdminService {
  private activeSession: (SuperAdminSession & { sessionToken: string; supabaseAccessToken?: string }) | null = null;
  private failedAttempts = 0;
  private lockedUntilMs = 0;

  private ensureEnvLoaded(): void {
    loadCloudEnv();
  }

  private getEnvCredentials() {
    this.ensureEnvLoaded();
    const email = (process.env.SUPER_ADMIN_EMAIL || '').trim();
    const username = (process.env.SUPER_ADMIN_USERNAME || '').trim();
    const password = (process.env.SUPER_ADMIN_PASSWORD || '').trim();
    const pin = (process.env.SUPER_ADMIN_PIN || '').trim();
    const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
    const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

    return {
      email,
      username,
      password,
      pin,
      supabaseUrl,
      supabaseAnonKey,
      serviceRoleKey,
    };
  }

  getEnvInfo(): SuperAdminEnvInfo {
    const env = this.getEnvCredentials();
    let supabaseHost: string | null = null;
    if (env.supabaseUrl) {
      try {
        supabaseHost = new URL(env.supabaseUrl).host;
      } catch {
        supabaseHost = env.supabaseUrl;
      }
    }

    const isEnvConfigured = Boolean((env.email || env.username) && env.password);
    return {
      isEnvConfigured,
      requiresPin: Boolean(env.pin),
      hasSupabaseUrl: Boolean(env.supabaseUrl),
      hasSupabaseAnonKey: Boolean(env.supabaseAnonKey),
      hasServiceRoleKey: Boolean(env.serviceRoleKey),
      supabaseHost,
      configuredIdentifierHint: maskIdentifier(env.email || env.username),
    };
  }

  getSession(): SuperAdminSession | null {
    if (!this.activeSession) return null;
    if (Date.now() > new Date(this.activeSession.expiresAt).getTime()) {
      this.activeSession = null;
      return null;
    }
    const { sessionToken: _tok, supabaseAccessToken: _sb, ...publicSession } = this.activeSession;
    return publicSession;
  }

  getSessionToken(): string | null {
    if (!this.getSession()) return null;
    return this.activeSession?.sessionToken || null;
  }

  validateSessionToken(token: string | undefined): boolean {
    const active = this.getSessionToken();
    if (!active || !token) return false;
    return timingSafeCompare(token, active);
  }

  assertAuthenticated(): void {
    if (!this.getSession()) {
      throw new Error('SUPER_ADMIN_UNAUTHORIZED: يرجى تسجيل الدخول بحساب السوبر أدمن أولاً.');
    }
  }

  logout(): { success: boolean } {
    this.activeSession = null;
    return { success: true };
  }

  async login(input: SuperAdminLoginInput): Promise<SuperAdminLoginResult> {
    if (this.lockedUntilMs > Date.now()) {
      const remainingSec = Math.ceil((this.lockedUntilMs - Date.now()) / 1000);
      return {
        success: false,
        error: `تم تجميد تسجيل الدخول مؤقتاً بسبب تكرار المحاولات الخاطئة. حاول بعد ${remainingSec} ثانية.`,
        lockedUntil: new Date(this.lockedUntilMs).toISOString(),
      };
    }

    const identifier = String(input?.identifier || '').trim();
    const password = String(input?.password || '');
    const pin = String(input?.pin || '').trim();

    if (!identifier || !password) {
      return { success: false, error: 'يرجى إدخال البريد أو اسم المستخدم وكلمة المرور.' };
    }

    const env = this.getEnvCredentials();
    const isEnvConfigured = Boolean((env.email || env.username) && env.password);

    if (isEnvConfigured) {
      const normalizedInput = identifier.toLowerCase();
      const emailMatch = env.email ? normalizedInput === env.email.toLowerCase() : false;
      const usernameMatch = env.username ? normalizedInput === env.username.toLowerCase() : false;
      const passwordMatch = timingSafeCompare(password, env.password);
      const pinRequired = Boolean(env.pin);
      const pinMatch = !pinRequired || timingSafeCompare(pin, env.pin);

      if (pinRequired && !pin) {
        return {
          success: false,
          requiresPin: true,
          error: 'يرجى إدخال رمز PIN السري المحدد في ملف .env.',
        };
      }

      if ((emailMatch || usernameMatch) && passwordMatch && pinMatch) {
        this.failedAttempts = 0;
        this.lockedUntilMs = 0;

        const now = new Date();
        const expires = new Date(now.getTime() + SESSION_DURATION_MS);
        const sessionToken = crypto.randomBytes(32).toString('hex');

        this.activeSession = {
          authenticated: true,
          email: env.email || identifier,
          username: env.username || identifier,
          authMode: 'env',
          hasServiceRole: Boolean(env.serviceRoleKey),
          loggedInAt: now.toISOString(),
          expiresAt: expires.toISOString(),
          sessionToken,
        };

        return {
          success: true,
          session: this.getSession()!,
        };
      }
    }

    // Fallback: محاولة المصادقة عبر Supabase Auth كسوبر أدمن (في حال استخدام حساب مسجل في admin_users)
    if (env.supabaseUrl && env.supabaseAnonKey && identifier.includes('@')) {
      try {
        const authResp = await this.rawHttpsRequest(
          'POST',
          new URL('/auth/v1/token?grant_type=password', env.supabaseUrl),
          { email: identifier.toLowerCase(), password },
          {
            apikey: env.supabaseAnonKey,
            'Content-Type': 'application/json',
          }
        );

        if (authResp.status >= 200 && authResp.status < 300 && authResp.data?.access_token) {
          const accessToken: string = authResp.data.access_token;
          const userEmail: string = authResp.data.user?.email || identifier.toLowerCase();

          // التحقق من وجوده في جدول admin_users أو app_metadata.role
          const checkResp = await this.rawHttpsRequest(
            'GET',
            new URL(`/rest/v1/admin_users?email=ilike.${encodeURIComponent(userEmail)}&select=email,role`, env.supabaseUrl),
            null,
            {
              apikey: env.supabaseAnonKey,
              Authorization: `Bearer ${accessToken}`,
            }
          );

          const isSuper =
            (Array.isArray(checkResp.data) && checkResp.data.length > 0) ||
            ['admin', 'super_admin'].includes(String(authResp.data.user?.app_metadata?.role || ''));

          if (isSuper) {
            this.failedAttempts = 0;
            this.lockedUntilMs = 0;
            const now = new Date();
            const expires = new Date(now.getTime() + SESSION_DURATION_MS);

            this.activeSession = {
              authenticated: true,
              email: userEmail,
              username: userEmail.split('@')[0],
              authMode: 'supabase_rls',
              hasServiceRole: Boolean(env.serviceRoleKey),
              loggedInAt: now.toISOString(),
              expiresAt: expires.toISOString(),
              sessionToken: crypto.randomBytes(32).toString('hex'),
              supabaseAccessToken: accessToken,
            };

            return { success: true, session: this.getSession()! };
          }
        }
      } catch {
        // fallback error handled below
      }
    }

    this.failedAttempts += 1;
    if (this.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      this.lockedUntilMs = Date.now() + LOCKOUT_DURATION_MS;
      this.failedAttempts = 0;
      return {
        success: false,
        error: 'تم تجميد الدخول لمدة 10 دقائق بعد 5 محاولات خاطئة.',
        lockedUntil: new Date(this.lockedUntilMs).toISOString(),
      };
    }

    return {
      success: false,
      error: `بيانات الدخول غير صحيحة. تحقق من قيم SUPER_ADMIN_* في ملف .env (متبقي ${MAX_FAILED_ATTEMPTS - this.failedAttempts} محاولات).`,
    };
  }

  private rawHttpsRequest(
    method: string,
    fullUrl: URL,
    body: unknown,
    headers: Record<string, string>
  ): Promise<SupabaseHttpResponse> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        fullUrl,
        {
          method,
          headers,
          timeout: 20000,
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              const parsed = data ? JSON.parse(data) : {};
              resolve({ status: res.statusCode || 200, data: parsed, headers: res.headers });
            } catch {
              resolve({ status: res.statusCode || 200, data: null, raw: data, headers: res.headers });
            }
          });
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('انتهت مهلة الاتصال بالخادم السحابي (Timeout)'));
      });
      req.on('error', reject);

      if (body !== undefined && body !== null) {
        req.write(JSON.stringify(body));
      }
      req.end();
    });
  }

  private async supabaseAdminRequest(
    method: string,
    endpoint: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<SupabaseHttpResponse> {
    const env = this.getEnvCredentials();
    if (!env.supabaseUrl) {
      throw new Error('لم يتم ضبط SUPABASE_URL في ملف .env');
    }

    const authKey = env.serviceRoleKey || this.activeSession?.supabaseAccessToken || '';
    const apiKey = env.serviceRoleKey || env.supabaseAnonKey;

    if (!apiKey || !authKey) {
      throw new Error('يجب ضبط SUPABASE_SERVICE_ROLE_KEY في ملف .env لتنفيذ أوامر الإدارة السحابية الكاملة.');
    }

    const fullUrl = new URL(endpoint, env.supabaseUrl);
    return this.rawHttpsRequest(
      method,
      fullUrl,
      body,
      Object.assign(
        {
          apikey: apiKey,
          Authorization: `Bearer ${authKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        extraHeaders
      )
    );
  }

  // ============================================================================
  // 1. نظرة عامة شاملة على المنصة (Overview)
  // ============================================================================
  async getOverview(): Promise<AdminOverviewPayload> {
    this.assertAuthenticated();
    const startMs = Date.now();

    try {
      const [
        tenantsResp,
        archivedResp,
        devicesResp,
        backupsResp,
        settingsResp,
        adminsResp,
        syncResp,
      ] = await Promise.all([
        this.supabaseAdminRequest('GET', '/rest/v1/tenants?deleted_at=is.null&select=*&order=created_at.desc'),
        this.supabaseAdminRequest('GET', '/rest/v1/tenants?deleted_at=not.is.null&select=*&order=deleted_at.desc'),
        this.supabaseAdminRequest('GET', '/rest/v1/tenant_devices?select=*&order=last_seen_at.desc'),
        this.supabaseAdminRequest('GET', '/rest/v1/tenant_backups?select=*&order=created_at.desc&limit=300'),
        this.supabaseAdminRequest('GET', '/rest/v1/platform_settings?select=*&order=key.asc'),
        this.supabaseAdminRequest('GET', '/rest/v1/admin_users?select=*&order=created_at.desc'),
        this.supabaseAdminRequest('GET', '/rest/v1/sync_events?select=*&order=applied_at.desc&limit=100'),
      ]);

      return {
        tenants: Array.isArray(tenantsResp.data) ? (tenantsResp.data as AdminTenantRecord[]) : [],
        archivedTenants: Array.isArray(archivedResp.data) ? (archivedResp.data as AdminTenantRecord[]) : [],
        devices: Array.isArray(devicesResp.data) ? (devicesResp.data as AdminDeviceRecord[]) : [],
        backups: Array.isArray(backupsResp.data) ? (backupsResp.data as AdminBackupRecord[]) : [],
        platformSettings: Array.isArray(settingsResp.data) ? (settingsResp.data as AdminPlatformSettingRecord[]) : [],
        adminUsers: Array.isArray(adminsResp.data) ? (adminsResp.data as AdminUserRecord[]) : [],
        recentSyncEvents: Array.isArray(syncResp.data) ? (syncResp.data as AdminSyncEventRecord[]) : [],
        cloudReachable: tenantsResp.status >= 200 && tenantsResp.status < 300,
        cloudLatencyMs: Date.now() - startMs,
        fetchedAt: new Date().toISOString(),
      };
    } catch {
      return {
        tenants: [],
        archivedTenants: [],
        devices: [],
        backups: [],
        platformSettings: [],
        adminUsers: [],
        recentSyncEvents: [],
        cloudReachable: false,
        cloudLatencyMs: null,
        fetchedAt: new Date().toISOString(),
      };
    }
  }

  // ============================================================================
  // 2. إدارة المتاجر والاشتراكات والوحدات (Tenants Full CRUD)
  // ============================================================================
  async createTenant(input: AdminCreateTenantInput): Promise<{ tenant: AdminTenantRecord; passwordUsed: string }> {
    this.assertAuthenticated();
    const storeName = String(input.store_name || '').trim();
    const ownerName = String(input.owner_name || storeName).trim();
    const ownerEmail = String(input.owner_email || '').trim().toLowerCase();
    const storePhone = input.store_phone ? String(input.store_phone).trim() : null;
    const storeAddress = input.store_address ? String(input.store_address).trim() : null;
    const businessType: BusinessType = ['mobile_shop', 'vet_pharmacy', 'general_retail'].includes(input.business_type)
      ? input.business_type
      : 'mobile_shop';
    const subscriptionStatus = ['active', 'trial', 'pending_approval', 'suspended', 'expired'].includes(
      input.subscription_status
    )
      ? input.subscription_status
      : 'active';
    const maxDevices = Math.max(1, Number(input.max_devices) || 2);
    const durationMonths = Math.max(1, Number(input.duration_months) || 12);
    const password = String(input.password || '').trim() || `Sys@${crypto.randomBytes(4).toString('hex')}`;

    if (!storeName || !ownerEmail) {
      throw new Error('يرجى إدخال اسم المتجر والبريد الإلكتروني المعتمد.');
    }

    // فحص عدم تكرار المتجر النشط
    const dupCheck = await this.supabaseAdminRequest(
      'GET',
      `/rest/v1/tenants?deleted_at=is.null&select=id,store_name&owner_email=ilike.${encodeURIComponent(ownerEmail)}&limit=1`
    );
    if (Array.isArray(dupCheck.data) && dupCheck.data.length > 0) {
      throw new Error(
        `البريد (${ownerEmail}) مسجل بالفعل للمتجر "${dupCheck.data[0].store_name}". يمكنك تعديله مباشرة من قائمة المتاجر.`
      );
    }

    // إنشاء أو ربط حساب Supabase Auth
    let ownerAuthId: string | null = null;
    const env = this.getEnvCredentials();
    if (env.serviceRoleKey) {
      const createAuth = await this.supabaseAdminRequest('POST', '/auth/v1/admin/users', {
        email: ownerEmail,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: ownerName,
          store_name: storeName,
          business_type: businessType,
        },
      });

      if (createAuth.status >= 200 && createAuth.status < 300 && createAuth.data?.id) {
        ownerAuthId = createAuth.data.id;
      } else {
        const listUsers = await this.supabaseAdminRequest('GET', '/auth/v1/admin/users?page=1&per_page=500');
        const usersArr = Array.isArray(listUsers.data?.users) ? listUsers.data.users : [];
        const matched = usersArr.find((u: any) => String(u.email || '').toLowerCase() === ownerEmail);
        if (matched) {
          ownerAuthId = matched.id;
          if (input.password) {
            await this.supabaseAdminRequest('PUT', `/auth/v1/admin/users/${matched.id}`, {
              password: String(input.password).trim(),
              email_confirm: true,
            });
          }
        }
      }
    }

    const endDate = new Date();
    endDate.setMonth(endDate.getMonth() + durationMonths);
    const endIso = endDate.toISOString();

    const tenantRow = {
      owner_auth_id: ownerAuthId,
      owner_name: ownerName,
      owner_email: ownerEmail,
      store_name: storeName,
      store_phone: storePhone,
      store_address: storeAddress,
      business_type: businessType,
      language: input.language || 'ar',
      theme: input.theme || 'light',
      currency: input.currency || 'ج.م',
      enabled_modules:
        Array.isArray(input.enabled_modules) && input.enabled_modules.length > 0
          ? input.enabled_modules
          : getDefaultModulesForBusiness(businessType),
      subscription_status: subscriptionStatus,
      plan_name: input.plan_name || (subscriptionStatus === 'trial' ? 'trial' : 'pro'),
      trial_ends_at: subscriptionStatus === 'trial' ? endIso : null,
      subscription_ends_at: endIso,
      license_key: generateSystematLicenseKey(),
      max_devices: maxDevices,
    };

    const insertResp = await this.supabaseAdminRequest('POST', '/rest/v1/tenants', tenantRow);
    if (insertResp.status >= 400) {
      throw new Error(insertResp.data?.message || insertResp.raw || 'فشل إنشاء المتجر في قاعدة البيانات السحابية');
    }

    const createdTenant = (Array.isArray(insertResp.data) ? insertResp.data[0] : insertResp.data) as AdminTenantRecord;
    return { tenant: createdTenant, passwordUsed: password };
  }

  private async resolveOwnerAuthId(
    ownerAuthId?: string | null,
    ownerEmail?: string | null
  ): Promise<string | null> {
    if (ownerAuthId) return ownerAuthId;
    const cleanEmail = String(ownerEmail || '').trim().toLowerCase();
    if (!cleanEmail) return null;
    try {
      const list = await this.supabaseAdminRequest('GET', '/auth/v1/admin/users?page=1&per_page=500');
      const users = Array.isArray(list.data?.users) ? list.data.users : [];
      const match = users.find((u: any) => String(u.email || '').toLowerCase() === cleanEmail);
      return match?.id || null;
    } catch {
      return null;
    }
  }

  private async isProtectedAdminEmail(email?: string | null): Promise<boolean> {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return false;
    const env = this.getEnvCredentials();
    if (env.email && clean === env.email.toLowerCase()) return true;
    try {
      const res = await this.supabaseAdminRequest(
        'GET',
        `/rest/v1/admin_users?email=ilike.${encodeURIComponent(clean)}&select=email`
      );
      return Array.isArray(res.data) && res.data.length > 0;
    } catch {
      return false;
    }
  }

  private async cascadeTenantBanState(
    tenant: { id: string; owner_auth_id?: string | null; owner_email?: string | null },
    ban: boolean
  ): Promise<void> {
    await this.supabaseAdminRequest(
      'PATCH',
      `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(tenant.id)}`,
      { is_active: !ban }
    ).catch(() => {});

    const env = this.getEnvCredentials();
    if (!env.serviceRoleKey) return;
    if (ban && (await this.isProtectedAdminEmail(tenant.owner_email))) return;

    const authId = await this.resolveOwnerAuthId(tenant.owner_auth_id, tenant.owner_email);
    if (authId) {
      await this.supabaseAdminRequest('PUT', `/auth/v1/admin/users/${encodeURIComponent(authId)}`, {
        ban_duration: ban ? '87600h' : 'none',
      }).catch(() => {});
    }
  }

  async updateTenant(id: string, patch: AdminUpdateTenantInput): Promise<AdminTenantRecord> {
    this.assertAuthenticated();
    const cleanPatch: Record<string, unknown> = { ...patch };

    if (patch.business_type && !patch.enabled_modules) {
      cleanPatch.enabled_modules = getDefaultModulesForBusiness(patch.business_type);
    }

    const resp = await this.supabaseAdminRequest(
      'PATCH',
      `/rest/v1/tenants?id=eq.${encodeURIComponent(id)}`,
      cleanPatch
    );

    if (resp.status >= 400) {
      throw new Error(resp.data?.message || resp.raw || 'فشل تحديث بيانات المتجر');
    }

    const updated = (Array.isArray(resp.data) ? resp.data[0] : resp.data) as AdminTenantRecord;
    if (updated && patch.subscription_status === 'suspended') {
      await this.cascadeTenantBanState(updated, true);
    } else if (updated && (patch.subscription_status === 'active' || patch.subscription_status === 'trial')) {
      await this.cascadeTenantBanState(updated, false);
    }
    return updated;
  }

  async regenerateLicenseKey(id: string): Promise<AdminTenantRecord> {
    this.assertAuthenticated();
    return this.updateTenant(id, { license_key: generateSystematLicenseKey() });
  }

  async listActivationCodes(): Promise<AdminActivationCodeRecord[]> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest(
      'GET',
      '/rest/v1/activation_codes?select=*&order=created_at.desc&limit=200'
    );
    if (resp.status >= 400) {
      throw new Error(
        resp.data?.message ||
          'جدول activation_codes غير موجود بعد — نفّذ ملف الترحيل 20261205000000_activation_codes_and_oauth.sql'
      );
    }
    return Array.isArray(resp.data) ? (resp.data as AdminActivationCodeRecord[]) : [];
  }

  async createActivationCodes(
    input: AdminCreateActivationCodesInput
  ): Promise<AdminActivationCodeRecord[]> {
    this.assertAuthenticated();
    const count = Math.min(25, Math.max(1, Number(input.count || 1)));
    const bType =
      input.business_type === 'mobile_shop' ||
      input.business_type === 'vet_pharmacy' ||
      input.business_type === 'general_retail'
        ? input.business_type
        : null;
    const rows = Array.from({ length: count }, () => ({
      code: generateSystematLicenseKey(),
      business_type: bType,
      plan_name: (input.plan_name || 'pro').trim() || 'pro',
      duration_days: Math.min(3650, Math.max(1, Number(input.duration_days || 365))),
      max_devices: Math.min(20, Math.max(1, Number(input.max_devices || 2))),
      enabled_modules: bType ? getDefaultModulesForBusiness(bType) : null,
      status: 'unused',
      note: input.note?.trim() || null,
      created_by: this.activeSession?.email || this.activeSession?.username || 'superadmin',
    }));

    const resp = await this.supabaseAdminRequest('POST', '/rest/v1/activation_codes', rows);
    if (resp.status >= 400) {
      throw new Error(resp.data?.message || 'فشل توليد أكواد التفعيل');
    }
    return Array.isArray(resp.data) ? (resp.data as AdminActivationCodeRecord[]) : [resp.data];
  }

  async revokeActivationCode(id: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest(
      'PATCH',
      `/rest/v1/activation_codes?id=eq.${encodeURIComponent(id)}`,
      { status: 'revoked' }
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.message || 'فشل إلغاء كود التفعيل');
    }
    return { ok: true };
  }

  async deleteTenant(id: string, hard = false): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const existingResp = await this.supabaseAdminRequest(
      'GET',
      `/rest/v1/tenants?id=eq.${encodeURIComponent(id)}&select=id,owner_auth_id,owner_email`
    ).catch(() => ({ status: 404, data: [] }));
    const existing = Array.isArray(existingResp.data) ? existingResp.data[0] : null;

    if (existing) {
      await this.supabaseAdminRequest('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(id)}`, {
        subscription_status: 'suspended',
      }).catch(() => {});
      await this.cascadeTenantBanState(existing, true);
    }

    if (hard) {
      const resp = await this.supabaseAdminRequest('DELETE', `/rest/v1/tenants?id=eq.${encodeURIComponent(id)}`);
      if (resp.status >= 400) throw new Error(resp.data?.message || 'فشل الحذف النهائي للمتجر');
      const env = this.getEnvCredentials();
      if (existing && env.serviceRoleKey && !(await this.isProtectedAdminEmail(existing.owner_email))) {
        const authId = await this.resolveOwnerAuthId(existing.owner_auth_id, existing.owner_email);
        if (authId) {
          await this.supabaseAdminRequest('DELETE', `/auth/v1/admin/users/${encodeURIComponent(authId)}`).catch(
            () => {}
          );
        }
      }
      return { ok: true };
    }

    const resp = await this.supabaseAdminRequest('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(id)}`, {
      deleted_at: new Date().toISOString(),
      subscription_status: 'suspended',
    });
    if (resp.status >= 400) throw new Error(resp.data?.message || 'فشل أرشفة المتجر');
    return { ok: true };
  }

  async restoreTenant(id: string): Promise<AdminTenantRecord> {
    this.assertAuthenticated();
    return this.updateTenant(id, {
      deleted_at: null,
      subscription_status: 'active',
    });
  }

  async approveAllPending(): Promise<{ count: number }> {
    this.assertAuthenticated();
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const resp = await this.supabaseAdminRequest(
      'PATCH',
      '/rest/v1/tenants?subscription_status=eq.pending_approval&deleted_at=is.null',
      {
        subscription_status: 'active',
        plan_name: 'pro',
        subscription_ends_at: nextYear.toISOString(),
      }
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.message || 'فشل تفعيل المتاجر المعلقة');
    }
    return { count: Array.isArray(resp.data) ? resp.data.length : 0 };
  }

  async inspectTenantCloudData(tenantId: string): Promise<AdminTenantDataSnapshot> {
    this.assertAuthenticated();
    const tid = encodeURIComponent(tenantId);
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

    const countResults = await Promise.all(
      countTables.map(async (tbl) => {
        try {
          const r = await this.supabaseAdminRequest(
            'HEAD',
            `/rest/v1/${tbl}?tenant_id=eq.${tid}&deleted_at=is.null&select=id`,
            null,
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
    );

    const [usersR, salesR, repairsR, settingsR, auditR, syncR] = await Promise.all([
      this.supabaseAdminRequest('GET', `/rest/v1/store_users?tenant_id=eq.${tid}&deleted_at=is.null&select=id,username,display_name,role,is_active,last_login,created_at&limit=50`),
      this.supabaseAdminRequest('GET', `/rest/v1/sales?tenant_id=eq.${tid}&deleted_at=is.null&select=id,invoice_no,total,discount_amount,status,created_at&order=created_at.desc&limit=30`),
      this.supabaseAdminRequest('GET', `/rest/v1/repair_orders?tenant_id=eq.${tid}&deleted_at=is.null&select=id,repair_code,customer_name,device_brand,device_model,status,total_cost,created_at&order=created_at.desc&limit=30`),
      this.supabaseAdminRequest('GET', `/rest/v1/store_settings?tenant_id=eq.${tid}&deleted_at=is.null&select=setting_key,setting_value,updated_at&order=setting_key.asc&limit=100`),
      this.supabaseAdminRequest('GET', `/rest/v1/audit_log?tenant_id=eq.${tid}&select=id,action,entity_type,entity_ref,details,created_at&order=created_at.desc&limit=40`),
      this.supabaseAdminRequest('GET', `/rest/v1/sync_events?tenant_id=eq.${tid}&select=*&order=applied_at.desc&limit=40`),
    ]);

    return {
      tenantId,
      counts: Object.fromEntries(countResults),
      storeUsers: Array.isArray(usersR.data) ? usersR.data : [],
      recentSales: Array.isArray(salesR.data) ? salesR.data : [],
      recentRepairs: Array.isArray(repairsR.data) ? repairsR.data : [],
      storeSettings: Array.isArray(settingsR.data) ? settingsR.data : [],
      recentAuditLogs: Array.isArray(auditR.data) ? auditR.data : [],
      recentSyncEvents: Array.isArray(syncR.data) ? (syncR.data as AdminSyncEventRecord[]) : [],
    };
  }

  // ============================================================================
  // 3. التحكم بالأجهزة المرتبطة (Devices Control)
  // ============================================================================
  async toggleDeviceActive(deviceId: string, isActive: boolean): Promise<AdminDeviceRecord> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest(
      'PATCH',
      `/rest/v1/tenant_devices?id=eq.${encodeURIComponent(deviceId)}`,
      { is_active: isActive }
    );
    if (resp.status >= 400) throw new Error(resp.data?.message || 'فشل تحديث حالة الجهاز');
    return (Array.isArray(resp.data) ? resp.data[0] : resp.data) as AdminDeviceRecord;
  }

  async unbindDevices(tenantId: string, deviceId?: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const filter = deviceId
      ? `tenant_id=eq.${encodeURIComponent(tenantId)}&id=eq.${encodeURIComponent(deviceId)}`
      : `tenant_id=eq.${encodeURIComponent(tenantId)}`;
    const resp = await this.supabaseAdminRequest('DELETE', `/rest/v1/tenant_devices?${filter}`);
    if (resp.status >= 400) throw new Error(resp.data?.message || 'فشل فك ربط الجهاز');
    return { ok: true };
  }

  // ============================================================================
  // 4. التحكم بالنسخ الاحتياطية السحابية (Cloud Backups)
  // ============================================================================
  async deleteCloudBackup(backupId: string, storagePath?: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    if (storagePath) {
      try {
        await this.supabaseAdminRequest(
          'DELETE',
          `/storage/v1/object/systemat-backups/${storagePath.split('/').map(encodeURIComponent).join('/')}`
        );
      } catch {
        // المتابعة بحذف السجل حتى لو لم يوجد الملف بالخزانة
      }
    }
    const resp = await this.supabaseAdminRequest(
      'DELETE',
      `/rest/v1/tenant_backups?id=eq.${encodeURIComponent(backupId)}`
    );
    if (resp.status >= 400) throw new Error(resp.data?.message || 'فشل حذف سجل النسخة السحابية');
    return { ok: true };
  }

  // ============================================================================
  // 5. إدارة مستخدمي Supabase Auth ومسؤولي المنصة (Auth & Admin Users)
  // ============================================================================
  async listAuthUsers(): Promise<SupabaseAuthUserSummary[]> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest('GET', '/auth/v1/admin/users?page=1&per_page=500');
    if (resp.status >= 400) {
      throw new Error(resp.data?.msg || resp.data?.message || 'يتطلب مفتاح SUPABASE_SERVICE_ROLE_KEY لعرض مستخدمي Auth');
    }
    const raw = Array.isArray(resp.data?.users) ? resp.data.users : [];
    return raw.map((u: any) => ({
      id: u.id,
      email: u.email || '',
      phone: u.phone || null,
      email_confirmed_at: u.email_confirmed_at || null,
      last_sign_in_at: u.last_sign_in_at || null,
      created_at: u.created_at,
      banned_until: u.banned_until || null,
      app_metadata: u.app_metadata || {},
      user_metadata: u.user_metadata || {},
    }));
  }

  async createAuthUser(input: { email: string; password: string; fullName?: string }): Promise<SupabaseAuthUserSummary> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest('POST', '/auth/v1/admin/users', {
      email: input.email.trim().toLowerCase(),
      password: input.password,
      email_confirm: true,
      user_metadata: input.fullName ? { full_name: input.fullName.trim() } : {},
    });
    if (resp.status >= 400) {
      throw new Error(resp.data?.msg || resp.data?.message || 'فشل إنشاء حساب Supabase Auth');
    }
    return resp.data as SupabaseAuthUserSummary;
  }

  async resetAuthUserPassword(authUserId: string, newPassword: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    if (!newPassword || newPassword.length < 6) {
      throw new Error('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل.');
    }
    const resp = await this.supabaseAdminRequest(
      'PUT',
      `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`,
      { password: newPassword, email_confirm: true }
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.msg || resp.data?.message || 'فشل تحديث كلمة مرور الحساب السحابي');
    }
    return { ok: true };
  }

  async toggleAuthUserBan(authUserId: string, ban: boolean): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const userInfo = await this.supabaseAdminRequest(
      'GET',
      `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`
    ).catch(() => ({ status: 404, data: null }));
    const email = String(userInfo.data?.email || '').trim().toLowerCase();

    const resp = await this.supabaseAdminRequest(
      'PUT',
      `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`,
      { ban_duration: ban ? '87600h' : 'none' }
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.msg || resp.data?.message || 'فشل تحديث حالة حظر الحساب');
    }

    // مزامنة الحظر فوراً مع جدول المتاجر والأجهزة لضمان مسح الحساب محلياً فور اتصال العميل بالإنترنت
    const filterParts = [`owner_auth_id.eq.${authUserId}`];
    if (email) filterParts.push(`owner_email.ilike.${email}`);
    const tenantsResp = await this.supabaseAdminRequest(
      'GET',
      `/rest/v1/tenants?or=(${encodeURIComponent(filterParts.join(','))})&select=id,subscription_status,deleted_at`
    ).catch(() => ({ status: 500, data: [] }));
    const matchingTenants = Array.isArray(tenantsResp.data) ? tenantsResp.data : [];
    for (const t of matchingTenants) {
      if (ban) {
        await this.supabaseAdminRequest('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
          subscription_status: 'suspended',
        }).catch(() => {});
        await this.supabaseAdminRequest(
          'PATCH',
          `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`,
          { is_active: false }
        ).catch(() => {});
      } else if (!t.deleted_at && t.subscription_status === 'suspended') {
        await this.supabaseAdminRequest('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
          subscription_status: 'active',
        }).catch(() => {});
        await this.supabaseAdminRequest(
          'PATCH',
          `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`,
          { is_active: true }
        ).catch(() => {});
      }
    }

    return { ok: true };
  }

  async deleteAuthUser(authUserId: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const userInfo = await this.supabaseAdminRequest(
      'GET',
      `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`
    ).catch(() => ({ status: 404, data: null }));
    const email = String(userInfo.data?.email || '').trim().toLowerCase();

    const filterParts = [`owner_auth_id.eq.${authUserId}`];
    if (email) filterParts.push(`owner_email.ilike.${email}`);
    const tenantsResp = await this.supabaseAdminRequest(
      'GET',
      `/rest/v1/tenants?or=(${encodeURIComponent(filterParts.join(','))})&select=id`
    ).catch(() => ({ status: 500, data: [] }));
    const matchingTenants = Array.isArray(tenantsResp.data) ? tenantsResp.data : [];
    for (const t of matchingTenants) {
      await this.supabaseAdminRequest('PATCH', `/rest/v1/tenants?id=eq.${encodeURIComponent(t.id)}`, {
        subscription_status: 'suspended',
        deleted_at: new Date().toISOString(),
      }).catch(() => {});
      await this.supabaseAdminRequest(
        'PATCH',
        `/rest/v1/tenant_devices?tenant_id=eq.${encodeURIComponent(t.id)}`,
        { is_active: false }
      ).catch(() => {});
    }

    const resp = await this.supabaseAdminRequest(
      'DELETE',
      `/auth/v1/admin/users/${encodeURIComponent(authUserId)}`
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.msg || resp.data?.message || 'فشل حذف حساب Auth');
    }
    return { ok: true };
  }

  async addAdminUser(email: string, role: 'super_admin' | 'support' = 'super_admin'): Promise<AdminUserRecord> {
    this.assertAuthenticated();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('يرجى إدخال بريد إلكتروني صحيح.');
    }
    const resp = await this.supabaseAdminRequest(
      'POST',
      '/rest/v1/admin_users?on_conflict=email',
      [{ email: cleanEmail, role }],
      { Prefer: 'resolution=merge-duplicates,return=representation' }
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.message || 'فشل إضافة مسؤول المنصة');
    }
    return (Array.isArray(resp.data) ? resp.data[0] : resp.data) as AdminUserRecord;
  }

  async removeAdminUser(email: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest(
      'DELETE',
      `/rest/v1/admin_users?email=eq.${encodeURIComponent(email.trim().toLowerCase())}`
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.message || 'فشل إزالة مسؤول المنصة');
    }
    return { ok: true };
  }

  // ============================================================================
  // 6. سياسات وإعدادات المنصة العامة (Platform Settings)
  // ============================================================================
  async upsertPlatformSettings(
    entries: Array<{ key: string; value: unknown }>
  ): Promise<AdminPlatformSettingRecord[]> {
    this.assertAuthenticated();
    const rows = entries
      .filter((e) => e.key && e.key.trim())
      .map((e) => ({ key: e.key.trim(), value: e.value }));

    if (rows.length === 0) {
      throw new Error('لا توجد إعدادات صالحة للحفظ.');
    }

    const resp = await this.supabaseAdminRequest(
      'POST',
      '/rest/v1/platform_settings?on_conflict=key',
      rows,
      { Prefer: 'resolution=merge-duplicates,return=representation' }
    );
    if (resp.status >= 400) {
      throw new Error(resp.data?.message || 'فشل حفظ إعدادات المنصة العامة');
    }
    return Array.isArray(resp.data) ? (resp.data as AdminPlatformSettingRecord[]) : [];
  }

  async deletePlatformSetting(key: string): Promise<{ ok: boolean }> {
    this.assertAuthenticated();
    const resp = await this.supabaseAdminRequest(
      'DELETE',
      `/rest/v1/platform_settings?key=eq.${encodeURIComponent(key.trim())}`
    );
    if (resp.status >= 400) throw new Error(resp.data?.message || 'فشل حذف الإعداد');
    return { ok: true };
  }

  // ============================================================================
  // 7. التحكم الكامل بالماكينة المحلية وقاعدة البيانات المعزولة (Local Engine)
  // ============================================================================
  getLocalMachineOverview(): LocalMachineOverview {
    this.assertAuthenticated();
    const baseDataDir = getBaseDataDirectory();
    const activeDbPath = getDefaultDatabasePath();
    const reg = readActiveTenantRegistry();
    const storesDir = path.join(baseDataDir, 'stores');

    const localDatabases: LocalStoreDatabaseInfo[] = [];
    const scanFile = (fullPath: string) => {
      try {
        const stat = fs.statSync(fullPath);
        const fileName = path.basename(fullPath);
        const match = fileName.match(/^systemat_(.+)\.db$/);
        const tenantId = match && match[1] !== 'uninitialized' ? match[1] : null;
        localDatabases.push({
          fileName,
          fullPath,
          tenantId,
          sizeBytes: stat.size,
          modifiedAt: stat.mtime.toISOString(),
          isActive: path.resolve(fullPath) === path.resolve(activeDbPath),
        });
      } catch {
        // ignore unreadable file
      }
    };

    const legacyDb = path.join(baseDataDir, 'systemat.db');
    if (fs.existsSync(legacyDb)) scanFile(legacyDb);
    if (fs.existsSync(storesDir)) {
      for (const f of fs.readdirSync(storesDir)) {
        if (f.endsWith('.db')) {
          scanFile(path.join(storesDir, f));
        }
      }
    }

    let localUsers: LocalMachineOverview['localUsers'] = [];
    const localSettings: Record<string, string> = {};
    let syncPendingCount = 0;
    let syncFailedCount = 0;

    try {
      const db = getDatabase();
      localUsers = db
        .prepare(
          'SELECT id, username, display_name, role, is_active, locked_until, last_login FROM users ORDER BY id ASC'
        )
        .all() as LocalMachineOverview['localUsers'];

      const settingsRows = db.prepare('SELECT key, value FROM settings ORDER BY key ASC').all() as Array<{
        key: string;
        value: string;
      }>;
      for (const row of settingsRows) {
        localSettings[row.key] = row.value;
      }

      const syncSnap = syncEngineService.getStatus();
      syncPendingCount = syncSnap.pendingCount;
      syncFailedCount = syncSnap.failedCount;
    } catch {
      // ignore if DB not initialized
    }

    return {
      appVersion: '3.0.0',
      platform: `${os.platform()} (${os.arch()})`,
      hostname: os.hostname(),
      baseDataDir,
      activeDbPath,
      activeTenantId: reg?.activeTenantId || null,
      isUnlinked: Boolean(reg?.unlinked),
      localDatabases,
      localUsers,
      localSettings,
      syncPendingCount,
      syncFailedCount,
      envStatus: this.getEnvInfo(),
    };
  }

  updateLocalSetting(key: string, value: string): { ok: boolean } {
    this.assertAuthenticated();
    const cleanKey = key.trim();
    if (!cleanKey) throw new Error('مفتاح الإعداد مطلوب');
    const db = getDatabase();
    db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(cleanKey, String(value ?? ''));
    return { ok: true };
  }

  updateLocalUser(
    userId: number,
    opts: { password?: string; pin?: string; is_active?: boolean; unlock?: boolean }
  ): { ok: boolean } {
    this.assertAuthenticated();
    const db = getDatabase();

    if (opts.password && opts.password.trim().length >= 4) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(opts.password.trim()),
        userId
      );
    }
    if (opts.pin && /^\d{4}$/.test(opts.pin.trim())) {
      db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(
        hashPin(opts.pin.trim()),
        userId
      );
    }
    if (opts.is_active !== undefined) {
      db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(opts.is_active ? 1 : 0, userId);
    }
    if (opts.unlock) {
      db.prepare('UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ?').run(userId);
    }
    return { ok: true };
  }

  async runLocalMaintenance(action: 'backup' | 'integrity' | 'sync_now' | 'sync_full_pull'): Promise<{
    ok: boolean;
    message: string;
    details?: unknown;
  }> {
    this.assertAuthenticated();
    if (action === 'backup') {
      const info = await backupService.createBackup();
      return {
        ok: true,
        message: `تم إنشاء نسخة احتياطية محلية بنجاح: ${path.basename(info.filePath)}`,
        details: info,
      };
    }
    if (action === 'integrity') {
      const res = backupService.verifyIntegrity();
      return {
        ok: res.ok,
        message: res.ok
          ? 'فحص سلامة قاعدة البيانات SQLite سليم 100% (OK)'
          : `تنبيه: تم رصد ملاحظات في فحص السلامة: ${res.details}`,
        details: res,
      };
    }
    if (action === 'sync_now') {
      const r = await syncEngineService.syncNow();
      return {
        ok: r.success,
        message: r.success
          ? `تمت المزامنة: رفع ${r.pushedCount} وسحب ${r.pulledCount} سجل`
          : r.error || 'تعذر المزامنة',
        details: r,
      };
    }
    const r = await syncEngineService.syncNow({ fullPull: true });
    return {
      ok: r.success,
      message: r.success ? `تم السحب الكامل لـ ${r.pulledCount} سجل بنجاح` : r.error || 'تعذر السحب الكامل',
      details: r,
    };
  }

  switchLocalDatabase(tenantId: string): { ok: boolean } {
    this.assertAuthenticated();
    switchToTenantDatabase(tenantId);
    return { ok: true };
  }
}

export const superAdminService = new SuperAdminService();
