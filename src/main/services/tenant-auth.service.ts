/**
 * خدمة مصادقة وتسجيل وعزل المتاجر الموحدة لمنصة سيستمات (Systemat Tenant Auth Service)
 * تدير:
 * 1. العزل الفيزيائي التام لقاعدة بيانات كل متجر `stores/systemat_<tenantId>.db` لمنع اختلاط البيانات بين العملاء نهائياً
 * 2. إنشاء حساب متجر جديد (بحساب جوجل، أو البريد وكلمة المرور، أو كود التفعيل / الأوفلاين)
 * 3. تسجيل الدخول السحابي لمتجر قائم وسحب بياناته في قاعدته المعزولة وتعيين المالك الصحيح والـ PIN الجديد
 * 4. توحيد ومزامنة هوية المتجر (الاسم، اللوجو، الهاتف، العنوان، العملة، اللغة، المظهر) بين الواجهة وSQLite وSupabase
 */

import os from 'os';
import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { Session } from '@supabase/supabase-js';
import {
  getDatabase,
  purgeTenantDatabasePermanently,
  switchToTenantDatabase,
  unlinkActiveTenantDatabase,
  wipeOperationalDataInPlace,
} from '../db/connection';
import {
  ensureCloudSession,
  getCloudConfig,
  getSupabaseClient,
  saveCloudSession,
} from '../cloud/supabase-client';
import { signInWithGoogle } from '../cloud/google-oauth.service';
import { cloudLicenseService } from '../cloud/license.service';
import { syncEngineService, SyncEngineService } from '../sync/sync-engine.service';
import { hashPassword, hashPin } from './auth.service';
import { sessionService as globalSessionService, SessionService } from './session.service';
import { auditService as globalAuditService, AuditService } from './audit.service';
import {
  ActivationCodeAuthInput,
  ActivationCodeInspectResult,
  AppLanguage,
  AppTheme,
  BUSINESS_TYPE_DEFINITIONS,
  BusinessType,
  CloudLoginInput,
  GoogleAuthInput,
  GoogleVerifyResult,
  RegisterStoreInput,
  StoreAuthResult,
  SubscriptionStatus,
  TenantAccessCheckResult,
  TenantProfile,
  TenantRevocationReason,
  TenantRevokedEvent,
} from '../../shared/types/systemat.types';
import { normalizeActivationCode } from '../../shared/config/cloud.config';
import { SafeUser, User } from '../../shared/types/users.types';

const TENANT_PROFILE_KEY = 'tenant_profile_json';

type TenantRevokedListener = (event: TenantRevokedEvent) => void;

export class TenantAuthService {
  private db?: Database.Database;
  private syncEngine: SyncEngineService;
  private sessionService: SessionService;
  private auditService: AuditService;
  private verifiedGoogleSession: Session | null = null;
  private revokedListeners = new Set<TenantRevokedListener>();
  private isWipingRevoked = false;

  constructor(
    db?: Database.Database,
    syncEngine?: SyncEngineService,
    session?: SessionService,
    audit?: AuditService
  ) {
    this.db = db;
    this.syncEngine = syncEngine ?? (db ? new SyncEngineService(db) : syncEngineService);
    this.sessionService = session ?? globalSessionService;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  onTenantRevoked(listener: TenantRevokedListener): () => void {
    this.revokedListeners.add(listener);
    return () => {
      this.revokedListeners.delete(listener);
    };
  }

  private emitTenantRevoked(event: TenantRevokedEvent): void {
    for (const listener of this.revokedListeners) {
      try {
        listener(event);
      } catch {
        // ignore listener errors
      }
    }
  }

  /**
   * التنفيذ الفوري لحذف ومسح قاعدة البيانات المحلية وكل الجلسات عند حظر أو حذف الحساب من السوبر أدمن
   */
  async enforceRemoteRevocationAndWipe(
    reason: TenantRevocationReason,
    message?: string
  ): Promise<TenantRevokedEvent> {
    const local = this.getTenantProfile();
    const tenantId = local?.id || this.syncEngine.getTenantId();
    const storeName = local?.store_name || null;
    const defaultMessages: Record<TenantRevocationReason, string> = {
      ACCOUNT_SUSPENDED: 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات. تم حذف البيانات المحلية من هذا الجهاز فوراً.',
      ACCOUNT_BANNED: 'تم حظر حسابك من قبل إدارة سيستمات. تم حذف البيانات المحلية من هذا الجهاز فوراً.',
      ACCOUNT_DELETED: 'تم حذف هذا الحساب نهائياً من قبل إدارة سيستمات. تم مسح البيانات المحلية من هذا الجهاز.',
      DEVICE_REVOKED: 'تم إيقاف وحظر هذا الجهاز من قبل إدارة سيستمات. تم مسح بيانات المتجر من هذا الجهاز.',
    };
    const event: TenantRevokedEvent = {
      reason,
      message: message || defaultMessages[reason],
      tenantId,
      storeName,
      wipedAt: new Date().toISOString(),
    };

    if (this.isWipingRevoked) {
      return event;
    }
    this.isWipingRevoked = true;

    try {
      this.syncEngine.stopBackgroundWorker();
      this.syncEngine.stopRealtimeWatch();
      this.sessionService.clearSession();
      this.verifiedGoogleSession = null;

      const client = getSupabaseClient();
      if (client) {
        await client.auth.signOut().catch(() => {});
      }

      try {
        saveCloudSession(null, this.getDb());
      } catch {
        // ignore
      }

      if (this.db) {
        wipeOperationalDataInPlace(this.db);
      } else {
        purgeTenantDatabasePermanently(tenantId);
      }

      this.emitTenantRevoked(event);
      return event;
    } finally {
      this.isWipingRevoked = false;
    }
  }

  private isNetworkFailure(err: unknown): boolean {
    const msg = String((err as any)?.message || err || '').toLowerCase();
    return (
      msg.includes('fetch failed') ||
      msg.includes('failed to fetch') ||
      msg.includes('network') ||
      msg.includes('enotfound') ||
      msg.includes('etimedout') ||
      msg.includes('econnrefused') ||
      msg.includes('econnreset') ||
      msg.includes('eai_again') ||
      msg.includes('socket') ||
      msg.includes('timeout') ||
      msg.includes('offline')
    );
  }

  /**
   * فحص فوري لحالة الحظر أو الحذف عند التقاط الإنترنت (يعمل حتى لو انتهى التوكن أو لم تُطبّق دالة RPC الجديدة بعد)
   */
  async verifyTenantAccessOnline(): Promise<TenantAccessCheckResult> {
    const local = this.getTenantProfile();
    if (!local || !local.is_cloud_linked) {
      return { allowed: true, offline: true };
    }

    const config = getCloudConfig();
    const client = getSupabaseClient();
    if (!config.isConfigured || !client) {
      return { allowed: true, offline: true };
    }

    const db = this.getDb();
    const machineId = cloudLicenseService.getMachineId();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(local.id);

    // 1. الطبقة الأولى (الأسرع والأقوى): استدعاء systemat_check_tenant_access (تعمل حتى لو انتهت الجلسة أثناء الأوفلاين)
    if (isUuid) {
      try {
        const { data: checkData, error: checkErr } = await client.rpc('systemat_check_tenant_access', {
          p_tenant_id: local.id,
          p_machine_id: machineId,
        });

        if (checkErr) {
          if (this.isNetworkFailure(checkErr)) {
            return { allowed: true, offline: true };
          }
          // إذا لم تكن الدالة مثبتة بعد في Supabase ننتقل للطبقة الثانية تلقائياً
        } else if (checkData && typeof checkData === 'object') {
          if (checkData.action === 'wipe' || checkData.allowed === false) {
            const reason: TenantRevocationReason =
              checkData.reason === 'ACCOUNT_BANNED' ||
              checkData.reason === 'ACCOUNT_DELETED' ||
              checkData.reason === 'DEVICE_REVOKED'
                ? checkData.reason
                : 'ACCOUNT_SUSPENDED';
            const ev = await this.enforceRemoteRevocationAndWipe(reason, checkData.message);
            return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
          }
          if (checkData.allowed === true) {
            const updated: TenantProfile = {
              ...local,
              subscription_status: (checkData.subscription_status as SubscriptionStatus) || local.subscription_status,
              plan_name: checkData.plan_name || local.plan_name,
              subscription_ends_at: checkData.subscription_ends_at ?? local.subscription_ends_at,
              trial_ends_at: checkData.trial_ends_at ?? local.trial_ends_at,
              enabled_modules: Array.isArray(checkData.enabled_modules)
                ? checkData.enabled_modules
                : local.enabled_modules,
              max_devices: Number(checkData.max_devices || local.max_devices || 2),
            };
            this.persistTenantProfile(db, updated);
            return { allowed: true, offline: false };
          }
        }
      } catch (err) {
        if (this.isNetworkFailure(err)) {
          return { allowed: true, offline: true };
        }
      }
    }

    // 2. الطبقة الثانية (تعمل دائماً على السكيما الحالية فوراً حتى قبل تطبيق الترحيل الجديد)
    try {
      const sessionInfo = await ensureCloudSession(db);
      if (sessionInfo.revoked) {
        const ev = await this.enforceRemoteRevocationAndWipe(
          sessionInfo.revokedReason || 'ACCOUNT_BANNED',
          sessionInfo.revokedMessage
        );
        return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
      }

      if (!sessionInfo.client || !sessionInfo.authenticated) {
        return { allowed: true, offline: true };
      }

      // التحقق المباشر من حساب Auth على الخادم (يكتشف الحظر أو الحذف الفوري حتى قبل انتهاء JWT)
      const userCheck = await sessionInfo.client.auth.getUser();
      if (userCheck.error) {
        if (this.isNetworkFailure(userCheck.error)) {
          return { allowed: true, offline: true };
        }
        const errMsg = (userCheck.error.message || '').toLowerCase();
        if (errMsg.includes('banned') || errMsg.includes('user_banned')) {
          const ev = await this.enforceRemoteRevocationAndWipe('ACCOUNT_BANNED');
          return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
        }
        if (
          errMsg.includes('user from sub claim') ||
          errMsg.includes('user_not_found') ||
          errMsg.includes('does not exist')
        ) {
          const ev = await this.enforceRemoteRevocationAndWipe('ACCOUNT_DELETED');
          return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
        }
      }

      // التحقق المباشر من حالة المتجر والجهاز في جدول tenants و tenant_devices
      if (isUuid) {
        const { data: tenantRow, error: tErr } = await sessionInfo.client
          .from('tenants')
          .select('id, subscription_status, deleted_at, plan_name, enabled_modules, subscription_ends_at, trial_ends_at, max_devices')
          .eq('id', local.id)
          .maybeSingle();

        if (tErr) {
          if (this.isNetworkFailure(tErr)) {
            return { allowed: true, offline: true };
          }
        } else {
          if (!tenantRow || tenantRow.deleted_at) {
            const ev = await this.enforceRemoteRevocationAndWipe('ACCOUNT_DELETED');
            return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
          }
          if (tenantRow.subscription_status === 'suspended') {
            const ev = await this.enforceRemoteRevocationAndWipe('ACCOUNT_SUSPENDED');
            return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
          }
        }

        const { data: devRow, error: dErr } = await sessionInfo.client
          .from('tenant_devices')
          .select('is_active')
          .eq('tenant_id', local.id)
          .eq('machine_id', machineId)
          .maybeSingle();

        if (!dErr && devRow && devRow.is_active === false) {
          const ev = await this.enforceRemoteRevocationAndWipe('DEVICE_REVOKED');
          return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
        }
      }

      return { allowed: true, offline: false };
    } catch (err) {
      if (this.isNetworkFailure(err)) {
        return { allowed: true, offline: true };
      }
      return { allowed: true, offline: true };
    }
  }

  /**
   * فتح قاعدة بيانات معزولة ونظيفة للمتجر المستهدف (أو تطهير الاتصال المحقون في الاختبارات إذا كان لمتجر سابق مختلف)
   */
  private activateIsolatedTenantDb(targetTenantId: string): Database.Database {
    this.sessionService.clearSession();

    if (this.db) {
      const currentTenantId = this.syncEngine.getTenantId();
      if (currentTenantId && currentTenantId !== targetTenantId) {
        wipeOperationalDataInPlace(this.db);
      }
      return this.db;
    }

    return switchToTenantDatabase(targetTenantId);
  }

  private toSafeUser(user: User): SafeUser {
    const { password_hash, pin_hash, ...safe } = user;
    return safe;
  }

  private setSetting(db: Database.Database, key: string, value: string): void {
    db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, value);
  }

  private getSettingValue(db: Database.Database, key: string): string | null {
    try {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
      return row?.value ?? null;
    } catch {
      return null;
    }
  }

  private persistTenantProfile(db: Database.Database, profile: TenantProfile): void {
    this.syncEngine.setSyncState(TENANT_PROFILE_KEY, JSON.stringify(profile), db);
    this.syncEngine.setTenantContext(profile.id, profile.business_type);
    this.setSetting(db, 'store_name', profile.store_name);
    this.setSetting(db, 'store_phone', profile.store_phone || '');
    this.setSetting(db, 'store_address', profile.store_address || '');
    if (profile.store_logo !== undefined) {
      this.setSetting(db, 'store_logo', profile.store_logo || '');
      this.setSetting(db, 'receipt_show_logo', profile.store_logo ? '1' : '0');
    }
    this.setSetting(db, 'business_type', profile.business_type);
    this.setSetting(db, 'language', profile.language);
    this.setSetting(db, 'theme', profile.theme);
    this.setSetting(db, 'currency', profile.currency || 'ج.م');
    this.setSetting(db, 'currency_symbol', profile.currency || 'ج.م');
    this.setSetting(db, 'cloud_customer_email', profile.owner_email);
    this.setSetting(db, 'cloud_customer_name', profile.store_name);
    this.setSetting(db, 'cloud_license_id', profile.id);
    if (profile.license_key) this.setSetting(db, 'cloud_license_key', profile.license_key);
    this.setSetting(
      db,
      'cloud_license_status',
      profile.subscription_status === 'suspended' ? 'revoked' : 'active'
    );
    this.setSetting(db, 'cloud_features', (profile.enabled_modules || []).join(','));
    this.setSetting(db, 'system_initialized', '1');
    this.setSetting(db, 'license_activated', '1');
    this.setSetting(db, 'license_activated_at', new Date().toISOString());
  }

  /**
   * تهيئة التصنيفات والترويسات المناسبة لنوع النشاط التجاري المختار مع مسح نصوص القوالب الموروثة
   */
  seedBusinessDefaults(
    db: Database.Database,
    businessType: BusinessType,
    storeName: string
  ): void {
    const now = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (businessType === 'vet_pharmacy') {
      db.prepare(`
        DELETE FROM categories
        WHERE uuid LIKE 'cat-phones-%'
          AND id NOT IN (SELECT DISTINCT category_id FROM products WHERE category_id IS NOT NULL)
      `).run();
      db.prepare(`
        DELETE FROM brands
        WHERE uuid LIKE 'br-%'
          AND id NOT IN (SELECT DISTINCT brand_id FROM products WHERE brand_id IS NOT NULL)
      `).run();

      const vetCategories = [
        ['cat-vet-1', 'أدوية ومضادات حيوية بيطرية'],
        ['cat-vet-2', 'تحصينات ولقاحات بيطرية'],
        ['cat-vet-3', 'فيتامينات ومعادن ومكملات'],
        ['cat-vet-4', 'مضادات طفيليات وديدان'],
        ['cat-vet-5', 'مطهرات ومستلزمات جراحية'],
        ['cat-vet-6', 'أعلاف وإضافات أعلاف'],
        ['cat-vet-7', 'رعاية الحيوانات الأليفة'],
        ['cat-vet-8', 'أدوية دواجن ومزارع'],
        ['cat-vet-9', 'مستلزمات عامة وصيدلانية'],
      ];
      const insCat = db.prepare(
        'INSERT OR IGNORE INTO categories (uuid, name, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)'
      );
      for (const [uuid, name] of vetCategories) {
        insCat.run(uuid, name, now, now);
      }

      this.setSetting(db, 'receipt_header', `${storeName} — صيدلية ووحدة بيطرية`);
      this.setSetting(
        db,
        'receipt_footer',
        'شكراً لتعاملكم معنا • اللقاحات والأمصال المبردة لا تُسترد ولا تُستبدل حفاظاً على سلسلة التبريد'
      );
      this.setSetting(db, 'repair_receipt_header', '');
    } else if (businessType === 'mobile_shop') {
      db.prepare(`
        DELETE FROM categories
        WHERE uuid LIKE 'cat-vet-%'
          AND id NOT IN (SELECT DISTINCT category_id FROM products WHERE category_id IS NOT NULL)
      `).run();

      const mobileCategories = [
        ['cat-phones-01', 'هواتف ذكية (Smartphones)'],
        ['cat-phones-02', 'هواتف مستعملة ومجددة (Used Phones)'],
        ['cat-phones-03', 'شواحن وكابلات شحن (Chargers & Cables)'],
        ['cat-phones-04', 'سماعات وايرلس وسلكية (Headphones & Audio)'],
        ['cat-phones-05', 'جرابات واسكرينات حماية (Cases & Screen Protectors)'],
        ['cat-phones-06', 'باور بانك وبطاريات (Power Banks & Batteries)'],
        ['cat-phones-07', 'قطع غيار وشاشات (Spare Parts & Screens)'],
        ['cat-phones-08', 'ساعات وسوارات ذكية (Smart Watches & Bands)'],
        ['cat-phones-09', 'خدمات الصيانة والورشة (Repairs & Services)'],
        ['cat-phones-10', 'خدمات دفع وشحن محافظ (Electronic Wallets)'],
      ];
      const insCat = db.prepare(
        'INSERT OR IGNORE INTO categories (uuid, name, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)'
      );
      for (const [uuid, name] of mobileCategories) {
        insCat.run(uuid, name, now, now);
      }

      this.setSetting(db, 'receipt_header', `${storeName} — مبيعات وصيانة الهواتف`);
      this.setSetting(db, 'receipt_footer', 'شكراً لتعاملكم معنا • ضمان وجودة في كل جهاز');
      this.setSetting(db, 'repair_receipt_header', `${storeName} — إيصال استلام صيانة`);
    } else {
      db.prepare(`
        DELETE FROM categories
        WHERE (uuid LIKE 'cat-phones-%' OR uuid LIKE 'cat-vet-%')
          AND id NOT IN (SELECT DISTINCT category_id FROM products WHERE category_id IS NOT NULL)
      `).run();
      db.prepare(`
        DELETE FROM brands
        WHERE uuid LIKE 'br-%'
          AND id NOT IN (SELECT DISTINCT brand_id FROM products WHERE brand_id IS NOT NULL)
      `).run();

      const generalCategories = [
        ['cat-gen-1', 'منتجات عامة'],
        ['cat-gen-2', 'مواد غذائية وسلع استهلاكية'],
        ['cat-gen-3', 'عروض وباقات'],
        ['cat-gen-4', 'مستلزمات ومنظفات وعناية'],
      ];
      const insCat = db.prepare(
        'INSERT OR IGNORE INTO categories (uuid, name, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)'
      );
      for (const [uuid, name] of generalCategories) {
        insCat.run(uuid, name, now, now);
      }

      this.setSetting(db, 'receipt_header', storeName);
      this.setSetting(db, 'receipt_footer', 'شكراً لزيارتكم ونسعد بخدمتكم دائماً');
      this.setSetting(db, 'repair_receipt_header', '');
    }
  }

  /**
   * جلب ملف المتجر الحالي المحفوظ محلياً مع قراءة أحدث إعدادات الهوية واللوجو من جدول settings لمنع أي انفصام (Split-Brain)
   */
  getTenantProfile(): TenantProfile | null {
    let baseProfile: TenantProfile | null = null;
    const raw = this.syncEngine.getSyncState(TENANT_PROFILE_KEY);
    if (raw) {
      try {
        baseProfile = JSON.parse(raw) as TenantProfile;
      } catch {
        baseProfile = null;
      }
    }

    try {
      const db = this.getDb();
      const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
      const map: Record<string, string> = {};
      for (const r of rows) map[r.key] = r.value;

      if (baseProfile) {
        // دمج فوري لأحدث القيم من جدول settings لضمان التطابق التام في كل الشاشات
        return {
          ...baseProfile,
          store_name: map.store_name && map.store_name.trim() ? map.store_name.trim() : baseProfile.store_name,
          store_phone: map.store_phone !== undefined ? map.store_phone || null : baseProfile.store_phone,
          store_address: map.store_address !== undefined ? map.store_address || null : baseProfile.store_address,
          store_logo: map.store_logo || baseProfile.store_logo || null,
          currency: map.currency || baseProfile.currency || 'ج.م',
          language: (map.language as AppLanguage) === 'en' ? 'en' : (map.language as AppLanguage) === 'ar' ? 'ar' : baseProfile.language,
          theme: (map.theme as AppTheme) === 'light' ? 'light' : (map.theme as AppTheme) === 'dark' ? 'dark' : baseProfile.theme,
        };
      }

      if (map.system_initialized !== '1') return null;

      const bType = (map.business_type as BusinessType) || 'mobile_shop';
      const def = BUSINESS_TYPE_DEFINITIONS[bType] || BUSINESS_TYPE_DEFINITIONS.mobile_shop;
      const machineId = cloudLicenseService.getMachineId();

      return {
        id: this.syncEngine.getTenantId() || map.cloud_license_id || 'local-tenant',
        store_name: map.store_name || 'سيستمات — Systemat',
        store_phone: map.store_phone || null,
        store_address: map.store_address || null,
        store_logo: map.store_logo || null,
        owner_name: map.cloud_customer_name || 'مدير المتجر',
        owner_email: map.cloud_customer_email || map.google_account || '',
        business_type: bType,
        language: (map.language as AppLanguage) === 'en' ? 'en' : 'ar',
        theme: (map.theme as AppTheme) === 'light' ? 'light' : 'dark',
        currency: map.currency || 'ج.م',
        subscription_status: map.cloud_license_status === 'revoked' ? 'suspended' : 'active',
        plan_name: 'standard',
        trial_ends_at: null,
        subscription_ends_at: map.cloud_updates_until || null,
        license_key: map.cloud_license_key || null,
        enabled_modules: map.cloud_features
          ? map.cloud_features.split(',').map((s) => s.trim()).filter(Boolean)
          : def.defaultModules,
        machine_id: machineId,
        max_devices: 2,
        last_sync_at: this.syncEngine.getSyncState('last_pushed_at'),
        is_cloud_linked: Boolean(this.syncEngine.getTenantId()),
        created_at: map.license_activated_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    } catch {
      return baseProfile;
    }
  }

  private mapCloudTenantToProfile(raw: Record<string, any>, machineId: string): TenantProfile {
    const businessType: BusinessType =
      raw.business_type === 'vet_pharmacy' || raw.business_type === 'general_retail'
        ? raw.business_type
        : 'mobile_shop';
    const def = BUSINESS_TYPE_DEFINITIONS[businessType];

    return {
      id: raw.id,
      store_name: raw.store_name,
      store_phone: raw.store_phone ?? null,
      store_address: raw.store_address ?? null,
      store_logo: raw.store_logo ?? null,
      owner_name: raw.owner_name,
      owner_email: raw.owner_email,
      business_type: businessType,
      language: raw.language === 'en' ? 'en' : 'ar',
      theme: raw.theme === 'light' ? 'light' : 'dark',
      currency: raw.currency || 'ج.م',
      subscription_status: (raw.subscription_status as SubscriptionStatus) || 'trial',
      plan_name: raw.plan_name || 'trial',
      trial_ends_at: raw.trial_ends_at ?? null,
      subscription_ends_at: raw.subscription_ends_at ?? null,
      license_key: raw.license_key ?? null,
      enabled_modules:
        Array.isArray(raw.enabled_modules) && raw.enabled_modules.length > 0
          ? raw.enabled_modules
          : def.defaultModules,
      machine_id: machineId,
      max_devices: Number(raw.max_devices || 2),
      last_sync_at: raw.last_sync_at ?? null,
      is_cloud_linked: true,
      created_at: raw.created_at || new Date().toISOString(),
      updated_at: raw.updated_at || new Date().toISOString(),
    };
  }

  private upsertLocalOwner(
    db: Database.Database,
    params: {
      username: string;
      displayName: string;
      password?: string;
      pin?: string;
    }
  ): SafeUser {
    const cleanUsername = params.username.trim().toLowerCase();

    try {
      db.prepare("DELETE FROM users WHERE username IN ('mohamed_joker', 'test_admin', 'admin', 'mobix_admin')").run();
    } catch {
      // ignore if FK linked
    }

    const existing = db
      .prepare('SELECT * FROM users WHERE LOWER(username) = ?')
      .get(cleanUsername) as User | undefined;

    let userId: number;
    if (existing) {
      const nextPassHash = params.password ? hashPassword(params.password) : existing.password_hash;
      const nextPinHash =
        params.pin && /^\d{4}$/.test(params.pin.trim())
          ? hashPin(params.pin.trim())
          : existing.pin_hash;

      db.prepare(`
        UPDATE users
        SET display_name = ?, password_hash = ?, pin_hash = ?, role = 'owner', is_active = 1,
            failed_login_count = 0, locked_until = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(params.displayName.trim() || existing.display_name, nextPassHash, nextPinHash, existing.id);
      userId = existing.id;
    } else {
      const passwordHash = hashPassword(params.password || crypto.randomBytes(24).toString('hex'));
      const pinHash = params.pin && /^\d{4}$/.test(params.pin.trim()) ? hashPin(params.pin.trim()) : hashPin('1234');
      const res = db
        .prepare(`
          INSERT INTO users (uuid, username, display_name, password_hash, pin_hash, role, is_active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 'owner', 1, datetime('now'), datetime('now'))
        `)
        .run(crypto.randomUUID(), cleanUsername, params.displayName.trim(), passwordHash, pinHash);
      userId = Number(res.lastInsertRowid);
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as User;
    const safeUser = this.toSafeUser(userRow);
    this.sessionService.setCurrentUser(safeUser);
    return safeUser;
  }

  /**
   * تحديد حساب المالك الصحيح بعد استرجاع بيانات المتجر من السحابة وتحديث رمز الـ PIN المحلي المختار
   */
  private resolveAndBindRestoredOwner(
    db: Database.Database,
    tenantProfile: TenantProfile,
    creds: { email: string; password?: string; pin?: string }
  ): SafeUser {
    const expectedUsername =
      creds.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 28) || 'owner';

    const matchedByUsername = db
      .prepare("SELECT * FROM users WHERE LOWER(username) = ? AND is_active = 1 LIMIT 1")
      .get(expectedUsername) as User | undefined;

    const anyPulledOwner =
      matchedByUsername ??
      (db
        .prepare("SELECT * FROM users WHERE role = 'owner' AND is_active = 1 ORDER BY updated_at DESC, id DESC LIMIT 1")
        .get() as User | undefined);

    if (anyPulledOwner) {
      const validPin = creds.pin && /^\d{4}$/.test(creds.pin.trim()) ? creds.pin.trim() : undefined;
      if (validPin || creds.password) {
        const nextPinHash = validPin ? hashPin(validPin) : anyPulledOwner.pin_hash;
        const nextPassHash = creds.password ? hashPassword(creds.password) : anyPulledOwner.password_hash;
        db.prepare(`
          UPDATE users
          SET pin_hash = ?, password_hash = ?, role = 'owner', failed_login_count = 0, locked_until = NULL, updated_at = datetime('now')
          WHERE id = ?
        `).run(nextPinHash, nextPassHash, anyPulledOwner.id);
      }
      const refreshed = db.prepare('SELECT * FROM users WHERE id = ?').get(anyPulledOwner.id) as User;
      const safeUser = this.toSafeUser(refreshed);
      this.sessionService.setCurrentUser(safeUser);
      return safeUser;
    }

    return this.upsertLocalOwner(db, {
      username: expectedUsername,
      displayName: tenantProfile.owner_name,
      password: creds.password,
      pin: creds.pin && /^\d{4}$/.test(creds.pin.trim()) ? creds.pin.trim() : '1234',
    });
  }

  /**
   * 1. تسجيل متجر جديد من داخل التطبيق (بالبريد وكلمة المرور أو الأوفلاين) في قاعدة بيانات معزولة تماماً
   */
  async registerStore(input: RegisterStoreInput): Promise<StoreAuthResult> {
    const email = (input.email || '').trim().toLowerCase();
    const storeName = (input.storeName || '').trim();
    const ownerName = (input.ownerName || '').trim();
    const password = input.password || '';
    const pin = (input.pin || '').trim();
    const businessType: BusinessType =
      input.businessType === 'vet_pharmacy' || input.businessType === 'general_retail'
        ? input.businessType
        : 'mobile_shop';
    const language: AppLanguage = input.language === 'en' ? 'en' : 'ar';
    const theme: AppTheme = input.theme === 'light' ? 'light' : 'dark';
    const currency = (input.currency || 'ج.م').trim() || 'ج.م';

    if (!storeName || storeName.length < 2) {
      return { success: false, error: 'يرجى إدخال اسم المحل أو الصيدلية بشكل صحيح' };
    }
    if (!ownerName || ownerName.length < 2) {
      return { success: false, error: 'يرجى إدخال اسم صاحب المتجر أو المدير' };
    }
    if (!input.offlineOnly && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { success: false, error: 'يرجى إدخال بريد إلكتروني صحيح' };
    }
    if (password.length < 6) {
      return { success: false, error: 'كلمة المرور يجب أن تتكون من 6 أحرف على الأقل' };
    }
    if (!/^\d{4}$/.test(pin)) {
      return { success: false, error: 'رمز PIN السريع يجب أن يتكون من 4 أرقام بالضبط' };
    }

    const derivedUsername =
      (input.username || (email ? email.split('@')[0] : '') || 'owner')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 28) || 'owner';

    const machineId = cloudLicenseService.getMachineId();
    const deviceName = os.hostname() || 'Systemat-PC';
    const config = getCloudConfig();

    let tenantProfile: TenantProfile;
    let offlineMode = false;
    let pendingSessionToSave: Session | null = null;
    let alreadyExistedInCloud = false;

    if (config.isConfigured && !input.offlineOnly) {
      const client = getSupabaseClient();
      if (!client) {
        return { success: false, error: 'تعذر الاتصال بالسحابة حالياً. يرجى التأكد من اتصال الإنترنت أو استخدام الوضع المحلي.' };
      }

      try {
        let authSession = null as Session | null;
        const signUpRes = await client.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: ownerName,
              store_name: storeName,
              business_type: businessType,
            },
          },
        });

        if (signUpRes.error) {
          const msg = signUpRes.error.message || '';
          const lowerMsg = msg.toLowerCase();
          const isRateLimited =
            (signUpRes.error as any).status === 429 ||
            lowerMsg.includes('rate limit') ||
            lowerMsg.includes('over_email_send_rate_limit');

          if (isRateLimited) {
            const retrySignIn = await client.auth.signInWithPassword({ email, password });
            if (!retrySignIn.error && retrySignIn.data.session) {
              authSession = retrySignIn.data.session;
            } else if ((retrySignIn.error?.message || '').toLowerCase().includes('email not confirmed')) {
              return {
                success: false,
                emailConfirmationRequired: true,
                error:
                  'الحساب تم إنشاؤه مسبقاً لكن البريد الإلكتروني لم يتم تأكيده بعد. افتح رسالة التأكيد في بريدك ثم استخدم تبويب "لدي حساب بالفعل".',
              };
            } else {
              return {
                success: false,
                error:
                  'تم تجاوز الحد المسموح لإرسال رسائل التأكيد من السحابة. استخدم التسجيل بحساب جوجل المباشر بدون رسائل تأكيد، أو حاول لاحقاً.',
              };
            }
          } else if (lowerMsg.includes('already registered')) {
            const signInRes = await client.auth.signInWithPassword({ email, password });
            if (signInRes.error || !signInRes.data.session) {
              return {
                success: false,
                error: 'هذا البريد الإلكتروني مسجل بالفعل. يرجى استخدام تبويب "لدي حساب بالفعل" أو إدخال بريد آخر.',
              };
            }
            authSession = signInRes.data.session;
          } else {
            return { success: false, error: `تعذر إنشاء الحساب السحابي: ${msg}` };
          }
        } else {
          authSession = signUpRes.data.session;
          if (!authSession) {
            const fallbackSignIn = await client.auth.signInWithPassword({ email, password });
            if (!fallbackSignIn.error && fallbackSignIn.data.session) {
              authSession = fallbackSignIn.data.session;
            }
          }
          if (!authSession) {
            return {
              success: false,
              emailConfirmationRequired: true,
              error:
                'تم إنشاء الحساب بنجاح، يرجى تأكيد البريد الإلكتروني من رسالتك الواردة ثم تسجيل الدخول (أو استخدم التسجيل الفوري بحساب جوجل).',
            };
          }
        }

        pendingSessionToSave = authSession;

        const { data: regData, error: rpcErr } = await client.rpc('systemat_register_tenant', {
          p_store_name: storeName,
          p_owner_name: ownerName,
          p_business_type: businessType,
          p_store_phone: input.storePhone?.trim() || null,
          p_store_address: input.storeAddress?.trim() || null,
          p_language: language,
          p_theme: theme,
          p_machine_id: machineId,
          p_device_name: deviceName,
        });

        if (rpcErr || !regData || regData.error) {
          const errMsg = regData?.message || rpcErr?.message || 'فشل تسجيل المتجر في قاعدة البيانات السحابية';
          return { success: false, error: errMsg };
        }

        alreadyExistedInCloud = Boolean(regData.already_exists);
        tenantProfile = this.mapCloudTenantToProfile(regData.tenant, machineId);
        tenantProfile.currency = currency;
        if (input.storeLogo) tenantProfile.store_logo = input.storeLogo;
      } catch (err: any) {
        return {
          success: false,
          error: `تعذر إتمام التسجيل السحابي (تأكد من الاتصال بالإنترنت): ${err?.message || err}`,
        };
      }
    } else {
      offlineMode = true;
      const def = BUSINESS_TYPE_DEFINITIONS[businessType];
      const nowIso = new Date().toISOString();
      const trialEnd = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      tenantProfile = {
        id: crypto.randomUUID(),
        store_name: storeName,
        store_phone: input.storePhone?.trim() || null,
        store_address: input.storeAddress?.trim() || null,
        store_logo: input.storeLogo || null,
        owner_name: ownerName,
        owner_email: email || `${derivedUsername}@local.systemat`,
        business_type: businessType,
        language,
        theme,
        currency,
        subscription_status: input.activationCode ? 'active' : 'trial',
        plan_name: input.activationCode ? 'pro' : 'trial',
        trial_ends_at: input.activationCode ? null : trialEnd,
        subscription_ends_at: null,
        license_key: input.activationCode?.trim() || `SYS-LOCAL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        enabled_modules: def.defaultModules,
        machine_id: machineId,
        max_devices: 2,
        last_sync_at: null,
        is_cloud_linked: false,
        created_at: nowIso,
        updated_at: nowIso,
      };
    }

    // عزل فيزيائي فوري: فتح ملف قاعدة بيانات مستقل ونظيف 100% لهذا المتجر وحده!
    const db = this.activateIsolatedTenantDb(tenantProfile.id);
    if (pendingSessionToSave) {
      saveCloudSession(pendingSessionToSave, db);
    }

    // إذا كان البريد مربوطاً بمتجر قائم مسبقاً في السحابة، نسترجع بياناته بدلاً من رفع لقطة فارغة فوقه
    if (alreadyExistedInCloud && tenantProfile.is_cloud_linked) {
      this.persistTenantProfile(db, tenantProfile);
      await this.syncEngine.pullRemoteChanges(true);
      const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
      if (catCount === 0) {
        this.seedBusinessDefaults(db, tenantProfile.business_type, tenantProfile.store_name);
      }
      const restoredUser = this.resolveAndBindRestoredOwner(db, tenantProfile, { email, password, pin });
      return {
        success: true,
        tenant: tenantProfile,
        user: restoredUser,
        restoredExisting: true,
        pendingApproval: tenantProfile.subscription_status === 'pending_approval',
      };
    }

    let safeUser!: SafeUser;
    const initTx = db.transaction(() => {
      this.syncEngine.setSyncState('is_hydrating', '1', db);
      try {
        this.persistTenantProfile(db, tenantProfile);
        this.seedBusinessDefaults(db, tenantProfile.business_type, tenantProfile.store_name);
        safeUser = this.upsertLocalOwner(db, {
          username: derivedUsername,
          displayName: ownerName,
          password,
          pin,
        });
      } finally {
        this.syncEngine.setSyncState('is_hydrating', '0', db);
      }
    });
    initTx();

    this.auditService.log({
      userId: safeUser.id,
      action: 'TENANT_REGISTERED',
      entityType: 'users',
      entityId: safeUser.id,
      details: {
        tenantId: tenantProfile.id,
        storeName: tenantProfile.store_name,
        businessType: tenantProfile.business_type,
        subscriptionStatus: tenantProfile.subscription_status,
      },
    });

    if (tenantProfile.is_cloud_linked) {
      this.syncEngine.enqueueFullLocalSnapshot();
      this.syncEngine.syncNow().catch(() => {
        // تستكمل المزامنة بالخلفية
      });
    }

    return {
      success: true,
      tenant: tenantProfile,
      user: safeUser,
      pendingApproval: tenantProfile.subscription_status === 'pending_approval',
      offlineMode,
    };
  }

  /**
   * 2. تسجيل الدخول السحابي لمتجر موجود مسبقاً في قاعدة بيانات معزولة خاصة به
   */
  async cloudSignInStore(input: CloudLoginInput): Promise<StoreAuthResult> {
    const email = (input.email || '').trim().toLowerCase();
    const password = input.password || '';
    const localPin = (input.localPin || '1234').trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      return { success: false, error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور' };
    }

    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة في هذا التثبيت (.env غير مكتمل)' };
    }

    const client = getSupabaseClient();
    if (!client) {
      return { success: false, error: 'تعذر الاتصال بالسحابة حالياً' };
    }

    const machineId = cloudLicenseService.getMachineId();

    try {
      const { data: authData, error: authErr } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (authErr || !authData.session) {
        const msg = authErr?.message || '';
        if (msg.toLowerCase().includes('invalid login credentials')) {
          return { success: false, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' };
        }
        if (msg.toLowerCase().includes('email not confirmed')) {
          return {
            success: false,
            error: 'لم يتم تأكيد البريد الإلكتروني بعد. افتح رسالة التأكيد في بريدك الوارد ثم أعد المحاولة.',
          };
        }
        return { success: false, error: msg || 'فشل تسجيل الدخول السحابي' };
      }

      const { data: tenantRes, error: rpcErr } = await client.rpc('systemat_get_my_tenant', {
        p_machine_id: machineId,
        p_device_name: os.hostname() || 'Systemat-PC',
        p_platform: `${os.platform()}-${os.arch()}`,
        p_app_version: '3.0.0',
      });

      if (rpcErr || !tenantRes || tenantRes.error) {
        return {
          success: false,
          error: tenantRes?.message || rpcErr?.message || 'لا يوجد متجر مرتبط بهذا الحساب',
        };
      }

      const tenantProfile = this.mapCloudTenantToProfile(tenantRes.tenant, machineId);

      if (tenantProfile.subscription_status === 'suspended') {
        return {
          success: false,
          tenant: tenantProfile,
          error: 'تم إيقاف اشتراك هذا المتجر من قبل الإدارة. يرجى التواصل مع الدعم الفني.',
        };
      }

      // عزل فيزيائي: التبديل إلى قاعدة بيانات هذا المتجر تحديداً قبل الحفظ والسحب!
      const db = this.activateIsolatedTenantDb(tenantProfile.id);
      saveCloudSession(authData.session, db);

      return await this.finalizeRestoredTenant(db, tenantRes.tenant, machineId, {
        email,
        password,
        pin: localPin,
      });
    } catch (err: any) {
      return {
        success: false,
        error: `تعذر الاتصال بالخادم السحابي: ${err?.message || err}`,
      };
    }
  }

  /**
   * 2.أ تأكيد حساب جوجل مسبقاً والتحقق من البريد الموثق قبل إنشاء المتجر
   */
  async verifyGoogleAccount(): Promise<GoogleVerifyResult> {
    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة في هذا التثبيت (.env غير مكتمل)' };
    }
    const client = getSupabaseClient();
    if (!client) {
      return { success: false, error: 'تعذر الاتصال بالسحابة حالياً. يرجى التأكد من اتصال الإنترنت.' };
    }

    const oauth = await signInWithGoogle();
    if (!oauth.success || !oauth.session) {
      return {
        success: false,
        cancelled: oauth.cancelled,
        error: oauth.error || 'تعذر تسجيل الدخول بجوجل',
      };
    }

    const user = oauth.session.user;
    const email = (user?.email || '').trim().toLowerCase();
    const emailVerified = Boolean(
      user?.email_confirmed_at || user?.user_metadata?.email_verified === true
    );
    if (!email || !emailVerified) {
      return {
        success: false,
        error: 'حساب جوجل ده مفيهوش بريد إلكتروني مؤكد. جرّب حساب جوجل تاني.',
      };
    }

    const fullName = String(user?.user_metadata?.full_name || user?.user_metadata?.name || '').trim();
    const avatarUrl = String(user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '').trim() || undefined;

    try {
      const { error: setErr } = await client.auth.setSession({
        access_token: oauth.session.access_token,
        refresh_token: oauth.session.refresh_token,
      });
      if (setErr) {
        return { success: false, error: `تعذر تفعيل الجلسة السحابية: ${setErr.message}` };
      }
      this.verifiedGoogleSession = oauth.session;

      let hasExistingTenant = false;
      let existingStoreName: string | undefined;
      try {
        const machineId = cloudLicenseService.getMachineId();
        const { data: tenantRes, error: getErr } = await client.rpc('systemat_get_my_tenant', {
          p_machine_id: machineId,
          p_device_name: os.hostname() || 'Systemat-PC',
          p_platform: `${os.platform()}-${os.arch()}`,
          p_app_version: '3.0.0',
        });
        if (!getErr && tenantRes && !tenantRes.error && tenantRes.tenant) {
          hasExistingTenant = true;
          existingStoreName = tenantRes.tenant.store_name || undefined;
        }
      } catch {
        // ignore check error
      }

      return {
        success: true,
        email,
        fullName,
        avatarUrl,
        emailVerified: true,
        hasExistingTenant,
        existingStoreName,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `تعذر تأكيد حساب جوجل: ${err?.message || err}`,
      };
    }
  }

  /**
   * 2.ب التسجيل أو الدخول بحساب جوجل مع عزل تام لقاعدة البيانات وتعيين كلمة مرور محلية اختيارية للمالك
   */
  async googleAuthStore(input: GoogleAuthInput): Promise<StoreAuthResult> {
    const mode = input.mode === 'login' ? 'login' : 'register';
    const pin = (input.pin || '').trim();
    const storeName = (input.storeName || '').trim();
    const businessType: BusinessType =
      input.businessType === 'vet_pharmacy' || input.businessType === 'general_retail'
        ? input.businessType
        : 'mobile_shop';
    const language: AppLanguage = input.language === 'en' ? 'en' : 'ar';
    const theme: AppTheme = input.theme === 'light' ? 'light' : 'dark';
    const currency = (input.currency || 'ج.م').trim() || 'ج.م';

    if (!/^\d{4}$/.test(pin)) {
      return { success: false, error: 'كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط' };
    }
    if (mode === 'register' && storeName.length < 2) {
      return { success: false, error: 'يرجى إدخال اسم المحل أو الصيدلية بشكل صحيح' };
    }

    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة في هذا التثبيت (.env غير مكتمل)' };
    }
    const client = getSupabaseClient();
    if (!client) {
      return { success: false, error: 'تعذر الاتصال بالسحابة حالياً. يرجى التأكد من اتصال الإنترنت.' };
    }

    let activeSession: Session | null = null;
    if (input.useVerifiedSession && this.verifiedGoogleSession?.access_token) {
      activeSession = this.verifiedGoogleSession;
    } else {
      const oauth = await signInWithGoogle();
      if (!oauth.success || !oauth.session) {
        return { success: false, error: oauth.error || 'تعذر تسجيل الدخول بجوجل' };
      }
      activeSession = oauth.session;
      this.verifiedGoogleSession = oauth.session;
    }

    const user = activeSession.user;
    const email = (user?.email || '').trim().toLowerCase();
    const emailVerified = Boolean(
      user?.email_confirmed_at || user?.user_metadata?.email_verified === true
    );
    if (!email || !emailVerified) {
      return { success: false, error: 'حساب جوجل ده مفيهوش بريد إلكتروني مؤكد. جرّب حساب جوجل تاني.' };
    }

    const machineId = cloudLicenseService.getMachineId();
    const deviceName = os.hostname() || 'Systemat-PC';
    const googleName = String(user?.user_metadata?.full_name || user?.user_metadata?.name || '').trim();
    const ownerName = (input.ownerName || '').trim() || googleName || email.split('@')[0];
    const effectivePassword =
      input.localPassword && input.localPassword.trim().length >= 6
        ? input.localPassword.trim()
        : undefined;

    try {
      const { error: setErr } = await client.auth.setSession({
        access_token: activeSession.access_token,
        refresh_token: activeSession.refresh_token,
      });
      if (setErr) {
        return { success: false, error: `تعذر تفعيل الجلسة السحابية: ${setErr.message}` };
      }

      const { data: tenantRes, error: getErr } = await client.rpc('systemat_get_my_tenant', {
        p_machine_id: machineId,
        p_device_name: deviceName,
        p_platform: `${os.platform()}-${os.arch()}`,
        p_app_version: '3.0.0',
      });

      if (!getErr && tenantRes && !tenantRes.error && tenantRes.tenant) {
        const db = this.activateIsolatedTenantDb(tenantRes.tenant.id);
        saveCloudSession(activeSession, db);
        const result = await this.finalizeRestoredTenant(db, tenantRes.tenant, machineId, {
          email,
          password: effectivePassword,
          pin,
        });
        return { ...result, restoredExisting: true, accountEmail: email };
      }

      if (getErr || (tenantRes?.error && tenantRes.error !== 'TENANT_NOT_FOUND')) {
        return {
          success: false,
          error: tenantRes?.message || getErr?.message || 'تعذر التحقق من حساب المحل في السحابة',
        };
      }

      if (mode === 'login') {
        return {
          success: false,
          accountEmail: email,
          error: `مفيش محل مربوط بحساب جوجل (${email}). اختار "تسجيل محل جديد" عشان تنشئ محلك.`,
        };
      }

      const { data: regData, error: rpcErr } = await client.rpc('systemat_register_tenant', {
        p_store_name: storeName,
        p_owner_name: ownerName,
        p_business_type: businessType,
        p_store_phone: input.storePhone?.trim() || null,
        p_store_address: input.storeAddress?.trim() || null,
        p_language: language,
        p_theme: theme,
        p_machine_id: machineId,
        p_device_name: deviceName,
      });

      if (rpcErr || !regData || regData.error || !regData.tenant) {
        return {
          success: false,
          error: regData?.message || rpcErr?.message || 'فشل تسجيل المتجر في قاعدة البيانات السحابية',
        };
      }

      const tenantProfile = this.mapCloudTenantToProfile(regData.tenant, machineId);
      tenantProfile.currency = currency;
      if (input.storeLogo) tenantProfile.store_logo = input.storeLogo;

      // عزل فيزيائي: فتح قاعدة بيانات جديدة فارغة مخصصة لهذا المتجر وحده!
      const db = this.activateIsolatedTenantDb(tenantProfile.id);
      saveCloudSession(activeSession, db);

      const username =
        email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 28) || 'owner';

      let safeUser!: SafeUser;
      const initTx = db.transaction(() => {
        this.syncEngine.setSyncState('is_hydrating', '1', db);
        try {
          this.persistTenantProfile(db, tenantProfile);
          this.seedBusinessDefaults(db, tenantProfile.business_type, tenantProfile.store_name);
          safeUser = this.upsertLocalOwner(db, {
            username,
            displayName: ownerName,
            password: effectivePassword || crypto.randomBytes(24).toString('hex'),
            pin,
          });
        } finally {
          this.syncEngine.setSyncState('is_hydrating', '0', db);
        }
      });
      initTx();

      this.auditService.log({
        userId: safeUser.id,
        action: 'TENANT_REGISTERED',
        entityType: 'users',
        entityId: safeUser.id,
        details: {
          tenantId: tenantProfile.id,
          storeName: tenantProfile.store_name,
          businessType: tenantProfile.business_type,
          subscriptionStatus: tenantProfile.subscription_status,
          authProvider: 'google',
        },
      });

      this.syncEngine.enqueueFullLocalSnapshot();
      this.syncEngine.syncNow().catch(() => {
        // المزامنة تستكمل تلقائياً بالخلفية
      });

      return {
        success: true,
        tenant: tenantProfile,
        user: safeUser,
        pendingApproval: tenantProfile.subscription_status === 'pending_approval',
        restoredExisting: Boolean(regData.already_exists),
        accountEmail: email,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `تعذر إتمام التسجيل بجوجل (تأكد من الاتصال بالإنترنت): ${err?.message || err}`,
      };
    }
  }

  /**
   * 2.ج فحص صلاحية كود التفعيل أو كود الاشتراك مسبقاً قبل إتمام الإنشاء أو الاسترجاع
   */
  async inspectActivationCode(rawCode: string): Promise<ActivationCodeInspectResult> {
    const code = normalizeActivationCode(rawCode);
    if (code.length < 6) {
      return { success: false, valid: false, error: 'اكتب كود التفعيل بشكل صحيح (مثال: SYS-2026-XXXX-XXXX).' };
    }

    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, valid: false, error: 'الخدمات السحابية غير مهيأة في هذا التثبيت.' };
    }

    // 1. المحاولة عبر خادم API الموحّد إن توفر APP_PUBLIC_URL
    if (config.appPublicUrl) {
      try {
        const res = await fetch(`${config.appPublicUrl}/api/auth/activate-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'inspect', code }),
        });
        const json = (await res.json().catch(() => null)) as ActivationCodeInspectResult | null;
        if (json && typeof json === 'object' && ('valid' in json || 'error' in json)) {
          return json;
        }
      } catch {
        // fallback to Supabase RPC
      }
    }

    // 2. المحاولة المباشرة عبر دالة Supabase RPC الآمنة
    const client = getSupabaseClient();
    if (!client) {
      return { success: false, valid: false, error: 'تعذر الاتصال بالسحابة حالياً. تأكد من الإنترنت.' };
    }

    try {
      const { data, error } = await client.rpc('systemat_inspect_activation_code', { p_code: code });
      if (!error && data && typeof data === 'object') {
        if (data.valid) {
          return {
            success: true,
            valid: true,
            mode: data.mode,
            code: data.code || code,
            business_type: data.business_type ?? null,
            plan_name: data.plan_name,
            duration_days: data.duration_days,
            max_devices: data.max_devices,
            store_name: data.store_name,
            subscription_status: data.subscription_status,
          };
        }
        return {
          success: false,
          valid: false,
          error: data.message || 'كود التفعيل غير صالح أو غير مسجل.',
        };
      }

      // 3. Fallback عبر verify-license Edge Function للمتاجر القائمة
      const verifyUrl = `${config.supabaseUrl.replace(/\/+$/, '')}/functions/v1/verify-license`;
      const edgeRes = await fetch(verifyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.supabaseAnonKey,
          Authorization: `Bearer ${config.supabaseAnonKey}`,
        },
        body: JSON.stringify({
          license_id: code,
          machine_id: cloudLicenseService.getMachineId(),
        }),
      });
      const edgeJson = (await edgeRes.json().catch(() => null)) as any;
      if (edgeRes.ok && edgeJson?.valid) {
        return {
          success: true,
          valid: true,
          mode: 'existing_tenant',
          code: edgeJson.license_key || code,
          store_name: edgeJson.customer_name,
          business_type: edgeJson.business_type || 'mobile_shop',
          subscription_status: edgeJson.subscription_status || 'active',
        };
      }

      return {
        success: false,
        valid: false,
        error: edgeJson?.message || 'كود التفعيل غير مسجل أو غير صحيح.',
      };
    } catch (err: any) {
      return {
        success: false,
        valid: false,
        error: `تعذر التحقق من كود التفعيل (تأكد من الاتصال بالإنترنت): ${err?.message || err}`,
      };
    }
  }

  /**
   * 2.د التسجيل أو الدخول بكود التفعيل الحقيقي مع عزل قاعدة البيانات وتفعيل المزامنة السحابية
   */
  async activateWithCode(input: ActivationCodeAuthInput): Promise<StoreAuthResult> {
    const code = normalizeActivationCode(input.code);
    const pin = (input.pin || '').trim();
    const storeName = (input.storeName || '').trim();
    const ownerName = (input.ownerName || '').trim();
    const businessType: BusinessType =
      input.businessType === 'vet_pharmacy' || input.businessType === 'general_retail'
        ? input.businessType
        : 'mobile_shop';
    const language: AppLanguage = input.language === 'en' ? 'en' : 'ar';
    const theme: AppTheme = input.theme === 'dark' ? 'dark' : 'light';
    const currency = (input.currency || 'ج.م').trim() || 'ج.م';

    if (code.length < 6) {
      return { success: false, error: 'يرجى إدخال كود تفعيل صحيح.' };
    }
    if (!/^\d{4}$/.test(pin)) {
      return { success: false, error: 'كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط.' };
    }

    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة في هذا التثبيت.' };
    }

    const machineId = cloudLicenseService.getMachineId();
    const deviceName = os.hostname() || 'Systemat-PC';
    const platform = `${os.platform()}-${os.arch()}`;
    const client = getSupabaseClient();

    try {
      let apiResult: any = null;
      if (config.appPublicUrl) {
        const res = await fetch(`${config.appPublicUrl}/api/auth/activate-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'activate',
            code,
            storeName,
            ownerName,
            storePhone: input.storePhone?.trim() || undefined,
            storeAddress: input.storeAddress?.trim() || undefined,
            businessType,
            currency,
            language,
            theme,
            machineId,
            deviceName,
            platform,
          }),
        });
        apiResult = await res.json().catch(() => null);
        if (!res.ok || !apiResult?.success) {
          return {
            success: false,
            error: apiResult?.error || 'تعذر تفعيل الكود. تأكد من صحة الكود وحاول مجدداً.',
          };
        }
      } else {
        // Fallback عند التشغيل المحلي بدون سيرفر API: التحقق عبر Edge Function verify-license
        const verifyUrl = `${config.supabaseUrl.replace(/\/+$/, '')}/functions/v1/verify-license`;
        const edgeRes = await fetch(verifyUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: config.supabaseAnonKey,
            Authorization: `Bearer ${config.supabaseAnonKey}`,
          },
          body: JSON.stringify({ license_id: code, machine_id: machineId }),
        });
        const edgeJson = (await edgeRes.json().catch(() => null)) as any;
        if (!edgeRes.ok || !edgeJson?.valid) {
          return {
            success: false,
            error:
              edgeJson?.message ||
              'كود التفعيل يتطلب ربط رابط السيرفر (APP_PUBLIC_URL) أو التأكد من صحة كود الاشتراك.',
          };
        }
        apiResult = {
          success: true,
          mode: 'existing_tenant',
          restoredExisting: true,
          tenant: {
            id: edgeJson.tenant_id || edgeJson.license_id,
            store_name: edgeJson.customer_name || storeName || 'Systemat Store',
            owner_name: ownerName || edgeJson.customer_name || 'مدير المتجر',
            owner_email: edgeJson.customer_email || '',
            business_type: edgeJson.business_type || businessType,
            language,
            theme,
            currency,
            subscription_status: edgeJson.subscription_status || 'active',
            plan_name: 'pro',
            subscription_ends_at: edgeJson.updates_until || null,
            license_key: edgeJson.license_key || code,
            enabled_modules: edgeJson.features || BUSINESS_TYPE_DEFINITIONS[businessType].defaultModules,
            max_devices: 2,
          },
          session: null,
        };
      }

      const rawTenant = apiResult.tenant;
      const tenantProfile = this.mapCloudTenantToProfile(rawTenant, machineId);
      tenantProfile.currency = currency;
      if (input.storeLogo) tenantProfile.store_logo = input.storeLogo;

      const db = this.activateIsolatedTenantDb(tenantProfile.id);

      // تفعيل الجلسة السحابية المُصدرة من الخادم لتمكين المزامنة الفورية المحمية بـ RLS
      if (apiResult.session?.access_token && apiResult.session?.refresh_token) {
        saveCloudSession(apiResult.session, db);
        if (client) {
          await client.auth
            .setSession({
              access_token: apiResult.session.access_token,
              refresh_token: apiResult.session.refresh_token,
            })
            .catch(() => {});
        }
      }

      if (apiResult.mode === 'existing_tenant' || apiResult.restoredExisting) {
        const res = await this.finalizeRestoredTenant(db, rawTenant, machineId, {
          email: tenantProfile.owner_email || `owner@${tenantProfile.id.slice(0, 8)}.systemat`,
          pin,
        });
        return { ...res, restoredExisting: true };
      }

      const derivedUsername =
        (ownerName || 'owner')
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, '')
          .slice(0, 20) || 'owner';

      let safeUser!: SafeUser;
      const initTx = db.transaction(() => {
        this.syncEngine.setSyncState('is_hydrating', '1', db);
        try {
          this.persistTenantProfile(db, tenantProfile);
          this.seedBusinessDefaults(db, tenantProfile.business_type, tenantProfile.store_name);
          safeUser = this.upsertLocalOwner(db, {
            username: derivedUsername,
            displayName: ownerName || tenantProfile.owner_name,
            password: crypto.randomBytes(24).toString('hex'),
            pin,
          });
        } finally {
          this.syncEngine.setSyncState('is_hydrating', '0', db);
        }
      });
      initTx();

      this.auditService.log({
        userId: safeUser.id,
        action: 'TENANT_REGISTERED',
        entityType: 'users',
        entityId: safeUser.id,
        details: {
          tenantId: tenantProfile.id,
          storeName: tenantProfile.store_name,
          businessType: tenantProfile.business_type,
          authProvider: 'activation_code',
        },
      });

      this.syncEngine.enqueueFullLocalSnapshot();
      this.syncEngine.syncNow().catch(() => {});

      return {
        success: true,
        tenant: tenantProfile,
        user: safeUser,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `تعذر إتمام التفعيل بالكود (تأكد من الاتصال بالإنترنت): ${err?.message || err}`,
      };
    }
  }

  private async finalizeRestoredTenant(
    db: Database.Database,
    rawTenant: Record<string, any>,
    machineId: string,
    owner: { email: string; password?: string; pin: string }
  ): Promise<StoreAuthResult> {
    const tenantProfile = this.mapCloudTenantToProfile(rawTenant, machineId);

    if (tenantProfile.subscription_status === 'suspended') {
      return {
        success: false,
        tenant: tenantProfile,
        error: 'تم إيقاف اشتراك هذا المتجر من قبل الإدارة. يرجى التواصل مع الدعم الفني.',
      };
    }

    this.persistTenantProfile(db, tenantProfile);

    const pullRes = await this.syncEngine.pullRemoteChanges(true);
    if (!pullRes.success) {
      console.warn('[TenantAuth] تحذير أثناء سحب البيانات الأولية:', pullRes.error);
    }

    // قراءة أحدث store_logo مسحوب من store_settings إن وجد
    const pulledLogo = this.getSettingValue(db, 'store_logo');
    if (pulledLogo) {
      tenantProfile.store_logo = pulledLogo;
      this.syncEngine.setSyncState(TENANT_PROFILE_KEY, JSON.stringify(tenantProfile), db);
    }

    const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
    if (catCount === 0) {
      this.seedBusinessDefaults(db, tenantProfile.business_type, tenantProfile.store_name);
    }

    const safeUser = this.resolveAndBindRestoredOwner(db, tenantProfile, owner);

    return {
      success: true,
      tenant: tenantProfile,
      user: safeUser,
      pendingApproval: tenantProfile.subscription_status === 'pending_approval',
    };
  }

  /**
   * 3. مزامنة تعديلات الهوية (الاسم، اللوجو، الهاتف، العنوان، العملة، اللغة، المظهر) من شاشة الإعدادات إلى الملف المحلي والسحابة فوراً
   */
  syncBrandingFromSettings(updatesMap: Record<string, string>): TenantProfile | null {
    const db = this.getDb();
    const current = this.getTenantProfile();

    // دائماً ندرج الإعدادات المتغيرة في طابور المزامنة السحابية store_settings
    if (this.syncEngine.getTenantId()) {
      this.syncEngine.enqueueSyncedSettings();
      this.syncEngine.scheduleDebouncedSync(1500);
    }

    if (!current) return null;

    const updated: TenantProfile = {
      ...current,
      store_name:
        updatesMap.store_name !== undefined && updatesMap.store_name.trim()
          ? updatesMap.store_name.trim()
          : current.store_name,
      store_phone:
        updatesMap.store_phone !== undefined ? updatesMap.store_phone.trim() || null : current.store_phone,
      store_address:
        updatesMap.store_address !== undefined ? updatesMap.store_address.trim() || null : current.store_address,
      store_logo:
        updatesMap.store_logo !== undefined ? updatesMap.store_logo || null : current.store_logo,
      currency:
        updatesMap.currency !== undefined && updatesMap.currency.trim()
          ? updatesMap.currency.trim()
          : current.currency,
      language:
        updatesMap.language === 'en' ? 'en' : updatesMap.language === 'ar' ? 'ar' : current.language,
      theme:
        updatesMap.theme === 'light' ? 'light' : updatesMap.theme === 'dark' ? 'dark' : current.theme,
      updated_at: new Date().toISOString(),
    };

    this.syncEngine.setSyncState(TENANT_PROFILE_KEY, JSON.stringify(updated), db);
    if (updatesMap.store_name !== undefined && updatesMap.store_name.trim()) {
      this.setSetting(db, 'cloud_customer_name', updatesMap.store_name.trim());
    }

    // تحديث جدول public.tenants السحابي حتى لا تعود القيم القديمة عند تحديث الجلسة
    if (updated.is_cloud_linked) {
      const cloudPatch: Record<string, any> = {};
      if (updatesMap.store_name !== undefined && updatesMap.store_name.trim()) {
        cloudPatch.store_name = updated.store_name;
      }
      if (updatesMap.store_phone !== undefined) cloudPatch.store_phone = updated.store_phone;
      if (updatesMap.store_address !== undefined) cloudPatch.store_address = updated.store_address;
      if (updatesMap.currency !== undefined && updatesMap.currency.trim()) cloudPatch.currency = updated.currency;
      if (updatesMap.language === 'ar' || updatesMap.language === 'en') cloudPatch.language = updated.language;
      if (updatesMap.theme === 'dark' || updatesMap.theme === 'light') cloudPatch.theme = updated.theme;

      if (Object.keys(cloudPatch).length > 0) {
        ensureCloudSession(db)
          .then(async (s) => {
            if (s.client && s.authenticated) {
              await s.client.from('tenants').update(cloudPatch).eq('id', updated.id);
            }
          })
          .catch(() => {
            // صامت أوفلاين
          });
      }
    }

    return updated;
  }

  /**
   * 4. تحديث حالة الاشتراك والوحدات بالخلفية من Supabase دون دهس تعديلات الهوية المحلية
   *    مع تنفيذ المسح الفوري إذا تبيّن حظر أو حذف الحساب
   */
  async refreshTenantProfileOnline(): Promise<TenantProfile | null> {
    const local = this.getTenantProfile();
    if (!local || !local.is_cloud_linked) return local;

    const access = await this.verifyTenantAccessOnline();
    if (!access.allowed) {
      return null;
    }

    const db = this.getDb();
    const sessionInfo = await ensureCloudSession(db);
    if (sessionInfo.revoked) {
      await this.enforceRemoteRevocationAndWipe(
        sessionInfo.revokedReason || 'ACCOUNT_BANNED',
        sessionInfo.revokedMessage
      );
      return null;
    }
    if (!sessionInfo.client || !sessionInfo.authenticated) {
      return local;
    }

    try {
      // دفع أي تغييرات محلية معلقة أولاً قبل السحب
      await this.syncEngine.pushPendingChanges().catch(() => {});

      const machineId = cloudLicenseService.getMachineId();
      const { data, error } = await sessionInfo.client.rpc('systemat_get_my_tenant', {
        p_machine_id: machineId,
        p_device_name: os.hostname() || 'Systemat-PC',
        p_platform: `${os.platform()}-${os.arch()}`,
        p_app_version: '3.0.0',
      });

      if (data?.error === 'TENANT_SUSPENDED' || data?.tenant?.subscription_status === 'suspended') {
        await this.enforceRemoteRevocationAndWipe('ACCOUNT_SUSPENDED', data?.message);
        return null;
      }
      if (data?.error === 'TENANT_NOT_FOUND') {
        await this.enforceRemoteRevocationAndWipe('ACCOUNT_DELETED', data?.message);
        return null;
      }
      if (data?.error === 'DEVICE_REVOKED') {
        await this.enforceRemoteRevocationAndWipe('DEVICE_REVOKED', data?.message);
        return null;
      }

      if (error || !data || data.error || !data.tenant) {
        return local;
      }

      const cloudMapped = this.mapCloudTenantToProfile(data.tenant, machineId);
      // الحفاظ على الهوية المحلية واللوجو والتفضيلات المحدثة محلياً
      const merged: TenantProfile = {
        ...cloudMapped,
        store_name: local.store_name || cloudMapped.store_name,
        store_phone: local.store_phone ?? cloudMapped.store_phone,
        store_address: local.store_address ?? cloudMapped.store_address,
        store_logo: local.store_logo ?? cloudMapped.store_logo ?? null,
        currency: local.currency || cloudMapped.currency,
        language: local.language,
        theme: local.theme,
      };

      this.persistTenantProfile(db, merged);
      return merged;
    } catch {
      return local;
    }
  }

  /**
   * 5. تحديث تفضيلات اللغة والمظهر محلياً وسحابياً
   */
  async updatePreferences(prefs: {
    language?: AppLanguage;
    theme?: AppTheme;
  }): Promise<{ success: boolean; profile?: TenantProfile | null }> {
    const db = this.getDb();
    const updatesMap: Record<string, string> = {};
    if (prefs.language) {
      this.setSetting(db, 'language', prefs.language);
      updatesMap.language = prefs.language;
    }
    if (prefs.theme) {
      this.setSetting(db, 'theme', prefs.theme);
      updatesMap.theme = prefs.theme;
    }

    const profile = this.syncBrandingFromSettings(updatesMap);
    return { success: true, profile };
  }

  /**
   * 6. تسجيل الخروج من الجلسة السحابية أو فك ربط المتجر للتبديل الآمن لعميل آخر
   */
  async signOutCloudStore(options?: {
    unlinkLocalStore?: boolean;
    forceUnlink?: boolean;
  }): Promise<{ success: boolean; pendingCount?: number; error?: string }> {
    const db = this.getDb();

    if (options?.unlinkLocalStore) {
      // محاولة رفع أي تعديلات معلقة أولاً لحماية بيانات العميل الحالي قبل التبديل
      try {
        await this.syncEngine.pushPendingChanges();
      } catch {
        // ignore offline
      }

      const status = this.syncEngine.getStatus();
      if (status.pendingCount > 0 && !options.forceUnlink) {
        return {
          success: false,
          pendingCount: status.pendingCount,
          error: `يوجد ${status.pendingCount} عملية محلية لم تُرفع للسحابة بعد. قم بالمزامنة أولاً أو أكد التبديل الإجباري (بياناتك ستبقى محفوظة في ملف المتجر على هذا الجهاز).`,
        };
      }
    }

    const client = getSupabaseClient();
    if (client) {
      try {
        await client.auth.signOut();
      } catch {
        // ignore offline signout
      }
    }
    this.verifiedGoogleSession = null;
    saveCloudSession(null, db);

    if (options?.unlinkLocalStore) {
      this.syncEngine.stopBackgroundWorker();
      this.sessionService.clearSession();
      if (this.db) {
        wipeOperationalDataInPlace(this.db);
      } else {
        unlinkActiveTenantDatabase();
      }
    }

    return { success: true };
  }
}

export const tenantAuthService = new TenantAuthService();
