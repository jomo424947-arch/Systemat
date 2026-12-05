import { describe, it, expect } from 'vitest';
import {
  handleGoogleOAuthStart,
  handleGoogleOAuthStatus,
  handleGoogleOAuthCallback,
  isBrandedGoogleOAuthConfigured,
  BrandedGoogleOAuthEnv,
} from '../../scripts/google-oauth-core';
import { handleActivationCodeAction } from '../../scripts/activation-code-core';
import { normalizeActivationCode } from '../../src/shared/config/cloud.config';

const sampleEnv: BrandedGoogleOAuthEnv = {
  supabaseUrl: 'https://juhhqychhdhxonmvkvpt.supabase.co',
  supabaseAnonKey: 'sb_publishable_test_key',
  googleClientId: '1234567890-test.apps.googleusercontent.com',
  googleClientSecret: 'GOCSPX-test-secret-value',
  appPublicUrl: 'https://systemat.com',
  stateSecret: 'super-strong-test-state-secret-key-32-chars',
};

describe('Branded Google OAuth Core (Systemat)', () => {
  it('detects configuration status accurately', () => {
    expect(isBrandedGoogleOAuthConfigured(sampleEnv)).toBe(true);
    expect(
      isBrandedGoogleOAuthConfigured({
        ...sampleEnv,
        googleClientId: '',
      })
    ).toBe(false);
  });

  it('reports branded status and callback URL on custom domain (never supabase.co)', () => {
    const res = handleGoogleOAuthStatus(sampleEnv);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.brandedOAuthConfigured).toBe(true);
    expect(body.providerDisplayName).toBe('Systemat');
    expect(body.callbackUrl).toBe('https://systemat.com/api/auth/google/callback');
    expect(body.callbackUrl).not.toContain('supabase.co');
  });

  it('redirects start flow to Google using own domain redirect_uri and PKCE + nonce', () => {
    const res = handleGoogleOAuthStart({
      env: sampleEnv,
      platformParam: 'web',
      modeParam: 'register',
    });
    expect(res.status).toBe(302);
    const loc = new URL(res.headers!.Location);
    expect(loc.origin).toBe('https://accounts.google.com');
    expect(loc.searchParams.get('client_id')).toBe(sampleEnv.googleClientId);
    expect(loc.searchParams.get('redirect_uri')).toBe('https://systemat.com/api/auth/google/callback');
    expect(loc.searchParams.get('redirect_uri')).not.toContain('supabase.co');
    expect(loc.searchParams.get('scope')).toBe('openid email profile');
    expect(loc.searchParams.get('code_challenge_method')).toBe('S256');
    expect(loc.searchParams.get('nonce')).toMatch(/^[a-f0-9]{64}$/);
    expect(loc.searchParams.get('state')).toBeTruthy();
  });

  it('rejects tampered state in callback cleanly', async () => {
    const res = await handleGoogleOAuthCallback({
      env: sampleEnv,
      code: 'fake-code',
      state: 'tampered-invalid-state',
    });
    expect(res.status).toBe(400);
    expect(res.body).toContain('Systemat');
  });

  it('returns 503 HTML notice if Google OAuth env is missing', () => {
    const res = handleGoogleOAuthStart({
      env: { ...sampleEnv, googleClientSecret: '' },
      platformParam: 'web',
    });
    expect(res.status).toBe(503);
    expect(res.body).toContain('GOOGLE_CLIENT_ID');
  });
});

describe('Activation Code Core & Normalization', () => {
  it('normalizes user-typed or pasted activation codes consistently', () => {
    expect(normalizeActivationCode('  sys-2026-ab12-cd34  ')).toBe('SYS-2026-AB12-CD34');
    expect(normalizeActivationCode('sys 2026-ab!@#12')).toBe('SYS2026-AB12');
  });

  it('rejects malformed short codes with 400', async () => {
    const res = await handleActivationCodeAction({
      payload: { action: 'inspect', code: '123' },
      env: {
        supabaseUrl: 'https://juhhqychhdhxonmvkvpt.supabase.co',
        supabaseAnonKey: 'anon',
        serviceRoleKey: 'service',
      },
      clientIp: '127.0.0.10',
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('returns 503 if server service role key is missing', async () => {
    const res = await handleActivationCodeAction({
      payload: { action: 'inspect', code: 'SYS-2026-ABCD-EFGH' },
      env: {
        supabaseUrl: 'https://juhhqychhdhxonmvkvpt.supabase.co',
        supabaseAnonKey: 'anon',
        serviceRoleKey: '',
      },
      clientIp: '127.0.0.11',
    });
    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
  });
});
