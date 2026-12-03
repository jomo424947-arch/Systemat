import React, { useState } from 'react';
import {
  Tag,
  Plus,
  Search,
  Sparkles,
  Package,
  AlertTriangle,
  Layers,
  Barcode,
  Printer,
  Edit3,
  Trash2,
  History,
} from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { GlassIcon } from '../../components/common/GlassIcon';
import { EmptyState } from '../../components/common/EmptyState';
import { ProductFormModal } from './components/ProductFormModal';
import { BarcodePrintModal } from './components/BarcodePrintModal';
import { StockCardModal } from './components/StockCardModal';
import { PromotionsModal } from './components/PromotionsModal';
import { useProducts } from './hooks/useProducts';
import { formatMoney } from '../../../shared/utils/money';
import { sounds } from '../../lib/sounds';
import { useToast } from '../../components/common/ToastContext';
import { ProductItemRow } from './types';

export function ProductsScreen(): React.ReactElement {
  const { products, searchQuery, setSearchQuery, isLoading, refresh } = useProducts();
  const { success: toastSuccess, error: toastError } = useToast();

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItemRow | null>(null);
  const [stockCardProduct, setStockCardProduct] = useState<ProductItemRow | null>(null);
  const [isPromotionsOpen, setIsPromotionsOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const [printingProduct, setPrintingProduct] = useState<{
    name: string;
    barcode: string;
    priceFormatted: string;
  } | null>(null);

  const totalStockCount = products.reduce((sum, p) => sum + p.totalStock, 0);
  const lowStockCount = products.filter((p) => p.totalStock <= 5).length;
  const categoriesList = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

  const filteredProducts = products.filter((p) => {
    if (selectedCategory !== 'all' && p.category !== selectedCategory) {
      return false;
    }
    return true;
  });

  const handleDeleteProduct = async (p: ProductItemRow) => {
    sounds.playClick();
    const confirmed = window.confirm(
      `هل أنت متأكد من حذف المنتج "${p.name}"؟\n\n` +
      `• إذا لم تكن هناك مبيعات سابقة: سيتم حذفه نهائياً وتطهير القاعدة.\n` +
      `• إذا كانت هناك مبيعات أو حركات سابقة: سيتم أرشفته وإخفاؤه بأمان للحفاظ على دقة التقارير المالية.`
    );
    if (!confirmed) return;

    try {
      const electron = (window as any).electron;
      if (electron?.deleteProduct) {
        const res = await electron.deleteProduct(p.id);
        if (res?.success) {
          sounds.playSaleSuccess();
          toastSuccess(res.data.message);
          refresh();
        } else {
          sounds.playError();
          toastError(res?.error || 'تعذر حذف المنتج');
        }
      }
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || 'حدث خطأ أثناء محاولة الحذف');
    }
  };

  return (
    <div className="resp-screen-root" style={{ display: 'flex', flexDirection: 'column', gap: 16, height: '100%' }}>
      {/* بطاقات الإحصائيات العلوية */}
      <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
        <div className="glass-card" style={{ padding: '14px 16px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>إجمالي المنتجات</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
            {products.length}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '14px 16px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>إجمالي المخزون بالقطع</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-main)', marginTop: 4 }}>
            {totalStockCount}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '14px 16px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>أصناف منخفضة الرصيد</div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 800,
              color: lowStockCount > 0 ? '#EF4444' : '#10B981',
              marginTop: 4,
            }}
          >
            {lowStockCount}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '14px 16px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', fontWeight: 600 }}>الأقسام والتصنيفات</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--color-primary)', marginTop: 4 }}>
            {categoriesList.length}
          </div>
        </div>
      </div>

      {/* شريط الأدوات والبحث والفلترة */}
      <div
        className="glass-card resp-toolbar"
        style={{
          padding: '12px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          backgroundColor: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          gap: 12,
        }}
      >
        <div className="resp-toolbar-wrap" style={{ display: 'flex', gap: 10, flex: 1, maxWidth: 550, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 180 }}>
            <Input
              placeholder="بحث بالاسم أو الباركود أو الماركة..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              icon={<Search size={16} />}
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            style={{
              height: 42,
              borderRadius: 8,
              border: '1.5px solid var(--border-light)',
              padding: '0 12px',
              fontSize: 13,
              fontWeight: 600,
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-main)',
              cursor: 'pointer',
              outline: 'none',
            }}
          >
            <option value="all" style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)' }}>
              جميع الأقسام
            </option>
            {categoriesList.map((c) => (
              <option key={c} value={c} style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-main)' }}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="resp-toolbar-wrap" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {/* زر إدارة العروض الترويجية */}
          <Button
            variant="secondary"
            onClick={() => {
              sounds.playClick();
              setIsPromotionsOpen(true);
            }}
            style={{
              height: 42,
              padding: '0 16px',
              fontSize: 13,
              fontWeight: 700,
              borderColor: 'var(--border-accent)',
              color: 'var(--color-primary)',
              backgroundColor: 'var(--color-primary-light)',
            }}
          >
            <Sparkles size={16} color="var(--color-primary)" />
            <span>العروض والخصومات</span>
          </Button>

          {/* زر إضافة منتج جديد */}
          <Button
            variant="primary"
            onClick={() => {
              sounds.playClick();
              setIsAddModalOpen(true);
            }}
            style={{ height: 42, padding: '0 18px', fontSize: 13 }}
          >
            <Plus size={16} />
            <span>إضافة منتج جديد</span>
          </Button>
        </div>
      </div>

      {/* جدول المنتجات */}
      {/* جدول المنتجات */}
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
        {filteredProducts.length === 0 ? (
          <EmptyState
            icon={Tag}
            variant="primary"
            title="لا توجد منتجات مسجلة"
            description="لم يتم العثور على أي منتج يطابق معايير البحث الحالية، أو أن قاعدة البيانات فارغة"
            actionLabel="+ إضافة منتج جديد"
            onAction={() => setIsAddModalOpen(true)}
          />
        ) : (
          <div className="resp-table-scroll" style={{ overflowY: 'auto', overflowX: 'auto', flex: 1 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
              <thead>
                <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1px solid var(--border-light)' }}>
                  <th style={{ width: '4%', padding: '12px 10px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>#</th>
                  <th style={{ width: '25%', padding: '12px 14px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>اسم المنتج / الصنف</th>
                  <th style={{ width: '13%', padding: '12px 12px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>القسم</th>
                  <th style={{ width: '12%', padding: '12px 12px', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>الماركة</th>
                  <th style={{ width: '13%', padding: '12px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>سعر البيع</th>
                  <th style={{ width: '12%', padding: '12px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>الباركود</th>
                  <th style={{ width: '10%', padding: '12px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>المخزون</th>
                  <th style={{ width: '11%', padding: '12px 14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, fontWeight: 700 }}>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p, idx) => {
                  const isLow = p.totalStock <= 5 && p.totalStock > 0;
                  const isOut = p.totalStock === 0;

                  return (
                    <tr
                      key={p.id}
                      style={{
                        borderBottom: '1px solid var(--border-light)',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      <td
                        style={{
                          padding: '12px 10px',
                          textAlign: 'center',
                          color: 'var(--text-muted)',
                          fontSize: 13,
                        }}
                      >
                        {idx + 1}
                      </td>

                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: 14 }}>
                          {p.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>الوحدة: {p.unit}</div>
                      </td>

                      <td style={{ padding: '12px 12px', fontSize: 13 }}>
                        <span
                          style={{
                            backgroundColor: 'var(--color-primary-light)',
                            color: 'var(--color-primary)',
                            border: '1px solid var(--border-accent)',
                            padding: '3px 8px',
                            borderRadius: 6,
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {p.category}
                        </span>
                      </td>

                      <td style={{ padding: '12px 12px', fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {p.brand}
                      </td>

                      {/* سعر البيع */}
                      <td style={{ padding: '12px 12px', textAlign: 'center' }}>
                        <span
                          style={{
                            fontWeight: 800,
                            color: 'var(--color-primary)',
                            fontSize: 14,
                            backgroundColor: 'var(--color-primary-light)',
                            border: '1px solid var(--border-accent)',
                            padding: '4px 10px',
                            borderRadius: 6,
                          }}
                        >
                          {formatMoney(p.price || 0)}
                        </span>
                      </td>

                      {/* الباركود */}
                      <td style={{ padding: '12px 12px', textAlign: 'center' }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: 12,
                            fontWeight: 600,
                            backgroundColor: 'var(--bg-app)',
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border-light)',
                            padding: '3px 7px',
                            borderRadius: 4,
                          }}
                        >
                          {p.primaryBarcode || '---'}
                        </span>
                      </td>

                      {/* المخزون */}
                      <td style={{ padding: '12px 12px', textAlign: 'center' }}>
                        {isOut ? (
                          <span className="badge badge-danger">نفد المخزون</span>
                        ) : isLow ? (
                          <span className="badge badge-warn">
                            {p.totalStock} {p.unit}
                          </span>
                        ) : (
                          <span className="badge badge-success">
                            {p.totalStock} {p.unit}
                          </span>
                        )}
                      </td>

                      {/* إجراءات الصنف: كارت صنف، تعديل، طباعة باركود، حذف */}
                      <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', justifyContent: 'center', gap: 6 }}>
                          {/* كارت الصنف */}
                          <button
                            type="button"
                            onClick={() => {
                              sounds.playClick();
                              setStockCardProduct(p);
                            }}
                            style={{
                              background: 'var(--bg-surface-soft)',
                              border: '1px solid var(--border-light)',
                              borderRadius: 6,
                              padding: '5px 8px',
                              cursor: 'pointer',
                              color: 'var(--text-muted)',
                              transition: 'all 0.15s ease',
                            }}
                            title="عرض كارت حركة الصنف وتاريخ الأسعار"
                          >
                            <History size={14} />
                          </button>

                          {/* تعديل المنتج */}
                          <button
                            type="button"
                            onClick={() => {
                              sounds.playClick();
                              setEditingProduct(p);
                            }}
                            style={{
                              background: 'var(--color-primary-light)',
                              border: '1px solid var(--border-accent)',
                              borderRadius: 6,
                              padding: '5px 8px',
                              cursor: 'pointer',
                              color: 'var(--color-primary)',
                              transition: 'all 0.15s ease',
                            }}
                            title="تعديل بيانات المنتج وسعر البيع"
                          >
                            <Edit3 size={14} />
                          </button>

                          {/* طباعة ملصق */}
                          {p.primaryBarcode && p.primaryBarcode !== '---' && (
                            <button
                              type="button"
                              onClick={() => {
                                sounds.playClick();
                                setPrintingProduct({
                                  name: p.name,
                                  barcode: p.primaryBarcode!,
                                  priceFormatted: formatMoney(p.price || 0),
                                });
                              }}
                              style={{
                                background: 'rgba(59, 130, 246, 0.12)',
                                border: '1px solid rgba(59, 130, 246, 0.3)',
                                borderRadius: 6,
                                padding: '5px 8px',
                                cursor: 'pointer',
                                color: '#60A5FA',
                                transition: 'all 0.15s ease',
                              }}
                              title="طباعة ملصق باركود حراري"
                            >
                              <Printer size={14} />
                            </button>
                          )}

                          {/* حذف المنتج */}
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            style={{
                              background: 'rgba(239, 68, 68, 0.12)',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              borderRadius: 6,
                              padding: '5px 8px',
                              cursor: 'pointer',
                              color: '#F87171',
                              transition: 'all 0.15s ease',
                            }}
                            title="حذف / أرشفة المنتج بأمان"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* نافذة إضافة منتج جديد */}
      <ProductFormModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={refresh}
      />

      {/* نافذة تعديل منتج قائم */}
      {editingProduct && (
        <ProductFormModal
          isOpen={Boolean(editingProduct)}
          onClose={() => setEditingProduct(null)}
          onSuccess={refresh}
          productToEdit={editingProduct}
        />
      )}

      {/* نافذة كارت الصنف وتاريخ الحركات والأسعار */}
      {stockCardProduct && (
        <StockCardModal
          isOpen={Boolean(stockCardProduct)}
          onClose={() => setStockCardProduct(null)}
          product={stockCardProduct}
        />
      )}

      {/* نافذة العروض الترويجية والخصومات */}
      <PromotionsModal
        isOpen={isPromotionsOpen}
        onClose={() => setIsPromotionsOpen(false)}
      />

      {/* نافذة طباعة الباركود */}
      {printingProduct && (
        <BarcodePrintModal
          isOpen={Boolean(printingProduct)}
          onClose={() => setPrintingProduct(null)}
          productName={printingProduct.name}
          priceFormatted={printingProduct.priceFormatted}
          barcode={printingProduct.barcode}
        />
      )}
    </div>
  );
}

export default ProductsScreen;
