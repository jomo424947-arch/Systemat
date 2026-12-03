import { z } from 'zod';

const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

/**
 * توحيد وتنظيف رقم الهاتف (تحويل الأرقام العربية وإزالة المسافات والشرطات)
 */
export function normalizeCustomerPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const converted = phone
    .trim()
    .replace(/[٠-٩]/g, (d) => ARABIC_DIGITS_MAP[d] ?? d)
    .replace(/[\s\-().]/g, '');
  return converted.length > 0 ? converted : null;
}

export const createCustomerSchema = z.object({
  name: z
    .string({ required_error: 'اسم العميل مطلوب' })
    .trim()
    .min(2, 'اسم العميل يجب أن يتكون من حرفين على الأقل')
    .max(120, 'اسم العميل طويل جداً'),
  phone: z
    .string()
    .nullable()
    .optional()
    .transform((val) => normalizeCustomerPhone(val))
    .refine(
      (val) => !val || /^\+?\d{7,15}$/.test(val),
      'رقم الهاتف غير صحيح (يجب أن يتكون من 7 إلى 15 رقماً)'
    ),
  credit_limit: z
    .number()
    .int('الحد الائتماني يجب أن يكون بالقروش (عدد صحيح)')
    .min(0, 'الحد الائتماني لا يمكن أن يكون سالباً')
    .max(1_000_000_000, 'الحد الائتماني يتجاوز الحد الأقصى المسموح')
    .optional()
    .default(0),
  initial_balance: z
    .number()
    .int('الرصيد الافتتاحي يجب أن يكون بالقروش (عدد صحيح)')
    .min(0, 'الرصيد الافتتاحي لا يمكن أن يكون سالباً')
    .max(1_000_000_000, 'الرصيد الافتتاحي يتجاوز الحد الأقصى المسموح')
    .optional()
    .default(0),
  notes: z
    .string()
    .max(500, 'الملاحظات لا يمكن أن تتجاوز 500 حرف')
    .nullable()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : null)),
});

export const updateCustomerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'اسم العميل يجب أن يتكون من حرفين على الأقل')
    .max(120, 'اسم العميل طويل جداً')
    .optional(),
  phone: z
    .string()
    .nullable()
    .optional()
    .transform((val) => (val === undefined ? undefined : normalizeCustomerPhone(val)))
    .refine(
      (val) => val === undefined || val === null || /^\+?\d{7,15}$/.test(val),
      'رقم الهاتف غير صحيح (يجب أن يتكون من 7 إلى 15 رقماً)'
    ),
  credit_limit: z
    .number()
    .int('الحد الائتماني يجب أن يكون بالقروش (عدد صحيح)')
    .min(0, 'الحد الائتماني لا يمكن أن يكون سالباً')
    .max(1_000_000_000, 'الحد الائتماني يتجاوز الحد الأقصى المسموح')
    .optional(),
  notes: z
    .string()
    .max(500, 'الملاحظات لا يمكن أن تتجاوز 500 حرف')
    .nullable()
    .optional()
    .transform((val) =>
      val === undefined ? undefined : val && val.trim().length > 0 ? val.trim() : null
    ),
  is_active: z.union([z.literal(0), z.literal(1), z.boolean()]).optional(),
});

export const customerPaymentSchema = z.object({
  customerId: z.number().int().positive('معرف العميل غير صالح'),
  amount: z
    .number()
    .int('مبلغ السداد يجب أن يكون بالقروش')
    .positive('مبلغ السداد يجب أن يكون أكبر من الصفر')
    .max(1_000_000_000, 'مبلغ السداد يتجاوز الحد الأقصى المسموح'),
  paymentMethod: z.enum(['cash', 'card', 'transfer', 'wallet', 'other']).or(z.string().min(1)),
  note: z.string().max(500).nullable().optional(),
  userId: z.number().int().positive().optional(),
  shiftId: z.number().int().positive().nullable().optional(),
});
