import React, { useState, useEffect } from 'react';
import { Sun, Moon, Globe, Cloud, CloudOff, RefreshCw, Lock, Clock, Menu } from 'lucide-react';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';

interface HeaderProps {
  title: string;
  onToggleMobileMenu?: () => void;
}

export function Header({ title, onToggleMobileMenu }: HeaderProps): React.ReactElement {
  const { tenant, language, toggleLanguage, isDark, toggleTheme, syncStatus, syncNow, t, bi } = useSystemat();
  const [currentTime, setCurrentTime] = useState<string>('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const locale = language === 'en' ? 'en-US' : 'ar-EG';
      const dateStr = now.toLocaleDateString(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      const timeStr = now.toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
      });
      setCurrentTime(`${dateStr} · ${timeStr}`);
    };

    updateTime();
    const timer = setInterval(updateTime, 15000);
    return () => clearInterval(timer);
  }, [language]);

  const handleManualLock = async () => {
    sounds.playWarning();
    const electron = (window as any).electron;
    await electron?.lockScreen?.();
  };

  const handleSyncClick = async () => {
    sounds.playClick();
    await syncNow();
  };

  const isSyncing = syncStatus.state === 'syncing';
  const syncLabel = !syncStatus.isConfigured || !syncStatus.tenantId
    ? t('status.localMode')
    : isSyncing
      ? t('status.syncSyncing')
      : syncStatus.isOnline
        ? syncStatus.pendingCount > 0
          ? `${syncStatus.pendingCount} ${t('status.syncPending')}`
          : t('status.syncSynced')
        : syncStatus.pendingCount > 0
          ? `${t('status.syncOffline')} (${syncStatus.pendingCount})`
          : t('status.syncOffline');

  const syncColor = isSyncing
    ? 'var(--color-info-text)'
    : syncStatus.isOnline
      ? 'var(--color-success-text)'
      : 'var(--text-muted)';

  return (
    <header className="glass-header app-header">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
        {onToggleMobileMenu && (
          <button
            type="button"
            className="app-menu-btn"
            onClick={() => {
              sounds.playClick();
              onToggleMobileMenu();
            }}
            aria-label={bi('فتح القائمة الجانبية', 'Open navigation menu')}
          >
            <Menu size={19} />
          </button>
        )}

        {tenant?.store_logo && (
          <img
            src={tenant.store_logo}
            alt={tenant.store_name}
            className="header-hide-mobile"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              objectFit: 'cover',
              border: '1px solid var(--border-light)',
              flexShrink: 0,
            }}
          />
        )}
        <h1
          style={{
            fontSize: 16,
            fontWeight: 700,
            color: 'var(--text-main)',
            margin: 0,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            minWidth: 0,
          }}
        >
          {title}
        </h1>
        {tenant?.store_name && (
          <span
            className="header-hide-tablet"
            style={{
              fontSize: 11.5,
              fontWeight: 700,
              color: 'var(--text-secondary)',
              backgroundColor: 'var(--bg-surface-soft)',
              border: '1px solid var(--border-light)',
              padding: '2px 9px',
              borderRadius: 999,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {tenant.store_name}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        {/* مؤشر المزامنة السحابية والأوفلاين */}
        <button
          type="button"
          onClick={handleSyncClick}
          disabled={isSyncing}
          title={`${t('status.syncNow')} — ${syncLabel}`}
          style={{
            height: 34,
            minWidth: 34,
            padding: '0 9px',
            borderRadius: 8,
            border: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-surface-soft)',
            color: syncColor,
            fontSize: 12,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            cursor: isSyncing ? 'wait' : 'pointer',
          }}
        >
          {isSyncing ? (
            <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} />
          ) : syncStatus.isOnline ? (
            <Cloud size={15} />
          ) : (
            <CloudOff size={15} />
          )}
          <span className="header-label-mobile-hide">{syncLabel}</span>
        </button>

        {/* الوقت والتاريخ */}
        <div
          className="header-hide-tablet"
          style={{
            height: 34,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12,
            fontWeight: 500,
            color: 'var(--text-muted)',
            backgroundColor: 'var(--bg-surface-soft)',
            padding: '0 10px',
            borderRadius: 8,
            border: '1px solid var(--border-light)',
          }}
        >
          <Clock size={13} color="var(--color-primary)" />
          <span className="num-stat" style={{ color: 'var(--text-secondary)' }}>
            {currentTime}
          </span>
        </div>

        {/* تبديل اللغة AR / EN */}
        <button
          type="button"
          onClick={() => {
            sounds.playClick();
            toggleLanguage();
          }}
          title={t('header.switchLang')}
          style={{
            height: 34,
            padding: '0 9px',
            borderRadius: 8,
            border: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-surface-soft)',
            color: 'var(--text-main)',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 5,
          }}
        >
          <Globe size={14} color="var(--color-primary)" />
          <span>{language === 'ar' ? 'EN' : 'عربي'}</span>
        </button>

        {/* تبديل الوضع الداكن / الفاتح */}
        <button
          type="button"
          onClick={() => {
            sounds.playClick();
            toggleTheme();
          }}
          title={isDark ? t('header.lightMode') : t('header.darkMode')}
          style={{
            height: 34,
            width: 34,
            borderRadius: 8,
            border: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-surface-soft)',
            color: 'var(--text-main)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {isDark ? <Sun size={15} color="var(--color-primary)" /> : <Moon size={15} color="#241046" />}
        </button>

        {/* قفل الشاشة */}
        <button
          type="button"
          onClick={handleManualLock}
          title={t('header.lockScreen')}
          className="btn btn-secondary"
          style={{
            height: 34,
            minHeight: 34,
            padding: '0 10px',
            fontSize: 12,
            gap: 6,
            borderRadius: 8,
          }}
        >
          <Lock size={14} />
          <span className="header-label-mobile-hide">{t('header.lockScreen')}</span>
        </button>
      </div>
    </header>
  );
}

export default Header;
