/**
 * معالجة وحساب المبالغ المالية بالقروش (أو أصغر وحدة نقدية)
 * يدعم العملة الديناميكية وعدد الخانات العشرية المحددة في إعدادات المتجر
 */

let activeCurrencySymbol = 'ج.م';
let activeDecimalPlaces = 2;

/**
 * تحديث العملة وعدد الخانات العشرية النشطة على مستوى التطبيق والطباعة
 */
export function configureMoneyFormat(currencySymbol?: string, decimalPlaces?: number): void {
  if (currencySymbol && currencySymbol.trim()) {
    activeCurrencySymbol = currencySymbol.trim();
  }
  if (decimalPlaces === 0 || decimalPlaces === 2 || decimalPlaces === 3) {
    activeDecimalPlaces = decimalPlaces;
  }
}

export function getActiveCurrencySymbol(): string {
  return activeCurrencySymbol;
}

/** تحويل من الوحدة الأساسية (جنيه/ريال) إلى قروش/هللات */
export function toPiasters(pounds: number): number {
  return Math.round(pounds * 100);
}

/** تحويل من قروش إلى الوحدة الأساسية */
export function toPounds(piasters: number): number {
  return piasters / 100;
}

/** تنسيق المبلغ كرقم عشري دون لاحقة */
export function formatPiastersToPounds(piasters: number, decimals?: number): string {
  const d = decimals ?? activeDecimalPlaces;
  return (piasters / 100).toFixed(d);
}

/** تنسيق المبلغ للعرض بعملة المتجر النشطة */
export function formatMoney(piasters: number, currencyOverride?: string): string {
  const sym = currencyOverride?.trim() || activeCurrencySymbol;
  return (piasters / 100).toFixed(activeDecimalPlaces) + ' ' + sym;
}
