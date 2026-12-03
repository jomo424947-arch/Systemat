import React, { useState, useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { NavTab } from '../../App';
import { SafeUser } from '../../../shared/types/users.types';
import { hasPermission, PERMISSIONS, Permission } from '../../../shared/constants/permissions';
import { GlassIcon } from '../common/GlassIcon';
import { AppIcon } from '../common/AppIcon';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';
import { TranslationKey } from '../../i18n/translations';
import systematLogo from '../../assets/systemat-logo.jpg';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  currentUser?: SafeUser | null;
  onLogout?: () => void;
  onOpenSuperAdmin?: () => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

interface NavItemDef {
  id: NavTab;
  labelKey: TranslationKey;
  icon: string;
  requiredPermission?: Permission;
}

const ALL_NAV_ITEMS: NavItemDef[] = [
  { id: 'pos', labelKey: 'nav.pos', icon: 'point_of_sale' },
  { id: 'invoices', labelKey: 'nav.invoices', icon: 'receipt_long' },
  { id: 'repairs', labelKey: 'nav.repairs', icon: 'build' },
  { id: 'mobile-hub', labelKey: 'nav.mobileHub', icon: 'account_balance_wallet' },
  { id: 'customers', labelKey: 'nav.customers', icon: 'people' },
  { id: 'products', labelKey: 'nav.products', icon: 'sell', requiredPermission: PERMISSIONS.PRODUCTS_MANAGE },
  { id: 'inventory', labelKey: 'nav.inventory', icon: 'inventory_2' },
  { id: 'purchases', labelKey: 'nav.purchases', icon: 'local_shipping', requiredPermission: PERMISSIONS.PURCHASES_CREATE },
  { id: 'returns', labelKey: 'nav.returns', icon: 'assignment_return' },
  { id: 'cash', labelKey: 'nav.cash', icon: 'payments' },
  { id: 'reports', labelKey: 'nav.reports', icon: 'query_stats', requiredPermission: PERMISSIONS.REPORTS_VIEW_STANDARD },
  { id: 'settings', labelKey: 'nav.settings', icon: 'settings', requiredPermission: PERMISSIONS.SETTINGS_MANAGE },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  currentUser: propUser,
  onLogout,
  onOpenSuperAdmin,
  isOpenMobile = false,
  onCloseMobile,
}: SidebarProps): React.ReactElement {
  const { tenant, businessConfig, language, t, bi } = useSystemat();
  const [currentUser, setCurrentUser] = useState<SafeUser | null>(propUser || null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isMuted, setIsMuted] = useState(sounds.getIsMuted());

  useEffect(() => {
    if (propUser) {
      setCurrentUser(propUser);
      return;
    }
    const fetchUser = async () => {
      try {
        const electron = (window as any).electron;
        if (electron?.getCurrentUser) {
          const res = await electron.getCurrentUser();
          if (res?.success && res.data) {
            setCurrentUser(res.data);
          }
        }
      } catch {
        // ignore
      }
    };
    fetchUser();
  }, [propUser]);

  // تصفية الشاشات تلقائياً حسب نوع نشاط المتجر وصلاحيات الدور (RBAC)
  const visibleItems = ALL_NAV_ITEMS.filter((item) => {
    if (!(businessConfig.visibleTabs as string[]).includes(item.id)) return false;
    if (item.requiredPermission && currentUser?.role) {
      return hasPermission(currentUser.role, item.requiredPermission);
    }
    return true;
  });

  const getItemLabel = (item: NavItemDef): string => {
    if (item.id === 'products') {
      return language === 'en' ? businessConfig.terms.productsNavEn : businessConfig.terms.productsNavAr;
    }
    if (item.id === 'inventory') {
      return language === 'en' ? businessConfig.terms.inventoryNavEn : businessConfig.terms.inventoryNavAr;
    }
    return t(item.labelKey);
  };

  const getItemIcon = (item: NavItemDef): string => {
    if (item.id === 'products' && businessConfig.id === 'vet_pharmacy') {
      return 'medication';
    }
    return item.icon;
  };

  const getRoleLabel = (role?: string): string => {
    if (role === 'owner') return t('role.owner');
    if (role === 'manager') return t('role.manager');
    if (role === 'cashier') return t('role.cashier');
    return t('sidebar.activeUser');
  };

  const handleTabClick = (tabId: NavTab) => {
    sounds.playClick();
    onSelectTab(tabId);
    onCloseMobile?.();
  };

  const handleManualLock = async () => {
    sounds.playWarning();
    const electron = (window as any).electron;
    await electron?.lockScreen?.();
  };

  const handleConfirmLogout = async () => {
    sounds.playClick();
    setShowLogoutConfirm(false);
    if (onLogout) {
      onLogout();
    } else {
      const electron = (window as any).electron;
      await electron?.logout?.();
      window.location.reload();
    }
  };

  const handleToggleMute = () => {
    const next = sounds.toggleMute();
    setIsMuted(next);
    if (!next) sounds.playClick();
  };

  const storeTitle = tenant?.store_name || t('brandName');
  const systemBadge = language === 'en' ? businessConfig.shortTagEn : businessConfig.shortTagAr;

  return (
    <>
      <aside className={`glass-sidebar app-sidebar ${isOpenMobile ? 'mobile-open' : ''}`}>
        {/* ترويسة هوية سيستمات واسم المحل */}
        <div
          style={{
            padding: '14px 14px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              width: 40,
              height: 40,
              minWidth: 40,
              borderRadius: 10,
              overflow: 'hidden',
              border: '1px solid var(--border-light)',
              backgroundColor: '#241046',
            }}
          >
            <img
              src={tenant?.store_logo || systematLogo}
              alt={storeTitle}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          </div>
          <div style={{ overflow: 'hidden', flex: 1 }}>
            <h2
              title={storeTitle}
              style={{
                fontSize: 15,
                fontWeight: 700,
                color: 'var(--text-main)',
                margin: 0,
                lineHeight: 1.25,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {storeTitle}
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: 'var(--color-primary)',
                  backgroundColor: 'var(--color-primary-light)',
                  border: '1px solid var(--border-accent)',
                  padding: '1px 7px',
                  borderRadius: 5,
                  whiteSpace: 'nowrap',
                }}
              >
                {systemBadge}
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                Systemat
              </span>
            </div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              className="app-sidebar-close-btn"
              onClick={onCloseMobile}
              aria-label={bi('إغلاق القائمة', 'Close menu')}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* روابط التنقل الديناميكية */}
        <nav
          style={{
            flex: 1,
            padding: '10px 9px',
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            overflowY: 'auto',
          }}
        >
          {visibleItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleTabClick(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 11,
                  width: '100%',
                  minHeight: 42,
                  padding: '8px 11px',
                  borderRadius: 9,
                  border: '1px solid transparent',
                  borderInlineStart: isActive
                    ? '3px solid var(--color-primary)'
                    : '3px solid transparent',
                  backgroundColor: isActive ? 'var(--color-primary-light)' : 'transparent',
                  color: isActive ? 'var(--color-primary)' : 'var(--text-secondary)',
                  fontWeight: isActive ? 700 : 500,
                  fontSize: 13.5,
                  cursor: 'pointer',
                  textAlign: 'start',
                  transition: 'background-color 0.14s ease, color 0.14s ease',
                }}
                onMouseEnter={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isActive) {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }
                }}
              >
                <GlassIcon
                  icon={getItemIcon(item)}
                  size="xs"
                  variant="brand"
                  active={isActive}
                />
                <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {getItemLabel(item)}
                </span>
              </button>
            );
          })}
        </nav>

        {/* زر فتح لوحة الإدارة المركزية المدمجة (للمالك / السوبر أدمن) */}
        {onOpenSuperAdmin && (!currentUser?.role || currentUser.role === 'owner') && (
          <div style={{ padding: '8px 10px', borderTop: '1px solid var(--border-light)' }}>
            <button
              type="button"
              onClick={() => {
                sounds.playClick();
                onCloseMobile?.();
                onOpenSuperAdmin();
              }}
              style={{
                width: '100%',
                minHeight: 38,
                padding: '7px 11px',
                borderRadius: 9,
                border: '1px solid var(--border-accent)',
                backgroundColor: 'var(--color-primary-light)',
                color: 'var(--color-primary)',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <ShieldCheck size={15} />
              <span>{bi('لوحة الإدارة المركزية', 'Super-Admin Panel')}</span>
            </button>
          </div>
        )}

        {/* شريط التحكم بالصوت */}
        <div
          style={{
            padding: '7px 14px',
            borderTop: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: 'var(--bg-surface-soft)',
          }}
        >
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500 }}>
            {t('sidebar.soundEffects')}
          </span>
          <button
            type="button"
            onClick={handleToggleMute}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: isMuted ? 'var(--color-danger)' : 'var(--color-primary)',
              padding: '3px 6px',
              borderRadius: 6,
              fontSize: 11.5,
              fontWeight: 600,
            }}
          >
            <AppIcon name={isMuted ? 'volume_off' : 'volume_up'} size={16} />
            <span>{isMuted ? t('sidebar.soundOff') : t('sidebar.soundOn')}</span>
          </button>
        </div>

        {/* بطاقة المستخدم النشط والقفل والخروج */}
        <div
          style={{
            padding: '11px 14px',
            borderTop: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-sidebar)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ overflow: 'hidden' }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: 'var(--text-main)',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                }}
              >
                {currentUser?.display_name || t('sidebar.activeUser')}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                {getRoleLabel(currentUser?.role)}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={handleManualLock}
                title={`${t('header.lockScreen')} (F12)`}
                style={{
                  background: 'var(--bg-surface-soft)',
                  border: '1px solid var(--border-input)',
                  borderRadius: 7,
                  padding: 7,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--text-secondary)',
                }}
              >
                <AppIcon name="lock" size={16} />
              </button>

              <button
                type="button"
                onClick={() => setShowLogoutConfirm(true)}
                title={t('sidebar.logout')}
                style={{
                  background: 'var(--color-danger-bg)',
                  border: '1px solid rgba(var(--color-danger-rgb), 0.3)',
                  borderRadius: 7,
                  padding: 7,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--color-danger)',
                }}
              >
                <AppIcon name="logout" size={16} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      <ConfirmDialog
        isOpen={showLogoutConfirm}
        title={t('sidebar.logoutTitle')}
        message={t('sidebar.logoutMessage')}
        confirmLabel={t('sidebar.logout')}
        cancelLabel={t('sidebar.stay')}
        isDangerous
        onConfirm={handleConfirmLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </>
  );
}

export default Sidebar;
