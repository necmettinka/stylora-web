import { HARMONIOUS_COLOR_PAIRS, NEUTRAL_COLORS } from '../domain/constants';
import type { ColorName, Garment, SeasonName, StyleName } from '../domain/types';

export interface StylistQuery {
  style: StyleName;
  season: SeasonName;
  includeAccessories: boolean;
  pinnedGarmentId: string | null;
}

export interface OutfitSuggestion {
  id: string;
  items: Garment[];
  score: number;
  rawScore: number;
  reason: string;
}

export interface StylistResult {
  suggestions: OutfitSuggestion[];
  message: string | null;
  missingHints: string[];
}

export function areColorsHarmonious(a: ColorName, b: ColorName): boolean {
  if (a === 'Çok renkli' || b === 'Çok renkli') return false;
  return HARMONIOUS_COLOR_PAIRS.some(
    ([c1, c2]) => (c1 === a && c2 === b) || (c1 === b && c2 === a)
  );
}

export function scorePair(a: Garment, b: Garment): number {
  let s = 0;
  // Renk kuralı (yalnızca biri uygulanır)
  if (a.color === b.color) {
    s += 3;
  } else if (NEUTRAL_COLORS.has(a.color) || NEUTRAL_COLORS.has(b.color)) {
    s += 4;
  } else if (areColorsHarmonious(a.color, b.color)) {
    s += 3;
  } else {
    s -= 3;
  }

  // İki desenli parça -4
  if (a.pattern !== 'Düz' && b.pattern !== 'Düz') {
    s -= 4;
  }

  // Aynı tarz +3
  if (a.style === b.style) {
    s += 3;
  }

  return s;
}

export function scoreOutfitItems(items: Garment[], targetStyle: StyleName): { raw: number; normalized: number } {
  if (items.length === 0) return { raw: 0, normalized: 0 };
  let raw = 0;
  for (const g of items) {
    if (g.style === targetStyle) raw += 6;
    if (g.favorite) raw += 2;
  }
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      raw += scorePair(items[i], items[j]);
    }
  }
  const normalized = Number((raw / items.length).toFixed(3));
  return { raw, normalized };
}

function seasonMatches(garmentSeason: SeasonName, targetSeason: SeasonName): boolean {
  if (targetSeason === 'Tümü') return true;
  if (garmentSeason === 'Tümü') return true;
  return garmentSeason === targetSeason;
}

function topCandidates(
  list: Garment[],
  targetStyle: StyleName,
  pinnedId: string | null,
  limit = 10
): Garment[] {
  const sorted = [...list].sort((a, b) => {
    if (a.id === pinnedId) return -1;
    if (b.id === pinnedId) return 1;
    const sa = (a.style === targetStyle ? 6 : 0) + (a.favorite ? 2 : 0);
    const sb = (b.style === targetStyle ? 6 : 0) + (b.favorite ? 2 : 0);
    if (sb !== sa) return sb - sa;
    return a.id.localeCompare(b.id);
  });
  return sorted.slice(0, limit);
}

export function generateOutfitSuggestions(
  allGarments: Garment[],
  query: StylistQuery
): StylistResult {
  const missingHints: string[] = [];

  if (allGarments.length === 0) {
    return {
      suggestions: [],
      message: 'Dolabınızda henüz parça yok. Önce Dolap ekranından kıyafet ekleyin.',
      missingHints: ['En az bir üst ve alt giyim veya elbise ekleyin.'],
    };
  }

  // Sabitlenen parça kontrolü
  const pinned = query.pinnedGarmentId
    ? allGarments.find((g) => g.id === query.pinnedGarmentId) ?? null
    : null;

  if (pinned) {
    if (pinned.status === 'laundry') {
      return {
        suggestions: [],
        message: `"${pinned.name}" şu anda çamaşırda görünüyor. Giyilebilir duruma alın veya başka bir parça seçin.`,
        missingHints: ['Sabitlenen parçayı giyilebilir olarak işaretleyin.'],
      };
    }
    if (!seasonMatches(pinned.season, query.season)) {
      return {
        suggestions: [],
        message: `"${pinned.name}" (${pinned.season}) seçili ${query.season} mevsimiyle çelişiyor. Mevsimi "${pinned.season}" veya "Tümü" yapın ya da sabitlemeyi kaldırın.`,
        missingHints: [`Mevsim filtresini "${pinned.season}" veya "Tümü" olarak güncelleyin.`],
      };
    }
  }

  const eligible = allGarments.filter(
    (g) => g.status === 'wearable' && seasonMatches(g.season, query.season)
  );

  if (eligible.length === 0) {
    return {
      suggestions: [],
      message: `${query.season} mevsimi için giyilebilir parça bulunamadı (çamaşırdakiler hariç tutuldu).`,
      missingHints: ['Mevsimi "Tümü" yapın veya parçalarınızın mevsim bilgisini güncelleyin.'],
    };
  }

  const tops = topCandidates(
    eligible.filter((g) => g.category === 'Üst giyim'),
    query.style,
    query.pinnedGarmentId,
    10
  );
  const bottoms = topCandidates(
    eligible.filter((g) => g.category === 'Alt giyim'),
    query.style,
    query.pinnedGarmentId,
    10
  );
  const dresses = topCandidates(
    eligible.filter((g) => g.category === 'Elbise / Tulum'),
    query.style,
    query.pinnedGarmentId,
    10
  );
  const shoes = topCandidates(
    eligible.filter((g) => g.category === 'Ayakkabı'),
    query.style,
    query.pinnedGarmentId,
    6
  );
  const outerwear = topCandidates(
    eligible.filter((g) => g.category === 'Dış giyim'),
    query.style,
    query.pinnedGarmentId,
    5
  );
  const bags = topCandidates(
    eligible.filter((g) => g.category === 'Çanta'),
    query.style,
    query.pinnedGarmentId,
    4
  );
  const accessories = topCandidates(
    eligible.filter((g) => g.category === 'Takı' || g.category === 'Aksesuar'),
    query.style,
    query.pinnedGarmentId,
    5
  );

  const bases: Garment[][] = [];
  for (const t of tops) {
    for (const b of bottoms) {
      bases.push([t, b]);
    }
  }
  for (const d of dresses) {
    bases.push([d]);
  }

  // Eğer sabitlenen parça Üst/Alt/Elbise değilse (örn. ayakkabı/çanta/dış giyim), yine temel kur ve sabitlenen parçayı ekle
  if (bases.length === 0) {
    if (tops.length === 0 && dresses.length === 0) missingHints.push('Üst giyim veya Elbise/Tulum eksik.');
    if (bottoms.length === 0 && dresses.length === 0) missingHints.push('Alt giyim veya Elbise/Tulum eksik.');
    return {
      suggestions: [],
      message: 'Kombin oluşturmak için yeterli temel parça bulunamadı.',
      missingHints,
    };
  }

  const candidatesMap = new Map<string, OutfitSuggestion>();
  const needsOuterwear = query.season === 'Sonbahar' || query.season === 'Kış';

  for (const base of bases) {
    const items = [...base];

    // Sabitlenen parça temelde yoksa ekle (temelle çakışıyorsa bu temeli atla)
    if (pinned && !items.some((i) => i.id === pinned.id)) {
      const hasSameCategory = items.some((i) => i.category === pinned.category);
      const isDressConflict =
        (pinned.category === 'Elbise / Tulum' && items.some((i) => i.category === 'Üst giyim' || i.category === 'Alt giyim')) ||
        ((pinned.category === 'Üst giyim' || pinned.category === 'Alt giyim') && items.some((i) => i.category === 'Elbise / Tulum'));
      if (hasSameCategory || isDressConflict) continue;
      items.push(pinned);
    }

    // Ayakkabı ekle (en uyumlusu)
    if (shoes.length > 0 && !items.some((i) => i.category === 'Ayakkabı')) {
      let bestShoe = shoes[0];
      let bestScore = -Infinity;
      for (const sh of shoes) {
        const sc = scoreOutfitItems([...items, sh], query.style).normalized;
        if (sc > bestScore) {
          bestScore = sc;
          bestShoe = sh;
        }
      }
      items.push(bestShoe);
    }

    // Sonbahar/Kışta dış giyim
    if (needsOuterwear && outerwear.length > 0 && !items.some((i) => i.category === 'Dış giyim')) {
      let bestOut = outerwear[0];
      let bestScore = -Infinity;
      for (const ow of outerwear) {
        const sc = scoreOutfitItems([...items, ow], query.style).normalized;
        if (sc > bestScore) {
          bestScore = sc;
          bestOut = ow;
        }
      }
      items.push(bestOut);
    }

    // Aksesuarlar açıksa çanta ve takı/aksesuar ekle
    if (query.includeAccessories) {
      if (bags.length > 0 && !items.some((i) => i.category === 'Çanta')) {
        let bestBag = bags[0];
        let bestScore = -Infinity;
        for (const bg of bags) {
          const sc = scoreOutfitItems([...items, bg], query.style).normalized;
          if (sc > bestScore) {
            bestScore = sc;
            bestBag = bg;
          }
        }
        items.push(bestBag);
      }
      if (accessories.length > 0 && !items.some((i) => i.category === 'Takı' || i.category === 'Aksesuar')) {
        let bestAcc = accessories[0];
        let bestScore = -Infinity;
        for (const ac of accessories) {
          const sc = scoreOutfitItems([...items, ac], query.style).normalized;
          if (sc > bestScore) {
            bestScore = sc;
            bestAcc = ac;
          }
        }
        items.push(bestAcc);
      }
    }

    // Sabitlenen parça kesinlikle içinde olmalı
    if (pinned && !items.some((i) => i.id === pinned.id)) continue;

    const key = items
      .map((i) => i.id)
      .sort()
      .join('|');
    if (candidatesMap.has(key)) continue;

    const { raw, normalized } = scoreOutfitItems(items, query.style);
    const reasonParts: string[] = [];
    const styleMatches = items.filter((i) => i.style === query.style).length;
    if (styleMatches > 0) reasonParts.push(`${styleMatches} parça ${query.style.toLocaleLowerCase('tr-TR')} tarzına uyuyor`);
    if (items.some((i) => NEUTRAL_COLORS.has(i.color))) reasonParts.push('nötr renk dengesi kuruldu');
    if (items.some((i) => i.favorite)) reasonParts.push('favori parçalar öne çıkarıldı');
    if (pinned) reasonParts.push(`${pinned.name} merkeze alındı`);

    candidatesMap.set(key, {
      id: key,
      items,
      score: normalized,
      rawScore: raw,
      reason: reasonParts.length > 0 ? reasonParts.join(', ') + '.' : 'Renk ve kesim dengesine göre seçildi.',
    });
  }

  const sorted = [...candidatesMap.values()].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.rawScore !== a.rawScore) return b.rawScore - a.rawScore;
    return a.id.localeCompare(b.id);
  });

  if (shoes.length === 0) missingHints.push('Ayakkabı eklerseniz kombinler tamamlanır.');
  if (needsOuterwear && outerwear.length === 0) missingHints.push(`${query.season} için dış giyim eksik.`);

  return {
    suggestions: sorted.slice(0, 12),
    message: sorted.length === 0 ? 'Seçilen ölçütlere uygun kombin üretilemedi.' : null,
    missingHints,
  };
}
