import React, { useEffect, useRef, useState } from 'react';
import { Printer, X, Wrench, CheckCircle2, FileText } from 'lucide-react';
import { Button } from '../../../components/common/Button';
import { formatMoney } from '../../../../shared/utils/money';
import { RepairOrder } from '../../../../shared/types/repairs.types';
import { formatDateArabic, formatTimeArabic } from '../../../lib/formatters';
import { useSystemat } from '../../../lib/SystematContext';
import { useToast } from '../../../components/common/ToastContext';
import { sounds } from '../../../lib/sounds';

interface RepairReceiptModalProps {
  order: RepairOrder;
  onClose: () => void;
}

const DEFAULT_REPAIR_TERMS = [
  'المحل غير مسؤول عن الجهاز بعد مرور 30 يوماً من إبلاغ العميل بالجاهزية.',
  'يجب إبراز هذا الإيصال أو إثبات الشخصية عند استلام الجهاز.',
  'الضمان يسري على القطع المستبدلة فقط ولا يشمل سوء الاستخدام أو الكسر أو التعرض للسوائل.',
];

export function RepairReceiptModal({ order, onClose }: RepairReceiptModalProps): React.ReactElement {
  const { tenant } = useSystemat();
  const { success: toastSuccess, error: toastError } = useToast();
  const printRef = useRef<HTMLDivElement>(null);
  const [isThermalPrinting, setIsThermalPrinting] = useState(false);

  const [storeMeta, setStoreMeta] = useState({
    storeName: tenant?.store_name || 'مركز الصيانة',
    storeLogo: tenant?.store_logo || '',
    showLogo: true,
    storePhone: tenant?.store_phone || '',
    storeAddress: tenant?.store_address || '',
    header: 'مركز الصيانة المعتمد',
    terms: DEFAULT_REPAIR_TERMS,
  });

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const electron = (window as any).electron;
        if (electron?.getSettings) {
          const res = await electron.getSettings();
          const map = res?.data ?? (res?.success === undefined ? res : null);
          if (map && typeof map === 'object') {
            const customTerms = typeof map.repair_terms === 'string' && map.repair_terms.trim()
              ? map.repair_terms.split(/\r?\n/).map((s: string) => s.trim()).filter(Boolean)
              : DEFAULT_REPAIR_TERMS;
            setStoreMeta({
              storeName: map.store_name || tenant?.store_name || 'مركز الصيانة',
              storeLogo: map.store_logo || tenant?.store_logo || '',
              showLogo: map.receipt_show_logo !== '0' && map.receipt_show_logo !== 'false',
              storePhone: map.store_phone || map.store_whatsapp || tenant?.store_phone || '',
              storeAddress: map.store_address || tenant?.store_address || '',
              header: map.repair_receipt_header || 'مركز الصيانة المعتمد',
              terms: customTerms,
            });
          }
        }
      } catch {
        // ignore
      }
    };
    loadSettings();
  }, [tenant]);

  const isDelivered = order.status === 'delivered';
  const isCancelled = order.status === 'cancelled';

  const handleThermalPrint = async () => {
    if (isThermalPrinting) return;
    setIsThermalPrinting(true);
    try {
      sounds.playClick();
      const electron = (window as any).electron;
      if (electron?.printRepairReceipt) {
        const res = await electron.printRepairReceipt(order.id);
        if (res?.success) {
          sounds.playSaleSuccess();
          toastSuccess(`تم إرسال إيصال الصيانة ${order.repairCode} للطابعة الحرارية`);
          return;
        }
        sounds.playError();
        toastError(res?.error || 'تعذر الطباعة الحرارية، جرب طباعة A4/PDF');
        return;
      }
      window.print();
    } catch (err: any) {
      sounds.playError();
      toastError(err?.message || 'فشل إرسال الإيصال للطابعة');
    } finally {
      setIsThermalPrinting(false);
    }
  };

  const handleSystemPrint = () => {
    sounds.playClick();
    window.print();
  };

  let accessories: string[] = [];
  if (order.receivedAccessories) {
    try {
      accessories = JSON.parse(order.receivedAccessories);
    } catch {
      accessories = [];
    }
  }

  const deliverySettlementAmount = Math.max(0, order.paidAmount - order.depositAmount);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1200,
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          backgroundColor: 'var(--bg-surface)',
          border: `1px solid ${isDelivered ? '#34D399' : 'var(--color-primary)'}`,
          borderRadius: 16,
          width: '100%',
          maxWidth: 480,
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
          color: 'var(--text-main)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* شريط الإجراءات العلوي */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isDelivered ? <CheckCircle2 size={18} color="#34D399" /> : <Wrench size={18} color="var(--color-primary)" />}
            <span style={{ fontWeight: 700, fontSize: 15, color: isCancelled ? '#EF4444' : isDelivered ? '#34D399' : 'var(--color-primary)' }}>
              {isCancelled
                ? `إيصال إلغاء صيانة: ${order.repairCode}`
                : isDelivered
                  ? `فاتورة تسليم وضمان: ${order.repairCode}`
                  : `إيصال استلام صيانة: ${order.repairCode}`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" size="sm" onClick={handleThermalPrint} isLoading={isThermalPrinting}>
              <Printer size={15} />
              <span>حراري</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleSystemPrint}>
              <FileText size={15} />
              <span>PDF / A4</span>
            </Button>
            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                padding: 4,
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* جسم الإيصال القابل للطباعة والمعاينة */}
        <div style={{ overflowY: 'auto', padding: 18 }}>
          <div
            ref={printRef}
            id="repair-receipt-content"
            style={{
              backgroundColor: '#FFFFFF',
              color: '#000000',
              padding: '24px 20px',
              borderRadius: 8,
              fontSize: 12,
              fontFamily: "Tahoma, 'Segoe UI', Arial, sans-serif",
              lineHeight: 1.55,
              direction: 'rtl',
            }}
          >
            {/* ترويسة الإيصال */}
            <div style={{ textAlign: 'center', borderBottom: '1px dashed #666', paddingBottom: 12 }}>
              {storeMeta.showLogo && storeMeta.storeLogo && (
                <img
                  src={storeMeta.storeLogo}
                  alt={storeMeta.storeName}
                  style={{ width: 58, height: 58, objectFit: 'contain', margin: '0 auto 6px', borderRadius: 8 }}
                />
              )}
              <div style={{ fontSize: 17, fontWeight: 900, letterSpacing: 0.3 }}>{storeMeta.storeName}</div>
              {storeMeta.header && <div style={{ fontSize: 11, color: '#333' }}>{storeMeta.header}</div>}
              {storeMeta.storeAddress && <div style={{ fontSize: 10.5, color: '#555' }}>{storeMeta.storeAddress}</div>}
              {storeMeta.storePhone && (
                <div style={{ fontSize: 11, color: '#333', direction: 'ltr' }}>هاتف: {storeMeta.storePhone}</div>
              )}
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  marginTop: 6,
                  display: 'inline-block',
                  backgroundColor: isCancelled ? '#FEE2E2' : isDelivered ? '#D1FAE5' : '#FEF3C7',
                  color: isCancelled ? '#991B1B' : isDelivered ? '#065F46' : '#92400E',
                  padding: '2px 10px',
                  borderRadius: 4,
                }}
              >
                {isCancelled
                  ? 'إيصال إلغاء / تعذر إصلاح'
                  : isDelivered
                    ? 'فاتورة تسوية وضمان صيانة نهائي'
                    : 'إيصال استلام جهاز وقبض عربون'}
              </div>
            </div>

            {/* بيانات أمر الصيانة والعميل */}
            <div style={{ borderBottom: '1px dashed #666', padding: '10px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontWeight: 700 }}>رقم الصيانة:</span>
                <span style={{ fontWeight: 900, fontSize: 14 }}>{order.repairCode}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span>تاريخ الاستلام:</span>
                <span>{formatDateArabic(order.createdAt)} {formatTimeArabic(order.createdAt)}</span>
              </div>
              {isDelivered && order.deliveredAt && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontWeight: 700 }}>تاريخ التسليم:</span>
                  <span style={{ fontWeight: 700 }}>{formatDateArabic(order.deliveredAt)} {formatTimeArabic(order.deliveredAt)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontWeight: 700 }}>اسم العميل:</span>
                <span style={{ fontWeight: 700 }}>{order.customerName}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span>رقم الهاتف:</span>
                <span style={{ direction: 'ltr' }}>{order.customerPhone}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>المستلم / الفني:</span>
                <span>{order.technicianName || order.userName || storeMeta.storeName}</span>
              </div>
            </div>

            {/* بيانات الجهاز والعطل */}
            <div style={{ borderBottom: '1px dashed #666', padding: '10px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontWeight: 700 }}>الجهاز والموديل:</span>
                <span style={{ fontWeight: 800 }}>{order.deviceBrand} {order.deviceModel}</span>
              </div>
              {order.deviceColor && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>اللون:</span>
                  <span>{order.deviceColor}</span>
                </div>
              )}
              {order.imeiSerial && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>السيريال / IMEI:</span>
                  <span style={{ direction: 'ltr', fontSize: 11 }}>{order.imeiSerial}</span>
                </div>
              )}
              <div style={{ marginTop: 6, backgroundColor: '#f5f5f5', padding: 6, borderRadius: 4 }}>
                <span style={{ fontWeight: 700 }}>العطل المسجل: </span>
                <span>{order.reportedIssue}</span>
              </div>
              {accessories.length > 0 && (
                <div style={{ marginTop: 6, fontSize: 11 }}>
                  <span style={{ fontWeight: 700 }}>الملحقات المستلمة: </span>
                  <span>{accessories.join('، ')}</span>
                </div>
              )}
              {/* قطع الغيار المستهلكة إن وجدت */}
              {order.parts && order.parts.length > 0 && (
                <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dotted #ccc', fontSize: 11 }}>
                  <div style={{ fontWeight: 800, marginBottom: 3 }}>قطع الغيار المستبدلة:</div>
                  {order.parts.map((pt) => (
                    <div key={pt.id} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                      <span>{pt.itemName} × {pt.qty}</span>
                      <span style={{ fontWeight: 700 }}>{formatMoney(pt.qty * pt.unitPrice)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* الحسابات المالية */}
            <div style={{ borderBottom: '1px dashed #666', padding: '10px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span>إجمالي تكلفة الصيانة:</span>
                <span style={{ fontWeight: 800 }}>{formatMoney(order.totalCost || order.estimatedCost)}</span>
              </div>

              {order.depositAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>العربون المسدد مسبقاً:</span>
                  <span style={{ fontWeight: 700 }}>
                    {formatMoney(order.depositAmount)}
                    {order.depositInvoiceNo && ` (#${order.depositInvoiceNo})`}
                  </span>
                </div>
              )}

              {isDelivered && deliverySettlementAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>المسدد عند التسليم:</span>
                  <span style={{ fontWeight: 700 }}>
                    {formatMoney(deliverySettlementAmount)}
                    {order.deliveryInvoiceNo && ` (#${order.deliveryInvoiceNo})`}
                  </span>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 13,
                  marginTop: 6,
                  paddingTop: 6,
                  borderTop: '1px dashed #ccc',
                }}
              >
                <span style={{ fontWeight: 900 }}>
                  {isCancelled ? 'الحالة:' : isDelivered ? 'إجمالي المدفوع:' : 'المتبقي المستحق عند التسليم:'}
                </span>
                <span style={{ fontWeight: 900, color: isCancelled ? '#DC2626' : isDelivered ? '#059669' : '#000000' }}>
                  {isCancelled ? 'ملغي / تم رد العربون' : isDelivered ? formatMoney(order.paidAmount) : formatMoney(order.remainingAmount)}
                </span>
              </div>

              {isDelivered && (
                <div style={{ textAlign: 'center', marginTop: 4, color: '#059669', fontWeight: 800, fontSize: 11 }}>
                  ✓ خالص ومسدد بالكامل
                </div>
              )}

              {!isCancelled && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11 }}>
                  <span>فترة ضمان الصيانة:</span>
                  <span style={{ fontWeight: 800 }}>{order.warrantyDays} يوم ضد عيوب الإصلاح</span>
                </div>
              )}
            </div>

            {/* شروط الصيانة والتنبيهات */}
            <div style={{ paddingTop: 10, fontSize: 10, color: '#444' }}>
              <div style={{ fontWeight: 800, marginBottom: 4 }}>شروط الاستلام والضمان:</div>
              <ol style={{ paddingRight: 16, margin: 0 }}>
                {storeMeta.terms.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
              <div style={{ textAlign: 'center', marginTop: 12, fontWeight: 700, fontSize: 11 }}>
                شكراً لثقتكم في {storeMeta.storeName}
              </div>
            </div>
          </div>
        </div>

        {/* زر سفلي للإغلاق والطباعة */}
        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid var(--border-light)',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
          }}
        >
          <Button variant="secondary" size="sm" onClick={onClose}>
            إغلاق
          </Button>
          <Button variant="secondary" size="sm" onClick={handleSystemPrint}>
            <FileText size={15} />
            <span>طباعة A4 / PDF</span>
          </Button>
          <Button variant="primary" size="sm" onClick={handleThermalPrint} isLoading={isThermalPrinting}>
            <Printer size={15} />
            <span>طباعة حرارية</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
