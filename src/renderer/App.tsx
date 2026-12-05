import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ToastProvider } from './components/common/ToastContext';
import { UserProvider } from './lib/UserContext';
import { SystematProvider, useSystemat } from './lib/SystematContext';
import { MainLayout } from './components/layout/MainLayout';
import { PosScreen } from './features/pos';
import { ProductsScreen } from './features/products';
import { InventoryScreen } from './features/inventory';
import { PurchasesScreen } from './features/purchases';
import { ReturnsScreen } from './features/returns';
import { CashScreen } from './features/cash';
import { ReportsScreen } from './features/reports';
import { SettingsScreen } from './features/settings';
import { InvoicesScreen } from './features/invoices';
import { DatabaseInspectorScreen } from './features/db-inspector';
import { RepairsScreen } from './features/repairs';
import { MobileHubScreen } from './features/mobile-hub';
import { CustomersScreen } from './features/customers';
import { SystematLoginPage, LockScreen, SystematAuthGateway } from './features/auth';
import { SystematLandingPage } from './features/landing/SystematLandingPage';
import { LegalPage } from './features/landing/LegalPages';
import { AuthEntryMethod } from './features/landing/landingCopy';
import { AdminPortalPage } from './features/admin';
import {
  getMainAppUrlFromSubdomain,
  isAdminRouteLocation,
  isAdminSubdomain,
} from './features/admin/adminApi';
import { SafeUser } from '../shared/types/users.types';
import { BusinessType, GoogleVerifyResult, TenantRevokedEvent } from '../shared/types/systemat.types';
import { hasPermission, PERMISSIONS } from '../shared/constants/permissions';
import { Loader2, ShieldAlert } from 'lucide-react';
import logoImg from './assets/systemat-logo.jpg';
import { api } from './lib/api';

export type NavTab =
  | 'pos'
  | 'invoices'
  | 'repairs'
  | 'mobile-hub'
  | 'customers'
  | 'products'
  | 'inventory'
  | 'purchases'
  | 'returns'
  | 'cash'
  | 'reports'
  | 'settings'
  | 'db-inspector';

function detectInitialLegalPage(): 'privacy' | 'terms' | null {
  if (typeof window === 'undefined') return null;
  const p = window.location.pathname.toLowerCase();
  if (p === '/privacy' || p.startsWith('/privacy/')) return 'privacy';
  if (p === '/terms' || p.startsWith('/terms/')) return 'terms';
  return null;
}

function detectInitialAuthRoute(): 'register' | 'cloud-login' | null {
  if (typeof window === 'undefined') return null;
  const p = window.location.pathname.toLowerCase();
  if (p === '/login' || p.startsWith('/login/')) return 'cloud-login';
  if (p === '/register' || p.startsWith('/register/') || p === '/auth/callback') return 'register';
  return null;
}

function isWebHttpRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    (window.location.protocol === 'https:' || window.location.protocol === 'http:') &&
    Boolean((window as any).electron?.isWebBridge) &&
    !(window as any).Capacitor?.isNativePlatform?.()
  );
}

export function AppContent(): React.ReactElement {
  const { businessConfig, setTenant, refreshTenant, bi } = useSystemat();
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [currentUser, setCurrentUser] = useState<SafeUser | null>(null);
  const [showAuthGateway, setShowAuthGateway] = useState<'register' | 'cloud-login' | null>(() =>
    detectInitialAuthRoute()
  );
  const [preferredAuthMethod, setPreferredAuthMethod] = useState<AuthEntryMethod>('google');
  const [verifiedGoogleFromCallback, setVerifiedGoogleFromCallback] =
    useState<GoogleVerifyResult | null>(null);
  const [preselectedBusinessType, setPreselectedBusinessType] =
    useState<BusinessType>('mobile_shop');
  const [showLandingPage, setShowLandingPage] = useState(false);
  const [legalPage, setLegalPage] = useState<'privacy' | 'terms' | null>(() =>
    detectInitialLegalPage()
  );
  const [showSuperAdmin, setShowSuperAdmin] = useState(() => isAdminRouteLocation());
  const [revokedNotice, setRevokedNotice] = useState<TenantRevokedEvent | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isSetupCompleted, setIsSetupCompleted] = useState(true);

  const lastActivityReport = useRef(0);

  const pushWebPath = useCallback((nextPath: string) => {
    if (!isWebHttpRuntime()) return;
    try {
      if (window.location.pathname !== nextPath) {
        window.history.pushState(null, '', nextPath);
      }
    } catch {
      // ignore
    }
  }, []);

  // دعم المسارات النظيفة (/, /login, /register, /privacy, /terms, /super-admin) والاختصار Ctrl+Shift+A
  useEffect(() => {
    const syncLocation = () => {
      if (isAdminRouteLocation()) {
        setShowSuperAdmin(true);
        return;
      }
      const legal = detectInitialLegalPage();
      setLegalPage(legal);
      if (legal) return;

      const authRoute = detectInitialAuthRoute();
      if (authRoute) {
        setShowAuthGateway(authRoute);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault();
        if (!isAdminSubdomain()) {
          setShowSuperAdmin((prev) => !prev);
        }
      }
    };

    window.addEventListener('hashchange', syncLocation);
    window.addEventListener('popstate', syncLocation);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', syncLocation);
      window.removeEventListener('popstate', syncLocation);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // الاستماع لعودة Google OAuth عبر Deep Link في تطبيق الأندرويد (Capacitor)
  useEffect(() => {
    const capApp = (window as any)?.Capacitor?.Plugins?.App;
    if (!capApp?.addListener) return;

    let listenerHandle: { remove: () => void } | null = null;
    capApp
      .addListener('appUrlOpen', async (event: { url?: string }) => {
        if (!event?.url || !event.url.includes('auth/callback')) return;
        const capBrowser = (window as any)?.Capacitor?.Plugins?.Browser;
        capBrowser?.close?.().catch?.(() => {});
        const bridge = (window as any).electron;
        if (bridge?.consumeWebOAuthCallback) {
          const result = await bridge.consumeWebOAuthCallback(event.url);
          if (result) {
            setVerifiedGoogleFromCallback(result);
            setPreferredAuthMethod('google');
            setShowAuthGateway(result.hasExistingTenant ? 'cloud-login' : 'register');
            setLegalPage(null);
          }
        }
      })
      .then((h: { remove: () => void }) => {
        listenerHandle = h;
      })
      .catch(() => {});

    return () => {
      listenerHandle?.remove?.();
    };
  }, []);

  const exitSuperAdmin = () => {
    if (isAdminSubdomain()) {
      const mainUrl = getMainAppUrlFromSubdomain();
      if (mainUrl) {
        window.location.href = mainUrl;
      }
      return;
    }
    setShowSuperAdmin(false);
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase();
      if (p.startsWith('/super-admin') || p.startsWith('/admin')) {
        window.history.replaceState(null, '', '/');
      } else if (window.location.hash.includes('admin')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  };

  // التأكد أن التبويب النشط متاح لنشاط المحل وصلاحيات الدور (RBAC)
  useEffect(() => {
    if ((activeTab as string) === 'db-inspector' || (activeTab as string) === 'wallets') {
      setActiveTab('pos');
    } else if (activeTab === 'repairs' && !businessConfig.features.repairs) {
      setActiveTab('pos');
    } else if (activeTab === 'mobile-hub' && !businessConfig.features.usedPhoneTradeIn) {
      setActiveTab('pos');
    } else if (currentUser?.role) {
      if (activeTab === 'products' && !hasPermission(currentUser.role, PERMISSIONS.PRODUCTS_MANAGE)) {
        setActiveTab('pos');
      } else if (activeTab === 'purchases' && !hasPermission(currentUser.role, PERMISSIONS.PURCHASES_CREATE)) {
        setActiveTab('pos');
      } else if (activeTab === 'reports' && !hasPermission(currentUser.role, PERMISSIONS.REPORTS_VIEW_STANDARD)) {
        setActiveTab('pos');
      } else if (activeTab === 'settings' && !hasPermission(currentUser.role, PERMISSIONS.SETTINGS_MANAGE)) {
        setActiveTab('pos');
      }
    }
  }, [activeTab, businessConfig, currentUser]);

  // فحص الجلسة الحالية + التقاط عودة Google OAuth على الويب + فحص الحظر الفوري عند الإقلاع
  useEffect(() => {
    const checkInitialSession = async () => {
      try {
        // 1. التحقق أولاً من عودة Google OAuth على الويب (/auth/callback#access_token=... أو ?code=...)
        const bridge = (window as any).electron;
        if (bridge?.consumeWebOAuthCallback) {
          const oauthRes = await bridge.consumeWebOAuthCallback();
          if (oauthRes) {
            setVerifiedGoogleFromCallback(oauthRes);
            setPreferredAuthMethod('google');
            setShowAuthGateway(oauthRes.hasExistingTenant ? 'cloud-login' : 'register');
            setLegalPage(null);
          }
        }

        if (!isAdminRouteLocation() && api?.verifyTenantAccess) {
          const accessRes = await api.verifyTenantAccess();
          const accessData = (accessRes as any)?.data;
          if (accessData && accessData.allowed === false) {
            setCurrentUser(null);
            setTenant(null);
            setIsSetupCompleted(false);
            setIsLocked(false);
            setRevokedNotice({
              reason: accessData.reason || 'ACCOUNT_SUSPENDED',
              message:
                accessData.message ||
                'تم حظر أو حذف هذا الحساب من قبل إدارة سيستمات. تم مسح البيانات المحلية من هذا الجهاز.',
              tenantId: null,
              storeName: null,
              wipedAt: new Date().toISOString(),
            });
            return;
          }
        }
        if (api?.checkSetupStatus) {
          const setupRes = await api.checkSetupStatus();
          if (setupRes && (setupRes as any).success !== false) {
            setIsSetupCompleted((setupRes as any).isSetupCompleted);
          }
        }
        await refreshTenant();
        if (api?.getCurrentUser) {
          const res = await api.getCurrentUser();
          if (res?.success && (res as any).data) {
            setCurrentUser((res as any).data);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsInitializing(false);
      }
    };

    checkInitialSession();
  }, [refreshTenant, setTenant]);

  // الاستماع الفوري لإشعار حظر/حذف الحساب ومسح البيانات المحلية + مراقبة لحظة عودة الإنترنت
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    if (api?.onTenantRevoked) {
      cleanups.push(
        api.onTenantRevoked((ev: TenantRevokedEvent) => {
          setCurrentUser(null);
          setTenant(null);
          setIsSetupCompleted(false);
          setIsLocked(false);
          setShowAuthGateway(null);
          setRevokedNotice(ev);
        })
      );
    }

    const triggerOnlineCheckAndSync = () => {
      if (isAdminRouteLocation()) return;
      api?.notifyNetworkOnline?.().catch(() => {});
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerOnlineCheckAndSync();
      }
    };

    window.addEventListener('online', triggerOnlineCheckAndSync);
    window.addEventListener('focus', triggerOnlineCheckAndSync);
    document.addEventListener('visibilitychange', onVisibility);
    cleanups.push(() => {
      window.removeEventListener('online', triggerOnlineCheckAndSync);
      window.removeEventListener('focus', triggerOnlineCheckAndSync);
      document.removeEventListener('visibilitychange', onVisibility);
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [setTenant]);

  // الاستماع لأحداث القفل التلقائي
  useEffect(() => {
    if (api?.onLockStateChanged) {
      const cleanup = api.onLockStateChanged((state: { isLocked: boolean }) => {
        setIsLocked(state.isLocked);
      });
      return cleanup;
    }
  }, []);

  const reportActivity = () => {
    const now = Date.now();
    if (now - lastActivityReport.current > 10000) {
      lastActivityReport.current = now;
      api?.reportActivity?.();
    }
  };

  const handleLogout = async () => {
    try {
      await api?.logout?.();
    } finally {
      setCurrentUser(null);
      setIsLocked(false);
    }
  };

  const openAuth = (
    mode: 'register' | 'cloud-login',
    method: AuthEntryMethod = 'google',
    type?: BusinessType
  ) => {
    if (type) setPreselectedBusinessType(type);
    setPreferredAuthMethod(method);
    setLegalPage(null);
    setShowAuthGateway(mode);
    pushWebPath(mode === 'cloud-login' ? '/login' : '/register');
  };

  const openLegal = (page: 'privacy' | 'terms') => {
    setLegalPage(page);
    setShowAuthGateway(null);
    pushWebPath(`/${page}`);
  };

  const goLandingHome = () => {
    setLegalPage(null);
    setShowAuthGateway(null);
    setShowLandingPage(true);
    pushWebPath('/');
  };

  if (isInitializing) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          height: '100vh',
          backgroundColor: 'var(--bg-app)',
          color: 'var(--text-main)',
          fontSize: 15,
          fontWeight: 600,
          fontFamily: 'var(--font-family)',
        }}
      >
        <div
          style={{
            width: 78,
            height: 78,
            borderRadius: 16,
            overflow: 'hidden',
            border: '1px solid var(--border-light)',
          }}
        >
          <img
            src={logoImg}
            alt="Systemat"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
        <Loader2 size={26} color="var(--color-primary)" style={{ animation: 'spin 1s linear infinite' }} />
        <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
          {bi('جاري تهيئة منصة سيستمات...', 'Initializing Systemat Platform...')}
        </span>
      </div>
    );
  }

  if (showSuperAdmin) {
    return <AdminPortalPage onExit={exitSuperAdmin} />;
  }

  if (legalPage) {
    return (
      <LegalPage
        page={legalPage}
        onBackHome={goLandingHome}
        onSwitchPage={(next) => openLegal(next)}
      />
    );
  }

  if (revokedNotice) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          backgroundColor: 'var(--bg-app)',
          color: 'var(--text-main)',
          fontFamily: 'var(--font-family)',
        }}
      >
        <div
          style={{
            maxWidth: 460,
            width: '100%',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid rgba(var(--color-danger-rgb), 0.35)',
            borderRadius: 16,
            padding: 28,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            boxShadow: '0 16px 40px rgba(0,0,0,0.12)',
          }}
        >
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger-text)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldAlert size={32} />
          </div>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>
            {bi('تم إيقاف الحساب وحذف البيانات المحلية', 'Account Suspended & Local Data Wiped')}
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
            {revokedNotice.message}
          </p>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            {bi(
              'تمت إزالة حساب المتجر وقاعدة البيانات المحلية من هذا الجهاز فور الاتصال بالإنترنت. يرجى التواصل مع إدارة سيستمات للمساعدة.',
              'The store account and local database have been wiped from this device upon internet connection. Please contact Systemat administration.'
            )}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: 6 }}
            onClick={() => {
              setRevokedNotice(null);
              goLandingHome();
            }}
          >
            {bi('العودة للشاشة الرئيسية', 'Return to Home Screen')}
          </button>
        </div>
      </div>
    );
  }

  if (showAuthGateway) {
    return (
      <SystematAuthGateway
        initialMode={showAuthGateway}
        initialMethod={preferredAuthMethod}
        initialBusinessType={preselectedBusinessType}
        initialVerifiedGoogle={verifiedGoogleFromCallback}
        onCancel={() => {
          setShowAuthGateway(null);
          setVerifiedGoogleFromCallback(null);
          pushWebPath('/');
        }}
        onOpenLegal={openLegal}
        onSetupComplete={(user, tenant) => {
          setCurrentUser(user);
          if (tenant) setTenant(tenant);
          setIsSetupCompleted(true);
          setShowAuthGateway(null);
          setVerifiedGoogleFromCallback(null);
          setShowLandingPage(false);
          setIsLocked(false);
          pushWebPath('/app');
        }}
      />
    );
  }

  // عند التشغيل لأول مرة (أو عند فتح صفحة الهبوط التعريفية) تعرض واجهة سيستمات الرئيسية
  if (!isSetupCompleted || showLandingPage) {
    return (
      <SystematLandingPage
        onStartRegister={(type, method) => openAuth('register', method || 'google', type)}
        onOpenCloudLogin={(method) => openAuth('cloud-login', method || 'google')}
        onBackToLocalLogin={
          isSetupCompleted
            ? () => {
                setShowLandingPage(false);
                pushWebPath('/app');
              }
            : undefined
        }
        onOpenSuperAdmin={() => setShowSuperAdmin(true)}
        onOpenLegal={openLegal}
      />
    );
  }

  if (!currentUser) {
    return (
      <SystematLoginPage
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setIsLocked(false);
          pushWebPath('/app');
        }}
        onOpenStoreRegistration={goLandingHome}
        onOpenCloudLogin={() => openAuth('cloud-login', 'google')}
        onOpenSuperAdmin={() => setShowSuperAdmin(true)}
      />
    );
  }

  return (
    <UserProvider
      value={{
        currentUser,
        setCurrentUser,
        logout: handleLogout,
        lockScreen: () => {
          api?.lockScreen?.();
        },
      }}
    >
      <div
        onKeyDown={reportActivity}
        onClick={reportActivity}
        onMouseMove={reportActivity}
        style={{ height: '100%', width: '100%' }}
      >
        {isLocked && (
          <LockScreen
            currentUser={currentUser}
            onUnlock={() => setIsLocked(false)}
            onSwitchUser={handleLogout}
          />
        )}

        <MainLayout
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          currentUser={currentUser}
          onLogout={handleLogout}
          onOpenSuperAdmin={() => setShowSuperAdmin(true)}
        >
          {activeTab === 'pos' && <PosScreen />}
          {activeTab === 'invoices' && <InvoicesScreen />}
          {activeTab === 'repairs' && businessConfig.features.repairs && <RepairsScreen />}
          {activeTab === 'mobile-hub' && businessConfig.features.usedPhoneTradeIn && <MobileHubScreen />}
          {activeTab === 'customers' && <CustomersScreen />}
          {activeTab === 'products' && hasPermission(currentUser.role, PERMISSIONS.PRODUCTS_MANAGE) && <ProductsScreen />}
          {activeTab === 'inventory' && <InventoryScreen />}
          {activeTab === 'purchases' && hasPermission(currentUser.role, PERMISSIONS.PURCHASES_CREATE) && <PurchasesScreen />}
          {activeTab === 'returns' && <ReturnsScreen />}
          {activeTab === 'cash' && <CashScreen />}
          {activeTab === 'reports' && hasPermission(currentUser.role, PERMISSIONS.REPORTS_VIEW_STANDARD) && <ReportsScreen />}
          {activeTab === 'settings' && hasPermission(currentUser.role, PERMISSIONS.SETTINGS_MANAGE) && <SettingsScreen />}
          {activeTab === 'db-inspector' && hasPermission(currentUser.role, PERMISSIONS.SETTINGS_MANAGE) && <DatabaseInspectorScreen />}
        </MainLayout>
      </div>
    </UserProvider>
  );
}

export function App(): React.ReactElement {
  return (
    <SystematProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </SystematProvider>
  );
}

export default App;
