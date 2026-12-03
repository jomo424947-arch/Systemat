-- Migration 013: فهارس وتحسينات نزاهة جدول العملاء وحسابات الآجل
-- منع تكرار رقم الهاتف للعملاء النشطين على مستوى قاعدة البيانات وتسريع البحث

-- في حال وجود أرقام هواتف مكررة لعملاء نشطين سابقين، يتم الإبقاء على الأحدث وتفريغ المكرر القديم لتفادي فشل الفهرس
UPDATE customers
SET phone = NULL
WHERE phone IS NOT NULL
  AND TRIM(phone) <> ''
  AND is_active = 1
  AND id NOT IN (
    SELECT MAX(id)
    FROM customers
    WHERE phone IS NOT NULL AND TRIM(phone) <> '' AND is_active = 1
    GROUP BY TRIM(phone)
  );

-- تحويل أي أرقام هواتف فارغة نصياً إلى NULL
UPDATE customers SET phone = NULL WHERE phone IS NOT NULL AND TRIM(phone) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_unique_active_phone
ON customers(phone)
WHERE phone IS NOT NULL AND phone <> '' AND is_active = 1;

CREATE INDEX IF NOT EXISTS idx_customers_active_name
ON customers(name, is_active);
