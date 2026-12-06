import React, { useState, useEffect } from 'react';
import {
  RotateCcw,
  Plus,
  Search,
  CheckCircle2,
  AlertCircle,
  FileText,
  DollarSign,
  RefreshCw,
  Package,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { GlassIcon } from '../../components/common/GlassIcon';
import { formatMoney } from '../../../shared/utils/money';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';
import { MESSAGES } from '../../lib/messages';
import { ReturnInvoice, RefundMethod, ReturnItemCondition } from '../../../shared/types/returns.types';
import { useUser } from '../../lib/UserContext';

export function ReturnsScreen(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  let currentUserId = 1;
  try {
    const userCtx = useUser();
    if (userCtx?.currentUser?.id) {
      currentUserId = userCtx.currentUser.id;
    }
  } catch {
    // If rendered outside UserProvider
  }
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // قائمة المرتجعات الحقيقية
  const [returns, setReturns] = useState<ReturnInvoice[]>([]);
  const [salesList, setSalesList] = useState<any[]>([]);

  // حقول تسجيل مرتجع جديد
  const [selectedSaleId, setSelectedSaleId] = useState<number | ''>('');
  const [selectedSaleDetails, setSelectedSaleDetails] = useState<any | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<number | ''>('');
  const [returnQty, setReturnQty] = useState<number>(1);
  const [condition, setCondition] = useState<ReturnItemCondition>('good');
  const [reason, setReason] = useState('رغبة العميل (بدون عيب)');
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('cash');
  const [returnWindowDays, setReturnWindowDays] = useState<number>(14);
  const [isCreditOnlySale, setIsCreditOnlySale] = useState<boolean>(false);

  const fetchReturnsData = async () => {
    setIsLoading(true);
    try {
      const electron = (window as any).electron;
      if (!electron) return;

      // قراءة سياسة فترة الإرجاع من الإعدادات
      if (electron.getSettings) {
        const setRes = await electron.getSettings();
        if (setRes?.success && setRes.data?.return_window_days) {
          const days = parseInt(setRes.data.return_window_days, 10);
          if (Number.isFinite(days) && days > 0) setReturnWindowDays(days);
        }
      }

      // 1. جلب المرتجعات
      if (electron.listReturns) {
        const retRes = await electron.listReturns();
        if (retRes?.success && Array.isArray(retRes.data)) {
          setReturns(retRes.data);
        } else {
          setReturns([]);
        }
      }

      // 2. جلب المبيعات المكتملة فقط (استبعاد الفواتير الملغاة)
      if (electron.listSales) {
        const salesRes = await electron.listSales({ status: 'completed', limit: 50 });
        if (salesRes?.success && Array.isArray(salesRes.data)) {
          setSalesList(salesRes.data.filter((s: any) => s.status !== 'voided'));
        }
      }
    } catch (err: any) {
      console.error(err);
      toastError('تعذر تحميل بيانات المرتجعات');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchReturnsData();
  }, []);

  // عند اختيار فاتورة مبيعات، جلب تفاصيل بنودها
  const handleSaleSelect = async (saleId: number) => {
    setSelectedSaleId(saleId);
    if (!saleId) {
      setSelectedSaleDetails(null);
      setSelectedItemId('');
      return;
    }
    setIsLoadingDetails(true);
    try {
      const electron = (window as any).electron;
      const getSaleFn = electron?.getSaleById || electron?.getSale;
      if (!getSaleFn) {
        console.error('getSaleById is not available on electron');
        return;
      }
      const res = await getSaleFn(saleId);
      if (res?.success && res.data) {
        setSelectedSaleDetails(res.data);
        // فحص ما إذا كانت الفاتورة آجلة بالكامل لتحويل طريقة الرد تلقائياً لخصم من مديونية العميل
        const payments: Array<{ method: string; amount: number }> = res.data.payments || [];
        const creditTotal = payments
          .filter((p) => p.method === 'credit')
          .reduce((s, p) => s + (p.amount || 0), 0);
        const nonCreditTotal = payments
          .filter((p) => p.method !== 'credit')
          .reduce((s, p) => s + (p.amount || 0), 0);
        const creditOnly = creditTotal > 0 && nonCreditTotal === 0 && Boolean(res.data.customer_id);
        setIsCreditOnlySale(creditOnly);
        setRefundMethod(creditOnly ? 'credit' : 'cash');
        if (res.data.items && res.data.items.length > 0) {
          setSelectedItemId(res.data.items[0].id);
          setReturnQty(1);
        } else {
          setSelectedItemId('');
        }
      } else {
        setSelectedSaleDetails(null);
        setSelectedItemId('');
        setIsCreditOnlySale(false);
      }
    } catch (err) {
      console.error('Error fetching sale details:', err);
      setSelectedSaleDetails(null);
      setSelectedItemId('');
    } finally {
      setIsLoadingDetails(false);
    }
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedSaleId || !selectedItemId || returnQty <= 0) {
      sounds.playError();
      toastError('يرجى تحديد فاتورة المبيعات والبند والكمية المراد إرجاعها');
      return;
    }

    try {
      const electron = (window as any).electron;
      const res = await electron.processReturn({
        sale_id: Number(selectedSaleId),
        user_id: currentUserId,
        refund_method: refundMethod,
        reason: reason.trim() || undefined,
        items: [
          {
            sale_item_id: Number(selectedItemId),
            qty: returnQty,
            condition,
          },
        ],
      });

      if (res?.success) {
        sounds.playSaleSuccess();
        toastSuccess('تم تسجيل المرتجع بنجاح وتحديث المخزون');
        setIsModalOpen(false);
        setSelectedSaleId('');
        setSelectedSaleDetails(null);
        setSelectedItemId('');
        setReturnQty(1);
        fetchReturnsData();
      } else {
        throw new Error(res?.error || 'فشل معالجة المرتجع');
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'حدث خطأ أثناء معالجة المرتجع');
    }
  };

  const totalRefunded = returns.reduce((sum, r) => sum + (r.total_refund || 0), 0);

  const filteredReturns = returns.filter((r) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.id.toString().includes(q) ||
      r.sale_id.toString().includes(q) ||
      r.reason?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="resp-screen-root" style={{ display: 'flex', flexDirection: 'column', gap: 18, height: '100%' }}>
      {/* بطاقات الإحصائيات العلوية */}
      <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>إجمالي المبالغ المستردة</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#EF4444', marginTop: 4 }}>
            {formatMoney(totalRefunded)}
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>عدد عمليات الإرجاع</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
            {returns.length} عملية
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>سياسة الإرجاع والاستبدال</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#10B981', marginTop: 4 }}>
            {returnWindowDays} يوماً مع إرجاع فوري للمخزون
          </div>
        </div>
      </div>

      {/* شريط الإجراءات والبحث */}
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
        <div style={{ flex: '1 1 220px', minWidth: 160, maxWidth: 360 }}>
          <Input
            placeholder="بحث برقم المرتجع أو الفاتورة..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            icon={<Search size={15} />}
          />
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            onClick={() => fetchReturnsData()}
            disabled={isLoading}
            style={{ height: 42, padding: '0 14px' }}
          >
            <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
          </Button>

          <Button
            variant="primary"
            onClick={() => {
              sounds.playClick();
              if (salesList.length === 0) {
                toastError('لا توجد فواتير مبيعات سابقة لإرجاعها');
                return;
              }
              setIsModalOpen(true);
            }}
            style={{ height: 42, padding: '0 18px' }}
          >
            <Plus size={16} />
            <span>تسجيل طلب مرتجع جديد</span>
          </Button>
        </div>
      </div>

      {/* جدول المرتجعات */}
      <div
        className="glass-card"
        style={{
          flex: 1,
          padding: 0,
          overflow: 'hidden',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderRadius: 14,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div className="resp-table-scroll" style={{ overflowY: 'auto', overflowX: 'auto', flex: 1 }}>
          {filteredReturns.length === 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 48,
                gap: 12,
                color: 'var(--text-muted)',
              }}
            >
              <RotateCcw size={42} opacity={0.4} color="var(--text-muted)" />
              <div style={{ fontSize: 15, fontWeight: 600 }}>لا توجد عمليات مرتجع مسجلة بعد</div>
              <div style={{ fontSize: 12 }}>
                عند إرجاع أي صنف مرتبط بفاتورة مبيعات، سيتم توثيقه وتعديل المخزون والخزنة آلياً هنا
              </div>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
              <thead>
                <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1px solid var(--border-light)' }}>
                  <th style={{ width: '10%', padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>رقم المرتجع</th>
                  <th style={{ width: '14%', padding: '12px 16px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>الفاتورة الأصلية</th>
                  <th style={{ width: '16%', padding: '12px 16px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>تاريخ المرتجع</th>
                  <th style={{ width: '16%', padding: '12px 16px', textAlign: 'left', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>المبلغ المسترد</th>
                  <th style={{ width: '14%', padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>طريقة الرد</th>
                  <th style={{ width: '30%', padding: '12px 16px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>سبب الإرجاع</th>
                </tr>
              </thead>
              <tbody>
                {filteredReturns.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      <span
                        style={{
                          fontFamily: 'monospace',
                          fontWeight: 700,
                          backgroundColor: 'rgba(235, 87, 87, 0.1)',
                          color: '#C53030',
                          padding: '3px 8px',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        RET-#{r.id}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 600 }}>
                      <span
                        style={{
                          fontFamily: 'monospace',
                          backgroundColor: 'var(--bg-surface-soft)',
                          padding: '3px 8px',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        فاتورة #{r.sale_id}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
                      {r.created_at?.slice(0, 16)}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'left', fontWeight: 700, fontSize: 14, color: '#962B34' }}>
                      {formatMoney(r.total_refund)}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                      <span className="badge badge-neutral">
                        {r.refund_method === 'cash' ? 'نقداً (كاش)' : r.refund_method === 'credit' ? 'رصيد دائن' : 'استبدال'}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
                      {r.reason || 'بدون إبداء سبب'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* نافذة تسجيل مرتجع جديد */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="تسجيل مرتجع مرتبط بفاتورة مبيعات"
        icon={<GlassIcon icon={RotateCcw} size="sm" variant="danger" />}
        width={540}
      >
        <form onSubmit={handleCreateReturn} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
              اختر فاتورة المبيعات الأصلية *
            </label>
            <select
              value={selectedSaleId}
              onChange={(e) => handleSaleSelect(Number(e.target.value))}
              className="in"
              style={{ height: 44, width: '100%' }}
              required
            >
              <option value="">-- اضغط لاختيار فاتورة البيع --</option>
              {salesList.map((s) => (
                <option key={s.id} value={s.id}>
                  فاتورة #{s.invoice_no || s.invoice_number || s.seq_no || s.id} - بتاريخ {s.created_at?.slice(0, 10)} - بقيمة {formatMoney(s.total)}
                </option>
              ))}
            </select>
          </div>

          {isLoadingDetails ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px 0', fontSize: 13, color: 'var(--text-muted)' }}>
              <RefreshCw size={15} className="animate-spin" />
              <span>جاري تحميل أصناف وبنود الفاتورة...</span>
            </div>
          ) : selectedSaleDetails ? (
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
                اختر الصنف المراد إرجاعه من الفاتورة *
              </label>
              {selectedSaleDetails.items && selectedSaleDetails.items.length > 0 ? (
                <select
                  value={selectedItemId}
                  onChange={(e) => {
                    const itemId = Number(e.target.value);
                    setSelectedItemId(itemId);
                    const it = selectedSaleDetails.items.find((x: any) => x.id === itemId);
                    if (it) {
                      setReturnQty((prev) => Math.min(prev, it.qty));
                    }
                  }}
                  className="in"
                  style={{ height: 44, width: '100%' }}
                  required
                >
                  {selectedSaleDetails.items.map((it: any) => {
                    const showVariant = it.variant_name && !['الافتراضي', 'افتراضي', 'default'].includes(it.variant_name.trim().toLowerCase());
                    return (
                      <option key={it.id} value={it.id}>
                        {it.product_name} {showVariant ? `(${it.variant_name})` : ''} - الكمية المباعة: {it.qty} - السعر: {formatMoney(it.unit_price)}
                      </option>
                    );
                  })}
                </select>
              ) : (
                <div style={{ fontSize: 13, color: '#C53030', padding: '6px 0' }}>
                  لا توجد أصناف في هذه الفاتورة
                </div>
              )}
            </div>
          ) : selectedSaleId ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>
              اختر الفاتورة لعرض بنودها
            </div>
          ) : null}

          <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
                الكمية المراد إرجاعها *
              </label>
              <Input
                type="number"
                min="1"
                max={
                  selectedSaleDetails?.items?.find((it: any) => it.id === selectedItemId)?.qty?.toString() || '99'
                }
                value={returnQty.toString()}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10) || 1;
                  const itemMax = selectedSaleDetails?.items?.find((it: any) => it.id === selectedItemId)?.qty || 99;
                  setReturnQty(Math.min(Math.max(1, val), itemMax));
                }}
                required
              />
              {selectedSaleDetails?.items?.find((it: any) => it.id === selectedItemId) && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                  أقصى كمية مسموح بها: {selectedSaleDetails.items.find((it: any) => it.id === selectedItemId).qty} قطعة
                </div>
              )}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
                حالة المنتج المرتجع *
              </label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as any)}
                className="in"
                style={{ height: 44, width: '100%' }}
              >
                <option value="good">سليم (يعود للمخزون الصالح)</option>
                <option value="damaged">تالف / هالك (لا يعود للبيع)</option>
              </select>
            </div>
          </div>

          <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
                طريقة رد المبلغ للعميل *
              </label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as any)}
                className="in"
                style={{ height: 44, width: '100%' }}
              >
                {!isCreditOnlySale && <option value="cash">نقداً من الدرج (كاش)</option>}
                <option value="credit">رصيد دائن / خصم من مديونية العميل</option>
              </select>
              {isCreditOnlySale && (
                <div style={{ fontSize: 11, color: '#D97706', marginTop: 4, fontWeight: 600 }}>
                  فاتورة آجلة: يتم خصم قيمة المرتجع من مديونية العميل تلقائياً
                </div>
              )}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 5 }}>
                سبب الإرجاع
              </label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثال: عيب صناعة / استبدال بموديل آخر"
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
            <Button type="submit" variant="primary" style={{ flex: 1, height: 44 }}>
              <CheckCircle2 size={16} />
              <span>اعتماد المرتجع واسترداد القيمة</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                sounds.playClick();
                setIsModalOpen(false);
              }}
              style={{ width: 100, height: 44 }}
            >
              إلغاء
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default ReturnsScreen;
