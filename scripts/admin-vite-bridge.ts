/**
 * جسر HTTP مؤمّن بـ TypeScript لخادم Vite التطويري والمعاينة
 * يخدم محلياً نفس مسارات Vercel Serverless الإنتاجية بدقة 100%:
 * - /api/super-admin/*        (لوحة السوبر أدمن)
 * - /api/auth/google/*        (Google OAuth المباشر باسم Systemat)
 * - /api/auth/activate-code   (التحقق والتفعيل بكود الاشتراك)
 */

import type { IncomingMessage, ServerResponse } from 'http';
import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';
import { handleSuperAdminAction, SuperAdminEnvConfig } from './super-admin-core';
import {
  BrandedGoogleOAuthEnv,
  handleGoogleOAuthCallback,
  handleGoogleOAuthStart,
  handleGoogleOAuthStatus,
} from './google-oauth-core';
import { ActivationCodeEnv, handleActivationCodeAction } from './activation-code-core';

function readEnvFile(rootDir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const envPath = path.join(rootDir, '.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key) out[key] = val;
    }
  }
  return out;
}

function getVar(envMap: Record<string, string>, key: string): string {
  return (process.env[key] || envMap[key] || '').trim();
}

function readJson(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function resolveRequestOrigin(req: IncomingMessage): string {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:5173').split(',')[0].trim();
  return `${proto}://${host}`;
}

export function superAdminViteBridgePlugin(rootDir: string): Plugin {
  const handleRequest = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = req.url || '';
    if (!rawUrl.startsWith('/api/super-admin/') && !rawUrl.startsWith('/api/auth/')) {
      return next();
    }

    const reqOrigin = resolveRequestOrigin(req);
    const url = new URL(rawUrl, reqOrigin);
    const envMap = readEnvFile(rootDir);

    // 1. مسارات Google OAuth المباشر باسم Systemat
    if (url.pathname.startsWith('/api/auth/google/')) {
      const oauthEnv: BrandedGoogleOAuthEnv = {
        supabaseUrl: getVar(envMap, 'SUPABASE_URL') || getVar(envMap, 'VITE_SUPABASE_URL'),
        supabaseAnonKey:
          getVar(envMap, 'SUPABASE_ANON_KEY') ||
          getVar(envMap, 'SUPABASE_PUBLISHABLE_KEY') ||
          getVar(envMap, 'VITE_SUPABASE_ANON_KEY'),
        googleClientId: getVar(envMap, 'GOOGLE_CLIENT_ID'),
        googleClientSecret: getVar(envMap, 'GOOGLE_CLIENT_SECRET'),
        appPublicUrl: getVar(envMap, 'APP_PUBLIC_URL') || getVar(envMap, 'VITE_APP_URL'),
        stateSecret: getVar(envMap, 'OAUTH_STATE_SECRET'),
      };

      try {
        if (url.pathname === '/api/auth/google/status') {
          const result = handleGoogleOAuthStatus(oauthEnv, reqOrigin);
          res.writeHead(result.status, result.headers || {});
          res.end(result.body);
          return;
        }
        if (url.pathname === '/api/auth/google/start') {
          const result = handleGoogleOAuthStart({
            env: oauthEnv,
            requestOrigin: reqOrigin,
            platformParam: url.searchParams.get('platform'),
            modeParam: url.searchParams.get('mode'),
            returnToParam: url.searchParams.get('returnTo'),
          });
          res.writeHead(result.status, result.headers || {});
          res.end(result.body);
          return;
        }
        if (url.pathname === '/api/auth/google/callback') {
          const result = await handleGoogleOAuthCallback({
            env: oauthEnv,
            requestOrigin: reqOrigin,
            code: url.searchParams.get('code'),
            state: url.searchParams.get('state'),
            error: url.searchParams.get('error'),
            errorDescription: url.searchParams.get('error_description'),
          });
          res.writeHead(result.status, result.headers || {});
          res.end(result.body);
          return;
        }
      } catch (err: any) {
        return sendJson(res, 500, { success: false, error: err?.message || 'OAuth Error' });
      }
      return next();
    }

    // 2. مسار التحقق والتفعيل بكود الاشتراك
    if (url.pathname === '/api/auth/activate-code') {
      if (req.method !== 'POST') {
        return sendJson(res, 405, { success: false, error: 'Method Not Allowed' });
      }
      const actEnv: ActivationCodeEnv = {
        supabaseUrl: getVar(envMap, 'SUPABASE_URL') || getVar(envMap, 'VITE_SUPABASE_URL'),
        supabaseAnonKey:
          getVar(envMap, 'SUPABASE_ANON_KEY') ||
          getVar(envMap, 'SUPABASE_PUBLISHABLE_KEY') ||
          getVar(envMap, 'VITE_SUPABASE_ANON_KEY'),
        serviceRoleKey: getVar(envMap, 'SUPABASE_SERVICE_ROLE_KEY'),
      };
      try {
        const payload = await readJson(req);
        const result = await handleActivationCodeAction({
          payload,
          env: actEnv,
          clientIp: req.socket?.remoteAddress || '127.0.0.1',
        });
        return sendJson(res, result.status, result.body);
      } catch (err: any) {
        return sendJson(res, 500, { success: false, error: err?.message || 'Activation Error' });
      }
    }

    // 3. مسارات لوحة السوبر أدمن
    if (url.pathname.startsWith('/api/super-admin/')) {
      const action = url.pathname.replace(/^\/api\/super-admin\/?/, '');
      const env: SuperAdminEnvConfig = {
        supabaseUrl: getVar(envMap, 'SUPABASE_URL'),
        supabaseAnonKey: getVar(envMap, 'SUPABASE_ANON_KEY') || getVar(envMap, 'SUPABASE_PUBLISHABLE_KEY'),
        serviceRoleKey: getVar(envMap, 'SUPABASE_SERVICE_ROLE_KEY'),
        adminEmail: getVar(envMap, 'SUPER_ADMIN_EMAIL'),
        adminUsername: getVar(envMap, 'SUPER_ADMIN_USERNAME'),
        adminPassword: getVar(envMap, 'SUPER_ADMIN_PASSWORD'),
        adminPin: getVar(envMap, 'SUPER_ADMIN_PIN'),
      };

      try {
        const method = req.method || 'GET';
        const token = String(req.headers['x-super-admin-token'] || '');
        const payload = method === 'POST' || method === 'PATCH' ? await readJson(req) : {};

        const result = await handleSuperAdminAction({ action, method, token, payload, env });
        return sendJson(res, result.status, result.body);
      } catch (err: any) {
        return sendJson(res, 500, { success: false, error: err?.message || 'Internal Server Error' });
      }
    }

    return next();
  };

  return {
    name: 'systemat-super-admin-bridge',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        handleRequest(req, res, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        handleRequest(req, res, next);
      });
    },
  };
}
