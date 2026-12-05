import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import path from 'path';
import fs from 'fs';
import { superAdminViteBridgePlugin } from './scripts/admin-vite-bridge';

function resolvePublicCloudEnv(rootDir: string) {
  const raw = loadEnv('production', rootDir, '');
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = (process.env[k] || raw[k] || '').trim();
      if (v) return v;
    }
    return '';
  };

  const url =
    pick('VITE_SUPABASE_URL', 'SUPABASE_URL') || 'https://juhhqychhdhxonmvkvpt.supabase.co';
  const anonKey =
    pick('VITE_SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY') ||
    'sb_publishable_t1HPhjfv2bE90mV4VTedVw_XGuoM0qk';
  const appUrl = pick('VITE_APP_URL', 'APP_PUBLIC_URL');
  const authApiBase = pick('VITE_AUTH_API_URL', 'VITE_APP_URL', 'APP_PUBLIC_URL');
  const supportEmail = pick('VITE_SUPPORT_EMAIL', 'SUPPORT_EMAIL') || 'support@systemat.app';
  const supportWhatsapp = pick('VITE_SUPPORT_WHATSAPP', 'SUPPORT_WHATSAPP');

  return {
    url,
    anonKey,
    appUrl,
    authApiBase,
    supportEmail,
    supportWhatsapp,
    downloads: {
      winX64: pick('VITE_DOWNLOAD_WIN_X64_URL') || '/downloads/Systemat-Setup-3.0.0-x64.exe',
      winIa32: pick('VITE_DOWNLOAD_WIN_IA32_URL') || '/downloads/Systemat-Setup-3.0.0-ia32.exe',
      winPortable: pick('VITE_DOWNLOAD_WIN_PORTABLE_URL') || '/downloads/Systemat-Portable-3.0.0-x64.exe',
      androidApk: pick('VITE_DOWNLOAD_ANDROID_APK_URL') || '/downloads/Systemat-v3.0.0-Android.apk',
    },
  };
}

/**
 * بلجن مخصص لنسخ ملفات الـ SQL migrations إلى مجلد الـ build
 * بحيث يقدر الـ migrator يلاقيها وقت التشغيل
 */
function copyMigrationsPlugin(): Plugin {
  return {
    name: 'copy-migrations',
    closeBundle() {
      const srcDir = path.resolve(__dirname, 'src/main/db/migrations');
      const destDir = path.resolve(__dirname, 'dist-electron/main/migrations');

      if (!fs.existsSync(srcDir)) return;

      // إنشاء المجلد الهدف
      fs.mkdirSync(destDir, { recursive: true });

      // نسخ جميع ملفات .sql
      const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.sql'));
      for (const file of files) {
        fs.copyFileSync(path.join(srcDir, file), path.join(destDir, file));
      }

      console.log(`✅ تم نسخ ${files.length} ملف migration إلى dist-electron/main/migrations/`);
    },
  };
}

const isWebDeploy = process.env.VERCEL === '1' || process.env.SYSTEMAT_WEB_DEPLOY === '1';

// https://vitejs.dev/config/
export default defineConfig({
  base: isWebDeploy ? '/' : './',
  define: {
    __SYSTEMAT_PUBLIC_CLOUD__: JSON.stringify(resolvePublicCloudEnv(__dirname)),
  },
  plugins: [
    react(),
    superAdminViteBridgePlugin(__dirname),
    ...(!isWebDeploy
      ? [
          electron([
            {
              // Main process entry point
              entry: path.resolve(__dirname, 'src/main/index.ts'),
              vite: {
                plugins: [copyMigrationsPlugin()],
                build: {
                  outDir: path.resolve(__dirname, 'dist-electron/main'),
                  rollupOptions: {
                    external: ['better-sqlite3'],
                  },
                },
              },
            },
            {
              // Preload scripts entry point
              entry: path.resolve(__dirname, 'src/preload/index.ts'),
              vite: {
                build: {
                  outDir: path.resolve(__dirname, 'dist-electron/preload'),
                },
              },
              onstart(options) {
                options.reload();
              },
            },
          ]),
          renderer(),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@main': path.resolve(__dirname, 'src/main'),
      '@preload': path.resolve(__dirname, 'src/preload'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  root: 'src/renderer',
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-icons': ['lucide-react'],
          'vendor-supabase': ['@supabase/supabase-js'],
        },
      },
    },
  },
});
