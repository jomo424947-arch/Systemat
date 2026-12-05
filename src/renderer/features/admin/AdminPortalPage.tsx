import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Cpu,
  Database,
  Download,
  Edit3,
  Eye,
  Globe,
  HardDrive,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Share2,
  Shield,
  ShieldCheck,
  Store,
  Sun,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AdminActivationCodeRecord,
  AdminOverviewPayload,
  AdminTenantRecord,
  LocalMachineOverview,
  SuperAdminSession,
  SupabaseAuthUserSummary,
} from '../../../shared/types/admin.types';
import { BusinessType } from '../../../shared/types/systemat.types';
import { useSystemat } from '../../lib/SystematContext';
import { useToast } from '../../components/common/ToastContext';
import { sounds } from '../../lib/sounds';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import systematLogo from '../../assets/systemat-logo.jpg';
import { superAdminApi } from './adminApi';
import { AdminLoginGate } from './AdminLoginGate';
import {
  CreateStoreModal,
  EditStoreModal,
  InspectTenantModal,
  ShareCredentialsModal,
} from './AdminModals';
import './admin.css';

type AdminSection =
  | 'overview'
  | 'tenants'
  | 'codes'
  | 'devices'
  | 'backups'
  | 'auth'
  | 'platform'
  | 'sync'
  | 'local';

interface AdminPortalPageProps {
  onExit: () => void;
}

export function AdminPortalPage({ onExit }: AdminPortalPageProps): React.ReactElement {
  const { language, toggleLanguage, isDark, toggleTheme, bi } = useSystemat();
  const { success: toastSuccess, error: toastError } = useToast();
  const isAr = language === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;

  const [session, setSession] = useState<SuperAdminSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeSection, setActiveSection] = useState<AdminSection>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  // Cloud Overview State
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [isLoadingOverview, setIsLoadingOverview] = useState(false);

  // Tenants filters & modals
  const [tenantSearch, setTenantSearch] = useState('');
  const [tenantSysFilter, setTenantSysFilter] = useState<string>('all');
  const [tenantStatusFilter, setTenantStatusFilter] = useState<string>('all');
  const [showArchivedTenants, setShowArchivedTenants] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<AdminTenantRecord | null>(null);
  const [inspectingTenant, setInspectingTenant] = useState<AdminTenantRecord | null>(null);
  const [shareState, setShareState] = useState<{ tenant: AdminTenantRecord; password: string | null } | null>(null);

  // Devices & Sync filters
  const [deviceSearch, setDeviceSearch] = useState('');
  const [syncTableFilter, setSyncTableFilter] = useState('all');

  // Auth Users & Super-Admins
  const [authUsers, setAuthUsers] = useState<SupabaseAuthUserSummary[]>([]);
  const [loadingAuthUsers, setLoadingAuthUsers] = useState(false);

  // Activation Codes Management
  const [activationCodes, setActivationCodes] = useState<AdminActivationCodeRecord[]>([]);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [creatingCodes, setCreatingCodes] = useState(false);
  const [codeCount, setCodeCount] = useState('1');
  const [codeBusinessType, setCodeBusinessType] = useState<string>('any');
  const [codeDurationDays, setCodeDurationDays] = useState('365');
  const [codeMaxDevices, setCodeMaxDevices] = useState('2');
  const [codePlanName, setCodePlanName] = useState('pro');
  const [codeNote, setCodeNote] = useState('');
  const [authSearch, setAuthSearch] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'super_admin' | 'support'>('super_admin');
  const [newAuthEmail, setNewAuthEmail] = useState('');
  const [newAuthPassword, setNewAuthPassword] = useState('');
  const [newAuthName, setNewAuthName] = useState('');

  // Platform Settings State
  const [polRegMode, setPolRegMode] = useState('auto_trial');
  const [polTrialDays, setPolTrialDays] = useState('14');
  const [polMaxDevices, setPolMaxDevices] = useState('2');
  const [polSystems, setPolSystems] = useState<string[]>(['mobile_shop', 'vet_pharmacy', 'general_retail']);
  const [polPlatformAr, setPolPlatformAr] = useState('سيستمات');
  const [polPlatformEn, setPolPlatformEn] = useState('Systemat');
  const [polSupportPhone, setPolSupportPhone] = useState('');
  const [polAnnouncement, setPolAnnouncement] = useState('');
  const [polMaintenance, setPolMaintenance] = useState(false);
  const [polMinVersion, setPolMinVersion] = useState('3.0.0');
  const [customKey, setCustomKey] = useState('');
  const [customValJson, setCustomValJson] = useState('');
  const [savingPlatform, setSavingPlatform] = useState(false);

  // Local Machine Control State
  const [localOverview, setLocalOverview] = useState<LocalMachineOverview | null>(null);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [localSettingKey, setLocalSettingKey] = useState('');
  const [localSettingVal, setLocalSettingVal] = useState('');
  const [localMaintenanceMsg, setLocalMaintenanceMsg] = useState<string | null>(null);

  // Electron-safe Secret Input Modal (بديل آمن لـ window.prompt غير المدعوم في Electron)
  const [secretPrompt, setSecretPrompt] = useState<{
    title: string;
    label: string;
    placeholder: string;
    minLength: number;
    pinOnly?: boolean;
    onSubmit: (value: string) => Promise<void>;
  } | null>(null);
  const [secretPromptValue, setSecretPromptValue] = useState('');
  const [secretPromptSaving, setSecretPromptSaving] = useState(false);

  // 1. Check active session on mount
  useEffect(() => {
    let mounted = true;
    superAdminApi
      .getSession()
      .then((res) => {
        if (mounted && res?.success && res.data?.authenticated) {
          setSession(res.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setCheckingSession(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const hydratePlatformPolicy = useCallback((rows: AdminOverviewPayload['platformSettings']) => {
    const map: Record<string, any> = {};
    rows.forEach((r) => {
      map[r.key] = r.value;
    });
    if (map.registration_mode) setPolRegMode(String(map.registration_mode).replace(/"/g, ''));
    if (map.default_trial_days !== undefined) setPolTrialDays(String(Number(map.default_trial_days) || 14));
    if (map.default_max_devices !== undefined) setPolMaxDevices(String(Number(map.default_max_devices) || 2));
    if (Array.isArray(map.available_systems)) setPolSystems(map.available_systems);
    if (map.platform_name && typeof map.platform_name === 'object') {
      if (map.platform_name.ar) setPolPlatformAr(String(map.platform_name.ar));
      if (map.platform_name.en) setPolPlatformEn(String(map.platform_name.en));
    }
    if (map.support_phone !== undefined) setPolSupportPhone(String(map.support_phone || ''));
    if (map.announcement_banner !== undefined) setPolAnnouncement(String(map.announcement_banner || ''));
    if (map.maintenance_mode !== undefined) setPolMaintenance(Boolean(map.maintenance_mode));
    if (map.min_app_version !== undefined) setPolMinVersion(String(map.min_app_version || '3.0.0'));
  }, []);

  const fetchOverview = useCallback(async () => {
    setIsLoadingOverview(true);
    try {
      const res = await superAdminApi.getOverview();
      if (!res.success || !res.data) {
        if (String(res.error || '').includes('UNAUTHORIZED')) {
          setSession(null);
          return;
        }
        throw new Error(res.error || 'تعذر جلب بيانات المنصة');
      }
      setOverview(res.data);
      hydratePlatformPolicy(res.data.platformSettings || []);
    } catch (err: any) {
      toastError(err?.message || bi('تعذر جلب البيانات', 'Failed to fetch data'));
    } finally {
      setIsLoadingOverview(false);
    }
  }, [hydratePlatformPolicy, toastError, bi]);

  const fetchAuthUsers = useCallback(async () => {
    setLoadingAuthUsers(true);
    try {
      const res = await superAdminApi.listAuthUsers();
      if (res.success && Array.isArray(res.data)) {
        setAuthUsers(res.data);
      } else if (res.error) {
        toastError(res.error);
      }
    } catch (err: any) {
      toastError(err?.message || 'Error');
    } finally {
      setLoadingAuthUsers(false);
    }
  }, [toastError]);

  const fetchActivationCodes = useCallback(async () => {
    setLoadingCodes(true);
    try {
      const res = await superAdminApi.listActivationCodes();
      if (res.success && Array.isArray(res.data)) {
        setActivationCodes(res.data);
      } else if (res.error) {
        toastError(res.error);
      }
    } catch (err: any) {
      toastError(err?.message || 'Error');
    } finally {
      setLoadingCodes(false);
    }
  }, [toastError]);

  const handleCreateActivationCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingCodes(true);
    try {
      const res = await superAdminApi.createActivationCodes({
        count: Math.min(25, Math.max(1, Number(codeCount) || 1)),
        business_type: codeBusinessType === 'any' ? null : (codeBusinessType as BusinessType),
        plan_name: codePlanName.trim() || 'pro',
        duration_days: Math.max(1, Number(codeDurationDays) || 365),
        max_devices: Math.max(1, Number(codeMaxDevices) || 2),
        note: codeNote.trim() || undefined,
      });
      if (!res.success || !res.data) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(
        bi(`تم توليد ${res.data.length} كود تفعيل بنجاح`, `Generated ${res.data.length} activation code(s)`)
      );
      setCodeNote('');
      await fetchActivationCodes();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    } finally {
      setCreatingCodes(false);
    }
  };

  const handleRevokeActivationCode = async (id: string, codeStr: string) => {
    if (!window.confirm(bi(`هل تريد إلغاء كود التفعيل ${codeStr}؟`, `Revoke activation code ${codeStr}?`))) {
      return;
    }
    try {
      const res = await superAdminApi.revokeActivationCode(id);
      if (!res.success) throw new Error(res.error || 'Failed');
      toastSuccess(bi('تم إلغاء كود التفعيل', 'Activation code revoked'));
      await fetchActivationCodes();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const fetchLocalOverview = useCallback(async () => {
    if (!superAdminApi.isDesktopMode()) return;
    setLoadingLocal(true);
    try {
      const res = await superAdminApi.getLocalOverview();
      if (res.success && res.data) {
        setLocalOverview(res.data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingLocal(false);
    }
  }, []);

  useEffect(() => {
    if (session?.authenticated) {
      fetchOverview();
      if (superAdminApi.isDesktopMode()) fetchLocalOverview();

      // تحديث تلقائي لحظي لبيانات لوحة السوبر أدمن كل 25 ثانية
      const iv = setInterval(() => {
        fetchOverview();
      }, 25000);
      return () => clearInterval(iv);
    }
  }, [session, fetchOverview, fetchLocalOverview]);

  useEffect(() => {
    if (session?.authenticated && activeSection === 'auth' && authUsers.length === 0) {
      fetchAuthUsers();
    }
    if (session?.authenticated && activeSection === 'codes' && activationCodes.length === 0) {
      fetchActivationCodes();
    }
    if (session?.authenticated && activeSection === 'local') {
      fetchLocalOverview();
    }
  }, [
    session,
    activeSection,
    authUsers.length,
    activationCodes.length,
    fetchAuthUsers,
    fetchActivationCodes,
    fetchLocalOverview,
  ]);

  // Derived data & maps
  const tenants = overview?.tenants || [];
  const archivedTenants = overview?.archivedTenants || [];
  const devices = overview?.devices || [];
  const backups = overview?.backups || [];
  const adminUsers = overview?.adminUsers || [];
  const syncEvents = overview?.recentSyncEvents || [];
  const platformSettings = overview?.platformSettings || [];

  const tenantMap = useMemo(() => {
    const m = new Map<string, AdminTenantRecord>();
    [...tenants, ...archivedTenants].forEach((t) => m.set(t.id, t));
    return m;
  }, [tenants, archivedTenants]);

  const stats = useMemo(() => {
    const mobile = tenants.filter((t) => t.business_type === 'mobile_shop').length;
    const vet = tenants.filter((t) => t.business_type === 'vet_pharmacy').length;
    const retail = tenants.filter((t) => t.business_type === 'general_retail').length;
    const active = tenants.filter((t) => t.subscription_status === 'active').length;
    const trial = tenants.filter((t) => t.subscription_status === 'trial').length;
    const pending = tenants.filter((t) => t.subscription_status === 'pending_approval').length;
    const suspended = tenants.filter(
      (t) => t.subscription_status === 'suspended' || t.subscription_status === 'expired'
    ).length;
    const activeDevices = devices.filter((d) => d.is_active !== false).length;
    const totalBackupBytes = backups.reduce((acc, b) => acc + (Number(b.size_bytes) || 0), 0);
    return { mobile, vet, retail, active, trial, pending, suspended, activeDevices, totalBackupBytes };
  }, [tenants, devices, backups]);

  const filteredTenants = useMemo(() => {
    const source = showArchivedTenants ? archivedTenants : tenants;
    const q = tenantSearch.trim().toLowerCase();
    return source.filter((t) => {
      if (tenantSysFilter !== 'all' && t.business_type !== tenantSysFilter) return false;
      if (!showArchivedTenants && tenantStatusFilter !== 'all' && t.subscription_status !== tenantStatusFilter)
        return false;
      if (q) {
        const hay = `${t.store_name} ${t.owner_name} ${t.owner_email} ${t.store_phone || ''} ${t.license_key || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [showArchivedTenants, archivedTenants, tenants, tenantSearch, tenantSysFilter, tenantStatusFilter]);

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    if (!q) return devices;
    return devices.filter((d) => {
      const store = tenantMap.get(d.tenant_id)?.store_name || '';
      return `${store} ${d.device_name || ''} ${d.machine_id} ${d.platform || ''}`.toLowerCase().includes(q);
    });
  }, [devices, deviceSearch, tenantMap]);

  const filteredSyncEvents = useMemo(() => {
    if (syncTableFilter === 'all') return syncEvents;
    return syncEvents.filter((ev) => ev.table_name === syncTableFilter);
  }, [syncEvents, syncTableFilter]);

  const filteredAuthUsers = useMemo(() => {
    const q = authSearch.trim().toLowerCase();
    if (!q) return authUsers;
    return authUsers.filter((u) => `${u.email} ${u.id}`.toLowerCase().includes(q));
  }, [authUsers, authSearch]);

  // Helpers
  const fmtDate = (iso?: string | null) => {
    if (!iso) return '---';
    try {
      return new Date(iso).toLocaleDateString(isAr ? 'ar-EG' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return iso;
    }
  };

  const fmtDateTime = (iso?: string | null) => {
    if (!iso) return '---';
    try {
      return new Date(iso).toLocaleString(isAr ? 'ar-EG' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const fmtBytes = (bytes: number) => {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const systemLabel = (type: BusinessType) => {
    if (type === 'vet_pharmacy') return bi('Vetra · صيدلية بيطرية', 'Vetra · Vet Pharmacy');
    if (type === 'general_retail') return bi('Retail · تجارة وتجزئة', 'Systemat Retail');
    return bi('Mobix · موبايلات وصيانة', 'Mobix · Mobile & Repairs');
  };

  const statusBadge = (status: string) => {
    const map: Record<string, { cls: string; ar: string; en: string }> = {
      active: { cls: 'badge-success', ar: 'نشط', en: 'Active' },
      trial: { cls: 'badge-primary', ar: 'تجريبي', en: 'Trial' },
      pending_approval: { cls: 'badge-warn', ar: 'بانتظار الموافقة', en: 'Pending' },
      suspended: { cls: 'badge-danger', ar: 'موقوف', en: 'Suspended' },
      expired: { cls: 'badge-danger', ar: 'منتهي', en: 'Expired' },
    };
    const item = map[status] || { cls: 'badge-neutral', ar: status, en: status };
    return <span className={`badge ${item.cls}`}>{isAr ? item.ar : item.en}</span>;
  };

  // Actions
  const handleLogout = async () => {
    await superAdminApi.logout();
    setSession(null);
    setOverview(null);
  };

  const handleQuickStatus = async (t: AdminTenantRecord, nextStatus: 'active' | 'suspended') => {
    try {
      const patch: any = { subscription_status: nextStatus };
      if (nextStatus === 'active') {
        const nextY = new Date();
        nextY.setFullYear(nextY.getFullYear() + 1);
        patch.subscription_ends_at = nextY.toISOString();
        patch.plan_name = t.plan_name === 'trial' ? 'pro' : t.plan_name || 'pro';
      }
      const res = await superAdminApi.updateTenant(t.id, patch);
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(
        nextStatus === 'suspended'
          ? bi(
              'تم حظر الحساب وإيقاف أجهزته — سيُحذف تلقائياً من جهاز العميل فور اتصاله بالإنترنت',
              'Account banned & devices revoked — local data will wipe immediately when online'
            )
          : bi('تم تفعيل الحساب وفك الحظر بنجاح', 'Account activated & unbanned')
      );
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleExtendYear = async (t: AdminTenantRecord) => {
    const base =
      t.subscription_ends_at && new Date(t.subscription_ends_at) > new Date()
        ? new Date(t.subscription_ends_at)
        : new Date();
    base.setFullYear(base.getFullYear() + 1);
    try {
      const res = await superAdminApi.updateTenant(t.id, {
        subscription_status: 'active',
        subscription_ends_at: base.toISOString(),
      });
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم تمديد الاشتراك سنة إضافية', 'Extended subscription by 1 year'));
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleDeleteTenant = async (t: AdminTenantRecord, hard = false) => {
    const msg = hard
      ? bi(`تحذير نهائي! سيتم حذف المتجر "${t.store_name}" وكافة بياناته السحابية نهائياً. هل أنت متأكد؟`, `PERMANENTLY delete "${t.store_name}" and ALL its cloud data?`)
      : bi(`هل تريد أرشفة وإيقاف المتجر "${t.store_name}"؟ (يمكنك استعادته لاحقاً)`, `Archive & suspend "${t.store_name}"?`);
    if (!window.confirm(msg)) return;
    try {
      const res = await superAdminApi.deleteTenant(t.id, hard);
      if (!res.success) throw new Error(res.error || 'Failed');
      toastSuccess(hard ? bi('تم الحذف النهائي', 'Permanently deleted') : bi('تمت أرشفة المتجر', 'Store archived'));
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleRestoreTenant = async (t: AdminTenantRecord) => {
    try {
      const res = await superAdminApi.restoreTenant(t.id);
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi(`تمت استعادة المتجر "${t.store_name}" بنجاح`, `Restored "${t.store_name}"`));
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleApproveAllPending = async () => {
    if (!window.confirm(bi(`هل تريد تفعيل جميع المتاجر المعلقة (${stats.pending}) لمدة سنة؟`, `Approve all ${stats.pending} pending stores for 1 year?`))) return;
    try {
      const res = await superAdminApi.approveAllPending();
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi(`تم تفعيل ${res.data?.count ?? 0} متجر بنجاح`, `Approved ${res.data?.count ?? 0} stores`));
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleExportTenantsCsv = () => {
    const headers = ['Store Name', 'Owner', 'Email', 'Phone', 'System', 'Status', 'Plan', 'License Key', 'Max Devices', 'Expires At'];
    const rows = filteredTenants.map((t) => [
      t.store_name,
      t.owner_name,
      t.owner_email,
      t.store_phone || '',
      t.business_type,
      t.subscription_status,
      t.plan_name,
      t.license_key || '',
      String(t.max_devices || 2),
      t.subscription_ends_at || t.trial_ends_at || '',
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `systemat-tenants-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toastSuccess(bi('تم تصدير جدول المتاجر بصيغة CSV', 'Exported tenants CSV'));
  };

  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlatform(true);
    try {
      const entries = [
        { key: 'registration_mode', value: polRegMode },
        { key: 'default_trial_days', value: Math.max(1, Number(polTrialDays) || 14) },
        { key: 'default_max_devices', value: Math.max(1, Number(polMaxDevices) || 2) },
        { key: 'available_systems', value: polSystems },
        { key: 'platform_name', value: { ar: polPlatformAr.trim() || 'سيستمات', en: polPlatformEn.trim() || 'Systemat' } },
        { key: 'support_phone', value: polSupportPhone.trim() },
        { key: 'announcement_banner', value: polAnnouncement.trim() },
        { key: 'maintenance_mode', value: polMaintenance },
        { key: 'min_app_version', value: polMinVersion.trim() || '3.0.0' },
      ];
      const res = await superAdminApi.upsertPlatformSettings(entries);
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم حفظ كافة سياسات وإعدادات المنصة بنجاح', 'All platform policies saved'));
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    } finally {
      setSavingPlatform(false);
    }
  };

  const handleAddCustomSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customKey.trim()) return;
    let parsed: unknown = customValJson;
    try {
      parsed = JSON.parse(customValJson);
    } catch {
      parsed = customValJson;
    }
    try {
      const res = await superAdminApi.upsertPlatformSettings([{ key: customKey.trim(), value: parsed }]);
      if (!res.success) throw new Error(res.error || 'Failed');
      toastSuccess(bi('تم حفظ المفتاح المخصص', 'Custom setting saved'));
      setCustomKey('');
      setCustomValJson('');
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleAddAdminUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminEmail.trim()) return;
    try {
      const res = await superAdminApi.addAdminUser(newAdminEmail.trim(), newAdminRole);
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi('تمت إضافة المسؤول لقائمة Super-Admins', 'Admin user added'));
      setNewAdminEmail('');
      await fetchOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleCreateAuthUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAuthEmail.trim() || !newAuthPassword.trim()) return;
    try {
      const res = await superAdminApi.createAuthUser({
        email: newAuthEmail.trim(),
        password: newAuthPassword.trim(),
        fullName: newAuthName.trim() || undefined,
      });
      if (!res.success) throw new Error(res.error || 'Failed');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم إنشاء حساب Supabase Auth بنجاح', 'Supabase Auth user created'));
      setNewAuthEmail('');
      setNewAuthPassword('');
      setNewAuthName('');
      await fetchAuthUsers();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleLocalMaint = async (action: 'backup' | 'integrity' | 'sync_now' | 'sync_full_pull') => {
    setLocalMaintenanceMsg(null);
    try {
      const res = await superAdminApi.runLocalMaintenance(action);
      if (!res.success || !res.data) throw new Error(res.error || 'Failed');
      setLocalMaintenanceMsg(res.data.message);
      sounds.playSaleSuccess();
      toastSuccess(res.data.message);
      await fetchLocalOverview();
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  // Gate while checking session or unauthenticated
  if (checkingSession) {
    return (
      <div className="sa-login-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <RefreshCw size={24} color="var(--color-primary)" style={{ animation: 'spin 1s linear infinite' }} />
      </div>
    );
  }

  if (!session?.authenticated) {
    return <AdminLoginGate onAuthenticated={(s) => setSession(s)} onExit={onExit} />;
  }

  const navItems: Array<{
    id: AdminSection;
    labelAr: string;
    labelEn: string;
    icon: typeof LayoutDashboard;
    badge?: number;
    badgeWarn?: boolean;
  }> = [
    { id: 'overview', labelAr: 'نظرة عامة وتحليلات', labelEn: 'Overview & Health', icon: LayoutDashboard },
    { id: 'tenants', labelAr: 'المتاجر والاشتراكات', labelEn: 'Stores & Plans', icon: Store, badge: tenants.length, badgeWarn: stats.pending > 0 },
    { id: 'codes', labelAr: 'أكواد التفعيل', labelEn: 'Activation Codes', icon: KeyRound, badge: activationCodes.filter((c) => c.status === 'unused').length || undefined },
    { id: 'devices', labelAr: 'الأجهزة والترخيص', labelEn: 'Bound Devices', icon: Laptop, badge: stats.activeDevices },
    { id: 'backups', labelAr: 'النسخ السحابية', labelEn: 'Cloud Backups', icon: Archive, badge: backups.length },
    { id: 'auth', labelAr: 'الحسابات والمسؤولون', labelEn: 'Auth & Super-Admins', icon: Users, badge: adminUsers.length },
    { id: 'platform', labelAr: 'سياسات وإعدادات المنصة', labelEn: 'Platform Policies', icon: Settings2 },
    { id: 'sync', labelAr: 'مراقبة المزامنة', labelEn: 'Sync Events Monitor', icon: Activity, badge: syncEvents.length },
    { id: 'local', labelAr: 'التحكم بالنظام المحلي', labelEn: 'Local Machine & DB', icon: Cpu },
  ];

  const activeNavMeta = navItems.find((n) => n.id === activeSection) || navItems[0];

  return (
    <div className="sa-root">
      {/* Mobile Drawer Backdrop */}
      <div
        className={`sa-drawer-backdrop ${mobileDrawerOpen ? 'open' : ''}`}
        onClick={() => setMobileDrawerOpen(false)}
      />

      {/* Sidebar */}
      <aside className={`sa-sidebar ${mobileDrawerOpen ? 'open' : ''}`}>
        <div className="sa-sidebar-head">
          <div className="sa-brand">
            <img src={systematLogo} alt="Systemat" />
            <div style={{ minWidth: 0 }}>
              <h1>{bi('سيستمات أدمن', 'Systemat Admin')}</h1>
              <span>{bi('التحكم الكامل بالمنصة', 'Master Control Center')}</span>
            </div>
          </div>
          <button
            type="button"
            className="sa-mobile-menu-btn"
            style={{ width: 34, height: 34 }}
            onClick={() => setMobileDrawerOpen(false)}
            aria-label={bi('إغلاق القائمة', 'Close menu')}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="sa-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`sa-nav-btn ${active ? 'active' : ''}`}
                onClick={() => {
                  sounds.playClick();
                  setActiveSection(item.id);
                  setMobileDrawerOpen(false);
                }}
              >
                <Icon size={17} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {isAr ? item.labelAr : item.labelEn}
                </span>
                {item.badge !== undefined && (
                  <span className={`sa-nav-badge ${item.badgeWarn ? 'warn' : ''}`}>{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sa-sidebar-foot">
          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} color="var(--color-primary)" />
            <span className="font-mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {session.email}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button type="button" variant="secondary" size="sm" onClick={onExit} style={{ flex: 1 }}>
              <BackIcon size={14} />
              <span>{bi('البرنامج', 'App')}</span>
            </Button>
            <Button type="button" variant="danger-outline" size="sm" onClick={handleLogout} title={bi('تسجيل الخروج', 'Sign Out')}>
              <LogOut size={14} />
            </Button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="sa-main">
        <header className="sa-topbar">
          <div className="sa-topbar-left">
            <button
              type="button"
              className="sa-mobile-menu-btn"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={bi('القائمة', 'Menu')}
            >
              <Menu size={18} />
            </button>
            <div>
              <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                {isAr ? activeNavMeta.labelAr : activeNavMeta.labelEn}
              </h2>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                {overview?.cloudReachable ? (
                  <>
                    <Cloud size={12} color="var(--color-success-text)" />
                    <span style={{ color: 'var(--color-success-text)', fontWeight: 600 }}>
                      {bi('متصل بالسحابة', 'Cloud Connected')}
                      {overview.cloudLatencyMs !== null ? ` (${overview.cloudLatencyMs}ms)` : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <CloudOff size={12} color="var(--color-danger-text)" />
                    <span>{bi('السحابة غير متاحة', 'Cloud Offline')}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="sa-topbar-actions">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setIsCreateModalOpen(true)}
            >
              <Plus size={14} />
              <span>{bi('متجر جديد', 'New Store')}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={isLoadingOverview}
              onClick={fetchOverview}
            >
              <RefreshCw size={14} />
              <span>{bi('تحديث', 'Refresh')}</span>
            </Button>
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
              <span>{isAr ? 'EN' : 'عربي'}</span>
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

        <main className="sa-content">
          {/* ============================================================== */}
          {/* TAB 1: OVERVIEW & ANALYTICS                                    */}
          {/* ============================================================== */}
          {activeSection === 'overview' && (
            <>
              {stats.pending > 0 && (
                <div
                  className="sa-card"
                  style={{
                    backgroundColor: 'var(--badge-warn-bg)',
                    borderColor: 'rgba(217, 119, 6, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, color: 'var(--badge-warn-text)', fontSize: 14 }}>
                      {bi(
                        `يوجد ${stats.pending} متجر بانتظار موافقة الإدارة للتفعيل`,
                        `${stats.pending} store(s) awaiting admin approval`
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {bi('يمكنك مراجعتهم أو تفعيلهم جميعاً بنقرة واحدة لمدة سنة.', 'Review them in Stores tab or approve all at once for 1 year.')}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button type="button" variant="primary" size="sm" onClick={handleApproveAllPending}>
                      <CheckCircle2 size={14} />
                      <span>{bi('تفعيل الكل فوراً', 'Approve All Now')}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setTenantStatusFilter('pending_approval');
                        setActiveSection('tenants');
                      }}
                    >
                      {bi('مراجعة القائمة', 'Review List')}
                    </Button>
                  </div>
                </div>
              )}

              <div className="sa-kpi-grid">
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('إجمالي المتاجر النشطة', 'Registered Stores')}</span>
                  <span className="sa-kpi-val">{tenants.length}</span>
                  <span className="sa-kpi-sub">
                    {bi(`المؤرشفة: ${archivedTenants.length}`, `Archived: ${archivedTenants.length}`)}
                  </span>
                </div>
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('الاشتراكات النشطة والتجريبية', 'Active & Trial')}</span>
                  <span className="sa-kpi-val" style={{ color: 'var(--color-primary)' }}>
                    {stats.active + stats.trial}
                  </span>
                  <span className="sa-kpi-sub">
                    {bi(`نشط: ${stats.active} · تجريبي: ${stats.trial}`, `Active: ${stats.active} · Trial: ${stats.trial}`)}
                  </span>
                </div>
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('الأجهزة المرتبطة النشطة', 'Active Bound Devices')}</span>
                  <span className="sa-kpi-val">{stats.activeDevices}</span>
                  <span className="sa-kpi-sub">
                    {bi(`من إجمالي ${devices.length} جهاز مسجل`, `Out of ${devices.length} total devices`)}
                  </span>
                </div>
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('النسخ السحابية المشفرة', 'Cloud Backups')}</span>
                  <span className="sa-kpi-val">{backups.length}</span>
                  <span className="sa-kpi-sub">{fmtBytes(stats.totalBackupBytes)}</span>
                </div>
              </div>

              <div className="sa-grid-2">
                {/* Systems distribution */}
                <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                    {bi('توزيع المتاجر حسب نوع النظام', 'Distribution by Business System')}
                  </h3>
                  {[
                    { label: bi('Mobix — موبايلات وصيانة', 'Mobix — Mobile & Repairs'), count: stats.mobile },
                    { label: bi('Vetra — صيدليات بيطرية', 'Vetra — Veterinary Pharmacy'), count: stats.vet },
                    { label: bi('Systemat Retail — تجارة وتجزئة', 'Systemat Retail — General Retail'), count: stats.retail },
                  ].map((row) => {
                    const pct = tenants.length ? Math.round((row.count / tenants.length) * 100) : 0;
                    return (
                      <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                          <span style={{ fontWeight: 600 }}>{row.label}</span>
                          <strong className="font-mono">{row.count} ({pct}%)</strong>
                        </div>
                        <div className="sa-bar-track">
                          <div className="sa-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Subscription Health */}
                <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                    {bi('صحة الاشتراكات والتراخيص', 'Subscription Health')}
                  </h3>
                  {[
                    { label: bi('نشط ومفعّل (Active)', 'Active'), count: stats.active, color: 'var(--color-primary)' },
                    { label: bi('فترة تجريبية (Trial)', 'Trial'), count: stats.trial, color: 'var(--color-info-text)' },
                    { label: bi('بانتظار الموافقة (Pending)', 'Pending Approval'), count: stats.pending, color: 'var(--color-warning)' },
                    { label: bi('موقوف / منتهي (Suspended/Expired)', 'Suspended / Expired'), count: stats.suspended, color: 'var(--color-danger)' },
                  ].map((row) => {
                    const pct = tenants.length ? Math.round((row.count / tenants.length) * 100) : 0;
                    return (
                      <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                          <span style={{ fontWeight: 600 }}>{row.label}</span>
                          <strong className="font-mono">{row.count} ({pct}%)</strong>
                        </div>
                        <div className="sa-bar-track">
                          <div className="sa-bar-fill" style={{ width: `${pct}%`, backgroundColor: row.color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Latest Sync Events & Stores */}
              <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="sa-toolbar">
                  <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                    {bi('أحدث المتاجر المسجلة', 'Recently Registered Stores')}
                  </h3>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setActiveSection('tenants')}>
                    {bi('عرض كل المتاجر', 'View All Stores')}
                  </Button>
                </div>
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>{bi('المتجر', 'Store')}</th>
                        <th>{bi('النظام', 'System')}</th>
                        <th>{bi('الحالة', 'Status')}</th>
                        <th>{bi('آخر مزامنة', 'Last Sync')}</th>
                        <th>{bi('تحكم', 'Control')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tenants.slice(0, 6).map((t) => (
                        <tr key={t.id}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{t.store_name}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t.owner_email}</div>
                          </td>
                          <td><span className="badge badge-neutral">{systemLabel(t.business_type)}</span></td>
                          <td>{statusBadge(t.subscription_status)}</td>
                          <td style={{ fontSize: 12 }}>{fmtDateTime(t.last_sync_at)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <Button type="button" size="sm" variant="secondary" onClick={() => setEditingTenant(t)}>
                                <Edit3 size={13} />
                              </Button>
                              <Button type="button" size="sm" variant="secondary" onClick={() => setInspectingTenant(t)}>
                                <Eye size={13} />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ============================================================== */}
          {/* TAB 2: TENANTS & SUBSCRIPTIONS FULL MANAGEMENT                 */}
          {/* ============================================================== */}
          {activeSection === 'tenants' && (
            <>
              <div className="sa-card sa-toolbar">
                <div className="sa-toolbar-group">
                  <input
                    type="text"
                    className="sa-input"
                    style={{ flex: 1, minWidth: 210 }}
                    value={tenantSearch}
                    onChange={(e) => setTenantSearch(e.target.value)}
                    placeholder={bi('بحث بالاسم، المالك، البريد، الهاتف، أو كود SYS...', 'Search store, owner, email, phone, or SYS key...')}
                  />
                  <select className="sa-select" value={tenantSysFilter} onChange={(e) => setTenantSysFilter(e.target.value)}>
                    <option value="all">{bi('كل الأنظمة', 'All Systems')}</option>
                    <option value="mobile_shop">Mobix — {bi('موبايلات', 'Mobile')}</option>
                    <option value="vet_pharmacy">Vetra — {bi('بيطرية', 'Vet Pharmacy')}</option>
                    <option value="general_retail">Retail — {bi('تجزئة', 'Retail')}</option>
                  </select>
                  {!showArchivedTenants && (
                    <select className="sa-select" value={tenantStatusFilter} onChange={(e) => setTenantStatusFilter(e.target.value)}>
                      <option value="all">{bi('كل الحالات', 'All Statuses')}</option>
                      <option value="active">{bi('نشط', 'Active')}</option>
                      <option value="trial">{bi('تجريبي', 'Trial')}</option>
                      <option value="pending_approval">{bi('بانتظار الموافقة', 'Pending')}</option>
                      <option value="suspended">{bi('موقوف', 'Suspended')}</option>
                      <option value="expired">{bi('منتهي', 'Expired')}</option>
                    </select>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    variant={showArchivedTenants ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setShowArchivedTenants((v) => !v)}
                  >
                    <Archive size={14} />
                    <span>
                      {showArchivedTenants
                        ? bi(`النشطة (${tenants.length})`, `Active (${tenants.length})`)
                        : bi(`الأرشيف (${archivedTenants.length})`, `Archived (${archivedTenants.length})`)}
                    </span>
                  </Button>
                  <Button type="button" variant="secondary" size="sm" onClick={handleExportTenantsCsv}>
                    <Download size={14} />
                    <span>CSV</span>
                  </Button>
                  <Button type="button" variant="primary" size="sm" onClick={() => setIsCreateModalOpen(true)}>
                    <Plus size={14} />
                    <span>{bi('تسجيل متجر', 'Add Store')}</span>
                  </Button>
                </div>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>{bi('المتجر والمالك', 'Store & Owner')}</th>
                      <th>{bi('النظام والوحدات', 'System & Modules')}</th>
                      <th>{bi('الحساب والترخيص', 'Account & License')}</th>
                      <th>{bi('الأجهزة', 'Devices')}</th>
                      <th>{bi('المزامنة والنسخ', 'Sync & Backups')}</th>
                      <th>{bi('الاشتراك', 'Subscription')}</th>
                      <th>{bi('إجراءات التحكم الكامل', 'Full Controls')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTenants.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                          {bi('لا توجد متاجر مطابقة للفلتر الحالي', 'No stores match the current filter')}
                        </td>
                      </tr>
                    ) : (
                      filteredTenants.map((t) => {
                        const tDevs = devices.filter((d) => d.tenant_id === t.id && d.is_active !== false);
                        const tBaks = backups.filter((b) => b.tenant_id === t.id);
                        return (
                          <tr key={t.id}>
                            <td>
                              <div style={{ fontWeight: 800 }}>{t.store_name}</div>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t.owner_name}</div>
                              {t.store_phone && (
                                <div className="font-mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                  {t.store_phone}
                                </div>
                              )}
                            </td>
                            <td>
                              <span className="badge badge-primary">{systemLabel(t.business_type)}</span>
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                                {bi(`${t.enabled_modules?.length || 0} وحدة مفعّلة`, `${t.enabled_modules?.length || 0} modules`)}
                              </div>
                            </td>
                            <td>
                              <div className="font-mono" style={{ fontSize: 12 }}>{t.owner_email}</div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (t.license_key) {
                                    navigator.clipboard.writeText(t.license_key);
                                    toastSuccess(bi('تم نسخ كود الترخيص', 'License key copied'));
                                  }
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  marginTop: 2,
                                  cursor: 'pointer',
                                  color: 'var(--color-primary)',
                                  fontWeight: 700,
                                  fontSize: 11.5,
                                  fontFamily: 'var(--font-mono)',
                                }}
                              >
                                {t.license_key || '---'}
                              </button>
                            </td>
                            <td>
                              <div className="font-mono" style={{ fontWeight: 700 }}>
                                {tDevs.length} / {t.max_devices || 2}
                              </div>
                              {tDevs.length > 0 && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  style={{ marginTop: 4 }}
                                  onClick={async () => {
                                    if (!window.confirm(bi('فك ربط كافة أجهزة هذا المتجر؟', 'Unbind all devices for this store?'))) return;
                                    const r = await superAdminApi.unbindDevices(t.id);
                                    if (r.success) {
                                      toastSuccess(bi('تم فك ربط الأجهزة', 'Devices unbound'));
                                      fetchOverview();
                                    }
                                  }}
                                >
                                  {bi('فك الربط', 'Unbind')}
                                </Button>
                              )}
                            </td>
                            <td>
                              <div style={{ fontSize: 12 }}>{t.last_sync_at ? fmtDateTime(t.last_sync_at) : bi('لم يزامن', 'Never')}</div>
                              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {bi('نسخ:', 'Backups:')} <strong>{tBaks.length}</strong>
                              </div>
                            </td>
                            <td>
                              {statusBadge(t.subscription_status)}
                              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                                {fmtDate(t.subscription_ends_at || t.trial_ends_at)}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                                {!showArchivedTenants ? (
                                  <>
                                    <Button type="button" size="sm" variant="secondary" title={bi('تعديل كامل', 'Full Edit')} onClick={() => setEditingTenant(t)}>
                                      <Edit3 size={13} />
                                      <span>{bi('تحكم', 'Edit')}</span>
                                    </Button>
                                    <Button type="button" size="sm" variant="secondary" title={bi('فحص البيانات السحابية', 'Inspect Cloud Data')} onClick={() => setInspectingTenant(t)}>
                                      <Eye size={13} />
                                    </Button>
                                    {t.subscription_status !== 'active' ? (
                                      <Button type="button" size="sm" variant="primary" onClick={() => handleQuickStatus(t, 'active')}>
                                        {bi('تفعيل', 'Activate')}
                                      </Button>
                                    ) : (
                                      <Button type="button" size="sm" variant="danger-outline" onClick={() => handleQuickStatus(t, 'suspended')}>
                                        {bi('إيقاف', 'Suspend')}
                                      </Button>
                                    )}
                                    <Button type="button" size="sm" variant="secondary" onClick={() => handleExtendYear(t)}>
                                      +1Y
                                    </Button>
                                    <Button type="button" size="sm" variant="secondary" title={bi('مشاركة البيانات', 'Share Credentials')} onClick={() => setShareState({ tenant: t, password: null })}>
                                      <Share2 size={13} />
                                    </Button>
                                    <Button type="button" size="sm" variant="danger-outline" title={bi('أرشفة', 'Archive')} onClick={() => handleDeleteTenant(t, false)}>
                                      <Trash2 size={13} />
                                    </Button>
                                  </>
                                ) : (
                                  <>
                                    <Button type="button" size="sm" variant="primary" onClick={() => handleRestoreTenant(t)}>
                                      <RotateCcw size={13} />
                                      <span>{bi('استعادة', 'Restore')}</span>
                                    </Button>
                                    <Button type="button" size="sm" variant="danger" onClick={() => handleDeleteTenant(t, true)}>
                                      <Trash2 size={13} />
                                      <span>{bi('حذف نهائي', 'Hard Delete')}</span>
                                    </Button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ============================================================== */}
          {/* TAB 3: BOUND DEVICES & HARDWARE CONTROL                        */}
          {/* ============================================================== */}
          {activeSection === 'devices' && (
            <>
              <div className="sa-card sa-toolbar">
                <input
                  type="text"
                  className="sa-input"
                  style={{ flex: 1, minWidth: 220 }}
                  value={deviceSearch}
                  onChange={(e) => setDeviceSearch(e.target.value)}
                  placeholder={bi('بحث باسم المتجر، اسم الجهاز، أو Machine ID...', 'Search store, device name, or Machine ID...')}
                />
                <span className="badge badge-primary">
                  {bi(`النشطة: ${stats.activeDevices} / ${devices.length}`, `Active: ${stats.activeDevices} / ${devices.length}`)}
                </span>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>{bi('المتجر', 'Store')}</th>
                      <th>{bi('اسم الجهاز', 'Device Name')}</th>
                      <th>Machine ID</th>
                      <th>{bi('النظام والإصدار', 'Platform / Ver')}</th>
                      <th>{bi('آخر اتصال', 'Last Seen')}</th>
                      <th>{bi('الحالة', 'Status')}</th>
                      <th>{bi('إجراءات', 'Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDevices.length === 0 ? (
                      <tr><td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>{bi('لا توجد أجهزة مسجلة', 'No bound devices')}</td></tr>
                    ) : (
                      filteredDevices.map((d) => {
                        const store = tenantMap.get(d.tenant_id);
                        return (
                          <tr key={d.id}>
                            <td style={{ fontWeight: 700 }}>{store?.store_name || d.tenant_id.slice(0, 8)}</td>
                            <td>{d.device_name || 'Desktop PC'}</td>
                            <td className="font-mono" style={{ fontSize: 12 }}>{d.machine_id}</td>
                            <td style={{ fontSize: 12 }}>{`${d.platform || 'win32'} · ${d.app_version || '3.0'}`}</td>
                            <td style={{ fontSize: 12 }}>{fmtDateTime(d.last_seen_at)}</td>
                            <td>
                              {d.is_active ? (
                                <span className="badge badge-success">{bi('مصرّح له', 'Active')}</span>
                              ) : (
                                <span className="badge badge-danger">{bi('محظور', 'Blocked')}</span>
                              )}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={d.is_active ? 'danger-outline' : 'primary'}
                                  onClick={async () => {
                                    const r = await superAdminApi.toggleDevice(d.id, !d.is_active);
                                    if (r.success) {
                                      toastSuccess(bi('تم تحديث حالة الجهاز', 'Device updated'));
                                      fetchOverview();
                                    }
                                  }}
                                >
                                  {d.is_active ? <Lock size={13} /> : <Unlock size={13} />}
                                  <span>{d.is_active ? bi('حظر', 'Block') : bi('تفعيل', 'Allow')}</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={async () => {
                                    if (!window.confirm(bi('إزالة هذا الجهاز نهائياً؟', 'Unbind this device?'))) return;
                                    const r = await superAdminApi.unbindDevices(d.tenant_id, d.id);
                                    if (r.success) {
                                      toastSuccess(bi('تمت إزالة الجهاز', 'Device removed'));
                                      fetchOverview();
                                    }
                                  }}
                                >
                                  <Trash2 size={13} />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ============================================================== */}
          {/* TAB 4: CLOUD BACKUPS CONTROL                                   */}
          {/* ============================================================== */}
          {activeSection === 'backups' && (
            <>
              <div className="sa-kpi-grid">
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('إجمالي النسخ السحابية', 'Total Cloud Backups')}</span>
                  <span className="sa-kpi-val">{backups.length}</span>
                </div>
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('المساحة المستهلكة', 'Total Storage Used')}</span>
                  <span className="sa-kpi-val">{fmtBytes(stats.totalBackupBytes)}</span>
                </div>
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('المتاجر التي لها نسخ', 'Stores With Backups')}</span>
                  <span className="sa-kpi-val">{new Set(backups.map((b) => b.tenant_id)).size}</span>
                </div>
                <div className="sa-kpi-card">
                  <span className="sa-kpi-label">{bi('تشفير التخزين', 'Encryption')}</span>
                  <span className="sa-kpi-val" style={{ fontSize: 16, color: 'var(--color-primary)' }}>AES-256-GCM</span>
                </div>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>{bi('المتجر', 'Store')}</th>
                      <th>{bi('مسار التخزين', 'Storage Path')}</th>
                      <th>{bi('الجهاز', 'Machine')}</th>
                      <th>{bi('الحجم', 'Size')}</th>
                      <th>{bi('تاريخ الرفع', 'Uploaded At')}</th>
                      <th>{bi('حذف', 'Delete')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backups.length === 0 ? (
                      <tr><td colSpan={6} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>{bi('لا توجد نسخ سحابية مرفوعة بعد', 'No cloud backups yet')}</td></tr>
                    ) : (
                      backups.map((b) => (
                        <tr key={b.id}>
                          <td style={{ fontWeight: 700 }}>{tenantMap.get(b.tenant_id)?.store_name || b.tenant_id.slice(0, 8)}</td>
                          <td className="font-mono" style={{ fontSize: 11.5 }}>{b.storage_path}</td>
                          <td className="font-mono" style={{ fontSize: 11.5 }}>{b.machine_id || '---'}</td>
                          <td className="font-mono">{fmtBytes(b.size_bytes)}</td>
                          <td style={{ fontSize: 12 }}>{fmtDateTime(b.created_at)}</td>
                          <td>
                            <Button
                              type="button"
                              size="sm"
                              variant="danger-outline"
                              onClick={async () => {
                                if (!window.confirm(bi('حذف هذه النسخة السحابية؟', 'Delete this cloud backup?'))) return;
                                const r = await superAdminApi.deleteCloudBackup(b.id, b.storage_path);
                                if (r.success) {
                                  toastSuccess(bi('تم حذف النسخة السحابية', 'Backup deleted'));
                                  fetchOverview();
                                } else {
                                  toastError(r.error || 'Error');
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ============================================================== */}
          {/* TAB 5: SUPABASE AUTH USERS & SUPER-ADMINS                      */}
          {/* ============================================================== */}
          {activeSection === 'auth' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Super-Admins Whitelist */}
              <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Shield size={16} color="var(--color-primary)" />
                  <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>
                    {bi('قائمة مسؤولي المنصة المعتمدين (public.admin_users)', 'Platform Super-Admins (public.admin_users)')}
                  </h3>
                </div>
                <form onSubmit={handleAddAdminUser} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="email"
                    className="sa-input"
                    style={{ flex: 1, minWidth: 220 }}
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="superadmin@systemat.com"
                    required
                  />
                  <select
                    className="sa-select"
                    value={newAdminRole}
                    onChange={(e) => setNewAdminRole(e.target.value as 'super_admin' | 'support')}
                  >
                    <option value="super_admin">Super Admin</option>
                    <option value="support">Support</option>
                  </select>
                  <Button type="submit" variant="primary" size="sm">
                    <UserPlus size={14} />
                    <span>{bi('إضافة مسؤول', 'Add Admin')}</span>
                  </Button>
                </form>
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>{bi('البريد الإلكتروني', 'Email')}</th>
                        <th>{bi('الدور', 'Role')}</th>
                        <th>{bi('تاريخ الإضافة', 'Added At')}</th>
                        <th>{bi('إزالة', 'Remove')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adminUsers.map((au) => (
                        <tr key={au.email}>
                          <td className="font-mono" style={{ fontWeight: 700 }}>{au.email}</td>
                          <td><span className="badge badge-primary">{au.role}</span></td>
                          <td style={{ fontSize: 12 }}>{fmtDate(au.created_at)}</td>
                          <td>
                            <Button
                              type="button"
                              size="sm"
                              variant="danger-outline"
                              onClick={async () => {
                                if (!window.confirm(bi(`إزالة ${au.email} من المسؤولين؟`, `Remove ${au.email}?`))) return;
                                const r = await superAdminApi.removeAdminUser(au.email);
                                if (r.success) {
                                  toastSuccess(bi('تمت الإزالة', 'Removed'));
                                  fetchOverview();
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Supabase Auth Users Directory */}
              <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="sa-toolbar">
                  <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>
                    {bi('دليل مستخدمي Supabase Auth (تحكم كامل بالحسابات)', 'Supabase Auth Users Directory')}
                  </h3>
                  <Button type="button" variant="secondary" size="sm" isLoading={loadingAuthUsers} onClick={fetchAuthUsers}>
                    <RefreshCw size={13} />
                    <span>{bi('تحديث المستخدمين', 'Reload Auth Users')}</span>
                  </Button>
                </div>

                <form onSubmit={handleCreateAuthUser} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="email"
                    className="sa-input"
                    style={{ flex: 1, minWidth: 180 }}
                    value={newAuthEmail}
                    onChange={(e) => setNewAuthEmail(e.target.value)}
                    placeholder={bi('البريد الإلكتروني لحساب جديد', 'New user email')}
                    required
                  />
                  <input
                    type="text"
                    className="sa-input"
                    style={{ width: 170 }}
                    value={newAuthPassword}
                    onChange={(e) => setNewAuthPassword(e.target.value)}
                    placeholder={bi('كلمة المرور', 'Password')}
                    required
                  />
                  <input
                    type="text"
                    className="sa-input"
                    style={{ width: 160 }}
                    value={newAuthName}
                    onChange={(e) => setNewAuthName(e.target.value)}
                    placeholder={bi('الاسم (اختياري)', 'Name (optional)')}
                  />
                  <Button type="submit" variant="primary" size="sm">
                    <Plus size={14} />
                    <span>{bi('إنشاء حساب Auth', 'Create Auth User')}</span>
                  </Button>
                </form>

                <input
                  type="text"
                  className="sa-input"
                  value={authSearch}
                  onChange={(e) => setAuthSearch(e.target.value)}
                  placeholder={bi('بحث في حسابات السحابة...', 'Filter Auth users by email or ID...')}
                />

                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>{bi('البريد الإلكتروني', 'Email')}</th>
                        <th>{bi('الحالة', 'Status')}</th>
                        <th>{bi('آخر دخول', 'Last Sign-In')}</th>
                        <th>{bi('إجراءات الحساب', 'Account Actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAuthUsers.length === 0 ? (
                        <tr><td colSpan={4} style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>{bi('اضغط تحديث لعرض مستخدمي Supabase Auth', 'Click reload to fetch Auth users')}</td></tr>
                      ) : (
                        filteredAuthUsers.map((u) => {
                          const isBanned = Boolean(u.banned_until && new Date(u.banned_until) > new Date());
                          return (
                            <tr key={u.id}>
                              <td>
                                <div className="font-mono" style={{ fontWeight: 700, fontSize: 12.5 }}>{u.email}</div>
                                <div className="font-mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{u.id}</div>
                              </td>
                              <td>
                                {isBanned ? (
                                  <span className="badge badge-danger">{bi('محظور', 'Banned')}</span>
                                ) : u.email_confirmed_at ? (
                                  <span className="badge badge-success">{bi('موثّق', 'Confirmed')}</span>
                                ) : (
                                  <span className="badge badge-warn">{bi('غير مؤكد', 'Unconfirmed')}</span>
                                )}
                              </td>
                              <td style={{ fontSize: 12 }}>{fmtDateTime(u.last_sign_in_at)}</td>
                              <td>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setSecretPromptValue('');
                                      setSecretPrompt({
                                        title: bi('إعادة تعيين كلمة مرور السحابة', 'Reset Cloud Password'),
                                        label: bi(`كلمة مرور جديدة للحساب ${u.email} (6 أحرف على الأقل)`, `New password for ${u.email} (min 6 chars)`),
                                        placeholder: bi('أدخل كلمة المرور الجديدة…', 'Enter new password…'),
                                        minLength: 6,
                                        onSubmit: async (val) => {
                                          const r = await superAdminApi.resetAuthPassword(u.id, val);
                                          if (r.success) toastSuccess(bi('تم تحديث كلمة المرور', 'Password reset'));
                                          else toastError(r.error || 'Failed');
                                        },
                                      });
                                    }}
                                  >
                                    <KeyRound size={13} />
                                    <span>{bi('كلمة مرور', 'Reset Pass')}</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={isBanned ? 'primary' : 'danger-outline'}
                                    onClick={async () => {
                                      const r = await superAdminApi.toggleAuthBan(u.id, !isBanned);
                                      if (r.success) {
                                        toastSuccess(isBanned ? bi('تم فك الحظر', 'Unbanned') : bi('تم حظر الحساب', 'Banned'));
                                        fetchAuthUsers();
                                      }
                                    }}
                                  >
                                    <Ban size={13} />
                                    <span>{isBanned ? bi('فك الحظر', 'Unban') : bi('حظر', 'Ban')}</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="danger-outline"
                                    onClick={async () => {
                                      if (!window.confirm(bi(`حذف حساب ${u.email} نهائياً من Supabase Auth؟`, `Delete Auth user ${u.email}?`))) return;
                                      const r = await superAdminApi.deleteAuthUser(u.id);
                                      if (r.success) {
                                        toastSuccess(bi('تم حذف الحساب', 'User deleted'));
                                        fetchAuthUsers();
                                      }
                                    }}
                                  >
                                    <Trash2 size={13} />
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 6: GLOBAL PLATFORM SETTINGS                                */}
          {/* ============================================================== */}
          {activeSection === 'platform' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <form onSubmit={handleSavePlatformSettings} className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <h3 style={{ fontSize: 15.5, fontWeight: 800, margin: 0 }}>
                  {bi('سياسات التسجيل وإعدادات المنصة العامة (public.platform_settings)', 'Global Platform Policies')}
                </h3>

                <div className="sa-grid-3">
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      {bi('سياسة التسجيل الذاتي', 'Self-Registration Policy')}
                    </label>
                    <select className="sa-select" style={{ width: '100%' }} value={polRegMode} onChange={(e) => setPolRegMode(e.target.value)}>
                      <option value="auto_trial">{bi('تفعيل تجريبي فوري (Auto Trial)', 'Auto Trial')}</option>
                      <option value="admin_approval">{bi('يتطلب موافقة الإدارة (Admin Approval)', 'Admin Approval')}</option>
                    </select>
                  </div>
                  <Input
                    label={bi('أيام التجربة الافتراضية', 'Default Trial Days')}
                    type="number"
                    min={1}
                    max={365}
                    value={polTrialDays}
                    onChange={(e) => setPolTrialDays(e.target.value)}
                  />
                  <Input
                    label={bi('الحد الافتراضي للأجهزة', 'Default Max Devices')}
                    type="number"
                    min={1}
                    max={50}
                    value={polMaxDevices}
                    onChange={(e) => setPolMaxDevices(e.target.value)}
                  />
                </div>

                <div className="sa-grid-3">
                  <Input label={bi('اسم المنصة بالعربية', 'Platform Name (AR)')} value={polPlatformAr} onChange={(e) => setPolPlatformAr(e.target.value)} />
                  <Input label={bi('اسم المنصة بالإنجليزية', 'Platform Name (EN)')} value={polPlatformEn} onChange={(e) => setPolPlatformEn(e.target.value)} />
                  <Input label={bi('الحد الأدنى لإصدار التطبيق', 'Minimum App Version')} value={polMinVersion} onChange={(e) => setPolMinVersion(e.target.value)} />
                </div>

                <div className="sa-grid-2">
                  <Input label={bi('رقم الدعم الفني / واتساب', 'Support Phone / WhatsApp')} value={polSupportPhone} onChange={(e) => setPolSupportPhone(e.target.value)} placeholder="010XXXXXXXX" />
                  <Input label={bi('رسالة إعلان عامة للمتاجر', 'Global Announcement Banner')} value={polAnnouncement} onChange={(e) => setPolAnnouncement(e.target.value)} placeholder={bi('اتركه فارغاً لعدم عرض تنبيه', 'Leave blank for no banner')} />
                </div>

                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>{bi('الأنظمة المتاحة للتسجيل الجديد', 'Available Business Systems')}</div>
                  <div className="sa-grid-3">
                    {[
                      { id: 'mobile_shop', label: 'Mobix (Mobile & Repairs)' },
                      { id: 'vet_pharmacy', label: 'Vetra (Vet Pharmacy)' },
                      { id: 'general_retail', label: 'Systemat Retail' },
                    ].map((s) => {
                      const checked = polSystems.includes(s.id);
                      return (
                        <label key={s.id} className={`sa-module-toggle ${checked ? 'active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setPolSystems((prev) =>
                                prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]
                              )
                            }
                            style={{ accentColor: 'var(--color-primary)' }}
                          />
                          <span>{s.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <label className={`sa-module-toggle ${polMaintenance ? 'active' : ''}`} style={{ width: 'fit-content' }}>
                  <input
                    type="checkbox"
                    checked={polMaintenance}
                    onChange={(e) => setPolMaintenance(e.target.checked)}
                    style={{ accentColor: 'var(--color-danger)' }}
                  />
                  <span>{bi('تفعيل وضع الصيانة العام للمنصة (Maintenance Mode)', 'Enable Platform Maintenance Mode')}</span>
                </label>

                <Button type="submit" variant="primary" isLoading={savingPlatform} style={{ width: 'fit-content' }}>
                  <Save size={15} />
                  <span>{bi('حفظ كافة إعدادات المنصة', 'Save All Platform Policies')}</span>
                </Button>
              </form>

              {/* Raw Key/Value JSON Manager */}
              <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                  {bi('محرر المفاتيح المخصصة (JSON Key-Value Manager)', 'Custom Key-Value JSON Editor')}
                </h3>
                <form onSubmit={handleAddCustomSetting} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="sa-input font-mono"
                    style={{ width: 220 }}
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    placeholder="setting_key"
                    required
                  />
                  <input
                    type="text"
                    className="sa-input font-mono"
                    style={{ flex: 1, minWidth: 220 }}
                    value={customValJson}
                    onChange={(e) => setCustomValJson(e.target.value)}
                    placeholder='JSON value e.g. true, 30, {"note":"..."}'
                    required
                  />
                  <Button type="submit" variant="secondary" size="sm">
                    <Plus size={14} />
                    <span>{bi('حفظ المفتاح', 'Upsert Key')}</span>
                  </Button>
                </form>

                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Value (JSON)</th>
                        <th>{bi('حذف', 'Delete')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {platformSettings.map((ps) => (
                        <tr key={ps.key}>
                          <td className="font-mono" style={{ fontWeight: 700, fontSize: 12 }}>{ps.key}</td>
                          <td className="font-mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>{JSON.stringify(ps.value)}</td>
                          <td>
                            <Button
                              type="button"
                              size="sm"
                              variant="danger-outline"
                              onClick={async () => {
                                if (!window.confirm(`Delete key "${ps.key}"?`)) return;
                                const r = await superAdminApi.deletePlatformSetting(ps.key);
                                if (r.success) {
                                  toastSuccess(bi('تم الحذف', 'Deleted'));
                                  fetchOverview();
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 7: SYNC EVENTS MONITOR                                     */}
          {/* ============================================================== */}
          {activeSection === 'sync' && (
            <>
              <div className="sa-card sa-toolbar">
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  {bi('آخر 100 عملية مزامنة مسجلة على السحابة', 'Latest 100 Cloud Sync Events')}
                </div>
                <select className="sa-select" value={syncTableFilter} onChange={(e) => setSyncTableFilter(e.target.value)}>
                  <option value="all">{bi('كل الجداول', 'All Tables')}</option>
                  {Array.from(new Set(syncEvents.map((e) => e.table_name))).map((tbl) => (
                    <option key={tbl} value={tbl}>{tbl}</option>
                  ))}
                </select>
              </div>
              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>{bi('المتجر', 'Store')}</th>
                      <th>{bi('الجدول', 'Table')}</th>
                      <th>{bi('العملية', 'Op')}</th>
                      <th>Record UUID</th>
                      <th>Machine ID</th>
                      <th>{bi('الوقت', 'Applied At')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSyncEvents.length === 0 ? (
                      <tr><td colSpan={6} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>{bi('لا توجد أحداث مزامنة مسجلة', 'No sync events recorded')}</td></tr>
                    ) : (
                      filteredSyncEvents.map((ev, i) => (
                        <tr key={`${ev.op_id}-${i}`}>
                          <td style={{ fontWeight: 700 }}>{tenantMap.get(ev.tenant_id)?.store_name || ev.tenant_id.slice(0, 8)}</td>
                          <td className="font-mono" style={{ fontSize: 12 }}>{ev.table_name}</td>
                          <td>
                            <span className={`badge ${ev.operation === 'delete' ? 'badge-danger' : 'badge-success'}`}>
                              {ev.operation}
                            </span>
                          </td>
                          <td className="font-mono" style={{ fontSize: 11 }}>{ev.record_uuid.slice(0, 12)}…</td>
                          <td className="font-mono" style={{ fontSize: 11 }}>{ev.machine_id || '---'}</td>
                          <td style={{ fontSize: 12 }}>{fmtDateTime(ev.applied_at)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* ============================================================== */}
          {/* TAB 8: LOCAL MACHINE & ISOLATED SQLITE ENGINE CONTROL          */}
          {/* ============================================================== */}
          {activeSection === 'local' && (
            !superAdminApi.isDesktopMode() ? (
              <div className="sa-card" style={{ textAlign: 'center', padding: 32 }}>
                <Cpu size={28} color="var(--color-primary)" style={{ marginBottom: 8 }} />
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  {bi('وضع المتصفح / الموبايل النشط', 'Web / Mobile Browser Mode')}
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {bi(
                    'التحكم بملفات SQLite المحلية والنسخ الاحتياطي للجهاز متاح عند تشغيل البرنامج عبر تطبيق سطح المكتب (Electron). كافة أدوات السحابة والمتاجر متاحة بالكامل من هنا.',
                    'Local SQLite & machine controls require the Electron desktop runtime. All cloud tenant controls work seamlessly here.'
                  )}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="sa-toolbar">
                    <div>
                      <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>
                        {bi('صيانة وتشغيل المحرك المحلي (SQLite & Sync)', 'Local Engine Maintenance')}
                      </h3>
                      {localOverview && (
                        <div className="font-mono" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                          {localOverview.hostname} · {localOverview.platform} · v{localOverview.appVersion}
                        </div>
                      )}
                    </div>
                    <Button type="button" variant="secondary" size="sm" isLoading={loadingLocal} onClick={fetchLocalOverview}>
                      <RefreshCw size={13} />
                      <span>{bi('تحديث', 'Refresh')}</span>
                    </Button>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button type="button" variant="primary" size="sm" onClick={() => handleLocalMaint('backup')}>
                      <HardDrive size={14} />
                      <span>{bi('نسخة احتياطية فورية', 'Create Local Backup')}</span>
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => handleLocalMaint('integrity')}>
                      <ShieldCheck size={14} />
                      <span>{bi('فحص سلامة SQLite', 'SQLite Integrity Check')}</span>
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => handleLocalMaint('sync_now')}>
                      <RefreshCw size={14} />
                      <span>{bi('مزامنة فورية (Push/Pull)', 'Sync Now')}</span>
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => handleLocalMaint('sync_full_pull')}>
                      <Download size={14} />
                      <span>{bi('سحب كامل من السحابة', 'Full Cloud Pull')}</span>
                    </Button>
                  </div>

                  {localMaintenanceMsg && (
                    <div style={{ padding: '10px 12px', borderRadius: 9, backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)', fontSize: 12.5, fontWeight: 600 }}>
                      {localMaintenanceMsg}
                    </div>
                  )}
                </div>

                {localOverview && (
                  <>
                    {/* Isolated Local Store Databases */}
                    <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                        {bi('قواعد البيانات المعزولة على هذا الجهاز (stores/*.db)', 'Isolated Local Store Databases')}
                      </h3>
                      <div className="table-container">
                        <table>
                          <thead>
                            <tr>
                              <th>{bi('الملف', 'File')}</th>
                              <th>Tenant ID</th>
                              <th>{bi('الحجم', 'Size')}</th>
                              <th>{bi('الحالة', 'State')}</th>
                              <th>{bi('تبديل', 'Switch')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {localOverview.localDatabases.map((dbInfo) => (
                              <tr key={dbInfo.fullPath}>
                                <td className="font-mono" style={{ fontSize: 12, fontWeight: 700 }}>{dbInfo.fileName}</td>
                                <td className="font-mono" style={{ fontSize: 11.5 }}>{dbInfo.tenantId || '---'}</td>
                                <td className="font-mono">{fmtBytes(dbInfo.sizeBytes)}</td>
                                <td>
                                  {dbInfo.isActive ? (
                                    <span className="badge badge-success">{bi('نشط حالياً', 'Active DB')}</span>
                                  ) : (
                                    <span className="badge badge-neutral">{bi('معزول', 'Idle')}</span>
                                  )}
                                </td>
                                <td>
                                  {!dbInfo.isActive && dbInfo.tenantId && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      onClick={async () => {
                                        if (!window.confirm(bi(`التبديل إلى قاعدة بيانات ${dbInfo.fileName}؟`, `Switch active DB to ${dbInfo.fileName}?`))) return;
                                        const r = await superAdminApi.switchLocalDb(dbInfo.tenantId!);
                                        if (r.success) {
                                          toastSuccess(bi('تم تبديل قاعدة البيانات النشطة', 'Switched active DB'));
                                          fetchLocalOverview();
                                        }
                                      }}
                                    >
                                      <Database size={13} />
                                      <span>{bi('تفعيل', 'Mount')}</span>
                                    </Button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Local Users Control */}
                    <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                        {bi('التحكم المباشر بمستخدمي المتجر المحلي (فك قفل / كلمة مرور / PIN)', 'Local Store Users Direct Control')}
                      </h3>
                      <div className="table-container">
                        <table>
                          <thead>
                            <tr>
                              <th>{bi('المستخدم', 'User')}</th>
                              <th>{bi('الدور', 'Role')}</th>
                              <th>{bi('الحالة', 'Status')}</th>
                              <th>{bi('إجراءات السوبر أدمن', 'Super-Admin Controls')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {localOverview.localUsers.map((lu) => (
                              <tr key={lu.id}>
                                <td>
                                  <div style={{ fontWeight: 700 }}>{lu.display_name}</div>
                                  <div className="font-mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>@{lu.username}</div>
                                </td>
                                <td><span className="badge badge-primary">{lu.role}</span></td>
                                <td>
                                  {lu.locked_until && new Date(lu.locked_until) > new Date() ? (
                                    <span className="badge badge-danger">{bi('مجمّد', 'Locked')}</span>
                                  ) : lu.is_active ? (
                                    <span className="badge badge-success">{bi('نشط', 'Active')}</span>
                                  ) : (
                                    <span className="badge badge-neutral">{bi('معطل', 'Disabled')}</span>
                                  )}
                                </td>
                                <td>
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      onClick={async () => {
                                        const r = await superAdminApi.updateLocalUser({ userId: lu.id, unlock: true, is_active: true });
                                        if (r.success) {
                                          toastSuccess(bi('تم فك التجميد وتفعيل الحساب', 'Account unlocked'));
                                          fetchLocalOverview();
                                        }
                                      }}
                                    >
                                      <Unlock size={13} />
                                      <span>{bi('فك قفل', 'Unlock')}</span>
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        setSecretPromptValue('');
                                        setSecretPrompt({
                                          title: bi('تغيير كلمة المرور المحلية', 'Update Local Password'),
                                          label: bi(`كلمة مرور جديدة للمستخدم ${lu.username} (4 أحرف على الأقل)`, `New password for ${lu.username} (min 4 chars)`),
                                          placeholder: bi('أدخل كلمة المرور الجديدة…', 'Enter new password…'),
                                          minLength: 4,
                                          onSubmit: async (val) => {
                                            const r = await superAdminApi.updateLocalUser({ userId: lu.id, password: val });
                                            if (r.success) toastSuccess(bi('تم تغيير كلمة المرور المحلية', 'Local password updated'));
                                            else toastError(r.error || 'Failed');
                                          },
                                        });
                                      }}
                                    >
                                      <KeyRound size={13} />
                                      <span>{bi('كلمة مرور', 'Pass')}</span>
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        setSecretPromptValue('');
                                        setSecretPrompt({
                                          title: bi('تحديث رمز PIN المحلي', 'Update Local PIN'),
                                          label: bi(`رمز PIN جديد (4 أرقام) للمستخدم ${lu.username}`, `New 4-digit PIN for ${lu.username}`),
                                          placeholder: '0000',
                                          minLength: 4,
                                          pinOnly: true,
                                          onSubmit: async (val) => {
                                            const r = await superAdminApi.updateLocalUser({ userId: lu.id, pin: val });
                                            if (r.success) toastSuccess(bi('تم تحديث رمز PIN', 'Local PIN updated'));
                                            else toastError(r.error || 'Failed');
                                          },
                                        });
                                      }}
                                    >
                                      PIN
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Local Settings Live Editor */}
                    <div className="sa-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <h3 style={{ fontSize: 14.5, fontWeight: 800, margin: 0 }}>
                        {bi('تعديل مباشر لإعدادات SQLite المحلية (settings)', 'Direct Local SQLite Settings Editor')}
                      </h3>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="sa-input font-mono"
                          style={{ width: 220 }}
                          value={localSettingKey}
                          onChange={(e) => setLocalSettingKey(e.target.value)}
                          placeholder="setting_key"
                        />
                        <input
                          type="text"
                          className="sa-input"
                          style={{ flex: 1, minWidth: 200 }}
                          value={localSettingVal}
                          onChange={(e) => setLocalSettingVal(e.target.value)}
                          placeholder={bi('القيمة الجديدة', 'New value')}
                        />
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={async () => {
                            if (!localSettingKey.trim()) return;
                            const r = await superAdminApi.updateLocalSetting(localSettingKey.trim(), localSettingVal);
                            if (r.success) {
                              toastSuccess(bi('تم تحديث الإعداد المحلي', 'Local setting saved'));
                              setLocalSettingKey('');
                              setLocalSettingVal('');
                              fetchLocalOverview();
                            }
                          }}
                        >
                          <Save size={14} />
                          <span>{bi('حفظ', 'Save')}</span>
                        </Button>
                      </div>
                      <div className="table-container" style={{ maxHeight: 280 }}>
                        <table>
                          <thead>
                            <tr>
                              <th>Key</th>
                              <th>Value</th>
                              <th>{bi('تعديل', 'Pick')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {Object.entries(localOverview.localSettings).map(([k, v]) => (
                              <tr key={k}>
                                <td className="font-mono" style={{ fontSize: 12, fontWeight: 700 }}>{k}</td>
                                <td style={{ fontSize: 12, wordBreak: 'break-all' }}>{String(v).slice(0, 120)}</td>
                                <td>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setLocalSettingKey(k);
                                      setLocalSettingVal(v);
                                    }}
                                  >
                                    <Copy size={12} />
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )
          )}

          {/* ============================================================== */}
          {/* TAB: ACTIVATION CODES MANAGEMENT                               */}
          {/* ============================================================== */}
          {activeSection === 'codes' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <section className="sa-panel">
                <div className="sa-panel-head">
                  <div>
                    <h3>{bi('توليد أكواد تفعيل جديدة', 'Generate Activation Codes')}</h3>
                    <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
                      {bi(
                        'أصدر أكواد تفعيل صالحة لتسجيل المتاجر الجديدة مباشرة من شاشة الدخول بدون بريد إلكتروني.',
                        'Issue activation codes that let new stores register & activate instantly from the sign-in screen.'
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={loadingCodes}
                    onClick={fetchActivationCodes}
                  >
                    <RefreshCw size={14} />
                    <span>{bi('تحديث الأكواد', 'Refresh')}</span>
                  </Button>
                </div>

                <form
                  onSubmit={handleCreateActivationCodes}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                    gap: 12,
                    alignItems: 'end',
                    marginTop: 14,
                  }}
                >
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                      {bi('نوع النشاط', 'Business System')}
                    </label>
                    <select
                      className="input-field"
                      value={codeBusinessType}
                      onChange={(e) => setCodeBusinessType(e.target.value)}
                      style={{ width: '100%' }}
                    >
                      <option value="any">{bi('مفتوح (يختار العميل)', 'Any (Customer chooses)')}</option>
                      <option value="mobile_shop">Mobix — {bi('موبايلات وصيانة', 'Mobile & Repair')}</option>
                      <option value="vet_pharmacy">Vetra — {bi('صيدلية بيطرية', 'Vet Pharmacy')}</option>
                      <option value="general_retail">Systemat Retail — {bi('تجزئة ومحلات', 'General Retail')}</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                      {bi('مدة الاشتراك (أيام)', 'Duration (Days)')}
                    </label>
                    <select
                      className="input-field"
                      value={codeDurationDays}
                      onChange={(e) => setCodeDurationDays(e.target.value)}
                      style={{ width: '100%' }}
                    >
                      <option value="30">{bi('30 يوم (شهري)', '30 days (Monthly)')}</option>
                      <option value="90">{bi('90 يوم (ربع سنوي)', '90 days (Quarterly)')}</option>
                      <option value="180">{bi('180 يوم (نصف سنوي)', '180 days (6 Months)')}</option>
                      <option value="365">{bi('365 يوم (سنوي)', '365 days (Annual)')}</option>
                      <option value="3650">{bi('10 سنوات (دائم)', '10 Years (Lifetime)')}</option>
                    </select>
                  </div>

                  <Input
                    label={bi('الباقة', 'Plan')}
                    value={codePlanName}
                    onChange={(e) => setCodePlanName(e.target.value)}
                    placeholder="pro"
                  />
                  <Input
                    label={bi('حد الأجهزة', 'Max Devices')}
                    type="number"
                    min={1}
                    max={20}
                    value={codeMaxDevices}
                    onChange={(e) => setCodeMaxDevices(e.target.value)}
                  />
                  <Input
                    label={bi('عدد الأكواد', 'Count')}
                    type="number"
                    min={1}
                    max={25}
                    value={codeCount}
                    onChange={(e) => setCodeCount(e.target.value)}
                  />
                  <Input
                    label={bi('ملاحظة (اختياري)', 'Note (Optional)')}
                    value={codeNote}
                    onChange={(e) => setCodeNote(e.target.value)}
                    placeholder={bi('اسم الموزع أو العميل', 'Reseller or customer')}
                  />

                  <Button type="submit" variant="primary" isLoading={creatingCodes}>
                    <Plus size={15} />
                    <span>{bi('توليد الأكواد', 'Generate Codes')}</span>
                  </Button>
                </form>
              </section>

              <section className="sa-panel">
                <div className="sa-panel-head">
                  <h3>
                    {bi('سجل أكواد التفعيل', 'Activation Codes Ledger')} ({activationCodes.length})
                  </h3>
                </div>
                <div className="sa-table-wrap">
                  <table className="sa-table">
                    <thead>
                      <tr>
                        <th>{bi('كود التفعيل', 'Code')}</th>
                        <th>{bi('النشاط', 'System')}</th>
                        <th>{bi('الباقة / المدة', 'Plan / Duration')}</th>
                        <th>{bi('الأجهزة', 'Devices')}</th>
                        <th>{bi('الحالة', 'Status')}</th>
                        <th>{bi('ملاحظة / متجر', 'Note / Store')}</th>
                        <th>{bi('إجراءات', 'Actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activationCodes.length === 0 ? (
                        <tr>
                          <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
                            {loadingCodes
                              ? bi('جاري تحميل أكواد التفعيل...', 'Loading activation codes...')
                              : bi('لا توجد أكواد تفعيل بعد. اضغط "توليد الأكواد" أعلاه لإصدار أول كود.', 'No activation codes yet. Use the form above to generate codes.')}
                          </td>
                        </tr>
                      ) : (
                        activationCodes.map((c) => {
                          const linkedStore = c.redeemed_tenant_id ? tenantMap.get(c.redeemed_tenant_id) : null;
                          const badgeCls =
                            c.status === 'unused'
                              ? 'badge-success'
                              : c.status === 'redeemed'
                              ? 'badge-primary'
                              : 'badge-danger';
                          const statusLabel =
                            c.status === 'unused'
                              ? bi('جاهز للاستخدام', 'Unused')
                              : c.status === 'redeemed'
                              ? bi('مُستخدم', 'Redeemed')
                              : bi('ملغي', 'Revoked');

                          return (
                            <tr key={c.id}>
                              <td>
                                <code style={{ fontWeight: 700, direction: 'ltr', display: 'inline-block' }}>
                                  {c.code}
                                </code>
                              </td>
                              <td>{c.business_type ? systemLabel(c.business_type) : bi('مفتوح للعميل', 'Any')}</td>
                              <td>
                                {c.plan_name} · {c.duration_days} {bi('يوم', 'd')}
                              </td>
                              <td>{c.max_devices}</td>
                              <td>
                                <span className={`badge ${badgeCls}`}>{statusLabel}</span>
                              </td>
                              <td>{linkedStore ? linkedStore.store_name : c.note || '—'}</td>
                              <td>
                                <div style={{ display: 'flex', gap: 6 }}>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      navigator.clipboard?.writeText(c.code);
                                      sounds.playClick();
                                      toastSuccess(bi('تم نسخ كود التفعيل', 'Activation code copied'));
                                    }}
                                  >
                                    <Copy size={13} />
                                  </Button>
                                  {c.status === 'unused' && (
                                    <Button
                                      type="button"
                                      variant="danger-outline"
                                      size="sm"
                                      onClick={() => handleRevokeActivationCode(c.id, c.code)}
                                    >
                                      <Ban size={13} />
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Modals */}
      <CreateStoreModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={(tenant, passwordUsed) => {
          fetchOverview();
          setShareState({ tenant, password: passwordUsed });
        }}
      />
      <EditStoreModal
        tenant={editingTenant}
        onClose={() => setEditingTenant(null)}
        onSaved={fetchOverview}
      />
      <InspectTenantModal
        tenant={inspectingTenant}
        onClose={() => setInspectingTenant(null)}
      />
      <ShareCredentialsModal
        tenant={shareState?.tenant || null}
        passwordUsed={shareState?.password || null}
        onClose={() => setShareState(null)}
      />
      <Modal
        isOpen={Boolean(secretPrompt)}
        onClose={() => {
          if (!secretPromptSaving) {
            setSecretPrompt(null);
            setSecretPromptValue('');
          }
        }}
        title={secretPrompt?.title || ''}
        width={420}
      >
        {secretPrompt && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = secretPromptValue.trim();
              if (secretPrompt.pinOnly) {
                if (!/^\d{4}$/.test(trimmed)) {
                  toastError(bi('يجب إدخال رمز PIN مكوّن من 4 أرقام فقط', 'PIN must be exactly 4 digits'));
                  return;
                }
              } else if (trimmed.length < secretPrompt.minLength) {
                toastError(bi(`الحد الأدنى ${secretPrompt.minLength} أحرف`, `Minimum ${secretPrompt.minLength} characters`));
                return;
              }
              setSecretPromptSaving(true);
              try {
                await secretPrompt.onSubmit(trimmed);
                setSecretPrompt(null);
                setSecretPromptValue('');
              } finally {
                setSecretPromptSaving(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <Input
              label={secretPrompt.label}
              type="password"
              inputMode={secretPrompt.pinOnly ? 'numeric' : undefined}
              maxLength={secretPrompt.pinOnly ? 4 : 64}
              placeholder={secretPrompt.placeholder}
              value={secretPromptValue}
              onChange={(e) => setSecretPromptValue(e.target.value)}
              autoComplete="new-password"
              spellCheck={false}
              autoFocus
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button
                type="button"
                variant="secondary"
                disabled={secretPromptSaving}
                onClick={() => {
                  setSecretPrompt(null);
                  setSecretPromptValue('');
                }}
              >
                {bi('إلغاء', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" disabled={secretPromptSaving}>
                {secretPromptSaving ? bi('جاري الحفظ…', 'Saving…') : bi('حفظ', 'Save')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default AdminPortalPage;
