/**
 * سكربت بناء نسخة الويب الإنتاجية لمنصة سيستمات (Vercel / VPS / Capacitor Web Bundle)
 * - يفعّل SYSTEMAT_WEB_DEPLOY=1 لتعطيل Electron plugins أثناء بناء الويب
 * - يفحص الأنواع بـ TypeScript ثم يبني حزمة Vite الإنتاجية في dist/
 * - ينفذ فحص أمان تلقائي للتأكد من عدم تسريب أي قيم مفاتيح سرية داخل dist/
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const env = {
  ...process.env,
  SYSTEMAT_WEB_DEPLOY: '1',
};

function run(cmd, args) {
  execFileSync(cmd, args, {
    cwd: rootDir,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

function readActualEnvSecrets() {
  const secretKeys = [
    'SUPABASE_SERVICE_ROLE_KEY',
    'GOOGLE_CLIENT_SECRET',
    'SUPER_ADMIN_PASSWORD',
    'OAUTH_STATE_SECRET',
  ];
  const values = [];
  const envPath = path.join(rootDir, '.env');
  const map = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;
      const k = trimmed.slice(0, idx).trim();
      let v = trimmed.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k) map[k] = v;
    }
  }
  for (const key of secretKeys) {
    const val = (process.env[key] || map[key] || '').trim();
    if (val.length >= 8) {
      values.push({ key, val });
    }
  }
  return values;
}

function scanDistForSecrets(dir) {
  if (!fs.existsSync(dir)) return [];
  const forbiddenPatterns = [
    /sb_secret_[A-Za-z0-9_-]{12,}/,
    /GOCSPX-[A-Za-z0-9_-]{12,}/,
    /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*["'][^"']{16,}["']/,
    /GOOGLE_CLIENT_SECRET\s*[:=]\s*["'][^"']{12,}["']/,
  ];
  const actualSecrets = readActualEnvSecrets();
  const findings = [];

  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(js|html|css|json|txt)$/i.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        for (const pattern of forbiddenPatterns) {
          if (pattern.test(content)) {
            findings.push({ file: path.relative(rootDir, fullPath), reason: String(pattern) });
          }
        }
        for (const secret of actualSecrets) {
          if (content.includes(secret.val)) {
            findings.push({ file: path.relative(rootDir, fullPath), reason: `Leaked value of ${secret.key}` });
          }
        }
      }
    }
  };

  walk(dir);
  return findings;
}

console.log('▶ 1. فحص أنواع TypeScript...');
run('npx', ['tsc', '--noEmit']);

console.log('▶ 2. بناء حزمة الويب الإنتاجية (Vite Web-Only Build)...');
run('npx', ['vite', 'build']);

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('❌ لم يتم توليد dist/index.html');
  process.exit(1);
}

console.log('▶ 3. فحص الأمان: التأكد من خلو حزمة dist/ من المفاتيح السرية...');
const leaks = scanDistForSecrets(distDir);
if (leaks.length > 0) {
  console.error('❌ تم رصد بيانات حساسة داخل مجلد dist/:', leaks);
  process.exit(1);
}

console.log('✅ تم بناء حزمة الويب الإنتاجية بنجاح وهي جاهزة تماماً للرفع على السيرفر!');
