/**
 * خدمة استعادة النسخة الاحتياطية السحابية لمنصة سيستمات (Systemat Cloud Restore Service)
 * تدير: التحقق من جلسة المالك السحابية، تنزيل الملف المشفر من حاوية systemat-backups،
 * فك التشفير المحمول (عبر أي جهاز كمبيوتر للمالك) بـ AES-256-GCM،
 * فحص سلامة وتكامل البيانات (PRAGMA integrity_check)، حفظ نسخة أمان محلية،
 * واستبدال قاعدة بيانات المتجر المعزولة بأمان تام.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import Database from 'better-sqlite3';
import {
  getDatabase,
  closeDatabase,
  getTenantDatabasePath,
  switchToTenantDatabase,
} from '../db/connection';
import { ensureCloudSession, getCloudConfig } from './supabase-client';
import { cloudLicenseService } from './license.service';
import { decryptBackupBuffer } from './cloud-crypto';

export interface RestoreResult {
  success: boolean;
  message?: string;
  safetyCopyPath?: string;
  error?: string;
}

export class CloudRestoreService {
  private getTenantId(): string | null {
    try {
      const db = getDatabase();
      const row = db
        .prepare("SELECT value FROM sync_state WHERE key = 'tenant_id'")
        .get() as { value: string } | undefined;
      if (row?.value && row.value.trim()) return row.value.trim();
    } catch {
      // تجاهل
    }
    return cloudLicenseService.getLicenseId();
  }

  async restoreFromCloud(backupId: string): Promise<RestoreResult> {
    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة (.env غير مضبوط)' };
    }

    const tenantId = this.getTenantId();
    if (!tenantId) {
      return { success: false, error: 'لا يوجد متجر سحابي معتمد لاستعادة النسخة' };
    }

    const sessionInfo = await ensureCloudSession();
    const client = sessionInfo.client;
    if (!client || !sessionInfo.authenticated) {
      return { success: false, error: 'يرجى تسجيل الدخول لحساب المتجر السحابي أولاً لاستعادة النسخة' };
    }

    const machineId = cloudLicenseService.getMachineId();

    try {
      const { data: backupRow, error: rowErr } = await client
        .from('tenant_backups')
        .select('*')
        .eq('id', backupId)
        .eq('tenant_id', tenantId)
        .single();

      if (rowErr || !backupRow?.storage_path) {
        return {
          success: false,
          error: rowErr?.message || 'لم يتم العثور على سجل النسخة الاحتياطية المطلوبة',
        };
      }

      const { data: blobData, error: dlErr } = await client.storage
        .from('systemat-backups')
        .download(backupRow.storage_path);

      if (dlErr || !blobData) {
        return {
          success: false,
          error: dlErr?.message || 'فشل تنزيل ملف النسخة الاحتياطية من التخزين السحابي',
        };
      }

      const arrayBuffer = await blobData.arrayBuffer();
      const encryptedBuffer = Buffer.from(arrayBuffer);

      // فك التشفير المحمول (مع دعم machine_id المسجل للنسخ القديمة على الأجهزة الجديدة)
      const decryptedDbBuffer = decryptBackupBuffer(encryptedBuffer, tenantId, machineId, {
        recordedMachineId: backupRow.machine_id || null,
      });

      const tempRestoredPath = path.join(
        os.tmpdir(),
        `systemat_restore_check_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.db`
      );
      fs.writeFileSync(tempRestoredPath, decryptedDbBuffer);

      const testDb = new Database(tempRestoredPath, { readonly: true });
      try {
        const integrity = testDb.pragma('integrity_check') as { integrity_check: string }[];
        if (integrity[0]?.integrity_check !== 'ok') {
          throw new Error('فشل فحص سلامة وتكامل النسخة المستعادة (بيانات تالفة أو غير صالحة)');
        }
      } finally {
        testDb.close();
      }

      const liveDbPath = getTenantDatabasePath(tenantId);
      const liveDir = path.dirname(liveDbPath);
      if (!fs.existsSync(liveDir)) {
        fs.mkdirSync(liveDir, { recursive: true });
      }
      const safetyCopyPath = `${liveDbPath}.safety_pre_restore_${Date.now()}.bak`;

      closeDatabase();

      if (fs.existsSync(liveDbPath)) {
        fs.copyFileSync(liveDbPath, safetyCopyPath);
      }

      for (const suffix of ['-wal', '-shm']) {
        const walOrShm = `${liveDbPath}${suffix}`;
        if (fs.existsSync(walOrShm)) {
          try {
            fs.unlinkSync(walOrShm);
          } catch {
            // ignore
          }
        }
      }

      fs.copyFileSync(tempRestoredPath, liveDbPath);
      try {
        fs.unlinkSync(tempRestoredPath);
      } catch {
        // ignore
      }

      // إعادة ربط الاتصال وترقية أي ترحيلات أحدث على النسخة المستعادة
      switchToTenantDatabase(tenantId);

      setTimeout(() => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const { app } = require('electron');
          if (app && typeof app.relaunch === 'function') {
            app.relaunch();
            app.exit(0);
          }
        } catch (err) {
          console.warn('[CloudRestore] يرجى إعادة تشغيل التطبيق يدوياً:', err);
        }
      }, 1000);

      return {
        success: true,
        message: 'تمت استعادة البيانات بنجاح، جاري إعادة تشغيل منصة سيستمات...',
        safetyCopyPath,
      };
    } catch (err: any) {
      console.error('[CloudRestore] فشل استعادة النسخة السحابية:', err);
      return {
        success: false,
        error: err.message || 'حدث خطأ غير متوقع أثناء استعادة النسخة السحابية',
      };
    }
  }
}

export const cloudRestoreService = new CloudRestoreService();
