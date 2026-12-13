import type {
  ColorName,
  CropOffset,
  ModelSilhouette,
  PoseLandmarks,
  SilhouetteProfile,
  WardrobeCategory,
} from '../domain/types';

export function isHeicFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return (
    type === 'image/heic' ||
    type === 'image/heif' ||
    name.endsWith('.heic') ||
    name.endsWith('.heif')
  );
}

export async function decodeImageFile(file: File): Promise<{
  bitmap: ImageBitmap;
  width: number;
  height: number;
}> {
  if (file.size === 0) {
    throw new Error('Dosya boş veya okunamıyor.');
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    if (bitmap.width < 8 || bitmap.height < 8) {
      bitmap.close();
      throw new Error('Görsel boyutları çok küçük veya bozuk.');
    }
    return { bitmap, width: bitmap.width, height: bitmap.height };
  } catch (err) {
    if (isHeicFile(file)) {
      throw new Error(
        'HEIC/HEIF fotoğraf bu tarayıcıda açılamadı. iPhone Ayarlar › Kamera › Biçimler’den "En Uyumlu"yu seçin veya fotoğrafı JPEG/PNG’ye dönüştürün.'
      );
    }
    throw new Error(
      err instanceof Error ? `Görsel açılamadı: ${err.message}` : 'Bozuk veya desteklenmeyen görsel dosyası.'
    );
  }
}

/**
 * Uzun kenarı maxSide (~1600px) olacak şekilde EXIF yönü düzeltilmiş ve
 * konum/EXIF üstverisinden arındırılmış temiz kopya + küçük önizleme üretir.
 * Şeffaf görsellerin alfa kanalını korur.
 */
export async function prepareSourceAndThumb(
  file: File,
  maxSide = 1600,
  thumbMaxSide = 360
): Promise<{
  sourceBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  hasAlpha: boolean;
}> {
  const { bitmap, width, height } = await decodeImageFile(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const sw = Math.max(1, Math.round(width * scale));
    const sh = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, sw, sh);

    const imgData = ctx.getImageData(0, 0, sw, sh);
    const hasAlpha = detectMeaningfulTransparency(imgData.data, sw, sh);

    const sourceMime = hasAlpha ? 'image/png' : 'image/jpeg';
    const sourceBlob = await canvasToBlob(canvas, sourceMime, hasAlpha ? undefined : 0.9);

    // Küçük önizleme
    const tScale = Math.min(1, thumbMaxSide / Math.max(sw, sh));
    const tw = Math.max(1, Math.round(sw * tScale));
    const th = Math.max(1, Math.round(sh * tScale));
    const tCanvas = document.createElement('canvas');
    tCanvas.width = tw;
    tCanvas.height = th;
    const tCtx = tCanvas.getContext('2d')!;
    tCtx.drawImage(canvas, 0, 0, tw, th);
    const thumbBlob = await canvasToBlob(tCanvas, hasAlpha ? 'image/png' : 'image/webp', 0.82);

    return { sourceBlob, thumbBlob, width: sw, height: sh, hasAlpha };
  } finally {
    bitmap.close();
  }
}

export function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Görsel kodlanamadı.'))),
      mime,
      quality
    );
  });
}

export function detectMeaningfulTransparency(rgba: Uint8ClampedArray, width: number, height: number): boolean {
  let transparentCount = 0;
  let edgeTransparent = 0;
  const total = width * height;
  const step = Math.max(1, Math.floor(total / 4000));
  let sampled = 0;
  for (let i = 0; i < total; i += step) {
    sampled++;
    if (rgba[i * 4 + 3] < 220) transparentCount++;
  }
  // Kenar piksellerine bak
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 40))) {
    if (rgba[x * 4 + 3] < 128) edgeTransparent++;
    if (rgba[((height - 1) * width + x) * 4 + 3] < 128) edgeTransparent++;
  }
  return transparentCount / Math.max(1, sampled) > 0.04 || edgeTransparent > 10;
}

/**
 * Alfa maskesini temizler, 1px kenar yumuşatması uygular,
 * gereksiz şeffaf kenarlardan arındırıp kırpma ofsetlerini ve siluet profilini hesaplar.
 */
export function buildCutoutFromAlpha(
  sourceRgba: Uint8ClampedArray,
  alphaMask: Uint8Array,
  width: number,
  height: number,
  paddingPx = 4
): {
  croppedRgba: Uint8ClampedArray;
  cropOffset: CropOffset;
  silhouette: SilhouetteProfile;
  dominantColor: ColorName;
} {
  // 1. Eşikleme ve hafif kenar yumuşatma
  const cleanAlpha = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let a = alphaMask[idx];
      if (a < 28) a = 0;
      else if (a > 228) a = 255;
      cleanAlpha[idx] = a;
      if (a >= 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Boş maske koruması
  if (maxX < minX || maxY < minY) {
    minX = 0;
    minY = 0;
    maxX = width - 1;
    maxY = height - 1;
    cleanAlpha.fill(255);
  }

  const cLeft = Math.max(0, minX - paddingPx);
  const cTop = Math.max(0, minY - paddingPx);
  const cRight = Math.min(width - 1, maxX + paddingPx);
  const cBottom = Math.min(height - 1, maxY + paddingPx);
  const cWidth = Math.max(1, cRight - cLeft + 1);
  const cHeight = Math.max(1, cBottom - cTop + 1);

  const croppedRgba = new Uint8ClampedArray(cWidth * cHeight * 4);
  for (let y = 0; y < cHeight; y++) {
    const sy = cTop + y;
    for (let x = 0; x < cWidth; x++) {
      const sx = cLeft + x;
      const srcIdx = (sy * width + sx) * 4;
      const dstIdx = (y * cWidth + x) * 4;
      const a = cleanAlpha[sy * width + sx];
      croppedRgba[dstIdx] = sourceRgba[srcIdx];
      croppedRgba[dstIdx + 1] = sourceRgba[srcIdx + 1];
      croppedRgba[dstIdx + 2] = sourceRgba[srcIdx + 2];
      croppedRgba[dstIdx + 3] = a;
    }
  }

  const cropOffset: CropOffset = {
    left: cLeft,
    top: cTop,
    width: cWidth,
    height: cHeight,
    sourceWidth: width,
    sourceHeight: height,
  };

  const silhouette = computeSilhouetteProfile(croppedRgba, cWidth, cHeight);
  const dominantColor = detectDominantColor(croppedRgba, cWidth, cHeight);

  return { croppedRgba, cropOffset, silhouette, dominantColor };
}

/**
 * En az 17 yatay kesitte dolu kumaş genişliğini ölçer.
 * Kol veya ayrık uçların gövde genişliğini şişirmesini önlemek için
 * her kesitte merkezî/en geniş kesintisiz dolu kumaş segmentini de dikkate alır.
 */
export function computeSilhouetteProfile(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  slices = 17
): SilhouetteProfile {
  const rowWidths: number[] = [];
  const rowCenters: number[] = [];
  let opaquePixels = 0;
  const totalPixels = width * height;

  // Dolu piksel oranı
  const step = Math.max(1, Math.floor(totalPixels / 8000));
  let sampled = 0;
  for (let i = 0; i < totalPixels; i += step) {
    sampled++;
    if (rgba[i * 4 + 3] >= 64) opaquePixels++;
  }

  let legSplitSlices = 0;
  let firstLegSplitSlice = -1;

  for (let s = 0; s < slices; s++) {
    const y = Math.min(height - 1, Math.max(0, Math.round(((s + 0.5) / slices) * height)));
    const segments: Array<{ start: number; end: number; len: number }> = [];
    let inSeg = false;
    let start = 0;

    for (let x = 0; x < width; x++) {
      const a = rgba[(y * width + x) * 4 + 3];
      if (a >= 64 && !inSeg) {
        inSeg = true;
        start = x;
      } else if (a < 64 && inSeg) {
        inSeg = false;
        if (x - start >= Math.max(2, width * 0.02)) {
          segments.push({ start, end: x - 1, len: x - start });
        }
      }
    }
    if (inSeg && width - start >= Math.max(2, width * 0.02)) {
      segments.push({ start, end: width - 1, len: width - start });
    }

    if (segments.length === 0) {
      rowWidths.push(0);
      rowCenters.push(0.5);
      continue;
    }

    // Alt yarıda iki ayrı bacak/paça segmenti varsa kaydet
    if (s >= Math.floor(slices * 0.45) && segments.length >= 2) {
      const sortedByLen = [...segments].sort((a, b) => b.len - a.len);
      if (sortedByLen[1].len >= width * 0.08) {
        legSplitSlices++;
        if (firstLegSplitSlice === -1) firstLegSplitSlice = s / slices;
      }
    }

    // Gövde segmenti: merkeze yakın ve en uzun ana segment (kollar genelde ince dış segmenttir)
    // Üst yarıda 3 segment varsa (sol kol, gövde, sağ kol) ortadakini al
    let mainSeg = segments[0];
    if (segments.length >= 3 && s < Math.floor(slices * 0.65)) {
      mainSeg = segments[Math.floor(segments.length / 2)];
    } else if (segments.length === 1) {
      mainSeg = segments[0];
    } else {
      // Birden fazla segment varsa tüm kapsama genişliği (örn. iki paça toplamı)
      const totalSpan = segments[segments.length - 1].end - segments[0].start + 1;
      const sumLen = segments.reduce((acc, seg) => acc + seg.len, 0);
      // Eğer aradaki boşluk çok büyük değilse (paça arası), toplam dolu genişliği kullan
      mainSeg = {
        start: segments[0].start,
        end: segments[segments.length - 1].end,
        len: totalSpan > sumLen * 1.45 ? sumLen : totalSpan,
      };
    }

    rowWidths.push(Number((mainSeg.len / width).toFixed(4)));
    rowCenters.push(Number((((mainSeg.start + mainSeg.end) / 2) / width).toFixed(4)));
  }

  const nonZero = rowWidths.filter((w) => w > 0.05).sort((a, b) => a - b);
  const medianBodyWidth = nonZero.length > 0 ? nonZero[Math.floor(nonZero.length / 2)] : 0.6;
  const chestSlices = rowWidths.slice(2, 6).filter((w) => w > 0);
  const waistSlices = rowWidths.slice(7, 10).filter((w) => w > 0);
  const hipSlices = rowWidths.slice(11, 15).filter((w) => w > 0);

  const avg = (arr: number[], fallback: number) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : fallback;

  return {
    rowWidths,
    rowCenters,
    medianBodyWidth,
    chestWidth: avg(chestSlices, medianBodyWidth),
    waistWidth: avg(waistSlices, medianBodyWidth),
    hipWidth: avg(hipSlices, medianBodyWidth),
    fillRatio: Number((opaquePixels / Math.max(1, sampled)).toFixed(3)),
    aspectRatio: Number((width / Math.max(1, height)).toFixed(3)),
    hasLegSplit: legSplitSlices >= 2,
    legSplitStartRatio: firstLegSplitSlice >= 0 ? Number(firstLegSplitSlice.toFixed(2)) : undefined,
  };
}

/**
 * Maske üzerindeki model siluet genişliklerini ölçer (kol taşmalarını dışlayarak).
 */
export function computeModelSilhouetteFromMask(
  alphaMask: Uint8Array,
  width: number,
  height: number,
  landmarks?: PoseLandmarks
): ModelSilhouette {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 3] = alphaMask[i];
  }
  const prof = computeSilhouetteProfile(rgba, width, height, 17);

  // Eğer eklem noktaları varsa omuz-kalça aralığındaki kesitlerden daha hassas ölç
  let shoulderOuterWidth = prof.rowWidths[3] || 0.28;
  let chestWidth = prof.chestWidth;
  let waistWidth = prof.waistWidth;
  let hipWidth = prof.hipWidth;
  let torsoCenterX = 0.5;

  if (landmarks) {
    const shY = Math.round(((landmarks.leftShoulder.y + landmarks.rightShoulder.y) / 2) * height);
    const hipY = Math.round(((landmarks.leftHip.y + landmarks.rightHip.y) / 2) * height);
    const chestY = Math.round(shY + (hipY - shY) * 0.25);
    const waistY = Math.round(shY + (hipY - shY) * 0.6);
    torsoCenterX = (landmarks.leftShoulder.x + landmarks.rightShoulder.x + landmarks.leftHip.x + landmarks.rightHip.x) / 4;

    const measureTorsoAtY = (targetY: number, fallback: number): number => {
      const y = Math.min(height - 1, Math.max(0, targetY));
      const cx = Math.round(torsoCenterX * width);
      // Merkezden sola ve sağa kesintisiz dolu bölgeyi yürü (kollar ayrıysa dur!)
      let left = cx;
      let right = cx;
      // Eğer merkez boşsa en yakın dolu pikseli ara
      if (alphaMask[y * width + cx] < 64) {
        return fallback;
      }
      while (left > 0 && alphaMask[y * width + (left - 1)] >= 64) left--;
      while (right < width - 1 && alphaMask[y * width + (right + 1)] >= 64) right++;
      const measured = (right - left + 1) / width;
      // Makul insan gövde oranı sınırı: eklem aralığının 1.05x..1.85x arası
      const jointDist = Math.abs(landmarks.rightShoulder.x - landmarks.leftShoulder.x);
      if (jointDist > 0.05) {
        return Math.min(Math.max(measured, jointDist * 1.05), jointDist * 1.9);
      }
      return measured > 0.08 ? measured : fallback;
    };

    shoulderOuterWidth = measureTorsoAtY(shY, shoulderOuterWidth);
    chestWidth = measureTorsoAtY(chestY, chestWidth);
    waistWidth = measureTorsoAtY(waistY, waistWidth);
    hipWidth = measureTorsoAtY(hipY, hipWidth);
  }

  return {
    shoulderOuterWidth,
    chestWidth,
    waistWidth,
    hipWidth,
    torsoCenterX,
    rowWidths: prof.rowWidths,
    rowCenters: prof.rowCenters,
    fromMask: true,
  };
}

export function detectDominantColor(rgba: Uint8ClampedArray, width: number, height: number): ColorName {
  const counts: Partial<Record<ColorName, number>> = {};
  const total = width * height;
  const step = Math.max(1, Math.floor(total / 2500));

  for (let i = 0; i < total; i += step) {
    const idx = i * 4;
    if (rgba[idx + 3] < 128) continue;
    const c = classifyRgbColor(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
    counts[c] = (counts[c] ?? 0) + 1;
  }

  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return 'Siyah';
  const sum = entries.reduce((acc, [, v]) => acc + v, 0);
  // Eğer en baskın iki renk %35 altındaysa ve birbirinden farklıysa Çok renkli
  if (entries.length >= 3 && entries[0][1] / sum < 0.34 && entries[1][1] / sum > 0.2) {
    return 'Çok renkli';
  }
  return entries[0][0] as ColorName;
}

export function classifyRgbColor(r: number, g: number, b: number): ColorName {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }

  if (l < 0.16) return 'Siyah';
  if (l > 0.86 && s < 0.18) return 'Beyaz';
  if (s < 0.13) {
    return l > 0.65 ? 'Bej' : 'Gri';
  }
  if (h >= 20 && h < 48) {
    if (l > 0.64 && s < 0.55) return 'Bej';
    if (l < 0.42) return 'Kahverengi';
    return 'Turuncu';
  }
  if (h >= 48 && h < 70) return 'Sarı';
  if (h >= 70 && h < 165) return 'Yeşil';
  if (h >= 165 && h < 250) {
    if (l < 0.32) return 'Lacivert';
    return 'Mavi';
  }
  if (h >= 250 && h < 310) return 'Mor';
  if (h >= 310 && h < 342) return 'Pembe';
  return l > 0.62 ? 'Pembe' : 'Kırmızı';
}

export function suggestGarmentName(
  color: ColorName,
  category: WardrobeCategory,
  subCategory: string
): string {
  const noun = subCategory.trim()
    ? subCategory.trim().charAt(0).toLocaleUpperCase('tr-TR') + subCategory.trim().slice(1)
    : category === 'Üst giyim'
    ? 'Üst'
    : category === 'Alt giyim'
    ? 'Alt'
    : category === 'Elbise / Tulum'
    ? 'Elbise'
    : category;
  return `${color} ${noun}`;
}

/**
 * Kırpılmış görseldeki normalize noktayı kaynak fotoğraf koordinatına çevirir.
 */
export function croppedToSourcePoint(
  normX: number,
  normY: number,
  crop: CropOffset
): { x: number; y: number } {
  const sx = (crop.left + normX * crop.width) / crop.sourceWidth;
  const sy = (crop.top + normY * crop.height) / crop.sourceHeight;
  return { x: sx, y: sy };
}

/**
 * Kaynak fotoğraf koordinatını kırpılmış görünüm koordinatına çevirir:
 * x = (kaynakX * kaynakGenişlik - kırpmaSol) / kırpmaGenişlik
 */
export function sourceToCroppedPoint(
  srcNormX: number,
  srcNormY: number,
  crop: CropOffset
): { x: number; y: number } {
  const x = (srcNormX * crop.sourceWidth - crop.left) / Math.max(1, crop.width);
  const y = (srcNormY * crop.sourceHeight - crop.top) / Math.max(1, crop.height);
  return { x, y };
}
