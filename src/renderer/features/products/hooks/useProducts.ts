import { useState, useEffect, useCallback } from 'react';
import { ProductItemRow } from '../types';

function parseMeta(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object') return raw as Record<string, any>;
  try {
    return JSON.parse(String(raw));
  } catch {
    return {};
  }
}

export function useProducts() {
  const [products, setProducts] = useState<ProductItemRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchProducts = useCallback(async (query: string = '') => {
    setIsLoading(true);
    setError(null);
    try {
      const electron = (window as any).electron;
      if (electron?.searchProducts) {
        const res = await electron.searchProducts(query, { isActive: true });
        if (res?.success && Array.isArray(res.data)) {
          const mapped: ProductItemRow[] = res.data
            .filter((p: any) => p.is_active !== 0)
            .map((p: any) => {
              const firstVariant = p.variants?.[0];
              const firstBatch = firstVariant?.batches?.[0];
              return {
                id: p.id,
                name: p.name_ar,
                nameEn: p.name_en || null,
                category: p.category_name || 'عام',
                brand: p.brand_name || 'بدون علامة',
                variantsCount: p.variants?.length || 1,
                totalStock: p.variants?.reduce((sum: number, v: any) => sum + (v.total_stock || 0), 0) || 0,
                unit: p.unit || 'قطعة',
                primaryBarcode: firstVariant?.barcodes?.[0] || '---',
                price: firstVariant?.sale_price || 0,
                variantId: firstVariant?.id,
                isActive: p.is_active ?? 1,
                batchNumber: firstBatch?.batch_no || null,
                expiryDate: firstBatch?.expiry_date || null,
                metadata: parseMeta(p.metadata),
              };
            });
          setProducts(mapped);
          return;
        }
      }

      setProducts([]);
    } catch (err: any) {
      setError(err.message || 'تعذر تحميل المنتجات');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProducts(searchQuery);
  }, [fetchProducts, searchQuery]);

  return {
    products,
    searchQuery,
    setSearchQuery,
    isLoading,
    error,
    refresh: () => fetchProducts(searchQuery),
  };
}

export default useProducts;
