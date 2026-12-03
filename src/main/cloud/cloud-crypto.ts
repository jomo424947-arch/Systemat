/**
 * وحدة التشفير وفك التشفير للنسخ الاحتياطية السحابية
 * تعتمد خوارزمية AES-256-GCM مع اشتقاق المفاتيح عبر PBKDF2 والضغط عبر Gzip
 * تدعم صيغتين:
 * 1. 'SYBC' (Portable Tenant Vault): مرتبطة بمعرف المتجر فقط للسماح باستعادة النسخة على أي كمبيوتر جديد عند تعطل الجهاز القديم
 * 2. 'JKBC' (Hardware-Bound Legacy): مرتبطة بمعرف الترخيص + معرف الجهاز للتوافق الكامل مع الإصدارات والاختبارات السابقة
 */

import crypto from 'crypto';
import zlib from 'zlib';

const MAGIC_LEGACY = Buffer.from('JKBC', 'utf-8'); // 4 bytes
const MAGIC_PORTABLE = Buffer.from('SYBC', 'utf-8'); // 4 bytes
const SALT_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = 4 + SALT_LENGTH + IV_LENGTH + TAG_LENGTH; // 64 bytes
const PBKDF2_ITERATIONS = 100000;
const KEY_LENGTH = 32; // 256 bits

export interface BackupCryptoOptions {
  /** عند التفعيل، يمكن فك التشفير على أي جهاز كمبيوتر جديد يملكه نفس المتجر */
  portable?: boolean;
  /** معرف الجهاز الأصلي المخزن في سجل tenant_backups لفك النسخ القديمة على جهاز جديد */
  recordedMachineId?: string | null;
}

function deriveKey(secret: string, salt: Buffer): Buffer {
  return crypto.pbkdf2Sync(secret, salt, PBKDF2_ITERATIONS, KEY_LENGTH, 'sha256');
}

function buildPortableSecret(tenantId: string): string {
  return `${tenantId.trim()}:systemat-portable-cloud-vault-v3`;
}

function buildLegacySecret(licenseId: string, machineId: string): string {
  return `${licenseId.trim()}:${machineId.trim()}`;
}

/**
 * ضغط وتشفير ملف قاعدة البيانات
 */
export function encryptBackupBuffer(
  dbBuffer: Buffer,
  licenseId: string,
  machineId: string,
  options?: BackupCryptoOptions
): Buffer {
  const isPortable = options?.portable === true;
  const magic = isPortable ? MAGIC_PORTABLE : MAGIC_LEGACY;
  const secret = isPortable
    ? buildPortableSecret(licenseId)
    : buildLegacySecret(licenseId, machineId);

  const gzipped = zlib.gzipSync(dbBuffer, { level: 9 });
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = deriveKey(secret, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(gzipped), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([magic, salt, iv, tag, ciphertext]);
}

/**
 * فك تشفير وفك ضغط النسخة الاحتياطية (يدعم النسخ المحمولة SYBC والنسخ القديمة JKBC)
 */
export function decryptBackupBuffer(
  encryptedBuffer: Buffer,
  licenseId: string,
  machineId: string,
  options?: BackupCryptoOptions
): Buffer {
  if (encryptedBuffer.length < HEADER_LENGTH) {
    throw new Error('الملف المشفر تالف أو أصغر من الترويسة المطلوبة');
  }

  const magic = encryptedBuffer.subarray(0, 4);
  const isPortable = magic.equals(MAGIC_PORTABLE);
  const isLegacy = magic.equals(MAGIC_LEGACY);

  if (!isPortable && !isLegacy) {
    throw new Error('تنسيق ملف النسخة السحابية غير صالح أو غير مدعوم (شفرة مجهولة)');
  }

  const salt = encryptedBuffer.subarray(4, 36);
  const iv = encryptedBuffer.subarray(36, 48);
  const tag = encryptedBuffer.subarray(48, 64);
  const ciphertext = encryptedBuffer.subarray(64);

  const candidateSecrets: string[] = [];
  if (isPortable) {
    candidateSecrets.push(buildPortableSecret(licenseId));
  } else {
    candidateSecrets.push(buildLegacySecret(licenseId, machineId));
    if (options?.recordedMachineId && options.recordedMachineId.trim() !== machineId.trim()) {
      candidateSecrets.push(buildLegacySecret(licenseId, options.recordedMachineId));
    }
  }

  let decryptedGzipped: Buffer | null = null;
  for (const secret of candidateSecrets) {
    try {
      const key = deriveKey(secret, salt);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      decryptedGzipped = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      break;
    } catch {
      // محاولة المفتاح البديل إن وجد
    }
  }

  if (!decryptedGzipped) {
    throw new Error('فشل فك التشفير: مفتاح الترخيص أو معرف الجهاز غير متطابقين، أو الملف تم العبث به');
  }

  try {
    return zlib.gunzipSync(decryptedGzipped);
  } catch (err: any) {
    throw new Error(`فشل فك ضغط ملف النسخة الاحتياطية: ${err.message}`);
  }
}
