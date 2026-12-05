import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/main/db/migrator';
import { TenantAuthService } from '../../src/main/services/tenant-auth.service';
import { SyncEngineService } from '../../src/main/sync/sync-engine.service';
import { SessionService } from '../../src/main/services/session.service';
import { AuditService } from '../../src/main/services/audit.service';
import {
  handleSuperAdminAction,
  signAdminToken,
  SuperAdminEnvConfig,
  verifyAdminToken,
} from '../../scripts/super-admin-core';
import { TenantRevokedEvent } from '../../src/shared/types/systemat.types';

describe('Super-Admin Stateless Auth & Instant Remote Ban Wipe', () => {
  const mockEnv: SuperAdminEnvConfig = {
    supabaseUrl: 'https://example.supabase.co',
    supabaseAnonKey: 'anon-key',
    serviceRoleKey: 'service-role-secret',
    adminEmail: 'admin@systemat.com',
    adminUsername: 'superadmin',
    adminPassword: 'StrongPassword@2026!',
    adminPin: '7531',
  };

  let db: Database.Database;
  let syncEngine: SyncEngineService;
  let sessionService: SessionService;
  let tenantAuth: TenantAuthService;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    runMigrations(db);
    syncEngine = new SyncEngineService(db);
    sessionService = new SessionService();
    tenantAuth = new TenantAuthService(db, syncEngine, sessionService, new AuditService(db));
  });

  afterEach(() => {
    db.close();
  });

  test('توقيع والتحقق من توكن السوبر أدمن بدون حالة (Stateless HMAC) ورفض التلاعب أو انتهاء الصلاحية', () => {
    const validToken = signAdminToken(
      {
        authenticated: true,
        email: mockEnv.adminEmail,
        username: mockEnv.adminUsername,
        authMode: 'env',
        hasServiceRole: true,
        loggedInAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      mockEnv
    );

    const verified = verifyAdminToken(validToken, mockEnv);
    expect(verified?.authenticated).toBe(true);
    expect(verified?.email).toBe('admin@systemat.com');

    // رفض التوكن المعدل
    expect(verifyAdminToken(`${validToken}x`, mockEnv)).toBeNull();

    // رفض التوكن منتهي الصلاحية
    const expiredToken = signAdminToken(
      {
        authenticated: true,
        email: mockEnv.adminEmail,
        username: mockEnv.adminUsername,
        authMode: 'env',
        hasServiceRole: true,
        loggedInAt: new Date(Date.now() - 120_000).toISOString(),
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      },
      mockEnv
    );
    expect(verifyAdminToken(expiredToken, mockEnv)).toBeNull();
  });

  test('تسجيل دخول السوبر أدمن عبر النواة المشتركة والتحقق من الجلسة ورفض الطلبات غير المصرح بها', async () => {
    const unauth = await handleSuperAdminAction({
      action: 'overview',
      method: 'GET',
      token: '',
      payload: {},
      env: mockEnv,
    });
    expect(unauth.status).toBe(401);
    expect(unauth.body.error).toBe('SUPER_ADMIN_UNAUTHORIZED');

    const badLogin = await handleSuperAdminAction({
      action: 'login',
      method: 'POST',
      token: '',
      payload: { identifier: 'superadmin', password: 'wrong', pin: '7531' },
      env: mockEnv,
    });
    expect(badLogin.status).toBe(401);

    const okLogin = await handleSuperAdminAction({
      action: 'login',
      method: 'POST',
      token: '',
      payload: { identifier: 'admin@systemat.com', password: mockEnv.adminPassword, pin: '7531' },
      env: mockEnv,
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.success).toBe(true);
    expect(typeof okLogin.body.token).toBe('string');

    const sessRes = await handleSuperAdminAction({
      action: 'session',
      method: 'GET',
      token: String(okLogin.body.token),
      payload: {},
      env: mockEnv,
    });
    expect(sessRes.status).toBe(200);
    expect((sessRes.body.data as any)?.authenticated).toBe(true);
  });

  test('المسح الفوري الكامل للبيانات المحلية وإطلاق إشعار tenant:revoked عند حظر الحساب', async () => {
    // تجهيز بيانات متجر ومستخدم وجلسة نشطة
    db.prepare(
      "INSERT INTO users (uuid, username, display_name, password_hash, pin_hash, role, is_active, created_at, updated_at) VALUES ('u-1', 'store_owner', 'صاحب المحل', 'hash', 'pin', 'owner', 1, datetime('now'), datetime('now'))"
    ).run();
    db.prepare(
      "INSERT INTO categories (uuid, name, is_active, created_at, updated_at) VALUES ('cat-1', 'موبايلات', 1, datetime('now'), datetime('now'))"
    ).run();
    syncEngine.setTenantContext('11111111-1111-1111-1111-111111111111', 'mobile_shop');

    const events: TenantRevokedEvent[] = [];
    const unsubscribe = tenantAuth.onTenantRevoked((ev) => events.push(ev));

    const result = await tenantAuth.enforceRemoteRevocationAndWipe('ACCOUNT_SUSPENDED');
    unsubscribe();

    expect(result.reason).toBe('ACCOUNT_SUSPENDED');
    expect(events.length).toBe(1);
    expect(events[0].tenantId).toBe('11111111-1111-1111-1111-111111111111');

    // التأكد من مسح كافة المستخدمين والتصنيفات وسياق المتجر بالكامل
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const catCount = (db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
    expect(userCount).toBe(0);
    expect(catCount).toBe(0);
    expect(syncEngine.getTenantId()).toBeNull();
  });
});
