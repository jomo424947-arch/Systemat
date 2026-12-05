/**
 * Vercel Serverless Function: GET /api/auth/google/start
 * يبدأ مسار تسجيل الدخول بجوجل على دومين سيستمات الخاص (يظهر للمستخدم "المتابعة إلى Systemat")
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { BrandedGoogleOAuthEnv, handleGoogleOAuthStart } from '../../../scripts/google-oauth-core';

function readEnv(): BrandedGoogleOAuthEnv {
  return {
    supabaseUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim(),
    supabaseAnonKey: (
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim(),
    googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
    googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    appPublicUrl: (process.env.APP_PUBLIC_URL || process.env.VITE_APP_URL || '').trim(),
    stateSecret: (process.env.OAUTH_STATE_SECRET || '').trim(),
  };
}

function resolveRequestOrigin(req: IncomingMessage): string {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  const origin = resolveRequestOrigin(req);
  const parsed = new URL(req.url || '/', origin || 'https://localhost');

  const result = handleGoogleOAuthStart({
    env: readEnv(),
    requestOrigin: origin,
    platformParam: parsed.searchParams.get('platform'),
    modeParam: parsed.searchParams.get('mode'),
    returnToParam: parsed.searchParams.get('returnTo'),
  });

  res.writeHead(result.status, result.headers || {});
  res.end(result.body);
}
