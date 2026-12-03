export interface ProductItemRow {
  id: number;
  name: string;
  nameEn?: string | null;
  category: string;
  brand: string;
  variantsCount: number;
  totalStock: number;
  unit: string;
  primaryBarcode?: string;
  price?: number; // بالقروش
  variantId?: number;
  isActive?: number;
  batchNumber?: string | null;
  expiryDate?: string | null;
  metadata?: Record<string, any>;
}
