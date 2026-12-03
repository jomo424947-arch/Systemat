/**
 * خدمة المحافظ الإلكترونية وشحن الرصيد (Electronic Wallets Service)
 * تدير عمليات Vodafone Cash / InstaPay / Orange Cash / Etisalat Cash / WE Pay
 * وتربطها تلقائياً بالوردية المفتوحة وحركات الخزينة وتقرير الأرباح (عمولات المحافظ).
 */

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { getDatabase } from '../db/connection';
import { auditService as globalAuditService, AuditService } from './audit.service';

export type WalletType =
  | 'vodafone_cash'
  | 'instapay'
  | 'orange_cash'
  | 'etisalat_cash'
  | 'we_pay'
  | 'other';

export type WalletTxType = 'cash_in' | 'cash_out';

export interface WalletTransaction {
  id: number;
  shift_id: number;
  user_id: number;
  user_name?: string;
  wallet_type: WalletType;
  tx_type: WalletTxType;
  customer_phone?: string | null;
  amount: number; // بالقروش
  fee_commission: number; // بالقروش
  notes?: string | null;
  created_at: string;
}

export interface CreateWalletTransactionInput {
  wallet_type: WalletType;
  tx_type: WalletTxType;
  customer_phone?: string | null;
  amount: number; // بالقروش
  fee_commission?: number; // بالقروش
  notes?: string | null;
  shift_id?: number | null;
  user_id: number;
}

export interface WalletsSummary {
  total_cash_in: number;
  total_cash_out: number;
  total_commissions: number;
  transactions_count: number;
  by_wallet: Array<{
    wallet_type: WalletType;
    cash_in: number;
    cash_out: number;
    commissions: number;
    count: number;
  }>;
}

export class WalletsService {
  private db?: Database.Database;
  private auditService: AuditService;

  constructor(db?: Database.Database, audit?: AuditService) {
    this.db = db;
    this.auditService = audit ?? (db ? new AuditService(db) : globalAuditService);
  }

  private getDb(): Database.Database {
    return this.db ?? getDatabase();
  }

  public list(filters?: {
    walletType?: WalletType;
    txType?: WalletTxType;
    shiftId?: number;
    search?: string;
    limit?: number;
  }): WalletTransaction[] {
    const db = this.getDb();
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters?.walletType) {
      conditions.push('wt.wallet_type = ?');
      params.push(filters.walletType);
    }
    if (filters?.txType) {
      conditions.push('wt.tx_type = ?');
      params.push(filters.txType);
    }
    if (filters?.shiftId) {
      conditions.push('wt.shift_id = ?');
      params.push(filters.shiftId);
    }
    if (filters?.search?.trim()) {
      const term = `%${filters.search.trim()}%`;
      conditions.push('(wt.customer_phone LIKE ? OR wt.notes LIKE ?)');
      params.push(term, term);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, filters?.limit ?? 100);

    return db
      .prepare(`
        SELECT wt.*, u.display_name AS user_name
        FROM wallet_transactions wt
        LEFT JOIN users u ON wt.user_id = u.id
        ${where}
        ORDER BY wt.id DESC
        LIMIT ?
      `)
      .all(...params, limit) as WalletTransaction[];
  }

  public create(input: CreateWalletTransactionInput): WalletTransaction {
    const db = this.getDb();
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('مبلغ المعاملة يجب أن يكون أكبر من الصفر');
    }
    const fee = Math.max(0, Math.round(input.fee_commission ?? 0));
    const amount = Math.round(input.amount);

    return db.transaction(() => {
      let shiftId = input.shift_id ?? undefined;
      if (shiftId) {
        const openRow = db
          .prepare("SELECT id FROM shifts WHERE id = ? AND status = 'open'")
          .get(shiftId) as { id: number } | undefined;
        shiftId = openRow?.id;
      }
      if (!shiftId) {
        const openRow = db
          .prepare("SELECT id FROM shifts WHERE status = 'open' ORDER BY id DESC LIMIT 1")
          .get() as { id: number } | undefined;
        shiftId = openRow?.id;
      }
      if (!shiftId) {
        const res = db
          .prepare(
            "INSERT INTO shifts (uuid, user_id, opening_balance, status, opened_at, notes) VALUES (?, ?, 0, 'open', datetime('now'), 'وردية تلقائية للمحافظ')"
          )
          .run(crypto.randomUUID(), input.user_id);
        shiftId = Number(res.lastInsertRowid);
      }

      const txRes = db
        .prepare(`
          INSERT INTO wallet_transactions (
            shift_id, user_id, wallet_type, tx_type, customer_phone, amount, fee_commission, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `)
        .run(
          shiftId,
          input.user_id,
          input.wallet_type,
          input.tx_type,
          input.customer_phone?.trim() || null,
          amount,
          fee,
          input.notes?.trim() || null
        );
      const txId = Number(txRes.lastInsertRowid);

      // ربط حركة الخزينة الفعلية:
      // cash_in: العميل يعطي المحل كاش (المبلغ + العمولة) لتحويل رصيد إلى محفظته
      // cash_out: العميل يحول للمحل رصيد محفظة ويستلم كاش من الدرج (يُخصم صافي المبلغ بعد العمولة)
      if (input.tx_type === 'cash_in') {
        db.prepare(`
          INSERT INTO cash_movements (shift_id, user_id, type, amount, ref_type, ref_id, note, created_at)
          VALUES (?, ?, 'deposit', ?, 'wallet_cash_in', ?, ?, datetime('now'))
        `).run(
          shiftId,
          input.user_id,
          amount + fee,
          txId,
          `إيداع/تحويل محفظة (${input.wallet_type}) ${input.customer_phone || ''}`.trim()
        );
      } else {
        const netCashOut = Math.max(0, amount - fee);
        if (netCashOut > 0) {
          db.prepare(`
            INSERT INTO cash_movements (shift_id, user_id, type, amount, ref_type, ref_id, note, created_at)
            VALUES (?, ?, 'withdrawal', ?, 'wallet_cash_out', ?, ?, datetime('now'))
          `).run(
            shiftId,
            input.user_id,
            -netCashOut,
            txId,
            `سحب كاش من محفظة (${input.wallet_type}) ${input.customer_phone || ''}`.trim()
          );
        }
      }

      this.auditService.log(
        {
          userId: input.user_id,
          action: 'WALLET_TX_CREATED',
          entityType: 'wallet_transactions',
          entityId: txId,
          details: {
            wallet_type: input.wallet_type,
            tx_type: input.tx_type,
            amount,
            fee_commission: fee,
          },
        },
        db
      );

      return db
        .prepare(`
          SELECT wt.*, u.display_name AS user_name
          FROM wallet_transactions wt
          LEFT JOIN users u ON wt.user_id = u.id
          WHERE wt.id = ?
        `)
        .get(txId) as WalletTransaction;
    })();
  }

  public getSummary(shiftId?: number): WalletsSummary {
    const db = this.getDb();
    const where = shiftId ? 'WHERE shift_id = ?' : '';
    const params = shiftId ? [shiftId] : [];

    const rows = db
      .prepare(`
        SELECT
          wallet_type,
          COALESCE(SUM(CASE WHEN tx_type = 'cash_in' THEN amount ELSE 0 END), 0) AS cash_in,
          COALESCE(SUM(CASE WHEN tx_type = 'cash_out' THEN amount ELSE 0 END), 0) AS cash_out,
          COALESCE(SUM(fee_commission), 0) AS commissions,
          COUNT(*) AS count
        FROM wallet_transactions
        ${where}
        GROUP BY wallet_type
      `)
      .all(...params) as WalletsSummary['by_wallet'];

    return {
      total_cash_in: rows.reduce((s, r) => s + r.cash_in, 0),
      total_cash_out: rows.reduce((s, r) => s + r.cash_out, 0),
      total_commissions: rows.reduce((s, r) => s + r.commissions, 0),
      transactions_count: rows.reduce((s, r) => s + r.count, 0),
      by_wallet: rows,
    };
  }
}

export const walletsService = new WalletsService();
