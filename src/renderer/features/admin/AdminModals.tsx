import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Shield,
  Sliders,
} from 'lucide-react';
import {
  ALL_SYSTEMAT_MODULES,
  AdminCreateTenantInput,
  AdminTenantDataSnapshot,
  AdminTenantRecord,
  AdminUpdateTenantInput,
} from '../../../shared/types/admin.types';
import { AppLanguage, AppTheme, BusinessType, SubscriptionStatus } from '../../../shared/types/systemat.types';
import { Modal } from '../../components/common/Modal';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { useSystemat } from '../../lib/SystematContext';
import { useToast } from '../../components/common/ToastContext';
import { sounds } from '../../lib/sounds';
import { superAdminApi } from './adminApi';

const DEFAULT_MODULES_BY_TYPE: Record<BusinessType, string[]> = {
  mobile_shop: [
    'pos', 'invoices', 'customers', 'products', 'inventory', 'purchases', 'returns',
    'cash', 'reports', 'cloud_sync', 'cloud_backup', 'repairs', 'imei_tracking', 'wallets', 'used_phones',
  ],
  vet_pharmacy: [
    'pos', 'invoices', 'customers', 'products', 'inventory', 'purchases', 'returns',
    'cash', 'reports', 'cloud_sync', 'cloud_backup', 'batches_fefo', 'vet_prescriptions',
  ],
  general_retail: [
    'pos', 'invoices', 'customers', 'products', 'inventory', 'purchases', 'returns',
    'cash', 'reports', 'cloud_sync', 'cloud_backup',
  ],
};

// ============================================================================
// 1. Create New Store Modal
// ============================================================================
interface CreateStoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (tenant: AdminTenantRecord, passwordUsed: string) => void;
}

export function CreateStoreModal({ isOpen, onClose, onCreated }: CreateStoreModalProps): React.ReactElement {
  const { bi, language } = useSystemat();
  const { error: toastError, success: toastSuccess } = useToast();
  const [businessType, setBusinessType] = useState<BusinessType>('mobile_shop');
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [password, setPassword] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [maxDevices, setMaxDevices] = useState('2');
  const [status, setStatus] = useState<SubscriptionStatus>('active');
  const [planName, setPlanName] = useState('pro');
  const [durationMonths, setDurationMonths] = useState('12');
  const [currency, setCurrency] = useState('ج.م');
  const [enabledModules, setEnabledModules] = useState<string[]>(DEFAULT_MODULES_BY_TYPE.mobile_shop);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStoreName('');
      setOwnerName('');
      setOwnerEmail('');
      setPassword('');
      setStorePhone('');
      setStoreAddress('');
      setBusinessType('mobile_shop');
      setEnabledModules(DEFAULT_MODULES_BY_TYPE.mobile_shop);
      setStatus('active');
      setPlanName('pro');
      setDurationMonths('12');
      setMaxDevices('2');
      setCurrency('ج.م');
    }
  }, [isOpen]);

  const handleBusinessChange = (next: BusinessType) => {
    setBusinessType(next);
    setEnabledModules(DEFAULT_MODULES_BY_TYPE[next]);
  };

  const toggleModule = (modId: string) => {
    setEnabledModules((prev) =>
      prev.includes(modId) ? prev.filter((m) => m !== modId) : [...prev, modId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const payload: AdminCreateTenantInput = {
        store_name: storeName.trim(),
        owner_name: ownerName.trim() || storeName.trim(),
        owner_email: ownerEmail.trim().toLowerCase(),
        password: password.trim() || undefined,
        store_phone: storePhone.trim() || undefined,
        store_address: storeAddress.trim() || undefined,
        business_type: businessType,
        subscription_status: status,
        plan_name: planName.trim() || (status === 'trial' ? 'trial' : 'pro'),
        duration_months: Math.max(1, Number(durationMonths) || 12),
        max_devices: Math.max(1, Number(maxDevices) || 2),
        currency,
        language,
        theme: 'light',
        enabled_modules: enabledModules,
      };
      const res = await superAdminApi.createTenant(payload);
      if (!res.success || !res.data) {
        throw new Error(res.error || bi('فشل إنشاء المتجر', 'Failed to create store'));
      }
      sounds.playSaleSuccess();
      toastSuccess(bi('تم إنشاء المتجر وحساب السحابة بنجاح', 'Store & cloud account created'));
      onCreated(res.data.tenant, res.data.passwordUsed);
      onClose();
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('حدث خطأ أثناء إنشاء المتجر', 'Error creating store'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={bi('تسجيل وتفعيل متجر جديد على سيستمات', 'Create & Activate New Store')}
      width={660}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
        <div className="sa-grid-2">
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
              {bi('نوع النظام التجاري', 'Business System')}
            </label>
            <select
              className="sa-select"
              style={{ width: '100%' }}
              value={businessType}
              onChange={(e) => handleBusinessChange(e.target.value as BusinessType)}
            >
              <option value="mobile_shop">{bi('Mobix — محلات الموبايلات والصيانة', 'Mobix — Mobile & Repair Shop')}</option>
              <option value="vet_pharmacy">{bi('Vetra — الصيدليات البيطرية', 'Vetra — Veterinary Pharmacy')}</option>
              <option value="general_retail">{bi('Systemat Retail — التجارة والتجزئة', 'Systemat Retail — General Retail')}</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
              {bi('العملة الافتراضية', 'Default Currency')}
            </label>
            <select className="sa-select" style={{ width: '100%' }} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="ج.م">جنيه مصري (ج.م)</option>
              <option value="ر.س">ريال سعودي (ر.س)</option>
              <option value="د.إ">درهم إماراتي (د.إ)</option>
              <option value="د.ك">دينار كويتي (د.ك)</option>
              <option value="$">دولار أمريكي ($)</option>
            </select>
          </div>
        </div>

        <div className="sa-grid-2">
          <Input
            label={bi('اسم المحل / الصيدلية *', 'Store / Pharmacy Name *')}
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
            placeholder={bi('مثال: سنتر الأمل للموبايلات', 'e.g. Al-Amal Mobile Center')}
            required
          />
          <Input
            label={bi('اسم المالك / المسؤول *', 'Owner Full Name *')}
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
            placeholder={bi('الاسم الكامل', 'Full name')}
            required
          />
        </div>

        <div className="sa-grid-2">
          <Input
            label={bi('البريد الإلكتروني للدخول والمزامنة *', 'Owner Email *')}
            type="email"
            value={ownerEmail}
            onChange={(e) => setOwnerEmail(e.target.value)}
            placeholder="owner@gmail.com"
            required
          />
          <Input
            label={bi('كلمة مرور الدخول (تُولد تلقائياً لو فارغة)', 'Password (auto-generated if blank)')}
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={bi('اتركه فارغاً للتوليد التلقائي', 'Leave empty to auto-generate')}
          />
        </div>

        <div className="sa-grid-2">
          <Input
            label={bi('رقم الهاتف / واتساب', 'Phone / WhatsApp')}
            value={storePhone}
            onChange={(e) => setStorePhone(e.target.value)}
            placeholder="010XXXXXXXX"
          />
          <Input
            label={bi('العنوان', 'Address')}
            value={storeAddress}
            onChange={(e) => setStoreAddress(e.target.value)}
            placeholder={bi('المدينة - الشارع', 'City, Street')}
          />
        </div>

        <div className="sa-grid-3">
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
              {bi('حالة الاشتراك', 'Status')}
            </label>
            <select
              className="sa-select"
              style={{ width: '100%' }}
              value={status}
              onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
            >
              <option value="active">{bi('نشط (Active)', 'Active')}</option>
              <option value="trial">{bi('تجريبي (Trial)', 'Trial')}</option>
              <option value="pending_approval">{bi('بانتظار الموافقة', 'Pending Approval')}</option>
              <option value="suspended">{bi('موقوف', 'Suspended')}</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
              {bi('المدة (أشهر)', 'Duration (Months)')}
            </label>
            <select
              className="sa-select"
              style={{ width: '100%' }}
              value={durationMonths}
              onChange={(e) => setDurationMonths(e.target.value)}
            >
              <option value="1">1 {bi('شهر', 'Month')}</option>
              <option value="3">3 {bi('أشهر', 'Months')}</option>
              <option value="6">6 {bi('أشهر', 'Months')}</option>
              <option value="12">12 {bi('شهراً (سنة)', 'Months (1Y)')}</option>
              <option value="24">24 {bi('شهراً (سنتان)', 'Months (2Y)')}</option>
              <option value="120">120 {bi('شهراً (مدى الحياة)', 'Months (10Y)')}</option>
            </select>
          </div>
          <Input
            label={bi('أقصى عدد أجهزة', 'Max Devices')}
            type="number"
            min={1}
            max={50}
            value={maxDevices}
            onChange={(e) => setMaxDevices(e.target.value)}
          />
        </div>

        <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sliders size={14} color="var(--color-primary)" />
            <span>{bi('الوحدات والمزايا المفعّلة لهذا المتجر', 'Enabled Modules & Features')}</span>
          </div>
          <div className="sa-modules-grid">
            {ALL_SYSTEMAT_MODULES.map((m) => {
              const active = enabledModules.includes(m.id);
              return (
                <label key={m.id} className={`sa-module-toggle ${active ? 'active' : ''}`}>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleModule(m.id)}
                    style={{ accentColor: 'var(--color-primary)' }}
                  />
                  <span>{language === 'en' ? m.labelEn : m.labelAr}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          <Button type="submit" variant="primary" isLoading={isSaving} style={{ flex: 1 }}>
            <Check size={15} />
            <span>{bi('إنشاء الحساب وتفعيل المتجر', 'Create Account & Activate')}</span>
          </Button>
          <Button type="button" variant="secondary" onClick={onClose}>
            {bi('إلغاء', 'Cancel')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ============================================================================
// 2. Full Edit Store Modal (Controls EVERY field, modules, license & password)
// ============================================================================
interface EditStoreModalProps {
  tenant: AdminTenantRecord | null;
  onClose: () => void;
  onSaved: () => void;
}

export function EditStoreModal({ tenant, onClose, onSaved }: EditStoreModalProps): React.ReactElement {
  const { bi, language } = useSystemat();
  const { success: toastSuccess, error: toastError } = useToast();
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('mobile_shop');
  const [status, setStatus] = useState<SubscriptionStatus>('active');
  const [planName, setPlanName] = useState('pro');
  const [maxDevices, setMaxDevices] = useState('2');
  const [subEndsAt, setSubEndsAt] = useState('');
  const [trialEndsAt, setTrialEndsAt] = useState('');
  const [langPref, setLangPref] = useState<AppLanguage>('ar');
  const [themePref, setThemePref] = useState<AppTheme>('light');
  const [currency, setCurrency] = useState('ج.م');
  const [licenseKey, setLicenseKey] = useState('');
  const [enabledModules, setEnabledModules] = useState<string[]>([]);
  const [newCloudPassword, setNewCloudPassword] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isResettingPass, setIsResettingPass] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    setStoreName(tenant.store_name || '');
    setOwnerName(tenant.owner_name || '');
    setOwnerEmail(tenant.owner_email || '');
    setStorePhone(tenant.store_phone || '');
    setStoreAddress(tenant.store_address || '');
    setBusinessType(tenant.business_type || 'mobile_shop');
    setStatus(tenant.subscription_status || 'active');
    setPlanName(tenant.plan_name || 'pro');
    setMaxDevices(String(tenant.max_devices || 2));
    setSubEndsAt(tenant.subscription_ends_at ? tenant.subscription_ends_at.slice(0, 10) : '');
    setTrialEndsAt(tenant.trial_ends_at ? tenant.trial_ends_at.slice(0, 10) : '');
    setLangPref(tenant.language || 'ar');
    setThemePref(tenant.theme || 'light');
    setCurrency(tenant.currency || 'ج.م');
    setLicenseKey(tenant.license_key || '');
    setEnabledModules(Array.isArray(tenant.enabled_modules) ? tenant.enabled_modules : []);
    setNewCloudPassword('');
  }, [tenant]);

  const extendMonths = (months: number) => {
    const base = subEndsAt && new Date(subEndsAt) > new Date() ? new Date(subEndsAt) : new Date();
    base.setMonth(base.getMonth() + months);
    setSubEndsAt(base.toISOString().slice(0, 10));
    setStatus('active');
  };

  const handleRegenKey = async () => {
    if (!tenant) return;
    try {
      const res = await superAdminApi.regenerateLicense(tenant.id);
      if (!res.success || !res.data) throw new Error(res.error || 'Failed');
      setLicenseKey(res.data.license_key || '');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم توليد كود ترخيص جديد وحفظه', 'New license key generated'));
      onSaved();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleResetCloudPassword = async () => {
    if (!tenant?.owner_auth_id) {
      toastError(bi('المتجر غير مرتبط بـ owner_auth_id سحابي بعد.', 'No Supabase Auth ID linked yet.'));
      return;
    }
    if (!newCloudPassword.trim() || newCloudPassword.trim().length < 6) {
      toastError(bi('كلمة المرور يجب أن تكون 6 أحرف على الأقل.', 'Password must be at least 6 chars.'));
      return;
    }
    setIsResettingPass(true);
    try {
      const res = await superAdminApi.resetAuthPassword(tenant.owner_auth_id, newCloudPassword.trim());
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم تغيير كلمة مرور حساب العميل السحابي بنجاح', 'Owner cloud password updated'));
      setNewCloudPassword('');
    } catch (err: any) {
      toastError(err?.message || 'Error');
    } finally {
      setIsResettingPass(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenant) return;
    setIsSaving(true);
    try {
      const patch: AdminUpdateTenantInput = {
        store_name: storeName.trim(),
        owner_name: ownerName.trim(),
        owner_email: ownerEmail.trim().toLowerCase(),
        store_phone: storePhone.trim() || null,
        store_address: storeAddress.trim() || null,
        business_type: businessType,
        subscription_status: status,
        plan_name: planName.trim() || 'pro',
        max_devices: Math.max(1, Number(maxDevices) || 2),
        subscription_ends_at: subEndsAt ? new Date(`${subEndsAt}T23:59:59Z`).toISOString() : null,
        trial_ends_at: trialEndsAt ? new Date(`${trialEndsAt}T23:59:59Z`).toISOString() : null,
        language: langPref,
        theme: themePref,
        currency,
        enabled_modules: enabledModules,
      };
      const res = await superAdminApi.updateTenant(tenant.id, patch);
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم حفظ كافة التعديلات على المتجر بنجاح', 'All store settings saved'));
      onSaved();
      onClose();
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('فشل تحديث بيانات المتجر', 'Update failed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(tenant)}
      onClose={onClose}
      title={bi(`تحكم كامل بالمتجر: ${tenant?.store_name || ''}`, `Full Store Control: ${tenant?.store_name || ''}`)}
      width={720}
    >
      {tenant && (
        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="sa-grid-2">
            <Input label={bi('اسم المتجر', 'Store Name')} value={storeName} onChange={(e) => setStoreName(e.target.value)} required />
            <Input label={bi('اسم المالك', 'Owner Name')} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
            <Input label={bi('البريد الإلكتروني', 'Owner Email')} type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} required />
            <Input label={bi('رقم الهاتف', 'Phone')} value={storePhone} onChange={(e) => setStorePhone(e.target.value)} />
          </div>

          <Input label={bi('العنوان', 'Address')} value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} />

          <div className="sa-grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                {bi('النظام المفعّل', 'Business System')}
              </label>
              <select
                className="sa-select"
                style={{ width: '100%' }}
                value={businessType}
                onChange={(e) => {
                  const next = e.target.value as BusinessType;
                  setBusinessType(next);
                  setEnabledModules(DEFAULT_MODULES_BY_TYPE[next]);
                }}
              >
                <option value="mobile_shop">Mobix — {bi('موبايلات وصيانة', 'Mobile & Repairs')}</option>
                <option value="vet_pharmacy">Vetra — {bi('صيدلية بيطرية', 'Vet Pharmacy')}</option>
                <option value="general_retail">Systemat Retail — {bi('تجزئة عامة', 'General Retail')}</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                {bi('حالة الاشتراك', 'Subscription Status')}
              </label>
              <select
                className="sa-select"
                style={{ width: '100%' }}
                value={status}
                onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
              >
                <option value="active">{bi('نشط (Active)', 'Active')}</option>
                <option value="trial">{bi('تجريبي (Trial)', 'Trial')}</option>
                <option value="pending_approval">{bi('بانتظار الموافقة', 'Pending Approval')}</option>
                <option value="suspended">{bi('موقوف (Suspended)', 'Suspended')}</option>
                <option value="expired">{bi('منتهي (Expired)', 'Expired')}</option>
              </select>
            </div>
            <Input label={bi('اسم الباقة', 'Plan Name')} value={planName} onChange={(e) => setPlanName(e.target.value)} />
          </div>

          <div className="sa-grid-3">
            <Input
              label={bi('انتهاء الاشتراك', 'Subscription Ends')}
              type="date"
              value={subEndsAt}
              onChange={(e) => setSubEndsAt(e.target.value)}
            />
            <Input
              label={bi('انتهاء التجربة', 'Trial Ends')}
              type="date"
              value={trialEndsAt}
              onChange={(e) => setTrialEndsAt(e.target.value)}
            />
            <Input
              label={bi('الحد الأقصى للأجهزة', 'Max Devices')}
              type="number"
              min={1}
              max={100}
              value={maxDevices}
              onChange={(e) => setMaxDevices(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button type="button" variant="secondary" size="sm" onClick={() => extendMonths(1)}>+1 {bi('شهر', 'Month')}</Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => extendMonths(6)}>+6 {bi('أشهر', 'Months')}</Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => extendMonths(12)}>+1 {bi('سنة', 'Year')}</Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => extendMonths(120)}>+10 {bi('سنوات', 'Years')}</Button>
          </div>

          <div className="sa-grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>{bi('اللغة', 'Language')}</label>
              <select className="sa-select" style={{ width: '100%' }} value={langPref} onChange={(e) => setLangPref(e.target.value as AppLanguage)}>
                <option value="ar">العربية (RTL)</option>
                <option value="en">English (LTR)</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>{bi('المظهر', 'Theme')}</label>
              <select className="sa-select" style={{ width: '100%' }} value={themePref} onChange={(e) => setThemePref(e.target.value as AppTheme)}>
                <option value="light">{bi('فاتح هادئ', 'Calm Light')}</option>
                <option value="dark">{bi('داكن', 'Dark')}</option>
              </select>
            </div>
            <Input label={bi('العملة', 'Currency')} value={currency} onChange={(e) => setCurrency(e.target.value)} />
          </div>

          {/* License Key & Cloud Password Reset */}
          <div
            style={{
              padding: 12,
              borderRadius: 11,
              backgroundColor: 'var(--bg-surface-soft)',
              border: '1px solid var(--border-light)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>{bi('كود الترخيص الحالي', 'License Key')}</div>
                <div className="font-mono" style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--color-primary)' }}>
                  {licenseKey || '---'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(licenseKey);
                    toastSuccess(bi('تم نسخ كود الترخيص', 'License key copied'));
                  }}
                >
                  <Copy size={13} />
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={handleRegenKey}>
                  <RefreshCw size={13} />
                  <span>{bi('توليد كود جديد', 'Regenerate Key')}</span>
                </Button>
              </div>
            </div>

            {tenant.owner_auth_id && (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border-light)', paddingTop: 10 }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <Input
                    label={bi('إعادة تعيين كلمة مرور حساب العميل في Supabase Auth', 'Reset Owner Cloud Password')}
                    type="text"
                    value={newCloudPassword}
                    onChange={(e) => setNewCloudPassword(e.target.value)}
                    placeholder={bi('كلمة مرور جديدة (6 أحرف+)', 'New password (6+ chars)')}
                  />
                </div>
                <Button type="button" variant="secondary" isLoading={isResettingPass} onClick={handleResetCloudPassword}>
                  <KeyRound size={14} />
                  <span>{bi('تغيير كلمة المرور', 'Reset Password')}</span>
                </Button>
              </div>
            )}
          </div>

          {/* Granular Modules Control */}
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Shield size={14} color="var(--color-primary)" />
              <span>{bi('التحكم الدقيق بالوحدات المفعّلة (Feature Flags)', 'Granular Enabled Modules')}</span>
            </div>
            <div className="sa-modules-grid">
              {ALL_SYSTEMAT_MODULES.map((m) => {
                const active = enabledModules.includes(m.id);
                return (
                  <label key={m.id} className={`sa-module-toggle ${active ? 'active' : ''}`}>
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() =>
                        setEnabledModules((prev) =>
                          prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                        )
                      }
                      style={{ accentColor: 'var(--color-primary)' }}
                    />
                    <span>{language === 'en' ? m.labelEn : m.labelAr}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
            <Button type="submit" variant="primary" isLoading={isSaving} style={{ flex: 1 }}>
              <Save size={15} />
              <span>{bi('حفظ جميع التعديلات', 'Save All Changes')}</span>
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              {bi('إغلاق', 'Close')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ============================================================================
// 3. Live Cloud Data Inspector Modal (Inspect Any Store's Synced Data)
// ============================================================================
interface InspectTenantModalProps {
  tenant: AdminTenantRecord | null;
  onClose: () => void;
}

export function InspectTenantModal({ tenant, onClose }: InspectTenantModalProps): React.ReactElement {
  const { bi, language } = useSystemat();
  const [snapshot, setSnapshot] = useState<AdminTenantDataSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'counts' | 'users' | 'sales' | 'repairs' | 'settings' | 'sync'>('counts');

  useEffect(() => {
    if (!tenant) {
      setSnapshot(null);
      return;
    }
    let active = true;
    setIsLoading(true);
    setError(null);
    superAdminApi
      .inspectTenant(tenant.id)
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) setSnapshot(res.data);
        else setError(res.error || 'فشل تحميل بيانات المتجر');
      })
      .catch((e: any) => {
        if (active) setError(e?.message || 'Error');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenant]);

  const fmtDate = (iso?: unknown) => {
    if (!iso || typeof iso !== 'string') return '---';
    try {
      return new Date(iso).toLocaleString(language === 'en' ? 'en-US' : 'ar-EG');
    } catch {
      return iso;
    }
  };

  return (
    <Modal
      isOpen={Boolean(tenant)}
      onClose={onClose}
      title={bi(`فحص البيانات السحابية — ${tenant?.store_name || ''}`, `Cloud Data Inspector — ${tenant?.store_name || ''}`)}
      width={780}
    >
      {isLoading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 36 }}>
          <Loader2 size={22} color="var(--color-primary)" style={{ animation: 'spin 1s linear infinite' }} />
          <span>{bi('جاري فحص الجداول السحابية للمتجر...', 'Inspecting store cloud tables...')}</span>
        </div>
      ) : error ? (
        <div style={{ padding: 14, borderRadius: 10, backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }}>
          {error}
        </div>
      ) : snapshot ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { id: 'counts', label: bi('إحصائيات الجداول', 'Table Counts') },
              { id: 'users', label: `${bi('المستخدمون', 'Users')} (${snapshot.storeUsers.length})` },
              { id: 'sales', label: `${bi('المبيعات', 'Sales')} (${snapshot.recentSales.length})` },
              { id: 'repairs', label: `${bi('الصيانة', 'Repairs')} (${snapshot.recentRepairs.length})` },
              { id: 'settings', label: `${bi('الإعدادات', 'Settings')} (${snapshot.storeSettings.length})` },
              { id: 'sync', label: `${bi('أحداث المزامنة', 'Sync Events')} (${snapshot.recentSyncEvents.length})` },
            ].map((t) => (
              <Button
                key={t.id}
                type="button"
                size="sm"
                variant={subTab === t.id ? 'primary' : 'secondary'}
                onClick={() => setSubTab(t.id as any)}
              >
                {t.label}
              </Button>
            ))}
          </div>

          {subTab === 'counts' && (
            <div className="sa-grid-3">
              {Object.entries(snapshot.counts).map(([table, count]) => (
                <div key={table} className="sa-kpi-card" style={{ padding: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 12 }}>
                    <Database size={13} />
                    <span className="font-mono">{table}</span>
                  </div>
                  <div className="sa-kpi-val" style={{ fontSize: 20 }}>{count}</div>
                </div>
              ))}
            </div>
          )}

          {subTab === 'users' && (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>{bi('اسم المستخدم', 'Username')}</th>
                    <th>{bi('الاسم', 'Name')}</th>
                    <th>{bi('الدور', 'Role')}</th>
                    <th>{bi('الحالة', 'Status')}</th>
                    <th>{bi('آخر دخول', 'Last Login')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.storeUsers.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{bi('لا توجد بيانات مرفوعة بعد', 'No synced rows yet')}</td></tr>
                  ) : (
                    snapshot.storeUsers.map((u, i) => (
                      <tr key={String(u.id || i)}>
                        <td className="font-mono">{String(u.username || '')}</td>
                        <td>{String(u.display_name || '')}</td>
                        <td><span className="badge badge-primary">{String(u.role || '')}</span></td>
                        <td>{u.is_active ? bi('نشط', 'Active') : bi('معطل', 'Inactive')}</td>
                        <td style={{ fontSize: 12 }}>{fmtDate(u.last_login)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {subTab === 'sales' && (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>{bi('رقم الفاتورة', 'Invoice #')}</th>
                    <th>{bi('الإجمالي', 'Total')}</th>
                    <th>{bi('الخصم', 'Discount')}</th>
                    <th>{bi('الحالة', 'Status')}</th>
                    <th>{bi('التاريخ', 'Date')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.recentSales.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{bi('لا توجد فواتير مرفوعة', 'No synced sales')}</td></tr>
                  ) : (
                    snapshot.recentSales.map((s, i) => (
                      <tr key={String(s.id || i)}>
                        <td className="font-mono">{String(s.invoice_no || '')}</td>
                        <td className="font-mono">{((Number(s.total) || 0) / 100).toFixed(2)}</td>
                        <td className="font-mono">{((Number(s.discount_amount) || 0) / 100).toFixed(2)}</td>
                        <td><span className="badge badge-success">{String(s.status || '')}</span></td>
                        <td style={{ fontSize: 12 }}>{fmtDate(s.created_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {subTab === 'repairs' && (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>{bi('الكود', 'Code')}</th>
                    <th>{bi('العميل', 'Customer')}</th>
                    <th>{bi('الجهاز', 'Device')}</th>
                    <th>{bi('الحالة', 'Status')}</th>
                    <th>{bi('التكلفة', 'Total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.recentRepairs.length === 0 ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{bi('لا توجد تذاكر صيانة مرفوعة', 'No synced repairs')}</td></tr>
                  ) : (
                    snapshot.recentRepairs.map((r, i) => (
                      <tr key={String(r.id || i)}>
                        <td className="font-mono">{String(r.repair_code || '')}</td>
                        <td>{String(r.customer_name || '')}</td>
                        <td>{`${r.device_brand || ''} ${r.device_model || ''}`}</td>
                        <td><span className="badge badge-primary">{String(r.status || '')}</span></td>
                        <td className="font-mono">{((Number(r.total_cost) || 0) / 100).toFixed(2)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {subTab === 'settings' && (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>{bi('المفتاح', 'Key')}</th>
                    <th>{bi('القيمة', 'Value')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.storeSettings.length === 0 ? (
                    <tr><td colSpan={2} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{bi('لا توجد إعدادات مرفوعة', 'No synced settings')}</td></tr>
                  ) : (
                    snapshot.storeSettings.map((st, i) => (
                      <tr key={String(st.setting_key || i)}>
                        <td className="font-mono" style={{ fontSize: 12 }}>{String(st.setting_key || '')}</td>
                        <td style={{ fontSize: 12, wordBreak: 'break-all' }}>{String(st.setting_value || '').slice(0, 140)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {subTab === 'sync' && (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>{bi('الجدول', 'Table')}</th>
                    <th>{bi('العملية', 'Op')}</th>
                    <th>{bi('الجهاز', 'Machine')}</th>
                    <th>{bi('الوقت', 'Applied At')}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.recentSyncEvents.length === 0 ? (
                    <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{bi('لا توجد أحداث مزامنة بعد', 'No sync events yet')}</td></tr>
                  ) : (
                    snapshot.recentSyncEvents.map((ev, i) => (
                      <tr key={`${ev.op_id}-${i}`}>
                        <td className="font-mono" style={{ fontSize: 12 }}>{ev.table_name}</td>
                        <td><span className="badge badge-neutral">{ev.operation}</span></td>
                        <td className="font-mono" style={{ fontSize: 11.5 }}>{ev.machine_id || '---'}</td>
                        <td style={{ fontSize: 12 }}>{fmtDate(ev.applied_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}

// ============================================================================
// 4. Share Onboarding Credentials Modal
// ============================================================================
interface ShareCredentialsModalProps {
  tenant: AdminTenantRecord | null;
  passwordUsed: string | null;
  onClose: () => void;
}

export function ShareCredentialsModal({ tenant, passwordUsed, onClose }: ShareCredentialsModalProps): React.ReactElement {
  const { bi } = useSystemat();
  const { success: toastSuccess } = useToast();

  if (!tenant) return <></>;

  const sysName =
    tenant.business_type === 'vet_pharmacy'
      ? 'Vetra (صيدلية بيطرية)'
      : tenant.business_type === 'general_retail'
      ? 'Systemat Retail (تجارة وتجزئة)'
      : 'Mobix (محلات الموبايلات والصيانة)';

  const msg = [
    `مرحباً بك في منصة سيستمات (Systemat)`,
    `------------------------------------`,
    `المتجر: ${tenant.store_name}`,
    `النظام المفعّل: ${sysName}`,
    `البريد الإلكتروني للدخول: ${tenant.owner_email}`,
    passwordUsed ? `كلمة المرور: ${passwordUsed}` : null,
    `كود الترخيص: ${tenant.license_key || '---'}`,
    `الأجهزة المسموحة: ${tenant.max_devices || 2}`,
    `------------------------------------`,
    `افتح تطبيق سيستمات واختر "عندي حساب بالفعل" وأدخل البريد وكلمة المرور (أو حساب جوجل) ليتم إعداد نظامك تلقائياً.`,
  ]
    .filter(Boolean)
    .join('\n');

  const phoneDigits = String(tenant.store_phone || '').replace(/\D/g, '');
  const intlPhone = phoneDigits.startsWith('01') ? `2${phoneDigits}` : phoneDigits;
  const waHref = intlPhone
    ? `https://wa.me/${intlPhone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;

  return (
    <Modal
      isOpen={Boolean(tenant)}
      onClose={onClose}
      title={bi('بيانات تفعيل متجر العميل', 'Store Activation Credentials')}
      width={520}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <pre
          style={{
            whiteSpace: 'pre-wrap',
            backgroundColor: 'var(--bg-surface-soft)',
            border: '1px solid var(--border-light)',
            padding: 14,
            borderRadius: 10,
            fontSize: 12.5,
            lineHeight: 1.7,
            margin: 0,
            fontFamily: 'inherit',
          }}
        >
          {msg}
        </pre>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="primary"
            style={{ flex: 1 }}
            onClick={() => {
              navigator.clipboard.writeText(msg);
              toastSuccess(bi('تم نسخ رسالة التفعيل', 'Activation message copied'));
            }}
          >
            <Copy size={14} />
            <span>{bi('نسخ الرسالة', 'Copy Message')}</span>
          </Button>
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary"
            style={{ flex: 1, textDecoration: 'none' }}
          >
            <ExternalLink size={14} />
            <span>{bi('إرسال عبر واتساب', 'Send via WhatsApp')}</span>
          </a>
        </div>
      </div>
    </Modal>
  );
}
