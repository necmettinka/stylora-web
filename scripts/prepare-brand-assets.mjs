import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const iconsDir = path.join(rootDir, 'public', 'icons');
const brandDir = path.join(rootDir, 'public', 'assets', 'brand');
const ortDir = path.join(rootDir, 'public', 'ort');

fs.mkdirSync(iconsDir, { recursive: true });
fs.mkdirSync(brandDir, { recursive: true });

// 1. Clean unused ORT variants (keep standard & jsep)
for (const f of fs.readdirSync(ortDir)) {
  if (f.includes('asyncify') || f.includes('jspi')) {
    fs.unlinkSync(path.join(ortDir, f));
    console.log('[ort] Temizlendi:', f);
  }
}

// 2. Generate brand icons from the official SVG
const BRAND_SVG_NORMAL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">
  <rect width="108" height="108" fill="#65192F"/>
  <path fill="#FFF7E9" d="M66.1 32.3C63.6 30.2 60.4 29.1 56.2 29.1C48.1 29.1 42.5 33.2 42.5 38.8C42.5 44.4 48.1 47.1 56.2 50.9C65.3 55.2 70.8 59.2 70.8 66.9C70.8 77.2 60.9 83.1 48.7 83.1C41.8 83.1 35.7 81.5 29.9 78.3L33.1 63.6H35.5C35.3 74.2 40 80.2 49.1 80.2C57.2 80.2 62.6 76.6 62.6 70.7C62.6 65.2 57.3 62.1 49.2 58.3C40.6 54.2 34.6 50.2 34.6 42.4C34.6 32.9 43.6 26 56.6 26C61.5 26 65.8 27 69.1 28.3Z"/>
  <path fill="#F2C790" d="M73.2 30.5C74.9 39 76.1 40.9 84 42.5C76.1 44.1 74.9 46 73.2 54.5C71.5 46 70.3 44.1 62.4 42.5C70.3 40.9 71.5 39 73.2 30.5Z"/>
</svg>`;

// Maskable safe-zone (inner 74% centered)
const BRAND_SVG_MASKABLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">
  <rect width="108" height="108" fill="#65192F"/>
  <g transform="translate(54 54) scale(0.72) translate(-54 -54)">
    <path fill="#FFF7E9" d="M66.1 32.3C63.6 30.2 60.4 29.1 56.2 29.1C48.1 29.1 42.5 33.2 42.5 38.8C42.5 44.4 48.1 47.1 56.2 50.9C65.3 55.2 70.8 59.2 70.8 66.9C70.8 77.2 60.9 83.1 48.7 83.1C41.8 83.1 35.7 81.5 29.9 78.3L33.1 63.6H35.5C35.3 74.2 40 80.2 49.1 80.2C57.2 80.2 62.6 76.6 62.6 70.7C62.6 65.2 57.3 62.1 49.2 58.3C40.6 54.2 34.6 50.2 34.6 42.4C34.6 32.9 43.6 26 56.6 26C61.5 26 65.8 27 69.1 28.3Z"/>
    <path fill="#F2C790" d="M73.2 30.5C74.9 39 76.1 40.9 84 42.5C76.1 44.1 74.9 46 73.2 54.5C71.5 46 70.3 44.1 62.4 42.5C70.3 40.9 71.5 39 73.2 30.5Z"/>
  </g>
</svg>`;

fs.writeFileSync(path.join(iconsDir, 'logo.svg'), BRAND_SVG_NORMAL);
fs.writeFileSync(path.join(iconsDir, 'logo-maskable.svg'), BRAND_SVG_MASKABLE);

await sharp(Buffer.from(BRAND_SVG_NORMAL)).resize(32, 32).png().toFile(path.join(iconsDir, 'favicon-32.png'));
await sharp(Buffer.from(BRAND_SVG_NORMAL)).resize(180, 180).png().toFile(path.join(iconsDir, 'apple-touch-icon.png'));
await sharp(Buffer.from(BRAND_SVG_NORMAL)).resize(192, 192).png().toFile(path.join(iconsDir, 'icon-192.png'));
await sharp(Buffer.from(BRAND_SVG_NORMAL)).resize(512, 512).png().toFile(path.join(iconsDir, 'icon-512.png'));
await sharp(Buffer.from(BRAND_SVG_MASKABLE)).resize(192, 192).png().toFile(path.join(iconsDir, 'icon-192-maskable.png'));
await sharp(Buffer.from(BRAND_SVG_MASKABLE)).resize(512, 512).png().toFile(path.join(iconsDir, 'icon-512-maskable.png'));
console.log('[icons] Tüm PWA ve Apple dokunma ikonları üretildi.');

// 3. Copy & optimize generated editorial images
const genDir = path.resolve(rootDir, '..', 'user_uploaded_files', 'ttl=63d', 'tool_generated');
const rackSrc = path.join(genDir, 'watermarked_img_13994630202582971414.jpg');
const stylistSrc = path.join(genDir, 'watermarked_img_10506620581668645186.jpg');
const mannequinSrc = path.join(genDir, 'watermarked_img_9936764998900383728.jpg');

await sharp(rackSrc).resize(1200).webp({ quality: 86 }).toFile(path.join(brandDir, 'rack-hero.webp'));
await sharp(stylistSrc).resize(1200).webp({ quality: 86 }).toFile(path.join(brandDir, 'stylist-cover.webp'));

// Process mannequin: remove solid white studio background cleanly via flood-fill from borders + soft edge feathering
const { data, info } = await sharp(mannequinSrc).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const w = info.width;
const h = info.height;
const visited = new Uint8Array(w * h);
const isBg = new Uint8Array(w * h);

function isStudioNeutralBg(idx) {
  const r = data[idx], g = data[idx + 1], b = data[idx + 2];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return (mx - mn) <= 15 && mn >= 188;
}

const queue = new Int32Array(w * h);
let head = 0, tail = 0;

// Seed edges
for (let x = 0; x < w; x++) {
  queue[tail++] = x;
  queue[tail++] = (h - 1) * w + x;
}
for (let y = 1; y < h - 1; y++) {
  queue[tail++] = y * w;
  queue[tail++] = y * w + (w - 1);
}

while (head < tail) {
  const p = queue[head++];
  if (visited[p]) continue;
  visited[p] = 1;
  const idx = p * 4;
  if (isStudioNeutralBg(idx)) {
    isBg[p] = 1;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0 && !visited[p - 1]) queue[tail++] = p - 1;
    if (x < w - 1 && !visited[p + 1]) queue[tail++] = p + 1;
    if (y > 0 && !visited[p - w]) queue[tail++] = p - w;
    if (y < h - 1 && !visited[p + w]) queue[tail++] = p + w;
  }
}

for (let p = 0; p < w * h; p++) {
  if (isBg[p]) {
    data[p * 4 + 3] = 0;
  } else {
    // Feather 1px boundary
    const x = p % w;
    const y = (p - x) / w;
    let bgNeighbors = 0;
    if (x > 0 && isBg[p - 1]) bgNeighbors++;
    if (x < w - 1 && isBg[p + 1]) bgNeighbors++;
    if (y > 0 && isBg[p - w]) bgNeighbors++;
    if (y < h - 1 && isBg[p + w]) bgNeighbors++;
    if (bgNeighbors > 0 && (Math.max(data[p*4], data[p*4+1], data[p*4+2]) - Math.min(data[p*4], data[p*4+1], data[p*4+2])) <= 22 && Math.min(data[p*4], data[p*4+1], data[p*4+2]) >= 175) {
      data[p * 4 + 3] = Math.round(255 * (1 - bgNeighbors * 0.2));
    }
  }
}

await sharp(data, { raw: { width: w, height: h, channels: 4 } })
  .png({ compressionLevel: 9 })
  .toFile(path.join(brandDir, 'mannequin.png'));

// Measure mannequin silhouette row widths & bounds to print calibration info
let minY = h, maxY = 0;
for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 128) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}
console.log(`[brand] Mannequin ${w}x${h}, body Y: ${minY}..${maxY} (${(minY/h).toFixed(3)}..${(maxY/h).toFixed(3)})`);

// Write asset licenses file
const licenses = {
  assets: [
    { file: '/assets/brand/rack-hero.webp', source: 'STYLORA Original Generated Editorial Asset', license: 'Proprietary / Bundled with STYLORA Web' },
    { file: '/assets/brand/stylist-cover.webp', source: 'STYLORA Original Generated Editorial Asset', license: 'Proprietary / Bundled with STYLORA Web' },
    { file: '/assets/brand/mannequin.png', source: 'STYLORA Original Generated Studio Mannequin', license: 'Proprietary / Bundled with STYLORA Web' },
    { file: '/fonts/*.woff2', source: 'Google Fonts (Playfair Display, Manrope)', license: 'SIL Open Font License 1.1' }
  ]
};
fs.writeFileSync(path.join(brandDir, 'licenses.json'), JSON.stringify(licenses, null, 2));
console.log('[brand] Varlıklar ve lisanslar hazırlandı.');
