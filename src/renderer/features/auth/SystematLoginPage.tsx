import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Delete,
  KeyRound,
  Loader2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Stethoscope,
  Store,
} from 'lucide-react';
import { UserRole } from '../../../shared/constants/roles';
import { BusinessType } from '../../../shared/types/systemat.types';
import { SafeUser } from '../../../shared/types/users.types';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';
import { AuthShell } from './AuthShell';

export interface LoginUserSummary {
  id: number;
  username: string;
  display_name: string;
  role: UserRole;
  has_pin: boolean;
}

interface SystematLoginPageProps {
  onLoginSuccess: (user: SafeUser) => void;
  onOpenStoreRegistration?: () => void;
  onOpenCloudLogin?: () => void;
  onOpenSuperAdmin?: () => void;
}

const SYSTEM_META: Record<BusinessType, { name: string; icon: typeof Smartphone }> = {
  mobile_shop: { name: 'Mobix', icon: Smartphone },
  vet_pharmacy: { name: 'Vetra', icon: Stethoscope },
  general_retail: { name: 'Systemat Retail', icon: ShoppingBag },
};

/**
 * شاشة الدخول اليومي للورديات والموظفين داخل المتجر المفعّل
 * تعتمد على الـ PIN السريع (4 أرقام) للعمل أوفلاين بدون كلمات مرور تقليدية،
 * مع رابط مباشر للتبديل أو تسجيل الدخول عبر Google أو كود التفعيل.
 */
export function SystematLoginPage({
  onLoginSuccess,
  onOpenStoreRegistration,
  onOpenCloudLogin,
  onOpenSuperAdmin,
}: SystematLoginPageProps): React.ReactElement {
  const { tenant, businessType, businessConfig, language, t, bi } = useSystemat();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const [availableUsers, setAvailableUsers] = useState<LoginUserSummary[]>([]);
  const [selectedUser, setSelectedUser] = useState<LoginUserSummary | null>(null);
  const submittingRef = useRef(false);

  const isAr = language === 'ar';

  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const fetchUsers = async () => {
      try {
        const electron = (window as any).electron;
        if (electron?.getLoginUsers) {
          const res = await electron.getLoginUsers();
          const users: LoginUserSummary[] = Array.isArray(res)
            ? res
            : Array.isArray(res?.data)
            ? res.data
            : [];
          if (isMounted && users.length > 0) {
            setAvailableUsers(users);
            const defaultUser = users.find((u) => u.has_pin) || users[0];
            setSelectedUser(defaultUser);
          }
        }
      } catch (err) {
        console.error('Failed to load login users', err);
      }
    };
    fetchUsers();
    return () => {
      isMounted = false;
    };
  }, []);

  const triggerError = useCallback((msg: string) => {
    sounds.playError();
    setError(msg);
    setIsShaking(true);
    setTimeout(() => setIsShaking(false), 380);
  }, []);

  const handleSelectUser = (user: LoginUserSummary) => {
    if (isLoading) return;
    sounds.playClick();
    setSelectedUser(user);
    setPin('');
    setError(null);
  };

  const handlePinSubmit = useCallback(
    async (e?: React.FormEvent, pinOverride?: string) => {
      if (e) e.preventDefault();
      if (submittingRef.current) return;

      const effectivePin = pinOverride ?? pin;
      if (!effectivePin || effectivePin.length !== 4) {
        triggerError(t('login.pinRequired'));
        return;
      }

      submittingRef.current = true;
      setIsLoading(true);
      setError(null);
      try {
        const electron = (window as any).electron;
        if (!electron?.loginWithPin) {
          sounds.playSaleSuccess();
          onLoginSuccess({
            id: selectedUser?.id || 1,
            uuid: 'dev',
            username: selectedUser?.username || 'owner',
            display_name: selectedUser?.display_name || 'Owner',
            role: selectedUser?.role || 'owner',
            is_active: 1,
            created_at: new Date().toISOString(),
          });
          return;
        }

        const res = await electron.loginWithPin(effectivePin, selectedUser?.id);
        if (res?.success && res.user) {
          sounds.playSaleSuccess();
          onLoginSuccess(res.user);
        } else {
          triggerError(res?.error || t('login.pinRequired'));
          setPin('');
        }
      } catch (err: any) {
        triggerError(err?.message || bi('حصلت مشكلة في الدخول، جرّب تاني.', 'Sign in failed, please try again.'));
        setPin('');
      } finally {
        submittingRef.current = false;
        setIsLoading(false);
      }
    },
    [pin, selectedUser, onLoginSuccess, t, bi, triggerError]
  );

  const handlePinDigit = useCallback(
    (digit: string) => {
      if (isLoading || submittingRef.current) return;
      sounds.playClick();
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const nextPin = prev + digit;
        setError(null);
        if (nextPin.length === 4) {
          setTimeout(() => handlePinSubmit(undefined, nextPin), 60);
        }
        return nextPin;
      });
    },
    [isLoading, handlePinSubmit]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLoading || submittingRef.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handlePinDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        sounds.playClick();
        setPin((prev) => prev.slice(0, -1));
        setError(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handlePinSubmit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setPin('');
        setError(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLoading, handlePinDigit, handlePinSubmit]);

  const getRoleLabel = (role: UserRole) =>
    role === 'owner' ? t('role.owner') : role === 'manager' ? t('role.manager') : t('role.cashier');

  const getInitial = (name: string) => (name.trim()[0] || 'U').toUpperCase();

  const systemMeta = SYSTEM_META[businessType] || { name: 'Systemat', icon: Store };
  const SystemIcon = systemMeta.icon;
  const systemBadge = isAr ? businessConfig.labelAr : businessConfig.labelEn;
  const storeTitle = tenant?.store_name || systemMeta.name;

  const timeFormatted = now.toLocaleTimeString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateFormatted = now.toLocaleDateString(isAr ? 'ar-EG-u-nu-latn' : 'en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const footerRight = (
    <strong className="sp-num" style={{ color: 'var(--sp-text-2)', fontWeight: 600 }}>
      {timeFormatted} · {dateFormatted}
    </strong>
  );

  const belowCard = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, flexWrap: 'wrap', fontSize: 12.5 }}>
      {onOpenCloudLogin && (
        <button
          type="button"
          onClick={() => {
            sounds.playClick();
            onOpenCloudLogin();
          }}
          style={{
            background: 'none',
            border: 0,
            color: 'var(--sp-primary)',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <KeyRound size={14} />
          <span>{bi('دخول بجوجل أو كود التفعيل', 'Sign in with Google or Code')}</span>
        </button>
      )}
      {onOpenStoreRegistration && (
        <button
          type="button"
          onClick={() => {
            sounds.playClick();
            onOpenStoreRegistration();
          }}
          style={{
            background: 'none',
            border: 0,
            color: 'var(--sp-text-2)',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Store size={14} />
          <span>{bi('الصفحة الرئيسية للمنصة', 'Platform Home')}</span>
        </button>
      )}
      {onOpenSuperAdmin && (
        <button
          type="button"
          onClick={() => {
            sounds.playClick();
            onOpenSuperAdmin();
          }}
          style={{
            background: 'none',
            border: 0,
            color: 'var(--sp-text-3)',
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <ShieldCheck size={14} />
          <span>{bi('لوحة الإدارة', 'Super-Admin')}</span>
        </button>
      )}
    </div>
  );

  return (
    <AuthShell footerRight={footerRight} belowCard={belowCard}>
      {/* Card Header */}
      <div className="sp-auth-card-header">
        <div className="sp-auth-system-chip">
          <SystemIcon size={13} />
          <span>{storeTitle}</span>
          <span style={{ opacity: 0.45 }}>·</span>
          <span>{systemBadge}</span>
        </div>

        <h1 className="sp-auth-title">
          {selectedUser
            ? bi(`أهلاً بيك يا ${selectedUser.display_name}`, `Welcome, ${selectedUser.display_name}`)
            : bi('أهلاً بيك من جديد', 'Welcome Back')}
        </h1>
        <p className="sp-auth-subtitle">
          {bi('أدخل كود الـ PIN السريع (4 أرقام) لفتح وردية اليوم', 'Enter your 4-digit quick PIN to start today’s shift')}
        </p>
      </div>

      {/* Staff Selector */}
      {availableUsers.length > 0 && (
        <div>
          <span className="sp-select-label">{bi('اختار الموظف', 'Select staff')}</span>
          <div
            className="sp-staff-grid"
            style={availableUsers.length === 1 ? { gridTemplateColumns: '1fr' } : undefined}
          >
            {availableUsers.map((user) => {
              const isSelected = selectedUser?.id === user.id;
              return (
                <button
                  key={user.id}
                  type="button"
                  onClick={() => handleSelectUser(user)}
                  className={`sp-staff-card ${isSelected ? 'active' : ''}`}
                >
                  <span className="sp-avatar-box">{getInitial(user.display_name)}</span>
                  <div className="sp-staff-meta">
                    <div className="sp-staff-name">{user.display_name}</div>
                    <div className="sp-staff-role">{getRoleLabel(user.role)}</div>
                  </div>
                  {isSelected && (
                    <span className="sp-check-badge" aria-hidden="true">
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className={`sp-alert sp-alert-error ${isShaking ? 'animate-shake' : ''}`} role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Quick 4-Digit PIN Pad */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="sp-pin-boxes">
          {[0, 1, 2, 3].map((i) => {
            const filled = i < pin.length;
            const isCurrent = i === pin.length && !isLoading;
            return (
              <div
                key={i}
                className={`sp-pin-box ${filled ? 'filled' : ''} ${isCurrent ? 'current' : ''}`}
              >
                {filled && <span className="sp-pin-dot" />}
              </div>
            );
          })}
        </div>

        <div className="sp-keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isLoading}
              className="sp-key"
              onClick={() => handlePinDigit(digit)}
            >
              {digit}
            </button>
          ))}

          <button
            type="button"
            disabled={isLoading}
            className="sp-key sp-key-clear"
            onClick={() => {
              sounds.playClick();
              setPin('');
              setError(null);
            }}
          >
            {t('login.clear')}
          </button>

          <button
            type="button"
            disabled={isLoading}
            className="sp-key"
            onClick={() => handlePinDigit('0')}
          >
            0
          </button>

          <button
            type="button"
            disabled={isLoading}
            className="sp-key"
            aria-label={bi('حذف رقم', 'Backspace')}
            onClick={() => {
              sounds.playClick();
              setPin((prev) => prev.slice(0, -1));
              setError(null);
            }}
          >
            <Delete size={16} />
          </button>
        </div>

        <button
          type="button"
          disabled={isLoading || pin.length !== 4}
          className="sp-btn sp-btn-primary sp-btn-lg"
          style={{ width: '100%' }}
          onClick={() => handlePinSubmit()}
        >
          {isLoading ? (
            <>
              <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
              <span>{t('login.verifying')}</span>
            </>
          ) : (
            <span>{bi('دخول للنظام', 'Sign in')}</span>
          )}
        </button>

        <p style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--sp-text-3)', margin: 0 }}>
          {bi('تقدر تكتب كود الـ PIN من الكيبورد مباشرة', 'You can also type your 4-digit PIN using your keyboard')}
        </p>
      </div>
    </AuthShell>
  );
}

export default SystematLoginPage;
