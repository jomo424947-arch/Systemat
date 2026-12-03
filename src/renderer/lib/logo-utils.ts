/**
 * أداة ضغط وتحويل شعار المتجر (Logo) إلى Data URL خفيف متوافق مع CSP في Electron
 * تقوم بتصغير الصورة إلى أقصى أبعاد 256x256 بكسل وتصديرها بصيغة WebP/PNG صالحة للعرض والطباعة والمزامنة.
 */

export async function compressLogoFileToDataUrl(
  file: File,
  maxDimension: number = 256
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (PNG / JPG / WEBP).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('حجم الصورة كبير جداً. يرجى اختيار صورة أصغر من 5 ميجابايت.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تعذر تحميل الصورة للمعالجة.'));
    image.src = rawDataUrl;
  });

  const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round((img.width || maxDimension) * scale));
  const targetH = Math.max(1, Math.round((img.height || maxDimension) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  // نستخدم PNG للحفاظ على الشفافية وتوافق الطباعة الحرارية و Electron، أو WebP لو الحجم كبير
  let output = canvas.toDataURL('image/webp', 0.86);
  if (!output.startsWith('data:image/webp') || output.length > 120_000) {
    output = canvas.toDataURL('image/png');
  }
  if (output.length > 150_000) {
    output = canvas.toDataURL('image/jpeg', 0.82);
  }
  return output;
}
