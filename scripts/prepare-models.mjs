import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const modelsDir = path.join(rootDir, 'public', 'models');
const fontsDir = path.join(rootDir, 'public', 'fonts');
const ortDir = path.join(rootDir, 'public', 'ort');

const UA = 'Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)';

const MODELS = [
  {
    id: 'u2netp',
    name: 'U2-NetP (Ürün Ayıklama)',
    version: '1.0.0',
    file: 'u2netp.onnx',
    url: 'https://huggingface.co/tomjackson2023/rembg/resolve/main/u2netp.onnx',
    license: 'Apache-2.0',
    inputSize: [320, 320],
    purpose: 'Tek ürün ve belirgin nesne arka plan ayıklama'
  },
  {
    id: 'segformer-clothes',
    name: 'SegFormer B2 Clothes (Giysi Ayrıştırma)',
    version: '1.0.0-q8',
    file: 'segformer_b2_clothes_q.onnx',
    url: 'https://huggingface.co/Xenova/segformer_b2_clothes/resolve/main/onnx/model_quantized.onnx',
    license: 'MIT',
    inputSize: [512, 512],
    purpose: 'Giyilmiş kıyafetleri 18 sınıf bazında ayırma ve tam kişi maskesi'
  },
  {
    id: 'movenet-lightning',
    name: 'MoveNet SinglePose Lightning (Poz Tespiti)',
    version: '4.0.0-q8',
    file: 'movenet_lightning_q.onnx',
    url: 'https://huggingface.co/Xenova/movenet-singlepose-lightning/resolve/main/onnx/model_quantized.onnx',
    license: 'Apache-2.0',
    inputSize: [192, 192],
    purpose: '17 vücut eklem noktası tespiti'
  }
];

async function downloadFile(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function prepareModels() {
  fs.mkdirSync(modelsDir, { recursive: true });
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    models: []
  };

  for (const m of MODELS) {
    const dest = path.join(modelsDir, m.file);
    let buf;
    if (fs.existsSync(dest) && fs.statSync(dest).size > 10000) {
      buf = fs.readFileSync(dest);
      console.log(`[models] Mevcut: ${m.file} (${(buf.length / 1048576).toFixed(2)} MB)`);
    } else {
      console.log(`[models] İndiriliyor: ${m.file}...`);
      buf = await downloadFile(m.url, dest);
      console.log(`[models] İndirildi: ${m.file} (${(buf.length / 1048576).toFixed(2)} MB)`);
    }
    manifest.models.push({
      id: m.id,
      name: m.name,
      version: m.version,
      path: `/models/${m.file}`,
      sizeBytes: buf.length,
      sha256: sha256(buf),
      license: m.license,
      inputSize: m.inputSize,
      purpose: m.purpose
    });
  }

  fs.mkdirSync(ortDir, { recursive: true });
  for (const name of ['ort-wasm-simd-threaded', 'ort-wasm-simd-threaded.jsep']) {
    for (const extension of ['mjs', 'wasm']) {
      const filename = name + '.' + extension;
      fs.copyFileSync(path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist', filename), path.join(ortDir, filename));
    }
  }
  // ORT runtime files manifest
  const ortFiles = fs.existsSync(ortDir) ? fs.readdirSync(ortDir).filter(f => f.endsWith('.wasm') || f.endsWith('.mjs')) : [];
  manifest.ortFiles = ortFiles.map(f => {
    const b = fs.readFileSync(path.join(ortDir, f));
    return {
      path: `/ort/${f}`,
      sizeBytes: b.length,
      sha256: sha256(b)
    };
  });

  fs.writeFileSync(path.join(modelsDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('[models] manifest.json güncellendi.');
}

async function prepareFonts() {
  fs.mkdirSync(fontsDir, { recursive: true });
  // Fetch Google Fonts CSS2 with modern User-Agent to get WOFF2 URLs for latin & latin-ext (Turkish)
  const fontSpecs = [
    { family: 'Playfair Display', weight: '500', slug: 'playfair-display-500' },
    { family: 'Manrope', weight: '500', slug: 'manrope-500' },
    { family: 'Manrope', weight: '700', slug: 'manrope-700' },
  ];

  const cssBlocks = [];
  for (const spec of fontSpecs) {
    const api = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(spec.family)}:wght@${spec.weight}&display=swap`;
    const res = await fetch(api, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      }
    });
    if (!res.ok) throw new Error(`Font CSS error ${res.status}`);
    const css = await res.text();
    // Extract @font-face blocks with latin or latin-ext
    const blocks = css.split('@font-face').slice(1);
    let idx = 0;
    for (const raw of blocks) {
      const urlMatch = raw.match(/url\((https:\/\/[^)]+\.woff2)\)/);
      const rangeMatch = raw.match(/unicode-range:\s*([^;]+);/);
      if (!urlMatch) continue;
      // Keep latin and latin-ext (contains U+0100-02BA or U+0000-00FF)
      const range = rangeMatch ? rangeMatch[1] : '';
      if (!range.includes('U+0000') && !range.includes('U+0100') && !range.includes('U+011E') && !range.includes('U+015E')) {
        continue;
      }
      const filename = `${spec.slug}-${idx}.woff2`;
      const dest = path.join(fontsDir, filename);
      if (!fs.existsSync(dest)) {
        await downloadFile(urlMatch[1], dest);
      }
      cssBlocks.push(`@font-face {
  font-family: '${spec.family}';
  font-style: normal;
  font-weight: ${spec.weight};
  font-display: swap;
  src: url('/fonts/${filename}') format('woff2');
  unicode-range: ${range};
}`);
      idx++;
    }
  }
  fs.writeFileSync(path.join(fontsDir, 'fonts.css'), cssBlocks.join('\n\n'));
  console.log(`[fonts] ${cssBlocks.length} yerel font yüzü indirildi.`);
}

await prepareModels();
if (!fs.existsSync(path.join(fontsDir, 'fonts.css'))) await prepareFonts();
