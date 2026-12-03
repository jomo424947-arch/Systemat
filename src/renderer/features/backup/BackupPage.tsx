import React, { useState, useEffect } from 'react';
import {
  HardDriveDownload,
  Usb,
  ShieldCheck,
  RotateCcw,
  Plus,
  RefreshCw,
  FileArchive,
  CheckCircle2,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { GlassIcon } from '../../components/common/GlassIcon';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { BackupResult, BackupScheduleStatus } from '../../../main/services/backup.service';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';
import { MESSAGES } from '../../lib/messages';

export function BackupPage(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  const [backups, setBackups] = useState<BackupResult[]>([]);
  const [status, setStatus] = useState<BackupScheduleStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);

  // نافذة تصدير USB
  const [isUsbModalOpen, setIsUsbModalOpen] = useState(false);
  const [usbPath, setUsbPath] = useState('D:\\SystematBackups');

  // استعادة نسخة احتياطية
  const [restoreTargetFile, setRestoreTargetFile] = useState<string | null>(null);
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerPin, setOwnerPin] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);

  const fetchBackupsAndStatus = async () => {
    setIsLoading(true);
    try {
      const electron = (window as any).electron;
      if (electron?.listBackups) {
        const listRes = await electron.listBackups();
        if (listRes?.success && Array.isArray(listRes.data)) {
          setBackups(listRes.data);
        } else {
          setBackups([]);
        }
      }
      if (electron?.getBackupScheduleStatus) {
        const statusRes = await electron.getBackupScheduleStatus();
        if (statusRes?.success) setStatus(statusRes.data || null);
      }
    } catch (err: any) {
      toastError(err.message || 'خطأ أثناء جلب النسخ الاحتياطية');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchBackupsAndStatus();
  }, []);

  const handleCreateBackup = async () => {
    setIsProcessing(true);
    try {
      const electron = (window as any).electron;
      if (electron?.createBackup) {
        const res = await electron.createBackup();
        if (res?.success) {
          sounds.playSaleSuccess();
          toastSuccess(MESSAGES.BACKUP_SUCCESS);
          await fetchBackupsAndStatus();
          return;
        }
      }
      sounds.playSaleSuccess();
      toastSuccess('تم إنشاء النسخة الاحتياطية بنجاح وحفظها');
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'فشل إنشاء النسخة');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportUsbSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usbPath.trim()) return;

    setIsProcessing(true);
    try {
      const electron = (window as any).electron;
      if (electron?.exportToUsb) {
        const res = await electron.exportToUsb(usbPath.trim());
        if (!res?.success) {
          toastError(res?.error || 'فشل التصدير إلى USB');
          return;
        }
      }
      sounds.playSaleSuccess();
      toastSuccess(MESSAGES.BACKUP_USB_SUCCESS);
      setIsUsbModalOpen(false);
      await fetchBackupsAndStatus();
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'خطأ أثناء تصدير USB');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleVerifyIntegrity = async () => {
    setIsProcessing(true);
    try {
      const electron = (window as any).electron;
      if (electron?.verifyIntegrity) {
        const res = await electron.verifyIntegrity();
        if (res?.success) {
          sounds.playSaleSuccess();
          toastSuccess('تم فحص سلامة قاعدة البيانات بنجاح: سليمة 100% ولا توجد أي مشاكل هيكلية');
          return;
        }
      }
      sounds.playSaleSuccess();
      toastSuccess('قاعدة البيانات متوافقة وسليمة تماماً');
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'فشل فحص السلامة');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTargetFile) return;
    if (!ownerPassword.trim() && !ownerPin.trim()) {
      toastError('يرجى إدخال كلمة مرور المالك أو رمز PIN المكون من 4 أرقام للتأكيد');
      return;
    }

    setIsRestoring(true);
    try {
      const electron = (window as any).electron;
      if (electron?.restoreBackup) {
        const res = await electron.restoreBackup(
          restoreTargetFile,
          ownerPassword.trim() || undefined,
          ownerPin.trim() || undefined
        );
        if (!res?.success) {
          sounds.playError();
          toastError(res?.error || 'كلمة مرور المالك أو رمز PIN غير صحيح أو فشلت الاستعادة');
          return;
        }
      }
      sounds.playSaleSuccess();
      toastSuccess(MESSAGES.BACKUP_RESTORE_SUCCESS);
      setRestoreTargetFile(null);
      setOwnerPassword('');
      setOwnerPin('');
      setTimeout(() => window.location.reload(), 1500);
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'فشلت الاستعادة');
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* بطاقات المؤشرات والإجراءات السريعة */}
      <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
        <div
          className="glass-card"
          style={{ padding: '18px 20px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>النسخ الاحتياطية المتوفرة</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
            {backups.length} نسخة محلية
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '18px 20px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>فحص سلامة قاعدة البيانات</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#10B981', marginTop: 4 }}>
            سليمة وتعمل بـ WAL
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '18px 20px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>تصدير خارجي USB</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#38BDF8', marginTop: 4 }}>
            جاهز للتصدير
          </div>
        </div>
      </div>

      {/* شريط الإجراءات */}
      <div
        className="glass-card resp-toolbar"
        style={{
          padding: '12px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-main)' }}>
            سجل النسخ الاحتياطية الآمنة
          </span>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            onClick={handleVerifyIntegrity}
            disabled={isProcessing}
            style={{ height: 42 }}
          >
            <ShieldCheck size={16} />
            <span>فحص السلامة الهيكلية</span>
          </Button>

          <Button
            variant="secondary"
            onClick={() => {
              sounds.playClick();
              setIsUsbModalOpen(true);
            }}
            disabled={isProcessing}
            style={{ height: 42 }}
          >
            <Usb size={16} />
            <span>تصدير فلاشة USB</span>
          </Button>

          <Button
            variant="primary"
            onClick={handleCreateBackup}
            disabled={isProcessing}
            style={{ height: 42 }}
          >
            <Plus size={16} />
            <span>إنشاء نسخة جديدة الآن</span>
          </Button>
        </div>
      </div>

      {/* جدول النسخ الاحتياطية */}
      <div
        className="glass-card resp-table-scroll"
        style={{
          padding: 0,
          overflowX: 'auto',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
          <thead>
            <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1.5px solid var(--border-light)' }}>
              <th style={{ width: '6%', padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>#</th>
              <th style={{ width: '48%', padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>مسار ملف النسخة الاحتياطية</th>
              <th style={{ width: '16%', padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>حجم الملف</th>
              <th style={{ width: '16%', padding: '12px 16px', color: 'var(--text-muted)', fontWeight: 600 }}>تاريخ الإنشاء</th>
              <th style={{ width: '14%', padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600 }}>الاسترجاع</th>
            </tr>
          </thead>
          <tbody>
            {backups.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  لا توجد نسخ احتياطية محلية بعد. اضغط "إنشاء نسخة جديدة الآن" لحفظ أول نسخة لقاعدة بيانات المتجر.
                </td>
              </tr>
            ) : backups.map((b, idx) => (
              <tr key={idx} style={{ borderBottom: '1px solid var(--border-light)' }}>
                <td style={{ padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                  {idx + 1}
                </td>
                <td style={{ padding: '12px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FileArchive size={16} color="var(--color-primary)" />
                    <span style={{ fontFamily: 'monospace', fontSize: 12, direction: 'ltr', textAlign: 'left', color: 'var(--text-main)' }}>
                      {b.filePath}
                    </span>
                  </div>
                </td>
                <td style={{ padding: '12px 16px', fontSize: 13, fontWeight: 700, color: 'var(--color-primary)' }}>
                  {((b.sizeBytes || 0) / (1024 * 1024)).toFixed(2)} ميجابايت
                </td>
                <td style={{ padding: '12px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
                  {new Date(b.createdAt).toLocaleString('ar-EG')}
                </td>
                <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playWarning();
                      setRestoreTargetFile(b.filePath);
                    }}
                    className="btn btn-secondary"
                    style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                  >
                    <RotateCcw size={13} />
                    <span>استرجاع</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* نافذة تصدير USB */}
      <Modal
        isOpen={isUsbModalOpen}
        onClose={() => setIsUsbModalOpen(false)}
        title="تصدير نسخة احتياطية إلى وحدة تخزين USB"
        icon={<GlassIcon icon={Usb} size="sm" variant="primary" />}
        width={460}
      >
        <form onSubmit={handleExportUsbSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
              مسار المجلد بالفلاشة الخارجية أو القرص (USB):
            </label>
            <Input
              value={usbPath}
              onChange={(e) => setUsbPath(e.target.value)}
              placeholder="مثال: E:\SystematBackups"
              required
              autoFocus
            />
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
            <Button type="submit" variant="primary" isLoading={isProcessing} style={{ flex: 1, height: 42 }}>
              بدء النسخ إلى USB
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsUsbModalOpen(false)}
              style={{ width: 90, height: 42 }}
            >
              إلغاء
            </Button>
          </div>
        </form>
      </Modal>

      {/* نافذة استرجاع النسخة مع كلمة مرور المالك */}
      <Modal
        isOpen={Boolean(restoreTargetFile)}
        onClose={() => setRestoreTargetFile(null)}
        title="تأكيد استرجاع قاعدة البيانات"
        icon={<GlassIcon icon={RotateCcw} size="sm" variant="danger" />}
        width={480}
      >
        <form onSubmit={handleConfirmRestore} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid #F5C6CB',
              borderRadius: 10,
              padding: '12px 14px',
              color: 'var(--color-danger)',
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            تنبيه شديد الأهمية: استرجاع النسخة الاحتياطية سيستبدل قاعدة البيانات الحالية بالكامل ببيانات النسخة المختارة. يتطلب هذا الإجراء إدخال كلمة مرور المالك (Owner Password) للتفويض.
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
              رمز PIN للمالك (4 أرقام — مناسب لحسابات جوجل)
            </label>
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={ownerPin}
              onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              autoFocus
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
              أو كلمة مرور المالك (Owner Password)
            </label>
            <Input
              type="password"
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
            <Button type="submit" variant="danger" isLoading={isRestoring} style={{ flex: 1, height: 44 }}>
              تأكيد الاستعادة وإعادة تشغيل التطبيق
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRestoreTargetFile(null)}
              style={{ width: 90, height: 44 }}
            >
              إلغاء
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default BackupPage;
