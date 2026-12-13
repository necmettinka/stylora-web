import { describe, expect, it } from 'vitest';
import { DEFAULT_MANNEQUIN_PROFILE } from '../../src/domain/constants';
import { computeSilhouetteProfile, croppedToSourcePoint, sourceToCroppedPoint } from '../../src/cv/imageUtils';
import { applyLayerWithCategoryRules, computeAutoFitLayer } from '../../src/fit/autoFit';
import type { CropOffset, Garment } from '../../src/domain/types';

function makeShirtRgba(w: number, h: number, padRatio: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const padX = Math.round(w * padRatio);
  const padY = Math.round(h * padRatio);
  for (let y = padY; y < h - padY; y++) {
    for (let x = padX; x < w - padX; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = 200;
      rgba[i + 1] = 190;
      rgba[i + 2] = 180;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function makeGarmentFromSil(id: string, category: Garment['category'], subCategory: string, w: number, h: number, chestWidth: number): Garment {
  return {
    id,
    name: `${category} ${id}`,
    category,
    subCategory,
    color: 'Beyaz',
    season: 'Tümü',
    style: 'Ofis',
    pattern: 'Düz',
    favorite: false,
    status: 'wearable',
    isOriginalOnly: false,
    sourceBlobId: 's',
    cutoutBlobId: 'c',
    maskBlobId: 'm',
    thumbBlobId: 't',
    cropOffset: { left: 0, top: 0, width: w, height: h, sourceWidth: w, sourceHeight: h },
    silhouette: {
      rowWidths: new Array(17).fill(chestWidth),
      rowCenters: new Array(17).fill(0.5),
      medianBodyWidth: chestWidth,
      chestWidth,
      waistWidth: chestWidth,
      hipWidth: chestWidth,
      fillRatio: chestWidth,
      aspectRatio: w / h,
    },
    extractionMode: 'product',
    closetId: null,
    zoneId: null,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('Otomatik yerleşim, şeffaf pay bağımsızlığı ve koordinat dönüşümü (Kabul #3, #4, #7)', () => {
  it('Sıfır ve %30 şeffaf kenar paylı aynı gömlekte görünür gövde genişliği farkı %3’ü geçmez', () => {
    const w0 = 200, h0 = 260;
    const rgba0 = makeShirtRgba(w0, h0, 0);
    const sil0 = computeSilhouetteProfile(rgba0, w0, h0);
    const g0: Garment = {
      ...makeGarmentFromSil('g0', 'Üst giyim', 'gömlek', w0, h0, sil0.chestWidth),
      silhouette: sil0,
    };

    // %30 şeffaf kenar payı (her iki yandan %15 toplam %30)
    const w30 = Math.round(w0 / 0.7);
    const h30 = Math.round(h0 / 0.7);
    const rgba30 = makeShirtRgba(w30, h30, 0.15);
    const sil30 = computeSilhouetteProfile(rgba30, w30, h30);
    const g30: Garment = {
      ...makeGarmentFromSil('g30', 'Üst giyim', 'gömlek', w30, h30, sil30.chestWidth),
      silhouette: sil30,
    };

    const layer0 = computeAutoFitLayer(g0, DEFAULT_MANNEQUIN_PROFILE);
    const layer30 = computeAutoFitLayer(g30, DEFAULT_MANNEQUIN_PROFILE);

    const stageW = 540;
    const visibleWidth0 = stageW * 0.45 * layer0.scale * sil0.chestWidth;
    const visibleWidth30 = stageW * 0.45 * layer30.scale * sil30.chestWidth;
    const diffPct = Math.abs(visibleWidth0 - visibleWidth30) / visibleWidth0;

    expect(diffPct).toBeLessThan(0.03);
  });

  it('Normal üst ve düz pantolonda kumaş genişliği hedef siluetin %95–%125 aralığını örter', () => {
    const shirt = makeGarmentFromSil('s1', 'Üst giyim', 'gömlek', 300, 380, 0.85);
    const pants = makeGarmentFromSil('p1', 'Alt giyim', 'pantolon', 280, 620, 0.82);

    const lShirt = computeAutoFitLayer(shirt, DEFAULT_MANNEQUIN_PROFILE);
    const lPants = computeAutoFitLayer(pants, DEFAULT_MANNEQUIN_PROFILE);

    const chestCoverage = (0.45 * lShirt.scale * shirt.silhouette.chestWidth) / DEFAULT_MANNEQUIN_PROFILE.silhouette.chestWidth;
    const hipCoverage = (0.45 * lPants.scale * pants.silhouette.hipWidth) / DEFAULT_MANNEQUIN_PROFILE.silhouette.hipWidth;

    expect(chestCoverage).toBeGreaterThanOrEqual(0.95);
    expect(chestCoverage).toBeLessThanOrEqual(1.25);
    expect(hipCoverage).toBeGreaterThanOrEqual(0.95);
    expect(hipCoverage).toBeLessThanOrEqual(1.25);
  });

  it('Orijinal/fonsuz dönüşümü 10 kez tekrarlandığında kontrol noktası hatası 1 kaynak pikselini aşmaz', () => {
    const crop: CropOffset = {
      left: 145,
      top: 82,
      width: 540,
      height: 1080,
      sourceWidth: 1000,
      sourceHeight: 1500,
    };
    let pt = { x: 0.4123, y: 0.2789 };
    for (let i = 0; i < 10; i++) {
      const cropped = sourceToCroppedPoint(pt.x, pt.y, crop);
      pt = croppedToSourcePoint(cropped.x, cropped.y, crop);
    }
    const errPxX = Math.abs(pt.x - 0.4123) * crop.sourceWidth;
    const errPxY = Math.abs(pt.y - 0.2789) * crop.sourceHeight;
    expect(errPxX).toBeLessThan(1);
    expect(errPxY).toBeLessThan(1);
  });

  it('Elbise üst+alt ile çakışmaz ve ilgisiz katmanın elle yapılan ayarı korunur', () => {
    const shirt = makeGarmentFromSil('s1', 'Üst giyim', 'gömlek', 200, 260, 0.8);
    const bag = makeGarmentFromSil('b1', 'Çanta', 'çanta', 150, 150, 0.8);
    const dress = makeGarmentFromSil('d1', 'Elbise / Tulum', 'elbise', 240, 520, 0.8);
    const map = new Map([
      [shirt.id, shirt],
      [bag.id, bag],
      [dress.id, dress],
    ]);

    const initialLayers = [
      computeAutoFitLayer(shirt, DEFAULT_MANNEQUIN_PROFILE),
      { ...computeAutoFitLayer(bag, DEFAULT_MANNEQUIN_PROFILE), x: 0.81, scale: 1.35, manualAdjusted: true },
    ];

    const next = applyLayerWithCategoryRules(initialLayers, dress, map, DEFAULT_MANNEQUIN_PROFILE, 'cabin');
    expect(next.some((l) => l.garmentId === 's1')).toBe(false);
    expect(next.some((l) => l.garmentId === 'd1')).toBe(true);
    const preservedBag = next.find((l) => l.garmentId === 'b1');
    expect(preservedBag?.x).toBe(0.81);
    expect(preservedBag?.scale).toBe(1.35);
    expect(preservedBag?.manualAdjusted).toBe(true);
  });
});
