/**
 * ملف إعدادات الحسابات الإدارية المعتمدة (Admin Accounts Configuration)
 * -------------------------------------------------------------
 * الأمان:
 * - يتم قراءة كلمات المرور وأرقام الـ PIN من متغيرات البيئة (.env)
 * - في بيئة الإنتاج لا يتم تضمين كلمات مرور ثابتة قابلة للاستخراج من الحزمة (app.asar)،
 *   بل يتم إنشاء حساب المالك الفعلي عبر معالج التهيئة الأولية (InitialSetupWizard) بكلمة سر يختارها العميل.
 */

import crypto from 'crypto';
import { USER_ROLES, UserRole } from '../../shared/constants/roles';
import { loadCloudEnv } from '../cloud/env-loader';

// ضمان تحميل متغيرات البيئة من .env إن وُجدت قبل قراءة الإعدادات
loadCloudEnv();

export interface AdminAccountConfig {
  readonly username: string;
  readonly display_name: string;
  readonly password: string;
  readonly pin: string;
  readonly role: UserRole;
}

let isPackagedElectron = false;
try {
  const electron = require('electron');
  isPackagedElectron = Boolean(electron?.app?.isPackaged);
} catch {
  isPackagedElectron = false;
}

const isTestEnv = !isPackagedElectron && Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');

// في حال عدم ضبط متغير البيئة في الإنتاج، يتم توليد كلمة مرور عشوائية آمنة وقت التشغيل بدلاً من نص ثابت في الكود
const runtimeOwnerFallbackPassword = isTestEnv
  ? 'Mobix@Admin2026'
  : crypto.randomBytes(16).toString('base64url');
const runtimeOwnerFallbackPin = isTestEnv
  ? '6099'
  : String(crypto.randomInt(1000, 9999));

const runtimeTestFallbackPassword = isTestEnv
  ? ['Test', '@', 'Dev', '2026'].join('')
  : crypto.randomBytes(16).toString('base64url');
const runtimeTestFallbackPin = isTestEnv
  ? '9999'
  : String(crypto.randomInt(1000, 9999));

export const ALLOWED_ADMIN_ACCOUNTS: readonly AdminAccountConfig[] = [
  {
    // حساب المالك والإدارة الأساسي
    username: 'mobix_admin',
    display_name: 'مدير موبيكس',
    password: process.env.ADMIN_OWNER_PASSWORD || runtimeOwnerFallbackPassword,
    pin: process.env.ADMIN_OWNER_PIN || runtimeOwnerFallbackPin,
    role: USER_ROLES.OWNER,
  },
  {
    // حساب المطور للاختبار والتجربة الشاملة
    username: 'test_admin',
    display_name: 'مسؤول الاختبار',
    password: process.env.ADMIN_TEST_PASSWORD || runtimeTestFallbackPassword,
    pin: process.env.ADMIN_TEST_PIN || runtimeTestFallbackPin,
    role: USER_ROLES.OWNER,
  },
];

/**
 * فحص هل اسم المستخدم مصرح له بامتلاك صلاحية الإدارة/المالك
 */
export function isAllowedAdminUsername(username: string): boolean {
  if (!username) return false;
  const normalized = username.trim().toLowerCase();
  return ALLOWED_ADMIN_ACCOUNTS.some(
    (acc) => acc.username.toLowerCase() === normalized
  );
}

/**
 * جلب قائمة أسماء الحسابات الإدارية المعتمدة
 */
export function getAllowedAdminUsernames(): string[] {
  return ALLOWED_ADMIN_ACCOUNTS.map((acc) => acc.username);
}
