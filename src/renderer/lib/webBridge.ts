/**
 * جسر التشغيل السحابي والمحلي لتطبيق الويب (PWA) والأندرويد (Capacitor APK)
 * يعمل تلقائياً فقط عندما لا تتوفر بيئة Electron المكتبية (`!window.electron`)
 * - يدعم التسجيل والدخول والمزامنة السحابية الحقيقية مع Supabase عبر RPC
 * - يدعم العمل الكامل أوفلاين على الموبايل/المتصفح عبر تخزين معزول لكل متجر في localStorage
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { getBusinessConfig } from '../../shared/modules/business-registry';
import {
  getPublicCloudConfig as getSharedPublicCloudConfig,
  normalizeActivationCode,
} from '../../shared/config/cloud.config';
import {
  ActivationCodeAuthInput,
  ActivationCodeInspectResult,
  BusinessType,
  GoogleAuthInput,
  GoogleVerifyResult,
  RegisterStoreInput,
  StoreAuthResult,
  SyncStatusSnapshot,
  TenantAccessCheckResult,
  TenantProfile,
  TenantRevocationReason,
  TenantRevokedEvent,
} from '../../shared/types/systemat.types';
import { SafeUser } from '../../shared/types/users.types';

const ACTIVE_KEY = 'systemat_web_active_tenant_v1';
const TENANT_PREFIX = 'systemat_web_store_v1_';
const MACHINE_ID_KEY = 'systemat_web_machine_id_v1';
const PENDING_OAUTH_KEY = 'systemat_web_pending_oauth_v1';

interface StoredWebUser extends SafeUser {
  password?: string;
  pin?: string;
}

interface WebOutboxOp {
  op_id: string;
  table_name: string;
  record_uuid: string;
  operation: 'upsert' | 'delete';
  payload: Record<string, any>;
}

interface WebTenantStore {
  tenant: TenantProfile;
  settings: Record<string, string>;
  users: StoredWebUser[];
  currentUserId: number | null;
  categories: string[];
  products: any[];
  promotions: any[];
  customers: any[];
  customerPayments: any[];
  suppliers: any[];
  purchases: any[];
  sales: any[];
  heldSales: any[];
  returns: any[];
  shifts: any[];
  cashMovements: any[];
  repairs: any[];
  walletTransactions: any[];
  usedPhonePurchases: any[];
  serials: any[];
  stockMovements: any[];
  auditLogs: any[];
  backups: Array<{ filePath: string; sizeBytes: number; createdAt: string; snapshot: string }>;
  pendingOps: WebOutboxOp[];
  lastPulledAt: string | null;
  lastSyncedAt: string | null;
  nextIds: Record<string, number>;
}

let cachedSupabase: SupabaseClient | null = null;

function getPublicCloudConfig() {
  return getSharedPublicCloudConfig();
}

function getAuthApiBase(): string {
  const cfg = getPublicCloudConfig();
  if (typeof window !== 'undefined') {
    const isNative = Boolean((window as any).Capacitor?.isNativePlatform?.());
    if (!isNative && (window.location.protocol === 'https:' || window.location.protocol === 'http:')) {
      return window.location.origin;
    }
  }
  return cfg.authApiBase || cfg.appUrl || '';
}

function getWebSupabase(): SupabaseClient | null {
  if (cachedSupabase) return cachedSupabase;
  const cfg = getPublicCloudConfig();
  if (!cfg.url || !cfg.anonKey) return null;
  cachedSupabase = createClient(cfg.url, cfg.anonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return cachedSupabase;
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getWebMachineId(): string {
  try {
    let id = localStorage.getItem(MACHINE_ID_KEY);
    if (!id) {
      id = `mob-${uuid().slice(0, 12)}`;
      localStorage.setItem(MACHINE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'mob-web-device';
  }
}

function getActiveTenantId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

function setActiveTenantId(tenantId: string | null): void {
  try {
    if (tenantId) localStorage.setItem(ACTIVE_KEY, tenantId);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // ignore
  }
}

function readStore(tenantId?: string | null): WebTenantStore | null {
  const id = tenantId ?? getActiveTenantId();
  if (!id) return null;
  try {
    const raw = localStorage.getItem(`${TENANT_PREFIX}${id}`);
    return raw ? (JSON.parse(raw) as WebTenantStore) : null;
  } catch {
    return null;
  }
}

function writeStore(store: WebTenantStore): void {
  try {
    localStorage.setItem(`${TENANT_PREFIX}${store.tenant.id}`, JSON.stringify(store));
  } catch {
    // storage quota ignored gracefully
  }
}

function nextSeqId(store: WebTenantStore, key: string): number {
  const cur = store.nextIds[key] || 1;
  store.nextIds[key] = cur + 1;
  return cur;
}

function toSafeUser(u: StoredWebUser): SafeUser {
  const { password: _p, pin: _pin, ...safe } = u;
  return safe;
}

function buildInitialStore(tenant: TenantProfile, ownerUser: StoredWebUser): WebTenantStore {
  const cfg = getBusinessConfig(tenant.business_type);
  return {
    tenant,
    settings: {
      store_name: tenant.store_name,
      store_phone: tenant.store_phone || '',
      store_address: tenant.store_address || '',
      store_logo: tenant.store_logo || '',
      business_type: tenant.business_type,
      currency: tenant.currency || 'ج.م',
      language: tenant.language || 'ar',
      theme: tenant.theme || 'light',
      tax_rate: '0',
      decimal_places: '2',
      max_cashier_discount: '5',
      allow_zero_stock_sale: '0',
      barcode_scan_increase_qty: '1',
      return_window_days: '14',
      low_stock_threshold: '5',
      receipt_width_mm: '80',
      receipt_copies: '1',
      receipt_show_logo: tenant.store_logo ? '1' : '0',
      warranty_default_days: '30',
    },
    users: [ownerUser],
    currentUserId: ownerUser.id,
    categories: [...cfg.defaultCategories],
    products: [],
    promotions: [],
    customers: [],
    customerPayments: [],
    suppliers: [],
    purchases: [],
    sales: [],
    heldSales: [],
    returns: [],
    shifts: [],
    cashMovements: [],
    repairs: [],
    walletTransactions: [],
    usedPhonePurchases: [],
    serials: [],
    stockMovements: [],
    auditLogs: [],
    backups: [],
    pendingOps: [],
    lastPulledAt: null,
    lastSyncedAt: null,
    nextIds: {
      user: ownerUser.id + 1,
      product: 1,
      variant: 1,
      batch: 1,
      sale: 1,
      saleItem: 1,
      shift: 1,
      movement: 1,
      customer: 1,
      supplier: 1,
      purchase: 1,
      return: 1,
      repair: 1,
      repairPart: 1,
      promotion: 1,
      wallet: 1,
      usedPhone: 1,
      serial: 1,
      audit: 1,
    },
  };
}

function queueOp(
  store: WebTenantStore,
  tableName: string,
  recordUuid: string,
  operation: 'upsert' | 'delete',
  payload: Record<string, any>
) {
  if (!store.tenant.is_cloud_linked) return;
  store.pendingOps.push({
    op_id: uuid(),
    table_name: tableName,
    record_uuid: recordUuid,
    operation,
    payload: { ...payload, tenant_id: store.tenant.id },
  });
}

function pushAudit(store: WebTenantStore, action: string, userId: number, details: any) {
  const actor = store.users.find((u) => u.id === userId);
  store.auditLogs.unshift({
    id: nextSeqId(store, 'audit'),
    userId,
    username: actor?.username || 'owner',
    displayName: actor?.display_name || 'المالك',
    action,
    details,
    createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
  });
  if (store.auditLogs.length > 250) store.auditLogs.length = 250;
}

function mapCloudRecordTenant(raw: any, fallbackBusiness: BusinessType): TenantProfile {
  return {
    id: raw.id,
    store_name: raw.store_name || 'Systemat Store',
    store_phone: raw.store_phone || null,
    store_address: raw.store_address || null,
    store_logo: null,
    owner_name: raw.owner_name || 'Owner',
    owner_email: raw.owner_email || '',
    business_type: (raw.business_type || fallbackBusiness) as BusinessType,
    language: (raw.language === 'en' ? 'en' : 'ar') as 'ar' | 'en',
    theme: (raw.theme === 'dark' ? 'dark' : 'light') as 'light' | 'dark',
    currency: raw.currency || 'ج.م',
    subscription_status: raw.subscription_status || 'trial',
    plan_name: raw.plan_name || 'trial',
    trial_ends_at: raw.trial_ends_at || null,
    subscription_ends_at: raw.subscription_ends_at || null,
    license_key: raw.license_key || null,
    enabled_modules: Array.isArray(raw.enabled_modules) ? raw.enabled_modules : [],
    machine_id: getWebMachineId(),
    max_devices: Number(raw.max_devices || 2),
    last_sync_at: raw.last_sync_at || null,
    is_cloud_linked: true,
    created_at: raw.created_at || new Date().toISOString(),
    updated_at: raw.updated_at || new Date().toISOString(),
  };
}

export function createWebElectronBridge(): Record<string, any> {
  const lockListeners = new Set<(s: { isLocked: boolean }) => void>();
  const syncListeners = new Set<(s: SyncStatusSnapshot) => void>();
  const revokedListeners = new Set<(e: TenantRevokedEvent) => void>();
  let realtimeChannel: any = null;
  let realtimeTenantId: string | null = null;
  let bgInterval: ReturnType<typeof setInterval> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let isWiping = false;

  const isNetworkErr = (err: unknown): boolean => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const msg = String((err as any)?.message || err || '').toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('fetch failed') ||
      msg.includes('network') ||
      msg.includes('offline') ||
      msg.includes('timeout') ||
      msg.includes('aborted')
    );
  };

  const stopWebRealtime = () => {
    if (realtimeChannel) {
      try {
        const sb = getWebSupabase();
        sb?.removeChannel(realtimeChannel);
      } catch {
        // ignore
      }
      realtimeChannel = null;
      realtimeTenantId = null;
    }
  };

  const wipeWebTenantPermanently = async (
    reason: TenantRevocationReason,
    message?: string
  ): Promise<TenantRevokedEvent> => {
    const store = readStore();
    const tenantId = store?.tenant.id || getActiveTenantId();
    const storeName = store?.tenant.store_name || null;
    const defaultMessages: Record<TenantRevocationReason, string> = {
      ACCOUNT_SUSPENDED: 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات. تم حذف البيانات المحلية من هذا الجهاز فوراً.',
      ACCOUNT_BANNED: 'تم حظر حسابك من قبل إدارة سيستمات. تم حذف البيانات المحلية من هذا الجهاز فوراً.',
      ACCOUNT_DELETED: 'تم حذف هذا الحساب نهائياً من قبل إدارة سيستمات. تم مسح البيانات المحلية من هذا الجهاز.',
      DEVICE_REVOKED: 'تم إيقاف وحظر هذا الجهاز من قبل إدارة سيستمات. تم مسح بيانات المتجر من هذا الجهاز.',
    };
    const ev: TenantRevokedEvent = {
      reason,
      message: message || defaultMessages[reason],
      tenantId,
      storeName,
      wipedAt: new Date().toISOString(),
    };

    if (isWiping) return ev;
    isWiping = true;
    try {
      stopWebRealtime();
      if (bgInterval) {
        clearInterval(bgInterval);
        bgInterval = null;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }

      const sb = getWebSupabase();
      if (sb) {
        await sb.auth.signOut().catch(() => {});
      }

      try {
        if (tenantId) localStorage.removeItem(`${TENANT_PREFIX}${tenantId}`);
        // مسح أي متجر مخزن محلياً على هذا المتصفح لنفس الحساب
        localStorage.removeItem(ACTIVE_KEY);
      } catch {
        // ignore
      }

      emitSync();
      revokedListeners.forEach((cb) => {
        try {
          cb(ev);
        } catch {
          // ignore
        }
      });
      return ev;
    } finally {
      isWiping = false;
    }
  };

  const verifyWebTenantAccess = async (): Promise<TenantAccessCheckResult> => {
    const store = readStore();
    if (!store || !store.tenant.is_cloud_linked) {
      return { allowed: true, offline: true };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { allowed: true, offline: true };
    }
    const sb = getWebSupabase();
    if (!sb) return { allowed: true, offline: true };

    const tenantId = store.tenant.id;
    const machineId = getWebMachineId();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId);

    // 1. فحص فوري عبر دالة systemat_check_tenant_access
    if (isUuid) {
      try {
        const { data: chk, error: chkErr } = await sb.rpc('systemat_check_tenant_access', {
          p_tenant_id: tenantId,
          p_machine_id: machineId,
        });
        if (chkErr) {
          if (isNetworkErr(chkErr)) return { allowed: true, offline: true };
        } else if (chk && typeof chk === 'object') {
          if (chk.action === 'wipe' || chk.allowed === false) {
            const reason: TenantRevocationReason =
              chk.reason === 'ACCOUNT_BANNED' ||
              chk.reason === 'ACCOUNT_DELETED' ||
              chk.reason === 'DEVICE_REVOKED'
                ? chk.reason
                : 'ACCOUNT_SUSPENDED';
            const ev = await wipeWebTenantPermanently(reason, chk.message);
            return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
          }
          if (chk.allowed === true) {
            store.tenant.subscription_status = chk.subscription_status || store.tenant.subscription_status;
            if (Array.isArray(chk.enabled_modules)) store.tenant.enabled_modules = chk.enabled_modules;
            writeStore(store);
            return { allowed: true, offline: false };
          }
        }
      } catch (err) {
        if (isNetworkErr(err)) return { allowed: true, offline: true };
      }
    }

    // 2. طبقة فحص احتياطية تعمل على السكيما الحالية مباشرة
    try {
      const userRes = await sb.auth.getUser();
      if (userRes.error) {
        if (isNetworkErr(userRes.error)) return { allowed: true, offline: true };
        const msg = (userRes.error.message || '').toLowerCase();
        if (msg.includes('banned') || msg.includes('user_banned')) {
          const ev = await wipeWebTenantPermanently('ACCOUNT_BANNED');
          return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
        }
        if (msg.includes('user from sub claim') || msg.includes('user_not_found') || msg.includes('does not exist')) {
          const ev = await wipeWebTenantPermanently('ACCOUNT_DELETED');
          return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
        }
      }

      if (userRes.data?.user && isUuid) {
        const { data: tRow, error: tErr } = await sb
          .from('tenants')
          .select('id, subscription_status, deleted_at')
          .eq('id', tenantId)
          .maybeSingle();

        if (!tErr) {
          if (!tRow || tRow.deleted_at) {
            const ev = await wipeWebTenantPermanently('ACCOUNT_DELETED');
            return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
          }
          if (tRow.subscription_status === 'suspended') {
            const ev = await wipeWebTenantPermanently('ACCOUNT_SUSPENDED');
            return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
          }
        }

        const { data: dRow, error: dErr } = await sb
          .from('tenant_devices')
          .select('is_active')
          .eq('tenant_id', tenantId)
          .eq('machine_id', machineId)
          .maybeSingle();

        if (!dErr && dRow && dRow.is_active === false) {
          const ev = await wipeWebTenantPermanently('DEVICE_REVOKED');
          return { allowed: false, wiped: true, reason: ev.reason, message: ev.message };
        }
      }
      return { allowed: true, offline: false };
    } catch (err) {
      if (isNetworkErr(err)) return { allowed: true, offline: true };
      return { allowed: true, offline: true };
    }
  };

  const startWebRealtime = (tenantId?: string | null) => {
    const store = readStore();
    const tid = (tenantId || store?.tenant.id || '').trim();
    if (!tid || !store?.tenant.is_cloud_linked) return;
    if (realtimeChannel && realtimeTenantId === tid) return;
    stopWebRealtime();

    const sb = getWebSupabase();
    if (!sb) return;
    const machineId = getWebMachineId();
    realtimeTenantId = tid;

    try {
      realtimeChannel = sb
        .channel(`systemat-web-live-${tid}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tenants', filter: `id=eq.${tid}` },
          async (payload: any) => {
            const row = payload?.new;
            if (payload?.eventType === 'DELETE' || row?.deleted_at || row?.subscription_status === 'suspended') {
              await wipeWebTenantPermanently(
                payload?.eventType === 'DELETE' || row?.deleted_at ? 'ACCOUNT_DELETED' : 'ACCOUNT_SUSPENDED'
              );
            } else {
              await verifyWebTenantAccess().catch(() => {});
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tenant_devices', filter: `tenant_id=eq.${tid}` },
          async (payload: any) => {
            const row = payload?.new;
            if (row && row.machine_id === machineId && row.is_active === false) {
              await wipeWebTenantPermanently('DEVICE_REVOKED');
            }
          }
        )
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'sync_events', filter: `tenant_id=eq.${tid}` },
          (payload: any) => {
            if (payload?.new?.machine_id && payload.new.machine_id !== machineId) {
              syncWithCloud(false).catch(() => {});
            }
          }
        )
        .subscribe();
    } catch {
      // ignore realtime fallback
    }
  };

  const ensureWebBackgroundSync = () => {
    const store = readStore();
    if (store?.tenant.is_cloud_linked) {
      startWebRealtime(store.tenant.id);
    }
    if (!bgInterval) {
      bgInterval = setInterval(() => {
        const s = readStore();
        if (s?.tenant.is_cloud_linked && (typeof navigator === 'undefined' || navigator.onLine)) {
          startWebRealtime(s.tenant.id);
          syncWithCloud(false).catch(() => {});
        }
      }, 15000);
    }
  };

  const buildSyncSnapshot = (): SyncStatusSnapshot => {
    const store = readStore();
    return {
      state: 'idle',
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      isConfigured: Boolean(getPublicCloudConfig().url && getPublicCloudConfig().anonKey),
      tenantId: store?.tenant.id || null,
      pendingCount: store?.pendingOps.length || 0,
      failedCount: 0,
      lastSyncedAt: store?.lastSyncedAt || null,
      lastPulledAt: store?.lastPulledAt || null,
      lastError: null,
    };
  };

  const emitSync = () => {
    const snap = buildSyncSnapshot();
    syncListeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {
        // ignore
      }
    });
  };

  const saveAndSync = (store: WebTenantStore) => {
    writeStore(store);
    emitSync();
    if (store.tenant.is_cloud_linked && store.pendingOps.length > 0) {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        syncWithCloud(false).catch(() => {});
      }, 1500);
    }
  };

  const pullCloudIntoStore = async (store: WebTenantStore, fullPull = false) => {
    const sb = getWebSupabase();
    if (!sb || !store.tenant.is_cloud_linked) return { success: true, pulledCount: 0 };
    const { data, error } = await sb.rpc('systemat_sync_pull', {
      p_tenant_id: store.tenant.id,
      p_since: fullPull ? '1970-01-01T00:00:00Z' : store.lastPulledAt || '1970-01-01T00:00:00Z',
      p_tables: null,
      p_limit: 400,
    });
    if (data?.error === 'TENANT_SUSPENDED') {
      await wipeWebTenantPermanently('ACCOUNT_SUSPENDED', data.message);
      return { success: false, pulledCount: 0, error: data.message };
    }
    if (data?.error === 'TENANT_NOT_FOUND') {
      await wipeWebTenantPermanently('ACCOUNT_DELETED', data.message);
      return { success: false, pulledCount: 0, error: data.message };
    }
    const tables = (data?.changes || data?.tables) as Record<string, any[]> | undefined;
    if (error || !tables) return { success: false, pulledCount: 0, error: error?.message || data?.message };

    let pulledCount = 0;

    if (Array.isArray(tables.categories) && tables.categories.length > 0) {
      const names = tables.categories.filter((c) => !c.deleted_at).map((c) => c.name);
      store.categories = Array.from(new Set([...store.categories, ...names]));
      pulledCount += tables.categories.length;
    }
    if (Array.isArray(tables.customers) && tables.customers.length > 0) {
      for (const c of tables.customers) {
        pulledCount++;
        if (c.deleted_at) continue;
        const existing = store.customers.find((x) => x.uuid === c.uuid || x.phone === c.phone);
        if (existing) Object.assign(existing, { name: c.name, phone: c.phone, balance: c.balance ?? existing.balance, credit_limit: c.credit_limit ?? existing.credit_limit });
        else store.customers.push({ id: nextSeqId(store, 'customer'), uuid: c.uuid, name: c.name, phone: c.phone || '', balance: c.balance || 0, credit_limit: c.credit_limit || 0, notes: c.notes || '', is_active: 1, created_at: c.created_at || new Date().toISOString() });
      }
    }
    if (Array.isArray(tables.suppliers) && tables.suppliers.length > 0) {
      for (const s of tables.suppliers) {
        pulledCount++;
        if (s.deleted_at) continue;
        const existing = store.suppliers.find((x) => x.uuid === s.uuid);
        if (!existing) store.suppliers.push({ id: nextSeqId(store, 'supplier'), uuid: s.uuid, name: s.name, phone: s.phone || '', balance: s.balance || 0, address: s.address || '' });
      }
    }
    if (Array.isArray(tables.products) && tables.products.length > 0) {
      const catByUuid = new Map<string, string>();
      (tables.categories || []).forEach((c: any) => catByUuid.set(c.uuid, c.name));
      const variantsByProd = new Map<string, any[]>();
      (tables.product_variants || []).forEach((v: any) => {
        const list = variantsByProd.get(v.product_uuid) || [];
        list.push(v);
        variantsByProd.set(v.product_uuid, list);
      });
      const barcodesByVar = new Map<string, string[]>();
      (tables.product_barcodes || []).forEach((b: any) => {
        const list = barcodesByVar.get(b.variant_uuid) || [];
        if (b.barcode) list.push(b.barcode);
        barcodesByVar.set(b.variant_uuid, list);
      });
      const batchesByVar = new Map<string, any[]>();
      (tables.batches || []).forEach((b: any) => {
        const list = batchesByVar.get(b.variant_uuid) || [];
        list.push(b);
        batchesByVar.set(b.variant_uuid, list);
      });

      for (const p of tables.products) {
        pulledCount++;
        if (p.deleted_at) continue;
        const existing = store.products.find((x) => x.uuid === p.uuid);
        const rawVars = variantsByProd.get(p.uuid) || [];
        const mappedVars = rawVars.map((v: any) => {
          const bList = (batchesByVar.get(v.uuid) || []).map((b: any) => ({
            id: nextSeqId(store, 'batch'),
            uuid: b.uuid,
            batch_no: b.batch_no,
            expiry_date: b.expiry_date || null,
            unit_cost: b.unit_cost || 0,
            qty_remaining: b.qty_remaining ?? 0,
          }));
          const codes = barcodesByVar.get(v.uuid) || [];
          const resolvedPrice = v.sale_price ?? v.selling_price ?? 0;
          const resolvedName = v.name || v.variant_name || 'الافتراضي';
          return {
            id: nextSeqId(store, 'variant'),
            uuid: v.uuid,
            name: resolvedName,
            variant_name: resolvedName,
            sale_price: resolvedPrice,
            selling_price: resolvedPrice,
            cost_price: bList[0]?.unit_cost ?? 0,
            min_stock: v.min_stock ?? 5,
            total_stock: bList.reduce((s, b) => s + (b.qty_remaining || 0), 0),
            barcodes: codes,
            primary_barcode: codes[0] || '',
            batches: bList,
          };
        });
        if (!existing) {
          store.products.push({
            id: nextSeqId(store, 'product'),
            uuid: p.uuid,
            name_ar: p.name_ar,
            name_en: p.name_en || null,
            category_name: catByUuid.get(p.category_uuid) || store.categories[0] || 'عام',
            brand_name: null,
            unit: p.unit || 'قطعة',
            is_active: p.is_active === false ? 0 : 1,
            metadata: p.metadata || {},
            variants: mappedVars.length ? mappedVars : [{ id: nextSeqId(store, 'variant'), uuid: uuid(), name: 'الافتراضي', sale_price: 0, cost_price: 0, min_stock: 5, total_stock: 0, barcodes: [], primary_barcode: '', batches: [] }],
          });
        }
      }
    }
    if (Array.isArray(tables.store_settings)) {
      for (const s of tables.store_settings) {
        const k = s.setting_key || s.key;
        const v = s.setting_value ?? s.value;
        if (k && v != null) store.settings[k] = String(v);
      }
    }
    if (Array.isArray(tables.repair_orders) && tables.repair_orders.length > 0) {
      for (const r of tables.repair_orders) {
        pulledCount++;
        if (r.deleted_at) continue;
        const mapped = {
          id: nextSeqId(store, 'repair'),
          uuid: r.uuid,
          repairCode: r.repair_code || `REP-${String(store.repairs.length + 1).padStart(4, '0')}`,
          customerName: r.customer_name || '',
          customerPhone: r.customer_phone || '',
          deviceBrand: r.device_brand || '',
          deviceModel: r.device_model || '',
          deviceColor: r.device_color || '',
          imeiSerial: r.imei_serial || '',
          reportedIssue: r.reported_issue || '',
          diagnosisNotes: r.diagnosis_notes || '',
          status: r.status || 'received',
          estimatedCost: Number(r.estimated_cost || 0),
          partsCost: Number(r.parts_cost || 0),
          laborCost: Number(r.labor_cost || 0),
          totalCost: Number(r.total_cost || 0),
          paidAmount: Number(r.paid_amount || 0),
          remainingAmount: Math.max(0, Number(r.total_cost || 0) - Number(r.paid_amount || 0)),
          warrantyDays: Number(r.warranty_days ?? 30),
          deliveredAt: r.delivered_at || null,
          createdAt: r.created_at || new Date().toISOString(),
          parts: [],
          logs: [],
        };
        const existing = store.repairs.find((x) => (r.uuid && x.uuid === r.uuid) || x.repairCode === mapped.repairCode);
        if (existing) Object.assign(existing, { ...mapped, id: existing.id, parts: existing.parts || [], logs: existing.logs || [] });
        else store.repairs.unshift(mapped);
      }
    }
    if (Array.isArray(tables.wallet_transactions) && tables.wallet_transactions.length > 0) {
      for (const w of tables.wallet_transactions) {
        pulledCount++;
        if (w.deleted_at) continue;
        const existing = store.walletTransactions.find((x) => w.uuid && x.uuid === w.uuid);
        if (!existing) {
          store.walletTransactions.unshift({
            id: nextSeqId(store, 'wallet'),
            uuid: w.uuid,
            wallet_type: w.wallet_type,
            tx_type: w.tx_type,
            customer_phone: w.customer_phone || w.phone_number || '',
            amount: Number(w.amount || 0),
            fee_commission: Number(w.fee_commission || 0),
            notes: w.notes || '',
            created_at: w.created_at || new Date().toISOString(),
          });
        }
      }
    }
    if (Array.isArray(tables.used_phone_purchases) && tables.used_phone_purchases.length > 0) {
      for (const u of tables.used_phone_purchases) {
        pulledCount++;
        if (u.deleted_at) continue;
        const existing = store.usedPhonePurchases.find(
          (x) => (u.uuid && x.uuid === u.uuid) || (u.purchase_code && x.purchase_code === u.purchase_code)
        );
        if (!existing) {
          store.usedPhonePurchases.unshift({
            id: nextSeqId(store, 'usedPhone'),
            uuid: u.uuid,
            purchase_code: u.purchase_code || `USE-${1000 + store.usedPhonePurchases.length + 1}`,
            seller_name: u.seller_name || '',
            seller_phone: u.seller_phone || '',
            seller_national_id: u.seller_national_id || '',
            device_brand: u.device_brand || '',
            device_model: u.device_model || '',
            device_color: u.device_color || '',
            storage_capacity: u.storage_capacity || '',
            imei_1: u.imei_1 || '',
            imei_2: u.imei_2 || null,
            serial_no: u.serial_no || null,
            battery_health: u.battery_health ?? null,
            device_condition: u.device_condition || u.condition_notes || '',
            purchase_price: Number(u.purchase_price || 0),
            suggested_sale_price: Number(u.suggested_sale_price || 0),
            created_at: u.created_at || new Date().toISOString(),
          });
        }
      }
    }
    if (Array.isArray(tables.device_serials) && tables.device_serials.length > 0) {
      const varByUuid = new Map<string, { variant: any; product: any }>();
      for (const p of store.products) {
        for (const v of p.variants || []) {
          if (v.uuid) varByUuid.set(v.uuid, { variant: v, product: p });
        }
      }
      for (const ds of tables.device_serials) {
        pulledCount++;
        if (ds.deleted_at) continue;
        const existing = store.serials.find((x) => (ds.uuid && x.uuid === ds.uuid) || x.imei1 === ds.imei_1);
        const match = ds.variant_uuid ? varByUuid.get(ds.variant_uuid) : undefined;
        if (!existing) {
          store.serials.unshift({
            id: nextSeqId(store, 'serial'),
            uuid: ds.uuid,
            variantId: match?.variant?.id || 0,
            imei1: ds.imei_1,
            imei2: ds.imei_2 || null,
            serialNo: ds.serial_no || null,
            condition: ds.condition || 'new',
            batteryHealth: ds.battery_health ?? null,
            status: ds.status || 'in_stock',
            warrantyMonths: Number(ds.warranty_months ?? 12),
            saleItemId: null,
            notes: ds.notes || null,
            createdAt: ds.created_at || new Date().toISOString(),
            productName: match?.product?.name_ar || 'جهاز',
            variantName: match?.variant?.name || 'الافتراضي',
            salePrice: match?.variant?.sale_price || 0,
          });
        } else {
          existing.status = ds.status || existing.status;
          existing.warrantyMonths = Number(ds.warranty_months ?? existing.warrantyMonths ?? 12);
        }
      }
    }

    store.lastPulledAt = data.server_time || new Date().toISOString();
    writeStore(store);
    emitSync();
    return { success: true, pulledCount };
  };

  const syncWithCloud = async (fullPull = false) => {
    const store = readStore();
    if (!store) return { success: false, pushedCount: 0, pulledCount: 0 };
    const sb = getWebSupabase();
    if (!sb || !store.tenant.is_cloud_linked) {
      return { success: true, pushedCount: 0, pulledCount: 0 };
    }

    // التحقق الفوري من حالة الحظر أو الحذف قبل المزامنة
    const access = await verifyWebTenantAccess();
    if (!access.allowed) {
      return { success: false, pushedCount: 0, pulledCount: 0, error: access.message };
    }

    let pushedCount = 0;
    if (store.pendingOps.length > 0) {
      const batch = store.pendingOps.slice(0, 50);
      const formattedOps = batch.map((op) => ({
        op_id: op.op_id,
        table_name: op.table_name,
        record_uuid: op.record_uuid,
        operation: op.operation,
        payload: op.payload,
        client_updated_at: new Date().toISOString(),
      }));
      const { data: pushData, error } = await sb.rpc('systemat_sync_push', {
        p_tenant_id: store.tenant.id,
        p_machine_id: getWebMachineId(),
        p_ops: formattedOps,
      });
      if (pushData?.error === 'TENANT_SUSPENDED') {
        await wipeWebTenantPermanently('ACCOUNT_SUSPENDED', pushData.message);
        return { success: false, pushedCount: 0, pulledCount: 0, error: pushData.message };
      }
      if (pushData?.error === 'TENANT_NOT_FOUND') {
        await wipeWebTenantPermanently('ACCOUNT_DELETED', pushData.message);
        return { success: false, pushedCount: 0, pulledCount: 0, error: pushData.message };
      }
      if (!error && !pushData?.error) {
        const syncedSet = new Set<string>(Array.isArray(pushData?.synced_op_ids) ? pushData.synced_op_ids : []);
        store.pendingOps =
          syncedSet.size > 0
            ? store.pendingOps.filter((op) => !syncedSet.has(op.op_id))
            : store.pendingOps.slice(batch.length);
        pushedCount = syncedSet.size || batch.length;
        store.lastSyncedAt = pushData?.server_time || new Date().toISOString();
      }
    }
    const pullRes = await pullCloudIntoStore(store, fullPull);
    writeStore(store);
    emitSync();
    return { success: true, pushedCount, pulledCount: pullRes.pulledCount || 0 };
  };

  ensureWebBackgroundSync();

  return {
    isWebBridge: true,

    // =====================================================
    // Tenant Registration, Cloud Login & Session Auth
    // =====================================================
    checkSetupStatus: async () => {
      const store = readStore();
      return { success: true, isSetupCompleted: Boolean(store) };
    },

    getTenantProfile: async () => {
      const store = readStore();
      return store ? { success: true, data: store.tenant } : { success: false, data: null };
    },

    refreshTenantProfile: async () => {
      const store = readStore();
      if (!store) return { success: false };
      const access = await verifyWebTenantAccess();
      if (!access.allowed) {
        return { success: false, error: access.message };
      }
      const sb = getWebSupabase();
      if (sb && store.tenant.is_cloud_linked) {
        const { data } = await sb.rpc('systemat_get_my_tenant', {
          p_machine_id: getWebMachineId(),
          p_device_name: navigator.userAgent.slice(0, 48),
          p_platform: 'mobile-web',
          p_app_version: '3.0.0',
        });
        if (data?.error === 'TENANT_SUSPENDED' || data?.tenant?.subscription_status === 'suspended') {
          await wipeWebTenantPermanently('ACCOUNT_SUSPENDED', data.message);
          return { success: false, error: data.message };
        }
        if (data?.error === 'TENANT_NOT_FOUND') {
          await wipeWebTenantPermanently('ACCOUNT_DELETED', data.message);
          return { success: false, error: data.message };
        }
        if (data?.error === 'DEVICE_REVOKED') {
          await wipeWebTenantPermanently('DEVICE_REVOKED', data.message);
          return { success: false, error: data.message };
        }
        if (data?.tenant) {
          store.tenant = {
            ...mapCloudRecordTenant(data.tenant, store.tenant.business_type),
            store_logo: store.tenant.store_logo,
          };
          saveAndSync(store);
        }
      }
      return { success: true, data: store.tenant };
    },

    updateTenantPreferences: async (prefs: { language?: 'ar' | 'en'; theme?: 'light' | 'dark' }) => {
      const store = readStore();
      if (!store) return { success: false };
      if (prefs.language) {
        store.tenant.language = prefs.language;
        store.settings.language = prefs.language;
      }
      if (prefs.theme) {
        store.tenant.theme = prefs.theme;
        store.settings.theme = prefs.theme;
      }
      saveAndSync(store);
      return { success: true, data: store.tenant };
    },

    registerStore: async (input: RegisterStoreInput) => {
      try {
        const machineId = getWebMachineId();
        let tenantProfile: TenantProfile | null = null;
        let isOffline = Boolean(input.offlineOnly);

        if (!isOffline) {
          const sb = getWebSupabase();
          if (sb) {
            const cleanEmail = input.email.trim().toLowerCase();
            let authRes = await sb.auth.signUp({
              email: cleanEmail,
              password: input.password,
              options: { data: { full_name: input.ownerName } },
            });
            if (authRes.error && /already|exists|registered/i.test(authRes.error.message)) {
              authRes = await sb.auth.signInWithPassword({ email: cleanEmail, password: input.password }) as any;
            }
            if (authRes.error) {
              return { success: false, error: authRes.error.message };
            }
            if (!authRes.data?.session && authRes.data?.user && !authRes.data.user.confirmed_at) {
              return { success: false, emailConfirmationRequired: true, accountEmail: cleanEmail };
            }

            const { data, error } = await sb.rpc('systemat_register_tenant', {
              p_store_name: input.storeName,
              p_owner_name: input.ownerName,
              p_business_type: input.businessType,
              p_store_phone: input.storePhone || null,
              p_store_address: input.storeAddress || null,
              p_language: input.language || 'ar',
              p_theme: input.theme || 'light',
              p_machine_id: machineId,
              p_device_name: 'Mobile / Web Browser',
            });
            if (error || !data?.tenant) {
              return { success: false, error: data?.message || error?.message || 'تعذر إنشاء المتجر السحابي' };
            }
            if (data.tenant.subscription_status === 'suspended') {
              await sb.auth.signOut().catch(() => {});
              return { success: false, error: 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات.' };
            }
            tenantProfile = mapCloudRecordTenant(data.tenant, input.businessType);
            tenantProfile.store_logo = input.storeLogo || null;
          } else {
            isOffline = true;
          }
        }

        if (!tenantProfile) {
          const id = `local-${uuid().slice(0, 8)}`;
          const cfg = getBusinessConfig(input.businessType);
          tenantProfile = {
            id,
            store_name: input.storeName,
            store_phone: input.storePhone || null,
            store_address: input.storeAddress || null,
            store_logo: input.storeLogo || null,
            owner_name: input.ownerName,
            owner_email: input.email || 'offline@systemat.local',
            business_type: input.businessType,
            language: input.language || 'ar',
            theme: input.theme || 'light',
            currency: input.currency || 'ج.م',
            subscription_status: 'trial',
            plan_name: 'offline_mobile',
            trial_ends_at: null,
            subscription_ends_at: null,
            license_key: input.activationCode || null,
            enabled_modules: cfg.visibleTabs,
            machine_id: machineId,
            max_devices: 2,
            last_sync_at: null,
            is_cloud_linked: false,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
        }

        const owner: StoredWebUser = {
          id: 1,
          uuid: uuid(),
          username: (input.username || input.email?.split('@')[0] || 'owner').toLowerCase().slice(0, 24),
          display_name: input.ownerName,
          role: 'owner',
          is_active: 1,
          created_at: new Date().toISOString(),
          password: input.password,
          pin: input.pin,
        };

        const store = buildInitialStore(tenantProfile, owner);
        setActiveTenantId(tenantProfile.id);
        saveAndSync(store);
        if (tenantProfile.is_cloud_linked) {
          ensureWebBackgroundSync();
        }
        return { success: true, tenant: tenantProfile, user: toSafeUser(owner), offlineMode: isOffline };
      } catch (err: any) {
        return { success: false, error: err?.message || 'حدث خطأ أثناء تسجيل المتجر' };
      }
    },

    cloudLoginStore: async (input: { email: string; password: string; localPin?: string }) => {
      const sb = getWebSupabase();
      if (!sb) return { success: false, error: 'الاتصال السحابي غير مهيأ' };
      const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
        email: input.email.trim().toLowerCase(),
        password: input.password,
      });
      if (authErr || !authData.user) {
        return { success: false, error: authErr?.message || 'بيانات الدخول غير صحيحة' };
      }
      const { data, error } = await sb.rpc('systemat_get_my_tenant', {
        p_machine_id: getWebMachineId(),
        p_device_name: 'Mobile / Web Browser',
        p_platform: 'mobile-web',
        p_app_version: '3.0.0',
      });
      if (error || data?.error || !data?.tenant) {
        if (data?.error === 'TENANT_SUSPENDED' || data?.tenant?.subscription_status === 'suspended') {
          await sb.auth.signOut().catch(() => {});
          return { success: false, error: data?.message || 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات.' };
        }
        return { success: false, error: data?.message || error?.message || 'لا يوجد متجر مرتبط بهذا الحساب' };
      }
      if (data.tenant.subscription_status === 'suspended') {
        await sb.auth.signOut().catch(() => {});
        return { success: false, error: 'تم حظر وإيقاف هذا الحساب من قبل إدارة سيستمات.' };
      }
      const tenant = mapCloudRecordTenant(data.tenant, data.tenant.business_type || 'mobile_shop');
      const existing = readStore(tenant.id);
      const owner: StoredWebUser = existing?.users[0] || {
        id: 1,
        uuid: uuid(),
        username: input.email.split('@')[0] || 'owner',
        display_name: tenant.owner_name,
        role: 'owner',
        is_active: 1,
        created_at: new Date().toISOString(),
        password: input.password,
        pin: input.localPin || '1234',
      };
      if (input.localPin && /^\d{4}$/.test(input.localPin)) owner.pin = input.localPin;
      const store = existing || buildInitialStore(tenant, owner);
      store.tenant = { ...tenant, store_logo: store.tenant.store_logo };
      store.currentUserId = owner.id;
      setActiveTenantId(tenant.id);
      saveAndSync(store);
      ensureWebBackgroundSync();
      await pullCloudIntoStore(store, true);
      return { success: true, tenant: store.tenant, user: toSafeUser(owner), restoredExisting: true };
    },

    verifyGoogleAccount: async (): Promise<GoogleVerifyResult> => {
      const sb = getWebSupabase();
      if (!sb) {
        return { success: false, error: 'الاتصال السحابي غير مهيأ حالياً.' };
      }

      // 1. إذا كان لدينا بالفعل جلسة Google موثّقة نشطة (بعد العودة من OAuth)، نعيد بياناتها مباشرة
      try {
        const { data: sessionData } = await sb.auth.getSession();
        const activeUser = sessionData?.session?.user;
        if (activeUser?.email) {
          const email = activeUser.email.trim().toLowerCase();
          const fullName = String(
            activeUser.user_metadata?.full_name || activeUser.user_metadata?.name || ''
          ).trim();
          const avatarUrl =
            String(activeUser.user_metadata?.avatar_url || activeUser.user_metadata?.picture || '').trim() ||
            undefined;

          let hasExistingTenant = false;
          let existingStoreName: string | undefined;
          try {
            const { data: tenantRes, error: getErr } = await sb.rpc('systemat_get_my_tenant', {
              p_machine_id: getWebMachineId(),
              p_device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 48) : 'Web',
              p_platform: (window as any).Capacitor?.isNativePlatform?.() ? 'android-capacitor' : 'web-pwa',
              p_app_version: '3.0.0',
            });
            if (!getErr && tenantRes && !tenantRes.error && tenantRes.tenant) {
              hasExistingTenant = true;
              existingStoreName = tenantRes.tenant.store_name || undefined;
            }
          } catch {
            // ignore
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
        }
      } catch {
        // continue to start OAuth redirect
      }

      // 2. بدء تدفق Google OAuth (الأولوية للمسار المباشر باسم Systemat عبر /api/auth/google/start)
      const isNativeAndroid = Boolean((window as any).Capacitor?.isNativePlatform?.());
      const apiBase = getAuthApiBase();
      let startUrl: string | null = null;

      if (apiBase) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 3000);
          const statusRes = await fetch(`${apiBase}/api/auth/google/status`, {
            signal: ctrl.signal,
          }).finally(() => clearTimeout(timer));
          if (statusRes.ok) {
            const statusJson = await statusRes.json().catch(() => null);
            if (statusJson?.brandedOAuthConfigured) {
              const target = new URL(`${apiBase}/api/auth/google/start`);
              target.searchParams.set('platform', isNativeAndroid ? 'android' : 'web');
              if (!isNativeAndroid) {
                target.searchParams.set('returnTo', `${window.location.origin}/auth/callback`);
              }
              startUrl = target.toString();
            }
          }
        } catch {
          // fallback to standard Supabase OAuth
        }
      }

      if (!startUrl) {
        const redirectTo = isNativeAndroid
          ? 'com.systemat.platform://auth/callback'
          : `${window.location.origin}/auth/callback`;
        const { data, error } = await sb.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo,
            skipBrowserRedirect: true,
            queryParams: { prompt: 'select_account' },
          },
        });
        if (error || !data?.url) {
          return {
            success: false,
            error: error?.message || 'تعذر فتح صفحة تسجيل الدخول بحساب Google.',
          };
        }
        startUrl = data.url;
      }

      try {
        sessionStorage.setItem(PENDING_OAUTH_KEY, JSON.stringify({ startedAt: Date.now() }));
      } catch {
        // ignore storage restrictions
      }

      if (isNativeAndroid) {
        const capBrowser = (window as any).Capacitor?.Plugins?.Browser;
        if (capBrowser?.open) {
          await capBrowser.open({ url: startUrl });
        } else {
          window.open(startUrl, '_system');
        }
        return {
          success: false,
          cancelled: true,
          error: 'أكمل اختيار حساب Google في المتصفح المفتوح، وستعود تلقائياً لتطبيق سيستمات.',
        };
      }

      window.location.assign(startUrl);
      return { success: false, cancelled: true };
    },

    consumeWebOAuthCallback: async (overrideUrl?: string): Promise<GoogleVerifyResult | null> => {
      const sb = getWebSupabase();
      if (!sb || typeof window === 'undefined') return null;

      const rawUrl = overrideUrl || window.location.href;
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return null;
      }

      const hashParams = new URLSearchParams(parsed.hash ? parsed.hash.replace(/^#/, '') : '');
      const queryParams = parsed.searchParams;

      const oauthError =
        hashParams.get('error_description') ||
        hashParams.get('error') ||
        queryParams.get('error_description') ||
        queryParams.get('error');

      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      const code = queryParams.get('code');

      if (!oauthError && !accessToken && !code) {
        return null;
      }

      try {
        sessionStorage.removeItem(PENDING_OAUTH_KEY);
      } catch {
        // ignore
      }

      if (oauthError) {
        return { success: false, error: `تعذر تسجيل الدخول بحساب Google: ${oauthError}` };
      }

      try {
        if (accessToken && refreshToken) {
          const { error } = await sb.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) return { success: false, error: error.message };
        } else if (code) {
          const { error } = await sb.auth.exchangeCodeForSession(code);
          if (error) return { success: false, error: error.message };
        }

        // تنظيف التوكنات من شريط العنوان فوراً
        if (!overrideUrl && window.history?.replaceState) {
          window.history.replaceState(null, '', '/login');
        }

        const { data: sessData } = await sb.auth.getSession();
        const user = sessData?.session?.user;
        if (!user?.email) {
          return { success: false, error: 'تعذر قراءة بيانات حساب Google بعد المصادقة.' };
        }

        const email = user.email.trim().toLowerCase();
        const fullName = String(user.user_metadata?.full_name || user.user_metadata?.name || '').trim();
        const avatarUrl =
          String(user.user_metadata?.avatar_url || user.user_metadata?.picture || '').trim() || undefined;

        let hasExistingTenant = false;
        let existingStoreName: string | undefined;
        try {
          const { data: tenantRes, error: getErr } = await sb.rpc('systemat_get_my_tenant', {
            p_machine_id: getWebMachineId(),
            p_device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 48) : 'Web',
            p_platform: (window as any).Capacitor?.isNativePlatform?.() ? 'android-capacitor' : 'web-pwa',
            p_app_version: '3.0.0',
          });
          if (!getErr && tenantRes && !tenantRes.error && tenantRes.tenant) {
            hasExistingTenant = true;
            existingStoreName = tenantRes.tenant.store_name || undefined;
          }
        } catch {
          // ignore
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
        return { success: false, error: err?.message || 'تعذر إتمام تسجيل الدخول بجوجل.' };
      }
    },

    googleAuthStore: async (input: GoogleAuthInput): Promise<StoreAuthResult> => {
      const sb = getWebSupabase();
      if (!sb) return { success: false, error: 'الاتصال السحابي غير مهيأ حالياً.' };

      const pin = (input.pin || '').trim();
      if (!/^\d{4}$/.test(pin)) {
        return { success: false, error: 'كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط.' };
      }

      const { data: sessData } = await sb.auth.getSession();
      const session = sessData?.session;
      if (!session?.user?.email) {
        return { success: false, error: 'يرجى تأكيد حساب Google أولاً ثم المتابعة.' };
      }

      const email = session.user.email.trim().toLowerCase();
      const googleName = String(
        session.user.user_metadata?.full_name || session.user.user_metadata?.name || ''
      ).trim();
      const ownerName = (input.ownerName || '').trim() || googleName || email.split('@')[0];
      const machineId = getWebMachineId();
      const isNativeAndroid = Boolean((window as any).Capacitor?.isNativePlatform?.());
      const deviceName = isNativeAndroid ? 'Systemat Android App' : 'Systemat Web App';
      const platform = isNativeAndroid ? 'android-capacitor' : 'web-pwa';

      try {
        // فحص إذا كان الحساب مربوطاً بمتجر قائم بالفعل
        const { data: existingRes, error: getErr } = await sb.rpc('systemat_get_my_tenant', {
          p_machine_id: machineId,
          p_device_name: deviceName,
          p_platform: platform,
          p_app_version: '3.0.0',
        });

        if (existingRes?.error === 'TENANT_SUSPENDED' || existingRes?.tenant?.subscription_status === 'suspended') {
          await sb.auth.signOut().catch(() => {});
          return { success: false, error: existingRes?.message || 'تم إيقاف اشتراك هذا المتجر من قبل الإدارة.' };
        }

        if (!getErr && existingRes && !existingRes.error && existingRes.tenant) {
          const tenant = mapCloudRecordTenant(
            existingRes.tenant,
            existingRes.tenant.business_type || input.businessType || 'mobile_shop'
          );
          const existingStore = readStore(tenant.id);
          const owner: StoredWebUser = existingStore?.users[0] || {
            id: 1,
            uuid: uuid(),
            username: email.split('@')[0].slice(0, 24) || 'owner',
            display_name: tenant.owner_name || ownerName,
            role: 'owner',
            is_active: 1,
            created_at: new Date().toISOString(),
            pin,
          };
          owner.pin = pin;
          const store = existingStore || buildInitialStore(tenant, owner);
          store.tenant = { ...tenant, store_logo: store.tenant.store_logo || input.storeLogo || null };
          store.currentUserId = owner.id;
          setActiveTenantId(tenant.id);
          saveAndSync(store);
          ensureWebBackgroundSync();
          await pullCloudIntoStore(store, true);
          return {
            success: true,
            tenant: store.tenant,
            user: toSafeUser(owner),
            restoredExisting: true,
            accountEmail: email,
          };
        }

        if (input.mode === 'login') {
          return {
            success: false,
            accountEmail: email,
            error: `لا يوجد متجر مرتبط بحساب (${email}) بعد. أكمل بيانات متجرك لإنشائه الآن.`,
          };
        }

        const storeName = (input.storeName || '').trim();
        if (storeName.length < 2) {
          return { success: false, error: 'يرجى إدخال اسم المحل أو الصيدلية بشكل صحيح.' };
        }

        const businessType: BusinessType =
          input.businessType === 'vet_pharmacy' || input.businessType === 'general_retail'
            ? input.businessType
            : 'mobile_shop';

        const { data: regData, error: regErr } = await sb.rpc('systemat_register_tenant', {
          p_store_name: storeName,
          p_owner_name: ownerName,
          p_business_type: businessType,
          p_store_phone: input.storePhone?.trim() || null,
          p_store_address: input.storeAddress?.trim() || null,
          p_language: input.language || 'ar',
          p_theme: input.theme || 'light',
          p_machine_id: machineId,
          p_device_name: deviceName,
        });

        if (regErr || !regData || regData.error || !regData.tenant) {
          return {
            success: false,
            error: regData?.message || regErr?.message || 'تعذر إنشاء المتجر السحابي حالياً.',
          };
        }

        const tenant = mapCloudRecordTenant(regData.tenant, businessType);
        tenant.currency = input.currency || 'ج.م';
        tenant.store_logo = input.storeLogo || null;

        const owner: StoredWebUser = {
          id: 1,
          uuid: uuid(),
          username: email.split('@')[0].slice(0, 24) || 'owner',
          display_name: ownerName,
          role: 'owner',
          is_active: 1,
          created_at: new Date().toISOString(),
          pin,
        };

        const store = buildInitialStore(tenant, owner);
        setActiveTenantId(tenant.id);
        saveAndSync(store);
        ensureWebBackgroundSync();

        return {
          success: true,
          tenant: store.tenant,
          user: toSafeUser(owner),
          pendingApproval: tenant.subscription_status === 'pending_approval',
          restoredExisting: Boolean(regData.already_exists),
          accountEmail: email,
        };
      } catch (err: any) {
        return { success: false, error: err?.message || 'تعذر إتمام المصادقة بحساب Google.' };
      }
    },

    cancelGoogleAuth: async () => {
      try {
        sessionStorage.removeItem(PENDING_OAUTH_KEY);
      } catch {
        // ignore
      }
      return { success: true };
    },

    inspectActivationCode: async (rawCode: string): Promise<ActivationCodeInspectResult> => {
      const code = normalizeActivationCode(rawCode);
      if (code.length < 6) {
        return { success: false, valid: false, error: 'اكتب كود التفعيل بشكل صحيح (مثال: SYS-2026-XXXX-XXXX).' };
      }

      const apiBase = getAuthApiBase();
      if (apiBase) {
        try {
          const res = await fetch(`${apiBase}/api/auth/activate-code`, {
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

      const sb = getWebSupabase();
      if (!sb) {
        return { success: false, valid: false, error: 'تعذر الاتصال بالسحابة حالياً.' };
      }

      try {
        const { data, error } = await sb.rpc('systemat_inspect_activation_code', { p_code: code });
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
      } catch {
        // fallback below
      }

      return {
        success: false,
        valid: false,
        error: 'تعذر التحقق من كود التفعيل. تأكد من الاتصال بالإنترنت وصحة الكود.',
      };
    },

    activateWithCode: async (input: ActivationCodeAuthInput): Promise<StoreAuthResult> => {
      const code = normalizeActivationCode(input.code);
      const pin = (input.pin || '').trim();
      if (code.length < 6) {
        return { success: false, error: 'يرجى إدخال كود تفعيل صحيح.' };
      }
      if (!/^\d{4}$/.test(pin)) {
        return { success: false, error: 'كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط.' };
      }

      const apiBase = getAuthApiBase();
      if (!apiBase) {
        return { success: false, error: 'رابط خادم التفعيل غير مهيأ.' };
      }

      const isNativeAndroid = Boolean((window as any).Capacitor?.isNativePlatform?.());
      const machineId = getWebMachineId();

      try {
        const res = await fetch(`${apiBase}/api/auth/activate-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'activate',
            code,
            storeName: input.storeName?.trim() || undefined,
            ownerName: input.ownerName?.trim() || undefined,
            storePhone: input.storePhone?.trim() || undefined,
            storeAddress: input.storeAddress?.trim() || undefined,
            businessType: input.businessType,
            currency: input.currency || 'ج.م',
            language: input.language || 'ar',
            theme: input.theme || 'light',
            machineId,
            deviceName: isNativeAndroid ? 'Systemat Android App' : 'Systemat Web App',
            platform: isNativeAndroid ? 'android-capacitor' : 'web-pwa',
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success || !data?.tenant) {
          return {
            success: false,
            error: data?.error || 'فشل التفعيل بالكود. تأكد من صحة الكود وحاول مجدداً.',
          };
        }

        const sb = getWebSupabase();
        if (sb && data.session?.access_token && data.session?.refresh_token) {
          await sb.auth
            .setSession({
              access_token: data.session.access_token,
              refresh_token: data.session.refresh_token,
            })
            .catch(() => {});
        }

        const tenant = mapCloudRecordTenant(
          data.tenant,
          data.tenant.business_type || input.businessType || 'mobile_shop'
        );
        tenant.currency = input.currency || tenant.currency || 'ج.م';
        tenant.store_logo = input.storeLogo || null;

        const existingStore = readStore(tenant.id);
        const owner: StoredWebUser = existingStore?.users[0] || {
          id: 1,
          uuid: uuid(),
          username: 'owner',
          display_name: input.ownerName?.trim() || tenant.owner_name || 'مدير المتجر',
          role: 'owner',
          is_active: 1,
          created_at: new Date().toISOString(),
          pin,
        };
        owner.pin = pin;

        const store = existingStore || buildInitialStore(tenant, owner);
        store.tenant = { ...tenant, store_logo: store.tenant.store_logo || input.storeLogo || null };
        store.currentUserId = owner.id;
        setActiveTenantId(tenant.id);
        saveAndSync(store);
        ensureWebBackgroundSync();

        if (data.mode === 'existing_tenant' || data.restoredExisting) {
          await pullCloudIntoStore(store, true);
        }

        return {
          success: true,
          tenant: store.tenant,
          user: toSafeUser(owner),
          restoredExisting: Boolean(data.restoredExisting),
        };
      } catch (err: any) {
        return {
          success: false,
          error: err?.message || 'تعذر الاتصال بخادم التفعيل. تأكد من الإنترنت وحاول مرة أخرى.',
        };
      }
    },

    unlinkStore: async () => {
      const store = readStore();
      if (store) {
        store.currentUserId = null;
        writeStore(store);
      }
      setActiveTenantId(null);
      return { success: true };
    },

    getLoginUsers: async () => {
      const store = readStore();
      if (!store) return [];
      return store.users
        .filter((u) => u.is_active === 1)
        .map((u) => ({
          id: u.id,
          username: u.username,
          display_name: u.display_name,
          role: u.role,
          has_pin: Boolean(u.pin),
        }));
    },

    loginWithPin: async (pin: string, userId?: number) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const target = userId
        ? store.users.find((u) => u.id === userId && u.is_active === 1)
        : store.users.find((u) => u.pin === pin && u.is_active === 1);
      if (!target || target.pin !== pin) {
        return { success: false, error: 'رمز الـ PIN غير صحيح' };
      }
      store.currentUserId = target.id;
      saveAndSync(store);
      return { success: true, user: toSafeUser(target) };
    },

    login: async (creds: { username?: string; password?: string }) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const u = store.users.find(
        (x) => x.is_active === 1 && x.username.toLowerCase() === (creds.username || '').trim().toLowerCase()
      );
      if (!u || (u.password && u.password !== creds.password)) {
        return { success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' };
      }
      store.currentUserId = u.id;
      saveAndSync(store);
      return { success: true, user: toSafeUser(u) };
    },

    logout: async () => {
      const store = readStore();
      if (store) {
        store.currentUserId = null;
        writeStore(store);
      }
      return { success: true };
    },

    getCurrentUser: async () => {
      const store = readStore();
      if (!store || !store.currentUserId) return { success: false, data: null };
      const u = store.users.find((x) => x.id === store.currentUserId);
      return u ? { success: true, data: toSafeUser(u) } : { success: false, data: null };
    },

    verifyPin: async (pin: string) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === store.currentUserId);
      return { success: Boolean(u && u.pin === pin) };
    },

    requestOverride: async (_perm: string, pin: string) => {
      const store = readStore();
      const mgr = store?.users.find(
        (x) => x.is_active === 1 && (x.role === 'owner' || x.role === 'manager') && x.pin === pin
      );
      return mgr
        ? { success: true, data: { token: uuid(), approver: toSafeUser(mgr) } }
        : { success: false, error: 'رمز PIN المدير غير صحيح' };
    },

    changePassword: async (data: { oldPass: string; newPass: string }) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === store.currentUserId);
      if (!store || !u) return { success: false, error: 'غير مصرح' };
      if (u.password && u.password !== data.oldPass) return { success: false, error: 'كلمة المرور الحالية غير صحيحة' };
      u.password = data.newPass;
      saveAndSync(store);
      return { success: true };
    },

    resetPin: async ({ pin }: { pin: string }) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === store.currentUserId);
      if (!store || !u) return { success: false };
      u.pin = pin;
      saveAndSync(store);
      return { success: true };
    },

    lockScreen: async () => {
      lockListeners.forEach((cb) => cb({ isLocked: true }));
      return { success: true };
    },

    unlockScreen: async (payload: { pin?: string; password?: string; userId?: number }) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === (payload?.userId || store.currentUserId));
      const ok = Boolean(u && ((payload?.pin && u.pin === payload.pin) || (payload?.password && u.password === payload.password)));
      if (ok) lockListeners.forEach((cb) => cb({ isLocked: false }));
      return ok ? { success: true, user: u ? toSafeUser(u) : undefined } : { success: false, error: 'بيانات فك القفل غير صحيحة' };
    },

    reportActivity: () => {},

    onLockStateChanged: (cb: (s: { isLocked: boolean }) => void) => {
      lockListeners.add(cb);
      return () => lockListeners.delete(cb);
    },

    getSyncStatus: async () => ({ success: true, data: buildSyncSnapshot() }),
    syncNow: async () => syncWithCloud(false),
    syncFullPull: async () => syncWithCloud(true),
    verifyTenantAccess: async () => {
      const data = await verifyWebTenantAccess();
      return { success: true, data };
    },
    notifyNetworkOnline: async () => {
      const access = await verifyWebTenantAccess();
      if (!access.allowed) return { success: true, data: { access, synced: false } };
      ensureWebBackgroundSync();
      const syncRes = await syncWithCloud(false);
      return { success: true, data: { access, synced: syncRes.success, syncRes } };
    },
    onSyncStatusChanged: (cb: (s: SyncStatusSnapshot) => void) => {
      syncListeners.add(cb);
      return () => syncListeners.delete(cb);
    },
    onTenantRevoked: (cb: (e: TenantRevokedEvent) => void) => {
      revokedListeners.add(cb);
      return () => revokedListeners.delete(cb);
    },

    // =====================================================
    // Settings & Users
    // =====================================================
    getSettings: async () => {
      const store = readStore();
      return { success: true, data: store?.settings || {} };
    },

    updateSettings: async (updates: Array<{ key: string; value: string }>) => {
      const store = readStore();
      if (!store) return { success: false };
      for (const u of updates) {
        store.settings[u.key] = String(u.value ?? '');
        if (u.key === 'store_name') store.tenant.store_name = u.value;
        if (u.key === 'store_phone') store.tenant.store_phone = u.value;
        if (u.key === 'store_address') store.tenant.store_address = u.value;
        if (u.key === 'store_logo') store.tenant.store_logo = u.value;
        if (u.key === 'currency') store.tenant.currency = u.value;
      }
      saveAndSync(store);
      return { success: true, data: store.settings };
    },

    listUsers: async () => {
      const store = readStore();
      return { success: true, data: (store?.users || []).map(toSafeUser) };
    },

    createUser: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false };
      const u: StoredWebUser = {
        id: nextSeqId(store, 'user'),
        uuid: uuid(),
        username: input.username.trim(),
        display_name: input.display_name.trim(),
        role: input.role || 'cashier',
        is_active: 1,
        created_at: new Date().toISOString(),
        password: input.password,
        pin: input.pin,
      };
      store.users.push(u);
      pushAudit(store, 'USER_CREATE', store.currentUserId || 1, { username: u.username, role: u.role });
      saveAndSync(store);
      return { success: true, data: toSafeUser(u) };
    },

    updateUser: async ({ id, input }: { id: number; input: any }) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === id);
      if (!store || !u) return { success: false };
      Object.assign(u, input);
      saveAndSync(store);
      return { success: true, data: toSafeUser(u) };
    },

    toggleUserActive: async (id: number) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === id);
      if (!store || !u) return { success: false };
      u.is_active = u.is_active === 1 ? 0 : 1;
      saveAndSync(store);
      return { success: true };
    },

    resetUserPassword: async ({ id, newPassword }: { id: number; newPassword: string }) => {
      const store = readStore();
      const u = store?.users.find((x) => x.id === id);
      if (!store || !u) return { success: false };
      u.password = newPassword;
      saveAndSync(store);
      return { success: true };
    },

    unlockUser: async () => ({ success: true }),

    // =====================================================
    // Products, Barcodes & Inventory (FEFO)
    // =====================================================
    generateBarcode: async () => ({
      success: true,
      data: `622${Math.floor(1000000000 + Math.random() * 8999999999)}`,
    }),

    listProducts: async () => {
      const store = readStore();
      return { success: true, data: (store?.products || []).filter((p) => p.is_active !== 0) };
    },

    searchProducts: async (query: string) => {
      const store = readStore();
      const q = (query || '').trim().toLowerCase();
      const list = (store?.products || []).filter((p) => {
        if (p.is_active === 0) return false;
        if (!q) return true;
        return (
          p.name_ar?.toLowerCase().includes(q) ||
          p.name_en?.toLowerCase().includes(q) ||
          p.category_name?.toLowerCase().includes(q) ||
          p.variants?.some((v: any) => v.barcodes?.some((b: string) => b.toLowerCase().includes(q)))
        );
      });
      return { success: true, data: list };
    },

    getProductByBarcode: async (barcode: string) => {
      const store = readStore();
      const code = (barcode || '').trim();
      if (!code || !store) return { success: false, error: 'الصنف غير موجود' };

      const statusAr: Record<string, string> = {
        sold: 'مباع بالفعل',
        in_repair: 'في الصيانة',
        reserved: 'محجوز',
        returned: 'مرتجع / تالف',
      };

      const matchedSerialRow = (store.serials || []).find(
        (s: any) => s.imei1 === code || s.imei2 === code || s.serialNo === code
      );
      if (matchedSerialRow && matchedSerialRow.status !== 'in_stock') {
        return {
          success: false,
          error: `هذا الجهاز (${matchedSerialRow.imei1}) غير متاح للبيع حالياً — الحالة: ${statusAr[matchedSerialRow.status] || matchedSerialRow.status}`,
        };
      }

      for (const p of store.products || []) {
        if (p.is_active === 0) continue;
        for (const v of p.variants || []) {
          if (v.barcodes?.includes(code) || v.primary_barcode === code) {
            const serialPayload =
              matchedSerialRow && matchedSerialRow.variantId === v.id
                ? {
                    id: matchedSerialRow.id,
                    imei1: matchedSerialRow.imei1,
                    imei2: matchedSerialRow.imei2 ?? null,
                    serialNo: matchedSerialRow.serialNo ?? null,
                    warrantyMonths: matchedSerialRow.warrantyMonths ?? 12,
                    condition: matchedSerialRow.condition ?? 'new',
                  }
                : undefined;
            return {
              success: true,
              data: {
                ...v,
                product: p,
                variant: v,
                matched_barcode: code,
                available_stock: v.total_stock ?? 0,
                matched_serial: serialPayload,
              },
            };
          }
        }
      }

      if (matchedSerialRow) {
        for (const p of store.products || []) {
          if (p.is_active === 0) continue;
          const v = (p.variants || []).find((x: any) => x.id === matchedSerialRow.variantId);
          if (v) {
            return {
              success: true,
              data: {
                ...v,
                product: p,
                variant: v,
                matched_barcode: code,
                available_stock: v.total_stock ?? 0,
                matched_serial: {
                  id: matchedSerialRow.id,
                  imei1: matchedSerialRow.imei1,
                  imei2: matchedSerialRow.imei2 ?? null,
                  serialNo: matchedSerialRow.serialNo ?? null,
                  warrantyMonths: matchedSerialRow.warrantyMonths ?? 12,
                  condition: matchedSerialRow.condition ?? 'new',
                },
              },
            };
          }
        }
      }

      return { success: false, error: 'الصنف غير موجود' };
    },

    createProduct: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false };
      const prodUuid = uuid();
      const variants = (input.variants || []).map((v: any) => {
        const varId = nextSeqId(store, 'variant');
        const stock = Number(v.initial_stock ?? v.stock ?? 0);
        const batch = stock > 0 || v.batch_no || v.expiry_date
          ? {
              id: nextSeqId(store, 'batch'),
              uuid: uuid(),
              batch_no: v.batch_no || `B-${Date.now().toString().slice(-5)}`,
              expiry_date: v.expiry_date || null,
              unit_cost: Number(v.cost_price ?? 0),
              qty_remaining: stock,
            }
          : null;
        return {
          id: varId,
          uuid: uuid(),
          name: v.name || 'الافتراضي',
          sale_price: Number(v.sale_price ?? v.selling_price ?? 0),
          selling_price: Number(v.sale_price ?? v.selling_price ?? 0),
          cost_price: Number(v.cost_price ?? 0),
          min_stock: Number(v.min_stock ?? 5),
          total_stock: stock,
          barcodes: v.barcodes || [],
          primary_barcode: v.barcodes?.[0] || '',
          batches: batch ? [batch] : [],
        };
      });
      const product = {
        id: nextSeqId(store, 'product'),
        uuid: prodUuid,
        name_ar: input.name_ar,
        name_en: input.name_en || null,
        category_name: input.category_name || store.categories[0] || 'عام',
        brand_name: input.brand_name || null,
        unit: input.unit || 'قطعة',
        metadata: input.metadata || {},
        is_active: 1,
        variants,
      };
      store.products.unshift(product);
      queueOp(store, 'products', prodUuid, 'upsert', { uuid: prodUuid, name_ar: product.name_ar, name_en: product.name_en, unit: product.unit, is_active: true });
      saveAndSync(store);
      return { success: true, data: product };
    },

    updateProduct: async (id: number, payload: any) => {
      const store = readStore();
      const p = store?.products.find((x) => x.id === id);
      if (!store || !p) return { success: false };
      if (payload.name_ar !== undefined) p.name_ar = payload.name_ar;
      if (payload.name_en !== undefined) p.name_en = payload.name_en;
      if (payload.category_name !== undefined) p.category_name = payload.category_name;
      if (payload.brand_name !== undefined) p.brand_name = payload.brand_name;
      if (payload.unit !== undefined) p.unit = payload.unit;
      if (payload.metadata !== undefined) p.metadata = payload.metadata;
      const v = p.variants?.[0];
      if (v) {
        if (payload.sale_price !== undefined) {
          v.sale_price = payload.sale_price;
          v.selling_price = payload.sale_price;
        }
        if (payload.cost_price !== undefined) v.cost_price = payload.cost_price;
        if (payload.min_stock !== undefined) v.min_stock = payload.min_stock;
        if (payload.barcode) {
          v.barcodes = [payload.barcode];
          v.primary_barcode = payload.barcode;
        }
        if (payload.stock !== undefined) {
          v.total_stock = Number(payload.stock);
          if (v.batches?.[0]) v.batches[0].qty_remaining = Number(payload.stock);
        }
      }
      saveAndSync(store);
      return { success: true, data: p };
    },

    deleteProduct: async (id: number) => {
      const store = readStore();
      const p = store?.products.find((x) => x.id === id);
      if (!store || !p) return { success: false };
      p.is_active = 0;
      saveAndSync(store);
      return { success: true };
    },

    archiveProduct: async (id: number) => {
      const store = readStore();
      const p = store?.products.find((x) => x.id === id);
      if (!store || !p) return { success: false };
      p.is_active = 0;
      saveAndSync(store);
      return { success: true };
    },

    getExpiringBatches: async () => {
      const store = readStore();
      const rows: any[] = [];
      for (const p of store?.products || []) {
        if (p.is_active === 0) continue;
        for (const v of p.variants || []) {
          for (const b of v.batches || []) {
            const daysRemaining = b.expiry_date
              ? Math.ceil((new Date(b.expiry_date).getTime() - Date.now()) / 86400000)
              : 9999;
            rows.push({
              id: b.id,
              batch_id: b.id,
              product_name: p.name_ar,
              variant_name: v.name,
              barcode: v.primary_barcode || v.barcodes?.[0] || '---',
              batch_no: b.batch_no,
              expiry_date: b.expiry_date,
              qty_remaining: b.qty_remaining,
              days_remaining: daysRemaining,
            });
          }
        }
      }
      return { success: true, data: rows };
    },

    getStockMovements: async () => ({ success: true, data: readStore()?.stockMovements || [] }),
    getProductStockCard: async (productId: number) => {
      const store = readStore();
      const p = store?.products.find((x) => x.id === productId);
      return { success: true, data: { product: p, movements: (store?.stockMovements || []).filter((m) => m.productId === productId) } };
    },
    getProductPriceHistory: async () => ({ success: true, data: [] }),

    markExpired: async ({ batchId, qty, note }: { batchId: number; qty: number; note?: string }) => {
      const store = readStore();
      if (!store) return { success: false };
      for (const p of store.products) {
        for (const v of p.variants || []) {
          const b = v.batches?.find((x: any) => x.id === batchId);
          if (b) {
            const ded = Math.min(b.qty_remaining, qty);
            b.qty_remaining -= ded;
            v.total_stock = Math.max(0, (v.total_stock || 0) - ded);
            store.stockMovements.unshift({
              id: nextSeqId(store, 'movement'),
              productId: p.id,
              product_name: p.name_ar,
              type: 'expired',
              qty_change: -ded,
              note: note || 'إهلاك منتهي الصلاحية',
              created_at: new Date().toISOString(),
              actor_name: 'المستخدم',
            });
            saveAndSync(store);
            return { success: true };
          }
        }
      }
      return { success: false };
    },

    listPromotions: async () => ({ success: true, data: readStore()?.promotions || [] }),
    createPromotion: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false };
      const item = { id: nextSeqId(store, 'promotion'), is_active: 1, ...input };
      store.promotions.unshift(item);
      saveAndSync(store);
      return { success: true, data: item };
    },
    deletePromotion: async (id: number) => {
      const store = readStore();
      if (!store) return { success: false };
      store.promotions = store.promotions.filter((x) => x.id !== id);
      saveAndSync(store);
      return { success: true };
    },
    calculatePromotions: async () => ({ success: true, data: { totalDiscount: 0, appliedPromotions: [] } }),

    // =====================================================
    // Customers & Payments
    // =====================================================
    listCustomers: async (filters?: { search?: string }) => {
      const store = readStore();
      const q = (filters?.search || '').toLowerCase();
      const rows = (store?.customers || []).filter(
        (c) => !q || c.name?.toLowerCase().includes(q) || c.phone?.includes(q)
      );
      return { success: true, data: rows };
    },

    createCustomer: async ({ data }: { data: any }) => {
      const store = readStore();
      if (!store) return { success: false };
      const c = {
        id: nextSeqId(store, 'customer'),
        uuid: uuid(),
        name: data.name,
        phone: data.phone || '',
        balance: data.initial_balance || 0,
        credit_limit: data.credit_limit || 0,
        notes: data.notes || '',
        is_active: 1,
        created_at: new Date().toISOString(),
      };
      store.customers.unshift(c);
      queueOp(store, 'customers', c.uuid, 'upsert', c);
      saveAndSync(store);
      return { success: true, data: c };
    },

    updateCustomer: async ({ id, data }: { id: number; data: any }) => {
      const store = readStore();
      const c = store?.customers.find((x) => x.id === id);
      if (!store || !c) return { success: false };
      Object.assign(c, data);
      saveAndSync(store);
      return { success: true, data: c };
    },

    payCustomer: async ({ customerId, amount, paymentMethod, note }: any) => {
      const store = readStore();
      const c = store?.customers.find((x) => x.id === customerId);
      if (!store || !c) return { success: false };
      c.balance = Math.max(0, (c.balance || 0) - amount);
      store.customerPayments.unshift({
        id: uuid(),
        customerId,
        amount,
        paymentMethod,
        note,
        date: new Date().toISOString(),
      });
      const activeShift = store.shifts.find((s) => s.status === 'open');
      if (activeShift && paymentMethod === 'cash') {
        store.cashMovements.unshift({
          id: nextSeqId(store, 'movement'),
          shift_id: activeShift.id,
          type: 'deposit',
          amount,
          note: `تحصيل مديونية من العميل: ${c.name}`,
          created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
        });
      }
      saveAndSync(store);
      return { success: true, data: c };
    },

    getCustomerStatement: async ({ customerId }: { customerId: number }) => {
      const store = readStore();
      const c = store?.customers.find((x) => x.id === customerId);
      const payments = (store?.customerPayments || []).filter((p) => p.customerId === customerId);
      const entries = payments.map((p) => ({
        date: p.date,
        description: p.note || 'دفعة سداد',
        debit: 0,
        credit: p.amount,
        balance: c?.balance || 0,
      }));
      return {
        success: true,
        data: {
          total_credit_sales: (c?.balance || 0) + payments.reduce((s, p) => s + p.amount, 0),
          total_payments: payments.reduce((s, p) => s + p.amount, 0),
          total_returns: 0,
          current_balance: c?.balance || 0,
          entries,
        },
      };
    },

    // =====================================================
    // Suppliers & Purchases
    // =====================================================
    listSuppliers: async () => ({ success: true, data: readStore()?.suppliers || [] }),
    createSupplier: async ({ data }: { data: any }) => {
      const store = readStore();
      if (!store) return { success: false };
      const s = { id: nextSeqId(store, 'supplier'), uuid: uuid(), balance: 0, ...data };
      store.suppliers.unshift(s);
      saveAndSync(store);
      return { success: true, data: s };
    },

    listPurchases: async () => ({ success: true, data: readStore()?.purchases || [] }),
    createPurchaseInvoice: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false };
      const sup = store.suppliers.find((x) => x.id === input.supplier_id);
      const total = (input.items || []).reduce((s: number, it: any) => s + it.qty * it.unit_cost, 0);
      const paid = input.paid ?? total;
      if (sup && paid < total) sup.balance = (sup.balance || 0) + (total - paid);
      for (const it of input.items || []) {
        for (const p of store.products) {
          const v = p.variants?.find((x: any) => x.id === it.variant_id);
          if (v) {
            v.total_stock = (v.total_stock || 0) + it.qty;
            v.cost_price = it.unit_cost;
            v.batches = v.batches || [];
            v.batches.push({
              id: nextSeqId(store, 'batch'),
              uuid: uuid(),
              batch_no: it.batch_no || `PUR-${Date.now().toString().slice(-4)}`,
              expiry_date: it.expiry_date || null,
              unit_cost: it.unit_cost,
              qty_remaining: it.qty,
            });
          }
        }
      }
      const inv = {
        id: nextSeqId(store, 'purchase'),
        invoice_no: input.invoice_no || `PUR-${String(store.purchases.length + 1).padStart(4, '0')}`,
        supplier_name: sup?.name || 'مورد',
        total,
        paid,
        created_at: new Date().toISOString().slice(0, 19),
      };
      store.purchases.unshift(inv);
      saveAndSync(store);
      return { success: true, data: inv };
    },

    // =====================================================
    // Shifts, Cash & POS Sales & Returns
    // =====================================================
    getActiveShift: async () => {
      const store = readStore();
      const s = store?.shifts.find((x) => x.status === 'open') || null;
      return { success: true, data: s };
    },

    openShift: async (userId: number, openingCash: number) => {
      const store = readStore();
      if (!store) return { success: false };
      const u = store.users.find((x) => x.id === userId);
      const shift = {
        id: nextSeqId(store, 'shift'),
        uuid: uuid(),
        user_id: userId,
        cashier_name: u?.display_name || 'الكاشير',
        opening_balance: openingCash,
        opening_cash: openingCash,
        status: 'open',
        opened_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
      store.shifts.unshift(shift);
      saveAndSync(store);
      return { success: true, data: shift };
    },

    closeShift: async (shiftId: number, actualCash: number) => {
      const store = readStore();
      const sh = store?.shifts.find((x) => x.id === shiftId);
      if (!store || !sh) return { success: false };
      const movs = store.cashMovements.filter((m) => m.shift_id === shiftId);
      const delta = movs.reduce(
        (sum, m) => sum + (m.type === 'sale' || m.type === 'deposit' ? Math.abs(m.amount) : -Math.abs(m.amount)),
        0
      );
      sh.expected_balance = (sh.opening_balance || 0) + delta;
      sh.closing_balance = actualCash;
      sh.difference = actualCash - sh.expected_balance;
      sh.status = 'closed';
      sh.closed_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
      saveAndSync(store);
      return { success: true, data: sh };
    },

    getCashMovements: async ({ shift_id }: { shift_id: number }) => {
      const store = readStore();
      return { success: true, data: (store?.cashMovements || []).filter((m) => m.shift_id === shift_id) };
    },

    getShifts: async () => ({ success: true, data: readStore()?.shifts || [] }),
    getShiftHistory: async () => ({ success: true, data: readStore()?.shifts || [] }),

    depositCash: async (shiftId: number, _userId: number, amount: number, note?: string) => {
      const store = readStore();
      if (!store) return { success: false };
      store.cashMovements.unshift({
        id: nextSeqId(store, 'movement'),
        shift_id: shiftId,
        type: 'deposit',
        amount,
        note: note || 'إيداع نقدي',
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      });
      saveAndSync(store);
      return { success: true };
    },

    withdrawCash: async (shiftId: number, _userId: number, amount: number, note?: string) => {
      const store = readStore();
      if (!store) return { success: false };
      store.cashMovements.unshift({
        id: nextSeqId(store, 'movement'),
        shift_id: shiftId,
        type: 'withdrawal',
        amount,
        note: note || 'سحب نقدي للخزنة',
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      });
      saveAndSync(store);
      return { success: true };
    },

    recordExpense: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false };
      const sh = store.shifts.find((s) => s.status === 'open');
      store.cashMovements.unshift({
        id: nextSeqId(store, 'movement'),
        shift_id: sh?.id || input.shift_id || 0,
        type: 'expense',
        amount: input.amount || 0,
        note: input.description || input.note || 'مصروف تشغيلي',
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      });
      saveAndSync(store);
      return { success: true };
    },

    openCashDrawer: async () => ({ success: true }),

    createSale: async (saleData: any, userId = 1, shiftId?: number) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const id = nextSeqId(store, 'sale');
      const usedSerialIds = new Set<number>();

      // التحقق المسبق من السيريالات قبل تنفيذ الخصم
      const resolvedSerialMap = new Map<number, any>();
      for (let idx = 0; idx < (saleData.items || []).length; idx++) {
        const it = saleData.items[idx];
        if (it.serial_id || it.serial_imei) {
          if (Number(it.qty || 1) !== 1) {
            return { success: false, error: 'لا يمكن بيع أكثر من وحدة واحدة لنفس رقم IMEI / السيريال' };
          }
          const sr = (store.serials || []).find((s: any) =>
            it.serial_id ? s.id === Number(it.serial_id) : (s.imei1 === it.serial_imei || s.imei2 === it.serial_imei || s.serialNo === it.serial_imei)
          );
          if (!sr) return { success: false, error: 'رقم السيريال / IMEI المحدد غير مسجل' };
          if (sr.status !== 'in_stock') return { success: false, error: `الجهاز (${sr.imei1}) غير متاح للبيع حالياً` };
          if (usedSerialIds.has(sr.id)) return { success: false, error: `لا يمكن تكرار نفس IMEI (${sr.imei1}) مرتين` };
          usedSerialIds.add(sr.id);
          resolvedSerialMap.set(idx, sr);
        }
      }

      const items = (saleData.items || []).map((it: any, idx: number) => {
        const saleItemId = nextSeqId(store, 'saleItem');
        let productName = it.product_name || 'منتج';
        let variantName: string | null = null;
        let cost = 0;
        let matchedVariant: any = null;
        for (const p of store.products) {
          const v = p.variants?.find((x: any) => x.id === it.variant_id);
          if (v) {
            matchedVariant = v;
            productName = p.name_ar;
            variantName = v.name || null;
            cost = v.cost_price || 0;
            v.total_stock = Math.max(0, (v.total_stock || 0) - it.qty);
            if (v.batches?.[0]) v.batches[0].qty_remaining = Math.max(0, v.batches[0].qty_remaining - it.qty);
          }
        }
        let linkedSerial = resolvedSerialMap.get(idx) || null;
        if (!linkedSerial && Number(it.qty || 1) === 1 && matchedVariant) {
          const candidates = (store.serials || []).filter(
            (s: any) =>
              s.variantId === it.variant_id &&
              s.status === 'in_stock' &&
              !usedSerialIds.has(s.id) &&
              (matchedVariant.primary_barcode === s.imei1 || matchedVariant.barcodes?.includes(s.imei1))
          );
          if (candidates.length === 1) {
            linkedSerial = candidates[0];
            usedSerialIds.add(linkedSerial.id);
          }
        }
        if (linkedSerial) {
          linkedSerial.status = 'sold';
          linkedSerial.saleItemId = saleItemId;
        }
        const discountAmt = it.discount_amount || 0;
        const lineTotal = Math.max(0, Math.round(it.unit_price * it.qty) - discountAmt);
        return {
          id: saleItemId,
          variant_id: it.variant_id,
          product_name: productName,
          variant_name: variantName,
          qty: it.qty,
          unit_price: it.unit_price,
          unit_cost: cost,
          discount_amount: discountAmt,
          line_total: lineTotal,
          serial_id: linkedSerial?.id ?? null,
          serial_imei: linkedSerial?.imei1 ?? null,
          warranty_months: linkedSerial?.warrantyMonths ?? null,
        };
      });

      const subtotal = items.reduce((s: number, it: any) => s + it.line_total, 0);
      const total = Math.max(0, subtotal - (saleData.discount_amount || 0));
      const totalPaid = (saleData.payments || []).reduce((s: number, p: any) => s + (p.amount || 0), 0);
      const changeDue = Math.max(0, totalPaid - total);
      let remChange = changeDue;
      const normalizedPayments = (saleData.payments || []).map((p: any) => {
        let amt = p.amount || 0;
        if (p.method === 'cash' && remChange > 0) {
          const ded = Math.min(amt, remChange);
          amt -= ded;
          remChange -= ded;
        }
        return { ...p, amount: amt };
      }).filter((p: any) => p.amount > 0);

      const cashPaid = normalizedPayments
        .filter((p: any) => p.method === 'cash')
        .reduce((s: number, p: any) => s + p.amount, 0);
      const creditPaid = normalizedPayments
        .filter((p: any) => p.method === 'credit')
        .reduce((s: number, p: any) => s + p.amount, 0);

      if (creditPaid > 0 && saleData.customer_id) {
        const cust = store.customers.find((c) => c.id === saleData.customer_id);
        if (cust) cust.balance = (cust.balance || 0) + creditPaid;
      }

      const activeShift = store.shifts.find((s) => s.status === 'open');
      if ((shiftId || activeShift?.id) && cashPaid > 0) {
        store.cashMovements.unshift({
          id: nextSeqId(store, 'movement'),
          shift_id: shiftId || activeShift.id,
          type: 'sale',
          amount: cashPaid,
          ref_type: 'sale',
          ref_id: id,
          note: `فاتورة مبيعات #INV-${String(id).padStart(5, '0')}`,
          created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
        });
      }

      const paymentNotes = (saleData.payments || [])
        .map((p: any) => (p.note ? String(p.note).trim() : ''))
        .filter(Boolean);
      let finalNotes = (saleData.notes || '').trim();
      for (const pn of paymentNotes) {
        if (!finalNotes.includes(pn)) finalNotes = finalNotes ? `${finalNotes} | ${pn}` : pn;
      }

      const cashier = store.users.find((u) => u.id === userId);
      const cust = store.customers.find((c) => c.id === saleData.customer_id);
      const sale = {
        id,
        uuid: uuid(),
        invoice_no: `INV-${String(id).padStart(5, '0')}`,
        seq_no: id,
        customer_id: saleData.customer_id || null,
        customer_name: cust?.name || null,
        customer_phone: cust?.phone || null,
        user_id: userId,
        shift_id: shiftId || activeShift?.id || 1,
        cashier_name: cashier?.display_name || 'الكاشير',
        subtotal,
        discount_amount: saleData.discount_amount || 0,
        tax_amount: 0,
        total,
        status: 'completed',
        notes: finalNotes || null,
        items,
        payments: normalizedPayments,
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
      store.sales.unshift(sale);
      saveAndSync(store);
      return { success: true, data: sale };
    },

    voidSale: async (saleId: number, _userId: number, reason: string) => {
      const store = readStore();
      const sale = store?.sales.find((s) => s.id === saleId);
      if (!store || !sale) return { success: false, error: 'الفاتورة غير موجودة' };
      if (sale.status !== 'completed') return { success: false, error: 'الفاتورة ملغاة بالفعل' };
      sale.status = 'voided';
      sale.void_reason = reason;
      for (const it of sale.items || []) {
        for (const p of store.products) {
          const v = p.variants?.find((x: any) => x.id === it.variant_id);
          if (v) {
            v.total_stock = (v.total_stock || 0) + (it.qty || 1);
            if (v.batches?.[0]) v.batches[0].qty_remaining += it.qty || 1;
          }
        }
        const sr = (store.serials || []).find((s: any) => s.saleItemId === it.id);
        if (sr) {
          sr.status = 'in_stock';
          sr.saleItemId = null;
        }
      }
      const cashAmt = (sale.payments || [])
        .filter((p: any) => p.method === 'cash')
        .reduce((s: number, p: any) => s + (p.amount || 0), 0);
      const activeShift = store.shifts.find((s) => s.status === 'open');
      if (activeShift && cashAmt > 0) {
        store.cashMovements.unshift({
          id: nextSeqId(store, 'movement'),
          shift_id: activeShift.id,
          type: 'refund',
          amount: -cashAmt,
          ref_type: 'sale_void',
          ref_id: sale.id,
          note: `استرداد نقدي لإلغاء فاتورة #${sale.invoice_no}`,
          created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
        });
      }
      const creditAmt = (sale.payments || [])
        .filter((p: any) => p.method === 'credit')
        .reduce((s: number, p: any) => s + (p.amount || 0), 0);
      if (creditAmt > 0 && sale.customer_id) {
        const cust = store.customers.find((c) => c.id === sale.customer_id);
        if (cust) cust.balance = Math.max(0, (cust.balance || 0) - creditAmt);
      }
      saveAndSync(store);
      return { success: true, data: sale };
    },

    listSales: async () => ({ success: true, data: readStore()?.sales || [] }),
    getSaleById: async (id: number) => {
      const s = readStore()?.sales.find((x) => x.id === id);
      return s ? { success: true, data: s } : { success: false };
    },
    getSale: async (id: number) => {
      const s = readStore()?.sales.find((x) => x.id === id);
      return s ? { success: true, data: s } : { success: false };
    },

    holdSale: async (cartData: any, _shiftId?: any, _userId?: any, customerName?: string) => {
      const store = readStore();
      if (!store) return { success: false };
      const held = { id: uuid(), cartData, customerName: customerName || 'عميل منتظر', createdAt: new Date().toISOString() };
      store.heldSales.unshift(held);
      saveAndSync(store);
      return { success: true, data: held };
    },
    getHeldSales: async () => ({ success: true, data: readStore()?.heldSales || [] }),
    resumeHeldSale: async (holdId: string) => {
      const store = readStore();
      const found = store?.heldSales.find((h) => h.id === holdId);
      if (store && found) {
        store.heldSales = store.heldSales.filter((h) => h.id !== holdId);
        saveAndSync(store);
      }
      return found ? { success: true, data: found.cartData } : { success: false };
    },
    deleteHeldSale: async (holdId: string) => {
      const store = readStore();
      if (!store) return { success: false };
      store.heldSales = store.heldSales.filter((h) => h.id !== holdId);
      saveAndSync(store);
      return { success: true };
    },

    listReturns: async () => ({ success: true, data: readStore()?.returns || [] }),
    createReturn: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const sale = store.sales.find((s) => s.id === input.sale_id);
      if (!sale) return { success: false, error: 'الفاتورة غير موجودة' };
      if (sale.status === 'voided') return { success: false, error: 'لا يمكن عمل مرتجع لفاتورة ملغاة' };

      const reqItems = Array.isArray(input.items) && input.items.length > 0
        ? input.items
        : [{ sale_item_id: input.sale_item_id, variant_id: input.variant_id, qty: input.qty || 1, condition: input.condition || 'good' }];

      let totalRefund = 0;
      const returnItems: any[] = [];
      for (const reqIt of reqItems) {
        const saleItem = sale.items?.find((it: any) => it.id === reqIt.sale_item_id || it.variant_id === reqIt.variant_id);
        if (!saleItem) continue;
        const qty = Number(reqIt.qty || 1);
        const cond = reqIt.condition === 'damaged' ? 'damaged' : 'good';
        const lineRef = Math.round((saleItem.unit_price || 0) * qty);
        totalRefund += lineRef;
        if (cond === 'good') {
          for (const p of store.products) {
            const v = p.variants?.find((x: any) => x.id === saleItem.variant_id);
            if (v) {
              v.total_stock = (v.total_stock || 0) + qty;
              if (v.batches?.[0]) v.batches[0].qty_remaining += qty;
            }
          }
        }
        const linkedSerial = (store.serials || []).find((sr: any) => sr.saleItemId === saleItem.id);
        if (linkedSerial) {
          linkedSerial.status = cond === 'good' ? 'in_stock' : 'returned';
          linkedSerial.saleItemId = null;
        }
        returnItems.push({
          sale_item_id: saleItem.id,
          variant_id: saleItem.variant_id,
          product_name: saleItem.product_name,
          qty,
          condition: cond,
          unit_price: saleItem.unit_price,
        });
      }

      const refundMethod = input.refund_method || 'cash';
      if (refundMethod === 'cash' && totalRefund > 0) {
        const activeShift = store.shifts.find((s) => s.status === 'open');
        if (activeShift) {
          store.cashMovements.unshift({
            id: nextSeqId(store, 'movement'),
            shift_id: activeShift.id,
            type: 'refund',
            amount: -totalRefund,
            ref_type: 'return',
            note: `استرداد نقدي لمرتجع فاتورة #${sale.invoice_no}`,
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          });
        }
      } else if (refundMethod === 'credit' && sale.customer_id && totalRefund > 0) {
        const cust = store.customers.find((c) => c.id === sale.customer_id);
        if (cust) cust.balance = (cust.balance || 0) - totalRefund;
      }

      const ret = {
        id: nextSeqId(store, 'return'),
        sale_id: input.sale_id,
        sale_seq_no: sale.seq_no,
        customer_name: sale.customer_name || null,
        total_refund: totalRefund,
        refund_method: refundMethod,
        reason: input.reason || '',
        items: returnItems,
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
      store.returns.unshift(ret);
      saveAndSync(store);
      return { success: true, data: ret };
    },
    processReturn: async (input: any) => {
      // توجيه لنفس منطق createReturn لدعم تعدد البنود وتحديث السيريالات والخزنة
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const sale = store.sales.find((s) => s.id === input.sale_id);
      if (!sale) return { success: false, error: 'الفاتورة غير موجودة' };
      if (sale.status === 'voided') return { success: false, error: 'لا يمكن عمل مرتجع لفاتورة ملغاة' };
      const reqItems = Array.isArray(input.items) && input.items.length > 0
        ? input.items
        : [{ sale_item_id: input.sale_item_id, variant_id: input.variant_id, qty: input.qty || 1, condition: input.condition || 'good' }];
      let totalRefund = 0;
      const returnItems: any[] = [];
      for (const reqIt of reqItems) {
        const saleItem = sale.items?.find((it: any) => it.id === reqIt.sale_item_id || it.variant_id === reqIt.variant_id);
        if (!saleItem) continue;
        const qty = Number(reqIt.qty || 1);
        const cond = reqIt.condition === 'damaged' ? 'damaged' : 'good';
        totalRefund += Math.round((saleItem.unit_price || 0) * qty);
        if (cond === 'good') {
          for (const p of store.products) {
            const v = p.variants?.find((x: any) => x.id === saleItem.variant_id);
            if (v) {
              v.total_stock = (v.total_stock || 0) + qty;
              if (v.batches?.[0]) v.batches[0].qty_remaining += qty;
            }
          }
        }
        const linkedSerial = (store.serials || []).find((sr: any) => sr.saleItemId === saleItem.id);
        if (linkedSerial) {
          linkedSerial.status = cond === 'good' ? 'in_stock' : 'returned';
          linkedSerial.saleItemId = null;
        }
        returnItems.push({ sale_item_id: saleItem.id, variant_id: saleItem.variant_id, product_name: saleItem.product_name, qty, condition: cond, unit_price: saleItem.unit_price });
      }
      const refundMethod = input.refund_method || 'cash';
      if (refundMethod === 'cash' && totalRefund > 0) {
        const activeShift = store.shifts.find((s) => s.status === 'open');
        if (activeShift) {
          store.cashMovements.unshift({
            id: nextSeqId(store, 'movement'),
            shift_id: activeShift.id,
            type: 'refund',
            amount: -totalRefund,
            ref_type: 'return',
            note: `استرداد نقدي لمرتجع فاتورة #${sale.invoice_no}`,
            created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
          });
        }
      } else if (refundMethod === 'credit' && sale.customer_id && totalRefund > 0) {
        const cust = store.customers.find((c) => c.id === sale.customer_id);
        if (cust) cust.balance = (cust.balance || 0) - totalRefund;
      }
      const ret = {
        id: nextSeqId(store, 'return'),
        sale_id: input.sale_id,
        sale_seq_no: sale.seq_no,
        customer_name: sale.customer_name || null,
        total_refund: totalRefund,
        refund_method: refundMethod,
        reason: input.reason || '',
        items: returnItems,
        created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
      };
      store.returns.unshift(ret);
      saveAndSync(store);
      return { success: true, data: ret };
    },

    // =====================================================
    // Repairs, Wallets, Used Phones & Serials
    // =====================================================
    listRepairs: async (filters?: any) => {
      const store = readStore();
      let list = [...(store?.repairs || [])];
      if (filters?.status && filters.status !== 'all') {
        list = list.filter((r) => r.status === filters.status);
      }
      if (filters?.technicianId) {
        list = list.filter((r) => r.technicianId === filters.technicianId);
      }
      if (filters?.search) {
        const q = String(filters.search).trim().toLowerCase();
        list = list.filter(
          (r) =>
            r.repairCode?.toLowerCase().includes(q) ||
            r.customerName?.toLowerCase().includes(q) ||
            r.customerPhone?.includes(q) ||
            r.deviceModel?.toLowerCase().includes(q) ||
            r.deviceBrand?.toLowerCase().includes(q) ||
            r.imeiSerial?.toLowerCase().includes(q)
        );
      }
      return { success: true, data: list };
    },
    getRepair: async (id: number) => {
      const r = readStore()?.repairs.find((x) => x.id === id);
      return r ? { success: true, data: r } : { success: false, error: 'أمر الصيانة غير موجود' };
    },
    createRepair: async ({ input, userId, shiftId }: { input: any; userId?: number; shiftId?: number }) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const id = nextSeqId(store, 'repair');
      const repairCode = `REP-${String(id).padStart(4, '0')}`;
      const estimatedCost = Math.max(0, Number(input.estimatedCost || 0));
      const laborCost = Math.max(0, Number(input.laborCost ?? estimatedCost));
      const deposit = Math.max(0, Number(input.depositAmount || 0));
      const actor = store.users.find((u) => u.id === (userId || store.currentUserId));
      const tech = input.technicianId ? store.users.find((u) => u.id === input.technicianId) : null;
      const now = new Date().toISOString().replace('T', ' ').slice(0, 19);

      let depositInvoiceId: number | null = null;
      if (deposit > 0) {
        const activeShift = store.shifts.find((s) => s.status === 'open');
        const saleId = nextSeqId(store, 'sale');
        depositInvoiceId = saleId;
        store.sales.unshift({
          id: saleId,
          uuid: uuid(),
          invoice_no: `INV-${String(saleId).padStart(5, '0')}`,
          seq_no: saleId,
          customer_id: input.customerId || null,
          customer_name: input.customerName,
          user_id: actor?.id || 1,
          shift_id: shiftId || activeShift?.id || 1,
          cashier_name: actor?.display_name || 'الكاشير',
          subtotal: deposit,
          discount_amount: 0,
          tax_amount: 0,
          total: deposit,
          status: 'completed',
          notes: `عربون أمر صيانة #${repairCode}`,
          items: [
            {
              id: nextSeqId(store, 'saleItem'),
              variant_id: 0,
              product_name: `عربون صيانة ${input.deviceBrand || ''} ${input.deviceModel || ''} (${repairCode})`.trim(),
              qty: 1,
              unit_price: deposit,
              unit_cost: 0,
              discount_amount: 0,
              line_total: deposit,
            },
          ],
          payments: [{ method: 'cash', amount: deposit }],
          created_at: now,
        });
        if (shiftId || activeShift?.id) {
          store.cashMovements.unshift({
            id: nextSeqId(store, 'movement'),
            shift_id: shiftId || activeShift.id,
            type: 'sale',
            amount: deposit,
            ref_type: 'repair_deposit',
            ref_id: id,
            note: `عربون صيانة #${repairCode} - ${input.customerName}`,
            created_at: now,
          });
        }
      }

      const order = {
        id,
        uuid: uuid(),
        repairCode,
        customerId: input.customerId || null,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        deviceBrand: input.deviceBrand || 'Smartphone',
        deviceModel: input.deviceModel || '',
        deviceColor: input.deviceColor || '',
        imeiSerial: input.imeiSerial || '',
        passcode: input.passcode || null,
        reportedIssue: input.reportedIssue,
        diagnosisNotes: input.diagnosisNotes || null,
        technicianId: tech?.id || null,
        technicianName: tech?.display_name || null,
        status: 'received',
        estimatedCost,
        partsCost: 0,
        laborCost,
        totalCost: laborCost,
        paidAmount: deposit,
        remainingAmount: Math.max(0, laborCost - deposit),
        warrantyDays: Number(input.warrantyDays ?? store.settings.warranty_default_days ?? 30),
        depositInvoiceId,
        deliveryInvoiceId: null,
        deliveredAt: null,
        parts: [],
        logs: [
          {
            id: nextSeqId(store, 'movement'),
            repairId: id,
            oldStatus: null,
            newStatus: 'received',
            userName: actor?.display_name || 'المستخدم',
            note: deposit > 0 ? `استلام الجهاز بعربون ${(deposit / 100).toFixed(2)}` : 'استلام الجهاز للورشة',
            createdAt: now,
          },
        ],
        createdAt: now,
      };
      store.repairs.unshift(order);
      queueOp(store, 'repair_orders', order.uuid, 'upsert', {
        uuid: order.uuid,
        repair_code: order.repairCode,
        customer_name: order.customerName,
        customer_phone: order.customerPhone,
        device_brand: order.deviceBrand,
        device_model: order.deviceModel,
        reported_issue: order.reportedIssue,
        status: order.status,
        total_cost: order.totalCost,
        paid_amount: order.paidAmount,
      });
      saveAndSync(store);
      return { success: true, data: order };
    },
    updateRepair: async ({ id, input }: { id: number; input: any }) => {
      const store = readStore();
      const r = store?.repairs.find((x) => x.id === id);
      if (!store || !r) return { success: false, error: 'أمر الصيانة غير موجود' };
      if (r.status === 'delivered' || r.status === 'cancelled') {
        return { success: false, error: 'لا يمكن تعديل أمر صيانة تم تسليمه أو إلغاؤه' };
      }
      if (input.laborCost !== undefined && Number(input.laborCost) < 0) {
        return { success: false, error: 'المصنعية لا يمكن أن تكون سالبة' };
      }
      Object.assign(r, input);
      r.totalCost = (r.partsCost || 0) + (r.laborCost || 0);
      r.remainingAmount = Math.max(0, r.totalCost - (r.paidAmount || 0));
      saveAndSync(store);
      return { success: true, data: r };
    },
    updateRepairStatus: async ({ id, status, userId, note }: { id: number; status: string; userId?: number; note?: string }) => {
      const store = readStore();
      const r = store?.repairs.find((x) => x.id === id);
      if (!store || !r) return { success: false, error: 'أمر الصيانة غير موجود' };
      if (r.status === 'delivered' && status !== 'delivered') {
        return { success: false, error: 'لا يمكن تغيير حالة أمر صيانة تم تسليمه وتقفيله بالفعل' };
      }
      if (r.status === 'cancelled' && status !== 'cancelled') {
        return { success: false, error: 'لا يمكن إعادة فتح أمر صيانة ملغي؛ يرجى إنشاء أمر صيانة جديد' };
      }
      const oldStatus = r.status;
      const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const actor = store.users.find((u) => u.id === (userId || store.currentUserId));

      if (status === 'cancelled' && oldStatus !== 'cancelled') {
        // استرجاع كافة قطع الغيار للمخزون
        for (const pt of r.parts || []) {
          for (const p of store.products) {
            const v = p.variants?.find((x: any) => x.id === pt.variantId);
            if (v) {
              v.total_stock = (v.total_stock || 0) + (pt.qty || 1);
              if (v.batches?.[0]) v.batches[0].qty_remaining += pt.qty || 1;
            }
          }
        }
        r.parts = [];
        // إلغاء فاتورة العربون إن وجدت ورد العربون النقدي
        if (r.depositInvoiceId) {
          const depSale = store.sales.find((s) => s.id === r.depositInvoiceId);
          if (depSale && depSale.status === 'completed') {
            depSale.status = 'voided';
            depSale.void_reason = `إلغاء أمر الصيانة #${r.repairCode}`;
          }
        }
        if ((r.paidAmount || 0) > 0) {
          const activeShift = store.shifts.find((s) => s.status === 'open');
          if (activeShift) {
            store.cashMovements.unshift({
              id: nextSeqId(store, 'movement'),
              shift_id: activeShift.id,
              type: 'refund',
              amount: -r.paidAmount,
              ref_type: 'repair_cancel',
              ref_id: r.id,
              note: `رد عربون لإلغاء أمر صيانة #${r.repairCode}`,
              created_at: now,
            });
          }
        }
        r.partsCost = 0;
        r.totalCost = 0;
        r.paidAmount = 0;
        r.remainingAmount = 0;
      }

      r.status = status;
      r.logs = r.logs || [];
      r.logs.unshift({
        id: nextSeqId(store, 'movement'),
        repairId: r.id,
        oldStatus,
        newStatus: status,
        userName: actor?.display_name || 'المستخدم',
        note: note || null,
        createdAt: now,
      });
      saveAndSync(store);
      return { success: true, data: r };
    },
    addRepairPart: async ({ input }: { input: any }) => {
      const store = readStore();
      const r = store?.repairs.find((x) => x.id === input.repairId);
      if (!store || !r) return { success: false, error: 'أمر الصيانة غير موجود' };
      if (r.status === 'delivered' || r.status === 'cancelled') {
        return { success: false, error: 'لا يمكن إضافة قطع غيار لأمر صيانة مُسلم أو ملغي' };
      }
      const qty = Number(input.qty || 0);
      const unitPrice = Number(input.unitPrice ?? 0);
      if (qty <= 0) return { success: false, error: 'الكمية يجب أن تكون أكبر من صفر' };
      if (unitPrice < 0) return { success: false, error: 'سعر القطعة غير صالح' };

      let itemName = input.itemName || input.partName || 'قطعة غيار';
      let unitCost = 0;
      let targetVariant: any = null;
      for (const p of store.products) {
        const v = p.variants?.find((x: any) => x.id === input.variantId);
        if (v) {
          targetVariant = v;
          if (!input.itemName) {
            itemName = p.name_ar + (v.name && v.name !== 'الافتراضي' ? ` (${v.name})` : '');
          }
          unitCost = v.cost_price || 0;
        }
      }
      if (!targetVariant) return { success: false, error: 'قطعة الغيار غير موجودة' };
      if ((targetVariant.total_stock || 0) < qty) {
        return { success: false, error: `الرصيد المتاح (${targetVariant.total_stock || 0}) غير كافٍ لخصم (${qty})` };
      }
      targetVariant.total_stock -= qty;
      if (targetVariant.batches?.[0]) {
        targetVariant.batches[0].qty_remaining = Math.max(0, targetVariant.batches[0].qty_remaining - qty);
      }

      r.parts = r.parts || [];
      r.parts.push({
        id: nextSeqId(store, 'repairPart'),
        repairId: r.id,
        variantId: input.variantId,
        itemName,
        qty,
        unitCost,
        unitPrice,
        createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      });
      r.partsCost = r.parts.reduce((s: number, pt: any) => s + pt.unitPrice * pt.qty, 0);
      r.totalCost = r.partsCost + (r.laborCost || 0);
      r.remainingAmount = Math.max(0, r.totalCost - (r.paidAmount || 0));
      saveAndSync(store);
      return { success: true, data: r };
    },
    removeRepairPart: async ({ partId }: { partId: number }) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      for (const r of store.repairs) {
        const part = r.parts?.find((p: any) => p.id === partId);
        if (part) {
          if (r.status === 'delivered' || r.status === 'cancelled') {
            return { success: false, error: 'لا يمكن إزالة قطعة غيار من أمر صيانة مُسلم أو ملغي' };
          }
          for (const prod of store.products) {
            const v = prod.variants?.find((x: any) => x.id === part.variantId);
            if (v) {
              v.total_stock = (v.total_stock || 0) + (part.qty || 1);
              if (v.batches?.[0]) v.batches[0].qty_remaining += part.qty || 1;
            }
          }
          r.parts = r.parts.filter((p: any) => p.id !== partId);
          r.partsCost = r.parts.reduce((s: number, pt: any) => s + (pt.lineTotal ?? pt.unitPrice * pt.qty), 0);
          r.totalCost = r.partsCost + (r.laborCost || 0);
          r.remainingAmount = Math.max(0, r.totalCost - (r.paidAmount || 0));
          saveAndSync(store);
          return { success: true, data: r };
        }
      }
      return { success: false, error: 'قطعة الغيار غير موجودة' };
    },
    deliverRepair: async (params: any) => {
      const store = readStore();
      const targetId = params.id ?? params.repairId;
      const r = store?.repairs.find((x) => x.id === targetId);
      if (!store || !r) return { success: false, error: 'أمر الصيانة غير موجود' };
      if (r.status === 'delivered') return { success: false, error: 'تم تسليم الجهاز وتقفيل هذا الأمر بالفعل' };
      if (r.status === 'cancelled') return { success: false, error: 'لا يمكن تسليم أمر صيانة ملغي' };

      const labor = params.finalLaborCost !== undefined ? Math.max(0, Number(params.finalLaborCost)) : (r.laborCost || 0);
      const discount = Math.max(0, Number(params.discountAmount || 0));
      const partsCost = r.partsCost || 0;
      const netTotal = Math.max(0, partsCost + labor - discount);
      const prevPaid = r.paidAmount || 0;
      const remainingToCollect = Math.max(0, netTotal - prevPaid);
      const overpaymentRefund = Math.max(0, prevPaid - netTotal);
      const paymentMethod = params.paymentMethod || 'cash';
      const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const activeShift = store.shifts.find((s) => s.status === 'open');
      const actor = store.users.find((u) => u.id === (params.userId || store.currentUserId));
      const partsCogs = (r.parts || []).reduce((s: number, pt: any) => s + (pt.unitCost || 0) * (pt.qty || 1), 0);

      if (remainingToCollect > 0) {
        const saleId = nextSeqId(store, 'sale');
        r.deliveryInvoiceId = saleId;
        store.sales.unshift({
          id: saleId,
          uuid: uuid(),
          invoice_no: `INV-${String(saleId).padStart(5, '0')}`,
          seq_no: saleId,
          customer_id: r.customerId || null,
          customer_name: r.customerName,
          user_id: actor?.id || 1,
          shift_id: params.shiftId || activeShift?.id || 1,
          cashier_name: actor?.display_name || 'الكاشير',
          subtotal: remainingToCollect + discount,
          discount_amount: discount,
          tax_amount: 0,
          total: remainingToCollect,
          status: 'completed',
          notes: `تسوية تسليم أمر صيانة #${r.repairCode}`,
          items: [
            {
              id: nextSeqId(store, 'saleItem'),
              variant_id: 0,
              product_name: `تسوية صيانة ${r.deviceBrand} ${r.deviceModel} (${r.repairCode})`,
              qty: 1,
              unit_price: remainingToCollect + discount,
              unit_cost: partsCogs,
              discount_amount: discount,
              line_total: remainingToCollect,
            },
          ],
          payments: [{ method: paymentMethod, amount: remainingToCollect }],
          created_at: now,
        });
        if (paymentMethod === 'cash' && (params.shiftId || activeShift?.id)) {
          store.cashMovements.unshift({
            id: nextSeqId(store, 'movement'),
            shift_id: params.shiftId || activeShift.id,
            type: 'sale',
            amount: remainingToCollect,
            ref_type: 'repair_delivery',
            ref_id: r.id,
            note: `تحصيل تسليم صيانة #${r.repairCode} - ${r.customerName}`,
            created_at: now,
          });
        }
      } else if (overpaymentRefund > 0 && (params.shiftId || activeShift?.id)) {
        store.cashMovements.unshift({
          id: nextSeqId(store, 'movement'),
          shift_id: params.shiftId || activeShift.id,
          type: 'refund',
          amount: -overpaymentRefund,
          ref_type: 'repair_overpayment_refund',
          ref_id: r.id,
          note: `رد فائض عربون عند تسليم صيانة #${r.repairCode}`,
          created_at: now,
        });
      }

      r.laborCost = labor;
      r.totalCost = netTotal;
      r.paidAmount = netTotal;
      r.remainingAmount = 0;
      r.status = 'delivered';
      r.deliveredAt = now;
      r.logs = r.logs || [];
      r.logs.unshift({
        id: nextSeqId(store, 'movement'),
        repairId: r.id,
        oldStatus: 'ready',
        newStatus: 'delivered',
        userName: actor?.display_name || 'المستخدم',
        note: params.notes || 'تسليم الجهاز للعميل وتقفيل الحساب',
        createdAt: now,
      });
      saveAndSync(store);
      return { success: true, data: r };
    },

    listWalletTransactions: async (filters?: any) => {
      const store = readStore();
      let list = [...(store?.walletTransactions || [])];
      if (filters?.wallet_type && filters.wallet_type !== 'all') {
        list = list.filter((t) => t.wallet_type === filters.wallet_type);
      }
      if (filters?.tx_type && filters.tx_type !== 'all') {
        list = list.filter((t) => t.tx_type === filters.tx_type);
      }
      if (filters?.search) {
        const q = String(filters.search).trim().toLowerCase();
        list = list.filter(
          (t) =>
            (t.customer_phone || t.phone_number || '').toLowerCase().includes(q) ||
            (t.notes || '').toLowerCase().includes(q)
        );
      }
      return { success: true, data: list };
    },
    createWalletTransaction: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const amount = Math.round(Number(input.amount || 0));
      const fee = Math.round(Number(input.fee_commission || 0));
      if (!amount || amount <= 0) return { success: false, error: 'مبلغ المعاملة يجب أن يكون أكبر من الصفر' };
      if (fee < 0) return { success: false, error: 'عمولة المعاملة لا يمكن أن تكون سالبة' };
      if (input.tx_type === 'cash_out' && fee > amount) {
        return { success: false, error: 'لا يمكن أن تتجاوز العمولة مبلغ السحب النقدي' };
      }

      const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const txUuid = uuid();
      const customerPhone = String(input.customer_phone || input.phone_number || '').trim() || null;
      const tx = {
        id: nextSeqId(store, 'wallet'),
        uuid: txUuid,
        wallet_type: input.wallet_type,
        tx_type: input.tx_type,
        customer_phone: customerPhone,
        amount,
        fee_commission: fee,
        notes: input.notes || null,
        created_at: now,
      };
      store.walletTransactions.unshift(tx);

      const activeShift = store.shifts.find((s) => s.status === 'open');
      if (activeShift) {
        if (input.tx_type === 'cash_in') {
          store.cashMovements.unshift({
            id: nextSeqId(store, 'movement'),
            shift_id: activeShift.id,
            type: 'deposit',
            amount: amount + fee,
            ref_type: 'wallet_cash_in',
            ref_id: tx.id,
            note: `محفظة (${input.wallet_type}) - ${input.tx_type} - ${customerPhone || ''}`,
            created_at: now,
          });
        } else if (input.tx_type === 'cash_out') {
          const netCashOut = amount - fee;
          if (netCashOut > 0) {
            store.cashMovements.unshift({
              id: nextSeqId(store, 'movement'),
              shift_id: activeShift.id,
              type: 'withdrawal',
              amount: -netCashOut,
              ref_type: 'wallet_cash_out',
              ref_id: tx.id,
              note: `سحب كاش محفظة (${input.wallet_type}) - ${customerPhone || ''}`,
              created_at: now,
            });
          }
        }
      }
      queueOp(store, 'wallet_transactions', txUuid, 'upsert', tx);
      saveAndSync(store);
      return { success: true, data: tx };
    },
    getWalletsSummary: async () => {
      const txs = readStore()?.walletTransactions || [];
      let total_cash_in = 0;
      let total_cash_out = 0;
      let total_commissions = 0;
      const byWalletMap: Record<string, { wallet_type: string; cash_in: number; cash_out: number; commissions: number; count: number }> = {};

      for (const t of txs) {
        const amt = Number(t.amount || 0);
        const fee = Number(t.fee_commission ?? t.fee_amount ?? 0);
        const wt = t.wallet_type || 'other';
        if (!byWalletMap[wt]) byWalletMap[wt] = { wallet_type: wt, cash_in: 0, cash_out: 0, commissions: 0, count: 0 };
        byWalletMap[wt].count += 1;
        byWalletMap[wt].commissions += fee;
        total_commissions += fee;
        if (t.tx_type === 'cash_out') {
          total_cash_out += amt;
          byWalletMap[wt].cash_out += amt;
        } else {
          total_cash_in += amt;
          byWalletMap[wt].cash_in += amt;
        }
      }

      return {
        success: true,
        data: {
          total_cash_in,
          total_cash_out,
          total_commissions,
          transactions_count: txs.length,
          by_wallet: Object.values(byWalletMap),
        },
      };
    },
    listUsedPhonePurchases: async (filters?: any) => {
      const store = readStore();
      let list = [...(store?.usedPhonePurchases || [])];
      if (filters?.search) {
        const q = String(filters.search).trim().toLowerCase();
        list = list.filter(
          (u) =>
            u.purchase_code?.toLowerCase().includes(q) ||
            u.seller_name?.toLowerCase().includes(q) ||
            u.seller_phone?.includes(q) ||
            u.seller_national_id?.includes(q) ||
            u.imei_1?.includes(q) ||
            u.device_model?.toLowerCase().includes(q) ||
            u.device_brand?.toLowerCase().includes(q)
        );
      }
      return { success: true, data: list };
    },
    createUsedPhonePurchase: async (input: any) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const imei1 = String(input.imei_1 || '').trim();
      const imei2 = input.imei_2 ? String(input.imei_2).trim() : null;
      const purchasePrice = Math.round(Number(input.purchase_price || 0));
      const suggestedSalePrice = Math.round(Number(input.suggested_sale_price || 0));
      if (!imei1) return { success: false, error: 'رقم IMEI الأساسي مطلوب' };
      if (imei2 && imei2 === imei1) return { success: false, error: 'رقم IMEI الثاني لا يمكن أن يطابق الأول' };
      if (purchasePrice <= 0) return { success: false, error: 'سعر شراء الجهاز يجب أن يكون أكبر من الصفر' };
      if (suggestedSalePrice < 0) return { success: false, error: 'سعر البيع المقترح لا يمكن أن يكون سالباً' };

      const existingSerial = (store.serials || []).find((s: any) => s.imei1 === imei1 || s.imei2 === imei1);
      if (existingSerial && existingSerial.status === 'in_stock') {
        return { success: false, error: `هذا الجهاز (${imei1}) موجود بالفعل في المخزون حالياً` };
      }

      const seqNo = Math.max(1001, 1001 + store.usedPhonePurchases.length);
      const purchaseCode = `USE-${seqNo}`;
      const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const recUuid = uuid();

      // إضافة الجهاز للمنتجات والمخزون + سجل السيريالات
      let productId: number | null = null;
      let variantId: number | null = null;
      if (input.add_to_inventory !== false) {
        const prodName = `${input.device_brand || ''} ${input.device_model || ''}${input.storage_capacity ? ` ${input.storage_capacity}` : ''} (مستعمل)`.trim();
        productId = nextSeqId(store, 'product');
        variantId = nextSeqId(store, 'variant');
        const salePrice = suggestedSalePrice > 0 ? suggestedSalePrice : Math.round(purchasePrice * 1.15);
        store.products.unshift({
          id: productId,
          uuid: uuid(),
          name_ar: prodName,
          name_en: null,
          category_name: 'موبايلات مستعملة',
          brand_name: input.device_brand || null,
          unit: 'جهاز',
          is_active: 1,
          metadata: {},
          variants: [
            {
              id: variantId,
              uuid: uuid(),
              name: input.device_color || 'مستعمل',
              variant_name: input.device_color || 'مستعمل',
              sale_price: salePrice,
              selling_price: salePrice,
              cost_price: purchasePrice,
              min_stock: 0,
              total_stock: 1,
              barcodes: [imei1],
              primary_barcode: imei1,
              batches: [
                {
                  id: nextSeqId(store, 'batch'),
                  uuid: uuid(),
                  batch_no: purchaseCode,
                  expiry_date: null,
                  unit_cost: purchasePrice,
                  qty_remaining: 1,
                },
              ],
            },
          ],
        });

        if (existingSerial) {
          existingSerial.variantId = variantId;
          existingSerial.imei2 = imei2 || existingSerial.imei2;
          existingSerial.serialNo = input.serial_no || existingSerial.serialNo;
          existingSerial.condition = 'used_good';
          existingSerial.batteryHealth = input.battery_health ?? existingSerial.batteryHealth;
          existingSerial.status = 'in_stock';
          existingSerial.saleItemId = null;
          existingSerial.productName = prodName;
          existingSerial.variantName = input.device_color || 'مستعمل';
          existingSerial.salePrice = salePrice;
        } else {
          store.serials.unshift({
            id: nextSeqId(store, 'serial'),
            uuid: uuid(),
            variantId,
            imei1,
            imei2,
            serialNo: input.serial_no || null,
            condition: 'used_good',
            batteryHealth: input.battery_health ?? null,
            status: 'in_stock',
            warrantyMonths: 1,
            saleItemId: null,
            notes: `شراء مستعمل #${purchaseCode} - البائع: ${input.seller_name}`,
            createdAt: now,
            productName: prodName,
            variantName: input.device_color || 'مستعمل',
            salePrice,
          });
        }
      }

      const activeShift = store.shifts.find((s) => s.status === 'open');
      if (input.deduct_from_cash !== false && activeShift) {
        store.cashMovements.unshift({
          id: nextSeqId(store, 'movement'),
          shift_id: activeShift.id,
          type: 'withdrawal',
          amount: -purchasePrice,
          ref_type: 'used_phone_purchase',
          note: `شراء هاتف مستعمل #${purchaseCode} (${input.device_brand} ${input.device_model}) من ${input.seller_name}`,
          created_at: now,
        });
      }

      const rec = {
        id: nextSeqId(store, 'usedPhone'),
        uuid: recUuid,
        seq_no: seqNo,
        purchase_code: purchaseCode,
        product_id: productId,
        variant_id: variantId,
        created_at: now,
        ...input,
        imei_1: imei1,
        imei_2: imei2,
        purchase_price: purchasePrice,
        suggested_sale_price: suggestedSalePrice,
      };
      store.usedPhonePurchases.unshift(rec);
      queueOp(store, 'used_phone_purchases', recUuid, 'upsert', rec);
      saveAndSync(store);
      return { success: true, data: rec };
    },
    listSerials: async (filters?: any) => {
      const store = readStore();
      let list = (store?.serials || []).map((s: any) => {
        let soldAt: string | null = null;
        let invoiceNo: string | null = null;
        let customerName: string | null = null;
        let warrantyExpiresAt: string | null = null;
        if (s.saleItemId) {
          const sale = (store?.sales || []).find((sl) => (sl.items || []).some((it: any) => it.id === s.saleItemId));
          if (sale) {
            soldAt = sale.created_at;
            invoiceNo = sale.invoice_no;
            customerName = sale.customer_name || null;
            if (s.warrantyMonths > 0) {
              const d = new Date(sale.created_at.replace(' ', 'T'));
              if (!isNaN(d.getTime())) {
                d.setMonth(d.getMonth() + Number(s.warrantyMonths));
                warrantyExpiresAt = d.toISOString().slice(0, 10);
              }
            }
          }
        }
        return { ...s, soldAt, invoiceNo, customerName, warrantyExpiresAt };
      });
      if (filters?.status) list = list.filter((s: any) => s.status === filters.status);
      if (filters?.variantId) list = list.filter((s: any) => s.variantId === filters.variantId);
      if (filters?.search) {
        const q = String(filters.search).trim().toLowerCase();
        list = list.filter(
          (s: any) =>
            s.imei1?.toLowerCase().includes(q) ||
            s.imei2?.toLowerCase().includes(q) ||
            s.serialNo?.toLowerCase().includes(q) ||
            s.productName?.toLowerCase().includes(q)
        );
      }
      return { success: true, data: list };
    },
    searchSerials: async (q: string) => ({
      success: true,
      data: (readStore()?.serials || []).filter((s) => JSON.stringify(s).toLowerCase().includes(String(q || '').toLowerCase())),
    }),
    createSerial: async ({ input }: { input: any }) => {
      const store = readStore();
      if (!store) return { success: false, error: 'لا يوجد متجر مفعل' };
      const imei1 = String(input.imei1 || '').trim();
      const imei2 = input.imei2 ? String(input.imei2).trim() : null;
      if (!imei1) return { success: false, error: 'رقم IMEI الأساسي مطلوب' };
      if (imei2 && imei2 === imei1) return { success: false, error: 'رقم IMEI الثاني لا يمكن أن يطابق الأول' };
      if ((store.serials || []).some((s: any) => s.imei1 === imei1 || s.imei2 === imei1 || (imei2 && (s.imei1 === imei2 || s.imei2 === imei2)))) {
        return { success: false, error: 'رقم IMEI مسجل بالفعل لجهاز آخر' };
      }
      if (input.batteryHealth != null && (input.batteryHealth < 0 || input.batteryHealth > 100)) {
        return { success: false, error: 'نسبة البطارية يجب أن تكون بين 0 و 100' };
      }
      let prod: any = null;
      let variant: any = null;
      for (const p of store.products) {
        const v = (p.variants || []).find((x: any) => x.id === Number(input.variantId));
        if (v) {
          prod = p;
          variant = v;
          break;
        }
      }
      if (!variant) return { success: false, error: 'الصنف المختار غير موجود' };
      const rec = {
        id: nextSeqId(store, 'serial'),
        uuid: uuid(),
        variantId: variant.id,
        imei1,
        imei2,
        serialNo: input.serialNo ? String(input.serialNo).trim() : null,
        condition: input.condition || 'new',
        batteryHealth: input.batteryHealth ?? null,
        status: 'in_stock',
        warrantyMonths: Math.max(0, Number(input.warrantyMonths ?? 12)),
        saleItemId: null,
        notes: input.notes || null,
        createdAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
        productName: prod.name_ar,
        variantName: variant.name || 'الافتراضي',
        salePrice: variant.sale_price || 0,
      };
      store.serials.unshift(rec);
      queueOp(store, 'device_serials', rec.uuid, 'upsert', rec);
      saveAndSync(store);
      return { success: true, data: rec };
    },
    updateSerialStatus: async ({ id, status, saleItemId }: { id: number; status: string; saleItemId?: number | null }) => {
      const store = readStore();
      const s = store?.serials.find((x: any) => x.id === id);
      if (!store || !s) return { success: false, error: 'السيريال غير موجود' };
      s.status = status;
      if (status === 'in_stock' || status === 'returned') {
        s.saleItemId = null;
      } else if (saleItemId !== undefined) {
        s.saleItemId = saleItemId;
      }
      saveAndSync(store);
      return { success: true, data: s };
    },

    // =====================================================
    // Reports, Audit, Backup & Web Printing
    // =====================================================
    getDashboardReport: async () => {
      const store = readStore();
      const today = new Date().toISOString().slice(0, 10);
      const todaySales = (store?.sales || []).filter((s) => s.status === 'completed' && String(s.created_at || '').startsWith(today));
      const today_sales_piasters = todaySales.reduce((acc, s) => acc + (s.total || 0), 0);
      const today_net_profit_piasters = todaySales.reduce(
        (acc, s) => acc + (s.items || []).reduce((k: number, it: any) => k + (it.unit_price - (it.unit_cost || 0)) * (it.qty || 1) - (it.discount_amount || 0), 0),
        0
      );
      const activeShift = store?.shifts.find((s) => s.status === 'open') || null;
      return {
        success: true,
        data: {
          today_sales_piasters,
          today_invoices_count: todaySales.length,
          avg_basket_size_piasters: todaySales.length ? Math.round(today_sales_piasters / todaySales.length) : 0,
          today_net_profit_piasters,
          low_stock_count: (store?.products || []).filter((p) => p.is_active !== 0 && (p.variants?.[0]?.total_stock || 0) <= (p.variants?.[0]?.min_stock || 0)).length,
          expiring_soon_count: 0,
          active_shift: activeShift
            ? {
                id: activeShift.id,
                cashier_name: activeShift.cashier_name || 'الكاشير',
                opened_at: activeShift.opened_at,
                current_cash_piasters: activeShift.opening_balance || 0,
              }
            : null,
          top_products_today: [],
          hourly_sales_today: [],
        },
      };
    },

    getDailyReport: async () => {
      const store = readStore();
      const sales = (store?.sales || []).filter((s) => s.status === 'completed');
      const total_net_sales = sales.reduce((s, x) => s + (x.total || 0), 0);
      const total_discounts = sales.reduce((s, x) => s + (x.discount_amount || 0), 0);
      const total_gross_profit = sales.reduce(
        (s, x) => s + (x.items || []).reduce((k: number, it: any) => k + (it.unit_price - (it.unit_cost || 0)) * it.qty, 0),
        0
      );
      return {
        success: true,
        data: { totals: { total_net_sales, total_invoices: sales.length, total_gross_profit, total_discounts } },
      };
    },

    getProfitLossReport: async () => {
      const store = readStore();
      const sales = (store?.sales || []).filter((s) => s.status === 'completed');
      const gross_sales = sales.reduce((s, x) => s + (x.total || 0), 0);
      const sales_returns = (store?.returns || []).reduce((s, r) => s + (r.total_refund || 0), 0);
      const cogs = sales.reduce(
        (s, x) => s + (x.items || []).reduce((k: number, it: any) => k + (it.unit_cost || 0) * (it.qty || 1), 0),
        0
      );
      const gross_profit = gross_sales - sales_returns - cogs;
      const wallet_commissions_revenue = (store?.walletTransactions || []).reduce(
        (s, t) => s + Number(t.fee_commission || 0),
        0
      );
      const expenses = (store?.cashMovements || []).filter((m) => m.type === 'expense').reduce((s, m) => s + Math.abs(m.amount), 0);
      return {
        success: true,
        data: {
          gross_sales,
          sales_returns,
          net_revenue: gross_sales - sales_returns,
          cogs,
          gross_profit,
          wallet_commissions_revenue,
          operating_expenses_total: expenses,
          net_profit: gross_profit + wallet_commissions_revenue - expenses,
        },
      };
    },

    getCashFlowReport: async () => {
      const store = readStore();
      const movs = store?.cashMovements || [];
      const sumBy = (pred: (m: any) => boolean) => movs.filter(pred).reduce((s, m) => s + Math.abs(m.amount || 0), 0);
      const cash_sales = sumBy((m) => m.type === 'sale');
      const wallet_cash_in = sumBy((m) => m.type === 'deposit' && m.ref_type === 'wallet_cash_in');
      const cash_deposits = sumBy((m) => m.type === 'deposit' && m.ref_type !== 'wallet_cash_in');
      const cash_refunds = sumBy((m) => m.type === 'refund' && !['sale_void', 'repair_cancel'].includes(m.ref_type));
      const operating_expenses = sumBy((m) => m.type === 'expense');
      const cash_purchases = sumBy((m) => m.type === 'withdrawal' && ['purchase', 'used_phone_purchase'].includes(m.ref_type));
      const wallet_cash_out = sumBy((m) => m.type === 'withdrawal' && m.ref_type === 'wallet_cash_out');
      const cash_withdrawals = sumBy((m) => m.type === 'withdrawal' && !['purchase', 'used_phone_purchase', 'wallet_cash_out', 'supplier_payment'].includes(m.ref_type));
      const total_inflow = cash_sales + wallet_cash_in + cash_deposits;
      const total_outflow = cash_refunds + operating_expenses + cash_purchases + wallet_cash_out + cash_withdrawals;
      return {
        success: true,
        data: {
          inflows: { cash_sales, customer_debt_collections: 0, cash_deposits, wallet_cash_in, total_inflow },
          outflows: { cash_refunds, operating_expenses, supplier_debt_payments: 0, cash_purchases, wallet_cash_out, cash_withdrawals, total_outflow },
          net_cash_flow: total_inflow - total_outflow,
        },
      };
    },

    getPaymentMethodsReport: async () => {
      const store = readStore();
      const map: Record<string, number> = { cash: 0, card: 0, wallet: 0, credit: 0 };
      for (const s of store?.sales || []) {
        for (const p of s.payments || []) {
          map[p.method] = (map[p.method] || 0) + (p.amount || 0);
        }
      }
      return { success: true, data: Object.entries(map).map(([method, amount_piasters]) => ({ method, amount_piasters })) };
    },

    getProductPerformanceReport: async () => {
      const store = readStore();
      const agg = new Map<string, { product_name: string; units_sold: number; revenue_piasters: number }>();
      for (const s of store?.sales || []) {
        for (const it of s.items || []) {
          const cur = agg.get(it.product_name) || { product_name: it.product_name, units_sold: 0, revenue_piasters: 0 };
          cur.units_sold += it.qty || 0;
          cur.revenue_piasters += Math.round((it.unit_price || 0) * (it.qty || 0));
          agg.set(it.product_name, cur);
        }
      }
      return { success: true, data: Array.from(agg.values()) };
    },

    listAuditLogs: async () => ({ success: true, data: readStore()?.auditLogs || [] }),
    listBackups: async () => ({ success: true, data: readStore()?.backups || [] }),
    createBackup: async () => {
      const store = readStore();
      if (!store) return { success: false };
      const snap = JSON.stringify(store);
      const entry = {
        filePath: `local-web://systemat_${store.tenant.id}_${Date.now()}.json`,
        sizeBytes: snap.length,
        createdAt: new Date().toISOString(),
        snapshot: snap,
      };
      store.backups.unshift(entry);
      if (store.backups.length > 10) store.backups.length = 10;
      saveAndSync(store);
      return { success: true, data: entry };
    },
    verifyIntegrity: async () => ({ success: true, data: { ok: true, details: 'OK (Mobile/Web Store)' } }),
    getBackupScheduleStatus: async () => ({ success: true, data: { totalBackups: readStore()?.backups.length || 0 } }),

    getSystemPrinters: async () => ({ success: true, data: [] }),
    printReceipt: async () => {
      if (typeof window !== 'undefined' && window.print) window.print();
      return { success: true };
    },
    printRepairReceipt: async () => {
      if (typeof window !== 'undefined' && window.print) window.print();
      return { success: true };
    },

    cloudGetStatus: async () => ({ success: true, data: buildSyncSnapshot() }),
    cloudListBackups: async () => ({ success: true, data: [] }),
  };
}
