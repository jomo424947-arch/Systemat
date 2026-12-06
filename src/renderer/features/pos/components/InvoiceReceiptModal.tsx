import React, { useState, useEffect, useRef } from 'react';
import {
  Printer,
  X,
  CheckCircle2,
  FileText,
  MapPin,
  Phone,
} from 'lucide-react';
import { Button } from '../../../components/common/Button';
import { GlassIcon } from '../../../components/common/GlassIcon';
import { formatMoney } from '../../../../shared/utils/money';
import { generateCode128Svg } from '../../../../shared/utils/barcode';
import { Sale } from '../../../../shared/types/sales.types';
import { sounds } from '../../../lib/sounds';
import { useToast } from '../../../components/common/ToastContext';
import { useSystemat } from '../../../lib/SystematContext';
import { formatDateTimeArabic } from '../../../lib/formatters';

interface InvoiceReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  sale: Sale | null;
  onNewSale?: () => void;
  autoPrint?: boolean;
}

export function InvoiceReceiptModal({
  isOpen,
  onClose,
  sale,
  onNewSale,
  autoPrint = false,
}: InvoiceReceiptModalProps): React.ReactElement | null {
  const { success: toastSuccess, error: toastError } = useToast();
  const { tenant, businessType } = useSystemat();
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSettingsLoaded, setIsSettingsLoaded] = useState(false);
  const [storeSettings, setStoreSettings] = useState({
    storeName: tenant?.store_name || 'Systemat',
    storeAddress: tenant?.store_address || '',
    storePhone: tenant?.store_phone || '',
    storeLogo: tenant?.store_logo || '',
    showLogo: true,
    showTaxNo: true,
    taxNumber: '',
    receiptHeader: 'أهلاً بكم في متجرنا',
    receiptFooter: 'شكراً لزيارتكم ونسعد بخدمتكم دائماً',
    returnWindowDays: 14,
    widthMm: 80,
  });

  const hasAutoPrintedRef = useRef(false);

  // جلب إعدادات المحل والعنوان والهاتف والشعار
  useEffect(() => {
    if (!isOpen) {
      setIsSettingsLoaded(false);
      return;
    }

    const fetchSettings = async () => {
      try {
        const electron = (window as any).electron;
        if (electron?.getSettings) {
          const res = await electron.getSettings();
          const map = res?.data ?? (res?.success === undefined ? res : null);
          if (map && typeof map === 'object') {
            setStoreSettings({
              storeName: map.store_name || tenant?.store_name || 'Systemat',
              storeAddress: map.store_address || tenant?.store_address || '',
              storePhone: map.store_phone || map.store_whatsapp || tenant?.store_phone || '',
              storeLogo: map.store_logo || tenant?.store_logo || '',
              showLogo: map.receipt_show_logo !== '0' && map.receipt_show_logo !== 'false',
              showTaxNo: map.receipt_show_tax_no !== '0' && map.receipt_show_tax_no !== 'false',
              taxNumber: map.tax_registration_no || map.tax_number || '',
              receiptHeader: map.receipt_header || 'أهلاً بكم في متجرنا',
              receiptFooter: map.receipt_footer || 'شكراً لزيارتكم ونسعد بخدمتكم دائماً',
              returnWindowDays: Math.max(0, Number(map.return_window_days ?? 14) || 0),
              widthMm: Number(map.receipt_width_mm) === 58 ? 58 : 80,
            });
          }
        }
      } catch (e) {
        console.warn('Failed to load store settings for receipt:', e);
      } finally {
        setIsSettingsLoaded(true);
      }
    };

    fetchSettings();
  }, [isOpen, tenant]);

  // طباعة تلقائية في الخلفية بدون تعليق الواجهة بعد التأكد من اكتمال تحميل الإعدادات
  useEffect(() => {
    if (isOpen && sale && autoPrint && isSettingsLoaded && !hasAutoPrintedRef.current) {
      hasAutoPrintedRef.current = true;
      handleThermalPrint(true);
    }
    if (!isOpen) {
      hasAutoPrintedRef.current = false;
      setIsSettingsLoaded(false);
    }
  }, [isOpen, sale, autoPrint, isSettingsLoaded]);

  if (!isOpen || !sale) return null;

  // الحسابات
  const items = sale.items || [];
  const payments = sale.payments || [];
  const totalPaid = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
  const changeDue = Math.max(0, totalPaid - sale.total);
  const totalQty = items.reduce((sum, it) => sum + (it.qty || 1), 0);

  // باركود الفاتورة SVG
  const barcodeSvgHtml = generateCode128Svg(sale.invoice_no || `INV-${sale.id}`, 36);

  // طباعة الإيصال الحراري عبر محرك الطابعة بدون تعليق
  const handleThermalPrint = async (silent = false) => {
    if (isPrinting) return;
    setIsPrinting(true);
    try {
      if (!silent) sounds.playClick();
      const electron = (window as any).electron;
      if (electron?.printReceipt) {
        const res = await electron.printReceipt(sale.id);
        if (res?.success) {
          sounds.playSaleSuccess();
          toastSuccess(`تم إرسال الفاتورة #${sale.invoice_no} للطابعة الحرارية`);
        } else {
          sounds.playError();
          toastError(res?.error || 'تعذر إرسال الفاتورة للطابعة الحرارية، تحقق من تشغيل الطابعة وتوصيل الكابل');
        }
      } else {
        window.print();
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'فشلت الطباعة الحرارية');
    } finally {
      setIsPrinting(false);
    }
  };

  // طباعة نافذة النظام القياسية A4 / PDF
  const handleSystemPrint = () => {
    sounds.playClick();
    window.print();
  };

  const handleFinish = () => {
    sounds.playClick();
    if (onNewSale) {
      onNewSale();
    }
    onClose();
  };

  // طريقة الدفع (دعم كافة الوسائل والدفع المختلط)
  const getPaymentMethodLabel = () => {
    const uniqueMethods = Array.from(new Set(payments.map((p) => p.method)));
    if (uniqueMethods.length === 0) return 'نقدي (كاش)';
    const labels: Record<string, string> = {
      cash: 'نقدي (كاش)',
      card: 'بطاقة مصرفية / شبكة',
      wallet: 'محفظة إلكترونية',
      credit: 'آجل (على الحساب)',
    };
    if (uniqueMethods.length > 1) {
      return `دفع مختلط (${uniqueMethods.map((m) => labels[m] || m).join(' + ')})`;
    }
    return labels[uniqueMethods[0]] || uniqueMethods[0];
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        direction: 'rtl',
      }}
    >
      <div
        className="glass-card animate-scale-up"
        style={{
          width: '100%',
          maxWidth: 580,
          maxHeight: '92vh',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: 20,
          boxShadow: '0 25px 60px -15px rgba(0, 0, 0, 0.5)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '1.5px solid var(--border-light)',
        }}
      >
        {/* شريط الإجراءات والترويسة العلوية */}
        <div
          style={{
            padding: '14px 20px',
            backgroundColor: 'var(--bg-surface-soft)',
            borderBottom: '1.5px solid var(--border-light)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GlassIcon icon={FileText} size="sm" variant="gold" />
            <div>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-main)' }}>
                معاينة الفاتورة قبل الطباعة
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                رقم الفاتورة: <strong style={{ fontFamily: 'monospace', color: '#111827' }}>#{sale.invoice_no}</strong>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              padding: 6,
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#E5E7EB')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            <X size={20} />
          </button>
        </div>

        {/* جسم الإيصال والورقة الحرارية المصممة لمحاكاة الإيصال الحقيقي */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px 24px',
            backgroundColor: '#F3F4F6',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          {/* ورقة الإيصال الحراري الفاخرة */}
          <div
            id="receipt-print-area"
            style={{
              width: '100%',
              maxWidth: 420,
              backgroundColor: '#FFFFFF',
              borderRadius: 14,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0,0,0,0.05)',
              border: '1px solid #E5E7EB',
              padding: '24px 20px',
              color: '#111827',
              fontSize: 12,
              lineHeight: 1.5,
              position: 'relative',
            }}
          >
            {/* 1. الشعار والترويسة */}
            <div style={{ textAlign: 'center', marginBottom: 12 }}>
              {storeSettings.showLogo && storeSettings.storeLogo && (
                <div
                  style={{
                    width: 60,
                    height: 60,
                    borderRadius: 12,
                    margin: '0 auto 8px auto',
                    overflow: 'hidden',
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={storeSettings.storeLogo}
                    alt={storeSettings.storeName}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                    }}
                  />
                </div>
              )}

              <div
                style={{
                  fontSize: 18,
                  fontWeight: 900,
                  color: '#111827',
                  letterSpacing: '-0.3px',
                }}
              >
                {storeSettings.storeName}
              </div>

              {storeSettings.storeAddress && (
                <div style={{ fontSize: 11.5, color: '#4B5563', marginTop: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <MapPin size={12} color="#6B7280" />
                  <span>{storeSettings.storeAddress}</span>
                </div>
              )}

              {storeSettings.storePhone && (
                <div style={{ fontSize: 11.5, color: '#4B5563', marginTop: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                  <Phone size={12} color="#6B7280" />
                  <span>هاتف: <strong>{storeSettings.storePhone}</strong></span>
                </div>
              )}

              {storeSettings.showTaxNo && storeSettings.taxNumber && (
                <div style={{ fontSize: 10.5, color: '#6B7280', marginTop: 1 }}>
                  الرقم الضريبي: <span style={{ fontFamily: 'monospace' }}>{storeSettings.taxNumber}</span>
                </div>
              )}

              {storeSettings.receiptHeader && (
                <div
                  style={{
                    display: 'inline-block',
                    margin: '8px auto 0 auto',
                    padding: '2px 12px',
                    borderRadius: 20,
                    border: '1px dashed #4B5563',
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: '#374151',
                    backgroundColor: '#F9FAFB',
                  }}
                >
                  ✦ {storeSettings.receiptHeader} ✦
                </div>
              )}
            </div>

            {/* فاصل مزدوج */}
            <div style={{ borderTop: '2.5px double #111827', margin: '10px 0' }} />

            {/* 2. بيانات الفاتورة والعملية */}
            <div
              style={{
                backgroundColor: '#F9FAFB',
                border: '1px solid #E5E7EB',
                borderRadius: 8,
                padding: '8px 12px',
                fontSize: 11.5,
                lineHeight: 1.6,
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#6B7280', fontWeight: 600 }}>رقم الفاتورة:</span>
                <span
                  style={{
                    fontFamily: 'monospace',
                    fontWeight: 800,
                    fontSize: 13,
                    backgroundColor: '#FFFFFF',
                    padding: '1px 8px',
                    borderRadius: 4,
                    border: '1px solid #D1D5DB',
                  }}
                >
                  {sale.invoice_no}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#6B7280', fontWeight: 600 }}>التاريخ والوقت:</span>
                <span style={{ fontWeight: 600, direction: 'ltr', fontFamily: 'Space Grotesk, sans-serif' }}>
                  {formatDateTimeArabic(sale.created_at)}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#6B7280', fontWeight: 600 }}>الكاشير:</span>
                <span style={{ fontWeight: 700 }}>{sale.cashier_name || 'كاشير المحل'}</span>
              </div>

              {sale.customer_name && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#6B7280', fontWeight: 600 }}>العميل:</span>
                  <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
                    {sale.customer_name} {sale.customer_phone ? `(${sale.customer_phone})` : ''}
                  </span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#6B7280', fontWeight: 600 }}>طريقة الدفع:</span>
                <span style={{ fontWeight: 700 }}>{getPaymentMethodLabel()}</span>
              </div>
            </div>

            {/* فاصل منقط */}
            <div style={{ borderTop: '1px dashed #D1D5DB', margin: '12px 0 8px 0' }} />

            {/* 3. جدول الأصناف */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5, marginBottom: 8 }}>
              <thead>
                <tr style={{ borderBottom: '1.5px solid #111827', background: '#F3F4F6' }}>
                  <th style={{ padding: '6px 4px', textAlign: 'right', width: '45%' }}>الصنف</th>
                  <th style={{ padding: '6px 4px', textAlign: 'center', width: '15%' }}>العدد</th>
                  <th style={{ padding: '6px 4px', textAlign: 'left', width: '20%' }}>السعر</th>
                  <th style={{ padding: '6px 4px', textAlign: 'left', width: '20%' }}>الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const hasVariant =
                    it.variant_name &&
                    !['الافتراضي', 'افتراضي', 'default', 'standard', 'عادي'].includes(
                      it.variant_name.trim().toLowerCase()
                    );

                  return (
                    <tr key={idx} style={{ borderBottom: '1px dotted #E5E7EB' }}>
                      <td style={{ padding: '6px 4px', textAlign: 'right' }}>
                        <div style={{ fontWeight: 700, color: '#111827' }}>{it.product_name}</div>
                        {hasVariant && (
                          <div style={{ fontSize: 10, color: '#6B7280', marginTop: 1 }}>
                            ▫ {it.variant_name}
                          </div>
                        )}
                        {it.serial_imei && (
                          <div
                            style={{
                              fontSize: 9.5,
                              color: '#374151',
                              fontFamily: 'monospace',
                              marginTop: 2,
                              direction: 'ltr',
                              textAlign: 'right',
                            }}
                          >
                            IMEI: {it.serial_imei}
                            {it.warranty_months ? ` | ضمان ${it.warranty_months} شهر` : ''}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '6px 4px', textAlign: 'center', fontWeight: 700, verticalAlign: 'top' }}>
                        {it.qty}
                      </td>
                      <td style={{ padding: '6px 4px', textAlign: 'left', verticalAlign: 'top' }}>
                        {formatMoney(it.unit_price)}
                      </td>
                      <td style={{ padding: '6px 4px', textAlign: 'left', fontWeight: 800, verticalAlign: 'top' }}>
                        {formatMoney(it.line_total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* 4. ملخص الكميات */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 11,
                color: '#4B5563',
                backgroundColor: '#F3F4F6',
                padding: '4px 8px',
                borderRadius: 4,
                marginBottom: 8,
                fontWeight: 600,
              }}
            >
              <span>عدد الأصناف: <strong>{items.length}</strong></span>
              <span>إجمالي القطع: <strong>{totalQty}</strong></span>
            </div>

            {/* 5. الإجماليات والخصومات */}
            <div style={{ fontSize: 12, lineHeight: 1.6, padding: '2px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#4B5563' }}>إجمالي الأصناف:</span>
                <span style={{ fontWeight: 600 }}>{formatMoney(sale.subtotal)}</span>
              </div>

              {sale.discount_amount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#DC2626', fontWeight: 600 }}>
                  <span>الخصم الممنوح:</span>
                  <span>{formatMoney(sale.discount_amount)}-</span>
                </div>
              )}

              {sale.tax_amount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4B5563' }}>
                  <span>ضريبة القيمة المضافة:</span>
                  <span>+{formatMoney(sale.tax_amount)}</span>
                </div>
              )}

              {/* الصافي المطلوب - شريط أسود فخم بارز */}
              <div
                style={{
                  backgroundColor: '#111827',
                  color: '#FFFFFF',
                  borderRadius: 6,
                  padding: '8px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  margin: '8px 0',
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 800 }}>الصافي المطلوب:</span>
                <span style={{ fontSize: 17, fontWeight: 900, letterSpacing: '-0.2px' }}>
                  {formatMoney(sale.total)}
                </span>
              </div>

              {/* تفاصيل المدفوع والباقي */}
              {totalPaid > 0 && (
                <div style={{ backgroundColor: '#F9FAFB', border: '1px dashed #D1D5DB', borderRadius: 6, padding: '6px 10px', marginTop: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                    <span style={{ color: '#4B5563' }}>المبلغ المدفوع:</span>
                    <span style={{ fontWeight: 700 }}>{formatMoney(totalPaid)}</span>
                  </div>

                  {changeDue > 0 && (
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 12,
                        fontWeight: 800,
                        color: '#15803D',
                        borderTop: '1px dotted #D1D5DB',
                        marginTop: 4,
                        paddingTop: 4,
                      }}
                    >
                      <span>المتبقي للعميل (الفكة):</span>
                      <span>{formatMoney(changeDue)}</span>
                    </div>
                  )}

                  {sale.notes && sale.notes.trim() && (
                    <div
                      style={{
                        fontSize: 10,
                        color: '#4B5563',
                        borderTop: '1px dotted #D1D5DB',
                        marginTop: 4,
                        paddingTop: 4,
                      }}
                    >
                      <strong>ملاحظات:</strong> {sale.notes.trim()}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 6. الباركود الخاص بالفاتورة */}
            <div style={{ textAlign: 'center', margin: '14px 0 8px 0' }}>
              <div dangerouslySetInnerHTML={{ __html: barcodeSvgHtml }} />
              <div
                style={{
                  fontFamily: 'monospace',
                  fontSize: 11.5,
                  fontWeight: 800,
                  letterSpacing: 2,
                  marginTop: 3,
                  color: '#111827',
                }}
              >
                * {sale.invoice_no} *
              </div>
            </div>

            {/* 7. التذييل وسياسة الاستبدال */}
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#111827', marginBottom: 4 }}>
                ✦ {storeSettings.receiptFooter} ✦
              </div>

              {storeSettings.returnWindowDays > 0 && (
                <div
                  style={{
                    fontSize: 9.5,
                    color: '#6B7280',
                    border: '1px dashed #9CA3AF',
                    borderRadius: 6,
                    padding: '6px 8px',
                    backgroundColor: '#F9FAFB',
                    lineHeight: 1.4,
                  }}
                >
                  <strong>سياسة الاستبدال والاسترجاع:</strong><br />
                  البضاعة المباعة تستبدل أو تسترجع خلال {storeSettings.returnWindowDays} يوماً مع إحضار أصل الفاتورة وبحالتها الأصلية.
                </div>
              )}

              <div style={{ fontSize: 9, color: '#9CA3AF', marginTop: 6 }}>
                {businessType === 'vet_pharmacy'
                  ? 'نظام إدارة الصيدليات البيطرية (Vetra) | Systemat'
                  : businessType === 'general_retail'
                  ? 'نظام إدارة المبيعات والمخزون (Systemat Retail)'
                  : 'نظام إدارة محلات الموبايلات والصيانة (Mobix) | Systemat'}
              </div>
            </div>
          </div>
        </div>

        {/* شريط الأزرار والإجراءات السفلي */}
        <div
          style={{
            padding: '14px 20px',
            backgroundColor: 'var(--bg-surface)',
            borderTop: '1.5px solid var(--border-light)',
            display: 'flex',
            gap: 10,
            alignItems: 'center',
          }}
        >
          {/* زر طباعة الإيصال الحراري الرئيسي */}
          <Button
            variant="success"
            onClick={() => handleThermalPrint(false)}
            isLoading={isPrinting}
            disabled={isPrinting}
            style={{
              flex: 1.4,
              height: 48,
              fontSize: 15,
              fontWeight: 800,
              gap: 8,
              boxShadow: '0 4px 14px rgba(33, 99, 61, 0.3)',
            }}
          >
            <Printer size={18} />
            <span>طباعة الإيصال الحراري ({storeSettings.widthMm}mm)</span>
          </Button>

          {/* زر طباعة عبر نافذة النظام القياسية */}
          <Button
            variant="secondary"
            onClick={handleSystemPrint}
            disabled={isPrinting}
            style={{
              flex: 1,
              height: 48,
              fontSize: 13.5,
              gap: 6,
            }}
          >
            <FileText size={16} />
            <span>طباعة A4 / PDF</span>
          </Button>

          {/* زر إنهاء أو عملية بيع جديدة */}
          <Button
            variant="primary"
            onClick={handleFinish}
            disabled={isPrinting}
            style={{
              flex: 1.1,
              height: 48,
              fontSize: 14,
              fontWeight: 700,
              gap: 6,
            }}
          >
            <CheckCircle2 size={17} />
            <span>إنهاء وفاتورة جديدة</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

export default InvoiceReceiptModal;
