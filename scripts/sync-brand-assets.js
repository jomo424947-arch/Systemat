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

const tempPng192 = path.join(rootDir, 'build', '_tmp_192.png');
const tempPng256 = path.join(rootDir, 'build', '_tmp_256.png');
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
Save-ResizedPng 192 '${tempPng192.replace(/'/g, "''")}'
Save-ResizedPng 256 '${tempPng256.replace(/'/g, "''")}'
Save-ResizedPng 512 '${tempPng512.replace(/'/g, "''")}'
Save-ResizedPng 1024 '${tempPng1024.replace(/'/g, "''")}'
$src.Dispose()
`;

execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
  stdio: 'inherit',
});

const buf192 = fs.readFileSync(tempPng192);
const pngBuf = fs.readFileSync(tempPng256);
const buf512 = fs.readFileSync(tempPng512);
const buf1024 = fs.readFileSync(tempPng1024);
[tempPng192, tempPng256, tempPng512, tempPng1024].forEach((p) => fs.unlinkSync(p));

pngTargets192.forEach((t) => fs.writeFileSync(t, buf192));
pngTargets256.forEach((t) => fs.writeFileSync(t, pngBuf));
pngTargets512.forEach((t) => fs.writeFileSync(t, buf512));
pngTargets1024.forEach((t) => fs.writeFileSync(t, buf1024));

// تغليف صورة PNG 256x256 داخل حاوية Windows ICO قياسية (Vista+ PNG-compressed ICO specification)
function createIcoFromPng256(pngBuffer) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Type 1 = ICO
  header.writeUInt16LE(1, 4); // 1 image

  const entry = Buffer.alloc(16);
  entry.writeUInt8(0, 0); // 0 means 256px width
  entry.writeUInt8(0, 1); // 0 means 256px height
  entry.writeUInt8(0, 2); // Palette
  entry.writeUInt8(0, 3); // Reserved
  entry.writeUInt16LE(1, 4); // Color planes
  entry.writeUInt16LE(32, 6); // Bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8); // Image data size
  entry.writeUInt32LE(22, 12); // Offset (6 + 16)

  return Buffer.concat([header, entry, pngBuffer]);
}

const icoBuf = createIcoFromPng256(pngBuf);
for (const target of icoTargets) {
  fs.writeFileSync(target, icoBuf);
}

console.log('تم توليد وتحديث كافة شعارات وأيقونات سيستمات بنجاح (192/256/512/1024 PNG + ' + icoTargets.length + ' ICO).');
