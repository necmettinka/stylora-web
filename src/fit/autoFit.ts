import type {
  CabinMode,
  Garment,
  ModelProfile,
  OutfitLayer,
  WardrobeCategory,
} from '../domain/types';

/**
 * Alt kategori metnini normalize ederek kesim ipuçlarını çıkarır.
 */
function parseSubCategoryHints(garment: Garment) {
  const sub = `${garment.subCategory} ${garment.name}`.toLocaleLowerCase('tr-TR');
  return {
    isCrop: sub.includes('crop') || sub.includes('kısa üst') || sub.includes('bustiyer'),
    isShorts: sub.includes('şort') || sub.includes('sort') || sub.includes('bermuda'),
    isMiniSkirt: sub.includes('mini etek') || sub.includes('kısa etek'),
    isLongSkirt: sub.includes('uzun etek') || sub.includes('maksi etek') || sub.includes('midi etek'),
    isLongDress: sub.includes('uzun elbise') || sub.includes('maksi elbise') || sub.includes('abiye'),
    isJumpsuit: sub.includes('tulum'),
    isBelt: sub.includes('kemer'),
    isGlasses: sub.includes('gözlük') || sub.includes('gozluk'),
    isHat: sub.includes('şapka') || sub.includes('sapka') || sub.includes('bere'),
    isScarf: sub.includes('şal') || sub.includes('sal') || sub.includes('atkı') || sub.includes('atki') || sub.includes('fular'),
    isNecklace: sub.includes('kolye'),
  };
}

export function getDefaultZIndex(category: WardrobeCategory): number {
  switch (category) {
    case 'Ayakkabı':
      return 10;
    case 'Alt giyim':
      return 20;
    case 'Elbise / Tulum':
      return 25;
    case 'Ev giyim':
      return 25;
    case 'Üst giyim':
      return 30;
    case 'Dış giyim':
      return 40;
    case 'Çanta':
      return 50;
    case 'Takı':
      return 60;
    case 'Aksesuar':
      return 65;
    default:
      return 35;
  }
}

/**
 * Modelin gerçek siluet ölçülerini ve eklem noktalarını kullanarak
 * kıyafet için piksel/oran tabanlı başlangıç yerleşimini hesaplar.
 * Şeffaf kenar payı olsa dahi dolu kumaş genişliğini hedef siluet genişliğine oranlar.
 */
export function computeAutoFitLayer(
  garment: Garment,
  model: ModelProfile,
  existingLayers: OutfitLayer[] = [],
  existingZIndex?: number
): OutfitLayer {
  const lm = model.landmarks;
  const sil = model.silhouette;
  const hints = parseSubCategoryHints(garment);

  const shY = (lm.leftShoulder.y + lm.rightShoulder.y) / 2;
  const shX = (lm.leftShoulder.x + lm.rightShoulder.x) / 2;
  const hipY = (lm.leftHip.y + lm.rightHip.y) / 2;
  const hipX = (lm.leftHip.x + lm.rightHip.x) / 2;
  const ankleY = (lm.leftAnkle.y + lm.rightAnkle.y) / 2;
  const ankleX = (lm.leftAnkle.x + lm.rightAnkle.x) / 2;
  const torsoH = Math.max(0.18, hipY - shY);
  const legH = Math.max(0.2, ankleY - hipY);
  const waistY = shY + torsoH * 0.62;

  // Görselin kendi en-boy oranı (kırpılmış alan)
  const gWidth = Math.max(1, garment.cropOffset.width);
  const gHeight = Math.max(1, garment.cropOffset.height);
  const gAspect = gWidth / gHeight;

  // Dolu kumaş genişliği oranı (şeffaf kenarlar hariç)
  const fabricChestRatio = Math.max(0.25, garment.silhouette.chestWidth || garment.silhouette.medianBodyWidth || 0.7);
  const fabricHipRatio = Math.max(0.25, garment.silhouette.hipWidth || garment.silhouette.medianBodyWidth || 0.7);

  // Temel manken sahnesinde bir katmanın baseWidth'i 0.45 * stageWidth kabul edilir (scale = 1.0 iken)
  // Bu sayede scale = targetBoxWidth / BASE_BOX_RATIO olur.
  const BASE_BOX_RATIO = 0.45;
  const STAGE_ASPECT = model.width / Math.max(1, model.height); // örn 832/1248 = 0.667

  let targetX = sil.torsoCenterX || shX;
  let targetY = (shY + hipY) / 2;
  let targetBoxWidth = sil.chestWidth * 1.05;
  let targetBoxHeight = torsoH * 1.08;
  let rotation = 0;

  const shoulderAngleDeg =
    (Math.atan2(lm.rightShoulder.y - lm.leftShoulder.y, lm.rightShoulder.x - lm.leftShoulder.x) * 180) / Math.PI;
  const clampedShoulderDeg = Math.round(Math.max(-15, Math.min(15, shoulderAngleDeg)) / 5) * 5;

  switch (garment.category) {
    case 'Üst giyim': {
      const ease = 1.05;
      const targetBodyW = sil.chestWidth * ease;
      // Görünür kumaş genişliği targetBodyW olacak şekilde toplam kutu genişliği:
      targetBoxWidth = targetBodyW / fabricChestRatio;
      const topY = shY - 0.015;
      const bottomY = hints.isCrop ? shY + torsoH * 0.68 : hipY + torsoH * 0.14;
      targetBoxHeight = Math.max(0.12, bottomY - topY);
      targetY = (topY + bottomY) / 2;
      targetX = (shX + hipX) / 2;
      rotation = clampedShoulderDeg;
      break;
    }

    case 'Dış giyim': {
      const ease = 1.13;
      const targetBodyW = Math.max(sil.shoulderOuterWidth, sil.chestWidth) * ease;
      targetBoxWidth = targetBodyW / fabricChestRatio;
      const topY = shY - 0.02;
      const bottomY = hipY + torsoH * 0.35;
      targetBoxHeight = bottomY - topY;
      targetY = (topY + bottomY) / 2;
      targetX = (shX + hipX) / 2;
      rotation = clampedShoulderDeg;
      break;
    }

    case 'Alt giyim': {
      const ease = 1.05;
      const targetBodyW = sil.hipWidth * ease;
      targetBoxWidth = targetBodyW / fabricHipRatio;
      const topY = waistY - 0.01;
      let bottomY = ankleY - 0.01;

      const kneesReliable =
        (lm.leftKnee?.score ?? 0) >= 0.3 &&
        (lm.rightKnee?.score ?? 0) >= 0.3 &&
        lm.leftKnee &&
        lm.rightKnee;

      if (hints.isShorts && kneesReliable) {
        const kneeY = (lm.leftKnee!.y + lm.rightKnee!.y) / 2;
        bottomY = Math.max(hipY + 0.08, kneeY - 0.04);
      } else if (hints.isMiniSkirt) {
        bottomY = hipY + legH * 0.34;
      } else if (hints.isLongSkirt) {
        bottomY = ankleY - 0.02;
      } else if (garment.subCategory.toLocaleLowerCase('tr-TR').includes('etek')) {
        bottomY = hipY + legH * 0.56;
      }

      targetBoxHeight = Math.max(0.14, bottomY - topY);
      targetY = (topY + bottomY) / 2;
      targetX = (hipX + ankleX) / 2;
      break;
    }

    case 'Elbise / Tulum':
    case 'Ev giyim': {
      const ease = 1.05;
      const targetBodyW = sil.chestWidth * ease;
      targetBoxWidth = targetBodyW / fabricChestRatio;
      const topY = shY - 0.015;
      let bottomY = hipY + legH * 0.55;
      if (hints.isLongDress || hints.isJumpsuit) {
        bottomY = ankleY - 0.015;
      }
      targetBoxHeight = bottomY - topY;
      targetY = (topY + bottomY) / 2;
      targetX = (shX + hipX) / 2;
      rotation = clampedShoulderDeg;
      break;
    }

    case 'Ayakkabı': {
      const ankleSpread = Math.abs(lm.rightAnkle.x - lm.leftAnkle.x);
      targetBoxWidth = Math.max(0.16, ankleSpread * 1.9);
      targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
      targetX = ankleX;
      targetY = Math.min(0.95, ankleY + 0.035);
      break;
    }

    case 'Çanta': {
      targetBoxWidth = sil.hipWidth * 0.58;
      targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
      // Sağ kalça yanına yerleştir
      const rightHandX = lm.rightWrist?.x ?? lm.rightHip.x + sil.hipWidth * 0.72;
      targetX = Math.min(0.86, Math.max(lm.rightHip.x + 0.09, rightHandX));
      targetY = hipY + 0.06;
      break;
    }

    case 'Takı': {
      targetBoxWidth = hints.isNecklace ? sil.chestWidth * 0.52 : sil.chestWidth * 0.35;
      targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
      targetX = shX;
      targetY = shY - 0.01;
      break;
    }

    case 'Aksesuar': {
      if (hints.isBelt) {
        targetBoxWidth = (sil.waistWidth * 1.06) / fabricChestRatio;
        targetBoxHeight = Math.max(0.04, targetBoxWidth * (STAGE_ASPECT / gAspect));
        targetX = hipX;
        targetY = waistY;
      } else if (hints.isGlasses) {
        targetBoxWidth = sil.chestWidth * 0.42;
        targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
        targetX = lm.nose?.x ?? shX;
        targetY = (lm.nose?.y ?? shY - 0.09) - 0.015;
      } else if (hints.isHat) {
        targetBoxWidth = sil.chestWidth * 0.58;
        targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
        targetX = lm.nose?.x ?? shX;
        targetY = Math.max(0.05, (lm.nose?.y ?? shY - 0.10) - 0.06);
      } else if (hints.isScarf) {
        targetBoxWidth = sil.chestWidth * 0.68;
        targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
        targetX = shX;
        targetY = shY - 0.01;
      } else {
        targetBoxWidth = sil.chestWidth * 0.45;
        targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
        targetX = shX + 0.14;
        targetY = hipY;
      }
      break;
    }

    default: {
      targetBoxWidth = sil.chestWidth * 0.85;
      targetBoxHeight = targetBoxWidth * (STAGE_ASPECT / gAspect);
      targetX = shX;
      targetY = (shY + hipY) / 2;
      break;
    }
  }

  // Natural box height at scale=1, scaleY=1 given BASE_BOX_RATIO
  const naturalBoxHAtScale1 = BASE_BOX_RATIO * (STAGE_ASPECT / gAspect);
  const rawScale = targetBoxWidth / BASE_BOX_RATIO;
  const clampedScale = Math.max(0.25, Math.min(2.8, Number(rawScale.toFixed(2))));

  const desiredScaleY = targetBoxHeight / Math.max(0.02, naturalBoxHAtScale1 * clampedScale);
  const clampedScaleY = Math.max(0.4, Math.min(2.2, Number(desiredScaleY.toFixed(2))));

  const zIndex = existingZIndex ?? getDefaultZIndex(garment.category) + (existingLayers.length % 5);

  return {
    garmentId: garment.id,
    zIndex,
    x: Number(targetX.toFixed(4)),
    y: Number(targetY.toFixed(4)),
    scale: clampedScale,
    scaleX: 1,
    scaleY: clampedScaleY,
    rotation,
    manualAdjusted: false,
  };
}

/**
 * Yeni bir parça kabine eklendiğinde kategori çakışma kurallarını uygular:
 * - Aynı ana kategoride yeni seçim eskisinin yerini alır (Takı & Aksesuar hariç: birden fazla takı/aksesuar desteklenir).
 * - Elbise / Tulum veya tek parça Ev giyimi, Üst giyim ve Alt giyim ile çakışmaz (birini seçince diğeri çıkar).
 * - İlgisiz katmanların elle yapılan ayarları (manualAdjusted) korunur!
 */
export function applyLayerWithCategoryRules(
  currentLayers: OutfitLayer[],
  newGarment: Garment,
  garmentMap: Map<string, Garment>,
  model: ModelProfile,
  mode: CabinMode
): OutfitLayer[] {
  const multiAllowed = newGarment.category === 'Takı' || newGarment.category === 'Aksesuar';

  const filtered = currentLayers.filter((layer) => {
    if (layer.garmentId === newGarment.id) return false;
    const g = garmentMap.get(layer.garmentId);
    if (!g) return false;

    if (!multiAllowed && g.category === newGarment.category) {
      return false;
    }
    if (
      (newGarment.category === 'Elbise / Tulum' || newGarment.category === 'Ev giyim') &&
      (g.category === 'Üst giyim' || g.category === 'Alt giyim')
    ) {
      return false;
    }
    if (
      (newGarment.category === 'Üst giyim' || newGarment.category === 'Alt giyim') &&
      (g.category === 'Elbise / Tulum' || g.category === 'Ev giyim')
    ) {
      return false;
    }
    return true;
  });

  const nextLayer =
    mode === 'cabin'
      ? computeAutoFitLayer(newGarment, model, filtered)
      : computeFlatBoardLayer(newGarment, filtered.length);

  return [...filtered, nextLayer].sort((a, b) => a.zIndex - b.zIndex);
}

/**
 * Pano (düz kolaj) modunda çakışmadan otomatik dizilim hesaplar.
 */
export function computeFlatBoardLayer(garment: Garment, index: number): OutfitLayer {
  const slots: Array<{ x: number; y: number; scale: number }> = [
    { x: 0.35, y: 0.32, scale: 0.92 }, // Üst
    { x: 0.35, y: 0.68, scale: 0.96 }, // Alt
    { x: 0.72, y: 0.35, scale: 0.85 }, // Dış giyim / Elbise
    { x: 0.72, y: 0.72, scale: 0.65 }, // Çanta / Ayakkabı
    { x: 0.72, y: 0.16, scale: 0.55 }, // Takı / Aksesuar
    { x: 0.22, y: 0.84, scale: 0.55 },
  ];

  let slotIdx = index % slots.length;
  if (garment.category === 'Üst giyim') slotIdx = 0;
  else if (garment.category === 'Alt giyim') slotIdx = 1;
  else if (garment.category === 'Dış giyim' || garment.category === 'Elbise / Tulum') slotIdx = 2;
  else if (garment.category === 'Ayakkabı' || garment.category === 'Çanta') slotIdx = 3;
  else if (garment.category === 'Takı' || garment.category === 'Aksesuar') slotIdx = 4;

  const slot = slots[slotIdx];
  return {
    garmentId: garment.id,
    zIndex: getDefaultZIndex(garment.category) + index,
    x: slot.x,
    y: slot.y,
    scale: slot.scale,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    manualAdjusted: false,
  };
}
