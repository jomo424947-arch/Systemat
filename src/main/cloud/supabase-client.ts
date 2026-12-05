/**
 * عميل Supabase للعملية المركزية (Electron Main Process) — منصة سيستمات (Systemat)
 * - يعمل بالمفتاح العام (anon/publishable key) فقط وبشكل آمن تماماً
 * - يدعم حفظ واستعادة جلسة Supabase Auth مشفرة محلياً في SQLite للبقاء متصلاً بين التشغيلات والعمل أوفلاين
 */

import crypto from 'crypto';
import os from 'os';
import type Database from 'better-sqlite3';
import { createClient, SupabaseClient, Session } from '@supabase/supabase-js';
import { loadCloudEnv, CloudEnvConfig } from './env-loader';
import { getDatabase } from '../db/connection';

let supabaseInstance: SupabaseClient | null = null;
let envConfig: CloudEnvConfig | null = null;

// فئة وهمية لـ WebSocket لتجنب خطأ Realtime في بيئة Node.js / Electron
class DummyWebSocket { }

const SESSION_KEY = 'cloud_auth_session_enc';

function deriveLocalSessionKey(): Buffer {
  const seed = `${os.hostname()}:${os.userInfo()?.username || 'user'}:systemat-auth-session-v1`;
  return crypto.createHash('sha256').update(seed).digest();
}

function encryptSessionJson(plain: string): string {
  const key = deriveLocalSessionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decryptSessionJson(encoded: string): string | null {
  try {
    const raw = Buffer.from(encoded, 'base64');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const key = deriveLocalSessionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export interface StoredCloudSession {
  access_token: string;
  refresh_token: string;
  user_id?: string;
  email?: string;
  expires_at?: number;
}

export function saveCloudSession(session: Session | StoredCloudSession | null, db?: Database.Database): void {
  try {
    const targetDb = db ?? getDatabase();
    if (!session || !session.access_token || !session.refresh_token) {
      targetDb.prepare('DELETE FROM sync_state WHERE key = ?').run(SESSION_KEY);
      return;
    }

    const payload: StoredCloudSession = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      user_id: 'user' in session ? session.user?.id : session.user_id,
      email: 'user' in session ? session.user?.email : session.email,
      expires_at: session.expires_at,
    };

    const encoded = encryptSessionJson(JSON.stringify(payload));
    targetDb
      .prepare(`
        INSERT INTO sync_state (key, value, updated_at) VALUES (?, ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .run(SESSION_KEY, encoded);
  } catch (err: any) {
    if (!String(err?.message || '').includes('no such table')) {
      console.warn('[Cloud] تعذر حفظ جلسة السحابة محلياً:', err);
    }
  }
}

export function loadCloudSession(db?: Database.Database): StoredCloudSession | null {
  try {
    const targetDb = db ?? getDatabase();
    const row = targetDb
      .prepare('SELECT value FROM sync_state WHERE key = ?')
      .get(SESSION_KEY) as { value: string } | undefined;
    if (!row?.value) return null;
    const decrypted = decryptSessionJson(row.value);
    if (!decrypted) return null;
    const parsed = JSON.parse(decrypted) as StoredCloudSession;
    if (!parsed.access_token || !parsed.refresh_token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function getCloudConfig(): CloudEnvConfig {
  if (!envConfig) {
    envConfig = loadCloudEnv();
  }
  return envConfig;
}

export function resetCloudClient(): void {
  supabaseInstance = null;
  envConfig = null;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (supabaseInstance) {
    return supabaseInstance;
  }

  const config = getCloudConfig();

  if (!config.isConfigured) {
    return null;
  }

  try {
    supabaseInstance = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      realtime: {
        transport: (typeof globalThis.WebSocket !== 'undefined' ? globalThis.WebSocket : DummyWebSocket) as any,
      },
    });

    // حفظ تلقائي للجلسة عند تحديث التوكن
    supabaseInstance.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (session) saveCloudSession(session);
      } else if (event === 'SIGNED_OUT') {
        saveCloudSession(null);
      }
    });

    return supabaseInstance;
  } catch (err) {
    console.warn('[Cloud] تعذر تهيئة عميل Supabase، سيتم الاستمرار في الوضع الأوفلاين:', err);
    return null;
  }
}

/**
 * استعادة جلسة المستخدم المصادق عليه في Supabase من التخزين المحلي المشفر
 * ترجع true إذا كانت الجلسة نشطة أو تم تجديدها بنجاح
 */
export async function ensureCloudSession(db?: Database.Database): Promise<{
  client: SupabaseClient | null;
  authenticated: boolean;
  revoked?: boolean;
  revokedReason?: 'ACCOUNT_BANNED' | 'ACCOUNT_DELETED';
  revokedMessage?: string;
  email?: string;
  userId?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { client: null, authenticated: false };
  }

  const classifyAuthRevocation = (errMsg: string): {
    revoked: boolean;
    reason?: 'ACCOUNT_BANNED' | 'ACCOUNT_DELETED';
    message?: string;
  } => {
    const lower = (errMsg || '').toLowerCase();
    if (lower.includes('banned') || lower.includes('user_banned')) {
      return {
        revoked: true,
        reason: 'ACCOUNT_BANNED',
        message: 'تم حظر حسابك من قبل إدارة سيستمات. تم مسح البيانات المحلية من هذا الجهاز.',
      };
    }
    if (
      lower.includes('user_not_found') ||
      lower.includes('user from sub claim in jwt does not exist') ||
      lower.includes('user does not exist')
    ) {
      return {
        revoked: true,
        reason: 'ACCOUNT_DELETED',
        message: 'تم حذف حسابك من قبل إدارة سيستمات. تم مسح البيانات المحلية من هذا الجهاز.',
      };
    }
    return { revoked: false };
  };

  try {
    const current = await client.auth.getSession();
    if (current.data?.session?.access_token) {
      return {
        client,
        authenticated: true,
        email: current.data.session.user?.email,
        userId: current.data.session.user?.id,
      };
    }

    const stored = loadCloudSession(db);
    if (!stored) {
      return { client, authenticated: false };
    }

    const { data, error } = await client.auth.setSession({
      access_token: stored.access_token,
      refresh_token: stored.refresh_token,
    });

    if (error || !data.session) {
      const check = classifyAuthRevocation(error?.message || '');
      if (check.revoked) {
        return {
          client,
          authenticated: false,
          revoked: true,
          revokedReason: check.reason,
          revokedMessage: check.message,
        };
      }
      return { client, authenticated: false };
    }

    saveCloudSession(data.session, db);
    return {
      client,
      authenticated: true,
      email: data.session.user?.email,
      userId: data.session.user?.id,
    };
  } catch (err: any) {
    const check = classifyAuthRevocation(err?.message || '');
    if (check.revoked) {
      return {
        client,
        authenticated: false,
        revoked: true,
        revokedReason: check.reason,
        revokedMessage: check.message,
      };
    }
    return { client, authenticated: false };
  }
}
