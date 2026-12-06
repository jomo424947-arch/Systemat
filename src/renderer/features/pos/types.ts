export interface CartLineItem {
  id: string;
  variantId: number;
  productName: string;
  variantName?: string;
  barcode: string;
  unitPrice: number; // بالقروش
  qty: number;
  availableStock?: number;
  discount: number; // بالقروش
  total: number; // بالقروش
  withdrawalDays?: number | null;
  activeIngredient?: string | null;
  unit?: string | null;
  serialId?: number | null;
  serialImei?: string | null;
  warrantyMonths?: number | null;
}
