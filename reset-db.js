/**
 * سكريبت تصفير وإعادة ضبط قواعد البيانات المحلية بالكامل
 * Systemat Unified Platform - Database Reset Utility
 */
const fs = require('fs');
const path = require('path');

console.log('\n===========================================================');
console.log('🔄 جاري تصفير قواعد البيانات المحلية لمنصة سيستمات (Systemat)...');
console.log('===========================================================\n');

let removedCount = 0;

function removeDbFilesInDir(dirPath, label) {
  if (!fs.existsSync(dirPath)) return;

  const targetBaseNames = [
    'systemat.db',
    'cosmetics_pos.db',
    'vetra_pos.db',
    'active-tenant.json',
  ];

  for (const base of targetBaseNames) {
    for (const suffix of ['', '-wal', '-shm']) {
      const fullPath = path.join(dirPath, base + suffix);
      if (fs.existsSync(fullPath)) {
        try {
          fs.unlinkSync(fullPath);
          console.log(`[${label}] تم حذف: ${base}${suffix}`);
          removedCount++;
        } catch (e) {
          console.warn(`[${label}] تعذر حذف ${base}${suffix} (يرجى إغلاق البرنامج أولاً): ${e.message}`);
        }
      }
    }
  }

  const storesDir = path.join(dirPath, 'stores');
  if (fs.existsSync(storesDir)) {
    try {
      const entries = fs.readdirSync(storesDir);
      for (const entry of entries) {
        const full = path.join(storesDir, entry);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) {
          fs.rmSync(full, { recursive: true, force: true });
          console.log(`[${label}/stores] تم حذف المجلد: ${entry}`);
          removedCount++;
        } else if (
          entry.endsWith('.db') ||
          entry.endsWith('.db-wal') ||
          entry.endsWith('.db-shm') ||
          entry.endsWith('.bak') ||
          entry.endsWith('.json')
        ) {
          fs.unlinkSync(full);
          console.log(`[${label}/stores] تم حذف: ${entry}`);
          removedCount++;
        }
      }
    } catch (e) {
      console.warn(`[${label}/stores] تعذر تنظيف مجلد المتاجر: ${e.message}`);
    }
  }

  const extraDirs = ['backups', 'Local Storage', 'Session Storage', 'IndexedDB', 'WebStorage'];
  for (const sub of extraDirs) {
    const subPath = path.join(dirPath, sub);
    if (fs.existsSync(subPath)) {
      try {
        fs.rmSync(subPath, { recursive: true, force: true });
        console.log(`[${label}] تم تنظيف مجلد: ${sub}`);
        removedCount++;
      } catch (e) {
        console.warn(`[${label}] تعذر تنظيف ${sub}: ${e.message}`);
      }
    }
  }
}

const appDataPath =
  process.env.APPDATA ||
  (process.platform === 'darwin' ? process.env.HOME + '/Library/Application Support' : '/var/local');

const candidateAppDataDirs = [
  path.join(appDataPath, 'systemat-platform'),
  path.join(appDataPath, 'Systemat'),
  path.join(appDataPath, 'سيستمات - Systemat'),
  path.join(appDataPath, 'com.systemat.platform'),
  path.join(appDataPath, 'com.systemat.pos'),
  path.join(appDataPath, 'mobix-pos-system'),
  path.join(appDataPath, 'joker-phone-pos-system'),
];

for (const dir of candidateAppDataDirs) {
  removeDbFilesInDir(dir, 'AppData');
}

removeDbFilesInDir(process.cwd(), 'Local');

console.log('\n-----------------------------------------------------------');
console.log(`✨ النتيجة: تم تنظيف ${removedCount} ملف قاعدة بيانات محلي بنجاح!`);
console.log('📌 عند فتح منصة سيستمات الآن، ستبدأ بقاعدة بيانات نظيفة تماماً.');
console.log('===========================================================\n');
