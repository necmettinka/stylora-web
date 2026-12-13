import { fetchAsset } from '../offline/fetchAsset';
import * as ort from 'onnxruntime-web/wasm';
import type { ExtractionMode, PoseLandmarks, WardrobeCategory } from '../domain/types';

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

type ModelKey = 'u2netp' | 'segformer' | 'movenet';

const MODEL_PATHS: Record<ModelKey, string> = {
  u2netp: '/models/u2netp.onnx',
  segformer: '/models/segformer_b2_clothes_q.onnx',
  movenet: '/models/movenet_lightning_q.onnx',
};

const sessions: Partial<Record<ModelKey, ort.InferenceSession>> = {};

async function loadModelBytes(path: string): Promise<Uint8Array> {
  if (typeof caches !== 'undefined') {
    const cache = await caches.open('stylora-models-v1');
    const cached = await cache.match(path);
    if (cached) {
      return new Uint8Array(await cached.arrayBuffer());
    }
  }
  const res = await fetchAsset(path);
  if (!res.ok) throw new Error(`Model yüklenemedi: ${path}`);
  return new Uint8Array(await res.arrayBuffer());
}

let wasmInitPromise: Promise<void> | null = null;
async function ensureWasmBinaryFromCache() {
  if (ort.env.wasm.wasmBinary) return;
  if (!wasmInitPromise) {
    wasmInitPromise = (async () => {
      try {
        if (typeof caches !== 'undefined') {
          const cache = await caches.open('stylora-models-v1');
          const [wasmHit, mjsHit] = await Promise.all([
            cache.match('/ort/ort-wasm-simd-threaded.wasm'),
            cache.match('/ort/ort-wasm-simd-threaded.mjs'),
          ]);
          let wasmBuf: ArrayBuffer | null = null;
          if (wasmHit) {
            wasmBuf = await wasmHit.arrayBuffer();
            ort.env.wasm.wasmBinary = wasmBuf;
          }
          if (mjsHit) {
            const mjsBlob = new Blob([await mjsHit.arrayBuffer()], { type: 'application/javascript' });
            const wasmBlob = wasmBuf ? new Blob([wasmBuf], { type: 'application/wasm' }) : null;
            const mjsUrl = URL.createObjectURL(mjsBlob);
            const wasmUrl = wasmBlob ? URL.createObjectURL(wasmBlob) : '/ort/ort-wasm-simd-threaded.wasm';
            ort.env.wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl };
          }
        }
      } catch {}
    })();
  }
  await wasmInitPromise;
}

async function getSession(key: ModelKey): Promise<ort.InferenceSession> {
  if (sessions[key]) return sessions[key]!;
  await ensureWasmBinaryFromCache();
  const bytes = await loadModelBytes(MODEL_PATHS[key]);
  const s = await ort.InferenceSession.create(bytes, {
    executionProviders: ['wasm'],
  });
  sessions[key] = s;
  return s;
}

function resizeRgba(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const xRatio = srcW / dstW;
  const yRatio = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor(y * yRatio));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor(x * xRatio));
      const si = (sy * srcW + sx) * 4;
      const di = (y * dstW + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return out;
}

function resizeMaskBilinear(
  mask: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8Array {
  const out = new Uint8Array(dstW * dstH);
  for (let y = 0; y < dstH; y++) {
    const gy = ((y + 0.5) * srcH) / dstH - 0.5;
    const y0 = Math.max(0, Math.floor(gy));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = Math.max(0, gy - y0);
    for (let x = 0; x < dstW; x++) {
      const gx = ((x + 0.5) * srcW) / dstW - 0.5;
      const x0 = Math.max(0, Math.floor(gx));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = Math.max(0, gx - x0);

      const v00 = mask[y0 * srcW + x0];
      const v10 = mask[y0 * srcW + x1];
      const v01 = mask[y1 * srcW + x0];
      const v11 = mask[y1 * srcW + x1];
      const top = v00 * (1 - wx) + v10 * wx;
      const bot = v01 * (1 - wx) + v11 * wx;
      const val = top * (1 - wy) + bot * wy;
      out[y * dstW + x] = Math.max(0, Math.min(255, Math.round(val * 255)));
    }
  }
  return out;
}

function toImageNetTensor(rgba: Uint8ClampedArray, w: number, h: number): ort.Tensor {
  const data = new Float32Array(3 * w * h);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const plane = w * h;
  for (let i = 0; i < plane; i++) {
    const r = rgba[i * 4] / 255;
    const g = rgba[i * 4 + 1] / 255;
    const b = rgba[i * 4 + 2] / 255;
    data[i] = (r - mean[0]) / std[0];
    data[plane + i] = (g - mean[1]) / std[1];
    data[2 * plane + i] = (b - mean[2]) / std[2];
  }
  return new ort.Tensor('float32', data, [1, 3, h, w]);
}

export async function runU2NetP(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array> {
  const session = await getSession('u2netp');
  const size = 320;
  const resized = resizeRgba(rgba, width, height, size, size);
  const inputTensor = toImageNetTensor(resized, size, size);
  const outputs = await session.run({ [session.inputNames[0]]: inputTensor });
  const raw = outputs[session.outputNames[0]].data as Float32Array;

  let min = Infinity;
  let max = -Infinity;
  const len = size * size;
  for (let i = 0; i < len; i++) {
    if (raw[i] < min) min = raw[i];
    if (raw[i] > max) max = raw[i];
  }
  const range = Math.max(1e-6, max - min);
  const norm = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    norm[i] = (raw[i] - min) / range;
  }

  inputTensor.dispose?.();
  Object.values(outputs).forEach((t) => t.dispose?.());

  return resizeMaskBilinear(norm, size, size, width, height);
}

export async function runSegFormer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<{ classMap: Uint8Array; mapW: number; mapH: number }> {
  const session = await getSession('segformer');
  const inSize = 512;
  const resized = resizeRgba(rgba, width, height, inSize, inSize);
  const inputTensor = toImageNetTensor(resized, inSize, inSize);
  const outputs = await session.run({ [session.inputNames[0]]: inputTensor });
  const logits = outputs[session.outputNames[0]];
  const dims = logits.dims;
  const numClasses = dims[1];
  const mapH = dims[2];
  const mapW = dims[3];
  const data = logits.data as Float32Array;
  const plane = mapW * mapH;
  const classMap = new Uint8Array(plane);

  for (let p = 0; p < plane; p++) {
    let bestClass = 0;
    let bestScore = -Infinity;
    for (let c = 0; c < numClasses; c++) {
      const val = data[c * plane + p];
      if (val > bestScore) {
        bestScore = val;
        bestClass = c;
      }
    }
    classMap[p] = bestClass;
  }

  inputTensor.dispose?.();
  Object.values(outputs).forEach((t) => t.dispose?.());

  return { classMap, mapW, mapH };
}

export async function runMoveNet(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<PoseLandmarks> {
  const session = await getSession('movenet');
  const size = 192;
  const scale = Math.min(size / width, size / height);
  const nw = Math.max(1, Math.round(width * scale));
  const nh = Math.max(1, Math.round(height * scale));
  const padX = Math.floor((size - nw) / 2);
  const padY = Math.floor((size - nh) / 2);
  const resized = resizeRgba(rgba, width, height, nw, nh);

  const int32Data = new Int32Array(size * size * 3);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const si = (y * nw + x) * 4;
      const di = ((y + padY) * size + (x + padX)) * 3;
      int32Data[di] = resized[si];
      int32Data[di + 1] = resized[si + 1];
      int32Data[di + 2] = resized[si + 2];
    }
  }

  const inputName = session.inputNames[0];
  let inputTensor: ort.Tensor;
  let outputs: Record<string, ort.Tensor>;
  try {
    inputTensor = new ort.Tensor('int32', int32Data, [1, size, size, 3]);
    outputs = await session.run({ [inputName]: inputTensor });
  } catch {
    const uint8Data = new Uint8Array(int32Data);
    inputTensor = new ort.Tensor('uint8', uint8Data, [1, size, size, 3]);
    outputs = await session.run({ [inputName]: inputTensor });
  }

  const out = outputs[session.outputNames[0]];
  const raw = out.data as Float32Array;
  const pts: Array<{ x: number; y: number; score: number }> = [];
  for (let i = 0; i < 17; i++) {
    const ly = raw[i * 3];
    const lx = raw[i * 3 + 1];
    const score = raw[i * 3 + 2];
    const origX = (lx * size - padX) / nw;
    const origY = (ly * size - padY) / nh;
    pts.push({
      x: Math.max(0.01, Math.min(0.99, origX)),
      y: Math.max(0.01, Math.min(0.99, origY)),
      score,
    });
  }

  inputTensor.dispose?.();
  Object.values(outputs).forEach((t) => t.dispose?.());

  const coreIds = [5, 6, 11, 12, 15, 16];
  const confidence = coreIds.reduce((acc, idx) => acc + pts[idx].score, 0) / coreIds.length;

  return {
    nose: pts[0],
    leftShoulder: pts[5],
    rightShoulder: pts[6],
    leftElbow: pts[7],
    rightElbow: pts[8],
    leftWrist: pts[9],
    rightWrist: pts[10],
    leftHip: pts[11],
    rightHip: pts[12],
    leftKnee: pts[13],
    rightKnee: pts[14],
    leftAnkle: pts[15],
    rightAnkle: pts[16],
    confidence,
    manualVerified: false,
  };
}

function runFlatBackgroundMask(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  let rSum = 0, gSum = 0, bSum = 0, cnt = 0;
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 30))) {
    for (const y of [0, 2, height - 3, height - 1]) {
      const i = (y * width + x) * 4;
      rSum += rgba[i];
      gSum += rgba[i + 1];
      bSum += rgba[i + 2];
      cnt++;
    }
  }
  const br = rSum / cnt, bg = gSum / cnt, bb = bSum / cnt;
  const mask = new Uint8Array(width * height);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0, tail = 0;

  const isBg = (p: number) => {
    const i = p * 4;
    const dr = rgba[i] - br;
    const dg = rgba[i + 1] - bg;
    const db = rgba[i + 2] - bb;
    return Math.sqrt(dr * dr + dg * dg + db * db) < 42;
  };

  for (let x = 0; x < width; x++) {
    queue[tail++] = x;
    queue[tail++] = (height - 1) * width + x;
  }
  for (let y = 1; y < height - 1; y++) {
    queue[tail++] = y * width;
    queue[tail++] = y * width + (width - 1);
  }

  mask.fill(255);
  while (head < tail) {
    const p = queue[head++];
    if (visited[p]) continue;
    visited[p] = 1;
    if (isBg(p)) {
      mask[p] = 0;
      const x = p % width;
      const y = (p - x) / width;
      if (x > 0 && !visited[p - 1]) queue[tail++] = p - 1;
      if (x < width - 1 && !visited[p + 1]) queue[tail++] = p + 1;
      if (y > 0 && !visited[p - width]) queue[tail++] = p - width;
      if (y < height - 1 && !visited[p + width]) queue[tail++] = p + width;
    }
  }
  return mask;
}

function classIdsToMask(
  classMap: Uint8Array,
  mapW: number,
  mapH: number,
  targetClasses: Set<number>,
  dstW: number,
  dstH: number
): { mask: Uint8Array; pixelCount: number } {
  const floatMap = new Float32Array(mapW * mapH);
  let count = 0;
  for (let i = 0; i < classMap.length; i++) {
    if (targetClasses.has(classMap[i])) {
      floatMap[i] = 1;
      count++;
    }
  }
  return { mask: resizeMaskBilinear(floatMap, mapW, mapH, dstW, dstH), pixelCount: count };
}

export async function engineSelfTest(): Promise<{ backend: string }> {
  const dummy = new Uint8ClampedArray(64 * 64 * 4).fill(180);
  await runU2NetP(dummy, 64, 64);
  await runMoveNet(dummy, 64, 64);
  await runSegFormer(dummy, 64, 64);
  return { backend: 'wasm' };
}

export async function engineExtractPerson(rgba: Uint8ClampedArray, width: number, height: number) {
  const [u2Mask, seg, pose] = await Promise.all([
    runU2NetP(rgba, width, height),
    runSegFormer(rgba, width, height),
    runMoveNet(rgba, width, height),
  ]);
  const allPerson = new Set<number>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  const { mask: segMask } = classIdsToMask(seg.classMap, seg.mapW, seg.mapH, allPerson, width, height);
  const combined = new Uint8Array(width * height);
  for (let i = 0; i < combined.length; i++) {
    combined[i] = Math.max(u2Mask[i], segMask[i]);
  }
  return { mask: combined, pose, backend: 'wasm' };
}

export async function engineExtractGarments(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mode: ExtractionMode
): Promise<{
  items: Array<{
    label: string;
    category: WardrobeCategory;
    subCategory: string;
    mask: Uint8Array;
    uncertain: boolean;
  }>;
  multiPersonWarning: boolean;
  backend: string;
}> {
  if (mode === 'flat') {
    const mask = runFlatBackgroundMask(rgba, width, height);
    return {
      items: [{ label: 'Ürün', category: 'Üst giyim', subCategory: '', mask, uncertain: true }],
      multiPersonWarning: false,
      backend: 'flat',
    };
  }
  if (mode === 'product') {
    const mask = await runU2NetP(rgba, width, height);
    return {
      items: [{ label: 'Ürün', category: 'Üst giyim', subCategory: '', mask, uncertain: true }],
      multiPersonWarning: false,
      backend: 'wasm',
    };
  }
  if (mode === 'person') {
    const res = await engineExtractPerson(rgba, width, height);
    return {
      items: [{ label: 'Model', category: 'Diğer', subCategory: '', mask: res.mask, uncertain: false }],
      multiPersonWarning: false,
      backend: 'wasm',
    };
  }
  let resolvedMode: 'auto' | 'product' | 'worn' = mode === 'worn' ? 'worn' : 'auto';
  if (resolvedMode === 'auto') {
    const pose = await runMoveNet(rgba, width, height);
    resolvedMode = pose.confidence >= 0.28 ? 'worn' : 'product';
  }

  if (resolvedMode === 'product') {
    const mask = await runU2NetP(rgba, width, height);
    return {
      items: [{ label: 'Ürün', category: 'Üst giyim', subCategory: '', mask, uncertain: true }],
      multiPersonWarning: false,
      backend: 'wasm',
    };
  }

  const seg = await runSegFormer(rgba, width, height);
  const totalSegPixels = seg.mapW * seg.mapH;
  const groups: Array<{
    classes: number[];
    category: WardrobeCategory;
    subCategory: string;
    label: string;
  }> = [
    { classes: [4], category: 'Üst giyim', subCategory: 'üst', label: 'Üst giyim' },
    { classes: [6], category: 'Alt giyim', subCategory: 'pantolon', label: 'Pantolon' },
    { classes: [5], category: 'Alt giyim', subCategory: 'etek', label: 'Etek' },
    { classes: [7], category: 'Elbise / Tulum', subCategory: 'elbise', label: 'Elbise' },
    { classes: [9, 10], category: 'Ayakkabı', subCategory: 'ayakkabı', label: 'Ayakkabı çifti' },
    { classes: [16], category: 'Çanta', subCategory: 'çanta', label: 'Çanta' },
    { classes: [1], category: 'Aksesuar', subCategory: 'şapka', label: 'Şapka' },
    { classes: [3], category: 'Aksesuar', subCategory: 'gözlük', label: 'Gözlük' },
    { classes: [8], category: 'Aksesuar', subCategory: 'kemer', label: 'Kemer' },
    { classes: [17], category: 'Aksesuar', subCategory: 'şal', label: 'Şal / Atkı' },
  ];

  const items: Array<{
    label: string;
    category: WardrobeCategory;
    subCategory: string;
    mask: Uint8Array;
    uncertain: boolean;
  }> = [];

  for (const g of groups) {
    const { mask, pixelCount } = classIdsToMask(seg.classMap, seg.mapW, seg.mapH, new Set(g.classes), width, height);
    if (pixelCount / totalSegPixels >= 0.008) {
      items.push({ label: g.label, category: g.category, subCategory: g.subCategory, mask, uncertain: false });
    }
  }

  if (items.length === 0) {
    const mask = await runU2NetP(rgba, width, height);
    items.push({ label: 'Ürün', category: 'Üst giyim', subCategory: '', mask, uncertain: true });
  }

  return { items, multiPersonWarning: false, backend: 'wasm' };
}
