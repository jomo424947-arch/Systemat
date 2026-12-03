/**
 * سكربت بناء جميع نسخ سطح المكتب لويندوز (NSIS Setup + Portable + ZIP)
 * المعماريات المدعومة: 64-بت (x64) و 32-بت (ia32)
 * - يتأكد تلقائياً من وجود الملف الثنائي المطابق لكل معمارية لـ better-sqlite3 (Electron ABI)
 * - ينسخ نسخة الويب PWA (dist/) إلى مجلد المخرجات Systemat/web-pwa
 * - يعيد ملف better_sqlite3.node الافتراضي (x64) بعد الانتهاء لضمان عمل بيئة التطوير والاختبارات
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const sqlitePkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'node_modules', 'better-sqlite3', 'package.json'), 'utf8')
);
const nativeNodePath = path.join(rootDir, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
const cacheDir = path.join(rootDir, 'build', '.prebuild-cache');
const outputDir = path.join(rootDir, 'Systemat');

function detectElectronModuleAbi() {
  const electronPkgPath = path.join(rootDir, 'node_modules', 'electron', 'package.json');
  const electronPkg = JSON.parse(fs.readFileSync(electronPkgPath, 'utf8'));
  const major = parseInt(String(electronPkg.version).split('.')[0], 10);
  // Electron 34 => Chromium 132 / Node 20 => MODULE_VERSION 132
  // Electron 33 => 130, 34 => 132, 35 => 133, 36 => 135
  const abiMap = { 33: 130, 34: 132, 35: 133, 36: 135 };
  return abiMap[major] || 132;
}

function getPeMachineHex(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  const peOffset = buf.readUInt32LE(0x3c);
  const sig = buf.slice(peOffset, peOffset + 4).toString('ascii');
  if (sig !== 'PE\0\0') return null;
  return buf.readUInt16LE(peOffset + 4); // 0x8664 = x64, 0x014c = ia32
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const request = (currentUrl) => {
      https
        .get(currentUrl, { headers: { 'User-Agent': 'systemat-builder' } }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            return request(res.headers.location);
          }
          if (res.statusCode !== 200) {
            return reject(new Error(`HTTP ${res.statusCode} downloading ${currentUrl}`));
          }
          const out = fs.createWriteStream(destPath);
          res.pipe(out);
          out.on('finish', () => out.close(resolve));
          out.on('error', reject);
        })
        .on('error', reject);
    };
    request(url);
  });
}

async function prepareNativeAddonForArch(arch, abiVersion) {
  const expectedMachine = arch === 'x64' ? 0x8664 : 0x014c;
  const currentMachine = getPeMachineHex(nativeNodePath);
  if (currentMachine === expectedMachine) {
    console.log(`✅ better_sqlite3.node جاهز بالفعل لمعمارية ${arch} (PE=0x${expectedMachine.toString(16)})`);
    return;
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const version = sqlitePkg.version;
  const tarballName = `better-sqlite3-v${version}-electron-v${abiVersion}-win32-${arch}.tar.gz`;
  const tarballPath = path.join(cacheDir, tarballName);
  const url = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${version}/${tarballName}`;

  if (!fs.existsSync(tarballPath)) {
    console.log(`⬇ تحميل better-sqlite3 لمعمارية ${arch}: ${tarballName}`);
    await downloadFile(url, tarballPath);
  }

  const extractDir = path.join(cacheDir, `extract-${arch}`);
  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });

  execFileSync('tar', ['-xzf', tarballPath, '-C', extractDir], { stdio: 'inherit' });
  const extractedNode = path.join(extractDir, 'build', 'Release', 'better_sqlite3.node');
  if (!fs.existsSync(extractedNode)) {
    throw new Error(`لم يتم العثور على better_sqlite3.node داخل ${tarballName}`);
  }

  const verifiedMachine = getPeMachineHex(extractedNode);
  if (verifiedMachine !== expectedMachine) {
    throw new Error(`معمارية غير مطابقة في ${tarballName}: متوقع 0x${expectedMachine.toString(16)} وُجد 0x${verifiedMachine?.toString(16)}`);
  }

  fs.copyFileSync(extractedNode, nativeNodePath);
  console.log(`✅ تم تفعيل better_sqlite3.node لمعمارية ${arch} بنجاح`);
}

function runCommand(cmd, args) {
  execFileSync(cmd, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const archFilter = args.includes('--x64-only') ? ['x64'] : args.includes('--ia32-only') ? ['ia32'] : ['x64', 'ia32'];
  const abiVersion = detectElectronModuleAbi();
  const backupOriginalNode = fs.existsSync(nativeNodePath) ? fs.readFileSync(nativeNodePath) : null;

  try {
    // 1. تحديث الشعارات والأيقونات وبناء الـ Vite + Electron main/preload
    console.log('▶ 1. مزامنة الأيقونات وبناء كود التطبيق (TypeScript + Vite + Electron)...');
    runCommand('node', ['scripts/sync-brand-assets.js']);
    runCommand('npm', ['run', 'build']);

    fs.mkdirSync(outputDir, { recursive: true });

    // 2. تجهيز نسخة الويب والموبايل PWA داخل مجلد المخرجات Systemat/Systemat-Web-PWA
    const distDir = path.join(rootDir, 'dist');
    const webOutDir = path.join(outputDir, 'Systemat-Web-PWA');
    if (fs.existsSync(distDir)) {
      fs.rmSync(webOutDir, { recursive: true, force: true });
      copyDirRecursive(distDir, webOutDir);
      console.log(`✅ تم تجهيز نسخة الويب/الموبايل PWA في: ${webOutDir}`);
    }

    // 3. بناء نسخ ويندوز لجميع المعماريات والأنواع (NSIS Setup + Portable + ZIP)
    for (const arch of archFilter) {
      console.log(`\n▶ تجهيز وبناء نسخ ويندوز (${arch})...`);
      await prepareNativeAddonForArch(arch, abiVersion);
      runCommand('npx', [
        'electron-builder',
        '--win',
        'nsis',
        'portable',
        'zip',
        `--${arch}`,
        '--config.npmRebuild=false',
      ]);
    }
  } finally {
    // استعادة ملف x64 لبيئة التطوير والاختبارات
    if (backupOriginalNode) {
      fs.writeFileSync(nativeNodePath, backupOriginalNode);
      console.log('♻ تم استعادة better_sqlite3.node الافتراضي (x64) لبيئة التطوير والاختبارات.');
    }
  }

  console.log(`\n🎉 تم الانتهاء من بناء جميع نسخ ${pkg.build?.productName || 'Systemat'} داخل مجلد: ${outputDir}`);
}

main().catch((err) => {
  console.error('❌ فشل بناء نسخ سطح المكتب:', err);
  process.exit(1);
});
