import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Stethoscope,
  Store,
  Trash2,
  User,
} from 'lucide-react';
import {
  ActivationCodeInspectResult,
  BusinessType,
  GoogleVerifyResult,
  TenantProfile,
} from '../../../shared/types/systemat.types';
import { normalizeActivationCode } from '../../../shared/config/cloud.config';
import { SafeUser } from '../../../shared/types/users.types';
import { api } from '../../lib/api';
import { compressLogoFileToDataUrl } from '../../lib/logo-utils';
import { sounds } from '../../lib/sounds';
import { useSystemat } from '../../lib/SystematContext';
import { BrandMark } from '../landing/BrandMark';
import { AuthEntryMethod } from '../landing/landingCopy';
import { AuthShell } from './AuthShell';

interface SystematAuthGatewayProps {
  onSetupComplete: (user: SafeUser, tenant?: TenantProfile) => void;
  initialMode?: 'register' | 'cloud-login';
  initialMethod?: AuthEntryMethod;
  initialBusinessType?: BusinessType;
  initialVerifiedGoogle?: GoogleVerifyResult | null;
  onCancel?: () => void;
  onOpenLegal?: (page: 'privacy' | 'terms') => void;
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
    descAr: 'بيع، ورشة صيانة، IMEI وضمان.',
    descEn: 'POS, repairs, IMEI & warranty.',
  },
  {
    id: 'vet_pharmacy',
    brandName: 'Vetra',
    icon: Stethoscope,
    titleAr: 'صيدلية بيطرية',
    titleEn: 'Vet Pharmacy',
    descAr: 'أدوية وتحصينات وصلاحية FEFO.',
    descEn: 'Medicines, vaccines & FEFO.',
  },
  {
    id: 'general_retail',
    brandName: 'Systemat Retail',
    icon: ShoppingBag,
    titleAr: 'محلات وتجارة',
    titleEn: 'Retail & Stores',
    descAr: 'كاشير باركود، جرد وأرباح.',
    descEn: 'Barcode POS, stock & profit.',
  },
];

function GoogleIcon({ size = 18 }: { size?: number }): React.ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </svg>
  );
}

/**
 * بوابة التسجيل والدخول الموحدة لمنصة سيستمات (Systemat Auth Gateway)
 * - مقتصرة حصرياً على طريقتين فقط: (1) حساب Google باسم Systemat أو (2) كود التفعيل
 * - خالية تماماً من تسجيل البريد الإلكتروني وكلمة المرور التقليدي
 * - تعمل بسلاسة على الويب PWA، تطبيق سطح المكتب Electron، وتطبيق الأندرويد Capacitor
 */
export function SystematAuthGateway({
  onSetupComplete,
  initialMethod = 'google',
  initialBusinessType = 'mobile_shop',
  initialVerifiedGoogle = null,
  onCancel,
  onOpenLegal,
}: SystematAuthGatewayProps): React.ReactElement {
  const { language, theme, bi } = useSystemat();
  const isAr = language === 'ar';

  const [authMethod, setAuthMethod] = useState<AuthEntryMethod>(
    initialVerifiedGoogle?.email ? 'google' : initialMethod
  );
  const [businessType, setBusinessType] = useState<BusinessType>(initialBusinessType);

  // Store onboarding details (used for new store via Google or unused Activation Code)
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState(initialVerifiedGoogle?.fullName || '');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storeLogo, setStoreLogo] = useState('');
  const [currency, setCurrency] = useState('ج.م');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Google Auth State
  const [verifiedGoogle, setVerifiedGoogle] = useState<GoogleVerifyResult | null>(initialVerifiedGoogle);
  const [googleWaiting, setGoogleWaiting] = useState(false);
  const googleCancelledRef = useRef(false);

  // Activation Code & Admin-Issued Credentials State
  const [codeSubMode, setCodeSubMode] = useState<'code' | 'credentials'>('code');
  const [activationCode, setActivationCode] = useState('');
  const [inspectedCode, setInspectedCode] = useState<ActivationCodeInspectResult | null>(null);
  const [issuedEmail, setIssuedEmail] = useState('');
  const [issuedPassword, setIssuedPassword] = useState('');
  const [showIssuedPassword, setShowIssuedPassword] = useState(false);

  // Feedback State
  const [error, setError] = useState<string | null>(
    initialVerifiedGoogle && !initialVerifiedGoogle.success ? initialVerifiedGoogle.error || null : null
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (initialVerifiedGoogle?.success && initialVerifiedGoogle.email) {
      setAuthMethod('google');
      setVerifiedGoogle(initialVerifiedGoogle);
      if (initialVerifiedGoogle.fullName && !ownerName) {
        setOwnerName(initialVerifiedGoogle.fullName);
      }
      if (initialVerifiedGoogle.hasExistingTenant) {
        setNotice(
          bi(
            `تم التحقق من حسابك (${initialVerifiedGoogle.email}) ووجدنا متجرك المسجّل${
              initialVerifiedGoogle.existingStoreName ? ` «${initialVerifiedGoogle.existingStoreName}»` : ''
            }. أدخل كود PIN للدخول السريع واسترجاع بياناتك.`,
            `Verified (${initialVerifiedGoogle.email}) — found your existing store${
              initialVerifiedGoogle.existingStoreName ? ` "${initialVerifiedGoogle.existingStoreName}"` : ''
            }. Enter a 4-digit quick PIN to restore it.`
          )
        );
      }
    } else if (initialVerifiedGoogle && !initialVerifiedGoogle.success && initialVerifiedGoogle.error) {
      setError(initialVerifiedGoogle.error);
    }
  }, [initialVerifiedGoogle, bi, ownerName]);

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
      setError(err?.message || bi('تعذر قراءة صورة اللوجو، جرّب صورة أخرى.', 'Failed to read logo image.'));
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  // ------------------------------------------------------------------
  // 1. GOOGLE OAUTH FLOW
  // ------------------------------------------------------------------
  const handleStartGoogleVerify = async () => {
    if (isLoading) return;
    setError(null);
    setNotice(null);

    if (!api?.verifyGoogleAccount) {
      sounds.playError();
      setError(bi('خدمة تسجيل الدخول بحساب Google غير متوفرة في هذه البيئة.', 'Google sign-in is unavailable.'));
      return;
    }

    googleCancelledRef.current = false;
    setIsLoading(true);
    setGoogleWaiting(true);
    try {
      const res = await api.verifyGoogleAccount();
      if (googleCancelledRef.current || res?.cancelled) {
        if (res?.error) setNotice(res.error);
        return;
      }

      if (res?.success && res.email) {
        sounds.playSaleSuccess();
        setVerifiedGoogle(res);
        if (!ownerName.trim() && res.fullName) setOwnerName(res.fullName);
        if (res.hasExistingTenant) {
          setNotice(
            bi(
              `تم تأكيد الحساب (${res.email}) — لقينا متجرك${
                res.existingStoreName ? ` «${res.existingStoreName}»` : ''
              }. اكتب PIN من 4 أرقام للدخول فوراً.`,
              `Verified (${res.email}) — found your store${
                res.existingStoreName ? ` "${res.existingStoreName}"` : ''
              }. Enter a 4-digit PIN to restore immediately.`
            )
          );
        }
      } else {
        sounds.playError();
        setError(res?.error || bi('تعذر تأكيد حساب Google، حاول مرة أخرى.', 'Failed to verify Google account.'));
      }
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('تأكد من اتصالك بالإنترنت وحاول مجدداً.', 'Please check your internet connection.'));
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
    setGoogleWaiting(false);
    setIsLoading(false);
  };

  const handleCompleteGoogleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !verifiedGoogle?.email) return;
    setError(null);

    if (!/^\d{4}$/.test(pin.trim())) {
      sounds.playError();
      setError(bi('كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط.', 'Quick PIN must be exactly 4 digits.'));
      return;
    }

    const isExisting = Boolean(verifiedGoogle.hasExistingTenant);
    if (!isExisting && storeName.trim().length < 2) {
      sounds.playError();
      setError(bi('اكتب اسم المحل أو الصيدلية أولاً (حرفين على الأقل).', 'Please enter your store name (min 2 chars).'));
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.googleAuthStore({
        mode: isExisting ? 'login' : 'register',
        pin: pin.trim(),
        ownerName: ownerName.trim() || verifiedGoogle.fullName || undefined,
        storeName: storeName.trim() || verifiedGoogle.existingStoreName || 'Systemat Store',
        storePhone: storePhone.trim() || undefined,
        storeAddress: storeAddress.trim() || undefined,
        storeLogo: storeLogo || undefined,
        currency,
        businessType,
        language,
        theme,
        useVerifiedSession: true,
      });

      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onSetupComplete(res.user as SafeUser, res.tenant);
        return;
      }

      sounds.playError();
      setError(res?.error || bi('تعذر إتمام الدخول بحساب Google.', 'Could not complete Google authentication.'));
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('حدث خطأ غير متوقع، حاول مرة أخرى.', 'Unexpected error, please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  // ------------------------------------------------------------------
  // 2. ACTIVATION CODE FLOW
  // ------------------------------------------------------------------
  const handleInspectCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);
    setNotice(null);

    const cleanCode = normalizeActivationCode(activationCode);
    if (cleanCode.length < 6) {
      sounds.playError();
      setError(bi('اكتب كود التفعيل بشكل صحيح (مثال: SYS-2026-XXXX-XXXX).', 'Enter a valid activation code (e.g. SYS-2026-XXXX-XXXX).'));
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.inspectActivationCode(cleanCode);
      if (res?.valid) {
        sounds.playSaleSuccess();
        setActivationCode(res.code || cleanCode);
        setInspectedCode(res);
        if (res.business_type) {
          setBusinessType(res.business_type);
        }
        if (res.mode === 'existing_tenant') {
          setNotice(
            bi(
              `تم التحقق من كود اشتراك متجر «${res.store_name || 'سيستمات'}». أدخل كود PIN من 4 أرقام لربط هذا الجهاز واسترجاع بياناتك.`,
              `Verified license code for "${res.store_name || 'Systemat'}". Set a 4-digit PIN to link this device & restore data.`
            )
          );
        } else {
          setNotice(
            bi(
              `كود التفعيل صالح! باقة (${res.plan_name || 'pro'} · ${res.duration_days || 365} يوم). أكمل بيانات محلك لبدء الشغل فوراً.`,
              `Valid activation code! Plan (${res.plan_name || 'pro'} · ${res.duration_days || 365}d). Fill in your store details to launch.`
            )
          );
        }
      } else {
        sounds.playError();
        setError(res?.error || bi('كود التفعيل غير صالح أو غير مسجل.', 'Invalid or unregistered activation code.'));
      }
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('تعذر الاتصال بالخادم للتحقق من الكود.', 'Could not verify code. Check your internet connection.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleActivateWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !inspectedCode?.valid) return;
    setError(null);

    if (!/^\d{4}$/.test(pin.trim())) {
      sounds.playError();
      setError(bi('كود الدخول السريع (PIN) لازم يكون 4 أرقام بالظبط.', 'Quick PIN must be exactly 4 digits.'));
      return;
    }

    const isNewCode = inspectedCode.mode === 'new_code';
    if (isNewCode && storeName.trim().length < 2) {
      sounds.playError();
      setError(bi('اكتب اسم المحل أو الصيدلية (حرفين على الأقل).', 'Please enter your store name (min 2 chars).'));
      return;
    }
    if (isNewCode && ownerName.trim().length < 2) {
      sounds.playError();
      setError(bi('اكتب اسم صاحب المحل أو المدير.', 'Please enter the owner name.'));
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.activateWithCode({
        code: inspectedCode.code || normalizeActivationCode(activationCode),
        pin: pin.trim(),
        storeName: storeName.trim() || inspectedCode.store_name || undefined,
        ownerName: ownerName.trim() || undefined,
        storePhone: storePhone.trim() || undefined,
        storeAddress: storeAddress.trim() || undefined,
        storeLogo: storeLogo || undefined,
        currency,
        businessType: inspectedCode.business_type || businessType,
        language,
        theme,
      });

      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onSetupComplete(res.user as SafeUser, res.tenant);
        return;
      }

      sounds.playError();
      setError(res?.error || bi('فشل تفعيل الكود. تأكد من صحة الكود وحاول مجدداً.', 'Activation failed. Please verify the code.'));
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('تعذر الاتصال بخادم التفعيل، حاول مجدداً.', 'Could not reach activation server.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleAdminCredentialsLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);
    setNotice(null);

    const cleanEmail = issuedEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      sounds.playError();
      setError(bi('اكتب البريد الإلكتروني للحساب المفعّل بشكل صحيح.', 'Please enter the activated account email.'));
      return;
    }
    if (!issuedPassword || issuedPassword.length < 6) {
      sounds.playError();
      setError(bi('اكتب كلمة المرور المسلّمة من الإدارة (6 أحرف على الأقل).', 'Please enter your issued password (min 6 chars).'));
      return;
    }
    if (!/^\d{4}$/.test(pin.trim())) {
      sounds.playError();
      setError(bi('اكتب كود دخول سريع PIN من 4 أرقام لهذا الجهاز.', 'Please enter a 4-digit quick PIN for this device.'));
      return;
    }

    setIsLoading(true);
    try {
      if (!api?.cloudLoginStore) {
        throw new Error(bi('خدمة تفعيل الحساب غير متوفرة حالياً.', 'Account activation service is unavailable.'));
      }
      const res = await api.cloudLoginStore({
        email: cleanEmail,
        password: issuedPassword,
        localPin: pin.trim(),
      });
      if (res?.success && res.user) {
        sounds.playSaleSuccess();
        onSetupComplete(res.user as SafeUser, res.tenant);
        return;
      }
      sounds.playError();
      setError(res?.error || bi('تأكد من البريد الإلكتروني وكلمة المرور وحاول مرة أخرى.', 'Invalid account credentials. Please check and retry.'));
    } catch (err: any) {
      sounds.playError();
      setError(err?.message || bi('تعذر الاتصال بالخادم، تأكد من الإنترنت وحاول مجدداً.', 'Could not connect. Check your internet connection.'));
    } finally {
      setIsLoading(false);
    }
  };

  const renderStoreDetailsFields = (lockBusinessType: boolean) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Business System Selector */}
      <div>
        <span className="sp-select-label">
          {lockBusinessType
            ? bi('النظام المخصص لهذا الكود', 'System Assigned to This Code')
            : bi('اختار نوع نشاط محلك', 'Choose your business system')}
        </span>
        <div className="sp-staff-grid sp-staff-grid-3">
          {SYSTEM_CHOICES.map((choice) => {
            const Icon = choice.icon;
            const selected = businessType === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                disabled={lockBusinessType && !selected}
                onClick={() => {
                  if (lockBusinessType) return;
                  sounds.playClick();
                  setBusinessType(choice.id);
                }}
                className={`sp-staff-card ${selected ? 'active' : ''}`}
                style={{
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 7,
                  padding: 10,
                  opacity: lockBusinessType && !selected ? 0.45 : 1,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                  <span
                    className="sp-avatar-box"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                    }}
                  >
                    <Icon size={14} />
                  </span>
                  {selected && (
                    <span className="sp-check-badge">
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--sp-text)' }}>{choice.brandName}</div>
                  <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--sp-primary)' }}>
                    {isAr ? choice.titleAr : choice.titleEn}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Store Name & Owner Name */}
      <div className="sp-form-2col">
        <div className="sp-field-group">
          <label className="sp-field-label" htmlFor="sysStoreName">
            {bi('اسم المحل / الصيدلية *', 'Store / Pharmacy Name *')}
          </label>
          <div className="sp-input-box">
            <span className="sp-input-icon"><Store size={14} /></span>
            <input
              id="sysStoreName"
              type="text"
              required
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
          <label className="sp-field-label" htmlFor="sysOwnerName">
            {bi('اسم صاحب المحل *', 'Owner Name *')}
          </label>
          <div className="sp-input-box">
            <span className="sp-input-icon"><User size={14} /></span>
            <input
              id="sysOwnerName"
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder={bi('الاسم الكامل', 'Full name')}
            />
          </div>
        </div>
      </div>

      {/* Phone & Currency */}
      <div className="sp-form-2col">
        <div className="sp-field-group">
          <label className="sp-field-label" htmlFor="sysStorePhone">
            {bi('رقم التليفون (اختياري)', 'Phone / WhatsApp (Optional)')}
          </label>
          <div className="sp-input-box">
            <span className="sp-input-icon"><Phone size={14} /></span>
            <input
              id="sysStorePhone"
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

        <div className="sp-field-group">
          <label className="sp-field-label" htmlFor="sysCurrency">
            {bi('العملة', 'Currency')}
          </label>
          <div className="sp-input-box">
            <span className="sp-input-icon"><Coins size={14} /></span>
            <select id="sysCurrency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {isAr ? c.labelAr : c.labelEn}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Optional Address & Logo Row */}
      <div className="sp-form-2col">
        <div className="sp-field-group">
          <label className="sp-field-label" htmlFor="sysAddress">
            {bi('العنوان (اختياري)', 'Address (Optional)')}
          </label>
          <div className="sp-input-box">
            <span className="sp-input-icon"><MapPin size={14} /></span>
            <input
              id="sysAddress"
              type="text"
              value={storeAddress}
              onChange={(e) => setStoreAddress(e.target.value)}
              placeholder={bi('المدينة — الشارع', 'City, Street')}
            />
          </div>
        </div>

        <div className="sp-field-group">
          <label className="sp-field-label">{bi('لوجو المحل (اختياري)', 'Store Logo (Optional)')}</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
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
              style={{ flex: 1 }}
              onClick={() => logoInputRef.current?.click()}
            >
              <ImagePlus size={14} />
              <span>{storeLogo ? bi('تم رفع اللوجو · تغيير', 'Logo ready · Change') : bi('رفع صورة اللوجو', 'Upload Logo')}</span>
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
        </div>
      </div>
    </div>
  );

  const renderPinField = () => (
    <div className="sp-field-group">
      <label className="sp-field-label" htmlFor="sysQuickPin">
        {bi('كود الدخول اليومي PIN لهذا الجهاز (4 أرقام) *', 'Quick 4-digit shift PIN for this device *')}
      </label>
      <div className="sp-input-box">
        <span className="sp-input-icon"><KeyRound size={15} /></span>
        <input
          id="sysQuickPin"
          type={showPin ? 'text' : 'password'}
          inputMode="numeric"
          maxLength={4}
          dir="ltr"
          required
          className="sp-num"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          placeholder="••••"
          style={{ textAlign: 'center', fontWeight: 800, letterSpacing: '0.35em', fontSize: 16 }}
        />
        <button
          type="button"
          className="sp-eye-btn"
          onClick={() => setShowPin((v) => !v)}
          aria-label={showPin ? bi('إخفاء الـ PIN', 'Hide PIN') : bi('إظهار الـ PIN', 'Show PIN')}
        >
          {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </div>
  );

  const footerRight = (
    <span>{bi('التسجيل متاح حصرياً عبر Google أو كود التفعيل المعتمد', 'Sign in exclusively via Google or Verified Activation Code')}</span>
  );

  return (
    <AuthShell split onBack={onCancel} footerRight={footerRight}>
      {/* Branded Deep Indigo Side Panel */}
      <aside className="sp-auth-aside">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BrandMark size={38} />
            <div>
              <div style={{ fontWeight: 800, fontSize: 17, color: '#F8FAFC' }}>
                {bi('سيستمات — Systemat', 'Systemat Platform')}
              </div>
              <div style={{ fontSize: 11.5, color: '#94A3B8' }}>
                {bi('دخول سريع بدون كلمات مرور', 'Passwordless Secure Access')}
              </div>
            </div>
          </div>

          <h2>
            {authMethod === 'google'
              ? bi('سجّل بضغطة واحدة بحساب Google باسم Systemat', 'Sign in with Google directly under Systemat')
              : bi('فعّل متجرك أو اربط جهازك بكود الاشتراك', 'Activate your store or link a device with your code')}
          </h2>

          <p>
            {authMethod === 'google'
              ? bi(
                  'لو ده أول استخدام لك هنجهزلك متجرك في دقيقة، ولو عندك متجر مسجل على حساب Google هنرجّعلك كل بضاعتك وفواتيرك تلقائياً.',
                  'First time? Launch your store in a minute. Returning owner? We automatically detect and restore your linked store.'
                )
              : bi(
                  'أدخل كود التفعيل المُصدر من إدارة سيستمات (SYS-2026-XXXX-XXXX) لتفعيل باقتك الكاملة أو لربط جهاز كاشير أو موبايل جديد.',
                  'Enter your Systemat activation code (SYS-2026-XXXX-XXXX) to unlock your full subscription or link another device.'
                )}
          </p>

          <ul className="sp-auth-aside-list">
            <li>
              <Check size={15} />
              <span>{bi('كل محل يعمل على قاعدة بيانات معزولة ومحمية 100%', 'Every store runs on a 100% isolated database')}</span>
            </li>
            <li>
              <Check size={15} />
              <span>{bi('لا نطلب الوصول لرسائل البريد أو ملفاتك الشخصية نهائياً', 'Zero access to emails, files, or private Google data')}</span>
            </li>
            <li>
              <Check size={15} />
              <span>{bi('يعمل أوفلاين بالكامل بعد التفعيل مع مزامنة سحابية تلقائية', 'Works 100% offline after activation with auto cloud sync')}</span>
            </li>
          </ul>
        </div>

        <div className="sp-auth-aside-foot">
          <ShieldCheck size={16} color="#38E09B" />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <span>{bi('حماية وتشفير كامل', 'Protected & Encrypted')}</span>
            {onOpenLegal && (
              <>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  style={{ background: 'none', border: 0, color: '#38E09B', cursor: 'pointer', font: 'inherit', padding: 0 }}
                >
                  {bi('الخصوصية', 'Privacy')}
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  style={{ background: 'none', border: 0, color: '#38E09B', cursor: 'pointer', font: 'inherit', padding: 0 }}
                >
                  {bi('الشروط', 'Terms')}
                </button>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Main Auth Pane (Google OR Activation Code ONLY) */}
      <div className="sp-auth-main-pane">
        <div className="sp-auth-card-header">
          <div className="sp-auth-system-chip">
            <ShieldCheck size={13} />
            <span>{bi('بوابة الدخول والتفعيل — Systemat', 'Systemat Sign-In & Activation')}</span>
          </div>
          <h1 className="sp-auth-title">
            {bi('اختر طريقة الدخول لمتجرك', 'Sign in or activate your store')}
          </h1>
          <p className="sp-auth-subtitle">
            {bi(
              'التسجيل والدخول متاح عبر حساب Google أو كود التفعيل فقط لسرعة وأمان أعلى.',
              'Sign in exclusively using your Google account or a Systemat activation code.'
            )}
          </p>
        </div>

        {/* Strict 2-Method Switcher: Google | Activation Code */}
        <div className="sp-seg" role="tablist" aria-label={bi('طريقة الدخول', 'Authentication method')}>
          <button
            type="button"
            role="tab"
            aria-selected={authMethod === 'google'}
            className={`sp-seg-btn ${authMethod === 'google' ? 'active' : ''}`}
            onClick={() => {
              sounds.playClick();
              setAuthMethod('google');
              setError(null);
              setNotice(null);
            }}
          >
            <GoogleIcon size={15} />
            <span>{bi('حساب Google', 'Google Account')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={authMethod === 'code'}
            className={`sp-seg-btn ${authMethod === 'code' ? 'active' : ''}`}
            onClick={() => {
              sounds.playClick();
              setAuthMethod('code');
              setError(null);
              setNotice(null);
            }}
          >
            <KeyRound size={15} />
            <span>{bi('كود التفعيل', 'Activation Code')}</span>
          </button>
        </div>

        {error && (
          <div className="sp-alert sp-alert-error" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="sp-alert sp-alert-success" role="status">
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{notice}</span>
          </div>
        )}

        {/* ============================================================
            METHOD 1: GOOGLE OAUTH (BRANDED AS SYSTEMAT)
           ============================================================ */}
        {authMethod === 'google' ? (
          verifiedGoogle?.email ? (
            <form onSubmit={handleCompleteGoogleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Verified Google Account Summary */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  padding: '10px 13px',
                  borderRadius: 12,
                  backgroundColor: 'var(--sp-primary-soft)',
                  border: '1px solid var(--sp-primary-border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <CheckCircle2 size={18} color="var(--sp-primary)" style={{ flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--sp-text)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {verifiedGoogle.email}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--sp-text-2)' }}>
                      {verifiedGoogle.hasExistingTenant
                        ? bi(
                            `متجر مسجّل: ${verifiedGoogle.existingStoreName || 'متجرك'}`,
                            `Linked store: ${verifiedGoogle.existingStoreName || 'Your Store'}`
                          )
                        : bi('حساب Google موثّق — أكمل بيانات متجرك الجديد', 'Verified Google account — complete your new store')}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="sp-btn sp-btn-secondary sp-btn-sm"
                  onClick={() => {
                    setVerifiedGoogle(null);
                    setNotice(null);
                    setError(null);
                    handleStartGoogleVerify();
                  }}
                >
                  {bi('تبديل الحساب', 'Switch')}
                </button>
              </div>

              {/* If new user (no tenant yet), collect store details in 1 clean step */}
              {!verifiedGoogle.hasExistingTenant && renderStoreDetailsFields(false)}

              {renderPinField()}

              <button
                type="submit"
                disabled={isLoading}
                className="sp-btn sp-btn-primary sp-btn-lg"
                style={{ width: '100%' }}
              >
                {isLoading ? (
                  <>
                    <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>
                      {verifiedGoogle.hasExistingTenant
                        ? bi('جاري استرجاع بيانات متجرك...', 'Restoring your store...')
                        : bi('جاري تجهيز متجرك...', 'Creating your store...')}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={17} />
                    <span>
                      {verifiedGoogle.hasExistingTenant
                        ? bi('دخول واسترجاع المتجر الآن', 'Sign In & Restore Store')
                        : bi('إنشاء المتجر وبدء الشغل', 'Create Store & Launch')}
                    </span>
                  </>
                )}
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingBlock: 6 }}>
              {googleWaiting ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                    padding: '14px 16px',
                    borderRadius: 12,
                    backgroundColor: 'var(--sp-primary-soft)',
                    border: '1px solid var(--sp-primary-border)',
                    color: 'var(--sp-primary)',
                    fontSize: 13.5,
                    fontWeight: 700,
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                    <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>{bi('أكمل اختيار حساب Google في المتصفح المفتوح...', 'Complete Google sign-in in your browser...')}</span>
                  </span>
                  <button type="button" className="sp-btn sp-btn-secondary sp-btn-sm" onClick={handleCancelGoogle}>
                    {bi('إلغاء', 'Cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isLoading}
                  className="sp-google-btn"
                  onClick={handleStartGoogleVerify}
                >
                  <GoogleIcon size={20} />
                  <span>{bi('المتابعة بحساب Google', 'Continue with Google')}</span>
                </button>
              )}

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  backgroundColor: 'var(--sp-bg)',
                  border: '1px solid var(--sp-border)',
                  fontSize: 12.5,
                  color: 'var(--sp-text-2)',
                  lineHeight: 1.7,
                }}
              >
                {bi(
                  'يكتشف النظام تلقائياً إذا كان حسابك مرتبطاً بمتجر قائم ليسترجع بياناتك فوراً، أو يفتح لك شاشة إعداد متجر جديد خلال 30 ثانية.',
                  'Systemat automatically detects whether your Google account already has a store to restore it, or sets up a brand-new store in 30 seconds.'
                )}
              </div>
            </div>
          )
        ) : /* ============================================================
            METHOD 2: ACTIVATION CODE (NEW CODE OR EXISTING LICENSE KEY)
           ============================================================ */
        inspectedCode?.valid ? (
          <form onSubmit={handleActivateWithCode} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                padding: '10px 13px',
                borderRadius: 12,
                backgroundColor: 'var(--sp-primary-soft)',
                border: '1px solid var(--sp-primary-border)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <KeyRound size={17} color="var(--sp-primary)" />
                <div>
                  <div className="sp-num" style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--sp-text)' }}>
                    {inspectedCode.code}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--sp-text-2)' }}>
                    {inspectedCode.mode === 'existing_tenant'
                      ? bi(
                          `استرجاع متجر: ${inspectedCode.store_name || 'سيستمات'}`,
                          `Restore store: ${inspectedCode.store_name || 'Systemat'}`
                        )
                      : bi(
                          `كود جديد · باقة ${inspectedCode.plan_name || 'pro'} (${inspectedCode.duration_days || 365} يوم)`,
                          `New code · ${inspectedCode.plan_name || 'pro'} plan (${inspectedCode.duration_days || 365}d)`
                        )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="sp-btn sp-btn-secondary sp-btn-sm"
                onClick={() => {
                  setInspectedCode(null);
                  setNotice(null);
                  setError(null);
                }}
              >
                {bi('تغيير الكود', 'Change code')}
              </button>
            </div>

            {inspectedCode.mode === 'new_code' &&
              renderStoreDetailsFields(Boolean(inspectedCode.business_type))}

            {renderPinField()}

            <button
              type="submit"
              disabled={isLoading}
              className="sp-btn sp-btn-primary sp-btn-lg"
              style={{ width: '100%' }}
            >
              {isLoading ? (
                <>
                  <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />
                  <span>{bi('جاري التفعيل وتجهيز المتجر...', 'Activating your store...')}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={17} />
                  <span>
                    {inspectedCode.mode === 'existing_tenant'
                      ? bi('تفعيل الجهاز واسترجاع المتجر', 'Link Device & Restore Store')
                      : bi('تفعيل الاشتراك وبدء الشغل', 'Activate Plan & Launch')}
                  </span>
                </>
              )}
            </button>
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Sub-mode switcher: Activation Code vs Admin-Issued Account Password */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 6,
              }}
            >
              <button
                type="button"
                className={`sp-btn sp-btn-sm ${codeSubMode === 'code' ? 'sp-btn-primary' : 'sp-btn-secondary'}`}
                onClick={() => {
                  sounds.playClick();
                  setCodeSubMode('code');
                  setError(null);
                  setNotice(null);
                }}
              >
                <KeyRound size={14} />
                <span>{bi('كود اشتراك SYS', 'License Code')}</span>
              </button>
              <button
                type="button"
                className={`sp-btn sp-btn-sm ${codeSubMode === 'credentials' ? 'sp-btn-primary' : 'sp-btn-secondary'}`}
                onClick={() => {
                  sounds.playClick();
                  setCodeSubMode('credentials');
                  setError(null);
                  setNotice(null);
                }}
              >
                <Lock size={14} />
                <span>{bi('حساب مفعّل بكلمة سر', 'Issued Account')}</span>
              </button>
            </div>

            {codeSubMode === 'code' ? (
              <form onSubmit={handleInspectCode} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="sp-field-group">
                  <label className="sp-field-label" htmlFor="sysActivationCode">
                    {bi('أدخل كود التفعيل أو كود الاشتراك *', 'Enter Activation or License Code *')}
                  </label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><KeyRound size={16} /></span>
                    <input
                      id="sysActivationCode"
                      type="text"
                      dir="ltr"
                      autoComplete="off"
                      spellCheck={false}
                      className="sp-input-code"
                      value={activationCode}
                      onChange={(e) => setActivationCode(normalizeActivationCode(e.target.value))}
                      placeholder="SYS-2026-XXXX-XXXX"
                      style={{ textAlign: 'center' }}
                      autoFocus
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || activationCode.trim().length < 6}
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  style={{ width: '100%' }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />
                      <span>{bi('جاري التحقق من الكود...', 'Verifying code...')}</span>
                    </>
                  ) : (
                    <>
                      <KeyRound size={16} />
                      <span>{bi('التحقق من كود التفعيل والمتابعة', 'Verify Activation Code')}</span>
                    </>
                  )}
                </button>

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 12,
                    backgroundColor: 'var(--sp-bg)',
                    border: '1px solid var(--sp-border)',
                    fontSize: 12.5,
                    color: 'var(--sp-text-2)',
                    lineHeight: 1.7,
                  }}
                >
                  {bi(
                    'إذا استلمت من الإدارة بريداً وكلمة مرور لحسابك المفعّل، اضغط على «حساب مفعّل بكلمة سر» بالأعلى للدخول فوراً.',
                    'If Systemat admin issued you an email & password for your activated store, select "Issued Account" above.'
                  )}
                </div>
              </form>
            ) : (
              <form onSubmit={handleAdminCredentialsLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="sp-field-group">
                  <label className="sp-field-label" htmlFor="sysIssuedEmail">
                    {bi('بريد / معرّف الحساب المفعّل *', 'Activated Account Email *')}
                  </label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><Mail size={15} /></span>
                    <input
                      id="sysIssuedEmail"
                      type="email"
                      dir="ltr"
                      required
                      value={issuedEmail}
                      onChange={(e) => setIssuedEmail(e.target.value)}
                      placeholder="client@systemat.app"
                      style={{ textAlign: isAr ? 'right' : 'left' }}
                      autoFocus
                    />
                  </div>
                </div>

                <div className="sp-field-group">
                  <label className="sp-field-label" htmlFor="sysIssuedPassword">
                    {bi('كلمة المرور المسلّمة من الإدارة *', 'Account Password *')}
                  </label>
                  <div className="sp-input-box">
                    <span className="sp-input-icon"><Lock size={15} /></span>
                    <input
                      id="sysIssuedPassword"
                      type={showIssuedPassword ? 'text' : 'password'}
                      dir="ltr"
                      required
                      value={issuedPassword}
                      onChange={(e) => setIssuedPassword(e.target.value)}
                      placeholder="••••••••"
                      style={{ textAlign: isAr ? 'right' : 'left' }}
                    />
                    <button
                      type="button"
                      className="sp-eye-btn"
                      onClick={() => setShowIssuedPassword((v) => !v)}
                      aria-label={showIssuedPassword ? bi('إخفاء كلمة المرور', 'Hide password') : bi('إظهار كلمة المرور', 'Show password')}
                    >
                      {showIssuedPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {renderPinField()}

                <button
                  type="submit"
                  disabled={isLoading || !issuedEmail.trim() || !issuedPassword || pin.length !== 4}
                  className="sp-btn sp-btn-primary sp-btn-lg"
                  style={{ width: '100%', marginTop: 4 }}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} />
                      <span>{bi('جاري تفعيل الجهاز وتحميل النظام...', 'Activating device & loading store...')}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={17} />
                      <span>{bi('تفعيل الحساب وبدء الشغل الآن', 'Activate Account & Launch')}</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </AuthShell>
  );
}

export default SystematAuthGateway;
