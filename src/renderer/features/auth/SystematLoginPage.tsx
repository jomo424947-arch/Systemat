import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Delete,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RotateCcw,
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

export function SystematLoginPage({
  onLoginSuccess,
  onOpenStoreRegistration,
  onOpenCloudLogin,
  onOpenSuperAdmin,
}: SystematLoginPageProps): React.ReactElement {
  const { tenant, businessType, businessConfig, language, t, bi } = useSystemat();
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
            if (defaultUser) {
              setUsername(defaultUser.username);
              if (!defaultUser.has_pin) setMode('password');
            }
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
    setUsername(user.username);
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
      if (selectedUser && !selectedUser.has_pin) {
        triggerError(t('login.noPinError'));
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
      if (selectedUser && !selectedUser.has_pin) return;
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
    [isLoading, selectedUser, handlePinSubmit]
  );

  useEffect(() => {
    if (mode !== 'pin') return;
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
  }, [mode, isLoading, handlePinDigit, handlePinSubmit]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!username.trim() || !password) {
      triggerError(t('login.credentialsRequired'));
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);
    setError(null);
    try {
      const electron = (window as any).electron;
      if (!electron?.login) {
        sounds.playSaleSuccess();
        onLoginSuccess({
          id: 1,
          uuid: 'dev',
          username: username.trim(),
          display_name: username.trim(),
          role: 'owner',
          is_active: 1,
          created_at: new Date().toISOString(),
        });
        return;
      }

      const res = await electron.login({ username: username.trim(), password });
      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onLoginSuccess(res.user);
      } else {
        triggerError(res?.error || t('login.credentialsRequired'));
      }
    } catch (err: any) {
      triggerError(err?.message || bi('اتأكد من البيانات وحاول تاني.', 'Unable to sign in. Check your details.'));
    } finally {
      submittingRef.current = false;
      setIsLoading(false);
    }
  };

  const getRoleLabel = (role: UserRole) =>
    role === 'owner' ? t('role.owner') : role === 'manager' ? t('role.manager') : t('role.cashier');

  const getInitial = (name: string) => (name.trim()[0] || 'U').toUpperCase();

  const systemMeta = SYSTEM_META[businessType] || { name: 'Systemat', icon: Store };
  const SystemIcon = systemMeta.icon;
  const systemBadge = isAr ? businessConfig.labelAr : businessConfig.labelEn;
  const storeTitle = tenant?.store_name || systemMeta.name;
  const userHasNoPin = Boolean(selectedUser && !selectedUser.has_pin);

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
    <>
      {availableUsers.length > 0 && (
        <span>
          {bi(
            'لتبديل المتجر: ادخل كمالك ← الإعدادات ← السحابة',
            'To switch stores, sign in as Owner, then Settings → Cloud'
          )}
        </span>
      )}
      <strong className="sp-num" style={{ color: 'var(--sp-text-2)', fontWeight: 600 }}>
        {timeFormatted} · {dateFormatted}
      </strong>
    </>
  );

  const belowCard =
    (availableUsers.length === 0 && (onOpenStoreRegistration || onOpenCloudLogin)) || onOpenSuperAdmin ? (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, flexWrap: 'wrap', fontSize: 12.5 }}>
        {availableUsers.length === 0 && onOpenStoreRegistration && (
          <button
            type="button"
            onClick={onOpenStoreRegistration}
            style={{
              background: 'none',
              border: 0,
              color: 'var(--sp-primary)',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Store size={14} />
            <span>{t('login.registerNewStore')}</span>
          </button>
        )}
        {availableUsers.length === 0 && onOpenCloudLogin && (
          <button
            type="button"
            onClick={onOpenCloudLogin}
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
            <RotateCcw size={14} />
            <span>{t('login.cloudSyncLogin')}</span>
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
              color: 'var(--sp-text-2)',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ShieldCheck size={14} />
            <span>{bi('لوحة الإدارة المركزية (Super-Admin)', 'Super-Admin Console')}</span>
          </button>
        )}
      </div>
    ) : null;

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
          {bi('سجّل دخولك عشان تبدأ وردية النهاردة', 'Daily store shift sign-in')}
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

      {/* Segmented Switcher */}
      <div className="sp-seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'pin'}
          className={`sp-seg-btn ${mode === 'pin' ? 'active' : ''}`}
          onClick={() => {
            sounds.playClick();
            setMode('pin');
            setError(null);
          }}
        >
          {bi('الدخول السريع PIN', 'Quick PIN')}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'password'}
          className={`sp-seg-btn ${mode === 'password' ? 'active' : ''}`}
          onClick={() => {
            sounds.playClick();
            setMode('password');
            setError(null);
          }}
        >
          {bi('اسم المستخدم وكلمة المرور', 'Username & Password')}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className={`sp-alert sp-alert-error ${isShaking ? 'animate-shake' : ''}`} role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* PIN Mode or Password Mode */}
      {mode === 'pin' ? (
        userHasNoPin ? (
          <div
            style={{
              padding: '20px 16px',
              borderRadius: 14,
              backgroundColor: 'var(--sp-bg-soft)',
              border: '1px solid var(--sp-border)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Lock size={22} color="var(--sp-primary)" />
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--sp-text)' }}>
              {t('login.noPinError')}
            </div>
            <button
              type="button"
              className="sp-btn sp-btn-primary sp-btn-sm"
              onClick={() => {
                sounds.playClick();
                setMode('password');
                setError(null);
              }}
            >
              {t('login.passwordTab')}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* 4 PIN Boxes */}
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

            {/* Keypad */}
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

            <p style={{ textAlign: 'center', fontSize: 11, color: 'var(--sp-text-3)', margin: 0 }}>
              {bi('تقدر تكتب كود الـ PIN من الكيبورد على طول', 'You can also type your PIN on the keyboard')}
            </p>
          </div>
        )
      ) : (
        <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="sp-field-group">
            <label className="sp-field-label">{t('login.username')}</label>
            <div className="sp-input-box">
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={bi('اكتب اسم المستخدم', 'Enter username')}
                autoFocus
              />
            </div>
          </div>

          <div className="sp-field-group">
            <label className="sp-field-label">{t('login.password')}</label>
            <div className="sp-input-box">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
              <button
                type="button"
                className="sp-eye-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? bi('إخفاء كلمة المرور', 'Hide password') : bi('إظهار كلمة المرور', 'Show password')}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || !username.trim() || !password}
            className="sp-btn sp-btn-primary sp-btn-lg"
            style={{ width: '100%', marginTop: 4 }}
          >
            {isLoading ? (
              <>
                <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
                <span>{t('login.verifying')}</span>
              </>
            ) : (
              <span>{t('login.submit')}</span>
            )}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default SystematLoginPage;
