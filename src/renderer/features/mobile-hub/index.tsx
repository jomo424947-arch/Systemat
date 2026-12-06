import React, { useState, useEffect } from 'react';
import {
  Wallet,
  Smartphone,
  ShieldCheck,
  Plus,
  Search,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  CheckCircle2,
  Printer,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { Modal } from '../../components/common/Modal';
import { GlassIcon } from '../../components/common/GlassIcon';
import { useToast } from '../../components/common/ToastContext';
import { useUser } from '../../lib/UserContext';
import { useSystemat } from '../../lib/SystematContext';
import { formatMoney } from '../../../shared/utils/money';
import { sounds } from '../../lib/sounds';
import { api } from '../../lib/api';

const WALLET_LABELS: Record<string, string> = {
  vodafone_cash: 'فودافون كاش',
  instapay: 'إنستاباي (InstaPay)',
  orange_cash: 'أورنج كاش',
  etisalat_cash: 'اتصالات كاش',
  we_pay: 'وي باي (WE Pay)',
  other: 'محفظة أخرى',
};

const SERIAL_STATUS_LABELS: Record<string, { label: string; badgeClass: string }> = {
  in_stock: { label: 'متاح بالمخزن', badgeClass: 'badge badge-success' },
  sold: { label: 'مباع', badgeClass: 'badge badge-neutral' },
  in_repair: { label: 'في الصيانة', badgeClass: 'badge badge-warning' },
  returned: { label: 'مرتجع / تالف', badgeClass: 'badge badge-danger' },
  reserved: { label: 'محجوز', badgeClass: 'badge badge-info' },
};

const SERIAL_CONDITION_LABELS: Record<string, string> = {
  new: 'جديد',
  used_like_new: 'مستعمل كسر زيرو',
  used_good: 'مستعمل بحالة جيدة',
  used_fair: 'مستعمل مقبول',
  used: 'مستعمل',
};

export function MobileHubScreen(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  const { currentUser } = useUser();
  const { bi, tenant } = useSystemat();

  const [activeTab, setActiveTab] = useState<'wallets' | 'used' | 'serials'>('wallets');
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Wallets State
  const [walletTxs, setWalletTxs] = useState<any[]>([]);
  const [walletSummary, setWalletSummary] = useState<any>(null);
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [walletType, setWalletType] = useState('vodafone_cash');
  const [walletTxType, setWalletTxType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [walletPhone, setWalletPhone] = useState('');
  const [walletAmountStr, setWalletAmountStr] = useState('');
  const [walletFeeStr, setWalletFeeStr] = useState('');
  const [walletNotes, setWalletNotes] = useState('');

  // Used Phones State
  const [usedList, setUsedList] = useState<any[]>([]);
  const [isUsedModalOpen, setIsUsedModalOpen] = useState(false);
  const [sellerName, setSellerName] = useState('');
  const [sellerNid, setSellerNid] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [deviceBrand, setDeviceBrand] = useState('Apple');
  const [deviceModel, setDeviceModel] = useState('');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [serialNo, setSerialNo] = useState('');
  const [deviceCond, setDeviceCond] = useState('مستعمل كسر زيرو');
  const [usedNotes, setUsedNotes] = useState('');
  const [buyPriceStr, setBuyPriceStr] = useState('');
  const [sellPriceStr, setSellPriceStr] = useState('');
  const [deductCash, setDeductCash] = useState(true);
  const [addToStock, setAddToStock] = useState(true);
  const [contractPreview, setContractPreview] = useState<any | null>(null);

  // Serials State
  const [serials, setSerials] = useState<any[]>([]);
  const [isSerialModalOpen, setIsSerialModalOpen] = useState(false);
  const [availableProducts, setAvailableProducts] = useState<any[]>([]);
  const [serialVariantId, setSerialVariantId] = useState<string>('');
  const [serialImei1, setSerialImei1] = useState('');
  const [serialImei2, setSerialImei2] = useState('');
  const [serialNumberInput, setSerialNumberInput] = useState('');
  const [serialCondition, setSerialCondition] = useState<'new' | 'used_like_new' | 'used_good' | 'used_fair'>('new');
  const [serialBattery, setSerialBattery] = useState('');
  const [serialWarranty, setSerialWarranty] = useState('12');
  const [serialNotes, setSerialNotes] = useState('');

  const loadData = async (overrideQuery?: string) => {
    setIsLoading(true);
    try {
      const q = (overrideQuery !== undefined ? overrideQuery : searchQuery).trim();

      if (activeTab === 'wallets') {
        const [listRes, sumRes] = await Promise.all([
          api.listWalletTransactions?.({ search: q || undefined, limit: 100 }),
          api.getWalletsSummary?.(),
        ]);
        if (listRes?.success) setWalletTxs(listRes.data || []);
        if (sumRes?.success) setWalletSummary(sumRes.data || null);
      } else if (activeTab === 'used') {
        const res = await api.listUsedPhonePurchases?.({ search: q || undefined, limit: 100 });
        if (res?.success) setUsedList(res.data || []);
      } else {
        const res = q
          ? await api.searchSerials?.(q)
          : await api.listSerials?.({ limit: 100 });
        if (res?.success) setSerials(res.data || []);
      }
    } catch (err: any) {
      toastError(err?.message || bi('تعذر تحميل البيانات', 'Failed to load data'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTab]);

  const openSerialModal = async () => {
    setIsSerialModalOpen(true);
    try {
      const res = await api.searchProducts?.('', { limit: 200 });
      if (res?.success && Array.isArray(res.data)) {
        setAvailableProducts(res.data);
        if (!serialVariantId && res.data[0]?.variants?.[0]?.id) {
          setSerialVariantId(String(res.data[0].variants[0].id));
        }
      }
    } catch {
      // ignore
    }
  };

  const handleCreateSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    const vId = parseInt(serialVariantId, 10);
    if (!vId) {
      toastError(bi('يرجى اختيار الصنف أولاً', 'Please select a product variant'));
      return;
    }
    if (!serialImei1.trim()) {
      toastError(bi('يرجى إدخال رقم IMEI الأساسي', 'Primary IMEI is required'));
      return;
    }
    if (serialImei2.trim() && serialImei2.trim() === serialImei1.trim()) {
      toastError(bi('رقم IMEI الثاني لا يمكن أن يطابق الأول', 'IMEI 2 cannot equal IMEI 1'));
      return;
    }
    const batteryVal = serialBattery.trim() !== '' ? parseInt(serialBattery, 10) : null;
    if (batteryVal !== null && (isNaN(batteryVal) || batteryVal < 0 || batteryVal > 100)) {
      toastError(bi('نسبة البطارية يجب أن تكون بين 0 و 100', 'Battery health must be 0-100'));
      return;
    }
    const warrantyVal = Math.max(0, parseInt(serialWarranty, 10) || 0);
    try {
      const res = await api.createSerial?.({
        input: {
          variantId: vId,
          imei1: serialImei1.trim(),
          imei2: serialImei2.trim() || undefined,
          serialNo: serialNumberInput.trim() || undefined,
          condition: serialCondition,
          batteryHealth: batteryVal ?? undefined,
          warrantyMonths: warrantyVal,
          notes: serialNotes.trim() || undefined,
        },
        userId: currentUser?.id || 1,
      });
      if (!res?.success) throw new Error(res?.error || 'تعذر تسجيل السيريال');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم تسجيل السيريال / IMEI في المخزون بنجاح', 'IMEI registered successfully'));
      setIsSerialModalOpen(false);
      setSerialImei1('');
      setSerialImei2('');
      setSerialNumberInput('');
      setSerialBattery('');
      setSerialWarranty('12');
      setSerialNotes('');
      loadData();
    } catch (err: any) {
      toastError(err?.message || 'تعذر تسجيل السيريال');
    }
  };

  const handleChangeSerialStatus = async (serialId: number, nextStatus: string) => {
    try {
      const res = await api.updateSerialStatus?.({ id: serialId, status: nextStatus as any });
      if (!res?.success) throw new Error(res?.error || 'تعذر تحديث حالة الجهاز');
      sounds.playSuccess();
      toastSuccess(bi('تم تحديث حالة الجهاز بنجاح', 'Device status updated'));
      loadData();
    } catch (err: any) {
      toastError(err?.message || 'تعذر تحديث الحالة');
    }
  };

  const handleCreateWalletTx = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round((parseFloat(walletAmountStr) || 0) * 100);
    const fee = Math.round((parseFloat(walletFeeStr) || 0) * 100);
    if (amt <= 0) {
      toastError(bi('يرجى إدخال مبلغ صحيح أكبر من الصفر', 'Enter a valid amount'));
      return;
    }
    if (fee < 0) {
      toastError(bi('العمولة لا يمكن أن تكون سالبة', 'Fee cannot be negative'));
      return;
    }
    if (walletTxType === 'cash_out' && fee > amt) {
      toastError(bi('لا يمكن أن تتجاوز العمولة مبلغ السحب النقدي', 'Commission cannot exceed cash-out amount'));
      return;
    }
    try {
      const res = await api.createWalletTransaction?.({
        wallet_type: walletType,
        tx_type: walletTxType,
        customer_phone: walletPhone.trim() || null,
        amount: amt,
        fee_commission: fee,
        notes: walletNotes.trim() || null,
      });
      if (!res?.success) throw new Error(res?.error || 'فشل تسجيل المعاملة');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم تسجيل معاملة المحفظة وتحديث الخزنة بنجاح', 'Wallet transaction recorded'));
      setIsWalletModalOpen(false);
      setWalletAmountStr('');
      setWalletFeeStr('');
      setWalletPhone('');
      setWalletNotes('');
      loadData();
    } catch (err: any) {
      toastError(err?.message || 'حدث خطأ');
    }
  };

  const handleCreateUsedPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    const buyPiasters = Math.round((parseFloat(buyPriceStr) || 0) * 100);
    const sellPiasters = Math.round((parseFloat(sellPriceStr) || 0) * 100);
    if (buyPiasters <= 0) {
      toastError(bi('يرجى إدخال سعر شراء صحيح أكبر من الصفر', 'Purchase price must be greater than 0'));
      return;
    }
    if (sellPiasters < 0) {
      toastError(bi('سعر البيع المقترح لا يمكن أن يكون سالباً', 'Suggested sale price cannot be negative'));
      return;
    }
    if (imei2.trim() && imei2.trim() === imei1.trim()) {
      toastError(bi('رقم IMEI الثاني لا يمكن أن يطابق الأول', 'IMEI 2 cannot equal IMEI 1'));
      return;
    }
    try {
      const res = await api.createUsedPhonePurchase?.({
        seller_name: sellerName.trim(),
        seller_national_id: sellerNid.trim() || null,
        seller_phone: sellerPhone.trim(),
        device_brand: deviceBrand.trim(),
        device_model: deviceModel.trim(),
        imei_1: imei1.trim(),
        imei_2: imei2.trim() || null,
        serial_no: serialNo.trim() || null,
        device_condition: deviceCond.trim(),
        notes: usedNotes.trim() || null,
        purchase_price: buyPiasters,
        suggested_sale_price: sellPiasters || buyPiasters,
        deduct_from_cash: deductCash,
        add_to_inventory: addToStock,
      });
      if (!res?.success) throw new Error(res?.error || 'فشل حفظ عقد الشراء');
      sounds.playSaleSuccess();
      toastSuccess(bi('تم توثيق عقد شراء الجهاز المستعمل وإدخاله للمخزون بنجاح', 'Used phone contract saved'));
      setIsUsedModalOpen(false);
      setContractPreview(res.data);
      setSellerName('');
      setSellerNid('');
      setSellerPhone('');
      setDeviceModel('');
      setImei1('');
      setImei2('');
      setSerialNo('');
      setUsedNotes('');
      setBuyPriceStr('');
      setSellPriceStr('');
      loadData();
    } catch (err: any) {
      toastError(err?.message || 'تعذر حفظ العقد');
    }
  };

  return (
    <div className="resp-screen-root" style={{ display: 'flex', flexDirection: 'column', gap: 16, height: '100%' }}>
      {/* التبويبات الرئيسية لمركز الموبايلات */}
      <div
        className="glass-card"
        style={{
          padding: '12px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            variant={activeTab === 'wallets' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('wallets')}
            style={{ height: 40 }}
          >
            <Wallet size={16} />
            <span>{bi('المحافظ الإلكترونية', 'Electronic Wallets')}</span>
          </Button>
          <Button
            variant={activeTab === 'used' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('used')}
            style={{ height: 40 }}
          >
            <Smartphone size={16} />
            <span>{bi('شراء الأجهزة المستعملة', 'Used Phones Trade-In')}</span>
          </Button>
          <Button
            variant={activeTab === 'serials' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('serials')}
            style={{ height: 40 }}
          >
            <ShieldCheck size={16} />
            <span>{bi('سجل السيريال والضمان (IMEI)', 'IMEI & Serials')}</span>
          </Button>
        </div>

        <div className="resp-toolbar-wrap" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 200px', minWidth: 180 }}>
            <Input
              placeholder={bi('بحث برقم الهاتف أو IMEI أو الاسم...', 'Search phone, IMEI, name...')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadData()}
              icon={<Search size={14} />}
            />
          </div>
          <Button variant="secondary" onClick={() => loadData()} disabled={isLoading} style={{ height: 40, padding: '0 12px' }}>
            <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
          </Button>
          {activeTab === 'wallets' && (
            <Button variant="primary" onClick={() => setIsWalletModalOpen(true)} style={{ height: 40 }}>
              <Plus size={16} />
              <span>{bi('معاملة محفظة جديدة', 'New Wallet Tx')}</span>
            </Button>
          )}
          {activeTab === 'used' && (
            <Button variant="primary" onClick={() => setIsUsedModalOpen(true)} style={{ height: 40 }}>
              <Plus size={16} />
              <span>{bi('عقد شراء جهاز مستعمل', 'New Trade-In')}</span>
            </Button>
          )}
          {activeTab === 'serials' && (
            <Button variant="primary" onClick={openSerialModal} style={{ height: 40 }}>
              <Plus size={16} />
              <span>{bi('تسجيل سيريال / IMEI جديد', 'Register IMEI')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* محتوى تبويب المحافظ الإلكترونية */}
      {activeTab === 'wallets' && (
        <>
          <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            <div className="glass-card" style={{ padding: 16, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>إجمالي التحويل للعملاء (وارد كاش)</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#10B981', marginTop: 4 }}>
                {formatMoney(walletSummary?.total_cash_in || 0)}
              </div>
            </div>
            <div className="glass-card" style={{ padding: 16, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>إجمالي السحب للعملاء (صادر كاش)</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#EF4444', marginTop: 4 }}>
                {formatMoney(walletSummary?.total_cash_out || 0)}
              </div>
            </div>
            <div className="glass-card" style={{ padding: 16, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>أرباح العمولات المحققة</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
                {formatMoney(walletSummary?.total_commissions || 0)}
              </div>
            </div>
            <div className="glass-card" style={{ padding: 16, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>عدد العمليات</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-main)', marginTop: 4 }}>
                {walletSummary?.transactions_count || 0} عملية
              </div>
            </div>
          </div>

          <div className="glass-card" style={{ flex: 1, overflow: 'auto', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', padding: 0 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
              <thead>
                <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1px solid var(--border-light)' }}>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>المحفظة</th>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>النوع</th>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>رقم العميل</th>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>المبلغ</th>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>العمولة</th>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>ملاحظات</th>
                  <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>التاريخ</th>
                </tr>
              </thead>
              <tbody>
                {walletTxs.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                      لا توجد معاملات محافظ مسجلة بعد
                    </td>
                  </tr>
                ) : (
                  walletTxs.map((tx) => (
                    <tr key={tx.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      <td style={{ padding: '10px 14px', fontWeight: 700 }}>{WALLET_LABELS[tx.wallet_type] || tx.wallet_type}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span className={tx.tx_type === 'cash_in' ? 'badge badge-success' : 'badge badge-danger'}>
                          {tx.tx_type === 'cash_in' ? 'تحويل للعميل (وارد كاش)' : 'سحب للعميل (صادر كاش)'}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', fontFamily: 'monospace' }}>{tx.customer_phone || '---'}</td>
                      <td style={{ padding: '10px 14px', fontWeight: 800 }}>{formatMoney(tx.amount)}</td>
                      <td style={{ padding: '10px 14px', fontWeight: 700, color: '#10B981' }}>{formatMoney(tx.fee_commission || 0)}</td>
                      <td style={{ padding: '10px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>{tx.notes || '---'}</td>
                      <td style={{ padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)' }}>{tx.created_at?.slice(0, 16)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* محتوى تبويب الأجهزة المستعملة */}
      {activeTab === 'used' && (
        <div className="glass-card" style={{ flex: 1, overflow: 'auto', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', padding: 0 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
            <thead>
              <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1px solid var(--border-light)' }}>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>كود العقد</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>الجهاز والـ IMEI</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>البائع والرقم القومي</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>سعر الشراء</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>سعر البيع المقترح</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>العقد</th>
              </tr>
            </thead>
            <tbody>
              {usedList.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                    لا توجد عقود شراء أجهزة مستعملة مسجلة بعد
                  </td>
                </tr>
              ) : (
                usedList.map((item) => (
                  <tr key={item.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                    <td style={{ padding: '10px 14px', fontFamily: 'monospace', fontWeight: 800, color: 'var(--color-primary)' }}>
                      {item.purchase_code}
                    </td>
                    <td style={{ padding: '10px 14px' }}>
                      <div style={{ fontWeight: 700 }}>{item.device_brand} {item.device_model}</div>
                      <div style={{ fontSize: 11.5, fontFamily: 'monospace', color: 'var(--text-muted)' }}>IMEI: {item.imei_1}</div>
                    </td>
                    <td style={{ padding: '10px 14px' }}>
                      <div style={{ fontWeight: 600 }}>{item.seller_name} ({item.seller_phone})</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>الرقم القومي: {item.seller_national_id || 'غير مسجل'}</div>
                    </td>
                    <td style={{ padding: '10px 14px', fontWeight: 800, color: '#EF4444' }}>{formatMoney(item.purchase_price)}</td>
                    <td style={{ padding: '10px 14px', fontWeight: 800, color: '#10B981' }}>{formatMoney(item.suggested_sale_price)}</td>
                    <td style={{ padding: '10px 14px' }}>
                      <Button variant="secondary" onClick={() => setContractPreview(item)} style={{ height: 32, padding: '0 10px', fontSize: 12 }}>
                        <FileText size={14} />
                        <span>إقرار الشراء</span>
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* محتوى تبويب السيريالات والضمان */}
      {activeTab === 'serials' && (
        <div className="glass-card" style={{ flex: 1, overflow: 'auto', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', padding: 0 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
            <thead>
              <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1px solid var(--border-light)' }}>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>المنتج والحالة</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>IMEI / السيريال</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>حالة المخزون</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>الضمان والفاتورة</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)' }}>تاريخ الإضافة</th>
                <th style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center' }}>تغيير الحالة</th>
              </tr>
            </thead>
            <tbody>
              {serials.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
                    لا توجد أرقام IMEI مسجلة حالياً
                  </td>
                </tr>
              ) : (
                serials.map((s) => {
                  const stInfo = SERIAL_STATUS_LABELS[s.status] || { label: s.status, badgeClass: 'badge badge-neutral' };
                  const todayIso = new Date().toISOString().slice(0, 10);
                  const isWarrantyActive = s.warrantyExpiresAt ? s.warrantyExpiresAt >= todayIso : null;
                  return (
                    <tr key={s.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontWeight: 700 }}>
                          {s.productName || '---'} {s.variantName && s.variantName !== 'الافتراضي' ? `(${s.variantName})` : ''}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          {SERIAL_CONDITION_LABELS[s.condition] || s.condition}
                          {s.batteryHealth != null ? ` • بطارية ${s.batteryHealth}%` : ''}
                        </div>
                      </td>
                      <td style={{ padding: '10px 14px', fontFamily: 'monospace', fontWeight: 700 }}>
                        <div>{s.imei1}</div>
                        {s.imei2 && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>IMEI2: {s.imei2}</div>}
                        {s.serialNo && <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>S/N: {s.serialNo}</div>}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span className={stInfo.badgeClass}>{stInfo.label}</span>
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: 12 }}>
                        <div style={{ fontWeight: 700 }}>{s.warrantyMonths || 0} شهر</div>
                        {s.invoiceNo && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            فاتورة #{s.invoiceNo}{s.customerName ? ` • ${s.customerName}` : ''}
                          </div>
                        )}
                        {s.warrantyExpiresAt && (
                          <div style={{ fontSize: 11, fontWeight: 700, color: isWarrantyActive ? '#10B981' : '#EF4444' }}>
                            {isWarrantyActive ? `ساري حتى ${s.warrantyExpiresAt}` : `منتهي (${s.warrantyExpiresAt})`}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)' }}>{s.createdAt?.slice(0, 16)}</td>
                      <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                        <select
                          className="in"
                          value={s.status}
                          onChange={(e) => handleChangeSerialStatus(s.id, e.target.value)}
                          style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                        >
                          <option value="in_stock">متاح بالمخزن</option>
                          <option value="reserved">محجوز</option>
                          <option value="in_repair">في الصيانة</option>
                          <option value="sold">مباع</option>
                          <option value="returned">مرتجع / تالف</option>
                        </select>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* مودال معاملة محفظة إلكترونية */}
      <Modal
        isOpen={isWalletModalOpen}
        onClose={() => setIsWalletModalOpen(false)}
        title="تسجيل معاملة محفظة إلكترونية"
        icon={<GlassIcon icon={Wallet} size="sm" variant="brand" />}
        width={480}
      >
        <form onSubmit={handleCreateWalletTx} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>المحفظة</label>
              <select className="in" value={walletType} onChange={(e) => setWalletType(e.target.value)} style={{ width: '100%', height: 42 }}>
                {Object.entries(WALLET_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>نوع العملية</label>
              <select className="in" value={walletTxType} onChange={(e) => setWalletTxType(e.target.value as any)} style={{ width: '100%', height: 42 }}>
                <option value="cash_in">تحويل للعميل (استلام كاش)</option>
                <option value="cash_out">سحب من العميل (صرف كاش)</option>
              </select>
            </div>
          </div>
          <Input placeholder="رقم محفظة / هاتف العميل" value={walletPhone} onChange={(e) => setWalletPhone(e.target.value)} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input type="number" min="0" step="any" placeholder="المبلغ الأساسي *" value={walletAmountStr} onChange={(e) => setWalletAmountStr(e.target.value)} required />
            <Input type="number" min="0" step="any" placeholder="عمولة المحل" value={walletFeeStr} onChange={(e) => setWalletFeeStr(e.target.value)} />
          </div>
          {parseFloat(walletAmountStr) > 0 && (
            <div style={{ padding: '8px 12px', borderRadius: 8, backgroundColor: 'var(--bg-app)', border: '1px dashed var(--border-light)', fontSize: 12, color: 'var(--text-secondary)' }}>
              {walletTxType === 'cash_in'
                ? `صافي ما يدخل الدرج النقدي: ${formatMoney(Math.round(((parseFloat(walletAmountStr) || 0) + Math.max(0, parseFloat(walletFeeStr) || 0)) * 100))}`
                : `صافي ما يُصرف للعميل من الدرج: ${formatMoney(Math.max(0, Math.round(((parseFloat(walletAmountStr) || 0) - Math.max(0, parseFloat(walletFeeStr) || 0)) * 100)))}`}
            </div>
          )}
          <Input placeholder="ملاحظات / رقم المرجع" value={walletNotes} onChange={(e) => setWalletNotes(e.target.value)} />
          <Button type="submit" variant="primary" style={{ height: 44, marginTop: 6 }}>
            <CheckCircle2 size={16} />
            <span>حفظ المعاملة وتحديث الخزنة</span>
          </Button>
        </form>
      </Modal>

      {/* مودال شراء جهاز مستعمل */}
      <Modal
        isOpen={isUsedModalOpen}
        onClose={() => setIsUsedModalOpen(false)}
        title="توثيق عقد شراء جهاز مستعمل (KYC)"
        icon={<GlassIcon icon={Smartphone} size="sm" variant="gold" />}
        width={560}
      >
        <form onSubmit={handleCreateUsedPhone} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input placeholder="اسم البائع بالكامل *" value={sellerName} onChange={(e) => setSellerName(e.target.value)} required />
            <Input placeholder="رقم هاتف البائع *" value={sellerPhone} onChange={(e) => setSellerPhone(e.target.value)} required />
          </div>
          <Input placeholder="الرقم القومي للبائع (14 رقماً)" value={sellerNid} onChange={(e) => setSellerNid(e.target.value)} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input placeholder="الماركة (مثل Apple / Samsung) *" value={deviceBrand} onChange={(e) => setDeviceBrand(e.target.value)} required />
            <Input placeholder="الموديل (مثل iPhone 13 Pro) *" value={deviceModel} onChange={(e) => setDeviceModel(e.target.value)} required />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input placeholder="رقم IMEI الأساسي *" value={imei1} onChange={(e) => setImei1(e.target.value)} required />
            <Input placeholder="رقم IMEI الثاني (اختياري)" value={imei2} onChange={(e) => setImei2(e.target.value)} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input placeholder="السيريال S/N (اختياري)" value={serialNo} onChange={(e) => setSerialNo(e.target.value)} />
            <Input placeholder="حالة الجهاز (بطارية، خدوش...)" value={deviceCond} onChange={(e) => setDeviceCond(e.target.value)} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input type="number" min="0" step="any" placeholder="سعر الشراء *" value={buyPriceStr} onChange={(e) => setBuyPriceStr(e.target.value)} required />
            <Input type="number" min="0" step="any" placeholder="سعر البيع المقترح" value={sellPriceStr} onChange={(e) => setSellPriceStr(e.target.value)} />
          </div>
          <Input placeholder="ملاحظات إضافية (اختياري)" value={usedNotes} onChange={(e) => setUsedNotes(e.target.value)} />
          <div style={{ display: 'flex', gap: 16, fontSize: 13 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={deductCash} onChange={(e) => setDeductCash(e.target.checked)} />
              <span>خصم سعر الشراء نقداً من الدرج</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={addToStock} onChange={(e) => setAddToStock(e.target.checked)} />
              <span>إضافة الجهاز تلقائياً للمخزون والـ IMEI</span>
            </label>
          </div>
          <Button type="submit" variant="primary" style={{ height: 44, marginTop: 6 }}>
            <CheckCircle2 size={16} />
            <span>اعتماد عقد الشراء</span>
          </Button>
        </form>
      </Modal>

      {/* مودال معاينة وطباعة إقرار شراء مستعمل */}
      <Modal
        isOpen={Boolean(contractPreview)}
        onClose={() => setContractPreview(null)}
        title={`إقرار بيع وشراء جهاز مستعمل — ${contractPreview?.purchase_code || ''}`}
        width={520}
      >
        {contractPreview && (
          <div id="kyc-contract-print-area" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13.5, lineHeight: 1.7 }}>
            <div style={{ textAlign: 'center', fontWeight: 800, fontSize: 16 }}>
              {tenant?.store_name || 'إقرار استلام وشراء جهاز مستعمل'}
            </div>
            <p style={{ margin: 0 }}>
              أقر أنا / <strong>{contractPreview.seller_name}</strong>، الحامل للرقم القومي رقم:{' '}
              <strong>{contractPreview.seller_national_id || '____________'}</strong> وهاتف رقم:{' '}
              <strong>{contractPreview.seller_phone}</strong>، بأنني بعت وتنازلت عن الجهاز الموضح أدناه بكامل إرادتي وأنه ملكي الخاص وخالٍ من أي التزامات قانونية:
            </p>
            <div style={{ padding: 12, borderRadius: 10, backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-light)' }}>
              <div><strong>الجهاز:</strong> {contractPreview.device_brand} {contractPreview.device_model}</div>
              <div><strong>رقم IMEI 1:</strong> <span style={{ fontFamily: 'monospace' }}>{contractPreview.imei_1}</span></div>
              {contractPreview.imei_2 && (
                <div><strong>رقم IMEI 2:</strong> <span style={{ fontFamily: 'monospace' }}>{contractPreview.imei_2}</span></div>
              )}
              {contractPreview.serial_no && (
                <div><strong>السيريال S/N:</strong> <span style={{ fontFamily: 'monospace' }}>{contractPreview.serial_no}</span></div>
              )}
              <div><strong>الحالة:</strong> {contractPreview.device_condition || 'مستعمل'}</div>
              <div><strong>المبلغ المدفوع:</strong> {formatMoney(contractPreview.purchase_price)}</div>
              <div><strong>التاريخ:</strong> {contractPreview.created_at?.slice(0, 16)}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
              <div>توقيع البائع: _______________</div>
              <div>توقيع المستلم ({currentUser?.display_name || ''}): _______________</div>
            </div>
            <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <Button variant="primary" onClick={() => window.print()}>
                <Printer size={15} />
                <span>طباعة الإقرار</span>
              </Button>
              <Button variant="secondary" onClick={() => setContractPreview(null)}>إغلاق</Button>
            </div>
          </div>
        )}
      </Modal>
      {/* مودال تسجيل سيريال / IMEI جديد */}
      <Modal
        isOpen={isSerialModalOpen}
        onClose={() => setIsSerialModalOpen(false)}
        title="تسجيل سيريال / IMEI لجهاز بالمخزون"
        icon={<GlassIcon icon={ShieldCheck} size="sm" variant="brand" />}
        width={520}
      >
        <form onSubmit={handleCreateSerial} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>الصنف المرتبط *</label>
            <select
              className="in"
              value={serialVariantId}
              onChange={(e) => setSerialVariantId(e.target.value)}
              style={{ width: '100%', height: 42 }}
              required
            >
              <option value="">-- اختر الهاتف / الجهاز --</option>
              {availableProducts.flatMap((p: any) =>
                (p.variants || []).map((v: any) => (
                  <option key={v.id} value={v.id}>
                    {p.name_ar} {v.name && v.name !== 'الافتراضي' ? `(${v.name})` : ''} — متاح: {v.total_stock ?? 0}
                  </option>
                ))
              )}
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input placeholder="رقم IMEI الأساسي *" value={serialImei1} onChange={(e) => setSerialImei1(e.target.value)} required />
            <Input placeholder="رقم IMEI الثاني (اختياري)" value={serialImei2} onChange={(e) => setSerialImei2(e.target.value)} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input placeholder="السيريال S/N (اختياري)" value={serialNumberInput} onChange={(e) => setSerialNumberInput(e.target.value)} />
            <select
              className="in"
              value={serialCondition}
              onChange={(e) => setSerialCondition(e.target.value as any)}
              style={{ width: '100%', height: 42 }}
            >
              <option value="new">جديد</option>
              <option value="used_like_new">مستعمل كسر زيرو</option>
              <option value="used_good">مستعمل بحالة جيدة</option>
              <option value="used_fair">مستعمل مقبول</option>
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Input type="number" min="0" max="100" placeholder="نسبة البطارية % (اختياري)" value={serialBattery} onChange={(e) => setSerialBattery(e.target.value)} />
            <Input type="number" min="0" placeholder="فترة الضمان (بالشهور)" value={serialWarranty} onChange={(e) => setSerialWarranty(e.target.value)} />
          </div>
          <Input placeholder="ملاحظات (اختياري)" value={serialNotes} onChange={(e) => setSerialNotes(e.target.value)} />
          <Button type="submit" variant="primary" style={{ height: 44, marginTop: 6 }}>
            <CheckCircle2 size={16} />
            <span>حفظ السيريال / IMEI</span>
          </Button>
        </form>
      </Modal>
    </div>
  );
}

export default MobileHubScreen;
