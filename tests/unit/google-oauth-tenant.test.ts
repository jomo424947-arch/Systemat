import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import { runMigrations } from '../../src/main/db/migrator';
import { SyncEngineService } from '../../src/main/sync/sync-engine.service';

const mockSignInWithGoogle = vi.fn();
const mockSetSession = vi.fn();
const mockRpc = vi.fn();
const mockSaveCloudSession = vi.fn();

vi.mock('../../src/main/cloud/google-oauth.service', () => ({
  signInWithGoogle: (...args: any[]) => mockSignInWithGoogle(...args),
  cancelGoogleSignIn: vi.fn(),
}));

vi.mock('../../src/main/cloud/supabase-client', () => ({
  getCloudConfig: () => ({
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'anon-key',
    isConfigured: true,
  }),
  getSupabaseClient: () => ({
    auth: {
      setSession: (...args: any[]) => mockSetSession(...args),
      signOut: vi.fn(),
    },
    rpc: (...args: any[]) => mockRpc(...args),
  }),
  saveCloudSession: (...args: any[]) => mockSaveCloudSession(...args),
  ensureCloudSession: async () => ({ client: null, authenticated: false }),
}));

import { TenantAuthService } from '../../src/main/services/tenant-auth.service';
import { AuthService } from '../../src/main/services/auth.service';

describe('Google OAuth Registration & Account Verification', () => {
  let db: Database.Database;

  beforeEach(() => {
    vi.clearAllMocks();
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
    mockSetSession.mockResolvedValue({ data: {}, error: null });
  });

  afterEach(() => {
    db.close();
  });

  test('يرفض حساب جوجل غير المؤكد (بدون email_confirmed_at أو email_verified)', async () => {
    mockSignInWithGoogle.mockResolvedValue({
      success: true,
      session: {
        access_token: 'tok-1',
        refresh_token: 'ref-1',
        user: {
          id: crypto.randomUUID(),
          email: 'unverified@gmail.com',
          email_confirmed_at: null,
          user_metadata: { email_verified: false },
        },
      },
    });

    const syncEngine = new SyncEngineService(db);
    vi.spyOn(syncEngine, 'syncNow').mockResolvedValue({ success: true, pushedCount: 0, pulledCount: 0, failedCount: 0 });
    const tenantAuth = new TenantAuthService(db, syncEngine);

    const verifyRes = await tenantAuth.verifyGoogleAccount();
    expect(verifyRes.success).toBe(false);
    expect(verifyRes.error).toContain('مؤكد');
  });

  test('يؤكد حساب جوجل أولاً ثم ينشئ المتجر بدون فتح المتصفح مرة ثانية ويسمح بالدخول بالـ PIN', async () => {
    const tenantId = crypto.randomUUID();
    mockSignInWithGoogle.mockResolvedValue({
      success: true,
      session: {
        access_token: 'tok-verified',
        refresh_token: 'ref-verified',
        user: {
          id: crypto.randomUUID(),
          email: 'jomo4249@gmail.com',
          email_confirmed_at: new Date().toISOString(),
          user_metadata: {
            email_verified: true,
            full_name: 'محمد الجوكر',
          },
        },
      },
    });

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'systemat_get_my_tenant') {
        return { data: { error: 'TENANT_NOT_FOUND', message: 'لا يوجد متجر' }, error: null };
      }
      if (fnName === 'systemat_register_tenant') {
        return {
          data: {
            ok: true,
            already_exists: false,
            tenant: {
              id: tenantId,
              store_name: 'الجوكر فون',
              owner_name: 'محمد الجوكر',
              owner_email: 'jomo4249@gmail.com',
              business_type: 'mobile_shop',
              language: 'ar',
              theme: 'dark',
              subscription_status: 'trial',
              plan_name: 'trial',
              license_key: 'SYS-2026-ABCD-1234',
              max_devices: 2,
            },
          },
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const syncEngine = new SyncEngineService(db);
    vi.spyOn(syncEngine, 'syncNow').mockResolvedValue({ success: true, pushedCount: 0, pulledCount: 0, failedCount: 0 });
    const tenantAuth = new TenantAuthService(db, syncEngine);

    // 1) خطوة تأكيد الحساب بجوجل
    const verifyRes = await tenantAuth.verifyGoogleAccount();
    expect(verifyRes.success).toBe(true);
    expect(verifyRes.email).toBe('jomo4249@gmail.com');
    expect(verifyRes.fullName).toBe('محمد الجوكر');
    expect(verifyRes.emailVerified).toBe(true);
    expect(verifyRes.hasExistingTenant).toBe(false);
    expect(mockSignInWithGoogle).toHaveBeenCalledTimes(1);

    // 2) خطوة إنشاء المحل باستخدام الجلسة المؤكدة مسبقاً (بدون فتح المتصفح مرة ثانية)
    const regRes = await tenantAuth.googleAuthStore({
      mode: 'register',
      pin: '2580',
      storeName: 'الجوكر فون',
      storePhone: '01098213323',
      storeAddress: 'أسيوط',
      businessType: 'mobile_shop',
      language: 'ar',
      theme: 'dark',
      useVerifiedSession: true,
    });

    expect(regRes.success).toBe(true);
    expect(mockSignInWithGoogle).toHaveBeenCalledTimes(1); // لم يُفتح المتصفح مرة ثانية
    expect(regRes.tenant?.owner_email).toBe('jomo4249@gmail.com');
    expect(regRes.tenant?.store_name).toBe('الجوكر فون');
    expect(regRes.user?.display_name).toBe('محمد الجوكر');

    // 3) التأكد من عمل الدخول المحلي بكود الـ PIN 2580
    const authService = new AuthService(db);
    const pinLogin = await authService.loginWithPin('2580');
    expect(pinLogin).not.toBeNull();
    expect(pinLogin!.id).toBe(regRes.user!.id);
    expect(pinLogin!.role).toBe('owner');
  });
});
