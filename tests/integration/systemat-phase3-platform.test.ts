import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  SuperAdminService,
  generateSystematLicenseKey,
  getDefaultModulesForBusiness,
} from '../../src/main/services/super-admin.service';

describe('Systemat Phase 3 — لوحة السوبر أدمن المدمجة بـ TypeScript، التجاوب مع الموبايل، واللون الأبيض الهادئ', () => {
  const rootDir = path.resolve(__dirname, '../..');
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    'SUPER_ADMIN_EMAIL',
    'SUPER_ADMIN_USERNAME',
    'SUPER_ADMIN_PASSWORD',
    'SUPER_ADMIN_PIN',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ];

  beforeEach(() => {
    for (const k of envKeys) {
      savedEnv[k] = process.env[k];
    }
    process.env.SUPER_ADMIN_EMAIL = 'test-admin@systemat.com';
    process.env.SUPER_ADMIN_USERNAME = 'testadmin';
    process.env.SUPER_ADMIN_PASSWORD = 'StrongTestPassword@2026';
    process.env.SUPER_ADMIN_PIN = '2468';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-test-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-secret-key';
  });

  afterEach(() => {
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = savedEnv[k];
      }
    }
  });

  test('ملف package.json يحمل هوية ومعرفات منصة سيستمات v3.0.0 وأوامر الموبايل والأدمن المدمج', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('systemat-platform');
    expect(pkg.version).toBe('3.0.0');
    expect(pkg.build.appId).toBe('com.systemat.platform');
    expect(pkg.build.productName).toContain('Systemat');
    expect(pkg.scripts['dev:mobile']).toContain('--host');
    expect(pkg.scripts.admin).toMatch(/(\/#\/admin|\/super-admin)/);
  });

  test('إزالة ملفات الأدمن القديمة (HTML/JS) وتوفر لوحة الأدمن المدمجة بالكامل بـ TypeScript داخل البرنامج', () => {
    expect(fs.existsSync(path.join(rootDir, 'admin-portal.html'))).toBe(false);
    expect(fs.existsSync(path.join(rootDir, 'admin-server.js'))).toBe(false);

    const requiredTsFiles = [
      'src/shared/types/admin.types.ts',
      'src/main/services/super-admin.service.ts',
      'src/main/ipc/handlers/super-admin.ipc.ts',
      'scripts/admin-vite-bridge.ts',
      'src/renderer/features/admin/adminApi.ts',
      'src/renderer/features/admin/AdminLoginGate.tsx',
      'src/renderer/features/admin/AdminModals.tsx',
      'src/renderer/features/admin/AdminPortalPage.tsx',
      'src/renderer/features/admin/admin.css',
    ];
    for (const relPath of requiredTsFiles) {
      expect(fs.existsSync(path.join(rootDir, relPath))).toBe(true);
    }

    const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
    expect(envExample).toContain('SUPER_ADMIN_EMAIL');
    expect(envExample).toContain('SUPER_ADMIN_USERNAME');
    expect(envExample).toContain('SUPER_ADMIN_PASSWORD');
    expect(envExample).toContain('SUPER_ADMIN_PIN');
  });

  test('SuperAdminService تتحقق من بيانات .env مع حماية PIN والقفل التلقائي دون تسريب الأسرار', async () => {
    const svc = new SuperAdminService();

    // 1. فحص envInfo بدون تسريب أي كلمة مرور أو مفتاح خام
    const envInfo = svc.getEnvInfo();
    const serialized = JSON.stringify(envInfo);
    expect(envInfo.isEnvConfigured).toBe(true);
    expect(envInfo.requiresPin).toBe(true);
    expect(envInfo.hasServiceRoleKey).toBe(true);
    expect(serialized).not.toContain('StrongTestPassword@2026');
    expect(serialized).not.toContain('2468');
    expect(serialized).not.toContain('service-role-secret-key');

    // 2. منع استدعاء العمليات الإدارية بدون تسجيل دخول
    expect(() => svc.getLocalMachineOverview()).toThrow('SUPER_ADMIN_UNAUTHORIZED');

    // 3. رفض كلمة مرور خاطئة
    const badPass = await svc.login({
      identifier: 'test-admin@systemat.com',
      password: 'wrong-password',
      pin: '2468',
    });
    expect(badPass.success).toBe(false);
    expect(svc.getSession()).toBeNull();

    // 4. رفض PIN خاطئ
    const badPin = await svc.login({
      identifier: 'testadmin',
      password: 'StrongTestPassword@2026',
      pin: '0000',
    });
    expect(badPin.success).toBe(false);

    // 5. تسجيل دخول ناجح بالبريد الإلكتروني و PIN
    const okEmail = await svc.login({
      identifier: 'test-admin@systemat.com',
      password: 'StrongTestPassword@2026',
      pin: '2468',
    });
    expect(okEmail.success).toBe(true);
    expect(okEmail.session?.authMode).toBe('env');
    expect(svc.getSession()?.email).toBe('test-admin@systemat.com');
    expect(svc.getSessionToken()).toBeTruthy();

    // 6. تسجيل الخروج ثم الدخول باسم المستخدم
    svc.logout();
    expect(svc.getSession()).toBeNull();
    const okUser = await svc.login({
      identifier: 'testadmin',
      password: 'StrongTestPassword@2026',
      pin: '2468',
    });
    expect(okUser.success).toBe(true);

    // 7. فحص التجميد بعد 5 محاولات فاشلة متتالية
    svc.logout();
    for (let i = 0; i < 5; i++) {
      await svc.login({
        identifier: 'testadmin',
        password: 'invalid',
        pin: '2468',
      });
    }
    const lockedAttempt = await svc.login({
      identifier: 'testadmin',
      password: 'StrongTestPassword@2026',
      pin: '2468',
    });
    expect(lockedAttempt.success).toBe(false);
    expect(lockedAttempt.lockedUntil).toBeTruthy();
  });

  test('توليد التراخيص والوحدات الافتراضية للأنظمة الثلاثة يعمل بدقة', () => {
    const key = generateSystematLicenseKey();
    expect(key).toMatch(/^SYS-\d{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const mobileModules = getDefaultModulesForBusiness('mobile_shop');
    expect(mobileModules).toContain('repairs');
    expect(mobileModules).toContain('imei_tracking');

    const vetModules = getDefaultModulesForBusiness('vet_pharmacy');
    expect(vetModules).toContain('batches_fefo');
    expect(vetModules).toContain('vet_prescriptions');

    const retailModules = getDefaultModulesForBusiness('general_retail');
    expect(retailModules).toContain('pos');
    expect(retailModules).not.toContain('repairs');
  });

  test('الثيم الافتراضي أبيض هادئ مريح للعين والتطبيق متجاوب بالكامل للموبايل', () => {
    const indexHtml = fs.readFileSync(path.join(rootDir, 'src/renderer/index.html'), 'utf8');
    const globalCss = fs.readFileSync(path.join(rootDir, 'src/renderer/styles/index.css'), 'utf8');
    const contextTsx = fs.readFileSync(path.join(rootDir, 'src/renderer/lib/SystematContext.tsx'), 'utf8');
    const adminCss = fs.readFileSync(path.join(rootDir, 'src/renderer/features/admin/admin.css'), 'utf8');
    const landingHtml = fs.readFileSync(path.join(rootDir, 'landing/index.html'), 'utf8');

    // اللون الأبيض الهادئ هو الافتراضي في البرنامج وصفحة الهبوط
    expect(indexHtml).toContain('data-theme="light"');
    expect(indexHtml).toContain('viewport-fit=cover');
    expect(globalCss).toContain('--bg-app: #EFF1F4');
    expect(globalCss).toContain('--bg-surface: #F9FAFB');
    expect(contextTsx).toContain("return 'light'");

    // قواعد التجاوب الكامل للموبايل
    expect(globalCss).toContain('.app-mobile-bottom-nav');
    expect(globalCss).toContain('.pos-mobile-switcher');
    expect(globalCss).toContain('.resp-grid-4');
    expect(globalCss).toContain('@media (max-width: 768px)');
    expect(adminCss).toContain('.sa-mobile-menu-btn');
    expect(adminCss).toContain('@media (max-width: 640px)');

    // صفحة الهبوط المستقلة
    expect(landingHtml).toContain('systemat_register_tenant');
    expect(landingHtml).toContain('[data-theme="light"]');
    expect(landingHtml).toContain('--primitive-canvas-light: #EFF2F1');
    expect(landingHtml).toContain('Mobix');
    expect(landingHtml).toContain('Vetra');
    expect(landingHtml).toContain('Systemat Retail');
    expect(landingHtml).not.toContain('#FFB800');
  });
});
