import React, { useState, useEffect, useRef } from 'react';
import {
  Store,
  Users,
  HardDriveDownload,
  Cloud,
  ShieldCheck,
  Save,
  Lock,
  Sun,
  Moon,
  Globe,
  Printer,
  ShoppingCart,
  Package,
  ImagePlus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { GlassIcon, GlassIconVariant } from '../../components/common/GlassIcon';
import { UsersPage } from '../users/UsersPage';
import { BackupPage } from '../backup/BackupPage';
import { AuditLogPage } from '../audit/AuditLogPage';
import { CloudSettingsPage } from './CloudSettingsPage';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';
import { useSystemat } from '../../lib/SystematContext';
import { useUser } from '../../lib/UserContext';
import { compressLogoFileToDataUrl } from '../../lib/logo-utils';
import { configureMoneyFormat } from '../../../shared/utils/money';
import systematLogo from '../../assets/systemat-logo.jpg';

type SettingsTab = 'identity' | 'pos' | 'printing' | 'inventory' | 'security';
type SecuritySubSection = 'policies' | 'users' | 'backup' | 'cloud' | 'audit';

interface TabDef {
  id: SettingsTab;
  labelAr: string;
  labelEn: string;
  icon: typeof Store;
  variant: GlassIconVariant;
}

const tabs: TabDef[] = [
  { id: 'identity', labelAr: 'الهوية واللوجو والمظهر', labelEn: 'Identity, Logo & Theme', icon: Store, variant: 'brand' },
  { id: 'pos', labelAr: 'البيع والعملة والضرائب', labelEn: 'POS, Currency & Tax', icon: ShoppingCart, variant: 'primary' },
  { id: 'printing', labelAr: 'الطباعة والفواتير والباركود', labelEn: 'Printing & Receipts', icon: Printer, variant: 'gold' },
  { id: 'inventory', labelAr: 'المخزون والمرتجعات والنشاط', labelEn: 'Inventory & Returns', icon: Package, variant: 'brand' },
  { id: 'security', labelAr: 'الأمان والمستخدمون والسحابة', labelEn: 'Security, Users & Cloud', icon: ShieldCheck, variant: 'neutral' },
];

const CURRENCY_OPTIONS = [
  { value: 'ج.م', label: 'جنيه مصري (ج.م)' },
  { value: 'ر.س', label: 'ريال سعودي (ر.س)' },
  { value: 'د.إ', label: 'درهم إماراتي (د.إ)' },
  { value: 'د.ك', label: 'دينار كويتي (د.ك)' },
  { value: 'د.أ', label: 'دينار أردني (د.أ)' },
  { value: '$', label: 'دولار أمريكي ($)' },
];

export function SettingsScreen(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  const { currentUser } = useUser();
  const {
    tenant,
    setTenant,
    refreshTenant,
    businessType,
    businessConfig,
    language,
    setLanguage,
    theme,
    setTheme,
    bi,
  } = useSystemat();

  const [activeSubTab, setActiveSubTab] = useState<SettingsTab>('identity');
  const [securitySection, setSecuritySection] = useState<SecuritySubSection>('policies');
  const [isSaving, setIsSaving] = useState(false);

  // Tab 1: الهوية واللوجو
  const [storeLogo, setStoreLogo] = useState(tenant?.store_logo || '');
  const [storeName, setStoreName] = useState(tenant?.store_name || '');
  const [storeNameEn, setStoreNameEn] = useState('');
  const [storePhone, setStorePhone] = useState(tenant?.store_phone || '');
  const [storeWhatsapp, setStoreWhatsapp] = useState('');
  const [storeAddress, setStoreAddress] = useState(tenant?.store_address || '');
  const [taxNumber, setTaxNumber] = useState('');
  const [commercialRegister, setCommercialRegister] = useState('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2: البيع والعملة والضرائب
  const [currency, setCurrency] = useState('ج.م');
  const [decimalPlaces, setDecimalPlaces] = useState('2');
  const [taxRate, setTaxRate] = useState('0');
  const [maxCashierDiscount, setMaxCashierDiscount] = useState('10');
  const [maxCashierExpenseLimit, setMaxCashierExpenseLimit] = useState('500');
  const [allowZeroStockSale, setAllowZeroStockSale] = useState('0');
  const [barcodeScanIncreaseQty, setBarcodeScanIncreaseQty] = useState('1');

  // Tab 3: الطباعة والفواتير والباركود
  const [printers, setPrinters] = useState<Array<{ name: string; displayName?: string; statusText?: string }>>([]);
  const [printerName, setPrinterName] = useState('');
  const [barcodePrinterName, setBarcodePrinterName] = useState('');
  const [receiptWidthMm, setReceiptWidthMm] = useState('80');
  const [receiptCopies, setReceiptCopies] = useState('1');
  const [autoPrintReceipt, setAutoPrintReceipt] = useState('1');
  const [autoOpenDrawer, setAutoOpenDrawer] = useState('1');
  const [receiptShowLogo, setReceiptShowLogo] = useState('1');
  const [receiptShowTaxNo, setReceiptShowTaxNo] = useState('1');
  const [receiptHeader, setReceiptHeader] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');

  // Tab 4: المخزون والمرتجعات ونشاط المتجر
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [returnWindowDays, setReturnWindowDays] = useState('14');
  const [requireManagerReturn, setRequireManagerReturn] = useState('0');
  const [deadStockDays, setDeadStockDays] = useState('60');
  const [expiryAlertDays, setExpiryAlertDays] = useState('90');
  const [warrantyDefaultDays, setWarrantyDefaultDays] = useState('30');
  const [repairReceiptHeader, setRepairReceiptHeader] = useState('');
  const [repairTerms, setRepairTerms] = useState('');

  // Tab 5: سياسات الأمان والنسخ
  const [autoLockMinutes, setAutoLockMinutes] = useState('5');
  const [maxLoginAttempts, setMaxLoginAttempts] = useState('5');
  const [lockoutMinutes, setLockoutMinutes] = useState('15');
  const [backupRetentionDays, setBackupRetentionDays] = useState('30');
  const [auditRetentionDays, setAuditRetentionDays] = useState('90');

  const loadPrinters = async (forceRefresh = false) => {
    try {
      const electron = (window as any).electron;
      if (electron?.getSystemPrinters) {
        const res = await electron.getSystemPrinters(forceRefresh);
        const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
        setPrinters(list);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const electron = (window as any).electron;
        if (electron?.getSettings) {
          const res = await electron.getSettings();
          const map = res?.data ?? (res?.success === undefined ? res : null);
          if (map && typeof map === 'object') {
            if (map.store_logo !== undefined) setStoreLogo(map.store_logo || '');
            if (map.store_name !== undefined) setStoreName(map.store_name || '');
            if (map.store_name_en !== undefined) setStoreNameEn(map.store_name_en || '');
            if (map.store_phone !== undefined) setStorePhone(map.store_phone || '');
            if (map.store_whatsapp !== undefined) setStoreWhatsapp(map.store_whatsapp || '');
            if (map.store_address !== undefined) setStoreAddress(map.store_address || '');
            setTaxNumber(map.tax_registration_no || map.tax_number || '');
            setCommercialRegister(map.commercial_register_no || '');

            setCurrency(map.currency || map.currency_symbol || 'ج.م');
            if (map.decimal_places !== undefined) setDecimalPlaces(String(map.decimal_places));
            if (map.tax_rate !== undefined) setTaxRate(String(map.tax_rate));
            if (map.max_cashier_discount !== undefined) setMaxCashierDiscount(String(map.max_cashier_discount));
            if (map.max_cashier_expense_limit !== undefined) {
              const rawPiasters = Number(map.max_cashier_expense_limit);
              setMaxCashierExpenseLimit(
                Number.isFinite(rawPiasters) ? String(Number((rawPiasters / 100).toFixed(2))) : '100'
              );
            }
            if (map.allow_zero_stock_sale !== undefined) setAllowZeroStockSale(String(map.allow_zero_stock_sale));
            if (map.barcode_scan_increase_qty !== undefined) setBarcodeScanIncreaseQty(String(map.barcode_scan_increase_qty));

            if (map.printer_name !== undefined) setPrinterName(map.printer_name || '');
            if (map.barcode_printer_name !== undefined) setBarcodePrinterName(map.barcode_printer_name || '');
            if (map.receipt_width_mm !== undefined) setReceiptWidthMm(String(map.receipt_width_mm));
            if (map.receipt_copies !== undefined) setReceiptCopies(String(map.receipt_copies));
            if (map.auto_print_receipt !== undefined) setAutoPrintReceipt(String(map.auto_print_receipt));
            if (map.auto_open_drawer_on_cash_sale !== undefined) setAutoOpenDrawer(String(map.auto_open_drawer_on_cash_sale));
            if (map.receipt_show_logo !== undefined) setReceiptShowLogo(String(map.receipt_show_logo));
            if (map.receipt_show_tax_no !== undefined) setReceiptShowTaxNo(String(map.receipt_show_tax_no));
            if (map.receipt_header !== undefined) setReceiptHeader(map.receipt_header || '');
            if (map.receipt_footer !== undefined) setReceiptFooter(map.receipt_footer || '');

            if (map.low_stock_threshold !== undefined) setLowStockThreshold(String(map.low_stock_threshold));
            if (map.return_window_days !== undefined) setReturnWindowDays(String(map.return_window_days));
            if (map.require_manager_return !== undefined) setRequireManagerReturn(String(map.require_manager_return));
            if (map.dead_stock_days !== undefined) setDeadStockDays(String(map.dead_stock_days));
            if (map.expiry_alert_days !== undefined) setExpiryAlertDays(String(map.expiry_alert_days));
            if (map.warranty_default_days !== undefined) setWarrantyDefaultDays(String(map.warranty_default_days));
            if (map.repair_receipt_header !== undefined) setRepairReceiptHeader(map.repair_receipt_header || '');
            if (map.repair_terms !== undefined) setRepairTerms(map.repair_terms || '');

            if (map.auto_lock_minutes !== undefined) setAutoLockMinutes(String(map.auto_lock_minutes));
            setMaxLoginAttempts(String(map.max_login_attempts || map.max_failed_attempts || '5'));
            setLockoutMinutes(String(map.lockout_minutes || map.lockout_duration_minutes || '15'));
            if (map.backup_retention_days !== undefined) setBackupRetentionDays(String(map.backup_retention_days));
            if (map.audit_retention_days !== undefined) setAuditRetentionDays(String(map.audit_retention_days));
          }
        }
      } catch (err) {
        console.error(err);
      }
    };
    fetchSettings();
    loadPrinters(false);
  }, []);

  const persistSettings = async (updates: { key: string; value: string }[], successMsg: string) => {
    setIsSaving(true);
    try {
      const electron = (window as any).electron;
      if (!electron?.updateSettings) {
        throw new Error(bi('خدمة حفظ الإعدادات غير متاحة حالياً.', 'Settings service unavailable.'));
      }
      const res = await electron.updateSettings(updates, currentUser?.id);
      if (!res?.success) {
        throw new Error(res?.error || bi('رفض النظام حفظ الإعدادات.', 'Failed to update settings.'));
      }
      if (res.tenant) {
        setTenant(res.tenant);
      } else {
        await refreshTenant();
      }
      sounds.playSaleSuccess();
      toastSuccess(successMsg);
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('فشل حفظ الإعدادات', 'Failed to save settings'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressLogoFileToDataUrl(file, 256);
      setStoreLogo(dataUrl);
      sounds.playClick();
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('تعذر معالجة الشعار.', 'Failed to process logo.'));
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim()) {
      toastError(bi('اسم المتجر مطلوب.', 'Store name is required.'));
      return;
    }
    await persistSettings(
      [
        { key: 'store_logo', value: storeLogo },
        { key: 'store_name', value: storeName.trim() },
        { key: 'store_name_en', value: storeNameEn.trim() },
        { key: 'store_phone', value: storePhone.trim() },
        { key: 'store_whatsapp', value: storeWhatsapp.trim() },
        { key: 'store_address', value: storeAddress.trim() },
        { key: 'tax_registration_no', value: taxNumber.trim() },
        { key: 'commercial_register_no', value: commercialRegister.trim() },
      ],
      bi('تم تحديث اسم المتجر والشعار وهويته فورياً في كل الشاشات والفواتير', 'Store name, logo, and identity updated everywhere')
    );
  };

  const handleSavePos = async (e: React.FormEvent) => {
    e.preventDefault();
    const decNum = Math.min(3, Math.max(0, Number(decimalPlaces) || 0));
    configureMoneyFormat(currency, decNum);
    await persistSettings(
      [
        { key: 'currency', value: currency },
        { key: 'currency_symbol', value: currency },
        { key: 'decimal_places', value: String(decNum) },
        { key: 'tax_rate', value: String(Math.max(0, Math.min(100, Number(taxRate) || 0))) },
        { key: 'max_cashier_discount', value: String(Math.max(0, Math.min(100, Number(maxCashierDiscount) || 0))) },
        { key: 'max_cashier_expense_limit', value: String(Math.round(Math.max(0, Number(maxCashierExpenseLimit) || 0) * 100)) },
        { key: 'allow_zero_stock_sale', value: allowZeroStockSale },
        { key: 'barcode_scan_increase_qty', value: barcodeScanIncreaseQty },
      ],
      bi('تم حفظ إعدادات نقطة البيع والعملة والضريبة بنجاح', 'POS, currency & tax settings saved')
    );
  };

  const handleSavePrinting = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistSettings(
      [
        { key: 'printer_name', value: printerName },
        { key: 'barcode_printer_name', value: barcodePrinterName },
        { key: 'receipt_width_mm', value: receiptWidthMm },
        { key: 'receipt_copies', value: String(Math.max(1, Math.min(5, Number(receiptCopies) || 1))) },
        { key: 'auto_print_receipt', value: autoPrintReceipt },
        { key: 'auto_open_drawer_on_cash_sale', value: autoOpenDrawer },
        { key: 'receipt_show_logo', value: receiptShowLogo },
        { key: 'receipt_show_tax_no', value: receiptShowTaxNo },
        { key: 'receipt_header', value: receiptHeader.trim() },
        { key: 'receipt_footer', value: receiptFooter.trim() },
      ],
      bi('تم حفظ إعدادات الطباعة والفواتير والباركود بنجاح', 'Printing and receipt settings saved')
    );
  };

  const handleSaveInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    const updates = [
      { key: 'low_stock_threshold', value: String(Math.max(0, Number(lowStockThreshold) || 0)) },
      { key: 'return_window_days', value: String(Math.max(0, Number(returnWindowDays) || 0)) },
      { key: 'require_manager_return', value: requireManagerReturn },
      { key: 'dead_stock_days', value: String(Math.max(1, Number(deadStockDays) || 60)) },
      { key: 'expiry_alert_days', value: String(Math.max(1, Number(expiryAlertDays) || 90)) },
      { key: 'warranty_default_days', value: String(Math.max(0, Number(warrantyDefaultDays) || 30)) },
      { key: 'repair_receipt_header', value: repairReceiptHeader.trim() },
      { key: 'repair_terms', value: repairTerms.trim() },
    ];
    await persistSettings(updates, bi('تم حفظ إعدادات المخزون والمرتجعات ونشاط المتجر', 'Inventory & business rules saved'));
  };

  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistSettings(
      [
        { key: 'auto_lock_minutes', value: String(Math.max(0, Number(autoLockMinutes) || 0)) },
        { key: 'max_login_attempts', value: String(Math.max(1, Number(maxLoginAttempts) || 5)) },
        { key: 'lockout_minutes', value: String(Math.max(1, Number(lockoutMinutes) || 15)) },
        { key: 'backup_retention_days', value: String(Math.max(1, Number(backupRetentionDays) || 30)) },
        { key: 'audit_retention_days', value: String(Math.max(7, Number(auditRetentionDays) || 90)) },
      ],
      bi('تم تحديث سياسات الأمان والقفل التلقائي بنجاح', 'Security & auto-lock policies updated')
    );
  };

  const toggleRowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: '10px 12px',
    borderRadius: 10,
    backgroundColor: 'var(--bg-surface-soft)',
    border: '1px solid var(--border-light)',
  };

  const selectStyle: React.CSSProperties = {
    width: '100%',
    height: 40,
    padding: '0 12px',
    borderRadius: 9,
    border: '1px solid var(--border-input)',
    backgroundColor: 'var(--bg-input)',
    color: 'var(--text-main)',
    fontSize: 13.5,
  };

  return (
    <div className="resp-screen-root" style={{ display: 'flex', flexDirection: 'column', gap: 16, height: '100%' }}>
      {/* شريط التبويبات الـ 5 */}
      <div className="glass-card" style={{ display: 'flex', padding: 5, gap: 5, flexWrap: 'wrap' }}>
        {tabs.map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                sounds.playClick();
                setActiveSubTab(tab.id);
              }}
              style={{
                flex: 1,
                minWidth: 150,
                padding: '9px 12px',
                border: isActive ? '1px solid var(--border-accent)' : '1px solid transparent',
                borderRadius: 9,
                backgroundColor: isActive ? 'var(--color-primary-light)' : 'transparent',
                color: isActive ? 'var(--color-primary)' : 'var(--text-muted)',
                fontWeight: isActive ? 700 : 500,
                fontSize: 12.5,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
              }}
            >
              <GlassIcon icon={tab.icon} size="xs" variant={tab.variant} active={isActive} />
              <span>{language === 'en' ? tab.labelEn : tab.labelAr}</span>
            </button>
          );
        })}
      </div>

      {/* المحتوى */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {/* 1. الهوية واللوجو والمظهر */}
        {activeSubTab === 'identity' && (
          <div className="resp-split-2" style={{ display: 'grid', gridTemplateColumns: '1.25fr 0.75fr', gap: 16 }}>
            <form onSubmit={handleSaveIdentity}>
              <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <GlassIcon icon={Store} size="sm" variant="brand" />
                  <h3 style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                    {bi('هوية المتجر والشعار (اللوجو) وبيانات الترويسة', 'Store Identity, Logo & Header Details')}
                  </h3>
                </div>

                {/* رافع شعار المتجر */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 14,
                    padding: 14,
                    borderRadius: 12,
                    backgroundColor: 'var(--bg-surface-soft)',
                    border: '1px dashed var(--border-accent)',
                  }}
                >
                  <div
                    style={{
                      width: 70,
                      height: 70,
                      borderRadius: 14,
                      overflow: 'hidden',
                      border: '1px solid var(--border-light)',
                      backgroundColor: 'var(--bg-surface)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src={storeLogo || systematLogo}
                      alt={storeName || 'Logo'}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-main)' }}>
                      {bi('شعار المتجر (يظهر في القائمة وشاشة الدخول والفواتير)', 'Store Logo (Sidebar, Login & Receipts)')}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      {bi('النظام النشط:', 'Active System:')}{' '}
                      <strong style={{ color: 'var(--color-primary)' }}>
                        {language === 'en' ? businessConfig.labelEn : businessConfig.labelAr}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoUpload}
                        style={{ display: 'none' }}
                      />
                      <Button type="button" variant="secondary" size="sm" onClick={() => logoInputRef.current?.click()}>
                        <ImagePlus size={14} />
                        <span>{storeLogo ? bi('تغيير الشعار', 'Change Logo') : bi('رفع شعار جديد', 'Upload Logo')}</span>
                      </Button>
                      {storeLogo && (
                        <Button type="button" variant="danger" size="sm" onClick={() => setStoreLogo('')}>
                          <Trash2 size={14} />
                          <span>{bi('إزالة الشعار', 'Remove')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Input
                    label={bi('اسم المحل / الصيدلية (عربي) *', 'Store Name (Arabic) *')}
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    required
                  />
                  <Input
                    label={bi('اسم المحل بالإنجليزية (اختياري)', 'Store Name (English)')}
                    value={storeNameEn}
                    onChange={(e) => setStoreNameEn(e.target.value)}
                    dir="ltr"
                  />
                </div>

                <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Input
                    label={bi('رقم الهاتف الرئيسي', 'Main Phone')}
                    value={storePhone}
                    onChange={(e) => setStorePhone(e.target.value)}
                    dir="ltr"
                  />
                  <Input
                    label={bi('رقم الواتساب', 'WhatsApp Number')}
                    value={storeWhatsapp}
                    onChange={(e) => setStoreWhatsapp(e.target.value)}
                    dir="ltr"
                  />
                </div>

                <Input
                  label={bi('العنوان المطبوع بالفاتورة', 'Receipt Address')}
                  value={storeAddress}
                  onChange={(e) => setStoreAddress(e.target.value)}
                />

                <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Input
                    label={bi('رقم التسجيل الضريبي', 'Tax Registration No.')}
                    value={taxNumber}
                    onChange={(e) => setTaxNumber(e.target.value)}
                  />
                  <Input
                    label={bi('رقم السجل التجاري', 'Commercial Register No.')}
                    value={commercialRegister}
                    onChange={(e) => setCommercialRegister(e.target.value)}
                  />
                </div>

                <Button type="submit" variant="primary" isLoading={isSaving}>
                  <Save size={15} />
                  <span>{bi('حفظ الهوية والشعار وتطبيقهما فوراً', 'Save Identity & Logo Now')}</span>
                </Button>
              </div>
            </form>

            {/* بطاقة اللغة والمظهر */}
            <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, alignSelf: 'start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <GlassIcon icon={Globe} size="sm" variant="brand" />
                <h3 style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                  {bi('اللغة والمظهر', 'Language & Theme')}
                </h3>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  {bi('لغة الواجهة', 'Interface Language')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <Button type="button" variant={language === 'ar' ? 'primary' : 'secondary'} size="sm" onClick={() => setLanguage('ar')}>
                    العربية
                  </Button>
                  <Button type="button" variant={language === 'en' ? 'primary' : 'secondary'} size="sm" onClick={() => setLanguage('en')}>
                    English
                  </Button>
                </div>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  {bi('مظهر الألوان', 'Color Theme')}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <Button type="button" variant={theme === 'light' ? 'primary' : 'secondary'} size="sm" onClick={() => setTheme('light')}>
                    <Sun size={14} />
                    <span>{bi('فاتح', 'Light')}</span>
                  </Button>
                  <Button type="button" variant={theme === 'dark' ? 'primary' : 'secondary'} size="sm" onClick={() => setTheme('dark')}>
                    <Moon size={14} />
                    <span>{bi('داكن', 'Dark')}</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. البيع والعملة والضرائب */}
        {activeSubTab === 'pos' && (
          <form onSubmit={handleSavePos}>
            <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 820 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <GlassIcon icon={ShoppingCart} size="sm" variant="primary" />
                <h3 style={{ fontSize: 15.5, fontWeight: 700, margin: 0 }}>
                  {bi('إعدادات نقطة البيع والعملة والضرائب وصلاحيات الكاشير', 'POS, Currency, Tax & Cashier Limits')}
                </h3>
              </div>

              <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    {bi('عملة المتجر', 'Store Currency')}
                  </label>
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)} style={selectStyle}>
                    {CURRENCY_OPTIONS.map((c) => (
                      <option key={c.value} value={c.value}>{c.label}</option>
                    ))}
                  </select>
                </div>
                <Input
                  label={bi('الخانات العشرية (0 - 3)', 'Decimal Places (0-3)')}
                  type="number"
                  min={0}
                  max={3}
                  value={decimalPlaces}
                  onChange={(e) => setDecimalPlaces(e.target.value)}
                />
                <Input
                  label={bi('نسبة ضريبة القيمة المضافة %', 'VAT Tax Rate %')}
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                />
              </div>

              <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <Input
                  label={bi('الحد الأقصى لخصم الكاشير بدون مدير (%)', 'Max Cashier Discount (%)')}
                  type="number"
                  min={0}
                  max={100}
                  value={maxCashierDiscount}
                  onChange={(e) => setMaxCashierDiscount(e.target.value)}
                />
                <Input
                  label={bi('حد مصروف الكاشير الواحد (بالعملة المحلية)', 'Max Cashier Single Expense')}
                  type="number"
                  min={0}
                  value={maxCashierExpenseLimit}
                  onChange={(e) => setMaxCashierExpenseLimit(e.target.value)}
                />
              </div>

              <div style={toggleRowStyle}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{bi('السماح بالبيع عند نفاذ المخزون (Zero Stock)', 'Allow Zero-Stock Sales')}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {bi('عند الإيقاف يُمنع بيع أي صنف رصيده صفر في المخزن.', 'When disabled, prevents selling out-of-stock items.')}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={allowZeroStockSale === '1' || allowZeroStockSale === 'true'}
                  onChange={(e) => setAllowZeroStockSale(e.target.checked ? '1' : '0')}
                  style={{ width: 18, height: 18, accentColor: 'var(--color-primary)' }}
                />
              </div>

              <div style={toggleRowStyle}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{bi('زيادة الكمية تلقائياً عند تكرار مسح الباركود', 'Auto-increment Qty on Duplicate Barcode Scan')}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {bi('يدمج الصنف في نفس السطر بدلاً من إنشاء سطر جديد في السلة.', 'Increments quantity instead of creating duplicate cart lines.')}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={barcodeScanIncreaseQty === '1' || barcodeScanIncreaseQty === 'true'}
                  onChange={(e) => setBarcodeScanIncreaseQty(e.target.checked ? '1' : '0')}
                  style={{ width: 18, height: 18, accentColor: 'var(--color-primary)' }}
                />
              </div>

              <Button type="submit" variant="primary" isLoading={isSaving}>
                <Save size={15} />
                <span>{bi('حفظ إعدادات البيع والعملة', 'Save POS & Currency Settings')}</span>
              </Button>
            </div>
          </form>
        )}

        {/* 3. الطباعة والفواتير والباركود */}
        {activeSubTab === 'printing' && (
          <form onSubmit={handleSavePrinting}>
            <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 860 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <GlassIcon icon={Printer} size="sm" variant="gold" />
                  <h3 style={{ fontSize: 15.5, fontWeight: 700, margin: 0 }}>
                    {bi('إعدادات الطابعات الحرارية والفواتير والباركود', 'Thermal Printers, Receipts & Barcode Settings')}
                  </h3>
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={() => loadPrinters(true)}>
                  <RefreshCw size={14} />
                  <span>{bi('تحديث قائمة الطابعات', 'Refresh Printers')}</span>
                </Button>
              </div>

              <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    {bi('طابعة الفواتير الحرارية (Receipt Printer)', 'Receipt Thermal Printer')}
                  </label>
                  <select value={printerName} onChange={(e) => setPrinterName(e.target.value)} style={selectStyle}>
                    <option value="">{bi('الطابعة الافتراضية للنظام', 'System Default Printer')}</option>
                    {printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName || p.name} {p.statusText ? `(${p.statusText})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    {bi('طابعة ملصقات الباركود (Barcode Printer)', 'Barcode Label Printer')}
                  </label>
                  <select value={barcodePrinterName} onChange={(e) => setBarcodePrinterName(e.target.value)} style={selectStyle}>
                    <option value="">{bi('اختيار تلقائي لأقرب طابعة حرارية', 'Auto-detect Thermal Barcode Printer')}</option>
                    {printers.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.displayName || p.name} {p.statusText ? `(${p.statusText})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                    {bi('عرض ورق الإيصال الحراري', 'Thermal Paper Width')}
                  </label>
                  <select value={receiptWidthMm} onChange={(e) => setReceiptWidthMm(e.target.value)} style={selectStyle}>
                    <option value="80">80mm (الأكثر شيوعاً)</option>
                    <option value="58">58mm (صغير)</option>
                  </select>
                </div>

                <Input
                  label={bi('عدد النسخ المطبوعة تلقائياً (1 - 5)', 'Receipt Copies Count (1-5)')}
                  type="number"
                  min={1}
                  max={5}
                  value={receiptCopies}
                  onChange={(e) => setReceiptCopies(e.target.value)}
                />
              </div>

              <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div style={toggleRowStyle}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{bi('طباعة الفاتورة تلقائياً بعد البيع', 'Auto-print receipt after sale')}</span>
                  <input
                    type="checkbox"
                    checked={autoPrintReceipt === '1' || autoPrintReceipt === 'true'}
                    onChange={(e) => setAutoPrintReceipt(e.target.checked ? '1' : '0')}
                    style={{ width: 17, height: 17, accentColor: 'var(--color-primary)' }}
                  />
                </div>
                <div style={toggleRowStyle}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{bi('فتح درج النقدية تلقائياً عند البيع الكاش', 'Auto-open cash drawer on cash sale')}</span>
                  <input
                    type="checkbox"
                    checked={autoOpenDrawer === '1' || autoOpenDrawer === 'true'}
                    onChange={(e) => setAutoOpenDrawer(e.target.checked ? '1' : '0')}
                    style={{ width: 17, height: 17, accentColor: 'var(--color-primary)' }}
                  />
                </div>
                <div style={toggleRowStyle}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{bi('إظهار شعار المتجر في الإيصال', 'Show store logo on receipt')}</span>
                  <input
                    type="checkbox"
                    checked={receiptShowLogo === '1' || receiptShowLogo === 'true'}
                    onChange={(e) => setReceiptShowLogo(e.target.checked ? '1' : '0')}
                    style={{ width: 17, height: 17, accentColor: 'var(--color-primary)' }}
                  />
                </div>
                <div style={toggleRowStyle}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{bi('إظهار الرقم الضريبي في الإيصال', 'Show tax number on receipt')}</span>
                  <input
                    type="checkbox"
                    checked={receiptShowTaxNo === '1' || receiptShowTaxNo === 'true'}
                    onChange={(e) => setReceiptShowTaxNo(e.target.checked ? '1' : '0')}
                    style={{ width: 17, height: 17, accentColor: 'var(--color-primary)' }}
                  />
                </div>
              </div>

              <Input
                label={bi('عبارة ترحيب ترويسة الفاتورة', 'Receipt Header Greeting')}
                value={receiptHeader}
                onChange={(e) => setReceiptHeader(e.target.value)}
                placeholder={bi('أهلاً بكم في متجرنا', 'Welcome to our store')}
              />

              <Input
                label={bi('رسالة تذييل الفاتورة', 'Receipt Footer Message')}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                placeholder={bi('شكراً لزيارتكم ونسعد بخدمتكم دائماً', 'Thank you for visiting us')}
              />

              <Button type="submit" variant="primary" isLoading={isSaving}>
                <Save size={15} />
                <span>{bi('حفظ إعدادات الطباعة والفواتير', 'Save Printing Settings')}</span>
              </Button>
            </div>
          </form>
        )}

        {/* 4. المخزون والمرتجعات ونشاط المتجر */}
        {activeSubTab === 'inventory' && (
          <form onSubmit={handleSaveInventory}>
            <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 860 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <GlassIcon icon={Package} size="sm" variant="brand" />
                <h3 style={{ fontSize: 15.5, fontWeight: 700, margin: 0 }}>
                  {bi('إعدادات المخزون والمرتجعات وتخصيص نشاط المتجر', 'Inventory, Returns & Business Rules')}
                </h3>
              </div>

              <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <Input
                  label={bi('حد تنبيه انخفاض المخزون', 'Low Stock Threshold')}
                  type="number"
                  min={0}
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                />
                <Input
                  label={bi('نافذة الاسترجاع والاستبدال (أيام)', 'Return Window (Days)')}
                  type="number"
                  min={0}
                  value={returnWindowDays}
                  onChange={(e) => setReturnWindowDays(e.target.value)}
                />
                <Input
                  label={bi('فترة تصنيف المخزون الراكد (أيام)', 'Dead Stock Alert (Days)')}
                  type="number"
                  min={7}
                  value={deadStockDays}
                  onChange={(e) => setDeadStockDays(e.target.value)}
                />
              </div>

              <div style={toggleRowStyle}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>{bi('اشتراط موافقة مدير لتنفيذ المرتجع', 'Require Manager Approval for Returns')}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {bi('يطلب رمز تفويض المدير قبل رد أي مبلغ نقدي للعميل.', 'Requires manager override PIN before processing returns.')}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={requireManagerReturn === '1' || requireManagerReturn === 'true'}
                  onChange={(e) => setRequireManagerReturn(e.target.checked ? '1' : '0')}
                  style={{ width: 18, height: 18, accentColor: 'var(--color-primary)' }}
                />
              </div>

              {businessType === 'mobile_shop' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6, borderTop: '1px solid var(--border-light)' }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--color-primary)' }}>
                    {bi('إعدادات ورشة الصيانة والضمان (Mobix)', 'Repair Workshop & Warranty Settings (Mobix)')}
                  </div>
                  <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
                    <Input
                      label={bi('فترة الضمان الافتراضية (أيام)', 'Default Repair Warranty (Days)')}
                      type="number"
                      min={0}
                      value={warrantyDefaultDays}
                      onChange={(e) => setWarrantyDefaultDays(e.target.value)}
                    />
                    <Input
                      label={bi('ترويسة إيصال الصيانة', 'Repair Receipt Header')}
                      value={repairReceiptHeader}
                      onChange={(e) => setRepairReceiptHeader(e.target.value)}
                      placeholder={bi('مركز الصيانة المعتمد', 'Authorized Repair Workshop')}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                      {bi('شروط استلام وضمان الصيانة (سطر لكل شرط)', 'Repair Terms & Conditions (one per line)')}
                    </label>
                    <textarea
                      rows={3}
                      value={repairTerms}
                      onChange={(e) => setRepairTerms(e.target.value)}
                      placeholder={bi(
                        'المحل غير مسؤول عن الجهاز بعد مرور 30 يوماً من الإبلاغ بالجاهزية.\nيجب إبراز الإيصال عند الاستلام.',
                        'Store is not responsible after 30 days from completion notice.'
                      )}
                      style={{
                        width: '100%',
                        padding: 10,
                        borderRadius: 9,
                        border: '1px solid var(--border-input)',
                        backgroundColor: 'var(--bg-input)',
                        color: 'var(--text-main)',
                        fontFamily: 'inherit',
                        fontSize: 13,
                        resize: 'vertical',
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-light)' }}>
                  <Input
                    label={bi('مدة التنبيه المبكر لقرب انتهاء الصلاحية (أيام)', 'Early Expiry Alert Window (Days)')}
                    type="number"
                    min={7}
                    value={expiryAlertDays}
                    onChange={(e) => setExpiryAlertDays(e.target.value)}
                  />
                </div>
              )}

              <Button type="submit" variant="primary" isLoading={isSaving}>
                <Save size={15} />
                <span>{bi('حفظ إعدادات المخزون والنشاط', 'Save Inventory & Business Settings')}</span>
              </Button>
            </div>
          </form>
        )}

        {/* 5. الأمان والمستخدمون والنسخ والسحابة والتدقيق */}
        {activeSubTab === 'security' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                { id: 'policies' as const, labelAr: 'سياسات القفل والأمان', labelEn: 'Lock & Security Policies', icon: Lock },
                { id: 'users' as const, labelAr: 'المستخدمون والصلاحيات', labelEn: 'Users & Roles', icon: Users },
                { id: 'backup' as const, labelAr: 'النسخ الاحتياطي المحلي', labelEn: 'Local Backups', icon: HardDriveDownload },
                { id: 'cloud' as const, labelAr: 'السحابة وتبديل المتجر', labelEn: 'Cloud & Switch Store', icon: Cloud },
                { id: 'audit' as const, labelAr: 'سجل التدقيق والرقابة', labelEn: 'Audit Log', icon: ShieldCheck },
              ].map((sec) => {
                const Icon = sec.icon;
                const active = securitySection === sec.id;
                return (
                  <Button
                    key={sec.id}
                    type="button"
                    variant={active ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => {
                      sounds.playClick();
                      setSecuritySection(sec.id);
                    }}
                  >
                    <Icon size={14} />
                    <span>{language === 'en' ? sec.labelEn : sec.labelAr}</span>
                  </Button>
                );
              })}
            </div>

            {securitySection === 'policies' && (
              <form onSubmit={handleSaveSecurity}>
                <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 760 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <GlassIcon icon={Lock} size="sm" variant="gold" />
                    <h3 style={{ fontSize: 15.5, fontWeight: 700, margin: 0 }}>
                      {bi('سياسات القفل التلقائي ومحاولات الدخول والاحتفاظ بالنسخ', 'Auto-Lock, Login Attempts & Retention Policies')}
                    </h3>
                  </div>

                  <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <Input
                      label={bi('مهلة القفل التلقائي (دقائق — 0 لتعطيل القفل)', 'Auto-Lock Minutes (0 = Disabled)')}
                      type="number"
                      min={0}
                      value={autoLockMinutes}
                      onChange={(e) => setAutoLockMinutes(e.target.value)}
                      required
                    />
                    <Input
                      label={bi('أقصى محاولات دخول فاشلة قبل التجميد', 'Max Failed Login Attempts')}
                      type="number"
                      min={1}
                      value={maxLoginAttempts}
                      onChange={(e) => setMaxLoginAttempts(e.target.value)}
                      required
                    />
                    <Input
                      label={bi('مدة تجميد الحساب (دقائق)', 'Account Lockout Duration (Minutes)')}
                      type="number"
                      min={1}
                      value={lockoutMinutes}
                      onChange={(e) => setLockoutMinutes(e.target.value)}
                      required
                    />
                    <Input
                      label={bi('الاحتفاظ بالنسخ الاحتياطية (أيام)', 'Backup Retention (Days)')}
                      type="number"
                      min={1}
                      value={backupRetentionDays}
                      onChange={(e) => setBackupRetentionDays(e.target.value)}
                      required
                    />
                    <Input
                      label={bi('الاحتفاظ بسجل التدقيق (أيام)', 'Audit Log Retention (Days)')}
                      type="number"
                      min={7}
                      value={auditRetentionDays}
                      onChange={(e) => setAuditRetentionDays(e.target.value)}
                      required
                    />
                  </div>

                  <Button type="submit" variant="primary" isLoading={isSaving}>
                    <Save size={15} />
                    <span>{bi('حفظ سياسات الأمان', 'Save Security Policies')}</span>
                  </Button>
                </div>
              </form>
            )}

            {securitySection === 'users' && <UsersPage />}
            {securitySection === 'backup' && <BackupPage />}
            {securitySection === 'cloud' && <CloudSettingsPage />}
            {securitySection === 'audit' && <AuditLogPage />}
          </div>
        )}
      </div>
    </div>
  );
}

export default SettingsScreen;
