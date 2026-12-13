import type {
  CabinMode,
  Garment,
  ModelProfile,
  OutfitLayer,
} from '../domain/types';

export interface MeshGridPoint {
  sx: number; // source texture x (px)
  sy: number; // source texture y (px)
  dx: number; // destination canvas x (px)
  dy: number; // destination canvas y (px)
}

const COLS = 9;
const ROWS = 17;

/**
 * 9x17 kontrol noktalı deformasyon ağı oluşturur.
 * Omuz/kalça eğimi, gövde merkez hattı, bel daralması, kalça genişliği
 * ve pantolonlarda iki bacak ayrımını izler.
 */
export function buildDeformedGrid(
  garment: Garment,
  layer: OutfitLayer,
  model: ModelProfile,
  imgW: number,
  imgH: number,
  stageW: number,
  stageH: number,
  mode: CabinMode
): MeshGridPoint[][] {
  const BASE_BOX_W = stageW * 0.45;
  const boxW = BASE_BOX_W * layer.scale * layer.scaleX;
  const boxH = BASE_BOX_W * (imgH / Math.max(1, imgW)) * layer.scale * layer.scaleY;

  const cx = layer.x * stageW;
  const cy = layer.y * stageH;
  const rad = (layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const lm = model.landmarks;
  const sil = model.silhouette;
  const shSlope = (lm.rightShoulder.y - lm.leftShoulder.y) / Math.max(0.05, lm.rightShoulder.x - lm.leftShoulder.x);
  const hipSlope = (lm.rightHip.y - lm.leftHip.y) / Math.max(0.05, lm.rightHip.x - lm.leftHip.x);

  const isTorsoGarment =
    mode === 'cabin' &&
    (garment.category === 'Üst giyim' ||
      garment.category === 'Dış giyim' ||
      garment.category === 'Elbise / Tulum' ||
      garment.category === 'Ev giyim');
  const isLowerGarment =
    mode === 'cabin' &&
    (garment.category === 'Alt giyim' || garment.category === 'Elbise / Tulum');

  const grid: MeshGridPoint[][] = [];

  for (let r = 0; r < ROWS; r++) {
    const v = r / (ROWS - 1);
    const row: MeshGridPoint[] = [];

    // Satır bazında siluet daralma/genişleme faktörü (aşırı bükülme korumalı 0.85..1.15)
    let widthMod = 1;
    let centerShiftX = 0;
    let tiltFactor = 0;

    if (isTorsoGarment) {
      // Üstte göğüs -> belde hafif daralma -> kalçada genişleme
      const waistPinch = Math.sin(v * Math.PI) * (1 - sil.waistWidth / Math.max(0.08, sil.chestWidth)) * 0.28;
      widthMod = Math.max(0.86, Math.min(1.12, 1 - waistPinch));
      tiltFactor = (1 - v) * Math.max(-0.18, Math.min(0.18, shSlope)) + v * Math.max(-0.18, Math.min(0.18, hipSlope));
    } else if (isLowerGarment) {
      // Kalçadan aşağı doğru bacak hattı merkezine hafif uyum
      const ankleX = (lm.leftAnkle.x + lm.rightAnkle.x) / 2;
      const hipX = (lm.leftHip.x + lm.rightHip.x) / 2;
      centerShiftX = v * (ankleX - hipX) * stageW * 0.5;
      tiltFactor = (1 - v) * Math.max(-0.15, Math.min(0.15, hipSlope));
    }

    for (let c = 0; c < COLS; c++) {
      const u = c / (COLS - 1);
      const localX = (u - 0.5) * boxW * widthMod;
      let localY = (v - 0.5) * boxH + localX * tiltFactor;

      // Pantolon bacak ayrımı: alt yarıda sol ve sağ paçayı ayrı bacak eksenlerine hafifçe yönlendir
      let legOffsetX = 0;
      if (isLowerGarment && garment.silhouette.hasLegSplit && v > 0.45) {
        const legT = (v - 0.45) / 0.55;
        const leftLegTarget = (lm.leftAnkle.x - lm.leftHip.x) * stageW * 0.45;
        const rightLegTarget = (lm.rightAnkle.x - lm.rightHip.x) * stageW * 0.45;
        if (u < 0.45) {
          legOffsetX = legT * leftLegTarget;
        } else if (u > 0.55) {
          legOffsetX = legT * rightLegTarget;
        }
      }

      const rx = localX * cosR - localY * sinR + cx + centerShiftX + legOffsetX;
      const ry = localX * sinR + localY * cosR + cy;

      row.push({
        sx: u * imgW,
        sy: v * imgH,
        dx: rx,
        dy: ry,
      });
    }
    grid.push(row);
  }

  return grid;
}

/**
 * Tek bir dokulu üçgeni affine dönüşümle çizer; ters üçgen veya dejenere üçgeni atlar.
 */
function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: ImageBitmap | HTMLImageElement | HTMLCanvasElement,
  p0: MeshGridPoint,
  p1: MeshGridPoint,
  p2: MeshGridPoint
) {
  const denom =
    p0.sx * (p1.sy - p2.sy) -
    p0.sy * (p1.sx - p2.sx) +
    (p1.sx * p2.sy - p2.sx * p1.sy);

  // Ters üçgen / dejenere alan koruması
  if (Math.abs(denom) < 1e-4) return;
  const dstArea =
    (p1.dx - p0.dx) * (p2.dy - p0.dy) - (p2.dx - p0.dx) * (p1.dy - p0.dy);
  if (dstArea * denom <= 0) return; // Ters dönmüş üçgeni çizme

  const m11 = (p0.dx * (p1.sy - p2.sy) + p1.dx * (p2.sy - p0.sy) + p2.dx * (p0.sy - p1.sy)) / denom;
  const m12 = (p0.dx * (p2.sx - p1.sx) + p1.dx * (p0.sx - p2.sx) + p2.dx * (p1.sx - p0.sx)) / denom;
  const m21 = (p0.dy * (p1.sy - p2.sy) + p1.dy * (p2.sy - p0.sy) + p2.dy * (p0.sy - p1.sy)) / denom;
  const m22 = (p0.dy * (p2.sx - p1.sx) + p1.dy * (p0.sx - p2.sx) + p2.dy * (p1.sx - p0.sx)) / denom;
  const dx =
    (p0.dx * (p1.sx * p2.sy - p2.sx * p1.sy) +
      p1.dx * (p2.sx * p0.sy - p0.sx * p2.sy) +
      p2.dx * (p0.sx * p1.sy - p1.sx * p0.sy)) /
    denom;
  const dy =
    (p0.dy * (p1.sx * p2.sy - p2.sx * p1.sy) +
      p1.dy * (p2.sx * p0.sy - p0.sx * p2.sy) +
      p2.dy * (p0.sx * p1.sy - p1.sx * p0.sy)) /
    denom;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.dx, p0.dy);
  ctx.lineTo(p1.dx, p1.dy);
  ctx.lineTo(p2.dx, p2.dy);
  ctx.closePath();
  ctx.clip();

  ctx.transform(m11, m21, m12, m22, dx, dy);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

export function drawDeformedGarment(
  ctx: CanvasRenderingContext2D,
  img: ImageBitmap | HTMLImageElement | HTMLCanvasElement,
  garment: Garment,
  layer: OutfitLayer,
  model: ModelProfile,
  stageW: number,
  stageH: number,
  mode: CabinMode
) {
  const imgW = img.width;
  const imgH = img.height;
  const grid = buildDeformedGrid(garment, layer, model, imgW, imgH, stageW, stageH, mode);

  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const p00 = grid[r][c];
      const p10 = grid[r][c + 1];
      const p01 = grid[r + 1][c];
      const p11 = grid[r + 1][c + 1];

      drawTexturedTriangle(ctx, img, p00, p10, p11);
      drawTexturedTriangle(ctx, img, p00, p11, p01);
    }
  }
}

export interface RenderedSceneAssets {
  modelImg: ImageBitmap | HTMLImageElement | null;
  garmentImgs: Map<string, ImageBitmap | HTMLImageElement>;
}

/**
 * Sahne, kaydedilmiş kombin ve dışa aktarılan PNG için TEK ortak render fonksiyonu.
 * Dışa aktarmada seçili çerçeve veya işaret noktası çizilmez.
 */
export function renderOutfitToCanvas(
  ctx: CanvasRenderingContext2D,
  stageW: number,
  stageH: number,
  mode: CabinMode,
  model: ModelProfile,
  layers: OutfitLayer[],
  garmentMap: Map<string, Garment>,
  assets: RenderedSceneAssets,
  options?: {
    selectedGarmentId?: string | null;
    forExport?: boolean;
    backgroundColor?: string;
  }
) {
  ctx.clearRect(0, 0, stageW, stageH);

  if (options?.backgroundColor) {
    ctx.fillStyle = options.backgroundColor;
    ctx.fillRect(0, 0, stageW, stageH);
  }

  // Kabin modunda model arka planda çizilir
  if (mode === 'cabin' && assets.modelImg) {
    const mImg = assets.modelImg;
    const scale = Math.min(stageW / mImg.width, stageH / mImg.height);
    const dw = mImg.width * scale;
    const dh = mImg.height * scale;
    const ox = (stageW - dw) / 2;
    const oy = (stageH - dh) / 2;
    ctx.drawImage(mImg, ox, oy, dw, dh);
  }

  // Katmanları zIndex sırasına göre çiz
  const sorted = [...layers].sort((a, b) => a.zIndex - b.zIndex);
  for (const layer of sorted) {
    const garment = garmentMap.get(layer.garmentId);
    const img = assets.garmentImgs.get(layer.garmentId);
    if (!garment || !img) continue;

    drawDeformedGarment(ctx, img, garment, layer, model, stageW, stageH, mode);

    if (!options?.forExport && options?.selectedGarmentId === layer.garmentId) {
      const boxW = stageW * 0.45 * layer.scale * layer.scaleX;
      const boxH = stageW * 0.45 * (img.height / Math.max(1, img.width)) * layer.scale * layer.scaleY;
      ctx.save();
      ctx.translate(layer.x * stageW, layer.y * stageH);
      ctx.rotate((layer.rotation * Math.PI) / 180);
      ctx.strokeStyle = '#65192F';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
      ctx.restore();
    }
  }
}
