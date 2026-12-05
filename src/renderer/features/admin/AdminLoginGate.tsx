import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
} from 'lucide-react';
import { SuperAdminEnvInfo, SuperAdminSession } from '../../../shared/types/admin.types';
import { useSystemat } from '../../lib/SystematContext';
import { sounds } from '../../lib/sounds';
import { Button } from '../../components/common/Button';
import systematLogo from '../../assets/systemat-logo.jpg';
import { superAdminApi } from './adminApi';
import './admin.css';

interface AdminLoginGateProps {
  onAuthenticated: (session: SuperAdminSession) => void;
  onExit: () => void;
}

export function AdminLoginGate({ onAuthenticated, onExit }: AdminLoginGateProps): React.ReactElement {
  const { language, toggleLanguage, isDark, toggleTheme, bi } = useSystemat();
  const [envInfo, setEnvInfo] = useState<SuperAdminEnvInfo | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAr = language === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  useEffect(() => {
    let active = true;
    superAdminApi
      .getEnvInfo()
      .then((res) => {
        if (active && res?.success && res.data) {
          setEnvInfo(res.data);
        }
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      sounds.playError();
      setError(bi('يرجى إدخال البريد أو اسم المستخدم وكلمة المرور.', 'Please enter email/username and password.'));
      return;
    }
    if (envInfo?.requiresPin && !pin.trim()) {
      sounds.playError();
      setError(bi('يرجى إدخال رمز PIN السري المحدد في ملف .env.', 'Please enter the secret PIN configured in .env.'));
      return;
    }

    setIsLoading(true);
    try {
      const res = await superAdminApi.login({
        identifier: identifier.trim(),
        password,
        pin: pin.trim() || undefined,
      });

      if (res.success && res.session) {
        sounds.playSaleSuccess();
        onAuthenticated(res.session);
      } else {
        sounds.playError();
        setError(res.error || bi('بيانات الدخول غير صحيحة.', 'Invalid credentials.'));
      }
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('تعذر الاتصال بخدمة التحقق.', 'Authentication service unavailable.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="sa-login-shell">
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          maxWidth: 1120,
          width: '100%',
          margin: '0 auto 14px',
        }}
      >
        <Button type="button" variant="secondary" size="sm" onClick={onExit}>
          <BackIcon size={15} />
          <span>{bi('العودة للبرنامج', 'Back to App')}</span>
        </Button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              sounds.playClick();
              toggleLanguage();
            }}
          >
            <Globe size={14} />
            <span>{isAr ? 'English' : 'العربية'}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              sounds.playClick();
              toggleTheme();
            }}
          >
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </Button>
        </div>
      </header>

      <div className="sa-login-card animate-scale-in">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <img
            src={systematLogo}
            alt="Systemat"
            style={{
              width: 58,
              height: 58,
              borderRadius: 14,
              objectFit: 'cover',
              border: '1px solid var(--border-light)',
            }}
          />
          <span className="badge badge-primary">
            <ShieldCheck size={13} />
            <span>
              {superAdminApi.isSubdomainMode()
                ? bi('بوابة الإدارة المركزية · Subdomain', 'Super-Admin Subdomain Portal')
                : bi('لوحة الإدارة المركزية المدمجة', 'Embedded Super-Admin Console')}
            </span>
          </span>
          <h1 style={{ fontSize: 19, fontWeight: 800, margin: 0 }}>
            {bi('تسجيل دخول السوبر أدمن', 'Super-Admin Sign In')}
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>
            {bi(
              'بيانات التحقق محمية ومشفرة على الخادم للتحكم الكامل بجميع المتاجر والحسابات والحظر الفوري.',
              'Credentials are verified securely server-side for complete platform, store & instant ban control.'
            )}
          </p>
        </div>

        {/* مؤشر حالة ملف .env بدون كشف أي أسرار */}
        {envInfo && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-soft)',
              border: '1px solid var(--border-light)',
              fontSize: 11.5,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('مصادقة ملف .env:', '.env Auth Config:')}</span>
              <strong style={{ color: envInfo.isEnvConfigured ? 'var(--color-success-text)' : 'var(--badge-warn-text)' }}>
                {envInfo.isEnvConfigured
                  ? bi(`مفعّلة (${envInfo.configuredIdentifierHint})`, `Active (${envInfo.configuredIdentifierHint})`)
                  : bi('غير مضبوطة (يستخدم Supabase RLS)', 'Not set (Supabase RLS fallback)')}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('صلاحيات السحابة (Service Role):', 'Cloud Service Role:')}</span>
              <strong style={{ color: envInfo.hasServiceRoleKey ? 'var(--color-success-text)' : 'var(--badge-warn-text)' }}>
                {envInfo.hasServiceRoleKey ? bi('تحكم كامل جاهز', 'Full Control Ready') : bi('محدود', 'Limited')}
              </strong>
            </div>
          </div>
        )}

        {error && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger-text)',
              border: '1px solid rgba(var(--color-danger-rgb), 0.3)',
              fontSize: 12.5,
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
              {bi('البريد الإلكتروني أو اسم المستخدم (.env)', 'Admin Email or Username (.env)')}
            </label>
            <div className="sys-auth-field">
              <span className="sys-auth-field-icon">
                <UserCheck size={15} />
              </span>
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin@systemat.com / superadmin"
                autoComplete="username"
                autoFocus
                required
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
              {bi('كلمة المرور (SUPER_ADMIN_PASSWORD)', 'Password (SUPER_ADMIN_PASSWORD)')}
            </label>
            <div className="sys-auth-field">
              <span className="sys-auth-field-icon">
                <Lock size={15} />
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex' }}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {(envInfo?.requiresPin ?? true) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                {bi('رمز PIN السري (SUPER_ADMIN_PIN)', 'Secret PIN (SUPER_ADMIN_PIN)')}
              </label>
              <div className="sys-auth-field">
                <span className="sys-auth-field-icon">
                  <KeyRound size={15} />
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required={Boolean(envInfo?.requiresPin)}
                />
              </div>
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" isLoading={isLoading} style={{ width: '100%', marginTop: 4 }}>
            <ShieldCheck size={16} />
            <span>{bi('فتح لوحة الإدارة الشاملة', 'Unlock Super-Admin Console')}</span>
          </Button>
        </form>
      </div>
    </div>
  );
}

export default AdminLoginGate;
