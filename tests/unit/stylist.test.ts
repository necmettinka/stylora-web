import { describe, expect, it } from 'vitest';
import { generateOutfitSuggestions, scorePair } from '../../src/stylist/scoring';
import type { Garment } from '../../src/domain/types';

function makeItem(
  id: string,
  category: Garment['category'],
  color: Garment['color'],
  style: Garment['style'],
  opts?: Partial<Garment>
): Garment {
  return {
    id,
    name: `${color} ${category} ${id}`,
    category,
    subCategory: '',
    color,
    season: 'Tümü',
    style,
    pattern: 'Düz',
    favorite: false,
    status: 'wearable',
    isOriginalOnly: false,
    sourceBlobId: 's',
    cutoutBlobId: 'c',
    maskBlobId: 'm',
    thumbBlobId: 't',
    cropOffset: { left: 0, top: 0, width: 100, height: 100, sourceWidth: 100, sourceHeight: 100 },
    silhouette: {
      rowWidths: new Array(17).fill(0.8),
      rowCenters: new Array(17).fill(0.5),
      medianBodyWidth: 0.8,
      chestWidth: 0.8,
      waistWidth: 0.8,
      hipWidth: 0.8,
      fillRatio: 0.8,
      aspectRatio: 1,
    },
    extractionMode: 'auto',
    closetId: null,
    zoneId: null,
    createdAt: 1,
    updatedAt: 1,
    ...opts,
  };
}

describe('Stilist puanlama motoru (Kabul #7)', () => {
  it('Çamaşırdaki ürünleri eler ve sabitlenen parçayı her öneride bulundurur', () => {
    const pinnedShirt = makeItem('t1', 'Üst giyim', 'Beyaz', 'Ofis', { favorite: true });
    const laundryPants = makeItem('p_laundry', 'Alt giyim', 'Lacivert', 'Ofis', { status: 'laundry' });
    const cleanPants = makeItem('p_clean', 'Alt giyim', 'Siyah', 'Ofis');
    const shoes = makeItem('sh1', 'Ayakkabı', 'Siyah', 'Ofis');

    const res = generateOutfitSuggestions([pinnedShirt, laundryPants, cleanPants, shoes], {
      style: 'Ofis',
      season: 'Yaz',
      includeAccessories: true,
      pinnedGarmentId: 't1',
    });

    expect(res.suggestions.length).toBeGreaterThan(0);
    for (const s of res.suggestions) {
      expect(s.items.some((i) => i.id === 't1')).toBe(true);
      expect(s.items.some((i) => i.id === 'p_laundry')).toBe(false);
    }
  });

  it('Sabitlenen parça çamaşırdaysa veya mevsime uymuyorsa açıkça uyarı verir', () => {
    const winterCoat = makeItem('coat1', 'Dış giyim', 'Kahverengi', 'Klasik', { season: 'Kış' });
    const res = generateOutfitSuggestions([winterCoat], {
      style: 'Klasik',
      season: 'Yaz',
      includeAccessories: false,
      pinnedGarmentId: 'coat1',
    });
    expect(res.suggestions).toHaveLength(0);
    expect(res.message).toContain('çelişiyor');
  });

  it('Renk ve desen kurallarını doğru puanlar', () => {
    const blue = makeItem('a', 'Üst giyim', 'Mavi', 'Günlük', { pattern: 'Çizgili' });
    const orange = makeItem('b', 'Alt giyim', 'Turuncu', 'Günlük', { pattern: 'Ekose' });
    // Uyumlu renk (+3), iki desenli (-4), aynı tarz (+3) => 2
    expect(scorePair(blue, orange)).toBe(2);
  });
});
