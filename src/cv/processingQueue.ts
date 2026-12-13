import { db, saveMediaBlob } from '../db/database';
import type { ExtractionMode, Garment, ProcessingQueueItem } from '../domain/types';
import { cvClient } from './cvClient';
import {
  buildCutoutFromAlpha,
  canvasToBlob,
  computeSilhouetteProfile,
  detectDominantColor,
  prepareSourceAndThumb,
  suggestGarmentName,
} from './imageUtils';

export interface QueueProgressSummary {
  running: boolean;
  paused: boolean;
  total: number;
  completed: number;
  extractedCount: number;
  originalCount: number;
  failedCount: number;
  currentFileName: string;
  currentStage: string;
}

export interface MultiItemCandidate {
  id: string;
  label: string;
  category: Garment['category'];
  subCategory: string;
  color: Garment['color'];
  cutoutBlob: Blob;
  maskBlob: Blob;
  thumbBlob: Blob;
  cropOffset: Garment['cropOffset'];
  silhouette: Garment['silhouette'];
  uncertain: boolean;
}

export async function blobToRgba(blob: Blob): Promise<{
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    const data = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    return { rgba: data, width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}

export async function rgbaToPngBlob(rgba: Uint8ClampedArray, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);
  return canvasToBlob(canvas, 'image/png');
}

export async function makeThumbBlobFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maxSide = 360
): Promise<Blob> {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const tw = Math.max(1, Math.round(width * scale));
  const th = Math.max(1, Math.round(height * scale));
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  srcCanvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = tw;
  dstCanvas.height = th;
  dstCanvas.getContext('2d')!.drawImage(srcCanvas, 0, 0, tw, th);
  return canvasToBlob(dstCanvas, 'image/png');
}

export async function maskToPngBlob(mask: Uint8Array, width: number, height: number): Promise<Blob> {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < mask.length; i++) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 255;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = mask[i];
  }
  return rgbaToPngBlob(rgba, width, height);
}

/**
 * Seçilen dosyaları (en fazla 20) önce kaynak kopya olarak IndexedDB'ye kaydeder.
 * Bozuk dosya diğerlerini engellemez; hata listesi döner.
 */
export async function stageFilesToQueue(
  files: File[],
  mode: ExtractionMode
): Promise<{
  queued: ProcessingQueueItem[];
  rejected: Array<{ fileName: string; reason: string }>;
}> {
  const capped = files.slice(0, 20);
  const queued: ProcessingQueueItem[] = [];
  const rejected: Array<{ fileName: string; reason: string }> = [];

  for (const file of capped) {
    try {
      const { sourceBlob, thumbBlob } = await prepareSourceAndThumb(file, 1600, 360);
      const sourceBlobId = await saveMediaBlob(sourceBlob);
      const thumbBlobId = await saveMediaBlob(thumbBlob);

      const item: ProcessingQueueItem = {
        id: `q_${crypto.randomUUID()}`,
        fileName: file.name,
        sourceBlobId,
        thumbBlobId,
        mode,
        status: 'pending',
        stage: 'Kaynak kaydedildi, sıraya alındı',
        createdGarmentIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await db.processingQueue.put(item);
      queued.push(item);
    } catch (err) {
      rejected.push({
        fileName: file.name,
        reason: err instanceof Error ? err.message : 'Dosya okunamadı',
      });
    }
  }
  return { queued, rejected };
}

/**
 * Tek bir kaynak fotoğrafı ayıklar ve aday parçaları üretir (kırpılmış şeffaf PNG + profil).
 */
export async function extractCandidatesFromSource(
  sourceBlob: Blob,
  mode: ExtractionMode
): Promise<MultiItemCandidate[]> {
  const { rgba, width, height } = await blobToRgba(sourceBlob);

  // Eğer zaten şeffaf PNG ise ve mod auto/product ise doğrudan alfa kanalını koru
  let hasAlpha = false;
  let alphaSum = 0;
  const step = Math.max(1, Math.floor((width * height) / 2000));
  let sampled = 0;
  for (let i = 0; i < width * height; i += step) {
    sampled++;
    if (rgba[i * 4 + 3] < 220) alphaSum++;
  }
  if (alphaSum / Math.max(1, sampled) > 0.04) hasAlpha = true;

  if (hasAlpha && (mode === 'auto' || mode === 'product')) {
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
    const { croppedRgba, cropOffset, silhouette, dominantColor } = buildCutoutFromAlpha(rgba, alpha, width, height);
    const cutoutBlob = await rgbaToPngBlob(croppedRgba, cropOffset.width, cropOffset.height);
    const maskBlob = await maskToPngBlob(alpha, width, height);
    const thumbBlob = await makeThumbBlobFromRgba(croppedRgba, cropOffset.width, cropOffset.height);
    return [
      {
        id: crypto.randomUUID(),
        label: suggestGarmentName(dominantColor, 'Üst giyim', ''),
        category: 'Üst giyim',
        subCategory: '',
        color: dominantColor,
        cutoutBlob,
        maskBlob,
        thumbBlob,
        cropOffset,
        silhouette,
        uncertain: true,
      },
    ];
  }

  const { items } = await cvClient.extractGarments(rgba, width, height, mode);
  const candidates: MultiItemCandidate[] = [];

  for (const item of items) {
    const { croppedRgba, cropOffset, silhouette, dominantColor } = buildCutoutFromAlpha(
      rgba,
      item.mask,
      width,
      height
    );
    const cutoutBlob = await rgbaToPngBlob(croppedRgba, cropOffset.width, cropOffset.height);
    const maskBlob = await maskToPngBlob(item.mask, width, height);
    const thumbBlob = await makeThumbBlobFromRgba(croppedRgba, cropOffset.width, cropOffset.height);

    candidates.push({
      id: crypto.randomUUID(),
      label: suggestGarmentName(dominantColor, item.category, item.subCategory),
      category: item.category,
      subCategory: item.subCategory,
      color: dominantColor,
      cutoutBlob,
      maskBlob,
      thumbBlob,
      cropOffset,
      silhouette,
      uncertain: item.uncertain,
    });
  }

  return candidates;
}

export async function saveCandidateAsGarment(
  candidate: MultiItemCandidate,
  sourceBlobId: string,
  extractionMode: ExtractionMode
): Promise<Garment> {
  const cutoutBlobId = await saveMediaBlob(candidate.cutoutBlob);
  const maskBlobId = await saveMediaBlob(candidate.maskBlob);
  const thumbBlobId = await saveMediaBlob(candidate.thumbBlob);
  const now = Date.now();
  const garment: Garment = {
    id: `g_${crypto.randomUUID()}`,
    name: candidate.label,
    category: candidate.category,
    categoryUncertain: candidate.uncertain,
    subCategory: candidate.subCategory,
    color: candidate.color,
    season: 'Tümü',
    style: 'Günlük',
    pattern: 'Düz',
    favorite: false,
    status: 'wearable',
    isOriginalOnly: false,
    sourceBlobId,
    cutoutBlobId,
    maskBlobId,
    thumbBlobId,
    cropOffset: candidate.cropOffset,
    silhouette: candidate.silhouette,
    extractionMode,
    closetId: null,
    zoneId: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.garments.put(garment);
  return garment;
}

export async function saveQueueItemAsOriginalGarment(qItem: ProcessingQueueItem): Promise<Garment> {
  const sourceRec = await db.mediaBlobs.get(qItem.sourceBlobId);
  if (!sourceRec) throw new Error('Kaynak görsel bulunamadı.');
  const { rgba, width, height } = await blobToRgba(sourceRec.blob);
  const silhouette = computeSilhouetteProfile(rgba, width, height);
  const dominantColor = detectDominantColor(rgba, width, height);
  const now = Date.now();
  const garment: Garment = {
    id: `g_${crypto.randomUUID()}`,
    name: suggestGarmentName(dominantColor, 'Üst giyim', ''),
    category: 'Üst giyim',
    categoryUncertain: true,
    subCategory: '',
    color: dominantColor,
    season: 'Tümü',
    style: 'Günlük',
    pattern: 'Düz',
    favorite: false,
    status: 'wearable',
    isOriginalOnly: true,
    sourceBlobId: qItem.sourceBlobId,
    cutoutBlobId: null,
    maskBlobId: null,
    thumbBlobId: qItem.thumbBlobId,
    cropOffset: {
      left: 0,
      top: 0,
      width,
      height,
      sourceWidth: width,
      sourceHeight: height,
    },
    silhouette,
    extractionMode: 'original',
    closetId: null,
    zoneId: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.garments.put(garment);
  return garment;
}
