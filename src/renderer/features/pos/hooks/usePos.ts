import { useState, useCallback, useEffect, useRef } from 'react';
import { CartLineItem } from '../types';
import { sounds } from '../../../lib/sounds';
import { MESSAGES } from '../../../lib/messages';

function parseProductMetadata(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * تحليل باركود الميزان الإلكتروني القياسي (EAN-13 يبدأ بـ 20..29)
 * الصيغة: [2X: البادئة] [5 أرقام: كود الصنف] [5 أرقام: الوزن بالجرام] [1 رقم تحقق]
 */
function parseWeightScaleBarcode(
  barcode: string
): { itemCode: string; weightKg: number } | null {
  if (!/^2[0-9]\d{11}$/.test(barcode)) return null;
  const itemCode = barcode.slice(2, 7);
  const weightGrams = parseInt(barcode.slice(7, 12), 10);
  if (!Number.isFinite(weightGrams) || weightGrams <= 0) return null;
  return { itemCode, weightKg: Number((weightGrams / 1000).toFixed(3)) };
}

export function usePos() {
  const [cart, setCart] = useState<CartLineItem[]>([]);
  const [discountAmount, setDiscountAmount] = useState<number>(0); // بالقروش
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastScannedItem, setLastScannedItem] = useState<CartLineItem | null>(null);
  const [taxRate, setTaxRate] = useState<number>(0);
  const [maxCashierDiscountPercent, setMaxCashierDiscountPercent] = useState<number>(5);

  const cartRef = useRef<CartLineItem[]>(cart);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  // تحميل نسبة الضريبة وسقف خصم الكاشير من إعدادات النظام لتطابق الحسابات مع الخادم 100%
  useEffect(() => {
    const loadPosSettings = async () => {
      try {
        const electron = (window as any).electron;
        const res = await electron?.getSettings?.();
        if (res?.success && res.data) {
          const parsedTax = parseFloat(res.data.tax_rate || '0');
          if (Number.isFinite(parsedTax) && parsedTax >= 0) {
            setTaxRate(parsedTax);
          }
          const parsedMaxDisc = parseFloat(
            res.data.max_cashier_discount || res.data.max_cashier_discount_percent || '5'
          );
          if (Number.isFinite(parsedMaxDisc) && parsedMaxDisc >= 0) {
            setMaxCashierDiscountPercent(parsedMaxDisc);
          }
        }
      } catch {
        // استخدام القيم الافتراضية
      }
    };
    loadPosSettings();
  }, []);

  // حساب الإجمالي والفرعي والضريبة بدقة مطابقة لـ sales.service.ts
  const subtotal = cart.reduce((sum, item) => sum + Math.round(item.unitPrice * item.qty), 0);
  const itemsDiscount = cart.reduce((sum, item) => sum + (item.discount || 0), 0);
  const totalDiscount = itemsDiscount + discountAmount;
  const subtotalAfterDiscount = Math.max(0, subtotal - totalDiscount);
  const taxAmount = taxRate > 0 ? Math.round((subtotalAfterDiscount * taxRate) / 100) : 0;
  const total = subtotalAfterDiscount + taxAmount;
  const totalItemCount = Number(
    cart.reduce((sum, item) => sum + item.qty, 0).toFixed(3)
  );

  /**
   * مسح الباركود وإضافة المنتج للسلة (مع دعم باركود الميزان الإلكتروني EAN-13 20-29)
   */
  const addItemByBarcode = useCallback(
    async (barcode: string): Promise<{ success: boolean; message?: string }> => {
      const cleanBarcode = barcode.trim();
      if (!cleanBarcode) {
        return { success: false, message: MESSAGES.BARCODE_EMPTY };
      }

      setIsLoading(true);
      try {
        const electron = (window as any).electron;
        const currentCart = cartRef.current;

        const existingIndex = currentCart.findIndex(
          (i) => i.barcode === cleanBarcode || (i.serialImei && i.serialImei === cleanBarcode)
        );
        if (existingIndex >= 0) {
          const item = currentCart[existingIndex];
          if (item.serialImei) {
            sounds.playError();
            return {
              success: false,
              message: `هذا الجهاز (IMEI: ${item.serialImei}) مضاف بالفعل في السلة ولا يمكن تكراره`,
            };
          }
          if (item.availableStock !== undefined && item.qty + 1 > item.availableStock) {
            sounds.playError();
            return {
              success: false,
              message: `الكمية المطلوبة تتجاوز الرصيد المتوفر بالمخزون (${item.availableStock})`,
            };
          }
          sounds.playBarcodeBeep();
          setCart((prev) => {
            const next = [...prev];
            const idx = next.findIndex((i) => i.barcode === cleanBarcode && !i.serialImei);
            if (idx < 0) return prev;
            const existing = next[idx];
            const newQty = Number((existing.qty + 1).toFixed(3));
            const updated = {
              ...existing,
              qty: newQty,
              total: Math.max(0, Math.round(existing.unitPrice * newQty) - (existing.discount || 0)),
            };
            next[idx] = updated;
            queueMicrotask(() => setLastScannedItem(updated));
            return next;
          });
          return { success: true };
        }

        if (!electron?.getProductByBarcode) {
          sounds.playError();
          return { success: false, message: 'تعذر الاتصال بقاعدة البيانات للتحقق من الباركود' };
        }

        let res = await electron.getProductByBarcode(cleanBarcode);
        let resolvedQty = 1;

        // إذا لم يوجد بالباركود الكامل، جرب تحليل باركود الميزان الإلكتروني (20..29)
        if ((!res?.success || !res.data) && !res?.error && /^2[0-9]\d{11}$/.test(cleanBarcode)) {
          const parsedScale = parseWeightScaleBarcode(cleanBarcode);
          if (parsedScale) {
            const scaleRes = await electron.getProductByBarcode(parsedScale.itemCode);
            if (scaleRes?.success && scaleRes.data) {
              res = scaleRes;
              resolvedQty = parsedScale.weightKg;
            }
          }
        }

        if (!res?.success || !res.data) {
          sounds.playError();
          return {
            success: false,
            message: (typeof res?.error === 'string' && res.error) ? res.error : MESSAGES.PRODUCT_NOT_FOUND,
          };
        }

        const data = res.data;
        const variant = data.variant;
        const product = data.product;
        const matchedSerial = data.matched_serial;
        const availableStock = Number(data.available_stock) || 0;
        const meta = parseProductMetadata(product?.metadata);

        if (matchedSerial) {
          const dupSerial = currentCart.find(
            (i) => i.serialId === matchedSerial.id || i.serialImei === matchedSerial.imei1
          );
          if (dupSerial) {
            sounds.playError();
            return {
              success: false,
              message: `هذا الجهاز (IMEI: ${matchedSerial.imei1}) مضاف بالفعل في السلة`,
            };
          }
          resolvedQty = 1;
        }

        const alreadyInCartQty = currentCart
          .filter((i) => i.variantId === variant.id)
          .reduce((sum, i) => sum + i.qty, 0);

        if (availableStock <= 0 || alreadyInCartQty + resolvedQty > availableStock) {
          sounds.playError();
          return {
            success: false,
            message:
              availableStock <= 0
                ? `عذراً، الصنف "${product.name_ar}" نفد من المخزون تماماً (الرصيد المتوفر: 0)`
                : `الكمية المطلوبة تتجاوز الرصيد المتوفر بالمخزون (${availableStock})`,
          };
        }

        const newItem: CartLineItem = {
          id: `${variant.id}-${matchedSerial ? `S${matchedSerial.id}-` : ''}${Date.now()}`,
          variantId: variant.id,
          productName: product.name_ar,
          variantName: variant.name !== 'الافتراضي' ? variant.name : undefined,
          barcode: cleanBarcode,
          unitPrice: variant.sale_price,
          qty: resolvedQty,
          availableStock,
          discount: 0,
          total: Math.round(variant.sale_price * resolvedQty),
          withdrawalDays: meta.withdrawal_days ? Number(meta.withdrawal_days) : null,
          activeIngredient: meta.active_ingredient || null,
          unit: product.unit || null,
          serialId: matchedSerial?.id ?? null,
          serialImei: matchedSerial?.imei1 ?? null,
          warrantyMonths: matchedSerial?.warrantyMonths ?? null,
        };

        sounds.playBarcodeBeep();
        setCart((prev) => [newItem, ...prev]);
        setLastScannedItem(newItem);
        return { success: true };
      } catch (err: any) {
        sounds.playError();
        return { success: false, message: err.message || MESSAGES.UNEXPECTED_ERROR };
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  const removeItem = useCallback((id: string) => {
    sounds.playDelete();
    setCart((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const updateQuantity = useCallback((id: string, newQty: number) => {
    sounds.playClick();
    if (newQty <= 0) {
      sounds.playDelete();
      setCart((prev) => prev.filter((item) => item.id !== id));
      return;
    }

    const roundedQty = Number(newQty.toFixed(3));
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          if (item.serialImei && roundedQty > 1) {
            sounds.playError();
            return item;
          }
          if (item.availableStock !== undefined && roundedQty > item.availableStock) {
            sounds.playError();
            return item;
          }
          return {
            ...item,
            qty: roundedQty,
            total: Math.max(0, Math.round(item.unitPrice * roundedQty) - (item.discount || 0)),
          };
        }
        return item;
      })
    );
  }, []);

  const applyItemDiscount = useCallback((id: string, discount: number) => {
    sounds.playClick();
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const lineGross = Math.round(item.unitPrice * item.qty);
          const validDiscount = Math.min(lineGross, Math.max(0, discount));
          return {
            ...item,
            discount: validDiscount,
            total: Math.max(0, lineGross - validDiscount),
          };
        }
        return item;
      })
    );
  }, []);

  const clearCart = useCallback(() => {
    sounds.playDelete();
    setCart([]);
    setDiscountAmount(0);
    setCustomerId(null);
    setCustomerName('');
    setLastScannedItem(null);
  }, []);

  const restoreCart = useCallback(
    (newCart: CartLineItem[], custId?: number | null, custName?: string, discount?: number) => {
      sounds.playClick();
      setCart(newCart);
      if (custId !== undefined) setCustomerId(custId);
      if (custName !== undefined) setCustomerName(custName);
      if (discount !== undefined) setDiscountAmount(discount);
    },
    []
  );

  const addProductToCart = useCallback(
    (
      product: { id: number; name?: string; name_ar?: string; unit?: string; metadata?: any; variants?: any[] },
      variant?: { id: number; name?: string; sale_price?: number; price?: number; total_stock?: number; barcodes?: string[] }
    ): { success: boolean; message?: string } => {
      const targetVariant = variant || product.variants?.[0] || (product as any);
      const variantId = targetVariant?.id || product.id;
      const unitPrice = targetVariant?.sale_price ?? targetVariant?.price ?? (product as any).price ?? 0;
      const productName = product.name_ar || product.name || 'منتج';
      const variantName = targetVariant?.name && targetVariant.name !== 'الافتراضي' ? targetVariant.name : undefined;
      const barcode = targetVariant?.barcodes?.[0] || (product as any).primaryBarcode || `SKU-${variantId}`;
      const availableStock = targetVariant?.total_stock !== undefined ? targetVariant.total_stock : (product as any).totalStock ?? 999;
      const meta = parseProductMetadata(product.metadata);

      const currentCart = cartRef.current;
      const totalVariantInCart = currentCart
        .filter((i) => i.variantId === variantId)
        .reduce((sum, i) => sum + i.qty, 0);

      const existingIndex = currentCart.findIndex((i) => i.variantId === variantId && !i.serialImei);
      if (existingIndex >= 0) {
        const item = currentCart[existingIndex];
        if (item.availableStock !== undefined && totalVariantInCart + 1 > item.availableStock) {
          sounds.playError();
          return {
            success: false,
            message: `الكمية المطلوبة تتجاوز الرصيد المتوفر بالمخزون (${item.availableStock})`,
          };
        }
        sounds.playBarcodeBeep();
        setCart((prev) => {
          const next = [...prev];
          const idx = next.findIndex((i) => i.variantId === variantId && !i.serialImei);
          if (idx < 0) return prev;
          const existing = next[idx];
          const newQty = Number((existing.qty + 1).toFixed(3));
          const updated = {
            ...existing,
            qty: newQty,
            total: Math.max(0, Math.round(existing.unitPrice * newQty) - (existing.discount || 0)),
          };
          next[idx] = updated;
          queueMicrotask(() => setLastScannedItem(updated));
          return next;
        });
        return { success: true };
      }

      if (availableStock <= 0 || totalVariantInCart + 1 > availableStock) {
        sounds.playError();
        return {
          success: false,
          message:
            availableStock <= 0
              ? `عذراً، الصنف "${productName}" نفد من المخزون تماماً (الرصيد: 0)`
              : `الكمية المطلوبة تتجاوز الرصيد المتوفر بالمخزون (${availableStock})`,
        };
      }

      const newItem: CartLineItem = {
        id: `${variantId}-${Date.now()}`,
        variantId,
        productName,
        variantName,
        barcode,
        unitPrice,
        qty: 1,
        availableStock,
        discount: 0,
        total: unitPrice,
        withdrawalDays: meta.withdrawal_days ? Number(meta.withdrawal_days) : null,
        activeIngredient: meta.active_ingredient || null,
        unit: product.unit || null,
      };

      sounds.playBarcodeBeep();
      setCart((prev) => [newItem, ...prev]);
      setLastScannedItem(newItem);
      return { success: true };
    },
    []
  );

  return {
    cart,
    subtotal,
    discountAmount,
    totalDiscount,
    taxRate,
    taxAmount,
    maxCashierDiscountPercent,
    total,
    totalItemCount,
    customerId,
    customerName,
    isLoading,
    lastScannedItem,
    setDiscountAmount,
    setCustomerId,
    setCustomerName,
    addItemByBarcode,
    addProductToCart,
    updateQuantity,
    applyItemDiscount,
    removeItem,
    clearCart,
    restoreCart,
  };
}

export default usePos;
