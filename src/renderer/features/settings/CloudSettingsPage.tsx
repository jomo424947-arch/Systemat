import React, { useState, useEffect } from 'react';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  RefreshCw,
  CheckCircle2,
  Wifi,
  WifiOff,
  Copy,
  ShieldCheck,
  Database,
  LogOut,
  RotateCcw,
  Archive,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { GlassIcon } from '../../components/common/GlassIcon';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';
import { useSystemat } from '../../lib/SystematContext';
import { useUser } from '../../lib/UserContext';
import { api } from '../../lib/api';

interface CloudBackupEntry {
  id: string;
  file_name?: string;
  file_size_bytes?: number;
  created_at?: string;
  device_name?: string;
}

export function CloudSettingsPage(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  const { currentUser } = useUser();
  const { tenant, setTenant, businessConfig, syncStatus, syncNow, refreshTenant, language, bi } = useSystemat();

  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [isFullPulling, setIsFullPulling] = useState(false);
  const [isRefreshingPlan, setIsRefreshingPlan] = useState(false);

  // النسخ الاحتياطي السحابي المشفر
  const [cloudBackups, setCloudBackups] = useState<CloudBackupEntry[]>([]);
  const [isBackingUpCloud, setIsBackingUpCloud] = useState(false);
  const [restoringBackupId, setRestoringBackupId] = useState<string | null>(null);
  const [autoCloudBackupEnabled, setAutoCloudBackupEnabled] = useState(false);

  // نافذة تبديل المتجر / فك ربط الجهاز (للمالك فقط)
  const [isUnlinkModalOpen, setIsUnlinkModalOpen] = useState(false);
  const [unlinkPin, setUnlinkPin] = useState('');
  const [unlinkPassword, setUnlinkPassword] = useState('');
  const [forceUnlink, setForceUnlink] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);

  const loadCloudExtras = async () => {
    try {
      if (api?.cloudGetStatus) {
        const st = await api.cloudGetStatus();
        if (st?.success && st.data) {
          setAutoCloudBackupEnabled(Boolean(st.data.autoBackupEnabled));
        }
      }
      if (api?.cloudListBackups) {
        const listRes = await api.cloudListBackups();
        if (listRes?.success && Array.isArray(listRes.data)) {
          setCloudBackups(listRes.data);
        }
      }
    } catch {
      // ignore offline errors
    }
  };

  useEffect(() => {
    refreshTenant();
    loadCloudExtras();
  }, [refreshTenant]);

  const handleManualSync = async () => {
    setIsSyncingNow(true);
    try {
      await syncNow();
      sounds.playSaleSuccess();
      toastSuccess(bi('تمت مزامنة البيانات مع السحابة بنجاح', 'Data synced with cloud successfully'));
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('تعذر إتمام المزامنة حالياً', 'Sync failed'));
    } finally {
      setIsSyncingNow(false);
    }
  };

  const handleFullPull = async () => {
    setIsFullPulling(true);
    try {
      const res = await api?.syncFullPull?.();
      if (res?.success) {
        sounds.playSaleSuccess();
        await refreshTenant();
        toastSuccess(
          bi(
            `تم سحب وتحديث ${res.data?.pulledCount ?? 0} سجل من السحابة بنجاح`,
            `Pulled ${res.data?.pulledCount ?? 0} records from cloud successfully`
          )
        );
      } else {
        sounds.playError();
        toastError(res?.error || bi('فشل سحب البيانات السحابية', 'Cloud pull failed'));
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('خطأ أثناء سحب البيانات', 'Pull error'));
    } finally {
      setIsFullPulling(false);
    }
  };

  const handleRefreshSubscription = async () => {
    setIsRefreshingPlan(true);
    try {
      const res = await api?.refreshTenantProfile?.();
      if (res?.success && res.data) {
        setTenant(res.data);
        sounds.playSaleSuccess();
        toastSuccess(bi('تم تحديث حالة الاشتراك وبيانات المتجر من السحابة', 'Subscription status refreshed from cloud'));
      } else {
        sounds.playError();
        toastError(res?.error || bi('تعذر تحديث حالة الاشتراك حالياً', 'Could not refresh subscription'));
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('خطأ أثناء تحديث الاشتراك', 'Refresh failed'));
    } finally {
      setIsRefreshingPlan(false);
    }
  };

  const handleCloudBackupNow = async () => {
    setIsBackingUpCloud(true);
    try {
      const res = await api?.cloudBackupNow?.();
      if (res?.success) {
        sounds.playSaleSuccess();
        toastSuccess(bi('تم رفع نسخة احتياطية مشفرة إلى السحابة بنجاح', 'Encrypted cloud backup uploaded successfully'));
        await loadCloudExtras();
      } else {
        sounds.playError();
        toastError(res?.error || bi('فشل رفع النسخة السحابية', 'Cloud backup failed'));
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('خطأ أثناء النسخ السحابي', 'Cloud backup error'));
    } finally {
      setIsBackingUpCloud(false);
    }
  };

  const handleCloudRestore = async (backupId: string) => {
    setRestoringBackupId(backupId);
    try {
      const res = await api?.cloudRestore?.(backupId);
      if (res?.success) {
        sounds.playSaleSuccess();
        toastSuccess(bi('تمت استعادة النسخة السحابية بنجاح — جاري إعادة التحميل...', 'Cloud backup restored — reloading...'));
        setTimeout(() => window.location.reload(), 1200);
      } else {
        sounds.playError();
        toastError(res?.error || bi('فشلت استعادة النسخة السحابية', 'Cloud restore failed'));
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('خطأ أثناء الاستعادة السحابية', 'Cloud restore error'));
    } finally {
      setRestoringBackupId(null);
    }
  };

  const handleToggleAutoCloudBackup = async (enabled: boolean) => {
    try {
      const res = await api?.cloudSetAutoBackup?.(enabled, 24);
      if (res?.success) {
        setAutoCloudBackupEnabled(enabled);
        sounds.playClick();
        toastSuccess(
          enabled
            ? bi('تم تفعيل النسخ السحابي المشفر التلقائي', 'Auto encrypted cloud backup enabled')
            : bi('تم إيقاف النسخ السحابي التلقائي', 'Auto cloud backup disabled')
        );
      }
    } catch (err: any) {
      toastError(err?.message || 'Error');
    }
  };

  const handleConfirmUnlinkStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlinkPin.trim() && !unlinkPassword.trim()) {
      toastError(bi('أدخل كلمة مرور المالك أو رمز PIN للتأكيد.', 'Enter owner password or 4-digit PIN to confirm.'));
      return;
    }

    setIsUnlinking(true);
    try {
      const res = await api?.unlinkStore?.({
        pin: unlinkPin.trim() || undefined,
        password: unlinkPassword.trim() || undefined,
        forceUnlink,
      });
      if (res?.success) {
        sounds.playSaleSuccess();
        toastSuccess(bi('تم فك ربط هذا المتجر بأمان مع حفظ ملف بياناته معزولاً.', 'Store unlinked safely; its isolated DB file remains preserved.'));
        setIsUnlinkModalOpen(false);
        setTimeout(() => window.location.reload(), 900);
      } else {
        sounds.playError();
        toastError(res?.error || bi('تعذر فك الربط، تحقق من بيانات المالك أو المزامنة المعلقة.', 'Failed to unlink store.'));
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || bi('خطأ أثناء فك ربط المتجر', 'Unlink error'));
    } finally {
      setIsUnlinking(false);
    }
  };

  const copyText = (value: string | null | undefined, label: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    toastSuccess(`${bi('تم نسخ', 'Copied')} ${label}`);
  };

  const formatTimestamp = (iso: string | null | undefined) => {
    if (!iso || iso.startsWith('1970')) return bi('لم تتم المزامنة بعد', 'Not synced yet');
    try {
      return new Date(iso).toLocaleString(language === 'en' ? 'en-US' : 'ar-EG');
    } catch {
      return iso;
    }
  };

  const statusLabel = (s?: string) => {
    const map: Record<string, [string, string]> = {
      active: ['نشط ومفعّل', 'Active'],
      trial: ['فترة تجريبية', 'Trial'],
      pending_approval: ['بانتظار موافقة الإدارة', 'Pending Approval'],
      suspended: ['موقوف', 'Suspended'],
      expired: ['منتهي الصلاحية', 'Expired'],
    };
    const pair = map[s || 'trial'] || map.trial;
    return language === 'en' ? pair[1] : pair[0];
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* شريط حالة المزامنة والاتصال */}
      <div
        className="glass-card"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <GlassIcon icon={syncStatus.isOnline ? Wifi : WifiOff} size="md" variant={syncStatus.isOnline ? 'success' : 'gold'} />
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-main)' }}>
              {syncStatus.isOnline
                ? bi('متصل بسحابة سيستمات — المزامنة التلقائية مفعّلة', 'Connected to Systemat Cloud — Auto-Sync Active')
                : bi('الوضع الأوفلاين نشط — جميع عملياتك محفوظة محلياً', 'Offline Mode Active — Changes Saved Locally')}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 2 }}>
              {bi('العمليات المعلقة بالانتظار:', 'Pending outbox operations:')}{' '}
              <strong style={{ color: 'var(--color-primary)' }}>{syncStatus.pendingCount}</strong>
              {' · '}
              {bi('آخر مزامنة:', 'Last sync:')} {formatTimestamp(syncStatus.lastSyncedAt)}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button variant="primary" onClick={handleManualSync} isLoading={isSyncingNow || syncStatus.state === 'syncing'}>
            <RefreshCw size={15} />
            <span>{bi('مزامنة الآن', 'Sync Now')}</span>
          </Button>
          <Button variant="secondary" onClick={handleFullPull} isLoading={isFullPulling}>
            <CloudDownload size={15} />
            <span>{bi('سحب كامل من السحابة', 'Full Pull')}</span>
          </Button>
          <Button variant="secondary" onClick={handleRefreshSubscription} isLoading={isRefreshingPlan}>
            <ShieldCheck size={15} />
            <span>{bi('تحديث حالة الاشتراك', 'Refresh Plan')}</span>
          </Button>
        </div>
      </div>

      {/* بطاقتا تفاصيل المتجر والاشتراك + حالة المزامنة */}
      <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GlassIcon icon={ShieldCheck} size="sm" variant="brand" />
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
              {bi('بيانات اشتراك المتجر والنظام المفعّل', 'Store Subscription & Active System')}
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('اسم المتجر', 'Store Name')}</span>
              <strong>{tenant?.store_name || '---'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('نوع النظام', 'Business System')}</span>
              <span className="badge badge-primary">{language === 'en' ? businessConfig.labelEn : businessConfig.labelAr}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('البريد المعتمد', 'Registered Email')}</span>
              <span className="font-mono" style={{ fontSize: 12.5 }}>{tenant?.owner_email || '---'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('حالة الاشتراك', 'Subscription Status')}</span>
              <span
                className={
                  tenant?.subscription_status === 'active' || tenant?.subscription_status === 'trial'
                    ? 'badge badge-success'
                    : 'badge badge-warn'
                }
              >
                <CheckCircle2 size={12} />
                {statusLabel(tenant?.subscription_status)}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('كود الترخيص', 'License Key')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="font-mono" style={{ fontSize: 12, color: 'var(--color-primary)', fontWeight: 700 }}>
                  {tenant?.license_key || '---'}
                </span>
                {tenant?.license_key && (
                  <button
                    type="button"
                    onClick={() => copyText(tenant.license_key, bi('كود الترخيص', 'License Key'))}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                  >
                    <Copy size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GlassIcon icon={Database} size="sm" variant="info" />
            <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
              {bi('حالة المزامنة والعزل وبصمة الجهاز', 'Sync Health, Isolation & Machine ID')}
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 9, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('معرّف الجهاز', 'Machine ID')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="font-mono" style={{ fontSize: 12 }}>{tenant?.machine_id || '---'}</span>
                {tenant?.machine_id && (
                  <button
                    type="button"
                    onClick={() => copyText(tenant.machine_id, bi('معرف الجهاز', 'Machine ID'))}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                  >
                    <Copy size={13} />
                  </button>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('آخر رفع (Push)', 'Last Push')}</span>
              <span style={{ fontSize: 12 }}>{formatTimestamp(syncStatus.lastSyncedAt)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('آخر سحب (Pull)', 'Last Pull')}</span>
              <span style={{ fontSize: 12 }}>{formatTimestamp(syncStatus.lastPulledAt)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-light)' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('عمليات معلقة / فاشلة', 'Pending / Failed Ops')}</span>
              <span className="font-mono" style={{ fontWeight: 700 }}>
                {syncStatus.pendingCount} / {syncStatus.failedCount}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0' }}>
              <span style={{ color: 'var(--text-muted)' }}>{bi('عزل قاعدة البيانات', 'Database Isolation')}</span>
              <span className="badge badge-success">
                <ShieldCheck size={12} />
                {bi('ملف مستقل ومعزول 100%', 'Isolated Per-Tenant DB')}
              </span>
            </div>
          </div>

          {syncStatus.lastError && (
            <div style={{ padding: '8px 10px', borderRadius: 8, backgroundColor: 'var(--badge-warn-bg)', color: 'var(--badge-warn-text)', fontSize: 12 }}>
              {syncStatus.lastError}
            </div>
          )}
        </div>
      </div>

      {/* قسم النسخ الاحتياطي السحابي المشفر (AES-256) */}
      <div className="glass-card" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GlassIcon icon={Archive} size="sm" variant="gold" />
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>
                {bi('النسخ الاحتياطي السحابي المشفر (قابل للاستعادة على أي جهاز)', 'Encrypted Cloud Backups (Portable Cross-Device)')}
              </h3>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {bi('نسخ مشفرة بـ AES-256-GCM خاصة بمتجرك فقط، يمكنك استعادتها عند تغيير الكمبيوتر.', 'AES-256-GCM encrypted snapshots exclusive to your store.')}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoCloudBackupEnabled}
                onChange={(e) => handleToggleAutoCloudBackup(e.target.checked)}
                style={{ width: 16, height: 16, accentColor: 'var(--color-primary)' }}
              />
              <span>{bi('نسخ يومي تلقائي', 'Daily Auto Backup')}</span>
            </label>

            <Button variant="primary" size="sm" onClick={handleCloudBackupNow} isLoading={isBackingUpCloud}>
              <CloudUpload size={14} />
              <span>{bi('رفع نسخة سحابية الآن', 'Backup to Cloud Now')}</span>
            </Button>
          </div>
        </div>

        {cloudBackups.length === 0 ? (
          <div style={{ padding: '14px', borderRadius: 10, backgroundColor: 'var(--bg-surface-soft)', fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center' }}>
            {bi('لا توجد نسخ سحابية مشفرة بعد. اضغط "رفع نسخة سحابية الآن" لإنشاء أول نسخة آمنة.', 'No cloud backups yet. Click "Backup to Cloud Now" to create your first snapshot.')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {cloudBackups.slice(0, 6).map((b) => (
              <div
                key={b.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 10,
                  backgroundColor: 'var(--bg-surface-soft)',
                  border: '1px solid var(--border-light)',
                  fontSize: 12.5,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontFamily: 'monospace' }}>{b.file_name || b.id}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {formatTimestamp(b.created_at)}
                    {b.file_size_bytes ? ` · ${(b.file_size_bytes / (1024 * 1024)).toFixed(2)} MB` : ''}
                    {b.device_name ? ` · ${b.device_name}` : ''}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={restoringBackupId === b.id}
                  onClick={() => handleCloudRestore(b.id)}
                >
                  <RotateCcw size={13} />
                  <span>{bi('استعادة', 'Restore')}</span>
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* قسم تبديل المتجر / فك ربط الجهاز (محمي بكلمة مرور أو PIN المالك) */}
      {currentUser?.role === 'owner' && (
        <div
          className="glass-card"
          style={{
            padding: '16px 20px',
            border: '1px solid rgba(var(--color-danger-rgb), 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={20} color="var(--color-danger)" />
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-main)' }}>
                {bi('تبديل المتجر أو فك ربط هذا الجهاز', 'Switch Store or Unlink This Device')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {bi(
                  'للمالك فقط: يُغلق قاعدة بيانات هذا المتجر بأمان ويحتفظ بملفها معزولاً، ثم يتيح تسجيل متجر آخر أو استعادة حساب آخر دون اختلاط البيانات.',
                  'Owner only: cleanly unlinks this store while keeping its isolated DB file intact, allowing another store to sign in.'
                )}
              </div>
            </div>
          </div>

          <Button variant="danger" size="sm" onClick={() => setIsUnlinkModalOpen(true)}>
            <LogOut size={14} />
            <span>{bi('تبديل المتجر / فك الربط', 'Switch / Unlink Store')}</span>
          </Button>
        </div>
      )}

      {/* ملاحظة توضيحية */}
      <div className="glass-card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, color: 'var(--text-muted)' }}>
        <Cloud size={16} color="var(--color-primary)" />
        <span>
          {bi(
            'كل متجر يعمل بملف قاعدة بيانات SQLite منفصل ومعزول تماماً داخل مجلد stores/ مع مزامنة ثنائية الاتجاه محمية بـ RLS على السحابة.',
            'Each store runs on its own isolated SQLite database file inside stores/ with RLS-protected bidirectional cloud sync.'
          )}
        </span>
      </div>

      {/* نافذة تأكيد فك الربط للمالك */}
      <Modal
        isOpen={isUnlinkModalOpen}
        onClose={() => setIsUnlinkModalOpen(false)}
        title={bi('تأكيد تبديل المتجر / فك ربط الجهاز', 'Confirm Store Unlink / Switch')}
        width={460}
      >
        <form onSubmit={handleConfirmUnlinkStore} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid rgba(var(--color-danger-rgb), 0.35)',
              borderRadius: 10,
              padding: '10px 12px',
              fontSize: 12.5,
              color: 'var(--color-danger-text)',
              lineHeight: 1.5,
            }}
          >
            {syncStatus.pendingCount > 0
              ? bi(
                `تنبيه: توجد ${syncStatus.pendingCount} عملية لم تُرفع للسحابة بعد! يفضل الضغط على "مزامنة الآن" قبل فك الربط، أو تحديد خيار فك الربط الإجباري.`,
                `Warning: ${syncStatus.pendingCount} unsynced operations exist! Sync first or check force unlink.`
              )
              : bi(
                'سيتم فك ربط هذا المتجر والعودة لشاشة الترحيب لتسجيل أو استرجاع متجر آخر. ملف قاعدة بيانات متجرك الحالي محفوظ بأمان ومعزول على القرص.',
                'This will unlink the active store and return to the setup screen. Your current store DB remains safely isolated on disk.'
              )}
          </div>

          <Input
            label={bi('رمز PIN للمالك (4 أرقام)', 'Owner 4-digit PIN')}
            type="password"
            maxLength={4}
            value={unlinkPin}
            onChange={(e) => setUnlinkPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="••••"
          />

          <Input
            label={bi('أو كلمة مرور المالك', 'Or Owner Password')}
            type="password"
            value={unlinkPassword}
            onChange={(e) => setUnlinkPassword(e.target.value)}
            placeholder="••••••••"
          />

          {syncStatus.pendingCount > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={forceUnlink}
                onChange={(e) => setForceUnlink(e.target.checked)}
                style={{ width: 16, height: 16 }}
              />
              <span>{bi('تجاوز تحذير العمليات غير المتزامنة وفك الربط الآن', 'Force unlink despite pending sync ops')}</span>
            </label>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
            <Button type="submit" variant="danger" isLoading={isUnlinking} style={{ flex: 1 }}>
              {bi('تأكيد فك الربط وتبديل المتجر', 'Confirm Unlink & Switch')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setIsUnlinkModalOpen(false)}>
              {bi('إلغاء', 'Cancel')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default CloudSettingsPage;
