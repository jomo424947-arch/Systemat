/**
 * نقطة الدخول الرئيسية للعملية المركزية (Electron Main Process)
 * تطبق مبادئ الأمان والنزاهة الفائقة:
 * - contextIsolation: true
 * - nodeIntegration: false
 * - ترحيل قاعدة البيانات التلقائي (Auto Migrations)
 * - فحص السلامة الدوري التلقائي (Integrity Check)
 * - حماية الخمول بالقفل التلقائي (Auto Lock)
 * - النسخ الاحتياطي التلقائي عند إغلاق التطبيق
 * - تهيئة الخدمات السحابية الاختيارية (Supabase License & Cloud Backup)
 */

import { app, BrowserWindow, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { registerAllIpcHandlers } from './ipc';
import { initializeDatabase, closeDatabase } from './db';
import { backupService } from './services/backup.service';
import { autoLockService } from './services/autolock.service';
import { initializeCloudFeatures } from './cloud';
import { syncEngineService } from './sync';

let mainWindow: BrowserWindow | null = null;
let unsubscribeSyncStatus: (() => void) | null = null;

function getAppIconPath(): string {
  const candidates = [
    path.join(__dirname, '../../build/icon.ico'),
    path.join(__dirname, '../../public/icon.ico'),
    path.join(__dirname, '../public/icon.ico'),
    path.join(process.resourcesPath || '', 'build/icon.ico'),
    path.join(process.resourcesPath || '', 'public/icon.ico'),
    path.join(process.cwd(), 'build/icon.ico'),
    path.join(process.cwd(), 'public/icon.ico'),
    path.join(__dirname, '../../build/icon.png'),
    path.join(process.cwd(), 'build/icon.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return path.join(__dirname, '../../build/icon.ico');
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 560,
    title: 'سيستمات | Systemat — منصة إدارة الأنشطة التجارية الموحدة',
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    show: false,
  });

  // التسجيل والتهيئة لمعالجات IPC
  registerAllIpcHandlers();

  // بث تحديثات حالة المزامنة السحابية للواجهة
  if (unsubscribeSyncStatus) unsubscribeSyncStatus();
  unsubscribeSyncStatus = syncEngineService.onStatusChange((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sync:status-changed', status);
    }
  });

  // تفعيل خدمة القفل التلقائي للنافذة
  autoLockService.initialize(mainWindow);

  // إظهار النافذة بعد اكتمال التحميل لمنع الوميض الأبيض
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  // ضبط معرف التطبيق في شريط مهام ويندوز لعرض الأيقونة والشعار الصحيح
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.systemat.pos');
  }

  // فتح قاعدة البيانات وتطبيق أي ترحيلات جديدة
  try {
    initializeDatabase();
    // فحص سلامة قاعدة البيانات الأسبوعي الخفيف في الخلفية
    backupService.weeklyIntegrityCheck();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('خطأ حرج في تهيئة قاعدة البيانات:', err);
    dialog.showErrorBox(
      'خطأ في تهيئة قاعدة البيانات — سيستمات',
      `تعذر فتح أو ترقية قاعدة البيانات المحلية.\n\nالتفاصيل: ${msg}\n\nيرجى التأكد من عدم تشغيل نسخة أخرى من البرنامج أو استعادة آخر نسخة احتياطية.`
    );
  }

  // تهيئة الخدمات السحابية الاختيارية (الترخيص والنسخ الاحتياطي)
  initializeCloudFeatures().catch((err) => {
    console.warn('[Cloud] خطأ غير حرج في تهيئة الخدمات السحابية:', err);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', async () => {
  try {
    syncEngineService.stopBackgroundWorker();
    if (syncEngineService.getTenantId()) {
      await Promise.race([
        syncEngineService.pushPendingChanges(),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    }
    // إجراء نسخ احتياطي تلقائي قبل الإغلاق التام
    await backupService.runAutoBackup();
  } catch (err) {
    console.error('خطأ أثناء المزامنة أو النسخ الاحتياطي عند الإغلاق:', err);
  } finally {
    closeDatabase();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  }
});
