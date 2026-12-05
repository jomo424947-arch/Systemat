/**
 * نواة Google OAuth المباشر باسم Systemat (Branded Direct OAuth + Supabase signInWithIdToken)
 *
 * الفائدة المعمارية:
 * - يُرسل إلى Google رابط العودة على دومينك الخاص (https://yourdomain.com/api/auth/google/callback)
 *   وليس رابط قاعدة البيانات (xxxx.supabase.co)، فيظهر للمستخدم في شاشة جوجل:
 *   "المتابعة إلى Systemat" بشعار واسم المنصة فقط وبصفر تكلفة إضافية!
 * - يعمل بشكل موحد ومشترك مع:
 *   1) تطبيق الويب (Web / PWA)
 *   2) تطبيق سطح المكتب (Windows Electron عبر 127.0.0.1 callback)
 *   3) تطبيق الأندرويد (Capacitor APK عبر com.systemat.platform://auth/callback)
 */

import crypto from 'crypto';
import https from 'https';

export interface BrandedGoogleOAuthEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  googleClientId: string;
  googleClientSecret: string;
  appPublicUrl: string;
  stateSecret: string;
}

export type OAuthClientPlatform = 'web' | 'desktop' | 'android';

interface EncryptedOAuthState {
  platform: OAuthClientPlatform;
  returnTo: string;
  rawNonce: string;
  codeVerifier: string;
  mode: 'login' | 'register';
  exp: number;
}

export interface HttpActionResponse {
  status: number;
  headers?: Record<string, string>;
  body: string;
}

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function isBrandedGoogleOAuthConfigured(env: BrandedGoogleOAuthEnv): boolean {
  return Boolean(
    env.googleClientId &&
      env.googleClientSecret &&
      env.supabaseUrl &&
      env.supabaseAnonKey
  );
}

function deriveStateKey(env: BrandedGoogleOAuthEnv): Buffer {
  const seed = `${env.stateSecret || ''}|${env.googleClientSecret}|${env.supabaseUrl}|systemat-google-oauth-v1`;
  return crypto.createHash('sha256').update(seed).digest();
}

function encryptState(payload: EncryptedOAuthState, env: BrandedGoogleOAuthEnv): string {
  const key = deriveStateKey(env);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

function decryptState(token: string, env: BrandedGoogleOAuthEnv): EncryptedOAuthState | null {
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const key = deriveStateKey(env);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(json) as EncryptedOAuthState;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    if (!parsed.returnTo || !parsed.rawNonce || !parsed.codeVerifier) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function sha256Base64Url(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function resolvePublicOrigin(env: BrandedGoogleOAuthEnv, requestOrigin?: string): string {
  if (env.appPublicUrl) {
    return env.appPublicUrl.replace(/\/+$/, '');
  }
  if (requestOrigin && /^https?:\/\//i.test(requestOrigin)) {
    return requestOrigin.replace(/\/+$/, '');
  }
  return 'http://localhost:5173';
}

function validateReturnTo(
  platform: OAuthClientPlatform,
  requestedReturnTo: string | null,
  publicOrigin: string
): string {
  if (platform === 'android') {
    return 'com.systemat.platform://auth/callback';
  }

  if (platform === 'desktop') {
    const fallback = 'http://127.0.0.1:47823/auth/callback';
    if (!requestedReturnTo) return fallback;
    try {
      const u = new URL(requestedReturnTo);
      const port = Number(u.port || 0);
      if (
        u.protocol === 'http:' &&
        (u.hostname === '127.0.0.1' || u.hostname === 'localhost') &&
        port >= 1024 &&
        port <= 65535 &&
        u.pathname === '/auth/callback'
      ) {
        return u.toString();
      }
    } catch {
      // ignore invalid
    }
    return fallback;
  }

  // Web platform: restrict strictly to the same public origin
  const defaultWeb = `${publicOrigin}/auth/callback`;
  if (!requestedReturnTo) return defaultWeb;
  try {
    const reqUrl = new URL(requestedReturnTo);
    const pubUrl = new URL(publicOrigin);
    if (reqUrl.origin === pubUrl.origin && reqUrl.pathname.startsWith('/')) {
      return reqUrl.toString();
    }
  } catch {
    // ignore invalid
  }
  return defaultWeb;
}

function httpsPost(
  targetUrl: string,
  headers: Record<string, string>,
  body: string
): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const u = new URL(targetUrl);
    const req = https.request(
      u,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': String(Buffer.byteLength(body, 'utf8')),
        },
        timeout: 20000,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 200, data: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode || 200, data: { raw } });
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بخادم المصادقة')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function buildErrorHtml(title: string, message: string, backHref?: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Systemat — سيستمات</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
         background:linear-gradient(155deg,#241046 0%,#161229 58%,#13121A 100%);
         font-family:'Alexandria',Tahoma,Segoe UI,Arial,sans-serif;color:#F8FAFC}
    .card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:20px;
          padding:32px 36px;text-align:center;max-width:440px;width:100%}
    .badge{width:60px;height:60px;border-radius:50%;margin:0 auto 16px;display:flex;align-items:center;
           justify-content:center;font-size:28px;font-weight:800;background:rgba(239,68,68,.16);color:#FCA5A5;border:2px solid #EF4444}
    h1{font-size:19px;margin:0 0 10px}
    p{font-size:14px;color:#CBD5E1;line-height:1.75;margin:0 0 20px}
    a.btn{display:inline-block;padding:11px 22px;border-radius:999px;background:#2EB87E;color:#081C15;
          font-weight:700;text-decoration:none;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">!</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    ${backHref ? `<a class="btn" href="${escapeHtml(backHref)}">العودة إلى سيستمات</a>` : ''}
  </div>
</body>
</html>`;
}

function buildAndroidDeepLinkHtml(deepLinkUrl: string): string {
  const safeUrl = escapeHtml(deepLinkUrl);
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Systemat — جاري العودة للتطبيق</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
         background:linear-gradient(155deg,#241046 0%,#161229 58%,#13121A 100%);
         font-family:Tahoma,Segoe UI,Arial,sans-serif;color:#F8FAFC}
    .card{background:rgba(255,255,255,.06);border:1px solid rgba(46,184,126,.35);border-radius:20px;
          padding:32px 30px;text-align:center;max-width:420px;width:100%}
    .ok{width:60px;height:60px;border-radius:50%;margin:0 auto 16px;display:flex;align-items:center;
        justify-content:center;font-size:28px;font-weight:900;background:rgba(46,184,126,.16);color:#38E09B;border:2px solid #2EB87E}
    h1{font-size:19px;margin:0 0 10px}
    p{font-size:14px;color:#CBD5E1;line-height:1.75;margin:0 0 22px}
    a.btn{display:inline-block;padding:12px 26px;border-radius:999px;background:#2EB87E;color:#081C15;
          font-weight:700;text-decoration:none;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <div class="ok">✓</div>
    <h1>تم تأكيد حساب Google بنجاح</h1>
    <p>جاري إعادتك تلقائياً إلى تطبيق سيستمات...</p>
    <a class="btn" id="openAppBtn" href="${safeUrl}">فتح تطبيق سيستمات</a>
  </div>
  <script>
    window.location.replace(${JSON.stringify(deepLinkUrl)});
  </script>
</body>
</html>`;
}

export function handleGoogleOAuthStatus(
  env: BrandedGoogleOAuthEnv,
  requestOrigin?: string
): HttpActionResponse {
  const publicOrigin = resolvePublicOrigin(env, requestOrigin);
  return {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify({
      success: true,
      brandedOAuthConfigured: isBrandedGoogleOAuthConfigured(env),
      providerDisplayName: 'Systemat',
      publicOrigin,
      callbackUrl: `${publicOrigin}/api/auth/google/callback`,
    }),
  };
}

export function handleGoogleOAuthStart(params: {
  env: BrandedGoogleOAuthEnv;
  requestOrigin?: string;
  platformParam?: string | null;
  modeParam?: string | null;
  returnToParam?: string | null;
}): HttpActionResponse {
  const { env, requestOrigin, platformParam, modeParam, returnToParam } = params;
  const publicOrigin = resolvePublicOrigin(env, requestOrigin);

  if (!isBrandedGoogleOAuthConfigured(env)) {
    return {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      body: buildErrorHtml(
        'تسجيل Google المباشر غير مهيأ على الخادم بعد',
        'يرجى إضافة متغيرات GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET في إعدادات السيرفر ثم إعادة المحاولة.',
        `${publicOrigin}/login`
      ),
    };
  }

  const platform: OAuthClientPlatform =
    platformParam === 'desktop' || platformParam === 'android' ? platformParam : 'web';
  const mode: 'login' | 'register' = modeParam === 'login' ? 'login' : 'register';
  const returnTo = validateReturnTo(platform, returnToParam || null, publicOrigin);

  const rawNonce = crypto.randomBytes(24).toString('base64url');
  const hashedNonce = sha256Hex(rawNonce);
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = sha256Base64Url(codeVerifier);

  const state = encryptState(
    {
      platform,
      returnTo,
      rawNonce,
      codeVerifier,
      mode,
      exp: Date.now() + STATE_TTL_MS,
    },
    env
  );

  const redirectUri = `${publicOrigin}/api/auth/google/callback`;
  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', env.googleClientId);
  googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('prompt', 'select_account');
  googleAuthUrl.searchParams.set('access_type', 'online');
  googleAuthUrl.searchParams.set('nonce', hashedNonce);
  googleAuthUrl.searchParams.set('code_challenge', codeChallenge);
  googleAuthUrl.searchParams.set('code_challenge_method', 'S256');
  googleAuthUrl.searchParams.set('state', state);

  return {
    status: 302,
    headers: {
      Location: googleAuthUrl.toString(),
      'Cache-Control': 'no-store',
    },
    body: '',
  };
}

export async function handleGoogleOAuthCallback(params: {
  env: BrandedGoogleOAuthEnv;
  requestOrigin?: string;
  code?: string | null;
  state?: string | null;
  error?: string | null;
  errorDescription?: string | null;
}): Promise<HttpActionResponse> {
  const { env, requestOrigin, code, state, error, errorDescription } = params;
  const publicOrigin = resolvePublicOrigin(env, requestOrigin);

  const parsedState = state ? decryptState(state, env) : null;
  const targetReturnTo = parsedState?.returnTo || `${publicOrigin}/auth/callback`;
  const platform = parsedState?.platform || 'web';

  const redirectWithError = (errMessage: string): HttpActionResponse => {
    const hash = new URLSearchParams({
      error: 'oauth_failed',
      error_description: errMessage,
    }).toString();

    if (platform === 'android') {
      return {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        body: buildAndroidDeepLinkHtml(`${targetReturnTo}#${hash}`),
      };
    }

    if (parsedState) {
      return {
        status: 302,
        headers: { Location: `${targetReturnTo}#${hash}`, 'Cache-Control': 'no-store' },
        body: '',
      };
    }

    return {
      status: 400,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      body: buildErrorHtml('تعذر تسجيل الدخول بحساب Google', errMessage, `${publicOrigin}/login`),
    };
  };

  if (error) {
    return redirectWithError(errorDescription || error);
  }

  if (!parsedState || !code) {
    return redirectWithError('انتهت صلاحية جلسة التحقق أو الرابط غير صالح. حاول تسجيل الدخول مرة أخرى.');
  }

  if (!isBrandedGoogleOAuthConfigured(env)) {
    return redirectWithError('إعدادات Google OAuth غير مكتملة على السيرفر.');
  }

  try {
    const redirectUri = `${publicOrigin}/api/auth/google/callback`;

    // 1. استبدال كود التفويض مباشرة مع Google للحصول على id_token موثق
    const tokenForm = new URLSearchParams({
      code,
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: parsedState.codeVerifier,
    }).toString();

    const googleRes = await httpsPost(
      'https://oauth2.googleapis.com/token',
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      tokenForm
    );

    const idToken = String(googleRes.data?.id_token || '');
    if (googleRes.status >= 400 || !idToken) {
      const msg =
        googleRes.data?.error_description ||
        googleRes.data?.error ||
        'فشل استلام رمز الهوية من Google';
      return redirectWithError(msg);
    }

    // 2. تبادل id_token مع Supabase Auth لإنشاء جلسة مصادقة حقيقية محمية بـ RLS
    const sbUrl = `${env.supabaseUrl.replace(/\/+$/, '')}/auth/v1/token?grant_type=id_token`;
    const sbPayload = JSON.stringify({
      provider: 'google',
      id_token: idToken,
      nonce: parsedState.rawNonce,
    });

    const sbRes = await httpsPost(
      sbUrl,
      {
        'Content-Type': 'application/json',
        apikey: env.supabaseAnonKey,
        Authorization: `Bearer ${env.supabaseAnonKey}`,
      },
      sbPayload
    );

    const accessToken = String(sbRes.data?.access_token || '');
    const refreshToken = String(sbRes.data?.refresh_token || '');
    if (sbRes.status >= 400 || !accessToken || !refreshToken) {
      const msg =
        sbRes.data?.msg ||
        sbRes.data?.error_description ||
        sbRes.data?.error ||
        'تعذر إنشاء جلسة سيستمات من حساب Google (تأكد من تطابق Google Client ID في لوحة Supabase).';
      return redirectWithError(msg);
    }

    const fragment = new URLSearchParams({
      access_token: accessToken,
      refresh_token: refreshToken,
      provider: 'google',
      branded: '1',
      mode: parsedState.mode,
    }).toString();

    const finalTarget = `${targetReturnTo}#${fragment}`;

    if (platform === 'android') {
      return {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        body: buildAndroidDeepLinkHtml(finalTarget),
      };
    }

    return {
      status: 302,
      headers: {
        Location: finalTarget,
        'Cache-Control': 'no-store',
      },
      body: '',
    };
  } catch (err: any) {
    return redirectWithError(err?.message || 'حدث خطأ أثناء الاتصال بخادم المصادقة.');
  }
}
