import React, { useEffect, useState } from 'react';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { StatusBar } from './StatusBar';
import { AppIcon } from '../common/AppIcon';
import type { NavTab } from '../../App';
import { SafeUser } from '../../../shared/types/users.types';
import { hasPermission, PERMISSIONS } from '../../../shared/constants/permissions';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';
import { TranslationKey } from '../../i18n/translations';

interface MainLayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  currentUser?: SafeUser | null;
  onLogout?: () => void;
  onOpenSuperAdmin?: () => void;
  children: React.ReactNode;
}

const tabTitleKeys: Record<NavTab, TranslationKey> = {
  pos: 'title.pos',
  invoices: 'title.invoices',
  repairs: 'title.repairs',
  'mobile-hub': 'title.mobileHub',
  customers: 'title.customers',
  products: 'title.products',
  inventory: 'title.inventory',
  purchases: 'title.purchases',
  returns: 'title.returns',
  cash: 'title.cash',
  reports: 'title.reports',
  settings: 'title.settings',
  'db-inspector': 'title.settings',
};

const hotkeyMap: Record<string, NavTab> = {
  F1: 'pos',
  F2: 'invoices',
  F3: 'products',
  F4: 'inventory',
  F5: 'purchases',
  F6: 'returns',
  F7: 'cash',
  F8: 'reports',
  F9: 'settings',
};

export function MainLayout({
  activeTab,
  onSelectTab,
  currentUser,
  onLogout,
  onOpenSuperAdmin,
  children,
}: MainLayoutProps): React.ReactElement {
  const { t, bi, businessConfig, language } = useSystemat();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const canAccessTab = (tab: NavTab): boolean => {
      if (!currentUser?.role) return true;
      if (tab === 'products') return hasPermission(currentUser.role, PERMISSIONS.PRODUCTS_MANAGE);
      if (tab === 'purchases') return hasPermission(currentUser.role, PERMISSIONS.PURCHASES_CREATE);
      if (tab === 'reports') return hasPermission(currentUser.role, PERMISSIONS.REPORTS_VIEW_STANDARD);
      if (tab === 'settings') return hasPermission(currentUser.role, PERMISSIONS.SETTINGS_MANAGE);
      return true;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }

      // تجنب اختطاف الاختصارات أثناء الكتابة داخل حقول الإدخال أو أثناء فتح أي نافذة منبثقة
      const target = e.target as HTMLElement | null;
      const isTypingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const hasOpenModal = Boolean(
        document.querySelector('.app-modal-backdrop, [role="dialog"][aria-modal="true"]')
      );

      if (hotkeyMap[e.key]) {
        // الحفاظ على اختصارات نقطة البيع (F4 الدفع، F6 تعليق، F7 الفواتير المعلقة) دون مغادرة شاشة البيع
        if (activeTab === 'pos' && (e.key === 'F4' || e.key === 'F6' || e.key === 'F7')) {
          return;
        }
        if (hasOpenModal || (isTypingField && e.key !== 'F1')) {
          return;
        }
        const targetTab = hotkeyMap[e.key];
        if (!canAccessTab(targetTab)) return;
        e.preventDefault();
        sounds.playClick();
        onSelectTab(targetTab);
      } else if (e.key === 'F12') {
        e.preventDefault();
        sounds.playWarning();
        const electron = (window as any).electron;
        electron?.lockScreen?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, onSelectTab, currentUser, mobileMenuOpen]);

  // عنوان ديناميكي حسب نوع النشاط للشاشات المتخصصة
  let pageTitle = t(tabTitleKeys[activeTab]);
  if (activeTab === 'products') {
    pageTitle = language === 'en' ? businessConfig.terms.productsNavEn : businessConfig.terms.productsNavAr;
  } else if (activeTab === 'inventory') {
    pageTitle = language === 'en' ? businessConfig.terms.inventoryNavEn : businessConfig.terms.inventoryNavAr;
  }

  // عناصر شريط التنقل السفلي للموبايل (أهم 4 شاشات + زر المزيد لفتح القائمة الكاملة)
  const mobileQuickTabs: Array<{ id: NavTab; label: string; icon: string }> = [
    { id: 'pos', label: bi('البيع', 'POS'), icon: 'point_of_sale' },
    { id: 'invoices', label: bi('الفواتير', 'Sales'), icon: 'receipt_long' },
    businessConfig.features.repairs
      ? { id: 'repairs', label: bi('الصيانة', 'Repairs'), icon: 'build' }
      : { id: 'inventory', label: bi('المخزون', 'Stock'), icon: 'inventory_2' },
    { id: 'cash', label: bi('الخزنة', 'Cash'), icon: 'payments' },
  ];

  const handleSelectTab = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="app-shell">
      <div
        className={`app-sidebar-backdrop ${mobileMenuOpen ? 'mobile-open' : ''}`}
        onClick={() => setMobileMenuOpen(false)}
      />

      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        currentUser={currentUser}
        onLogout={onLogout}
        onOpenSuperAdmin={onOpenSuperAdmin}
        isOpenMobile={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="app-main-col">
        <Header title={pageTitle} onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)} />

        <main className="app-main-content">
          <div className="app-main-inner">{children}</div>
        </main>

        {/* شريط التنقل السفلي السريع للموبايل */}
        <nav className="app-mobile-bottom-nav" aria-label={bi('التنقل السريع', 'Quick mobile navigation')}>
          {mobileQuickTabs.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`app-mobile-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  sounds.playClick();
                  handleSelectTab(item.id);
                }}
              >
                <AppIcon name={item.icon} size={20} />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`app-mobile-nav-item ${mobileMenuOpen ? 'active' : ''}`}
            onClick={() => {
              sounds.playClick();
              setMobileMenuOpen(true);
            }}
          >
            <AppIcon name="menu" size={20} />
            <span>{bi('القائمة', 'Menu')}</span>
          </button>
        </nav>

        <StatusBar />
      </div>
    </div>
  );
}

export default MainLayout;
