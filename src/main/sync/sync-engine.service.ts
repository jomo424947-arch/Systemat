/**
 * محرك المزامنة الذكي ثنائي الاتجاه (Systemat Offline-First Sync Engine)
 *
 * المعمارية:
 * 1. يعمل المتجر 100% أوفلاين بسرعة SQLite المحلية دون أي تأخير على الكاشير
 * 2. كل تعديل محلي يُسجل تلقائياً داخل sync_dirty_rows في نفس Transaction قاعدة البيانات
 * 3. يحوّل المحرك الصفوف المتغيرة إلى sync_outbox بترتيب العلاقات الصحيح وبمعرفات UUID عالمية
 * 4. يرفع الدفعات بشكل آمن (Idempotent Push عبر RPC systemat_sync_push)
 * 5. يسحب التحديثات التدريجية من السحابة (Incremental Pull عبر RPC systemat_sync_pull)
 *    مع تفعيل is_hydrating = '1' لمنع ازدواجية حركات المخزون أو عودة الصفوف للطابور
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { ensureCloudSession, getCloudConfig, getSupabaseClient } from '../cloud/supabase-client';
import { CloudLicenseService } from '../cloud/license.service';
import {
  BusinessType,
  SYNC_TABLES_ORDERED,
  SyncOutboxOperation,
  SyncRunResult,
  SyncStatusSnapshot,
  SyncTableName,
  TenantAccessCheckResult,
  TenantRevocationReason,
} from '../../shared/types/systemat.types';
import {
  SYNC_SCHEMA_MAP,
  SYNCED_SETTING_KEYS,
  applyCloudRowToLocal,
  deterministicUuid,
  getTableDependencyRank,
  serializeLocalRowForCloud,
} from './sync-schema-map';

type StatusListener = (status: SyncStatusSnapshot) => void;

interface RevocationHooks {
  verifyAccess: () => Promise<TenantAccessCheckResult>;
  onRevoked: (reason: TenantRevocationReason, message?: string) => Promise<unknown>;
}

export class SyncEngineService {
  private db?: Database.Database;
  private isSyncing = false;
  private workerTimer: NodeJS.Timeout | null = null;
  private debounceTimer: NodeJS.Timeout | null = null;
  private lastError: string | null = null;
  private lastOnline = false;
  private listeners = new Set<StatusListener>();
  private revocationHooks: RevocationHooks | null = null;
  private realtimeChannel: any = null;
  private realtimeTenantId: string | null = null;

  constructor(db?: Database.Database) {
    this.db = db;
  }

  setRevocationHooks(hooks: RevocationHooks): void {
    this.revocationHooks = hooks;
  }

  private async handlePotentialRevocationError(errorCode?: string, message?: string): Promise<boolean> {
    if (!errorCode || !this.revocationHooks) return false;
    const code = String(errorCode).toUpperCase();
    if (code === 'TENANT_SUSPENDED') {
      await this.revocationHooks.onRevoked('ACCOUNT_SUSPENDED', message);
      return true;
    }
    if (code === 'TENANT_NOT_FOUND') {
      await this.revocationHooks.onRevoked('ACCOUNT_DELETED', message);
      return true;
    }
    if (code === 'DEVICE_REVOKED') {
      await this.revocationHooks.onRevoked('DEVICE_REVOKED', message);
      return true;
    }
    return false;
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  onStatusChange(listener: StatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitStatus(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.getStatus();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // ignore listener errors
      }
    }
  }

  getSyncState(key: string): string | null {
    try {
      const db = this.getDb();
      const row = db.prepare('SELECT value FROM sync_state WHERE key = ?').get(key) as
        | { value: string }
        | undefined;
      return row?.value ?? null;
    } catch {
      return null;
    }
  }

  setSyncState(key: string, value: string, targetDb?: Database.Database): void {
    const db = targetDb ?? this.getDb();
    db.prepare(`
      INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, value);
  }

  getTenantId(): string | null {
    const val = this.getSyncState('tenant_id');
    return val && val.trim() ? val.trim() : null;
  }

  setTenantContext(tenantId: string, businessType: BusinessType): void {
    const db = this.getDb();
    this.setSyncState('tenant_id', tenantId.trim(), db);
    this.setSyncState('business_type', businessType, db);
    db.prepare(`
      INSERT INTO settings (key, value, updated_at) VALUES ('business_type', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(businessType);
    this.emitStatus();
  }

  getStatus(): SyncStatusSnapshot {
    const config = getCloudConfig();
    const tenantId = this.getTenantId();
    let pendingCount = 0;
    let failedCount = 0;

    try {
      const db = this.getDb();
      const dirtyRow = db.prepare('SELECT COUNT(*) as c FROM sync_dirty_rows').get() as { c: number };
      const outboxPending = db
        .prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status IN ('pending', 'in_flight')")
        .get() as { c: number };
      const outboxFailed = db
        .prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status = 'failed'")
        .get() as { c: number };

      pendingCount = (dirtyRow?.c || 0) + (outboxPending?.c || 0);
      failedCount = outboxFailed?.c || 0;
    } catch {
      // ignore if tables not ready
    }

    let state: SyncStatusSnapshot['state'] = 'idle';
    if (!config.isConfigured) {
      state = 'unconfigured';
    } else if (this.isSyncing) {
      state = 'syncing';
    } else if (this.lastError && !this.lastOnline) {
      state = 'offline';
    } else if (failedCount > 0 || this.lastError) {
      state = 'error';
    }

    return {
      state,
      isOnline: this.lastOnline,
      isConfigured: config.isConfigured,
      tenantId,
      pendingCount,
      failedCount,
      lastSyncedAt: this.getSyncState('last_pushed_at'),
      lastPulledAt: this.getSyncState('last_pulled_at'),
      lastError: this.lastError,
    };
  }

  /**
   * تحويل الصفوف المعدلة في sync_dirty_rows إلى عمليات جاهزة للرفع داخل sync_outbox
   */
  flushDirtyRowsToOutbox(): number {
    const tenantId = this.getTenantId();
    if (!tenantId) return 0;

    const db = this.getDb();
    let enqueued = 0;

    const tx = db.transaction(() => {
      const dirtyRows = db
        .prepare('SELECT id, table_name, row_id, operation FROM sync_dirty_rows ORDER BY id ASC')
        .all() as Array<{ id: number; table_name: SyncTableName; row_id: number; operation: 'upsert' | 'delete' }>;

      if (dirtyRows.length === 0) return;

      // فرز الصفوف حسب ترتيب الاعتمادية (الآباء قبل الأبناء)
      dirtyRows.sort((a, b) => getTableDependencyRank(a.table_name) - getTableDependencyRank(b.table_name));

      const insertOutbox = db.prepare(`
        INSERT INTO sync_outbox (op_id, tenant_id, table_name, record_uuid, operation, payload, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now'), datetime('now'))
      `);

      const deleteDirty = db.prepare('DELETE FROM sync_dirty_rows WHERE table_name = ? AND row_id = ?');

      for (const dirty of dirtyRows) {
        const descriptor = SYNC_SCHEMA_MAP[dirty.table_name];
        if (!descriptor) {
          deleteDirty.run(dirty.table_name, dirty.row_id);
          continue;
        }

        const localRow = db
          .prepare(`SELECT * FROM ${descriptor.localTable} WHERE id = ?`)
          .get(dirty.row_id) as Record<string, any> | undefined;

        if (!localRow) {
          deleteDirty.run(dirty.table_name, dirty.row_id);
          continue;
        }

        const { recordUuid, payload } = serializeLocalRowForCloud(db, descriptor, localRow, tenantId);
        const opId = `${dirty.table_name}:${recordUuid}:${Date.now()}:${crypto.randomBytes(3).toString('hex')}`;

        // إلغاء أي عملية pending سابقة لنفس السجل لتقليل حجم البيانات المرسلة (Coalescing)
        db.prepare(
          "DELETE FROM sync_outbox WHERE table_name = ? AND record_uuid = ? AND status = 'pending'"
        ).run(dirty.table_name, recordUuid);

        insertOutbox.run(
          opId,
          tenantId,
          dirty.table_name,
          recordUuid,
          dirty.operation,
          JSON.stringify(payload)
        );
        deleteDirty.run(dirty.table_name, dirty.row_id);
        enqueued += 1;
      }
    });

    tx();
    return enqueued;
  }

  /**
   * إدراج الإعدادات القابلة للمزامنة في الطابور
   */
  enqueueSyncedSettings(): number {
    const tenantId = this.getTenantId();
    if (!tenantId) return 0;

    const db = this.getDb();
    let count = 0;

    const tx = db.transaction(() => {
      const rows = db.prepare('SELECT key, value, updated_at FROM settings').all() as Array<{
        key: string;
        value: string;
        updated_at: string;
      }>;

      const insertOutbox = db.prepare(`
        INSERT INTO sync_outbox (op_id, tenant_id, table_name, record_uuid, operation, payload, status, created_at, updated_at)
        VALUES (?, ?, 'store_settings', ?, 'upsert', ?, 'pending', datetime('now'), datetime('now'))
      `);

      for (const row of rows) {
        if (!SYNCED_SETTING_KEYS.has(row.key)) continue;
        const recUuid = deterministicUuid(`${tenantId}:store_settings:${row.key}`);
        const opId = `store_settings:${row.key}:${Date.now()}:${crypto.randomBytes(2).toString('hex')}`;

        db.prepare(
          "DELETE FROM sync_outbox WHERE table_name = 'store_settings' AND record_uuid = ? AND status = 'pending'"
        ).run(recUuid);

        insertOutbox.run(
          opId,
          tenantId,
          recUuid,
          JSON.stringify({
            setting_key: row.key,
            setting_value: row.value,
          })
        );
        count += 1;
      }
    });

    tx();
    return count;
  }

  /**
   * التقاط لقطة أولية كاملة للبيانات المحلية (تُستخدم عند ربط متجر جديد أو ترقية متجر أوفلاين للسحابة)
   */
  enqueueFullLocalSnapshot(): number {
    const tenantId = this.getTenantId();
    if (!tenantId) return 0;

    const db = this.getDb();
    let total = this.enqueueSyncedSettings();

    const tx = db.transaction(() => {
      const insertOutbox = db.prepare(`
        INSERT INTO sync_outbox (op_id, tenant_id, table_name, record_uuid, operation, payload, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'upsert', ?, 'pending', datetime('now'), datetime('now'))
      `);

      for (const cloudTable of SYNC_TABLES_ORDERED) {
        if (cloudTable === 'store_settings') continue;
        const descriptor = SYNC_SCHEMA_MAP[cloudTable];
        if (!descriptor) continue;

        const rows = db.prepare(`SELECT * FROM ${descriptor.localTable} ORDER BY id ASC`).all() as Record<string, any>[];
        for (const row of rows) {
          const { recordUuid, payload } = serializeLocalRowForCloud(db, descriptor, row, tenantId);
          const opId = `init:${cloudTable}:${recordUuid}`;
          const exists = db.prepare('SELECT id FROM sync_outbox WHERE op_id = ?').get(opId);
          if (exists) continue;

          insertOutbox.run(opId, tenantId, cloudTable, recordUuid, JSON.stringify(payload));
          total += 1;
        }
      }
    });

    tx();
    this.emitStatus();
    return total;
  }

  /**
   * دفع التعديلات المعلقة من sync_outbox إلى Supabase عبر RPC systemat_sync_push
   */
  async pushPendingChanges(batchSize: number = 80): Promise<{
    success: boolean;
    pushedCount: number;
    failedCount: number;
    serverTime?: string;
    error?: string;
  }> {
    const tenantId = this.getTenantId();
    if (!tenantId) {
      return { success: false, pushedCount: 0, failedCount: 0, error: 'لا يوجد متجر مربوط للمزامنة' };
    }

    this.flushDirtyRowsToOutbox();

    const db = this.getDb();
    // إعادة المحاولة للعمليات الفاشلة مؤقتاً (بحد أقصى 10 محاولات)
    const pendingRows = db
      .prepare(`
        SELECT id, op_id, table_name, record_uuid, operation, payload, updated_at
        FROM sync_outbox
        WHERE tenant_id = ? AND (status = 'pending' OR (status = 'failed' AND attempts < 10))
        ORDER BY id ASC
        LIMIT ?
      `)
      .all(tenantId, batchSize * 5) as Array<{
      id: number;
      op_id: string;
      table_name: SyncTableName;
      record_uuid: string;
      operation: 'upsert' | 'delete';
      payload: string;
      updated_at: string;
    }>;

    if (pendingRows.length === 0) {
      return { success: true, pushedCount: 0, failedCount: 0 };
    }

    const sessionInfo = await ensureCloudSession(db);
    if (sessionInfo.revoked && this.revocationHooks) {
      await this.revocationHooks.onRevoked(
        sessionInfo.revokedReason || 'ACCOUNT_BANNED',
        sessionInfo.revokedMessage
      );
      return { success: false, pushedCount: 0, failedCount: 0, error: sessionInfo.revokedMessage };
    }
    if (!sessionInfo.client || !sessionInfo.authenticated) {
      this.lastOnline = false;
      this.lastError = 'العمل في الوضع الأوفلاين — التعديلات محفوظة محلياً';
      return { success: false, pushedCount: 0, failedCount: 0, error: this.lastError };
    }

    // فرز العمليات بترتيب الاعتمادية لضمان وصول الآباء قبل الأبناء
    pendingRows.sort((a, b) => {
      const rankDiff = getTableDependencyRank(a.table_name) - getTableDependencyRank(b.table_name);
      return rankDiff !== 0 ? rankDiff : a.id - b.id;
    });

    const machineId = new CloudLicenseService(db).getMachineId();
    let totalPushed = 0;
    let totalFailed = 0;
    let lastServerTime: string | undefined;

    for (let i = 0; i < pendingRows.length; i += batchSize) {
      const slice = pendingRows.slice(i, i + batchSize);
      const ops: SyncOutboxOperation[] = slice.map((r) => ({
        op_id: r.op_id,
        table_name: r.table_name,
        record_uuid: r.record_uuid,
        operation: r.operation,
        payload: JSON.parse(r.payload),
        client_updated_at: new Date(r.updated_at.replace(' ', 'T') + 'Z').toISOString(),
      }));

      try {
        const { data, error } = await sessionInfo.client.rpc('systemat_sync_push', {
          p_tenant_id: tenantId,
          p_machine_id: machineId,
          p_ops: ops,
        });

        if (error) {
          this.lastOnline = false;
          this.lastError = error.message;
          return {
            success: false,
            pushedCount: totalPushed,
            failedCount: totalFailed,
            error: error.message,
          };
        }

        if (data?.error) {
          this.lastError = data.message || data.error;
          await this.handlePotentialRevocationError(data.error, data.message);
          return {
            success: false,
            pushedCount: totalPushed,
            failedCount: totalFailed,
            error: this.lastError || undefined,
          };
        }

        this.lastOnline = true;
        this.lastError = null;
        lastServerTime = data?.server_time;

        const syncedIds: string[] = Array.isArray(data?.synced_op_ids) ? data.synced_op_ids : [];
        const failedOps: Array<{ op_id: string; error: string }> = Array.isArray(data?.failed_ops)
          ? data.failed_ops
          : [];

        const markTx = db.transaction(() => {
          const markSynced = db.prepare(
            "UPDATE sync_outbox SET status = 'synced', last_error = NULL, updated_at = datetime('now') WHERE op_id = ?"
          );
          const markFailed = db.prepare(
            "UPDATE sync_outbox SET status = 'failed', attempts = attempts + 1, last_error = ?, updated_at = datetime('now') WHERE op_id = ?"
          );

          for (const opId of syncedIds) {
            markSynced.run(opId);
            totalPushed += 1;
          }
          for (const f of failedOps) {
            markFailed.run(f.error || 'Unknown push error', f.op_id);
            totalFailed += 1;
          }
        });
        markTx();
      } catch (networkErr: any) {
        this.lastOnline = false;
        this.lastError = networkErr?.message || 'انقطاع الاتصال بالإنترنت';
        return {
          success: false,
          pushedCount: totalPushed,
          failedCount: totalFailed,
          error: this.lastError || undefined,
        };
      }
    }

    // تنظيف السجلات المتزامنة القديمة لإبقاء القاعدة المحلية خفيفة وسريعة
    try {
      db.prepare(`
        DELETE FROM sync_outbox
        WHERE status = 'synced'
          AND id NOT IN (SELECT id FROM sync_outbox WHERE status = 'synced' ORDER BY id DESC LIMIT 500)
      `).run();
    } catch {
      // ignore cleanup error
    }

    if (totalPushed > 0) {
      this.setSyncState('last_pushed_at', lastServerTime || new Date().toISOString(), db);
    }

    return {
      success: totalFailed === 0,
      pushedCount: totalPushed,
      failedCount: totalFailed,
      serverTime: lastServerTime,
    };
  }

  /**
   * سحب التحديثات من Supabase وتطبيقها محلياً داخل Transaction مع حماية is_hydrating
   */
  async pullRemoteChanges(fullResync: boolean = false): Promise<{
    success: boolean;
    pulledCount: number;
    serverTime?: string;
    error?: string;
  }> {
    const tenantId = this.getTenantId();
    if (!tenantId) {
      return { success: false, pulledCount: 0, error: 'لا يوجد متجر مربوط للمزامنة' };
    }

    const db = this.getDb();
    const sessionInfo = await ensureCloudSession(db);
    if (sessionInfo.revoked && this.revocationHooks) {
      await this.revocationHooks.onRevoked(
        sessionInfo.revokedReason || 'ACCOUNT_BANNED',
        sessionInfo.revokedMessage
      );
      return { success: false, pulledCount: 0, error: sessionInfo.revokedMessage };
    }
    if (!sessionInfo.client || !sessionInfo.authenticated) {
      this.lastOnline = false;
      return { success: false, pulledCount: 0, error: 'الوضع الأوفلاين نشط' };
    }

    const initialSince = fullResync
      ? '1970-01-01T00:00:00.000Z'
      : this.getSyncState('last_pulled_at') || '1970-01-01T00:00:00.000Z';

    try {
      const pageLimit = 1000;
      const maxPages = 50;
      let appliedCount = 0;
      let finalServerTime: string = new Date().toISOString();
      let remainingTables: SyncTableName[] | null = null;
      let cursorSince = initialSince;

      for (let page = 0; page < maxPages; page++) {
        const { data, error } = await sessionInfo.client.rpc('systemat_sync_pull', {
          p_tenant_id: tenantId,
          p_since: cursorSince,
          p_tables: remainingTables,
          p_limit: pageLimit,
        });

        if (error || !data || data.error) {
          const msg = data?.message || error?.message || 'فشل سحب التحديثات السحابية';
          this.lastError = msg;
          if (data?.error) {
            await this.handlePotentialRevocationError(data.error, data.message);
          }
          return { success: false, pulledCount: appliedCount, error: msg };
        }

        this.lastOnline = true;
        this.lastError = null;

        const changes: Record<string, Record<string, any>[]> = data.changes || {};
        if (page === 0 && data.server_time) {
          finalServerTime = data.server_time;
        }

        const saturatedTables: SyncTableName[] = [];
        const cursorState: { minCursor: string | null } = { minCursor: null };

        const hydrateTx = db.transaction(() => {
          this.setSyncState('is_hydrating', '1', db);
          try {
            for (const cloudTable of SYNC_TABLES_ORDERED) {
              const rows = changes[cloudTable];
              if (!Array.isArray(rows) || rows.length === 0) continue;

              for (const row of rows) {
                try {
                  const applied = applyCloudRowToLocal(db, cloudTable, row);
                  if (applied) appliedCount += 1;
                } catch (rowErr) {
                  console.warn(`[SyncPull] تخطي سجل في ${cloudTable}:`, rowErr);
                }
              }

              if (rows.length >= pageLimit) {
                saturatedTables.push(cloudTable);
                const lastRowTs = rows[rows.length - 1]?.updated_at;
                if (typeof lastRowTs === 'string' && lastRowTs) {
                  if (!cursorState.minCursor || lastRowTs < cursorState.minCursor) {
                    cursorState.minCursor = lastRowTs;
                  }
                }
              }
            }
          } finally {
            this.setSyncState('is_hydrating', '0', db);
          }
        });

        hydrateTx();

        const nextCursor = cursorState.minCursor;
        if (saturatedTables.length === 0 || !nextCursor || nextCursor <= cursorSince) {
          break;
        }

        remainingTables = saturatedTables;
        cursorSince = nextCursor;
      }

      // مزامنة العدادات التسلسلية بعد اكتمال كافة صفحات السحب
      const finalizeTx = db.transaction(() => {
        this.setSyncState('is_hydrating', '1', db);
        try {
          const maxSale = db.prepare('SELECT COALESCE(MAX(seq_no), 0) as m FROM sales').get() as { m: number };
          db.prepare(
            "INSERT INTO counters (name, value) VALUES ('sale_seq', ?) ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value)"
          ).run(maxSale.m);

          const maxRepair = db.prepare('SELECT COALESCE(MAX(seq_no), 0) as m FROM repair_orders').get() as { m: number };
          db.prepare(
            "INSERT INTO counters (name, value) VALUES ('repair_seq', ?) ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value)"
          ).run(maxRepair.m);

          const maxUsed = db.prepare('SELECT COALESCE(MAX(seq_no), 0) as m FROM used_phone_purchases').get() as { m: number };
          db.prepare(
            "INSERT INTO counters (name, value) VALUES ('used_purchase_seq', ?) ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value)"
          ).run(maxUsed.m);

          this.setSyncState('last_pulled_at', finalServerTime, db);
        } finally {
          this.setSyncState('is_hydrating', '0', db);
        }
      });

      finalizeTx();
      return { success: true, pulledCount: appliedCount, serverTime: finalServerTime };
    } catch (networkErr: any) {
      this.lastOnline = false;
      this.lastError = networkErr?.message || 'تعذر الاتصال بالخادم السحابي';
      return { success: false, pulledCount: 0, error: this.lastError || undefined };
    }
  }

  /**
   * تنفيذ دورة مزامنة كاملة (Push ثم Pull)
   */
  async syncNow(options?: { fullPull?: boolean }): Promise<SyncRunResult> {
    if (this.isSyncing) {
      return { success: false, pushedCount: 0, pulledCount: 0, failedCount: 0, error: 'المزامنة قيد التنفيذ حالياً' };
    }

    const config = getCloudConfig();
    if (!config.isConfigured) {
      return { success: false, pushedCount: 0, pulledCount: 0, failedCount: 0, error: 'الخدمات السحابية غير مهيأة' };
    }

    this.isSyncing = true;
    this.emitStatus();

    try {
      // فحص الحظر / الحذف الفوري قبل أي مزامنة
      if (this.revocationHooks) {
        const access = await this.revocationHooks.verifyAccess();
        if (!access.allowed) {
          this.lastOnline = true;
          this.lastError = access.message || 'تم حظر أو حذف الحساب';
          return {
            success: false,
            pushedCount: 0,
            pulledCount: 0,
            failedCount: 0,
            error: this.lastError,
          };
        }
      }

      const pushRes = await this.pushPendingChanges();
      const pullRes = await this.pullRemoteChanges(Boolean(options?.fullPull));

      return {
        success: pushRes.success && pullRes.success,
        pushedCount: pushRes.pushedCount,
        pulledCount: pullRes.pulledCount,
        failedCount: pushRes.failedCount,
        serverTime: pullRes.serverTime || pushRes.serverTime,
        error: pushRes.error || pullRes.error,
      };
    } finally {
      this.isSyncing = false;
      this.emitStatus();
    }
  }

  /**
   * جدولة مزامنة سريعة بعد التعديلات المحلية (Debounced)
   */
  scheduleDebouncedSync(delayMs: number = 1500): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.syncNow().catch(() => {
        // صامت عند الأوفلاين
      });
    }, delayMs);
  }

  /**
   * الاستماع اللحظي عبر Supabase Realtime لحظر المتجر أو تعديل الأجهزة أو وصول بيانات من أجهزة أخرى
   */
  startRealtimeWatch(tenantId?: string | null): void {
    const targetId = (tenantId || this.getTenantId() || '').trim();
    if (!targetId) return;
    if (this.realtimeChannel && this.realtimeTenantId === targetId) return;

    this.stopRealtimeWatch();

    const client = getSupabaseClient();
    if (!client || typeof globalThis.WebSocket === 'undefined') return;

    try {
      const db = this.getDb();
      const machineId = new CloudLicenseService(db).getMachineId();
      this.realtimeTenantId = targetId;

      const channel = client
        .channel(`systemat-tenant-live-${targetId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tenants', filter: `id=eq.${targetId}` },
          async (payload: any) => {
            const row = payload?.new;
            if (payload?.eventType === 'DELETE' || row?.deleted_at || row?.subscription_status === 'suspended') {
              if (this.revocationHooks) {
                const reason: TenantRevocationReason =
                  payload?.eventType === 'DELETE' || row?.deleted_at ? 'ACCOUNT_DELETED' : 'ACCOUNT_SUSPENDED';
                await this.revocationHooks.onRevoked(reason);
              }
            } else if (this.revocationHooks) {
              await this.revocationHooks.verifyAccess().catch(() => {});
            }
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tenant_devices', filter: `tenant_id=eq.${targetId}` },
          async (payload: any) => {
            const row = payload?.new;
            if (row && row.machine_id === machineId && row.is_active === false) {
              if (this.revocationHooks) {
                await this.revocationHooks.onRevoked('DEVICE_REVOKED');
              }
            } else if (this.revocationHooks) {
              await this.revocationHooks.verifyAccess().catch(() => {});
            }
          }
        )
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'sync_events', filter: `tenant_id=eq.${targetId}` },
          (payload: any) => {
            const evMachine = payload?.new?.machine_id;
            if (evMachine && evMachine !== machineId) {
              this.scheduleDebouncedSync(500);
            }
          }
        )
        .subscribe();

      this.realtimeChannel = channel;
    } catch {
      // fallback polling handles updates silently
    }
  }

  stopRealtimeWatch(): void {
    if (this.realtimeChannel) {
      try {
        const client = getSupabaseClient();
        client?.removeChannel(this.realtimeChannel);
      } catch {
        // ignore
      }
      this.realtimeChannel = null;
      this.realtimeTenantId = null;
    }
  }

  /**
   * تشغيل عامل المزامنة والفحص الدوري السريع بالخلفية (كل 15 ثانية + Realtime لحظي)
   */
  startBackgroundWorker(intervalMs: number = 15000): void {
    const tid = this.getTenantId();
    if (tid) this.startRealtimeWatch(tid);

    if (this.workerTimer) return;
    this.workerTimer = setInterval(() => {
      const currentTid = this.getTenantId();
      if (currentTid) {
        if (this.realtimeTenantId !== currentTid) {
          this.startRealtimeWatch(currentTid);
        }
        this.syncNow().catch(() => {
          // صامت عند الأوفلاين
        });
      }
    }, intervalMs);
  }

  stopBackgroundWorker(): void {
    if (this.workerTimer) {
      clearInterval(this.workerTimer);
      this.workerTimer = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.stopRealtimeWatch();
  }
}

export const syncEngineService = new SyncEngineService();
