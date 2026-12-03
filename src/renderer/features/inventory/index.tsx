import React, { useState, useEffect } from 'react';
import {
  Package,
  Calendar,
  AlertTriangle,
  History,
  CheckCircle2,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { GlassIcon } from '../../components/common/GlassIcon';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';
import { useUser } from '../../lib/UserContext';
import { useSystemat } from '../../lib/SystematContext';
import { formatDateTimeArabic } from '../../lib/formatters';

interface BatchRow {
  id: number;
  productName: string;
  variantName?: string;
  barcode: string;
  batchNumber: string;
  expiryDate: string | null;
  qty: number;
  daysRemaining: number;
}

interface MovementRow {
  id: number;
  productName: string;
  type: string;
  qtyChange: number;
  reason?: string;
  date: string;
  actor: string;
}

type ExpiryFilterType = 'all' | 'valid' | 'near' | 'expired';

export function InventoryScreen(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  const { currentUser } = useUser();
  const { businessConfig, t, bi, language } = useSystemat();

  const [activeSubTab, setActiveSubTab] = useState<'batches' | 'movements'>('batches');
  const [expiryFilter, setExpiryFilter] = useState<ExpiryFilterType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // مودال إهلاك منتهي الصلاحية
  const [expiredModalBatch, setExpiredModalBatch] = useState<BatchRow | null>(null);
  const [expiredQtyStr, setExpiredQtyStr] = useState('');
  const [expiredNote, setExpiredNote] = useState('');
  const [isSubmittingExpired, setIsSubmittingExpired] = useState(false);

  const isVet = businessConfig.id === 'vet_pharmacy';

  const getMovementLabel = (type: string): string => {
    const map: Record<string, [string, string]> = {
      adjust_in: ['رصيد افتتاحي / إضافة مخزن', 'Opening / Adjust In'],
      sale: ['صرف مبيعات كاشير', 'POS Sale'],
      purchase: ['توريد فاتورة مشتريات', 'Purchase Receiving'],
      sale_return: ['مرتجع مبيعات من عميل', 'Customer Return'],
      purchase_return: ['مرتجع مشتريات لمورد', 'Supplier Return'],
      adjust_out: ['تسوية عجز مخزني', 'Adjustment Out'],
      expired: ['إهلاك منتهي الصلاحية', 'Expired Write-Off'],
      tester: ['عينة / استهلاك داخلي', 'Sample / Internal Use'],
    };
    const pair = map[type];
    return pair ? (language === 'en' ? pair[1] : pair[0]) : type;
  };

  const fetchInventoryData = async () => {
    setIsLoading(true);
    try {
      const electron = (window as any).electron;
      if (!electron) return;

      if (electron.getExpiringBatches) {
        const res = await electron.getExpiringBatches(3650);
        if (res?.success && Array.isArray(res.data)) {
          const mapped: BatchRow[] = res.data.map((b: any) => ({
            id: b.batch_id || b.id,
            productName: b.product_name || bi('صنف', 'Item'),
            variantName: b.variant_name,
            barcode: b.barcode || '---',
            batchNumber: b.batch_no || `BATCH-${b.id}`,
            expiryDate: b.expiry_date || null,
            qty: b.qty_remaining ?? b.quantity_remaining ?? 0,
            daysRemaining:
              b.days_remaining ??
              (b.expiry_date
                ? Math.ceil((new Date(b.expiry_date).getTime() - Date.now()) / (1000 * 3600 * 24))
                : 9999),
          }));
          setBatches(mapped);
        } else {
          setBatches([]);
        }
      }

      if (electron.getStockMovements) {
        const movRes = await electron.getStockMovements({ limit: 120 });
        if (movRes?.success && movRes.data?.movements) {
          const mappedMovs: MovementRow[] = movRes.data.movements.map((m: any) => ({
            id: m.id,
            productName: m.product_name || bi('صنف', 'Item'),
            type: getMovementLabel(m.type),
            qtyChange: m.qty,
            reason: m.note || '---',
            date: m.created_at || '---',
            actor: m.username || bi('المستخدم', 'Staff'),
          }));
          setMovements(mappedMovs);
        } else {
          setMovements([]);
        }
      }
    } catch (err: any) {
      toastError(err.message || bi('تعذر جلب بيانات المخزون', 'Failed to fetch inventory data'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchInventoryData();
  }, [language]);

  const nearThresholdDays = isVet ? 90 : 45;
  const expiringNearCount = batches.filter((b) => b.daysRemaining <= nearThresholdDays && b.daysRemaining > 0).length;
  const expiredCount = batches.filter((b) => b.daysRemaining <= 0).length;
  const validCount = batches.filter((b) => b.daysRemaining > nearThresholdDays).length;

  const filteredBatches = batches.filter((b) => {
    if (expiryFilter === 'near' && (b.daysRemaining > nearThresholdDays || b.daysRemaining <= 0)) return false;
    if (expiryFilter === 'expired' && b.daysRemaining > 0) return false;
    if (expiryFilter === 'valid' && b.daysRemaining <= nearThresholdDays) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      b.productName.toLowerCase().includes(q) ||
      b.batchNumber.toLowerCase().includes(q) ||
      b.barcode.toLowerCase().includes(q)
    );
  });

  const filteredMovements = movements.filter((m) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return m.productName.toLowerCase().includes(q) || m.type.toLowerCase().includes(q);
  });

  const openWriteOffModal = (batch: BatchRow) => {
    sounds.playClick();
    setExpiredModalBatch(batch);
    setExpiredQtyStr(batch.qty.toString());
    setExpiredNote(
      isVet
        ? bi('إهلاك دواء منتهي الصلاحية', 'Expired veterinary medicine write-off')
        : bi('إهلاك صنف تالف / منتهي الصلاحية', 'Damaged / expired stock write-off')
    );
  };

  const handleConfirmMarkExpired = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expiredModalBatch) return;
    const qty = parseInt(expiredQtyStr, 10);
    if (isNaN(qty) || qty <= 0 || qty > expiredModalBatch.qty) {
      sounds.playError();
      toastError(bi('يرجى إدخال كمية صحيحة لا تتجاوز الرصيد المتاح', 'Enter a valid quantity within available stock'));
      return;
    }

    setIsSubmittingExpired(true);
    try {
      const electron = (window as any).electron;
      if (electron?.markExpired) {
        const res = await electron.markExpired({
          batchId: expiredModalBatch.id,
          qty,
          userId: currentUser?.id || 1,
          note: expiredNote.trim() || bi('إهلاك منتهي الصلاحية', 'Expired write-off'),
        });
        if (res && res.success === false) {
          throw new Error(res.error || bi('فشل تسجيل الإهلاك', 'Failed to write off batch'));
        }
      }
      sounds.playSaleSuccess();
      toastSuccess(bi(`تم تسجيل إهلاك ${qty} وحدة وتحديث الرصيد بنجاح`, `Wrote off ${qty} units successfully`));
      setExpiredModalBatch(null);
      fetchInventoryData();
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || bi('حدث خطأ أثناء تسجيل الإهلاك', 'Error processing write-off'));
    } finally {
      setIsSubmittingExpired(false);
    }
  };

  const kpiCards: Array<{
    key: ExpiryFilterType;
    label: string;
    value: number;
    accentColor: string;
    icon: typeof Package;
  }> = [
      { key: 'all', label: t('inv.totalBatches'), value: batches.length, accentColor: 'var(--color-primary)', icon: Package },
      { key: 'valid', label: t('inv.validBatches'), value: validCount, accentColor: 'var(--color-success-text)', icon: CheckCircle2 },
      { key: 'near', label: t('inv.nearExpiry'), value: expiringNearCount, accentColor: 'var(--badge-warn-text)', icon: Calendar },
      { key: 'expired', label: t('inv.expired'), value: expiredCount, accentColor: 'var(--color-danger-text)', icon: AlertTriangle },
    ];

  return (
    <div className="resp-screen-root" style={{ display: 'flex', flexDirection: 'column', gap: 16, height: '100%' }}>
      {/* مؤشرات المخزون والصلاحية التفاعلية */}
      <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const active = expiryFilter === card.key && activeSubTab === 'batches';
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                sounds.playClick();
                setActiveSubTab('batches');
                setExpiryFilter(card.key);
              }}
              className="glass-card"
              style={{
                padding: '14px 16px',
                textAlign: 'start',
                cursor: 'pointer',
                border: active ? `1.5px solid ${card.accentColor}` : '1px solid var(--border-light)',
                backgroundColor: 'var(--bg-surface)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>{card.label}</div>
                <div className="num-stat" style={{ fontSize: 24, fontWeight: 800, color: card.accentColor, marginTop: 4 }}>
                  {card.value}
                </div>
              </div>
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  backgroundColor: 'var(--bg-surface-soft)',
                  border: '1px solid var(--border-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: card.accentColor,
                }}
              >
                <Icon size={19} />
              </div>
            </button>
          );
        })}
      </div>

      {/* شريط التبويبات والبحث */}
      <div
        className="glass-card"
        style={{
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            variant={activeSubTab === 'batches' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveSubTab('batches')}
          >
            <Package size={15} />
            <span>{t('inv.tabBatches')}</span>
          </Button>
          <Button
            variant={activeSubTab === 'movements' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setActiveSubTab('movements')}
          >
            <History size={15} />
            <span>{t('inv.tabMovements')}</span>
          </Button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, maxWidth: 460 }}>
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('inv.searchPlaceholder')}
            icon={<Search size={15} />}
          />
          <Button variant="secondary" size="sm" onClick={fetchInventoryData} isLoading={isLoading}>
            <RefreshCw size={14} />
            <span>{t('inv.refresh')}</span>
          </Button>
        </div>
      </div>

      {/* الجدول الرئيسي */}
      <div className="table-container" style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {activeSubTab === 'batches' ? (
          <table>
            <thead>
              <tr>
                <th>{bi('الصنف / الدواء', 'Product')}</th>
                <th>{bi('رقم التشغيلة', 'Batch No')}</th>
                <th>{bi('الباركود', 'Barcode')}</th>
                <th>{bi('تاريخ الصلاحية', 'Expiry Date')}</th>
                <th>{t('common.status')}</th>
                <th>{t('common.qty')}</th>
                <th>{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                    {bi('لا توجد دفعات مطابقة للفلتر الحالي', 'No batches match the current filter')}
                  </td>
                </tr>
              ) : (
                filteredBatches.map((b) => {
                  const isExpired = b.daysRemaining <= 0;
                  const isNear = b.daysRemaining > 0 && b.daysRemaining <= 45;
                  return (
                    <tr key={b.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{b.productName}</div>
                        {b.variantName && b.variantName !== 'الافتراضي' && (
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.variantName}</div>
                        )}
                      </td>
                      <td className="font-mono" style={{ fontSize: 12.5 }}>{b.batchNumber}</td>
                      <td className="font-mono" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{b.barcode}</td>
                      <td className="font-mono" style={{ fontSize: 12.5 }}>
                        {b.expiryDate || t('inv.noExpiry')}
                      </td>
                      <td>
                        {!b.expiryDate ? (
                          <span className="badge badge-neutral">{t('inv.noExpiry')}</span>
                        ) : isExpired ? (
                          <span className="badge badge-danger">{t('inv.expiredLabel')}</span>
                        ) : isNear ? (
                          <span className="badge badge-warn">{t('inv.daysLeft', { days: b.daysRemaining })}</span>
                        ) : (
                          <span className="badge badge-success">{t('inv.daysLeft', { days: b.daysRemaining })}</span>
                        )}
                      </td>
                      <td className="num-stat" style={{ fontWeight: 700 }}>{b.qty}</td>
                      <td>
                        {b.qty > 0 && (
                          <Button
                            variant={isExpired ? 'danger-outline' : 'secondary'}
                            size="sm"
                            onClick={() => openWriteOffModal(b)}
                          >
                            <Trash2 size={13} />
                            <span>{t('inv.writeOff')}</span>
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{bi('الصنف', 'Product')}</th>
                <th>{bi('نوع الحركة', 'Movement Type')}</th>
                <th>{t('common.qty')}</th>
                <th>{bi('الملاحظة', 'Note')}</th>
                <th>{bi('بواسطة', 'By')}</th>
                <th>{t('common.date')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredMovements.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                    {bi('لا توجد حركات مخزون مسجلة بعد', 'No stock movements recorded yet')}
                  </td>
                </tr>
              ) : (
                filteredMovements.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 600 }}>{m.productName}</td>
                    <td>
                      <span className={m.qtyChange > 0 ? 'badge badge-success' : 'badge badge-warn'}>
                        {m.type}
                      </span>
                    </td>
                    <td
                      className="num-stat"
                      style={{
                        fontWeight: 700,
                        color: m.qtyChange > 0 ? 'var(--color-success-text)' : 'var(--color-danger-text)',
                        direction: 'ltr',
                      }}
                    >
                      {m.qtyChange > 0 ? `+${m.qtyChange}` : m.qtyChange}
                    </td>
                    <td style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>{m.reason}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>{m.actor}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      {language === 'en' ? m.date : formatDateTimeArabic(m.date)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* مودال تسجيل إهلاك دفعة */}
      <Modal
        isOpen={!!expiredModalBatch}
        onClose={() => setExpiredModalBatch(null)}
        title={t('inv.writeOffTitle')}
        width={460}
        icon={<GlassIcon icon={Trash2} size="sm" variant="danger" />}
      >
        {expiredModalBatch && (
          <form onSubmit={handleConfirmMarkExpired} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 9,
                backgroundColor: 'var(--bg-surface-soft)',
                border: '1px solid var(--border-light)',
                fontSize: 13,
              }}
            >
              <div style={{ fontWeight: 700 }}>{expiredModalBatch.productName}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                {bi('التشغيلة:', 'Batch:')} {expiredModalBatch.batchNumber} · {bi('المتاح:', 'Available:')} {expiredModalBatch.qty}
              </div>
            </div>

            <Input
              label={t('inv.writeOffQty')}
              type="number"
              min="1"
              max={expiredModalBatch.qty}
              value={expiredQtyStr}
              onChange={(e) => setExpiredQtyStr(e.target.value)}
              required
            />

            <Input
              label={t('inv.writeOffNote')}
              value={expiredNote}
              onChange={(e) => setExpiredNote(e.target.value)}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 8 }}>
              <Button type="button" variant="secondary" onClick={() => setExpiredModalBatch(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="danger" isLoading={isSubmittingExpired}>
                {t('inv.confirmWriteOff')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export default InventoryScreen;
