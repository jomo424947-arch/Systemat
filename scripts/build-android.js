/**
 * سكربت تجهيز أيقونات وشاشات إقلاع الأندرويد وبناء حزمة Systemat APK
 * يخرج الملف النهائي في مجلد Systemat/Systemat-v3.0.0-Android.apk
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const androidDir = path.join(rootDir, 'android');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
const outDir = path.join(rootDir, 'Systemat');
const srcLogoJpg = path.join(rootDir, 'src', 'renderer', 'assets', 'systemat-logo.jpg');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

if (!fs.existsSync(androidDir)) {
  console.error('❌ مجلد android/ غير موجود. نفّذ: npx cap add android');
  process.exit(1);
}

// 1. تحديث أيقونات الأندرويد (mdpi..xxxhdpi) وشاشة الإقلاع بالهوية الهادئة
if (fs.existsSync(srcLogoJpg)) {
  const launcherTargets = [
    { dir: 'mipmap-mdpi', size: 48, fg: 108 },
    { dir: 'mipmap-hdpi', size: 72, fg: 162 },
    { dir: 'mipmap-xhdpi', size: 96, fg: 216 },
    { dir: 'mipmap-xxhdpi', size: 144, fg: 324 },
    { dir: 'mipmap-xxxhdpi', size: 192, fg: 432 },
  ];

  const splashTargets = [];
  if (fs.existsSync(resDir)) {
    for (const entry of fs.readdirSync(resDir)) {
      if (entry === 'drawable' || entry.startsWith('drawable-land-') || entry.startsWith('drawable-port-')) {
        const sp = path.join(resDir, entry, 'splash.png');
        if (fs.existsSync(sp)) splashTargets.push(sp);
      }
    }
  }

  const psCommands = [
    'Add-Type -AssemblyName System.Drawing',
    `$src = [System.Drawing.Image]::FromFile('${srcLogoJpg.replace(/'/g, "''")}')`,
    'function Save-Icon($size, $outPath, $padRatio) {',
    '  $bmp = New-Object System.Drawing.Bitmap($size, $size)',
    '  $g = [System.Drawing.Graphics]::FromImage($bmp)',
    '  $g.Clear([System.Drawing.Color]::FromArgb(255, 239, 241, 244))',
    '  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
    '  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality',
    '  $pad = [int]($size * $padRatio)',
    '  $drawSize = $size - (2 * $pad)',
    '  $g.DrawImage($src, $pad, $pad, $drawSize, $drawSize)',
    '  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)',
    '  $g.Dispose(); $bmp.Dispose()',
    '}',
    'function Save-Splash($w, $h, $outPath) {',
    '  $bmp = New-Object System.Drawing.Bitmap($w, $h)',
    '  $g = [System.Drawing.Graphics]::FromImage($bmp)',
    '  $g.Clear([System.Drawing.Color]::FromArgb(255, 239, 241, 244))',
    '  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
    '  $logoSize = [int]([Math]::Min($w, $h) * 0.34)',
    '  $x = [int](($w - $logoSize) / 2)',
    '  $y = [int](($h - $logoSize) / 2)',
    '  $g.DrawImage($src, $x, $y, $logoSize, $logoSize)',
    '  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)',
    '  $g.Dispose(); $bmp.Dispose()',
    '}',
  ];

  for (const t of launcherTargets) {
    const dirPath = path.join(resDir, t.dir);
    fs.mkdirSync(dirPath, { recursive: true });
    psCommands.push(`Save-Icon ${t.size} '${path.join(dirPath, 'ic_launcher.png').replace(/'/g, "''")}' 0.04`);
    psCommands.push(`Save-Icon ${t.size} '${path.join(dirPath, 'ic_launcher_round.png').replace(/'/g, "''")}' 0.04`);
    psCommands.push(`Save-Icon ${t.fg} '${path.join(dirPath, 'ic_launcher_foreground.png').replace(/'/g, "''")}' 0.18`);
  }

  for (const sp of splashTargets) {
    const isLand = sp.includes('drawable-land-');
    psCommands.push(`Save-Splash ${isLand ? 1280 : 720} ${isLand ? 720 : 1280} '${sp.replace(/'/g, "''")}'`);
  }
  psCommands.push('$src.Dispose()');

  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCommands.join('\n')], {
    stdio: 'inherit',
  });
  console.log('✅ تم تحديث أيقونات وشاشات إقلاع الأندرويد بشعار Systemat.');
}

// 2. اختيار JDK متوافق مع Gradle 8.14 (JDK 21 / 17 مفضلاً) و ANDROID_HOME
const jdkCandidates = [
  path.join(os.homedir(), '.jdks', 'jbr-21.0.11'),
  process.env.JAVA_HOME || '',
  'C:\\Program Files\\Android\\Android Studio\\jbr',
].filter((p) => p && fs.existsSync(path.join(p, 'bin', 'java.exe')));

const chosenJavaHome = jdkCandidates[0];
const sdkDir =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');

const env = { ...process.env };
if (chosenJavaHome) {
  env.JAVA_HOME = chosenJavaHome;
  env.PATH = `${path.join(chosenJavaHome, 'bin')};${env.PATH || ''}`;
}
if (sdkDir && fs.existsSync(sdkDir)) {
  env.ANDROID_HOME = sdkDir;
  env.ANDROID_SDK_ROOT = sdkDir;
}

// 3. تشغيل Gradle لبناء APK (يدعم --release للإنتاج أو Debug افتراضياً)
const isRelease = process.argv.includes('--release');
const gradleTask = isRelease ? 'assembleRelease' : 'assembleDebug';
console.log(`▶ بناء Android APK (${isRelease ? 'Release' : 'Debug'}) باستخدام JDK: ${env.JAVA_HOME || 'system'} ...`);
if (process.platform === 'win32') {
  execFileSync('cmd.exe', ['/d', '/s', '/c', `gradlew.bat ${gradleTask} --no-daemon`], {
    cwd: androidDir,
    env,
    stdio: 'inherit',
  });
} else {
  execFileSync('./gradlew', [gradleTask, '--no-daemon'], {
    cwd: androidDir,
    env,
    stdio: 'inherit',
  });
}

// 4. نسخ ملف الـ APK النهائي إلى مجلد المخرجات Systemat/
const builtApkCandidates = isRelease
  ? [
      path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'),
      path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk'),
    ]
  : [path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')];

const builtApk = builtApkCandidates.find((p) => fs.existsSync(p));
if (!builtApk) {
  console.error('❌ لم يتم العثور على ملف APK الناتج في:', builtApkCandidates.join(' | '));
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const targetApk = path.join(
  outDir,
  isRelease ? `Systemat-v${pkg.version}-Android-Release.apk` : `Systemat-v${pkg.version}-Android.apk`
);
fs.copyFileSync(builtApk, targetApk);
const mb = (fs.statSync(targetApk).size / (1024 * 1024)).toFixed(2);
console.log(`✅ تم بناء نسخة الأندرويد بنجاح: ${targetApk} (${mb} MB)`);
