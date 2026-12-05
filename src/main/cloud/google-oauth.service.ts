/**
 * تسجيل الدخول وتأكيد الهوية بحساب جوجل (Google OAuth via Supabase) للعملية المركزية — منصة سيستمات
 *
 * الآلية (PKCE + Loopback + Hash Fallback):
 * 1. نطلب من Supabase رابط تسجيل الدخول بجوجل مع redirect إلى خادم محلي مؤقت على 127.0.0.1
 * 2. نفتح الرابط في المتصفح الافتراضي للمستخدم (أكثر أماناً وتوافقاً مع جوجل من نافذة داخل التطبيق)
 * 3. بعد موافقة المستخدم يعود المتصفح إلى الخادم المحلي ومعه code (أو fragment في حال الخطأ/التدفق الضمني)
 * 4. نستبدل الـ code بجلسة Supabase كاملة (exchangeCodeForSession) ونتحقق من تأكيد البريد
 *
 * المطلوب في لوحة Supabase:
 * - Authentication → Sign In / Providers → Google: تفعيل + Client ID + Client Secret
 * - Authentication → URL Configuration → Redirect URLs: إضافة  http://127.0.0.1:47823/auth/callback
 */

import http from 'http';
import { URL } from 'url';
import { BrowserWindow, shell } from 'electron';
import { createClient, Session } from '@supabase/supabase-js';
import { getCloudConfig } from './supabase-client';

class DummyWebSocket { }

export const GOOGLE_OAUTH_PORT = Number(process.env.SYSTEMAT_OAUTH_PORT || 47823);
export const GOOGLE_OAUTH_CALLBACK_PATH = '/auth/callback';
export const GOOGLE_OAUTH_FRAGMENT_PATH = '/auth/fragment';
export const GOOGLE_OAUTH_REDIRECT_URL = `http://127.0.0.1:${GOOGLE_OAUTH_PORT}${GOOGLE_OAUTH_CALLBACK_PATH}`;

const OAUTH_TIMEOUT_MS = 5 * 60 * 1000;

export interface GoogleOAuthResult {
  success: boolean;
  session?: Session;
  cancelled?: boolean;
  error?: string;
}

let activeFlow: { cancel: (reason?: string) => void } | null = null;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resultPage(ok: boolean, messageHtml: string): string {
  const color = ok ? '#2EB87E' : '#E5484D';
  const icon = ok ? '✓' : '!';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>Systemat — سيستمات</title>
<style>
  body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
       background:linear-gradient(155deg,#241046 0%,#19132B 55%,#13121A 100%);
       font-family:Tahoma,Segoe UI,Arial,sans-serif;color:#F1F5F9}
  .card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:20px;
        padding:36px 44px;text-align:center;max-width:460px}
  .icon{width:64px;height:64px;border-radius:50%;margin:0 auto 18px;display:flex;align-items:center;
        justify-content:center;font-size:32px;font-weight:900;background:${color}22;color:${color};border:2px solid ${color}}
  h1{font-size:20px;margin:0 0 10px} p{font-size:14px;color:#CBD5E1;line-height:1.8;margin:0}
</style></head>
<body><div class="card"><div class="icon">${icon}</div>
<h1>${ok ? 'تم تأكيد حساب جوجل بنجاح' : 'تعذر تسجيل الدخول بجوجل'}</h1>
<p>${messageHtml}</p></div></body></html>`;
}

/**
 * جسر صغير يقرأ الـ URL hash (#access_token أو #error_description) ويرسله للخادم المحلي
 * لأن المتصفح لا يرسل الجزء بعد # في طلب HTTP الأول
 */
function hashBridgePage(): string {
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Systemat — جاري التحقق...</title></head>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#13121A;color:#F1F5F9;font-family:Tahoma,sans-serif">
<div>جاري تأكيد الحساب والعودة لبرنامج سيستمات...</div>
<script>
  var h = window.location.hash ? window.location.hash.substring(1) : '';
  window.location.replace('${GOOGLE_OAUTH_FRAGMENT_PATH}' + (h ? '?' + h : '?empty=1'));
</script></body></html>`;
}

function focusAppWindow(): void {
  try {
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  } catch {
    // ignore
  }
}

/**
 * إلغاء أي عملية تسجيل دخول بجوجل جارية (مثلاً عند ضغط المستخدم زر الإلغاء)
 */
export function cancelGoogleSignIn(): void {
  if (activeFlow) {
    activeFlow.cancel('تم إلغاء تسجيل الدخول بجوجل');
  }
}

/**
 * بدء تسجيل الدخول بجوجل وانتظار عودة المستخدم من المتصفح
 */
export async function signInWithGoogle(): Promise<GoogleOAuthResult> {
  const config = getCloudConfig();
  if (!config.isConfigured) {
    return { success: false, error: 'الخدمات السحابية غير مهيأة في هذا التثبيت (.env غير مكتمل)' };
  }

  cancelGoogleSignIn();

  const oauthClient = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    realtime: {
      transport: (typeof globalThis.WebSocket !== 'undefined' ? globalThis.WebSocket : DummyWebSocket) as any,
    },
  });

  return new Promise<GoogleOAuthResult>((resolve) => {
    let settled = false;
    let timeoutHandle: NodeJS.Timeout | null = null;

    const server = http.createServer();

    const finish = (result: GoogleOAuthResult) => {
      if (settled) return;
      settled = true;
      if (timeoutHandle) clearTimeout(timeoutHandle);
      activeFlow = null;
      setTimeout(() => {
        try {
          server.close();
          (server as any).closeAllConnections?.();
        } catch {
          // ignore
        }
      }, 300);
      if (result.success) focusAppWindow();
      resolve(result);
    };

    activeFlow = {
      cancel: (reason?: string) => finish({ success: false, cancelled: true, error: reason || 'تم الإلغاء' }),
    };

    server.on('request', async (req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', GOOGLE_OAUTH_REDIRECT_URL);

        // مسار استلام الـ hash fragment إن وجد (#error_description أو #access_token)
        if (reqUrl.pathname === GOOGLE_OAUTH_FRAGMENT_PATH) {
          const fragErr = reqUrl.searchParams.get('error_description') || reqUrl.searchParams.get('error');
          const accessToken = reqUrl.searchParams.get('access_token');
          const refreshToken = reqUrl.searchParams.get('refresh_token');

          if (fragErr) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(resultPage(false, `${escapeHtml(fragErr)}<br/>ارجع لبرنامج سيستمات وحاول مرة أخرى.`));
            finish({ success: false, error: `تعذر تسجيل الدخول بجوجل: ${fragErr}` });
            return;
          }

          if (accessToken && refreshToken) {
            const { data, error } = await oauthClient.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (!error && data.session) {
              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(resultPage(true, 'تقدر تقفل الصفحة دي وترجع لبرنامج سيستمات — تم تأكيد حسابك.'));
              finish({ success: true, session: data.session });
              return;
            }
          }

          const msg = 'لم يتم استلام رمز التفويض من جوجل (تأكد من إضافة رابط الـ Redirect في لوحة Supabase).';
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(resultPage(false, `${escapeHtml(msg)}<br/>ارجع لبرنامج سيستمات وحاول مرة أخرى.`));
          finish({ success: false, error: msg });
          return;
        }

        if (reqUrl.pathname !== GOOGLE_OAUTH_CALLBACK_PATH) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }

        const errDesc = reqUrl.searchParams.get('error_description') || reqUrl.searchParams.get('error');
        const code = reqUrl.searchParams.get('code');
        const flowId = reqUrl.searchParams.get('sb_flow_id');

        if (errDesc) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(resultPage(false, `${escapeHtml(errDesc)}<br/>ارجع لبرنامج سيستمات وحاول مرة أخرى.`));
          finish({ success: false, error: `تعذر تسجيل الدخول بجوجل: ${errDesc}` });
          return;
        }

        // إذا لم يوجد code في الـ query قد تكون النتيجة أو الخطأ داخل الـ #hash
        if (!code) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(hashBridgePage());
          return;
        }

        const { data, error } = await oauthClient.auth.exchangeCodeForSession(
          code,
          flowId ? ({ flowId } as any) : undefined
        );
        if (error || !data.session) {
          const msg = error?.message || 'فشل إنشاء الجلسة';
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(resultPage(false, `${escapeHtml(msg)}<br/>ارجع لبرنامج سيستمات وحاول مرة أخرى.`));
          finish({ success: false, error: `تعذر إتمام تسجيل الدخول بجوجل: ${msg}` });
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(resultPage(true, 'تقدر تقفل الصفحة دي وترجع لبرنامج سيستمات — تم تأكيد حسابك بنجاح.'));
        finish({ success: true, session: data.session });
      } catch (err: any) {
        try {
          res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(resultPage(false, 'حدث خطأ غير متوقع.'));
        } catch {
          // ignore
        }
        finish({ success: false, error: `خطأ أثناء تسجيل الدخول بجوجل: ${err?.message || err}` });
      }
    });

    server.on('error', (err: any) => {
      const msg =
        err?.code === 'EADDRINUSE'
          ? `المنفذ ${GOOGLE_OAUTH_PORT} مستخدم من برنامج آخر. أغلق البرامج الأخرى وحاول مرة أخرى.`
          : err?.message || String(err);
      finish({ success: false, error: `تعذر بدء تسجيل الدخول بجوجل: ${msg}` });
    });

    server.listen(GOOGLE_OAUTH_PORT, '127.0.0.1', async () => {
      try {
        let launchUrl: string | null = null;

        // 1. الأولوية: استخدام مسار Google OAuth المباشر على دومين سيستمات (يظهر اسم Systemat بدلاً من supabase.co)
        if (config.appPublicUrl) {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 3500);
            const statusRes = await fetch(`${config.appPublicUrl}/api/auth/google/status`, {
              signal: ctrl.signal,
            }).finally(() => clearTimeout(timer));
            if (statusRes.ok) {
              const statusJson = (await statusRes.json().catch(() => null)) as
                | { brandedOAuthConfigured?: boolean }
                | null;
              if (statusJson?.brandedOAuthConfigured) {
                const startUrl = new URL(`${config.appPublicUrl}/api/auth/google/start`);
                startUrl.searchParams.set('platform', 'desktop');
                startUrl.searchParams.set('returnTo', GOOGLE_OAUTH_REDIRECT_URL);
                launchUrl = startUrl.toString();
              }
            }
          } catch {
            // التراجع الصامت للمسار الاحتياطي إذا كان خادم الويب غير متاح
          }
        }

        // 2. مسار احتياطي: Supabase OAuth المباشر (عند التشغيل المحلي قبل إعداد الدومين)
        if (!launchUrl) {
          const { data, error } = await oauthClient.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo: GOOGLE_OAUTH_REDIRECT_URL,
              skipBrowserRedirect: true,
              queryParams: { prompt: 'select_account' },
            },
          });

          if (error || !data?.url) {
            const msg = error?.message || 'لم يتم إنشاء رابط تسجيل الدخول';
            finish({
              success: false,
              error: msg.toLowerCase().includes('provider is not enabled')
                ? 'تسجيل الدخول بجوجل غير مفعّل في لوحة Supabase (Authentication → Providers → Google).'
                : `تعذر بدء تسجيل الدخول بجوجل: ${msg}`,
            });
            return;
          }
          launchUrl = data.url;
        }

        await shell.openExternal(launchUrl);
        timeoutHandle = setTimeout(() => {
          finish({ success: false, error: 'انتهت مهلة تسجيل الدخول بجوجل (5 دقائق). حاول مرة أخرى.' });
        }, OAUTH_TIMEOUT_MS);
      } catch (err: any) {
        finish({ success: false, error: `تعذر فتح المتصفح لتسجيل الدخول بجوجل: ${err?.message || err}` });
      }
    });
  });
}
