import React, { useState, useEffect, useRef } from 'react';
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
import { AdminPortalPage } from './features/admin';
import { SafeUser } from '../shared/types/users.types';
import { BusinessType } from '../shared/types/systemat.types';
import { hasPermission, PERMISSIONS } from '../shared/constants/permissions';
import { Loader2 } from 'lucide-react';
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

export function AppContent(): React.ReactElement {
  const { businessConfig, setTenant, refreshTenant, bi } = useSystemat();
  const [activeTab, setActiveTab] = useState<NavTab>('pos');
  const [currentUser, setCurrentUser] = useState<SafeUser | null>(null);
  const [showAuthGateway, setShowAuthGateway] = useState<'register' | 'cloud-login' | null>(null);
  const [preselectedBusinessType, setPreselectedBusinessType] = useState<BusinessType>('mobile_shop');
  const [showLandingPage, setShowLandingPage] = useState(false);
  const [showSuperAdmin, setShowSuperAdmin] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.hash.includes('admin') ||
      new URLSearchParams(window.location.search).get('admin') === '1'
    );
  });
  const [isLocked, setIsLocked] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isSetupCompleted, setIsSetupCompleted] = useState(true);

  const lastActivityReport = useRef(0);

  // اختصار لوحة المفاتيح Ctrl+Shift+A ورابط #/admin لفتح لوحة الإدارة المركزية المدمجة
  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.includes('admin')) {
        setShowSuperAdmin(true);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault();
        setShowSuperAdmin((prev) => !prev);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const exitSuperAdmin = () => {
    setShowSuperAdmin(false);
    if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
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

  // فحص الجلسة الحالية وحالة تهيئة النظام عند الإقلاع
  useEffect(() => {
    const checkInitialSession = async () => {
      try {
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
  }, [refreshTenant]);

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

  if (showAuthGateway) {
    return (
      <SystematAuthGateway
        initialMode={showAuthGateway}
        initialBusinessType={preselectedBusinessType}
        onCancel={() => setShowAuthGateway(null)}
        onSetupComplete={(user, tenant) => {
          setCurrentUser(user);
          if (tenant) setTenant(tenant);
          setIsSetupCompleted(true);
          setShowAuthGateway(null);
          setShowLandingPage(false);
          setIsLocked(false);
        }}
      />
    );
  }

  // عند التشغيل لأول مرة (أو عند فتح صفحة الهبوط التعريفية) تعرض واجهة سيستمات الرئيسية
  if (!isSetupCompleted || showLandingPage) {
    return (
      <SystematLandingPage
        onStartRegister={(type) => {
          if (type) setPreselectedBusinessType(type);
          setShowAuthGateway('register');
        }}
        onOpenCloudLogin={() => setShowAuthGateway('cloud-login')}
        onBackToLocalLogin={isSetupCompleted ? () => setShowLandingPage(false) : undefined}
        onOpenSuperAdmin={() => setShowSuperAdmin(true)}
      />
    );
  }

  if (!currentUser) {
    return (
      <SystematLoginPage
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setIsLocked(false);
        }}
        onOpenStoreRegistration={() => setShowLandingPage(true)}
        onOpenCloudLogin={() => setShowAuthGateway('cloud-login')}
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
