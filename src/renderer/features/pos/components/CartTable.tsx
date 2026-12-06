import React from 'react';
import { CartLineItem } from '../types';
import { formatMoney } from '../../../../shared/utils/money';
import { GlassIcon } from '../../../components/common/GlassIcon';
import { AppIcon } from '../../../components/common/AppIcon';
import { EmptyState } from '../../../components/common/EmptyState';

interface CartTableProps {
  items: CartLineItem[];
  onRemove: (id: string) => void;
  onUpdateQty?: (id: string, qty: number) => void;
  lastScannedId?: string;
  compact?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}

function CartTableComponent({
  items,
  onRemove,
  onUpdateQty,
  lastScannedId,
  compact = false,
  emptyTitle,
  emptyDescription,
}: CartTableProps): React.ReactElement {
  if (items.length === 0) {
    return (
      <EmptyState
        icon="shopping_bag"
        variant="brand"
        title={emptyTitle || "سلة البيع فارغة حالياً"}
        description={
          emptyDescription ||
          "قم بتوجيه قارئ الباركود نحو المنتج، أو أدخل كود المنتج في حقل البحث أعلاه لإضافته إلى الفاتورة"
        }
        style={{
          margin: compact ? '20px auto' : '40px auto',
          padding: compact ? '24px 16px' : '48px 24px',
          border: 'none',
          background: 'transparent',
        }}
      />
    );
  }

  return (
    <div
      className="resp-table-scroll"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        overflowX: 'auto',
        overflowY: 'auto',
      }}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'right' }}>
        <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--bg-surface-soft)' }}>
          <tr style={{ background: 'var(--bg-surface-soft)', borderBottom: '1.5px solid var(--border-light)' }}>
            {!compact && <th style={{ width: '5%', padding: '12px 14px', textAlign: 'center', color: 'var(--text-muted)' }}>#</th>}
            {!compact && <th style={{ width: '18%', padding: '12px 14px', color: 'var(--text-muted)' }}>الباركود</th>}
            <th style={{ width: compact ? '40%' : '32%', padding: compact ? '9px 10px' : '12px 14px', color: 'var(--text-muted)' }}>المنتج / الصنف</th>
            <th style={{ width: compact ? '18%' : '14%', padding: compact ? '9px 8px' : '12px 14px', textAlign: 'left', color: 'var(--text-muted)' }}>السعر</th>
            <th style={{ width: compact ? '22%' : '16%', padding: compact ? '9px 8px' : '12px 14px', textAlign: 'center', color: 'var(--text-muted)' }}>الكمية</th>
            <th style={{ width: compact ? '15%' : '15%', padding: compact ? '9px 8px' : '12px 14px', textAlign: 'left', color: 'var(--text-muted)' }}>الإجمالي</th>
            <th style={{ width: compact ? '5%' : '8%', padding: compact ? '9px 6px' : '12px 14px', textAlign: 'center' }}></th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const isLatest = lastScannedId === item.id;
            return (
              <tr
                key={item.id}
                style={{
                  borderBottom: '1px solid var(--border-light)',
                  backgroundColor: isLatest ? 'var(--color-primary-light)' : 'transparent',
                  transition: 'background 0.2s ease',
                }}
              >
                {/* تسلسل */}
                {!compact && (
                  <td style={{ padding: '12px 14px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                    {items.length - index}
                  </td>
                )}

                {/* الباركود */}
                {!compact && (
                  <td style={{ padding: '12px 14px' }}>
                    <span
                      style={{
                        fontFamily: 'monospace',
                        fontSize: 12,
                        fontWeight: 700,
                        color: 'var(--color-primary)',
                        backgroundColor: 'var(--bg-app)',
                        padding: '3px 7px',
                        borderRadius: 4,
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      {item.barcode}
                    </span>
                  </td>
                )}

                {/* اسم المنتج والصنف */}
                <td style={{ padding: compact ? '8px 10px' : '12px 14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: compact ? 13 : 14 }}>
                      {item.productName}
                    </div>
                    {item.availableStock !== undefined && (
                      <span
                        style={{
                          fontSize: 10,
                          backgroundColor: 'var(--bg-app)',
                          color: 'var(--color-primary)',
                          border: '1px solid var(--border-light)',
                          padding: '1px 5px',
                          borderRadius: 4,
                          fontWeight: 700,
                        }}
                      >
                        {item.availableStock}
                      </span>
                    )}
                  </div>
                  {(item.variantName || item.serialImei || (compact && item.barcode) || (item.withdrawalDays && item.withdrawalDays > 0)) && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      {item.variantName && <span>{item.variantName}</span>}
                      {item.serialImei && (
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: 10.5,
                            fontWeight: 700,
                            color: '#10B981',
                            backgroundColor: 'rgba(16, 185, 129, 0.12)',
                            border: '1px solid rgba(16, 185, 129, 0.35)',
                            padding: '1px 6px',
                            borderRadius: 4,
                            direction: 'ltr',
                          }}
                        >
                          IMEI: {item.serialImei}
                          {item.warrantyMonths ? ` • ضمان ${item.warrantyMonths}ش` : ''}
                        </span>
                      )}
                      {compact && item.barcode && !item.serialImei && (
                        <span style={{ fontFamily: 'monospace', fontSize: 10, opacity: 0.8 }}>
                          {item.barcode}
                        </span>
                      )}
                      {item.withdrawalDays && item.withdrawalDays > 0 && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            color: '#D97706',
                            backgroundColor: 'rgba(245, 158, 11, 0.14)',
                            border: '1px solid rgba(245, 158, 11, 0.35)',
                            padding: '1px 6px',
                            borderRadius: 4,
                          }}
                        >
                          ⚠ فترة سحب: {item.withdrawalDays} يوم
                        </span>
                      )}
                    </div>
                  )}
                </td>

                {/* سعر الوحدة */}
                <td style={{ padding: compact ? '8px 8px' : '12px 14px', textAlign: 'left', fontWeight: 600, fontSize: compact ? 13 : 14, color: 'var(--text-secondary)' }}>
                  {formatMoney(item.unitPrice)}
                </td>

                {/* التحكم بالكمية (+ و -) */}
                <td style={{ padding: compact ? '8px 6px' : '12px 14px' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: compact ? 3 : 6,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onUpdateQty?.(item.id, item.qty - 1)}
                      title="تقليل الكمية"
                      style={{
                        width: compact ? 24 : 28,
                        height: compact ? 24 : 28,
                        borderRadius: 6,
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-app)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <AppIcon name="remove" size={compact ? 12 : 14} />
                    </button>

                    <span
                      style={{
                        minWidth: compact ? 20 : 28,
                        textAlign: 'center',
                        fontWeight: 700,
                        fontSize: compact ? 13 : 14,
                        color: 'var(--color-primary)',
                        fontFamily: 'Space Grotesk, sans-serif',
                      }}
                    >
                      {item.qty}
                    </span>

                    <button
                      type="button"
                      onClick={() => onUpdateQty?.(item.id, item.qty + 1)}
                      disabled={Boolean(item.serialImei) || (item.availableStock !== undefined && item.qty >= item.availableStock)}
                      title={
                        item.serialImei
                          ? 'الأجهزة المسلسلة برقم IMEI تُباع قطعة واحدة لكل سيريال'
                          : item.availableStock !== undefined && item.qty >= item.availableStock
                            ? 'وصلت للحد الأقصى للمخزون المتوفر'
                            : 'زيادة الكمية'
                      }
                      style={{
                        width: compact ? 24 : 28,
                        height: compact ? 24 : 28,
                        borderRadius: 6,
                        border: '1px solid var(--border-light)',
                        background:
                          Boolean(item.serialImei) || (item.availableStock !== undefined && item.qty >= item.availableStock)
                            ? 'var(--bg-surface)'
                            : 'var(--bg-app)',
                        cursor:
                          Boolean(item.serialImei) || (item.availableStock !== undefined && item.qty >= item.availableStock)
                            ? 'not-allowed'
                            : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color:
                          Boolean(item.serialImei) || (item.availableStock !== undefined && item.qty >= item.availableStock)
                            ? 'var(--text-muted)'
                            : 'var(--text-secondary)',
                      }}
                    >
                      <AppIcon name="add" size={compact ? 12 : 14} />
                    </button>
                  </div>
                </td>

                {/* الإجمالي */}
                <td
                  style={{
                    padding: compact ? '8px 8px' : '12px 14px',
                    textAlign: 'left',
                    fontWeight: 800,
                    fontSize: compact ? 13.5 : 15,
                    color: 'var(--color-primary)',
                    fontFamily: 'Space Grotesk, sans-serif',
                  }}
                >
                  {formatMoney(item.total)}
                </td>

                {/* زر الحذف */}
                <td style={{ padding: compact ? '8px 4px' : '12px 14px', textAlign: 'center' }}>
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    title="حذف هذا الصنف من الفاتورة"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#EF4444',
                      cursor: 'pointer',
                      padding: compact ? 4 : 6,
                      borderRadius: 6,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'background 0.15s ease',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.15)')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                  >
                    <AppIcon name="delete" size={compact ? 15 : 16} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const CartTable = React.memo(CartTableComponent);
export default CartTable;
