/**
 * مزامنة شعار وأيقونات منصة «سيستمات — Systemat» في كافة مسارات التطبيق والبناء وصفحة الهبوط
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const srcLogoJpg = path.join(rootDir, 'src', 'renderer', 'assets', 'systemat-logo.jpg');

if (!fs.existsSync(srcLogoJpg)) {
  console.error('لم يتم العثور على شعار سيستمات في:', srcLogoJpg);
  process.exit(1);
}

// 1. نسخ الشعار لصفحة الهبوط المستقلة
const landingDir = path.join(rootDir, 'landing');
fs.mkdirSync(landingDir, { recursive: true });
fs.copyFileSync(srcLogoJpg, path.join(landingDir, 'systemat-logo.jpg'));

// 2. توليد ملفات PNG و ICO حقيقية عالية الدقة من شعار سيستمات عبر PowerShell System.Drawing في ويندوز
const pngTargets256 = [
  path.join(rootDir, 'src', 'renderer', 'assets', 'logo.png'),
  path.join(rootDir, 'src', 'renderer', 'public', 'logo.png'),
  path.join(rootDir, 'public', 'logo.png'),
];
const pngTargets512 = [
  path.join(rootDir, 'build', 'icon.png'),
  path.join(rootDir, 'src', 'renderer', 'public', 'icon-512.png'),
];
const pngTargets192 = [
  path.join(rootDir, 'src', 'renderer', 'public', 'icon-192.png'),
];
const pngTargets1024 = [
  path.join(rootDir, 'build', 'icon-1024.png'),
];

const icoTargets = [
  path.join(rootDir, 'build', 'icon.ico'),
  path.join(rootDir, 'build', 'installerIcon.ico'),
  path.join(rootDir, 'build', 'uninstallerIcon.ico'),
  path.join(rootDir, 'public', 'icon.ico'),
  path.join(rootDir, 'src', 'renderer', 'public', 'icon.ico'),
  path.join(rootDir, 'src', 'renderer', 'public', 'favicon.ico'),
];

[...pngTargets256, ...pngTargets512, ...pngTargets192, ...pngTargets1024, ...icoTargets].forEach((p) =>
  fs.mkdirSync(path.dirname(p), { recursive: true })
);

const icoSizes = [16, 32, 48, 64, 128, 256];
const tempIcoPngs = Object.fromEntries(
  icoSizes.map((s) => [s, path.join(rootDir, 'build', `_tmp_ico_${s}.png`)])
);
const tempPng192 = path.join(rootDir, 'build', '_tmp_192.png');
const tempPng512 = path.join(rootDir, 'build', '_tmp_512.png');
const tempPng1024 = path.join(rootDir, 'build', '_tmp_1024.png');

const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${srcLogoJpg.replace(/'/g, "''")}')
function Save-ResizedPng($size, $outPath) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($src, 0, 0, $size, $size)
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}
${icoSizes.map((s) => `Save-ResizedPng ${s} '${tempIcoPngs[s].replace(/'/g, "''")}'`).join('\n')}
Save-ResizedPng 192 '${tempPng192.replace(/'/g, "''")}'
Save-ResizedPng 512 '${tempPng512.replace(/'/g, "''")}'
Save-ResizedPng 1024 '${tempPng1024.replace(/'/g, "''")}'
$src.Dispose()
`;

execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
  stdio: 'inherit',
});

const icoFrames = icoSizes.map((size) => ({
  size,
  buf: fs.readFileSync(tempIcoPngs[size]),
}));
const buf192 = fs.readFileSync(tempPng192);
const pngBuf = icoFrames.find((f) => f.size === 256).buf;
const buf512 = fs.readFileSync(tempPng512);
const buf1024 = fs.readFileSync(tempPng1024);
[...Object.values(tempIcoPngs), tempPng192, tempPng512, tempPng1024].forEach((p) => fs.unlinkSync(p));

pngTargets192.forEach((t) => fs.writeFileSync(t, buf192));
pngTargets256.forEach((t) => fs.writeFileSync(t, pngBuf));
pngTargets512.forEach((t) => fs.writeFileSync(t, buf512));
pngTargets1024.forEach((t) => fs.writeFileSync(t, buf1024));

// تغليف جميع المقاسات (16/32/48/64/128/256) داخل حاوية Windows ICO متعددة الدقة لعرض مثالي في شريط المهام والمثبت
function createMultiResIco(frames) {
  const count = frames.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type 1 = ICO
  header.writeUInt16LE(count, 4);

  let offset = 6 + count * 16;
  const entries = [];
  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 0);
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 1);
    entry.writeUInt8(0, 2); // Palette
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(frame.buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += frame.buf.length;
    entries.push(entry);
  }

  return Buffer.concat([header, ...entries, ...frames.map((f) => f.buf)]);
}

const icoBuf = createMultiResIco(icoFrames);
for (const target of icoTargets) {
  fs.writeFileSync(target, icoBuf);
}

console.log('تم توليد وتحديث كافة شعارات وأيقونات سيستمات بنجاح (192/256/512/1024 PNG + ' + icoTargets.length + ' Multi-Res ICO).');
