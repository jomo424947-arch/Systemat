import React, { useState, useEffect } from 'react';
import {
  Wrench,
  X,
  Smartphone,
  User,
  Phone,
  Clock,
  Printer,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Package,
  Layers,
  History,
} from 'lucide-react';
import { Button } from '../../../components/common/Button';
import { Input } from '../../../components/common/Input';
import { ConfirmDialog } from '../../../components/common/ConfirmDialog';
import { formatMoney } from '../../../../shared/utils/money';
import {
  RepairOrder,
  RepairStatus,
  RepairPart,
} from '../../../../shared/types/repairs.types';
import { formatDateArabic, formatTimeArabic } from '../../../lib/formatters';
import { useToast } from '../../../components/common/ToastContext';
import { sounds } from '../../../lib/sounds';
import { api } from '../../../lib/api';
import { RepairReceiptModal } from './RepairReceiptModal';
import { DeliverRepairModal } from './DeliverRepairModal';

interface RepairDetailsModalProps {
  orderId: number;
  userId: number;
  shiftId?: number;
  onClose: () => void;
  onUpdate: () => void;
}

const STATUS_CONFIG: Record<
  RepairStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  received: { label: 'تم الاستلام', color: '#60A5FA', bg: 'rgba(96, 165, 250, 0.15)', border: '#3B82F6' },
  inspecting: { label: 'قيد الفحص', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)', border: '#D97706' },
  pending_approval: { label: 'بانتظار الموافقة', color: '#A855F7', bg: 'rgba(168, 85, 247, 0.15)', border: '#9333EA' },
  in_progress: { label: 'جاري الإصلاح', color: 'var(--color-primary)', bg: 'var(--color-primary-light)', border: 'var(--color-primary)' },
  ready: { label: 'جاهز للتسليم', color: '#10B981', bg: 'rgba(16, 185, 129, 0.15)', border: '#059669' },
  delivered: { label: 'تم التسليم والمحاسبة', color: '#34D399', bg: 'rgba(52, 211, 153, 0.15)', border: '#10B981' },
  cancelled: { label: 'ملغي / تعذر الإصلاح', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.15)', border: '#DC2626' },
};

const STATUS_STEPS: RepairStatus[] = [
  'received',
  'inspecting',
  'pending_approval',
  'in_progress',
  'ready',
  'delivered',
];

export function RepairDetailsModal({
  orderId,
  userId,
  shiftId,
  onClose,
  onUpdate,
}: RepairDetailsModalProps): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();

  const [order, setOrder] = useState<RepairOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showReceipt, setShowReceipt] = useState(false);
  const [showDeliverModal, setShowDeliverModal] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // حالة إضافة قطعة غيار
  const [showAddPart, setShowAddPart] = useState(false);
  const [partSearch, setPartSearch] = useState('');
  const [partResults, setPartResults] = useState<any[]>([]);
  const [selectedVariant, setSelectedVariant] = useState<any | null>(null);
  const [partQty, setPartQty] = useState('1');
  const [partPricePounds, setPartPricePounds] = useState('');
  const [isAddingPart, setIsAddingPart] = useState(false);

  // تكلفة المصنعية
  const [laborCostPounds, setLaborCostPounds] = useState('');
  const [isUpdatingLabor, setIsUpdatingLabor] = useState(false);

  const fetchOrder = async () => {
    try {
      const res = await api.getRepair(orderId);
      if (res?.success && res.data) {
        setOrder(res.data);
        setLaborCostPounds((res.data.laborCost / 100).toFixed(2));
      } else {
        toastError('تعذر جلب بيانات أمر الصيانة');
      }
    } catch (err: any) {
      toastError(err.message || 'خطأ في جلب بيانات أمر الصيانة');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOrder();
  }, [orderId]);

  const handleStatusChange = async (newStatus: RepairStatus) => {
    if (!order) return;
    if (order.status === 'delivered' || order.status === 'cancelled') return;
    if (newStatus === 'delivered') {
      setShowDeliverModal(true);
      return;
    }
    if (newStatus === 'cancelled') {
      setShowCancelConfirm(true);
      return;
    }
    await executeStatusChange(newStatus);
  };

  const executeStatusChange = async (newStatus: RepairStatus) => {
    if (!order) return;
    try {
      const res = await api.updateRepairStatus({
        id: order.id,
        status: newStatus,
        userId,
      });
      if (res?.success) {
        sounds.playSuccess();
        toastSuccess(`تم تحديث الحالة إلى: ${STATUS_CONFIG[newStatus].label}`);
        fetchOrder();
        onUpdate();
      } else {
        toastError(res?.error || 'تعذر تحديث الحالة');
      }
    } catch (err: any) {
      toastError(err.message || 'خطأ في تحديث الحالة');
    }
  };

  const handleSearchParts = async (query: string) => {
    setPartSearch(query);
    if (!query.trim()) {
      setPartResults([]);
      return;
    }
    try {
      const res = await api.searchProducts(query);
      if (res?.success && Array.isArray(res.data)) {
        setPartResults(res.data);
      }
    } catch {
      setPartResults([]);
    }
  };

  const handleSelectProduct = (product: any, specificVariant?: any) => {
    const variant = specificVariant || product.variants?.[0];
    if (!variant) return;
    const rawSalePrice = Number(variant.sale_price ?? variant.selling_price ?? variant.retail_price ?? 0);
    const batchUnitCost =
      variant.batches && variant.batches.length > 0
        ? Number(variant.batches[0]?.unit_cost ?? 0)
        : Number(variant.cost_price ?? 0);
    setSelectedVariant({
      ...variant,
      productName: product.name_ar,
      resolvedCost: batchUnitCost,
      resolvedVariantName: variant.name || variant.variant_name || '',
    });
    setPartPricePounds(((Number.isFinite(rawSalePrice) ? rawSalePrice : 0) / 100).toFixed(2));
    setPartResults([]);
  };

  const handleAddPartSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !selectedVariant) return;

    const qty = parseInt(partQty, 10);
    if (isNaN(qty) || qty <= 0) {
      toastError('يرجى إدخال كمية صحيحة');
      return;
    }

    const parsedPrice = parseFloat(partPricePounds);
    const unitPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Math.round(parsedPrice * 100) : 0;

    setIsAddingPart(true);
    try {
      const res = await api.addRepairPart({
        input: {
          repairId: order.id,
          variantId: selectedVariant.id,
          itemName: selectedVariant.resolvedVariantName
            ? `${selectedVariant.productName} - ${selectedVariant.resolvedVariantName}`
            : selectedVariant.productName,
          qty,
          unitCost: selectedVariant.resolvedCost || 0,
          unitPrice,
        },
        userId,
      });

      if (res?.success) {
        sounds.playSuccess();
        toastSuccess('تمت إضافة قطعة الغيار واحتساب التكلفة');
        setShowAddPart(false);
        setSelectedVariant(null);
        setPartSearch('');
        fetchOrder();
        onUpdate();
      } else {
        toastError(res?.error || 'تعذر إضافة قطعة الغيار');
      }
    } catch (err: any) {
      toastError(err.message || 'خطأ في إضافة قطعة الغيار');
    } finally {
      setIsAddingPart(false);
    }
  };

  const handleRemovePart = async (partId: number) => {
    try {
      const res = await api.removeRepairPart({ partId, userId });
      if (res?.success) {
        sounds.playSuccess();
        toastSuccess('تم حذف قطعة الغيار وتحديث الإجمالي');
        fetchOrder();
        onUpdate();
      } else {
        toastError(res?.error || 'تعذر حذف قطعة الغيار');
      }
    } catch (err: any) {
      toastError(err.message || 'خطأ أثناء الحذف');
    }
  };

  const handleUpdateLabor = async () => {
    if (!order || order.status === 'delivered' || order.status === 'cancelled') return;
    const parsedLabor = parseFloat(laborCostPounds);
    if (!Number.isFinite(parsedLabor) || parsedLabor < 0) {
      toastError('يرجى إدخال قيمة مصنعية صحيحة (0 أو أكبر)');
      return;
    }
    const labor = Math.round(parsedLabor * 100);
    setIsUpdatingLabor(true);
    try {
      const res = await api.updateRepair({
        id: order.id,
        input: { laborCost: labor },
        userId,
      });
      if (res?.success) {
        toastSuccess('تم تحديث أجر اليد والمصنعية');
        fetchOrder();
        onUpdate();
      } else {
        toastError(res?.error || 'تعذر تحديث المصنعية');
      }
    } catch (err: any) {
      toastError(err.message || 'تعذر تحديث المصنعية');
    } finally {
      setIsUpdatingLabor(false);
    }
  };

  if (isLoading || !order) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0,0,0,0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          color: 'var(--color-primary)',
        }}
      >
        جاري تحميل تفاصيل أمر الصيانة...
      </div>
    );
  }

  const currentStatusConf = STATUS_CONFIG[order.status];
  const isTerminal = order.status === 'delivered' || order.status === 'cancelled';

  return (
    <>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: 16,
        }}
        onClick={onClose}
      >
        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 16,
            width: '100%',
            maxWidth: 840,
            maxHeight: '92vh',
            display: 'flex',
            flexDirection: 'column',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
            color: 'var(--text-main)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* شريط العنوان العلوي */}
          <div
            style={{
              padding: '16px 22px',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  backgroundColor: 'var(--color-primary-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Wrench size={22} color="var(--color-primary)" />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontWeight: 800, fontSize: 17, color: 'var(--color-primary)' }}>
                    أمر صيانة: {order.repairCode}
                  </span>
                  <span
                    style={{
                      backgroundColor: currentStatusConf.bg,
                      color: currentStatusConf.color,
                      border: `1px solid ${currentStatusConf.border}`,
                      padding: '2px 10px',
                      borderRadius: 12,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {currentStatusConf.label}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {order.deviceBrand} {order.deviceModel} • {order.customerName} ({order.customerPhone})
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Button variant="outline" size="sm" onClick={() => setShowReceipt(true)}>
                <Printer size={15} style={{ marginLeft: 4 }} />
                طباعة الإيصال
              </Button>
              <button
                onClick={onClose}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 6,
                }}
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* محتوى التفاصيل */}
          <div style={{ overflowY: 'auto', padding: '20px 22px', flex: 1, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* مسار مراحل الصيانة (Workflow Pipeline) */}
            <div
              style={{
                backgroundColor: 'var(--bg-app)',
                border: '1px solid var(--border-light)',
                borderRadius: 12,
                padding: '14px 18px',
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 10 }}>
                مراحل الصيانة: اضغط للترقية الفورية للحالة
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                {STATUS_STEPS.map((step) => {
                  const conf = STATUS_CONFIG[step];
                  const isCurrent = order.status === step;
                  return (
                    <button
                      key={step}
                      disabled={isTerminal && !isCurrent}
                      onClick={() => handleStatusChange(step)}
                      style={{
                        flex: 1,
                        minWidth: 110,
                        padding: '8px 10px',
                        borderRadius: 8,
                        fontSize: 12,
                        fontWeight: isCurrent ? 800 : 600,
                        backgroundColor: isCurrent ? conf.bg : 'var(--bg-surface)',
                        border: `1px solid ${isCurrent ? conf.border : 'var(--border-light)'}`,
                        color: isCurrent ? conf.color : 'var(--text-secondary)',
                        cursor: isTerminal && !isCurrent ? 'not-allowed' : 'pointer',
                        opacity: isTerminal && !isCurrent ? 0.45 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {isCurrent && <CheckCircle2 size={14} />}
                      <span>{conf.label}</span>
                    </button>
                  );
                })}
                <button
                  disabled={isTerminal}
                  onClick={() => handleStatusChange('cancelled')}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: order.status === 'cancelled' ? 800 : 500,
                    backgroundColor: order.status === 'cancelled' ? 'rgba(239,68,68,0.15)' : 'var(--bg-surface)',
                    border: '1px solid #EF4444',
                    color: '#EF4444',
                    cursor: isTerminal ? 'not-allowed' : 'pointer',
                    opacity: isTerminal && order.status !== 'cancelled' ? 0.45 : 1,
                  }}
                >
                  إلغاء / تعذر
                </button>
              </div>
            </div>

            {/* بطاقات معلومات الجهاز والحسابات */}
            <div className="resp-split-2" style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 16 }}>
              {/* بطاقة تفاصيل الجهاز */}
              <div
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-primary)', marginBottom: 12 }}>
                  مواصفات الجهاز وملاحظات العطل
                </div>
                <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>الماركة والموديل: </span>
                    <span style={{ fontWeight: 700 }}>{order.deviceBrand} {order.deviceModel}</span>
                  </div>
                  {order.deviceColor && (
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>اللون: </span>
                      <span>{order.deviceColor}</span>
                    </div>
                  )}
                  {order.imeiSerial && (
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--text-muted)' }}>السيريال / IMEI: </span>
                      <span style={{ direction: 'ltr', display: 'inline-block', fontWeight: 600 }}>{order.imeiSerial}</span>
                    </div>
                  )}
                  {order.passcodePattern && (
                    <div>
                      <span style={{ color: 'var(--text-muted)' }}>رمز القفل: </span>
                      <span style={{ fontWeight: 800, color: 'var(--color-primary)' }}>{order.passcodePattern}</span>
                    </div>
                  )}
                  <div>
                    <span style={{ color: 'var(--text-muted)' }}>تاريخ الاستلام: </span>
                    <span>{formatDateArabic(order.createdAt)}</span>
                  </div>
                </div>

                <div
                  style={{
                    marginTop: 12,
                    backgroundColor: 'var(--bg-surface)',
                    padding: 10,
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 700, color: '#F87171', marginBottom: 4 }}>العطل المشروح:</div>
                  <div>{order.reportedIssue}</div>
                </div>

                {order.deviceCondition && (
                  <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)' }}>
                    <span style={{ fontWeight: 600 }}>حالة الجهاز: </span>
                    {order.deviceCondition}
                  </div>
                )}
              </div>

              {/* بطاقة الحساب المالي والمدفوعات */}
              <div
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 12,
                  padding: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-primary)', marginBottom: 12 }}>
                    الحساب المالي للصيانة
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-muted)' }}>قطع الغيار:</span>
                      <span style={{ fontWeight: 700 }}>{formatMoney(order.partsCost)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--text-muted)' }}>المصنعية (أجر اليد):</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          disabled={isTerminal}
                          value={laborCostPounds}
                          onChange={(e) => setLaborCostPounds(e.target.value)}
                          style={{
                            width: 75,
                            padding: '3px 6px',
                            backgroundColor: 'var(--bg-surface)',
                            border: '1px solid var(--border-light)',
                            borderRadius: 6,
                            color: 'var(--text-main)',
                            fontSize: 12,
                            textAlign: 'center',
                            opacity: isTerminal ? 0.6 : 1,
                          }}
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleUpdateLabor}
                          disabled={isUpdatingLabor || isTerminal}
                          style={{ padding: '3px 8px', fontSize: 11 }}
                        >
                          حفظ
                        </Button>
                      </div>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        borderTop: '1px solid var(--border-light)',
                        paddingTop: 8,
                        fontWeight: 800,
                        fontSize: 15,
                        color: 'var(--color-primary)',
                      }}
                    >
                      <span>التكلفة الإجمالية:</span>
                      <span>{formatMoney(order.totalCost)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#10B981' }}>
                      <span>العربون / المدفوع:</span>
                      <span style={{ fontWeight: 700 }}>{formatMoney(order.paidAmount)}</span>
                    </div>
                    {order.depositInvoiceNo && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', borderTop: '1px dashed var(--bg-surface-soft)', paddingTop: 4 }}>
                        <span>فاتورة العربون:</span>
                        <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>#{order.depositInvoiceNo}</span>
                      </div>
                    )}
                    {order.deliveryInvoiceNo && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                        <span>فاتورة التسليم والمحاسبة:</span>
                        <span style={{ fontWeight: 700, color: '#34D399' }}>#{order.deliveryInvoiceNo}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: 'rgba(255, 184, 0, 0.1)',
                    border: '1px dashed var(--color-primary)',
                    borderRadius: 8,
                    padding: 10,
                    textAlign: 'center',
                    marginTop: 12,
                  }}
                >
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>المبلغ المتبقي للتحصيل عند التسليم:</div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: order.remainingAmount > 0 ? 'var(--color-primary)' : '#34D399', marginTop: 2 }}>
                    {formatMoney(order.remainingAmount)}
                  </div>
                </div>

                {order.status !== 'delivered' && order.status !== 'cancelled' && (
                  <Button
                    variant="primary"
                    size="sm"
                    style={{
                      backgroundColor: '#10B981',
                      borderColor: '#10B981',
                      color: '#FFFFFF',
                      fontWeight: 800,
                      width: '100%',
                      marginTop: 10,
                      padding: '8px 12px',
                    }}
                    onClick={() => setShowDeliverModal(true)}
                  >
                    <CheckCircle2 size={16} style={{ marginLeft: 6 }} />
                    <span>تسليم الجهاز والمحاسبة {order.remainingAmount > 0 ? `(${formatMoney(order.remainingAmount)})` : ''}</span>
                  </Button>
                )}
              </div>
            </div>

            {/* قسم قطع الغيار المستهلكة */}
            <div
              style={{
                backgroundColor: 'var(--bg-app)',
                border: '1px solid var(--border-light)',
                borderRadius: 12,
                padding: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Package size={16} />
                  <span>قطع الغيار المستهلكة من المخزون ({order.parts?.length || 0})</span>
                </div>
                {order.status !== 'delivered' && order.status !== 'cancelled' && (
                  <Button variant="outline" size="sm" onClick={() => setShowAddPart(true)}>
                    <Plus size={14} style={{ marginLeft: 4 }} />
                    إضافة قطعة غيار
                  </Button>
                )}
              </div>

              {/* نافذة فرعية لإضافة قطعة الغيار */}
              {showAddPart && (
                <div
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--color-primary)',
                    borderRadius: 8,
                    padding: 14,
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--color-primary)', marginBottom: 8 }}>
                    بحث واختيار قطعة الغيار من المخزون:
                  </div>
                  <div style={{ position: 'relative' }}>
                    <Input
                      placeholder="ابحث باسم الشاشة أو البطارية أو الكود..."
                      value={partSearch}
                      onChange={(e) => handleSearchParts(e.target.value)}
                    />
                    {partResults.length > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          top: '100%',
                          right: 0,
                          left: 0,
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border-light)',
                          borderRadius: 8,
                          maxHeight: 180,
                          overflowY: 'auto',
                          zIndex: 10,
                          marginTop: 4,
                          boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.5)',
                        }}
                      >
                        {partResults.flatMap((p) =>
                          (p.variants && p.variants.length > 0 ? p.variants : [null]).map((v: any, vIdx: number) => {
                            if (!v) return null;
                            const vPrice = Number(v.sale_price ?? v.selling_price ?? v.retail_price ?? 0);
                            const vName = v.name || v.variant_name || '';
                            const showVName = vName && vName !== 'الافتراضي';
                            return (
                              <div
                                key={`${p.id}-${v.id || vIdx}`}
                                onClick={() => handleSelectProduct(p, v)}
                                style={{
                                  padding: '8px 12px',
                                  borderBottom: '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  fontSize: 12,
                                }}
                              >
                                <span>
                                  {p.name_ar} {showVName ? `(${vName})` : ''}{' '}
                                  <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                                    [متاح: {v.total_stock ?? 0}]
                                  </span>
                                </span>
                                <span style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                                  {formatMoney(vPrice)}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>

                  {selectedVariant && (
                    <form onSubmit={handleAddPartSubmit} style={{ marginTop: 12 }}>
                      <div style={{ fontSize: 12, marginBottom: 8, color: '#34D399' }}>
                        القطعة المحددة: {selectedVariant.productName} ({selectedVariant.resolvedVariantName || 'أساسي'}) — المتاح بالمخزون: {selectedVariant.total_stock ?? 0}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'flex-end' }}>
                        <div>
                          <label style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            الكمية
                          </label>
                          <Input
                            type="number"
                            min="1"
                            value={partQty}
                            onChange={(e) => setPartQty(e.target.value)}
                            required
                          />
                        </div>
                        <div>
                          <label style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block', marginBottom: 4 }}>
                            سعر البيع على العميل (ج.م)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            value={partPricePounds}
                            onChange={(e) => setPartPricePounds(e.target.value)}
                            required
                          />
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button variant="primary" size="sm" type="submit" disabled={isAddingPart}>
                            تأكيد الإضافة
                          </Button>
                          <Button variant="outline" size="sm" type="button" onClick={() => setShowAddPart(false)}>
                            إلغاء
                          </Button>
                        </div>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* جدول قطع الغيار */}
              {!order.parts || order.parts.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '16px 0', color: 'var(--text-muted)', fontSize: 12 }}>
                  لم يتم استهلاك أي قطع غيار في هذا الجهاز حتى الآن.
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-light)', color: 'var(--text-muted)', textAlign: 'right' }}>
                      <th style={{ padding: '8px 10px' }}>اسم القطعة</th>
                      <th style={{ padding: '8px 10px' }}>الكمية</th>
                      <th style={{ padding: '8px 10px' }}>سعر الوحدة</th>
                      <th style={{ padding: '8px 10px' }}>الإجمالي</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>إجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.parts.map((p) => (
                      <tr key={p.id} style={{ borderBottom: '1px solid var(--bg-surface-soft)' }}>
                        <td style={{ padding: '8px 10px', fontWeight: 600 }}>{p.itemName}</td>
                        <td style={{ padding: '8px 10px' }}>{p.qty}</td>
                        <td style={{ padding: '8px 10px' }}>{formatMoney(p.unitPrice)}</td>
                        <td style={{ padding: '8px 10px', color: 'var(--color-primary)', fontWeight: 700 }}>
                          {formatMoney(p.qty * p.unitPrice)}
                        </td>
                        <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                          {!isTerminal && (
                            <button
                              onClick={() => handleRemovePart(p.id)}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: '#EF4444',
                                cursor: 'pointer',
                                padding: 4,
                              }}
                              title="حذف القطعة"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* سجل تاريخ الحالات والرقابة */}
            {order.logs && order.logs.length > 0 && (
              <div
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-primary)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <History size={15} />
                  <span>سجل تغييرات الحالة ومراحل الورشة</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {order.logs.map((log) => (
                    <div
                      key={log.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 11,
                        padding: '6px 10px',
                        backgroundColor: 'var(--bg-surface)',
                        borderRadius: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
                          {STATUS_CONFIG[log.newStatus as RepairStatus]?.label || log.newStatus}
                        </span>
                        {log.note && <span style={{ color: 'var(--text-secondary)' }}>- {log.note}</span>}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }}>
                        بواسطة {log.userName || 'النظام'} • {formatDateArabic(log.createdAt)} {formatTimeArabic(log.createdAt)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showReceipt && (
        <RepairReceiptModal order={order} onClose={() => setShowReceipt(false)} />
      )}

      {showDeliverModal && order && (
        <DeliverRepairModal
          order={order}
          userId={userId}
          shiftId={shiftId}
          onClose={() => setShowDeliverModal(false)}
          onSuccess={(deliveredOrder) => {
            setShowDeliverModal(false);
            setOrder(deliveredOrder);
            onUpdate();
            setShowReceipt(true);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={showCancelConfirm}
        title="تأكيد إلغاء أمر الصيانة"
        message={`هل أنت متأكد من إلغاء أمر الصيانة #${order.repairCode}؟ سيتم استرجاع كافة قطع الغيار المستهلكة إلى المخزون وإلغاء فاتورة العربون ورد أي مبلغ مدفوع للعميل.`}
        confirmLabel="نعم، إلغاء الأمر"
        cancelLabel="تراجع"
        isDangerous
        onConfirm={() => {
          setShowCancelConfirm(false);
          executeStatusChange('cancelled');
        }}
        onCancel={() => setShowCancelConfirm(false)}
      />
    </>
  );
}
