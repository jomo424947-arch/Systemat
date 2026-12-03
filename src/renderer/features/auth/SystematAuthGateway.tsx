import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Eye,
  EyeOff,
  ImagePlus,
  Key,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShoppingBag,
  Smartphone,
  Stethoscope,
  Store,
  Trash2,
  User,
  WifiOff,
} from 'lucide-react';
import { BusinessType, GoogleVerifyResult, TenantProfile } from '../../../shared/types/systemat.types';
import { SafeUser } from '../../../shared/types/users.types';
import { api } from '../../lib/api';
import { compressLogoFileToDataUrl } from '../../lib/logo-utils';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';
import { AuthShell } from './AuthShell';

interface SystematAuthGatewayProps {
  onSetupComplete: (user: SafeUser, tenant?: TenantProfile) => void;
  initialMode?: 'register' | 'cloud-login';
  initialBusinessType?: BusinessType;
  onCancel?: () => void;
}

const CURRENCY_OPTIONS = [
  { value: 'ج.م', labelAr: 'جنيه مصري (ج.م)', labelEn: 'Egyptian Pound (EGP)' },
  { value: 'ر.س', labelAr: 'ريال سعودي (ر.س)', labelEn: 'Saudi Riyal (SAR)' },
  { value: 'د.إ', labelAr: 'درهم إماراتي (د.إ)', labelEn: 'UAE Dirham (AED)' },
  { value: 'د.ك', labelAr: 'دينار كويتي (د.ك)', labelEn: 'Kuwaiti Dinar (KWD)' },
  { value: 'د.أ', labelAr: 'دينار أردني (د.أ)', labelEn: 'Jordanian Dinar (JOD)' },
  { value: '$', labelAr: 'دولار أمريكي ($)', labelEn: 'US Dollar ($)' },
];

const SYSTEM_CHOICES: Array<{
  id: BusinessType;
  brandName: string;
  icon: typeof Smartphone;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
}> = [
  {
    id: 'mobile_shop',
    brandName: 'Mobix',
    icon: Smartphone,
    titleAr: 'موبايلات وصيانة',
    titleEn: 'Mobile & Repair',
    descAr: 'بيع، ورشة صيانة، سيريال وضمان، ومستعمل.',
    descEn: 'POS, repair bench, IMEI warranty & trade-in.',
  },
  {
    id: 'vet_pharmacy',
    brandName: 'Vetra',
    icon: Stethoscope,
    titleAr: 'صيدلية بيطرية',
    titleEn: 'Vet Pharmacy',
    descAr: 'أدوية وتحصينات وتشغيلات وتنبيهات صلاحية.',
    descEn: 'Medicines, vaccines, batches & expiry alerts.',
  },
  {
    id: 'general_retail',
    brandName: 'Systemat Retail',
    icon: ShoppingBag,
    titleAr: 'محلات وتجارة',
    titleEn: 'Retail & Stores',
    descAr: 'كاشير باركود، جرد مخزن، وأرباح يومية.',
    descEn: 'Barcode POS, stocktaking & daily profit.',
  },
];

function GoogleIcon({ size = 16 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

export function SystematAuthGateway({
  onSetupComplete,
  initialMode = 'register',
  initialBusinessType = 'mobile_shop',
  onCancel,
}: SystematAuthGatewayProps): React.ReactElement {
  const { language, theme, bi } = useSystemat();
  const [mode, setMode] = useState<'register' | 'cloud-login'>(initialMode);
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [businessType, setBusinessType] = useState<BusinessType>(initialBusinessType);

  // Step 2: Store details
  const [storeName, setStoreName] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storeLogo, setStoreLogo] = useState('');
  const [currency, setCurrency] = useState('ج.م');
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Step 3: Owner & auth method
  const isWebOrMobileRuntime = Boolean((window as any).electron?.isWebBridge);
  const [signupMethod, setSignupMethod] = useState<'google' | 'email' | 'offline'>(
    isWebOrMobileRuntime ? 'email' : 'google'
  );
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localPassword, setLocalPassword] = useState('');
  const [activationCode, setActivationCode] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [googleWaiting, setGoogleWaiting] = useState(false);
  const [verifiedGoogle, setVerifiedGoogle] = useState<GoogleVerifyResult | null>(null);
  const googleCancelledRef = useRef(false);

  // Cloud login state
  const [loginMethod, setLoginMethod] = useState<'google' | 'email'>(
    isWebOrMobileRuntime ? 'email' : 'google'
  );
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [showLoginPin, setShowLoginPin] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const isAr = language === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;
  const BackArrowIcon = isAr ? ArrowRight : ArrowLeft;
  const activeChoice = SYSTEM_CHOICES.find((c) => c.id === businessType) || SYSTEM_CHOICES[0];

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await compressLogoFileToDataUrl(file, 256);
      setStoreLogo(dataUrl);
      sounds.playClick();
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('مش قادرين نقرأ صورة اللوجو دي، جرّب صورة تانية.', 'Failed to load logo image.'));
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const validateStep2 = (): boolean => {
    setError(null);
    if (!storeName.trim() || storeName.trim().length < 2) {
      sounds.playError();
      setError(bi('اكتب اسم المحل أو الصيدلية الأول (حرفين على الأقل).', 'Please enter your store name (min 2 chars).'));
      return false;
    }
    const cleanPhone = storePhone.trim().replace(/[\s\-()]/g, '');
    if (cleanPhone && !/^\+?\d{7,15}$/.test(cleanPhone)) {
      sounds.playError();
      setError(bi('رقم التليفون مش مظبوط — اكتب من 7 لـ 15 رقم.', 'Invalid phone number (7 to 15 digits).'));
      return false;
    }
    return true;
  };

  const validateStep3 = (): boolean => {
    setError(null);
    if (!ownerName.trim() && !verifiedGoogle?.fullName) {
      sounds.playError();
      setError(bi('اكتب اسم صاحب المحل عشان نكمل.', 'Please enter the owner full name.'));
      return false;
    }
    if (!/^\d{4}$/.test(pin.trim())) {
      sounds.playError();
      setError(bi('كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط.', 'Quick PIN must be exactly 4 digits.'));
      return false;
    }
    if (signupMethod === 'email') {
      const cleanEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        sounds.playError();
        setError(bi('اكتب بريد إلكتروني صحيح.', 'Please enter a valid email address.'));
        return false;
      }
      if (!password || password.length < 6) {
        sounds.playError();
        setError(bi('كلمة المرور لازم تكون 6 حروف أو أرقام على الأقل.', 'Password must be at least 6 characters.'));
        return false;
      }
    } else if (signupMethod === 'offline') {
      if (!localPassword || localPassword.length < 6) {
        sounds.playError();
        setError(bi('اكتب كلمة مرور محلية للمالك (6 حروف على الأقل).', 'Please set a local owner password (min 6 characters).'));
        return false;
      }
    } else if (signupMethod === 'google' && localPassword && localPassword.length < 6) {
      sounds.playError();
      setError(bi('كلمة المرور الاحتياطية لو كتبتها لازم تكون 6 حروف على الأقل.', 'Optional local backup password must be at least 6 characters.'));
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    sounds.playClick();
    if (step === 1) setStep(2);
    else if (step === 2 && validateStep2()) setStep(3);
    else if (step === 3 && validateStep3()) setStep(4);
  };

  const handleVerifyGoogleClick = async () => {
    if (isLoading) return;
    setError(null);
    setNotice(null);

    if (!api?.verifyGoogleAccount) {
      sounds.playError();
      setError(bi('التسجيل بجوجل متاح من داخل برنامج سيستمات.', 'Google sign-in requires the desktop application.'));
      return;
    }

    googleCancelledRef.current = false;
    setIsLoading(true);
    setGoogleWaiting(true);
    try {
      const res = await api.verifyGoogleAccount();
      if (googleCancelledRef.current || res?.cancelled) return;

      if (res?.success && res.email) {
        sounds.playSaleSuccess();
        setVerifiedGoogle(res);
        if (!ownerName.trim() && res.fullName) setOwnerName(res.fullName);
        if (res.hasExistingTenant) {
          setNotice(
            bi(
              `تم تأكيد الحساب (${res.email}) — لقينا محل مربوط بيه بالفعل${res.existingStoreName ? ` (${res.existingStoreName})` : ''}. اكتب الـ PIN وكمل عشان نسترجع بياناتك.`,
              `Verified (${res.email}) — existing store${res.existingStoreName ? ` (${res.existingStoreName})` : ''} linked. Enter your 4-digit PIN and finish to restore it.`
            )
          );
        }
      } else {
        sounds.playError();
        setError(res?.error || bi('معرفناش نأكد حساب جوجل، جرّب تاني.', 'Failed to verify Google account.'));
      }
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('اتأكد من النت وحاول تاني.', 'Please check your internet connection.'));
    } finally {
      setIsLoading(false);
      setGoogleWaiting(false);
    }
  };

  const handleCancelGoogle = async () => {
    googleCancelledRef.current = true;
    try {
      await api?.cancelGoogleAuth?.();
    } catch {
      // ignore
    }
  };

  const handleFinalRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    if (!validateStep2() || !validateStep3()) return;

    setError(null);
    setNotice(null);
    setIsLoading(true);

    try {
      if (signupMethod === 'google') {
        if (!api?.googleAuthStore) {
          throw new Error(bi('التسجيل بجوجل متاح من داخل تطبيق سطح المكتب.', 'Google sign-in requires the desktop app.'));
        }
        const shouldReuse = Boolean(verifiedGoogle?.email);
        googleCancelledRef.current = false;
        setGoogleWaiting(!shouldReuse);
        const res = await api.googleAuthStore({
          mode: 'register',
          pin: pin.trim(),
          ownerName: ownerName.trim() || verifiedGoogle?.fullName || undefined,
          storeName: storeName.trim() || verifiedGoogle?.existingStoreName || 'Store',
          storePhone: storePhone.trim() || undefined,
          storeAddress: storeAddress.trim() || undefined,
          storeLogo: storeLogo || undefined,
          currency,
          localPassword: localPassword.trim() || undefined,
          businessType,
          language,
          theme,
          useVerifiedSession: shouldReuse,
        });

        if (res?.success && res.user) {
          sounds.playSaleSuccess();
          onSetupComplete(res.user as SafeUser, res.tenant);
          return;
        }
        if (googleCancelledRef.current) return;
        throw new Error(res?.error || bi('تعذر إنشاء الحساب عبر جوجل.', 'Google registration failed.'));
      }

      if (signupMethod === 'email') {
        if (!api?.registerStore) {
          throw new Error(bi('تسجيل المتجر متاح من داخل تطبيق سطح المكتب.', 'Store registration requires the desktop app.'));
        }
        const res = await api.registerStore({
          storeName: storeName.trim(),
          storePhone: storePhone.trim() || undefined,
          storeAddress: storeAddress.trim() || undefined,
          storeLogo: storeLogo || undefined,
          currency,
          ownerName: ownerName.trim(),
          email: email.trim().toLowerCase(),
          password,
          pin: pin.trim(),
          businessType,
          language,
          theme,
          activationCode: activationCode.trim() || undefined,
        });

        if (res?.success && res.user) {
          sounds.playSaleSuccess();
          onSetupComplete(res.user as SafeUser, res.tenant);
          return;
        }
        throw new Error(res?.error || bi('فشل تسجيل المتجر بالبريد الإلكتروني.', 'Email registration failed.'));
      }

      if (!api?.registerStore) {
        throw new Error(bi('التشغيل المحلي متاح من داخل تطبيق سطح المكتب.', 'Offline setup requires the desktop app.'));
      }
      const res = await api.registerStore({
        storeName: storeName.trim(),
        storePhone: storePhone.trim() || undefined,
        storeAddress: storeAddress.trim() || undefined,
        storeLogo: storeLogo || undefined,
        currency,
        ownerName: ownerName.trim(),
        email:
          email.trim().toLowerCase() ||
          `owner@${storeName.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'store'}.local`,
        password: localPassword,
        pin: pin.trim(),
        businessType,
        language,
        theme,
        offlineOnly: true,
        activationCode: activationCode.trim() || undefined,
      });

      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onSetupComplete(res.user as SafeUser, res.tenant);
        return;
      }
      throw new Error(res?.error || bi('فشل تجهيز المحل المحلي.', 'Offline store initialization failed.'));
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('حصل خطأ غير متوقع، حاول تاني.', 'Unexpected error, please try again.'));
    } finally {
      setIsLoading(false);
      setGoogleWaiting(false);
    }
  };

  const handleCloudGoogleLogin = async () => {
    if (isLoading) return;
    setError(null);
    setNotice(null);

    if (!/^\d{4}$/.test(loginPin.trim())) {
      sounds.playError();
      setError(bi('اكتب كود دخول سريع (4 أرقام) للجهاز ده الأول.', 'Please enter a 4-digit quick PIN for this device first.'));
      return;
    }
    if (!api?.googleAuthStore) {
      sounds.playError();
      setError(bi('استرجاع الحساب متاح من داخل برنامج سيستمات.', 'Restore requires the desktop app.'));
      return;
    }

    googleCancelledRef.current = false;
    setIsLoading(true);
    setGoogleWaiting(true);
    try {
      const res = await api.googleAuthStore({
        mode: 'login',
        pin: loginPin.trim(),
        language,
        theme,
      });
      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onSetupComplete(res.user as SafeUser, res.tenant);
        return;
      }
      if (googleCancelledRef.current) return;
      if (res?.accountEmail && !res?.tenant) {
        sounds.playWarning();
        setVerifiedGoogle({
          success: true,
          email: res.accountEmail,
          emailVerified: true,
          hasExistingTenant: false,
        });
        setSignupMethod('google');
        setPin(loginPin.trim());
        setMode('register');
        setStep(2);
        setNotice(
          bi(
            `تم تأكيد جوجل (${res.accountEmail}) بس مفيش محل مربوط بيه لسه. كمل بيانات محلك وهنفتحهولك فوراً.`,
            `Verified (${res.accountEmail}) with no linked store yet. Fill in your store details to create it now.`
          )
        );
        return;
      }
      sounds.playError();
      setError(res?.error || bi('معرفناش ندخل بحساب جوجل.', 'Google sign-in failed.'));
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('اتأكد من اتصالك بالنت وحاول تاني.', 'Please check your internet connection.'));
    } finally {
      setIsLoading(false);
      setGoogleWaiting(false);
    }
  };

  const handleCloudEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);
    setNotice(null);

    const cleanEmail = loginEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !loginPassword) {
      sounds.playError();
      setError(bi('اكتب البريد الإلكتروني وكلمة المرور.', 'Please enter your email and password.'));
      return;
    }
    if (!/^\d{4}$/.test(loginPin.trim())) {
      sounds.playError();
      setError(bi('اكتب كود PIN من 4 أرقام للدخول السريع على الجهاز ده.', 'Please enter a 4-digit quick PIN for this device.'));
      return;
    }

    setIsLoading(true);
    try {
      if (!api?.cloudLoginStore) {
        throw new Error(bi('استرجاع الحساب متاح من داخل برنامج سيستمات.', 'Account restore requires the desktop app.'));
      }
      const res = await api.cloudLoginStore({
        email: cleanEmail,
        password: loginPassword,
        localPin: loginPin.trim(),
      });
      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onSetupComplete(res.user as SafeUser, res.tenant);
      } else {
        sounds.playError();
        setError(res?.error || bi('اتأكد من البريد وكلمة المرور وحاول تاني.', 'Sign-in failed. Check email and password.'));
      }
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('اتأكد من النت وحاول تاني.', 'Please check your internet connection.'));
    } finally {
      setIsLoading(false);
    }
  };

  const STEP_LABELS = [
    { num: 1 as const, ar: 'النشاط', en: 'System' },
    { num: 2 as const, ar: 'المحل', en: 'Store' },
    { num: 3 as const, ar: 'المالك', en: 'Owner' },
    { num: 4 as const, ar: 'التأكيد', en: 'Launch' },
  ];

  const footerRight = (
    <span>
      {bi('كل محل ليه قاعدة بيانات مستقلة ومعزولة 100%', 'Each store runs on its own 100% isolated database')}
    </span>
  );

  return (
    <AuthShell wide onBack={onCancel} footerRight={footerRight}>
      {/* Mode Header */}
      <div className="sp-auth-card-header">
        <div className="sp-auth-system-chip">
          <Store size={13} />
          <span>
            {mode === 'register'
              ? bi('خطوة واحدة وتبدأ شغل محلك', 'Create your store account')
              : bi('استرجاع سحابي آمن', 'Cloud store restore')}
          </span>
        </div>
        <h1 className="sp-auth-title">
          {mode === 'register'
            ? bi('افتح حساب محلك على سيستمات', 'Create your Systemat store')
            : bi('أهلاً بيك من جديد', 'Sign in to your store')}
        </h1>
        <p className="sp-auth-subtitle">
          {mode === 'register'
            ? bi('اختار نشاطك واكتب بيانات المحل وابدأ البيع في دقيقة.', 'Pick your business type, add store info, and launch in a minute.')
            : bi('ادخل بحساب جوجل أو بالإيميل وهنرجّعلك بيانات محلك فوراً.', 'Sign in with Google or email to restore your store on this device.')}
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="sp-seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'register'}
          className={`sp-seg-btn ${mode === 'register' ? 'active' : ''}`}
          onClick={() => {
            sounds.playClick();
            setMode('register');
            setError(null);
            setNotice(null);
          }}
        >
          {bi('إنشاء حساب محل جديد', 'Create account')}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'cloud-login'}
          className={`sp-seg-btn ${mode === 'cloud-login' ? 'active' : ''}`}
          onClick={() => {
            sounds.playClick();
            setMode('cloud-login');
            setError(null);
            setNotice(null);
          }}
        >
          {bi('عندي حساب بالفعل', 'I have an account')}
        </button>
      </div>

      {error && (
        <div className="sp-alert sp-alert-error" role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="sp-alert sp-alert-warn" role="status">
          <Clock size={15} style={{ flexShrink: 0 }} />
          <span>{notice}</span>
        </div>
      )}

      {mode === 'register' ? (
        <form onSubmit={handleFinalRegisterSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Compact Stepper */}
          <div className="sp-steps-row">
            {STEP_LABELS.map((s) => {
              const isCurrent = step === s.num;
              const isDone = step > s.num;
              return (
                <button
                  key={s.num}
                  type="button"
                  onClick={() => {
                    if (s.num < step) {
                      sounds.playClick();
                      setStep(s.num);
                      setError(null);
                    }
                  }}
                  className={`sp-step-pill ${isCurrent ? 'active' : ''} ${isDone ? 'done clickable' : ''}`}
                >
                  <span className="sp-step-badge">{isDone ? <Check size={10} strokeWidth={3} /> : s.num}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {isAr ? s.ar : s.en}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Step 1: Choose Business Type */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className="sp-select-label">{bi('اختار نوع نشاط محلك', 'Choose your business system')}</span>
              <div className="sp-staff-grid sp-staff-grid-3">
                {SYSTEM_CHOICES.map((choice) => {
                  const Icon = choice.icon;
                  const selected = businessType === choice.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() => {
                        sounds.playClick();
                        setBusinessType(choice.id);
                      }}
                      className={`sp-staff-card ${selected ? 'active' : ''}`}
                      style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8, padding: 12 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                        <span
                          className="sp-avatar-box"
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            backgroundColor: selected ? 'var(--sp-primary)' : 'var(--sp-bg-soft)',
                            color: selected ? 'var(--sp-on-primary)' : 'var(--sp-primary)',
                            border: '1px solid var(--sp-border)',
                          }}
                        >
                          <Icon size={15} />
                        </span>
                        {selected && (
                          <span className="sp-check-badge">
                            <Check size={11} strokeWidth={3} />
                          </span>
                        )}
                      </div>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--sp-text)' }}>{choice.brandName}</div>
                        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--sp-primary)', marginTop: 1 }}>
                          {isAr ? choice.titleAr : choice.titleEn}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--sp-text-3)', marginTop: 4, lineHeight: 1.45 }}>
                          {isAr ? choice.descAr : choice.descEn}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 2: Store Identity */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Optional Logo Upload */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 12,
                  backgroundColor: 'var(--sp-bg-soft)',
                  border: '1px dashed var(--sp-border-strong)',
                }}
              >
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 11,
                    overflow: 'hidden',
                    border: '1px solid var(--sp-border)',
                    backgroundColor: 'var(--sp-surface)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {storeLogo ? (
                    <img src={storeLogo} alt="Logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <ImagePlus size={18} color="var(--sp-text-3)" />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--sp-text)' }}>
                    {bi('لوجو المحل (اختياري)', 'Store Logo (Optional)')}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--sp-text-3)' }}>
                    {bi('بيظهر على الفواتير المطبوعة وشاشة الكاشير', 'Appears on printed receipts & app header')}
                  </div>
                </div>

                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoFileChange}
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-sm"
                  onClick={() => logoInputRef.current?.click()}
                >
                  {storeLogo ? bi('تغيير', 'Change') : bi('رفع صورة', 'Upload')}
                </button>
                {storeLogo && (
                  <button
                    type="button"
                    className="sp-icon-pill sp-icon-circle"
                    onClick={() => setStoreLogo('')}
                    aria-label={bi('حذف اللوجو', 'Remove logo')}
                    style={{ color: 'var(--sp-danger-text)' }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>

              <div className="sp-form-2col">
                <div className="sp-field-group">
                  <label className="sp-field-label">
                    {bi('اسم المحل / الصيدلية *', 'Store / Pharmacy Name *')}
                  </label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><Store size={14} /></span>
                    <input
                      type="text"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder={
                        businessType === 'vet_pharmacy'
                          ? bi('مثال: صيدلية الرحمة البيطرية', 'e.g. Al-Rahma Vet')
                          : businessType === 'general_retail'
                          ? bi('مثال: متجر السلام', 'e.g. Al-Salam Store')
                          : bi('مثال: سنتر النور للموبايلات', 'e.g. Al-Noor Mobile')
                      }
                    />
                  </div>
                </div>

                <div className="sp-field-group">
                  <label className="sp-field-label">{bi('رقم التليفون / واتساب', 'Phone / WhatsApp')}</label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><Phone size={14} /></span>
                    <input
                      type="tel"
                      dir="ltr"
                      className="sp-num"
                      value={storePhone}
                      onChange={(e) => setStorePhone(e.target.value)}
                      placeholder="010xxxxxxxx"
                      style={{ textAlign: isAr ? 'right' : 'left' }}
                    />
                  </div>
                </div>
              </div>

              <div className="sp-form-2col">
                <div className="sp-field-group">
                  <label className="sp-field-label">{bi('العنوان (اختياري)', 'Address (Optional)')}</label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><MapPin size={14} /></span>
                    <input
                      type="text"
                      value={storeAddress}
                      onChange={(e) => setStoreAddress(e.target.value)}
                      placeholder={bi('المدينة — الشارع', 'City, Street')}
                    />
                  </div>
                </div>

                <div className="sp-field-group">
                  <label className="sp-field-label">{bi('العملة', 'Currency')}</label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><Coins size={14} /></span>
                    <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                      {CURRENCY_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {isAr ? c.labelAr : c.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Owner & Auth Mode */}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <span className="sp-select-label">{bi('طريقة التسجيل', 'Registration method')}</span>
                <div className="sp-form-3col">
                  {[
                    { id: 'google' as const, ar: 'حساب جوجل', en: 'Google' },
                    { id: 'email' as const, ar: 'إيميل وباسورد', en: 'Email' },
                    { id: 'offline' as const, ar: 'أوفلاين / كود', en: 'Offline' },
                  ].map((opt) => {
                    const active = signupMethod === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          sounds.playClick();
                          setSignupMethod(opt.id);
                          setError(null);
                        }}
                        className={`sp-staff-card ${active ? 'active' : ''}`}
                        style={{ justifyContent: 'center', padding: '9px 10px', fontSize: 12, fontWeight: 600 }}
                      >
                        {opt.id === 'google' && <GoogleIcon size={14} />}
                        {opt.id === 'email' && <Mail size={14} />}
                        {opt.id === 'offline' && <WifiOff size={14} />}
                        <span>{isAr ? opt.ar : opt.en}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sp-form-2col">
                <div className="sp-field-group">
                  <label className="sp-field-label">{bi('اسم صاحب المحل *', 'Owner Name *')}</label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><User size={14} /></span>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder={bi('الاسم الكامل', 'Full name')}
                    />
                  </div>
                </div>

                <div className="sp-field-group">
                  <label className="sp-field-label">{bi('كود الدخول PIN (4 أرقام) *', 'Quick PIN (4 digits) *')}</label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><KeyRound size={14} /></span>
                    <input
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={4}
                      dir="ltr"
                      className="sp-num"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      style={{ textAlign: 'center', fontWeight: 700 }}
                    />
                    <button type="button" className="sp-eye-btn" onClick={() => setShowPin((v) => !v)}>
                      {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              </div>

              {signupMethod === 'email' && (
                <div className="sp-form-2col">
                  <div className="sp-field-group">
                    <label className="sp-field-label">{bi('البريد الإلكتروني *', 'Email *')}</label>
                    <div className="sp-input-box">
                      <span className="sp-input-icon"><Mail size={14} /></span>
                      <input
                        type="email"
                        dir="ltr"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@store.com"
                        style={{ textAlign: isAr ? 'right' : 'left' }}
                      />
                    </div>
                  </div>

                  <div className="sp-field-group">
                    <label className="sp-field-label">{bi('كلمة المرور (6+) *', 'Password (6+) *')}</label>
                    <div className="sp-input-box">
                      <span className="sp-input-icon"><Lock size={14} /></span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                      />
                      <button type="button" className="sp-eye-btn" onClick={() => setShowPassword((v) => !v)}>
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {signupMethod === 'offline' && (
                <div className="sp-form-2col">
                  <div className="sp-field-group">
                    <label className="sp-field-label">{bi('كلمة مرور محلية *', 'Local Password *')}</label>
                    <div className="sp-input-box">
                      <span className="sp-input-icon"><Lock size={14} /></span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={localPassword}
                        onChange={(e) => setLocalPassword(e.target.value)}
                        placeholder="••••••••"
                      />
                      <button type="button" className="sp-eye-btn" onClick={() => setShowPassword((v) => !v)}>
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  <div className="sp-field-group">
                    <label className="sp-field-label">{bi('كود التفعيل (اختياري)', 'License Code (Optional)')}</label>
                    <div className="sp-input-box">
                      <span className="sp-input-icon"><Key size={14} /></span>
                      <input
                        type="text"
                        dir="ltr"
                        className="sp-num"
                        value={activationCode}
                        onChange={(e) => setActivationCode(e.target.value)}
                        placeholder="SYS-2026-XXXX"
                        style={{ textAlign: isAr ? 'right' : 'left' }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {signupMethod === 'google' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="sp-field-group">
                    <label className="sp-field-label">
                      {bi('كلمة مرور احتياطية (اختياري)', 'Optional Local Backup Password')}
                    </label>
                    <div className="sp-input-box">
                      <span className="sp-input-icon"><Lock size={14} /></span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={localPassword}
                        onChange={(e) => setLocalPassword(e.target.value)}
                        placeholder={bi('ممكن تسيبها فاضية وتعتمد على الـ PIN', 'Optional — you can rely on your PIN')}
                      />
                      <button type="button" className="sp-eye-btn" onClick={() => setShowPassword((v) => !v)}>
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  {verifiedGoogle?.email ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        padding: '8px 12px',
                        borderRadius: 10,
                        backgroundColor: 'var(--sp-mint-soft)',
                        color: 'var(--sp-mint)',
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <CheckCircle2 size={15} />
                        <span>{verifiedGoogle.email}</span>
                      </span>
                      <button type="button" className="sp-btn sp-btn-secondary sp-btn-sm" onClick={handleVerifyGoogleClick}>
                        {bi('تغيير', 'Change')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isLoading}
                      className="sp-btn sp-btn-secondary"
                      style={{ width: '100%' }}
                      onClick={handleVerifyGoogleClick}
                    >
                      <GoogleIcon size={15} />
                      <span>{bi('تأكيد حساب جوجل دلوقتي (أو في الخطوة الجاية)', 'Verify Google now (or at Launch)')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step 4: Review & Launch */}
          {step === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="sp-form-2col">
                <div style={{ padding: '10px 12px', borderRadius: 10, backgroundColor: 'var(--sp-bg-soft)', border: '1px solid var(--sp-border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--sp-text-3)' }}>{bi('المحل والنظام', 'Store & System')}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--sp-text)', marginTop: 2 }}>
                    {storeName} · {activeChoice.brandName}
                  </div>
                </div>
                <div style={{ padding: '10px 12px', borderRadius: 10, backgroundColor: 'var(--sp-bg-soft)', border: '1px solid var(--sp-border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--sp-text-3)' }}>{bi('صاحب المحل والعملة', 'Owner & Currency')}</div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--sp-text)', marginTop: 2 }}>
                    {ownerName || verifiedGoogle?.fullName || '---'} · {currency}
                  </div>
                </div>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: 10, backgroundColor: 'var(--sp-bg-soft)', border: '1px solid var(--sp-border)', fontSize: 12.5, color: 'var(--sp-text-2)' }}>
                {signupMethod === 'google'
                  ? bi('التفعيل: سحابي عبر حساب جوجل + مزامنة تلقائية', 'Mode: Cloud via Google + Auto Sync')
                  : signupMethod === 'email'
                  ? `${bi('التفعيل: سحابي بالبريد', 'Mode: Cloud Email')} (${email})`
                  : bi('التفعيل: محلي أوفلاين مستقل على الجهاز', 'Mode: Local Offline Store')}
              </div>

              {googleWaiting && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 10,
                    backgroundColor: 'var(--sp-primary-soft)',
                    color: 'var(--sp-primary)',
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>{bi('كمّل تسجيل جوجل في المتصفح المفتوح...', 'Complete Google sign-in in your browser...')}</span>
                  </span>
                  <button type="button" className="sp-btn sp-btn-secondary sp-btn-sm" onClick={handleCancelGoogle}>
                    {bi('إلغاء', 'Cancel')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Step Navigation */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
            {step > 1 ? (
              <button
                type="button"
                disabled={isLoading}
                className="sp-btn sp-btn-secondary sp-btn-lg"
                onClick={() => {
                  sounds.playClick();
                  setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : 1));
                  setError(null);
                }}
              >
                <BackArrowIcon size={15} />
                <span>{bi('السابق', 'Back')}</span>
              </button>
            ) : (
              <div />
            )}

            {step < 4 ? (
              <button type="button" className="sp-btn sp-btn-primary sp-btn-lg" onClick={handleNextStep}>
                <span>{bi('التالي', 'Next')}</span>
                <ArrowIcon size={15} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={isLoading}
                className="sp-btn sp-btn-primary sp-btn-lg"
                style={{ flex: 1 }}
              >
                {isLoading ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>{bi('بنجهزلك محلك...', 'Creating your store...')}</span>
                  </>
                ) : (
                  <>
                    {signupMethod === 'google' && !verifiedGoogle?.email ? <GoogleIcon size={16} /> : <CheckCircle2 size={16} />}
                    <span>{bi('إنشاء الحساب وبدء الشغل', 'Create store & launch')}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </form>
      ) : (
        /* Cloud Sign In / Restore */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="sp-field-group">
            <label className="sp-field-label">
              {bi('كود الدخول السريع PIN للجهاز ده (4 أرقام) *', 'Quick 4-digit PIN for this device *')}
            </label>
            <div className="sp-input-box">
              <span className="sp-input-icon"><KeyRound size={14} /></span>
              <input
                type={showLoginPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                dir="ltr"
                className="sp-num"
                value={loginPin}
                onChange={(e) => setLoginPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                style={{ textAlign: 'center', fontWeight: 700 }}
              />
              <button type="button" className="sp-eye-btn" onClick={() => setShowLoginPin((v) => !v)}>
                {showLoginPin ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="sp-seg" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={loginMethod === 'google'}
              className={`sp-seg-btn ${loginMethod === 'google' ? 'active' : ''}`}
              onClick={() => {
                sounds.playClick();
                setLoginMethod('google');
                setError(null);
              }}
            >
              <GoogleIcon size={14} />
              <span>{bi('حساب جوجل', 'Google')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={loginMethod === 'email'}
              className={`sp-seg-btn ${loginMethod === 'email' ? 'active' : ''}`}
              onClick={() => {
                sounds.playClick();
                setLoginMethod('email');
                setError(null);
              }}
            >
              <Mail size={14} />
              <span>{bi('البريد وكلمة المرور', 'Email & Password')}</span>
            </button>
          </div>

          {loginMethod === 'google' ? (
            googleWaiting ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 12,
                  backgroundColor: 'var(--sp-primary-soft)',
                  color: 'var(--sp-primary)',
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />
                  <span>{bi('أكمل الدخول من صفحة جوجل المفتوحة...', 'Continue in your Google browser tab...')}</span>
                </span>
                <button type="button" className="sp-btn sp-btn-secondary sp-btn-sm" onClick={handleCancelGoogle}>
                  {bi('إلغاء', 'Cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isLoading}
                className="sp-btn sp-btn-secondary sp-btn-lg"
                style={{ width: '100%' }}
                onClick={handleCloudGoogleLogin}
              >
                <GoogleIcon size={17} />
                <span>{bi('دخول بجوجل واسترجاع المحل', 'Sign in with Google & Restore')}</span>
              </button>
            )
          ) : (
            <form onSubmit={handleCloudEmailLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="sp-field-group">
                <label className="sp-field-label">{bi('البريد الإلكتروني للمحل *', 'Store Email *')}</label>
                <div className="sp-input-box">
                  <span className="sp-input-icon"><Mail size={14} /></span>
                  <input
                    type="email"
                    dir="ltr"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="owner@store.com"
                    style={{ textAlign: isAr ? 'right' : 'left' }}
                  />
                </div>
              </div>

              <div className="sp-field-group">
                <label className="sp-field-label">{bi('كلمة المرور *', 'Password *')}</label>
                <div className="sp-input-box">
                  <span className="sp-input-icon"><Lock size={14} /></span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                  <button type="button" className="sp-eye-btn" onClick={() => setShowPassword((v) => !v)}>
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="sp-btn sp-btn-primary sp-btn-lg"
                style={{ width: '100%', marginTop: 4 }}
              >
                {isLoading ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>{bi('بنسترجع بيانات محلك...', 'Restoring your store...')}</span>
                  </>
                ) : (
                  <span>{bi('دخول واسترجاع المحل', 'Sign in & Restore')}</span>
                )}
              </button>
            </form>
          )}
        </div>
      )}
    </AuthShell>
  );
}

export default SystematAuthGateway;
