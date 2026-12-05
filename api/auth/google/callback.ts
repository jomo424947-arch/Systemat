/**
 * Vercel Serverless Function: GET /api/auth/google/callback
 * يستقبل عودة Google على دومين سيستمات، يبادل id_token مع Supabase، ويعيد التوجيه للويب/ويندوز/أندرويد
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { BrandedGoogleOAuthEnv, handleGoogleOAuthCallback } from '../../../scripts/google-oauth-core';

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

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const origin = resolveRequestOrigin(req);
  const parsed = new URL(req.url || '/', origin || 'https://localhost');

  const result = await handleGoogleOAuthCallback({
    env: readEnv(),
    requestOrigin: origin,
    code: parsed.searchParams.get('code'),
    state: parsed.searchParams.get('state'),
    error: parsed.searchParams.get('error'),
    errorDescription: parsed.searchParams.get('error_description'),
  });

  res.writeHead(result.status, result.headers || {});
  res.end(result.body);
}
