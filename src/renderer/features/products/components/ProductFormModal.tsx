import React, { useState, useEffect } from 'react';
import {
  Tag,
  Edit3,
  Barcode,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Stethoscope,
  Package,
} from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Input } from '../../../components/common/Input';
import { GlassIcon } from '../../../components/common/GlassIcon';
import { sounds } from '../../../lib/sounds';
import { useToast } from '../../../components/common/ToastContext';
import { useSystemat } from '../../../lib/SystematContext';
import { ProductItemRow } from '../types';

interface ProductFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  productToEdit?: ProductItemRow | null;
}

export function ProductFormModal({
  isOpen,
  onClose,
  onSuccess,
  productToEdit,
}: ProductFormModalProps): React.ReactElement | null {
  const { success: toastSuccess, error: toastError } = useToast();
  const { businessConfig, businessType, bi, language } = useSystemat();

  const categories = businessConfig.defaultCategories;
  const units = businessConfig.defaultUnits;
  const showExpiry = businessConfig.features.expiryFefo;
  const showVetMeta = businessConfig.features.vetMetadata;

  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [categoryName, setCategoryName] = useState(categories[0]);
  const [brandName, setBrandName] = useState('');
  const [unit, setUnit] = useState(units[0]);
  const [priceStr, setPriceStr] = useState('');
  const [costPriceStr, setCostPriceStr] = useState('');
  const [barcode, setBarcode] = useState('');
  const [initialStockStr, setInitialStockStr] = useState('10');
  const [minStockStr, setMinStockStr] = useState('5');
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [priceReason, setPriceReason] = useState('');

  // حقول إضافية للصيدلية البيطرية (تُحفظ داخل products.metadata)
  const [activeIngredient, setActiveIngredient] = useState('');
  const [targetSpecies, setTargetSpecies] = useState('');
  const [withdrawalDays, setWithdrawalDays] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const isEditing = !!productToEdit;

  useEffect(() => {
    if (!isOpen) return;

    if (productToEdit) {
      setNameAr(productToEdit.name || '');
      setNameEn((productToEdit as any).nameEn || '');
      setCategoryName(productToEdit.category || categories[0]);
      setBrandName(
        productToEdit.brand === 'بدون علامة' || productToEdit.brand === 'بدون شركة'
          ? ''
          : productToEdit.brand || ''
      );
      setUnit((productToEdit as any).unit || units[0]);
      setPriceStr(productToEdit.price ? (productToEdit.price / 100).toString() : '0');
      setCostPriceStr('');
      setBarcode(productToEdit.primaryBarcode === '---' ? '' : productToEdit.primaryBarcode || '');
      setInitialStockStr((productToEdit.totalStock ?? 0).toString());
      setMinStockStr('5');
      setBatchNo((productToEdit as any).batchNumber || '');
      setExpiryDate((productToEdit as any).expiryDate || '');
      setPriceReason('');
      const meta = (productToEdit as any).metadata || {};
      setActiveIngredient(meta.active_ingredient || '');
      setTargetSpecies(meta.target_species || '');
      setWithdrawalDays(meta.withdrawal_days ? String(meta.withdrawal_days) : '');
    } else {
      setNameAr('');
      setNameEn('');
      setCategoryName(categories[0]);
      setBrandName('');
      setUnit(units[0]);
      setPriceStr('');
      setCostPriceStr('');
      setBarcode('');
      setInitialStockStr('10');
      setMinStockStr('5');
      if (showExpiry) {
        const future = new Date();
        future.setFullYear(future.getFullYear() + 2);
        setExpiryDate(future.toISOString().slice(0, 10));
        setBatchNo(`BATCH-${Date.now().toString().slice(-6)}`);
      } else {
        setExpiryDate('');
        setBatchNo('');
      }
      setActiveIngredient('');
      setTargetSpecies('');
      setWithdrawalDays('');
      setPriceReason('');
    }
  }, [productToEdit, isOpen, businessType]);

  if (!isOpen) return null;

  const handleGenerateBarcode = async () => {
    sounds.playClick();
    try {
      const electron = (window as any).electron;
      if (electron?.generateBarcode) {
        const res = await electron.generateBarcode();
        const code = typeof res === 'string' ? res : res?.data;
        if (code) {
          setBarcode(code);
          toastSuccess(bi('تم توليد باركود داخلي فريد (EAN-13)', 'Generated unique internal barcode (EAN-13)'));
          return;
        }
      }
    } catch {
      // fallback below
    }
    const base12 = `200${Math.floor(100000000 + Math.random() * 900000000)}`.slice(0, 12);
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += parseInt(base12[i], 10) * (i % 2 === 0 ? 1 : 3);
    }
    const checkDigit = (10 - (sum % 10)) % 10;
    setBarcode(`${base12}${checkDigit}`);
    toastSuccess(bi('تم توليد باركود داخلي فريد', 'Generated unique internal barcode'));
  };

  const daysRemaining = expiryDate
    ? Math.ceil((new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameAr.trim()) {
      sounds.playError();
      toastError(bi('يرجى إدخال اسم الصنف / المنتج', 'Please enter product name'));
      return;
    }

    const priceNum = parseFloat(priceStr);
    if (isNaN(priceNum) || priceNum <= 0) {
      sounds.playError();
      toastError(bi('يرجى إدخال سعر بيع صحيح أكبر من الصفر', 'Please enter a valid sale price'));
      return;
    }

    // منع حفظ أي منتج أو دواء بتاريخ صلاحية منتهٍ بالفعل + إلزامية الصلاحية والتشغيلة للصيدليات البيطرية
    if (showExpiry) {
      const todayIso = new Date().toISOString().slice(0, 10);
      if (expiryDate.trim() && expiryDate.trim() < todayIso) {
        sounds.playError();
        toastError(
          bi(
            'لا يمكن تسجيل صنف/دواء بتاريخ صلاحية منتهٍ بالفعل! يرجى مراجعة تاريخ الانتهاء.',
            'Cannot save an item with an already-expired date!'
          )
        );
        return;
      }
      if (businessType === 'vet_pharmacy' && !isEditing) {
        const stockVal = parseInt(initialStockStr, 10) || 0;
        if (stockVal > 0 && (!expiryDate.trim() || !batchNo.trim())) {
          sounds.playError();
          toastError(
            bi(
              'رقم التشغيلة وتاريخ الصلاحية إلزاميان للأدوية واللقاحات البيطرية عند إضافة رصيد.',
              'Batch number and expiry date are required for veterinary medicines.'
            )
          );
          return;
        }
      }
    }

    setIsLoading(true);
    try {
      const electron = (window as any).electron;
      const piasters = Math.round(priceNum * 100);
      const costPiasters = costPriceStr ? Math.round(parseFloat(costPriceStr) * 100) : 0;
      const minStockNum = parseInt(minStockStr, 10) || 5;

      const metadata: Record<string, unknown> = {};
      if (showVetMeta) {
        if (activeIngredient.trim()) metadata.active_ingredient = activeIngredient.trim();
        if (targetSpecies.trim()) metadata.target_species = targetSpecies.trim();
        if (withdrawalDays.trim()) metadata.withdrawal_days = parseInt(withdrawalDays.trim(), 10) || 0;
      }

      if (isEditing && productToEdit) {
        const stockNum = parseInt(initialStockStr, 10);
        const updatePayload: any = {
          name_ar: nameAr.trim(),
          name_en: nameEn.trim() || null,
          category_name: categoryName.trim() || categories[0],
          brand_name: brandName.trim() || null,
          unit: unit.trim() || units[0],
          sale_price: piasters,
          barcode: barcode.trim() || null,
          variant_id: productToEdit.variantId,
          min_stock: minStockNum,
          price_change_reason: priceReason.trim() || undefined,
          metadata,
        };
        if (costPriceStr.trim() !== '' && !isNaN(costPiasters) && costPiasters >= 0) {
          updatePayload.cost_price = costPiasters;
        }
        if (batchNo.trim()) updatePayload.batch_no = batchNo.trim();
        if (expiryDate.trim()) updatePayload.expiry_date = expiryDate.trim();
        if (!isNaN(stockNum) && stockNum >= 0 && stockNum !== productToEdit.totalStock) {
          updatePayload.stock = stockNum;
        }

        const res = electron?.updateProduct
          ? await electron.updateProduct(productToEdit.id, updatePayload)
          : await electron?.invoke?.('products:update', productToEdit.id, updatePayload);

        if (res && res.success === false) {
          throw new Error(res.error || bi('تعذر تحديث بيانات الصنف', 'Failed to update product'));
        }

        sounds.playSaleSuccess();
        toastSuccess(bi('تم تحديث بيانات الصنف بنجاح', 'Product updated successfully'));
      } else {
        const stock = parseInt(initialStockStr, 10) || 0;
        const payload = {
          name_ar: nameAr.trim(),
          name_en: nameEn.trim() || null,
          category_name: categoryName.trim() || categories[0],
          brand_name: brandName.trim() || null,
          unit: unit.trim() || units[0],
          metadata,
          variants: [
            {
              name: bi('الافتراضي', 'Default'),
              sale_price: piasters,
              cost_price: costPiasters,
              min_stock: minStockNum,
              initial_stock: stock,
              batch_no: showExpiry ? batchNo.trim() || `BATCH-${Date.now().toString().slice(-6)}` : undefined,
              expiry_date: showExpiry && expiryDate.trim() ? expiryDate.trim() : null,
              barcodes: barcode.trim() ? [barcode.trim()] : [],
            },
          ],
        };

        const res = electron?.createProduct
          ? await electron.createProduct(payload)
          : await electron?.invoke?.('products:create', payload);

        if (res && res.success === false) {
          throw new Error(res.error || bi('تعذر إضافة الصنف', 'Failed to create product'));
        }

        sounds.playSaleSuccess();
        toastSuccess(bi('تمت إضافة الصنف بنجاح', 'Product added successfully'));
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      sounds.playError();
      toastError(err.message || bi('حدث خطأ أثناء حفظ الصنف', 'Error saving product'));
    } finally {
      setIsLoading(false);
    }
  };

  const singular = language === 'en' ? businessConfig.terms.productSingularEn : businessConfig.terms.productSingularAr;
  const brandLabel = language === 'en' ? businessConfig.terms.brandLabelEn : businessConfig.terms.brandLabelAr;
  const placeholder = language === 'en'
    ? businessConfig.defaultProductPlaceholderEn
    : businessConfig.defaultProductPlaceholderAr;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? `${bi('تعديل بيانات', 'Edit')} ${singular}` : `${bi('إضافة', 'Add New')} ${singular}`}
      width={620}
      icon={<GlassIcon icon={isEditing ? Edit3 : Tag} size="sm" variant="brand" />}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* الاسم العربي والإنجليزي */}
        <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 12 }}>
          <Input
            label={`${bi('اسم الصنف (عربي)', 'Product Name (Arabic)')} *`}
            value={nameAr}
            onChange={(e) => setNameAr(e.target.value)}
            placeholder={placeholder}
            required
            autoFocus
          />
          <Input
            label={bi('الاسم بالإنجليزية (اختياري)', 'English Name (Optional)')}
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            placeholder="English name"
            style={{ direction: 'ltr' }}
          />
        </div>

        {/* التصنيف والماركة والوحدة */}
        <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 0.9fr', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 5 }}>
              {bi('التصنيف', 'Category')}
            </label>
            <select
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              className="in"
              style={{ height: 42 }}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              {!categories.includes(categoryName) && categoryName && (
                <option value={categoryName}>{categoryName}</option>
              )}
            </select>
          </div>

          <Input
            label={brandLabel}
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            placeholder={bi('اختياري', 'Optional')}
          />

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 5 }}>
              {bi('وحدة القياس', 'Unit')}
            </label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="in"
              style={{ height: 42 }}
            >
              {units.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
              {!units.includes(unit) && unit && <option value={unit}>{unit}</option>}
            </select>
          </div>
        </div>

        {/* السعر والتكلفة والرصيد والحد الأدنى */}
        <div className="resp-grid-4" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.85fr 0.85fr', gap: 12 }}>
          <Input
            label={`${bi('سعر البيع', 'Sale Price')} *`}
            type="number"
            step="0.01"
            min="0"
            value={priceStr}
            onChange={(e) => setPriceStr(e.target.value)}
            placeholder="0.00"
            required
          />
          <Input
            label={bi('سعر التكلفة / الشراء', 'Cost Price')}
            type="number"
            step="0.01"
            min="0"
            value={costPriceStr}
            onChange={(e) => setCostPriceStr(e.target.value)}
            placeholder="0.00"
          />
          <Input
            label={isEditing ? bi('الرصيد الحالي', 'Current Stock') : bi('الرصيد الافتتاحي', 'Initial Stock')}
            type="number"
            min="0"
            value={initialStockStr}
            onChange={(e) => setInitialStockStr(e.target.value)}
          />
          <Input
            label={bi('حد النواقص', 'Min Stock')}
            type="number"
            min="0"
            value={minStockStr}
            onChange={(e) => setMinStockStr(e.target.value)}
          />
        </div>

        {/* قسم التشغيلات والصلاحية FEFO — يظهر للصيدلية البيطرية والتجزئة */}
        {showExpiry && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-soft)',
              border: '1px solid var(--border-light)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-primary)' }}>
                <Calendar size={14} />
                <span>{bi('بيانات التشغيلة وتاريخ الصلاحية (FEFO)', 'Batch & Expiry Tracking (FEFO)')}</span>
              </span>
              {daysRemaining !== null && (
                <span
                  className={
                    daysRemaining <= 0
                      ? 'badge badge-danger'
                      : daysRemaining <= 45
                        ? 'badge badge-warn'
                        : 'badge badge-success'
                  }
                >
                  {daysRemaining <= 0
                    ? bi('منتهي الصلاحية', 'Expired')
                    : bi(`متبقي ${daysRemaining} يوم`, `${daysRemaining}d remaining`)}
                </span>
              )}
            </div>

            <div className="resp-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Input
                label={bi('رقم التشغيلة (Batch No)', 'Batch Number')}
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="BATCH-202601"
                style={{ direction: 'ltr' }}
              />
              <Input
                label={bi('تاريخ انتهاء الصلاحية', 'Expiry Date')}
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                style={{ direction: 'ltr' }}
              />
            </div>
          </div>
        )}

        {/* قسم البيانات البيطرية التخصصية — يظهر حصراً في نظام الصيدلية البيطرية */}
        {showVetMeta && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 10,
              backgroundColor: 'var(--bg-surface-soft)',
              border: '1px solid var(--border-light)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <span style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-primary)' }}>
              <Stethoscope size={14} />
              <span>{bi('المعلومات البيطرية الإضافية (اختياري)', 'Veterinary Specifications (Optional)')}</span>
            </span>

            <div className="resp-grid-3" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 0.8fr', gap: 10 }}>
              <Input
                label={bi('المادة الفعالة', 'Active Ingredient')}
                value={activeIngredient}
                onChange={(e) => setActiveIngredient(e.target.value)}
                placeholder={bi('مثال: Oxytetracycline', 'e.g. Oxytetracycline')}
              />
              <Input
                label={bi('الحيوان المستهدف', 'Target Species')}
                value={targetSpecies}
                onChange={(e) => setTargetSpecies(e.target.value)}
                placeholder={bi('أبقار / دواجن / أليفة', 'Cattle / Poultry / Pets')}
              />
              <Input
                label={bi('فترة السحب (أيام)', 'Withdrawal (Days)')}
                type="number"
                min="0"
                value={withdrawalDays}
                onChange={(e) => setWithdrawalDays(e.target.value)}
                placeholder="7"
              />
            </div>
          </div>
        )}

        {/* الباركود وزر التوليد */}
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1 }}>
            <Input
              label={bi('الباركود (دولي أو داخلي)', 'Barcode (EAN / Internal)')}
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder={bi('امسح الباركود أو اضغط توليد تلقائي', 'Scan or click Generate')}
              icon={<Barcode size={15} />}
              style={{ direction: 'ltr' }}
            />
          </div>
          <Button type="button" variant="secondary" onClick={handleGenerateBarcode} style={{ height: 42 }}>
            <Package size={15} />
            <span>{bi('توليد باركود', 'Generate')}</span>
          </Button>
        </div>

        {isEditing && (
          <Input
            label={bi('سبب تعديل السعر (اختياري لتوثيق السجل)', 'Price Change Reason (Optional)')}
            value={priceReason}
            onChange={(e) => setPriceReason(e.target.value)}
            placeholder={bi('مثال: تحديث سعر المورد', 'e.g. Supplier price update')}
          />
        )}

        {showExpiry && daysRemaining !== null && daysRemaining <= 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 12px',
              borderRadius: 8,
              backgroundColor: 'var(--color-danger-bg)',
              color: 'var(--color-danger-text)',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            <AlertCircle size={15} />
            <span>{bi('تنبيه: تاريخ الصلاحية المدخل منتهٍ بالفعل ولن يُسمح بصرفه في البيع.', 'Warning: Entered expiry date is already expired.')}</span>
          </div>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            paddingTop: 12,
            borderTop: '1px solid var(--border-light)',
          }}
        >
          <Button type="button" variant="secondary" onClick={onClose}>
            {bi('إلغاء', 'Cancel')}
          </Button>
          <Button type="submit" variant="primary" isLoading={isLoading}>
            <CheckCircle2 size={16} />
            <span>{isEditing ? bi('حفظ التعديلات', 'Save Changes') : bi('إضافة وحفظ الصنف', 'Add Product')}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default ProductFormModal;
