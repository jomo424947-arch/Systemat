/**
 * الإعدادات السحابية العامة الموحدة لمنصة سيستمات (Systemat Public Cloud & Release Config)
 * - تحتوي فقط على المفاتيح العامة القابلة للنشر (Publishable / Anon Key المحمية بـ RLS)
 * - يمنع تماماً وضع أي مفاتيح سرية (service_role أو client_secret) في هذا الملف
 */

export interface PublicDownloadLinks {
  winX64: string;
  winIa32: string;
  winPortable: string;
  androidApk: string;
}

export interface SystematPublicCloudConfig {
  url: string;
  anonKey: string;
  appUrl: string;
  authApiBase: string;
  supportEmail: string;
  supportWhatsapp: string;
  downloads: PublicDownloadLinks;
}

export const DEFAULT_SUPABASE_URL = 'https://juhhqychhdhxonmvkvpt.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_t1HPhjfv2bE90mV4VTedVw_XGuoM0qk';

declare const __SYSTEMAT_PUBLIC_CLOUD__: Partial<SystematPublicCloudConfig> | undefined;

export function getPublicCloudConfig(): SystematPublicCloudConfig {
  const injected =
    typeof __SYSTEMAT_PUBLIC_CLOUD__ !== 'undefined' && __SYSTEMAT_PUBLIC_CLOUD__
      ? __SYSTEMAT_PUBLIC_CLOUD__
      : undefined;

  const browserOrigin =
    typeof window !== 'undefined' &&
    window.location &&
    (window.location.protocol === 'https:' || window.location.protocol === 'http:') &&
    !window.location.hostname.includes('localhost')
      ? window.location.origin
      : '';

  const url = (injected?.url || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (injected?.anonKey || DEFAULT_SUPABASE_ANON_KEY).trim();
  const appUrl = (injected?.appUrl || browserOrigin || '').trim().replace(/\/+$/, '');
  const authApiBase = (injected?.authApiBase || appUrl || '').trim().replace(/\/+$/, '');

  return {
    url,
    anonKey,
    appUrl,
    authApiBase,
    supportEmail: (injected?.supportEmail || 'support@systemat.app').trim(),
    supportWhatsapp: (injected?.supportWhatsapp || '').trim(),
    downloads: {
      winX64: injected?.downloads?.winX64 || '/downloads/Systemat-Setup-3.0.0-x64.exe',
      winIa32: injected?.downloads?.winIa32 || '/downloads/Systemat-Setup-3.0.0-ia32.exe',
      winPortable: injected?.downloads?.winPortable || '/downloads/Systemat-Portable-3.0.0-x64.exe',
      androidApk: injected?.downloads?.androidApk || '/downloads/Systemat-v3.0.0-Android.apk',
    },
  };
}

/**
 * تنسيق كود التفعيل تلقائياً أثناء الكتابة (مثال: SYS-2026-AB12-CD34)
 */
export function normalizeActivationCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9-]/g, '');
}
