/**
 * خدمة النسخ الاحتياطي السحابي المشفر لمنصة سيستمات (Systemat Cloud Backup Service)
 * تدير: أخذ لقطة ذرية بـ VACUUM INTO، ضغط Gzip، تشفير AES-256-GCM،
 * الرفع المباشر إلى حاوية systemat-backups المعزولة بـ RLS لكل متجر وتسجيلها في tenant_backups،
 * وتطبيق سياسة الاحتفاظ بـ N نسخ.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { ensureCloudSession, getCloudConfig } from './supabase-client';
import { cloudLicenseService } from './license.service';
import { encryptBackupBuffer } from './cloud-crypto';
import { cloudRetryQueueService } from './retry-queue.service';

export interface CloudBackupItem {
  id: string;
  license_id: string;
  created_at: string;
  size_bytes: number;
  storage_path: string;
  app_version?: string | null;
}

export interface CloudBackupResult {
  success: boolean;
  backupId?: string;
  createdAt?: string;
  sizeBytes?: number;
  error?: string;
  enqueued?: boolean;
}

export class CloudBackupService {
  private db?: Database.Database;
  private autoBackupTimer: NodeJS.Timeout | null = null;

  constructor(db?: Database.Database) {
    this.db = db;
    cloudRetryQueueService.setBackupExecutor(async () => {
      const res = await this.performBackup(false);
      return res.success;
    });
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  private getTenantId(): string | null {
    try {
      const db = this.getDb();
      const syncRow = db
        .prepare("SELECT value FROM sync_state WHERE key = 'tenant_id'")
        .get() as { value: string } | undefined;
      if (syncRow?.value && syncRow.value.trim()) return syncRow.value.trim();
    } catch {
      // جدول sync_state قد لا يكون مهيأً بعد
    }
    return cloudLicenseService.getLicenseId();
  }

  private getAppVersion(): string {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { app } = require('electron');
      if (app && typeof app.getVersion === 'function') {
        return app.getVersion();
      }
    } catch {
      // بيئة الاختبار
    }
    return '3.0.0';
  }

  getRetentionCount(): number {
    try {
      const db = this.getDb();
      const row = db
        .prepare("SELECT value FROM settings WHERE key = 'cloud_backup_retention_count'")
        .get() as { value: string } | undefined;
      const count = parseInt(row?.value || '7', 10);
      return isNaN(count) || count < 1 ? 7 : count;
    } catch {
      return 7;
    }
  }

  isAutoBackupEnabled(): boolean {
    try {
      const db = this.getDb();
      const row = db
        .prepare("SELECT value FROM settings WHERE key = 'cloud_auto_backup_enabled'")
        .get() as { value: string } | undefined;
      return row?.value === '1' || row?.value === 'true';
    } catch {
      return false;
    }
  }

  setAutoBackup(enabled: boolean, intervalHours: number = 24): void {
    const db = this.getDb();
    const val = enabled ? '1' : '0';
    db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES ('cloud_auto_backup_enabled', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(val);

    db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES ('cloud_auto_backup_interval_hours', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(intervalHours.toString());

    this.setupAutoBackupScheduler();
  }

  setupAutoBackupScheduler(): void {
    if (this.autoBackupTimer) {
      clearInterval(this.autoBackupTimer);
      this.autoBackupTimer = null;
    }

    if (!this.isAutoBackupEnabled()) return;

    let intervalHours = 24;
    try {
      const db = this.getDb();
      const row = db
        .prepare("SELECT value FROM settings WHERE key = 'cloud_auto_backup_interval_hours'")
        .get() as { value: string } | undefined;
      if (row?.value) {
        const parsed = parseInt(row.value, 10);
        if (!isNaN(parsed) && parsed > 0) intervalHours = parsed;
      }
    } catch {
      // تجاهل
    }

    const intervalMs = intervalHours * 60 * 60 * 1000;
    this.autoBackupTimer = setInterval(() => {
      this.performBackup(true).catch((err) => {
        console.warn('[CloudBackup] خطأ في النسخ الدوري:', err);
      });
    }, intervalMs);
  }

  private takeSafeDatabaseSnapshot(): Buffer {
    const db = this.getDb();
    const tempDir = os.tmpdir();
    const tempSnapshotPath = path.join(
      tempDir,
      `systemat_cloud_snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.db`
    );

    try {
      db.exec(`VACUUM INTO '${tempSnapshotPath.replace(/'/g, "''")}'`);
      return fs.readFileSync(tempSnapshotPath);
    } finally {
      if (fs.existsSync(tempSnapshotPath)) {
        try {
          fs.unlinkSync(tempSnapshotPath);
        } catch {
          // تنظيف هادئ
        }
      }
    }
  }

  async performBackup(enqueueOnFailure: boolean = true): Promise<CloudBackupResult> {
    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة (.env غير مضبوط)' };
    }

    const tenantId = this.getTenantId();
    const machineId = cloudLicenseService.getMachineId();
    if (!tenantId) {
      return {
        success: false,
        error: 'يرجى تسجيل حساب المتجر السحابي أولاً لتفعيل النسخ الاحتياطي المشفر',
      };
    }

    const sessionInfo = await ensureCloudSession(this.getDb());
    const client = sessionInfo.client;
    if (!client || !sessionInfo.authenticated) {
      if (enqueueOnFailure) {
        cloudRetryQueueService.enqueue('backup');
        return { success: false, enqueued: true, error: 'تعذر التحقق من الجلسة السحابية، تم حفظ العملية لإعادة المحاولة' };
      }
      return { success: false, error: 'يرجى تسجيل الدخول لحساب المتجر السحابي أولاً لرفع النسخة الاحتياطية' };
    }

    try {
      const dbBuffer = this.takeSafeDatabaseSnapshot();
      const encryptedBuffer = encryptBackupBuffer(dbBuffer, tenantId, machineId, { portable: true });

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `systemat_backup_${timestamp}.db.gz.enc`;
      const storagePath = `${tenantId}/${fileName}`;
      const retentionCount = this.getRetentionCount();
      const appVersion = this.getAppVersion();

      // الرفع المباشر إلى حاوية systemat-backups المحمية بـ RLS للمتجر الموثق
      const { error: storageErr } = await client.storage
        .from('systemat-backups')
        .upload(storagePath, encryptedBuffer, {
          contentType: 'application/octet-stream',
          upsert: true,
        });

      if (storageErr) {
        throw new Error(storageErr.message || 'فشل رفع النسخة المشفرة إلى حاوية التخزين');
      }

      const { data: insertedRow, error: insertErr } = await client
        .from('tenant_backups')
        .insert({
          tenant_id: tenantId,
          machine_id: machineId,
          size_bytes: encryptedBuffer.length,
          storage_path: storagePath,
          app_version: appVersion,
        })
        .select('*')
        .single();

      if (insertErr) {
        throw new Error(insertErr.message || 'فشل توثيق سجل النسخة الاحتياطية');
      }

      // تطبيق سياسة الاحتفاظ بأحدث N نسخ وحذف الأقدم تلقائياً
      try {
        const { data: allRows } = await client
          .from('tenant_backups')
          .select('id, storage_path')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false });

        if (Array.isArray(allRows) && allRows.length > retentionCount) {
          const stale = allRows.slice(retentionCount);
          const stalePaths = stale.map((r) => r.storage_path).filter(Boolean);
          const staleIds = stale.map((r) => r.id);
          if (stalePaths.length > 0) {
            await client.storage.from('systemat-backups').remove(stalePaths);
          }
          if (staleIds.length > 0) {
            await client.from('tenant_backups').delete().in('id', staleIds);
          }
        }
      } catch {
        // عدم تعطيل النجاح بسبب تنظيف النسخ القديمة
      }

      const nowIso = new Date().toISOString();
      try {
        this.getDb()
          .prepare(`
            INSERT INTO settings (key, value, updated_at) VALUES ('last_cloud_backup', ?, datetime('now'))
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
          `)
          .run(nowIso);
      } catch {
        // تجاهل
      }

      return {
        success: true,
        backupId: insertedRow?.id,
        createdAt: insertedRow?.created_at || nowIso,
        sizeBytes: encryptedBuffer.length,
      };
    } catch (err: any) {
      console.warn('[CloudBackup] فشل إنشاء النسخة السحابية:', err.message);
      if (enqueueOnFailure) {
        cloudRetryQueueService.enqueue('backup');
        return {
          success: false,
          enqueued: true,
          error: `انقطع الاتصال، تم حفظ النسخة للمحاولة تلقائياً عند عودة الإنترنت (${err.message})`,
        };
      }
      return { success: false, error: err.message };
    }
  }

  async listCloudBackups(): Promise<{ success: boolean; backups?: CloudBackupItem[]; error?: string }> {
    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, error: 'الخدمات السحابية غير مهيأة (.env غير مضبوط)' };
    }

    const tenantId = this.getTenantId();
    if (!tenantId) {
      return { success: false, error: 'لا يوجد متجر سحابي مسجل لعرض نسخه' };
    }

    const sessionInfo = await ensureCloudSession(this.getDb());
    const client = sessionInfo.client;
    if (!client || !sessionInfo.authenticated) {
      return { success: false, error: 'يرجى تسجيل الدخول لحساب المتجر السحابي أولاً لعرض النسخ الاحتياطية' };
    }

    try {
      const { data, error } = await client
        .from('tenant_backups')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false });

      if (error) {
        return { success: false, error: error.message || 'فشل جلب قائمة النسخ السحابية' };
      }

      const backups: CloudBackupItem[] = (data || []).map((row: any) => ({
        id: row.id,
        license_id: row.tenant_id,
        created_at: row.created_at,
        size_bytes: Number(row.size_bytes || 0),
        storage_path: row.storage_path,
        app_version: row.app_version,
      }));

      return { success: true, backups };
    } catch (err: any) {
      return { success: false, error: `تعذر الاتصال بالخادم: ${err.message}` };
    }
  }
}

export const cloudBackupService = new CloudBackupService();
