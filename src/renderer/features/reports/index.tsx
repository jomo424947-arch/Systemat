import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  TrendingUp,
  FileSpreadsheet,
  Coins,
  CreditCard,
  ShoppingBag,
  Award,
  Calendar,
  Sparkles,
  RefreshCw,
  Package,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { GlassIcon } from '../../components/common/GlassIcon';
import { formatMoney } from '../../../shared/utils/money';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';

interface TopProduct {
  name: string;
  category: string;
  soldQty: number;
  totalRevenue: number;
}

export function ReportsScreen(): React.ReactElement {
  const { success: toastSuccess, error: toastError } = useToast();
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('today');
  const [isLoading, setIsLoading] = useState(false);

  // إحصائيات حقيقية من قاعدة البيانات (فصل مجمل الربح عن صافي الربح بعد المصروفات + كل وسائل الدفع)
  const [stats, setStats] = useState({
    totalSales: 0,
    invoiceCount: 0,
    avgTicket: 0,
    grossProfit: 0,
    walletCommissions: 0,
    netProfit: 0,
    operatingExpenses: 0,
    cashSales: 0,
    cardSales: 0,
    walletSales: 0,
    creditSales: 0,
    discountsGiven: 0,
  });

  const [topProducts, setTopProducts] = useState<TopProduct[]>([]);

  const getDateRange = (selectedPeriod: 'today' | 'week' | 'month') => {
    const end = new Date().toISOString().slice(0, 10);
    const startDateObj = new Date();
    if (selectedPeriod === 'week') {
      startDateObj.setDate(startDateObj.getDate() - 7);
    } else if (selectedPeriod === 'month') {
      startDateObj.setDate(startDateObj.getDate() - 30);
    }
    const start = startDateObj.toISOString().slice(0, 10);
    return { startDate: start, endDate: end };
  };

  const fetchReports = async () => {
    setIsLoading(true);
    try {
      const electron = (window as any).electron;
      if (!electron) return;

      const { startDate, endDate } = getDateRange(period);
      const periodDays = period === 'today' ? 1 : period === 'week' ? 7 : 30;

      // 1. استرجاع التقرير اليومي/الدوري
      const dailyRes = await electron.getDailyReport?.({ startDate, endDate });
      let totalSales = 0;
      let invoiceCount = 0;
      let grossProfit = 0;
      let discountsGiven = 0;

      if (dailyRes?.success && dailyRes.data?.totals) {
        const t = dailyRes.data.totals;
        totalSales = t.total_net_sales ?? 0;
        invoiceCount = t.total_invoices ?? 0;
        grossProfit = t.total_gross_profit ?? 0;
        discountsGiven = t.total_discounts ?? 0;
      }

      // 1ب. استرجاع تقرير الأرباح والخسائر لفصل مجمل الربح وعمولات المحافظ عن صافي الربح بعد المصروفات
      let netProfit = grossProfit;
      let operatingExpenses = 0;
      let walletCommissions = 0;
      try {
        const plRes = await electron.getProfitLossReport?.({ startDate, endDate });
        if (plRes?.success && plRes.data) {
          grossProfit = plRes.data.gross_profit ?? grossProfit;
          walletCommissions = plRes.data.wallet_commissions_revenue ?? 0;
          netProfit = plRes.data.net_profit ?? grossProfit;
          operatingExpenses = plRes.data.operating_expenses_total ?? 0;
        }
      } catch {
        // للمدير غير المالك قد تكون الصلاحية مقيدة
      }

      // 2. استرجاع توزيع طرق الدفع (نقدي + بطاقات + محافظ + آجل)
      const paymentsRes = await electron.getPaymentMethodsReport?.({ startDate, endDate });
      let cashSales = 0;
      let cardSales = 0;
      let walletSales = 0;
      let creditSales = 0;

      if (paymentsRes?.success && Array.isArray(paymentsRes.data)) {
        paymentsRes.data.forEach((p: any) => {
          if (p.method === 'cash') cashSales += p.amount_piasters || 0;
          if (p.method === 'card') cardSales += p.amount_piasters || 0;
          if (p.method === 'wallet') walletSales += p.amount_piasters || 0;
          if (p.method === 'credit') creditSales += p.amount_piasters || 0;
        });
      }

      // 3. استرجاع أكثر المنتجات مبيعاً (مع فك تغليف top_sellers بشكل صحيح!)
      const topRes = await electron.getProductPerformanceReport?.({
        days: periodDays,
        limit: 15,
      });

      let mappedTopProducts: TopProduct[] = [];
      const rawTopList = Array.isArray(topRes?.data)
        ? topRes.data
        : Array.isArray(topRes?.data?.top_sellers)
          ? topRes.data.top_sellers
          : [];

      if (topRes?.success && rawTopList.length > 0) {
        mappedTopProducts = rawTopList
          .filter((item: any) => (item.units_sold ?? item.quantity_sold ?? 0) > 0)
          .map((item: any) => ({
            name: item.product_name || item.name || 'منتج غير محدد',
            category: item.category_name || 'عام',
            soldQty: item.units_sold ?? item.quantity_sold ?? 0,
            totalRevenue: item.revenue_piasters ?? item.total_revenue_piasters ?? 0,
          }));
      }

      const avgTicket = invoiceCount > 0 ? Math.round(totalSales / invoiceCount) : 0;

      setStats({
        totalSales,
        invoiceCount,
        avgTicket,
        grossProfit,
        walletCommissions,
        netProfit,
        operatingExpenses,
        cashSales,
        cardSales,
        walletSales,
        creditSales,
        discountsGiven,
      });

      setTopProducts(mappedTopProducts);
    } catch (err: any) {
      console.error('Error loading reports:', err);
      toastError('تعذر تحميل بيانات التقارير');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
  }, [period]);

  const handleExportExcel = () => {
    sounds.playSaleSuccess();
    try {
      const csvRows = [
        ['المؤشر', 'القيمة'],
        ['إجمالي المبيعات', (stats.totalSales / 100).toFixed(2)],
        ['عدد الفواتير', stats.invoiceCount.toString()],
        ['مجمل الربح (قبل المصروفات)', (stats.grossProfit / 100).toFixed(2)],
        ['أرباح عمولات المحافظ الإلكترونية', (stats.walletCommissions / 100).toFixed(2)],
        ['المصروفات التشغيلية', (stats.operatingExpenses / 100).toFixed(2)],
        ['صافي الربح الحقيقي (بعد المصروفات)', (stats.netProfit / 100).toFixed(2)],
        ['متوسط الفاتورة', (stats.avgTicket / 100).toFixed(2)],
        ['المبيعات النقدية (كاش)', (stats.cashSales / 100).toFixed(2)],
        ['المبيعات بالبطاقات والفيزا', (stats.cardSales / 100).toFixed(2)],
        ['مبيعات المحافظ الإلكترونية', (stats.walletSales / 100).toFixed(2)],
        ['المبيعات الآجلة', (stats.creditSales / 100).toFixed(2)],
        ['إجمالي الخصومات', (stats.discountsGiven / 100).toFixed(2)],
        [],
        ['أكثر المنتجات مبيعاً', 'القسم', 'الكمية المباعة', 'الإيراد المحقق'],
        ...topProducts.map((p) => [
          p.name,
          p.category,
          p.soldQty.toString(),
          (p.totalRevenue / 100).toFixed(2),
        ]),
      ];

      const csvContent = '\uFEFF' + csvRows.map((e) => e.map((val) => `"${val}"`).join(',')).join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `تقرير_المبيعات_${period}_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toastSuccess('تم تصدير التقرير بنجاح إلى ملف CSV/Excel');
    } catch {
      toastError('فشل تصدير التقرير');
    }
  };

  return (
    <div className="resp-screen-root" style={{ display: 'flex', flexDirection: 'column', gap: 18, height: '100%' }}>
      {/* شريط اختيار الفترة والتصدير */}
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
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-light)', padding: 4, borderRadius: 10 }}>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setPeriod('today');
            }}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: period === 'today' ? 'var(--color-primary)' : 'transparent',
              fontWeight: period === 'today' ? 800 : 600,
              color: period === 'today' ? 'var(--bg-app)' : 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: 13,
              boxShadow: period === 'today' ? '0 2px 10px var(--border-accent)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            تقرير اليوم
          </button>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setPeriod('week');
            }}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: period === 'week' ? 'var(--color-primary)' : 'transparent',
              fontWeight: period === 'week' ? 800 : 600,
              color: period === 'week' ? 'var(--bg-app)' : 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: 13,
              boxShadow: period === 'week' ? '0 2px 10px var(--border-accent)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            هذا الأسبوع
          </button>
          <button
            type="button"
            onClick={() => {
              sounds.playClick();
              setPeriod('month');
            }}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: period === 'month' ? 'var(--color-primary)' : 'transparent',
              fontWeight: period === 'month' ? 800 : 600,
              color: period === 'month' ? 'var(--bg-app)' : 'var(--text-muted)',
              cursor: 'pointer',
              fontSize: 13,
              boxShadow: period === 'month' ? '0 2px 10px var(--border-accent)' : 'none',
              transition: 'all 0.2s ease',
            }}
          >
            هذا الشهر
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            onClick={() => fetchReports()}
            disabled={isLoading}
            style={{ height: 42, padding: '0 14px' }}
          >
            <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
            <span>تحديث</span>
          </Button>

          <Button
            variant="secondary"
            onClick={handleExportExcel}
            style={{ height: 42, padding: '0 18px' }}
          >
            <FileSpreadsheet size={16} color="#21633D" />
            <span>تصدير التقرير إلى Excel</span>
          </Button>
        </div>
      </div>

      {/* بطاقات المؤشرات المالية الرئيسية */}
      <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>إجمالي المبيعات</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
            {formatMoney(stats.totalSales)}
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>عدد الفواتير الصادرة</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-main)', marginTop: 4 }}>
            {stats.invoiceCount} فاتورة
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>صافي الربح (بعد المصروفات)</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: stats.netProfit >= 0 ? '#10B981' : '#EF4444', marginTop: 4 }}>
            {formatMoney(stats.netProfit)}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
            مجمل الربح: {formatMoney(stats.grossProfit)}
            {stats.walletCommissions > 0 ? ` • عمولات محافظ: ${formatMoney(stats.walletCommissions)}` : ''}
            {' • '}مصروفات: {formatMoney(stats.operatingExpenses)}
          </div>
        </div>

        <div
          className="glass-card"
          style={{ padding: '16px 18px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}
        >
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>متوسط الفاتورة للعميل</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
            {formatMoney(stats.avgTicket)}
          </div>
        </div>
      </div>

      {/* قسم توزيع وسائل الدفع + المنتجات الأكثر مبيعاً */}
      <div className="resp-split-2" style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 18, flex: 1, minHeight: 0 }}>
        {/* توزيع طرق الدفع */}
        <div
          className="glass-card"
          style={{
            padding: 20,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <GlassIcon icon={Coins} size="sm" variant="gold" />
            <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-brand-deep)', margin: 0 }}>
              توزيع وسائل الدفع
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 12,
                backgroundColor: 'var(--color-primary-light)',
                border: '1px solid var(--border-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Coins size={18} color="var(--color-primary)" />
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-main)' }}>الدفع النقدي (كاش)</span>
              </div>
              <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--color-primary)' }}>
                {formatMoney(stats.cashSales)}
              </div>
            </div>

            <div
              style={{
                padding: '14px 16px',
                borderRadius: 12,
                backgroundColor: 'var(--color-primary-light)',
                border: '1px solid var(--border-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <CreditCard size={18} color="var(--color-primary)" />
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-main)' }}>البطاقات والفيزا (شبكة)</span>
              </div>
              <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--color-primary)' }}>
                {formatMoney(stats.cardSales)}
              </div>
            </div>

            <div
              style={{
                padding: '12px 16px',
                borderRadius: 12,
                backgroundColor: 'var(--bg-app)',
                border: '1px solid var(--border-light)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-main)' }}>المحافظ الإلكترونية (فودافون/إنستاباي)</span>
              <span style={{ fontWeight: 800, fontSize: 15, color: '#8B5CF6' }}>
                {formatMoney(stats.walletSales)}
              </span>
            </div>

            <div
              style={{
                padding: '12px 16px',
                borderRadius: 12,
                backgroundColor: 'var(--bg-app)',
                border: '1px solid var(--border-light)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-main)' }}>المبيعات الآجلة (على الحساب)</span>
              <span style={{ fontWeight: 800, fontSize: 15, color: '#F59E0B' }}>
                {formatMoney(stats.creditSales)}
              </span>
            </div>

            <div
              style={{
                padding: '12px 16px',
                borderRadius: 12,
                backgroundColor: 'var(--color-primary-light)',
                border: '1px solid var(--border-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span style={{ fontSize: 13, color: 'var(--color-primary)', fontWeight: 700 }}>
                إجمالي الخصومات الممنوحة
              </span>
              <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--color-primary)' }}>
                {formatMoney(stats.discountsGiven)}
              </span>
            </div>
          </div>
        </div>

        {/* المنتجات الأكثر مبيعاً */}
        <div
          className="glass-card"
          style={{
            padding: 0,
            overflow: 'hidden',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: 14,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--border-light)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              backgroundColor: 'var(--bg-surface-soft)',
            }}
          >
            <GlassIcon icon={Award} size="sm" variant="gold" glow />
            <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
              أكثر المنتجات مبيعاً وطلباً (Top Sellers)
            </h3>
          </div>

          <div className="resp-table-scroll" style={{ overflowY: 'auto', overflowX: 'auto', flex: 1 }}>
            {topProducts.length === 0 ? (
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
                <Package size={42} opacity={0.4} color="var(--text-muted)" />
                <div style={{ fontSize: 15, fontWeight: 600 }}>
                  لا توجد مبيعات مسجلة في هذه الفترة بعد
                </div>
                <div style={{ fontSize: 12 }}>
                  عند إتمام مبيعات من شاشة البيع، ستظهر أكثر المنتجات مبيعاً وإيراداً هنا تلقائياً
                </div>
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1px solid var(--border-light)' }}>
                    <th style={{ width: '8%', padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>الترتيب</th>
                    <th style={{ width: '42%', padding: '12px 16px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>اسم المنتج</th>
                    <th style={{ width: '20%', padding: '12px 16px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>القسم</th>
                    <th style={{ width: '15%', padding: '12px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>الكمية المباعة</th>
                    <th style={{ width: '15%', padding: '12px 16px', textAlign: 'left', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>الإيراد المحقق</th>
                  </tr>
                </thead>
                <tbody>
                  {topProducts.map((p, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <span
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            backgroundColor: idx === 0 ? '#C59B27' : idx === 1 ? '#9E9E9E' : '#A0A6A2',
                            color: '#FFFFFF',
                            fontSize: 12,
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {idx + 1}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: 'var(--text-main)' }}>
                        {p.name}
                      </td>
                      <td style={{ padding: '12px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
                        <span className="badge badge-neutral">{p.category}</span>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center', fontWeight: 700 }}>
                        {p.soldQty} قطعة
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'left', fontWeight: 700, color: '#21633D' }}>
                        {formatMoney(p.totalRevenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ReportsScreen;
