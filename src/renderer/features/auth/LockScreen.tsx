import React, { useState, useEffect } from 'react';
import { Lock, User, AlertCircle, ArrowLeftRight, Delete, KeyRound, Eye, EyeOff } from 'lucide-react';
import { SafeUser } from '../../../shared/types/users.types';
import { ROLE_LABELS } from '../../../shared/constants/roles';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';
import systematLogo from '../../assets/systemat-logo.jpg';

interface LockScreenProps {
  currentUser: SafeUser;
  onUnlock: () => void;
  onSwitchUser: () => void;
}

export function LockScreen({ currentUser, onUnlock, onSwitchUser }: LockScreenProps): React.ReactElement {
  const { tenant, language, t, bi } = useSystemat();
  const [unlockMode, setUnlockMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [currentTime, setCurrentTime] = useState('');

  // ساعة حية في شاشة القفل متوافقة مع لغة المتجر
  useEffect(() => {
    const locale = language === 'en' ? 'en-US' : 'ar-EG-u-nu-latn';
    const updateTime = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString(locale, {
        hour: '2-digit',
        minute: '2-digit',
      });
      const dateStr = now.toLocaleDateString(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
      setCurrentTime(`${timeStr} • ${dateStr}`);
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, [language]);

  // دعم لوحة المفاتيح لوضع PIN
  useEffect(() => {
    if (unlockMode !== 'pin') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        sounds.playClick();
        if (pin.length < 4) {
          const nextPin = pin + e.key;
          setPin(nextPin);
          setError(null);
          if (nextPin.length === 4) {
            handleUnlock(nextPin);
          }
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        sounds.playClick();
        setPin((prev) => prev.slice(0, -1));
        setError(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleUnlock();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pin, unlockMode]);

  const triggerError = (msg: string) => {
    sounds.playError();
    setError(msg);
    setIsShaking(true);
    setPin('');
    setTimeout(() => setIsShaking(false), 400);
  };

  const handleDigit = (digit: string) => {
    sounds.playClick();
    if (pin.length < 4) {
      const nextPin = pin + digit;
      setPin(nextPin);
      setError(null);
      if (nextPin.length === 4) {
        handleUnlock(nextPin);
      }
    }
  };

  const handleBackspace = () => {
    sounds.playClick();
    setPin((prev) => prev.slice(0, -1));
    setError(null);
  };

  const handleClear = () => {
    sounds.playClick();
    setPin('');
    setError(null);
  };

  const handleUnlock = async (pinOverride?: string) => {
    const electron = (window as any).electron;

    if (unlockMode === 'pin') {
      const effectivePin = pinOverride || pin;
      if (!effectivePin || effectivePin.length !== 4) {
        triggerError(bi('يرجى إدخال رمز PIN المكون من 4 أرقام', 'Please enter your 4-digit PIN'));
        return;
      }

      setIsVerifying(true);
      setError(null);
      try {
        if (!electron?.unlockScreen) {
          triggerError(bi('تعذر الاتصال بخدمة قفل الشاشة.', 'Unable to reach screen-lock service.'));
          return;
        }
        const res = await electron.unlockScreen({ pin: effectivePin, userId: currentUser.id });
        if (res?.success) {
          sounds.playSaleSuccess();
          setPin('');
          onUnlock();
        } else {
          triggerError(res?.error || bi('رمز PIN غير صحيح لهذا الحساب', 'Incorrect PIN for this account'));
        }
      } catch (err: any) {
        triggerError(err?.message || bi('خطأ أثناء فتح القفل', 'Error unlocking screen'));
      } finally {
        setIsVerifying(false);
      }
      return;
    }

    // وضع كلمة المرور (مفيد للحسابات التي لا تملك PIN)
    if (!password) {
      triggerError(bi('يرجى إدخال كلمة المرور', 'Please enter your password'));
      return;
    }

    setIsVerifying(true);
    setError(null);
    try {
      if (!electron?.unlockScreen) {
        triggerError(bi('تعذر الاتصال بخدمة قفل الشاشة.', 'Unable to reach screen-lock service.'));
        return;
      }
      const res = await electron.unlockScreen({ password, userId: currentUser.id });
      if (res?.success) {
        sounds.playSaleSuccess();
        setPassword('');
        onUnlock();
      } else {
        triggerError(res?.error || bi('كلمة المرور غير صحيحة', 'Incorrect password'));
      }
    } catch (err: any) {
      triggerError(err?.message || bi('خطأ أثناء فتح القفل', 'Error unlocking screen'));
    } finally {
      setIsVerifying(false);
    }
  };

  const storeTitle = tenant?.store_name || t('brandName');
  const storeLogoSrc = tenant?.store_logo || systematLogo;
  const roleLabel =
    currentUser.role === 'owner'
      ? t('role.owner')
      : currentUser.role === 'manager'
      ? t('role.manager')
      : currentUser.role === 'cashier'
      ? t('role.cashier')
      : ROLE_LABELS[currentUser.role] || currentUser.role;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'var(--bg-app)',
        backdropFilter: 'blur(28px)',
        WebkitBackdropFilter: 'blur(28px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'safe center',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        color: 'var(--text-main)',
        userSelect: 'none',
        padding: 16,
        fontFamily: 'var(--font-family, system-ui, sans-serif)',
      }}
    >
      <div
        className={isShaking ? 'animate-shake' : 'animate-scale-in'}
        style={{
          width: '100%',
          maxWidth: 420,
          margin: 'auto 0',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: 22,
          border: '1.5px solid var(--border-accent)',
          boxShadow: 'var(--shadow-lg)',
          padding: '22px 20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 15,
        }}
      >
        {/* ساعة القفل */}
        <div
          style={{
            fontSize: 12.5,
            color: 'var(--text-secondary)',
            fontWeight: 600,
            backgroundColor: 'var(--bg-surface-soft)',
            padding: '4px 14px',
            borderRadius: 20,
            border: '1px solid var(--border-light)',
          }}
        >
          {currentTime}
        </div>

        {/* شعار المتجر مع شارة القفل */}
        <div style={{ position: 'relative', marginTop: 2 }}>
          <div
            style={{
              width: 76,
              height: 76,
              borderRadius: 18,
              padding: 2.5,
              background: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img
              src={storeLogoSrc}
              alt={storeTitle}
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 15,
                objectFit: 'cover',
                backgroundColor: 'var(--bg-app)',
              }}
            />
          </div>
          <div
            style={{
              position: 'absolute',
              bottom: -2,
              right: -2,
              width: 26,
              height: 26,
              borderRadius: '50%',
              backgroundColor: 'var(--color-primary)',
              color: 'var(--color-primary-contrast)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              border: '2px solid var(--bg-surface)',
            }}
          >
            <Lock size={13} strokeWidth={2.6} />
          </div>
        </div>

        <div style={{ textAlign: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 18.5, fontWeight: 800, color: 'var(--text-main)' }}>
            {storeTitle} • {bi('الشاشة مقفلة', 'Screen Locked')}
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>
            {unlockMode === 'pin'
              ? bi('أدخل رمز PIN الخاص بحسابك لاستئناف العمل', 'Enter your personal PIN to resume')
              : bi('أدخل كلمة المرور الخاصة بحسابك لفتح الشاشة', 'Enter your account password to unlock')}
          </p>
        </div>

        {/* بطاقة المستخدم النشط */}
        <div
          style={{
            width: '100%',
            backgroundColor: 'var(--bg-surface-soft)',
            borderRadius: 14,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            boxSizing: 'border-box',
            border: '1px solid var(--border-light)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-input)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <User size={16} color="var(--color-primary)" />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-main)' }}>{currentUser.display_name}</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>{roleLabel}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              onSwitchUser();
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-input)',
              borderRadius: 8,
              padding: '6px 10px',
              color: 'var(--color-primary)',
              fontSize: 12,
              cursor: 'pointer',
              fontWeight: 700,
            }}
          >
            <ArrowLeftRight size={13} />
            <span>{bi('تبديل', 'Switch')}</span>
          </button>
        </div>

        {/* تبديل PIN / كلمة المرور */}
        <div className="sys-auth-seg" style={{ width: '100%' }}>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setUnlockMode('pin');
              setError(null);
            }}
            className={`sys-auth-seg-btn ${unlockMode === 'pin' ? 'active' : ''}`}
          >
            <KeyRound size={14} />
            <span>{bi('كود PIN', 'PIN Code')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setUnlockMode('password');
              setError(null);
            }}
            className={`sys-auth-seg-btn ${unlockMode === 'password' ? 'active' : ''}`}
          >
            <Lock size={14} />
            <span>{bi('كلمة المرور', 'Password')}</span>
          </button>
        </div>

        {error && (
          <div
            className="animate-slide-up"
            style={{
              width: '100%',
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid rgba(var(--color-danger-rgb), 0.4)',
              borderRadius: 10,
              padding: '8px 12px',
              color: 'var(--color-danger-text)',
              fontSize: 12.5,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        {unlockMode === 'pin' ? (
          <>
            {/* نقاط PIN */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 18,
                height: 46,
                width: '100%',
                backgroundColor: 'var(--bg-surface-soft)',
                borderRadius: 14,
                border: '1px solid var(--border-light)',
              }}
            >
              {[0, 1, 2, 3].map((idx) => {
                const isFilled = idx < pin.length;
                return (
                  <div
                    key={idx}
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      background: isFilled ? 'var(--color-primary)' : 'transparent',
                      border: isFilled ? 'none' : '1.5px solid var(--border-input)',
                      transform: isFilled ? 'scale(1.2)' : 'scale(1)',
                      transition: 'all 0.16s ease',
                    }}
                  />
                );
              })}
            </div>

            {/* لوحة الأرقام */}
            <div
              style={{
                width: '100%',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 8,
                direction: 'ltr',
              }}
            >
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleDigit(d)}
                  style={{
                    height: 48,
                    fontSize: 20,
                    fontWeight: 700,
                    borderRadius: 12,
                    border: '1px solid var(--border-light)',
                    backgroundColor: 'var(--bg-surface-soft)',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                  }}
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={handleClear}
                style={{
                  height: 48,
                  fontSize: 13,
                  fontWeight: 700,
                  borderRadius: 12,
                  border: '1px solid rgba(var(--color-danger-rgb), 0.35)',
                  backgroundColor: 'var(--color-danger-bg)',
                  color: 'var(--color-danger-text)',
                  cursor: 'pointer',
                }}
              >
                {t('login.clear')}
              </button>
              <button
                type="button"
                onClick={() => handleDigit('0')}
                style={{
                  height: 48,
                  fontSize: 20,
                  fontWeight: 700,
                  borderRadius: 12,
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-surface-soft)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                }}
              >
                0
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                style={{
                  height: 48,
                  borderRadius: 12,
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-surface-soft)',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Delete size={19} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleUnlock()}
              disabled={isVerifying || pin.length !== 4}
              className="btn btn-primary"
              style={{ width: '100%', height: 46, borderRadius: 12, fontSize: 14.5 }}
            >
              {isVerifying ? bi('جاري التحقق...', 'Verifying...') : bi('فتح الشاشة', 'Unlock Screen')}
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleUnlock();
            }}
            style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div className="sys-auth-field" style={{ height: 46 }}>
              <span className="sys-auth-field-icon">
                <Lock size={16} />
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={bi('أدخل كلمة المرور', 'Enter password')}
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            <button
              type="submit"
              disabled={isVerifying || !password}
              className="btn btn-primary"
              style={{ width: '100%', height: 46, borderRadius: 12, fontSize: 14.5 }}
            >
              {isVerifying ? bi('جاري التحقق...', 'Verifying...') : bi('فتح الشاشة بكلمة المرور', 'Unlock with Password')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default LockScreen;
