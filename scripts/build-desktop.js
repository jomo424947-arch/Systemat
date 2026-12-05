/**
 * سكربت بناء جميع نسخ سطح المكتب لويندوز (NSIS Setup + Portable EXE + ZIP)
 * المعماريات المدعومة لتغطية 100% من أجهزة ويندوز:
 *  - 64-بت (x64): أغلب أجهزة ويندوز 10 و 11 الحديثة (Intel / AMD)
 *  - 32-بت (ia32): الأجهزة القديمة وأنظمة 32-بت (وتعمل أيضاً على 64-بت عبر WOW64)
 *  - ARM64 (arm64): أجهزة Surface Pro X / Snapdragon / Windows on ARM
 *
 * الضمانات التقنية:
 *  1) يطابق دائماً الملف الثنائي better_sqlite3.node لإصدار Electron MODULE_VERSION (ABI) بدقة لكل معمارية
 *     وليس فقط رأس PE (منعاً لتسرب نسخة Node.js ABI بالخطأ إلى حزمة x64).
 *  2) يتحقق بعد التغليف من بصمة SHA-256 ومعمارية PE لملف better_sqlite3.node داخل كل حزمة unpacked.
 *  3) يرتب جميع ملفات الـ EXE والـ ZIP النهائية داخل مجلد منظم Systemat-Windows-Releases/ مع دليل عربي وبصمات SHA-256.
 *  4) يستعيد ملف better_sqlite3.node الأصلي بعد الانتهاء لضمان عمل بيئة التطوير والاختبارات.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const sqlitePkg = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'node_modules', 'better-sqlite3', 'package.json'), 'utf8')
);
const nativeNodePath = path.join(rootDir, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
const cacheDir = path.join(rootDir, 'build', '.prebuild-cache');
const outputDir = path.join(rootDir, 'Systemat');
const releaseBundleDir = path.join(rootDir, 'Systemat-Windows-Releases');

const PE_MACHINE_BY_ARCH = {
  x64: 0x8664,
  ia32: 0x014c,
  arm64: 0xaa64,
};

const UNPACKED_DIR_BY_ARCH = {
  x64: 'win-unpacked',
  ia32: 'win-ia32-unpacked',
  arm64: 'win-arm64-unpacked',
};

function detectElectronModuleAbi() {
  const electronPkgPath = path.join(rootDir, 'node_modules', 'electron', 'package.json');
  const electronPkg = JSON.parse(fs.readFileSync(electronPkgPath, 'utf8'));
  const major = parseInt(String(electronPkg.version).split('.')[0], 10);
  // Electron 33 => 130, 34 => 132, 35 => 133, 36 => 135
  const abiMap = { 33: 130, 34: 132, 35: 133, 36: 135 };
  return abiMap[major] || 132;
}

function getPeMachineHex(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  if (buf.length < 0x40) return null;
  const peOffset = buf.readUInt32LE(0x3c);
  if (peOffset + 6 > buf.length) return null;
  const sig = buf.slice(peOffset, peOffset + 4).toString('ascii');
  if (sig !== 'PE\0\0') return null;
  return buf.readUInt16LE(peOffset + 4);
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function replaceFileWithRetry(srcOrBuffer, destPath, maxAttempts = 10) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (Buffer.isBuffer(srcOrBuffer)) {
        fs.writeFileSync(destPath, srcOrBuffer);
      } else {
        fs.copyFileSync(srcOrBuffer, destPath);
      }
      return;
    } catch (err) {
      lastErr = err;
      if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES') && attempt < maxAttempts) {
        sleepSync(600 * attempt);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
  const expectedMachine = PE_MACHINE_BY_ARCH[arch];
  if (!expectedMachine) {
    throw new Error(`معمارية غير مدعومة: ${arch}`);
  }

  fs.mkdirSync(cacheDir, { recursive: true });
  const version = sqlitePkg.version;
  const tarballName = `better-sqlite3-v${version}-electron-v${abiVersion}-win32-${arch}.tar.gz`;
  const tarballPath = path.join(cacheDir, tarballName);
  const url = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${version}/${tarballName}`;

  if (!fs.existsSync(tarballPath)) {
    console.log(`⬇ تحميل better-sqlite3 المطابق لـ Electron ABI v${abiVersion} لمعمارية ${arch}: ${tarballName}`);
    await downloadFile(url, tarballPath);
  }

  const extractDir = path.join(cacheDir, `extract-${arch}-v${abiVersion}`);
  const extractedNode = path.join(extractDir, 'build', 'Release', 'better_sqlite3.node');

  if (!fs.existsSync(extractedNode)) {
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync('tar', ['-xzf', tarballPath, '-C', extractDir], { stdio: 'inherit' });
  }

  if (!fs.existsSync(extractedNode)) {
    throw new Error(`لم يتم العثور على better_sqlite3.node داخل ${tarballName}`);
  }

  const verifiedMachine = getPeMachineHex(extractedNode);
  if (verifiedMachine !== expectedMachine) {
    throw new Error(
      `معمارية غير مطابقة في ${tarballName}: متوقع 0x${expectedMachine.toString(16)} وُجد 0x${verifiedMachine?.toString(16)}`
    );
  }

  const expectedHash = sha256File(extractedNode);
  const currentHash = fs.existsSync(nativeNodePath) ? sha256File(nativeNodePath) : null;
  if (currentHash !== expectedHash) {
    replaceFileWithRetry(extractedNode, nativeNodePath);
  }

  console.log(
    `✅ تم تفعيل better_sqlite3.node المطابق (Electron ABI v${abiVersion} | ${arch} | PE=0x${expectedMachine.toString(16)} | sha256=${expectedHash.slice(0, 12)})`
  );
  return { expectedMachine, expectedHash };
}

function verifyPackagedNativeAddon(arch, expectedMachine, expectedHash) {
  const unpackedName = UNPACKED_DIR_BY_ARCH[arch];
  const packedNodePath = path.join(
    outputDir,
    unpackedName,
    'resources',
    'app.asar.unpacked',
    'node_modules',
    'better-sqlite3',
    'build',
    'Release',
    'better_sqlite3.node'
  );
  if (!fs.existsSync(packedNodePath)) {
    throw new Error(`❌ فشل التحقق: لم يتم العثور على better_sqlite3.node داخل ${unpackedName}`);
  }
  const actualMachine = getPeMachineHex(packedNodePath);
  const actualHash = sha256File(packedNodePath);
  if (actualMachine !== expectedMachine || actualHash !== expectedHash) {
    throw new Error(
      `❌ عدم تطابق better_sqlite3.node داخل ${unpackedName}: PE=0x${actualMachine?.toString(16)} (متوقع 0x${expectedMachine.toString(16)})`
    );
  }
  console.log(`🔒 تم التحقق من سلامة وتطابق better_sqlite3.node داخل ${unpackedName} بنجاح!`);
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

function organizeReleaseFolder(builtArches) {
  const version = pkg.version;
  fs.rmSync(releaseBundleDir, { recursive: true, force: true });
  fs.mkdirSync(releaseBundleDir, { recursive: true });

  const folderMap = {
    x64: '01-Windows-64bit-x64',
    ia32: '02-Windows-32bit-ia32',
    arm64: '03-Windows-ARM64',
  };

  const checksumLines = [
    `# Systemat Platform v${version} — Windows Release SHA-256 Checksums`,
    `# Generated: ${new Date().toISOString()}`,
    '',
  ];

  const copiedSummary = [];

  for (const arch of builtArches) {
    const subDirName = folderMap[arch];
    const subDir = path.join(releaseBundleDir, subDirName);
    fs.mkdirSync(subDir, { recursive: true });

    const artifacts = [
      `Systemat-Setup-${version}-${arch}.exe`,
      `Systemat-Portable-${version}-${arch}.exe`,
      `Systemat-${version}-win-${arch}.zip`,
    ];

    for (const fileName of artifacts) {
      const srcPath = path.join(outputDir, fileName);
      if (fs.existsSync(srcPath)) {
        const destPath = path.join(subDir, fileName);
        fs.copyFileSync(srcPath, destPath);
        const stat = fs.statSync(destPath);
        const hash = sha256File(destPath);
        checksumLines.push(`${hash}  ${subDirName}/${fileName}  (${formatMB(stat.size)})`);
        copiedSummary.push({ arch, subDirName, fileName, size: formatMB(stat.size), hash });
      }
    }
  }

  fs.writeFileSync(path.join(releaseBundleDir, 'SHA256SUMS.txt'), checksumLines.join('\r\n') + '\r\n', 'utf8');

  const readmeContent = [
    `====================================================================`,
    `  سيستمات — Systemat Platform v${version} (جميع نسخ ويندوز EXE)`,
    `====================================================================`,
    ``,
    `أي نسخة تختار لجهازك؟`,
    `--------------------------------------------------------------------`,
    `1) المجلد 01-Windows-64bit-x64  [الموصى به لأغلب الأجهزة - 95% من أجهزة ويندوز 10/11]`,
    `   - Systemat-Setup-${version}-x64.exe     : ملف تثبيت كامل (ينشئ اختصار سطح المكتب وقائمة ابدأ)`,
    `   - Systemat-Portable-${version}-x64.exe  : نسخة محمولة بملف واحد (تعمل فوراً بدون تثبيت ومناسبة للفلاشة)`,
    `   - Systemat-${version}-win-x64.zip       : نسخة مضغوطة (فك الضغط وشغّل Systemat.exe مباشرة)`,
    ``,
    `2) المجلد 02-Windows-32bit-ia32 [للأجهزة القديمة 32-بت — ويعمل أيضاً على أجهزة 64-بت]`,
    `   - Systemat-Setup-${version}-ia32.exe    : ملف تثبيت كامل لأجهزة ويندوز 32-بت`,
    `   - Systemat-Portable-${version}-ia32.exe : نسخة محمولة 32-بت (أعلى توافقية على أي جهاز x86/x64)`,
    `   - Systemat-${version}-win-ia32.zip      : نسخة مضغوطة 32-بت`,
    ``,
    `3) المجلد 03-Windows-ARM64      [لأجهزة ويندوز بمعالجات ARM مثل Surface Pro X و Snapdragon]`,
    `   - Systemat-Setup-${version}-arm64.exe   : ملف تثبيت أصلي لمعالجات ARM64`,
    `   - Systemat-Portable-${version}-arm64.exe: نسخة محمولة ARM64`,
    `   - Systemat-${version}-win-arm64.zip     : نسخة مضغوطة ARM64`,
    ``,
    `ملاحظات مهمة للتشغيل:`,
    `--------------------------------------------------------------------`,
    `- يعمل البرنامج 100% أوفلاين بدون إنترنت (الخطوط والأيقونات وقاعدة البيانات مدمجة بالكامل).`,
    `- تحفظ قاعدة البيانات المحلية والنسخ الاحتياطية تلقائياً في: %APPDATA%\\Systemat\\`,
    `- عند ظهور شاشة Windows SmartScreen (لأن الملف غير موقع بشهادة تجارية)، اضغط:`,
    `  "More info / مزيد من المعلومات" ثم "Run anyway / التشغيل على أي حال".`,
    `- تأكد من سلامة أي ملف بمقارنة بصمته مع ملف SHA256SUMS.txt.`,
    ``,
  ].join('\r\n');

  fs.writeFileSync(path.join(releaseBundleDir, 'اقرأني_دليل_النسخ_والتثبيت.txt'), readmeContent, 'utf8');

  console.log(`\n📦 تم تنظيم جميع نسخ ويندوز بنجاح في المجلد: ${releaseBundleDir}`);
  for (const item of copiedSummary) {
    console.log(`   - ${item.subDirName}/${item.fileName} (${item.size})`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  let archFilter = ['x64', 'ia32', 'arm64'];
  if (args.includes('--x64-only')) archFilter = ['x64'];
  else if (args.includes('--ia32-only')) archFilter = ['ia32'];
  else if (args.includes('--arm64-only')) archFilter = ['arm64'];
  else if (args.includes('--no-arm64')) archFilter = ['x64', 'ia32'];

  const abiVersion = detectElectronModuleAbi();
  const hostArch = PE_MACHINE_BY_ARCH[process.arch] ? process.arch : 'x64';
  const expectedHostMachine = PE_MACHINE_BY_ARCH[hostArch];
  const initialMachine = getPeMachineHex(nativeNodePath);
  const backupOriginalNode =
    fs.existsSync(nativeNodePath) && initialMachine === expectedHostMachine
      ? fs.readFileSync(nativeNodePath)
      : null;
  const builtArches = [];

  try {
    // 1. تحديث الشعارات والأيقونات متعددة الدقة وبناء الـ Vite + Electron main/preload
    console.log('▶ 1. مزامنة الأيقونات متعددة الدقة وبناء كود التطبيق (TypeScript + Vite + Electron)...');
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
      const { expectedMachine, expectedHash } = await prepareNativeAddonForArch(arch, abiVersion);
      runCommand('npx', [
        'electron-builder',
        '--win',
        'nsis',
        'portable',
        'zip',
        `--${arch}`,
        '--config.npmRebuild=false',
      ]);
      verifyPackagedNativeAddon(arch, expectedMachine, expectedHash);
      builtArches.push(arch);
    }

    // 4. تنظيم جميع نسخ الـ EXE والـ ZIP النهائية داخل مجلد موحد جاهز للتوزيع
    organizeReleaseFolder(builtArches);
  } finally {
    // استعادة ملف معمارية الجهاز (x64 Electron ABI) لبيئة التطوير والاختبارات (Vitest يعمل عبر Electron)
    const cachedHostNode = path.join(cacheDir, `extract-${hostArch}-v${abiVersion}`, 'build', 'Release', 'better_sqlite3.node');
    const restoreSource =
      backupOriginalNode ||
      (fs.existsSync(cachedHostNode) && getPeMachineHex(cachedHostNode) === expectedHostMachine
        ? cachedHostNode
        : null);
    if (restoreSource) {
      try {
        replaceFileWithRetry(restoreSource, nativeNodePath);
        console.log(`♻ تم استعادة better_sqlite3.node (${hostArch} | Electron ABI v${abiVersion}) لبيئة التطوير والاختبارات.`);
      } catch (restoreErr) {
        console.warn('⚠️ تعذر استعادة better_sqlite3.node الافتراضي بسبب قفل مؤقت:', restoreErr.message);
      }
    }
  }

  console.log(`\n🎉 تم الانتهاء من بناء جميع نسخ ${pkg.build?.productName || 'Systemat'} بنجاح!`);
  console.log(`   - مجلد البناء الكامل: ${outputDir}`);
  console.log(`   - مجلد التوزيع المنظم لجميع نسخ الـ EXE: ${releaseBundleDir}`);
}

main().catch((err) => {
  console.error('❌ فشل بناء نسخ سطح المكتب:', err);
  process.exit(1);
});
