/**
 * سياق منصة سيستمات الموحد (Systemat Platform Context)
 * يدير على مستوى التطبيق بالكامل:
 * - المظهر الهادئ (Dark / Light Mode) مع مزامنة فورية لـ document.documentElement[data-theme]
 * - اللغة والاتجاه (Arabic RTL / English LTR) مع مزامنة document.documentElement.dir
 * - هوية المتجر ونوع نشاطه (mobile_shop / vet_pharmacy / general_retail) ووحداته المفعلة
 * - حالة المزامنة السحابية اللحظية (Online / Offline / Syncing / Pending count)
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  AppLanguage,
  AppTheme,
  BusinessType,
  SyncStatusSnapshot,
  TenantProfile,
} from '../../shared/types/systemat.types';
import { BusinessModuleConfig, getBusinessConfig } from '../../shared/modules/business-registry';
import { configureMoneyFormat } from '../../shared/utils/money';
import { translate, TranslationKey } from '../i18n/translations';
import { api } from './api';

export interface SystematContextValue {
  tenant: TenantProfile | null;
  setTenant: (profile: TenantProfile | null) => void;
  businessType: BusinessType;
  businessConfig: BusinessModuleConfig;
  language: AppLanguage;
  isRtl: boolean;
  theme: AppTheme;
  isDark: boolean;
  syncStatus: SyncStatusSnapshot;
  setLanguage: (lang: AppLanguage) => void;
  toggleLanguage: () => void;
  setTheme: (theme: AppTheme) => void;
  toggleTheme: () => void;
  syncNow: () => Promise<void>;
  refreshTenant: () => Promise<void>;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  bi: (arText: string, enText: string) => string;
}

const DEFAULT_SYNC_STATUS: SyncStatusSnapshot = {
  state: 'idle',
  isOnline: false,
  isConfigured: false,
  tenantId: null,
  pendingCount: 0,
  failedCount: 0,
  lastSyncedAt: null,
  lastPulledAt: null,
  lastError: null,
};

const SystematContext = createContext<SystematContextValue | null>(null);

function readStoredLang(): AppLanguage {
  try {
    const saved = localStorage.getItem('systemat_lang');
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // ignore
  }
  return 'ar';
}

function readStoredTheme(): AppTheme {
  try {
    const saved = localStorage.getItem('systemat_theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function SystematProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [tenant, setTenantState] = useState<TenantProfile | null>(null);
  const [language, setLanguageState] = useState<AppLanguage>(readStoredLang);
  const [theme, setThemeState] = useState<AppTheme>(readStoredTheme);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(DEFAULT_SYNC_STATUS);

  // تطبيق السمة والاتجاه فوراً على عنصر الجذر <html>
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-theme', theme);
    html.setAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
    html.setAttribute('lang', language);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'dark' ? '#13121A' : '#EFF1F4');
    }
    try {
      localStorage.setItem('systemat_theme', theme);
      localStorage.setItem('systemat_lang', language);
    } catch {
      // ignore
    }
  }, [theme, language]);

  // تحميل ملف المتجر وحالة المزامنة عند بدء التشغيل
  const refreshTenant = useCallback(async () => {
    try {
      if (api?.getTenantProfile) {
        const res = await api.getTenantProfile();
        if (res?.success && res.data) {
          const prof = res.data as TenantProfile;
          setTenantState(prof);
          if (prof.currency) {
            configureMoneyFormat(prof.currency);
          }
          if (prof.language === 'ar' || prof.language === 'en') {
            setLanguageState(prof.language);
          }
          if (prof.theme === 'light' || prof.theme === 'dark') {
            setThemeState(prof.theme);
          }
        }
      }
      if (api?.getSettings) {
        const sRes = await api.getSettings();
        const settingsData = (sRes as any)?.data ?? sRes;
        if (settingsData && typeof settingsData === 'object') {
          const curr = settingsData.currency || settingsData.currency_symbol;
          const dec = settingsData.decimal_places !== undefined ? Number(settingsData.decimal_places) : undefined;
          if (curr || dec !== undefined) {
            configureMoneyFormat(curr, Number.isFinite(dec) ? dec : undefined);
          }
        }
      }
      if (api?.getSyncStatus) {
        const st = await api.getSyncStatus();
        if (st?.success && st.data) {
          setSyncStatus(st.data as SyncStatusSnapshot);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshTenant();

    if (api?.onSyncStatusChanged) {
      return api.onSyncStatusChanged((nextStatus) => {
        setSyncStatus(nextStatus);
      });
    }
  }, [refreshTenant]);

  const setTenant = useCallback((profile: TenantProfile | null) => {
    setTenantState(profile);
    if (profile) {
      if (profile.currency) {
        configureMoneyFormat(profile.currency);
      }
      if (profile.language === 'ar' || profile.language === 'en') {
        setLanguageState(profile.language);
      }
      if (profile.theme === 'light' || profile.theme === 'dark') {
        setThemeState(profile.theme);
      }
    }
  }, []);

  const setLanguage = useCallback((nextLang: AppLanguage) => {
    setLanguageState(nextLang);
    api?.updateTenantPreferences?.({ language: nextLang }).catch(() => {});
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguageState((prev) => {
      const next: AppLanguage = prev === 'ar' ? 'en' : 'ar';
      api?.updateTenantPreferences?.({ language: next }).catch(() => {});
      return next;
    });
  }, []);

  const setTheme = useCallback((nextTheme: AppTheme) => {
    setThemeState(nextTheme);
    api?.updateTenantPreferences?.({ theme: nextTheme }).catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AppTheme = prev === 'dark' ? 'light' : 'dark';
      api?.updateTenantPreferences?.({ theme: next }).catch(() => {});
      return next;
    });
  }, []);

  const syncNow = useCallback(async () => {
    try {
      if (api?.syncNow) {
        await api.syncNow();
        if (api?.getSyncStatus) {
          const st = await api.getSyncStatus();
          if (st?.success && st.data) setSyncStatus(st.data as SyncStatusSnapshot);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const businessType: BusinessType = tenant?.business_type || 'mobile_shop';
  const businessConfig = useMemo(() => getBusinessConfig(businessType), [businessType]);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(language, key, vars),
    [language]
  );

  const bi = useCallback(
    (arText: string, enText: string) => (language === 'en' ? enText : arText),
    [language]
  );

  const value = useMemo<SystematContextValue>(
    () => ({
      tenant,
      setTenant,
      businessType,
      businessConfig,
      language,
      isRtl: language === 'ar',
      theme,
      isDark: theme === 'dark',
      syncStatus,
      setLanguage,
      toggleLanguage,
      setTheme,
      toggleTheme,
      syncNow,
      refreshTenant,
      t,
      bi,
    }),
    [
      tenant,
      setTenant,
      businessType,
      businessConfig,
      language,
      theme,
      syncStatus,
      setLanguage,
      toggleLanguage,
      setTheme,
      toggleTheme,
      syncNow,
      refreshTenant,
      t,
      bi,
    ]
  );

  return <SystematContext.Provider value={value}>{children}</SystematContext.Provider>;
}

export function useSystemat(): SystematContextValue {
  const ctx = useContext(SystematContext);
  if (!ctx) {
    // Fallback آمن لأي مكون معزول
    return {
      tenant: null,
      setTenant: () => {},
      businessType: 'mobile_shop',
      businessConfig: getBusinessConfig('mobile_shop'),
      language: 'ar',
      isRtl: true,
      theme: 'light',
      isDark: false,
      syncStatus: DEFAULT_SYNC_STATUS,
      setLanguage: () => {},
      toggleLanguage: () => {},
      setTheme: () => {},
      toggleTheme: () => {},
      syncNow: async () => {},
      refreshTenant: async () => {},
      t: (k, v) => translate('ar', k, v),
      bi: (ar) => ar,
    };
  }
  return ctx;
}
