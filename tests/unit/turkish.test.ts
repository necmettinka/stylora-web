import { describe, expect, it } from 'vitest';
import { compareTurkishAlpha, matchesTurkishQuery, normalizeTurkishSearch } from '../../src/domain/turkish';
import type { Closet, ClosetZone, Garment } from '../../src/domain/types';

function makeGarment(id: string, name: string, closetId: string | null = null, zoneId: string | null = null): Garment {
  return {
    id,
    name,
    category: 'Üst giyim',
    subCategory: 'gömlek',
    color: 'Beyaz',
    season: 'Tümü',
    style: 'Ofis',
    pattern: 'Düz',
    favorite: false,
    status: 'wearable',
    isOriginalOnly: false,
    sourceBlobId: 's1',
    cutoutBlobId: 'c1',
    maskBlobId: 'm1',
    thumbBlobId: 't1',
    cropOffset: { left: 0, top: 0, width: 200, height: 300, sourceWidth: 200, sourceHeight: 300 },
    silhouette: {
      rowWidths: new Array(17).fill(0.75),
      rowCenters: new Array(17).fill(0.5),
      medianBodyWidth: 0.75,
      chestWidth: 0.75,
      waistWidth: 0.72,
      hipWidth: 0.75,
      fillRatio: 0.7,
      aspectRatio: 0.67,
    },
    extractionMode: 'auto',
    closetId,
    zoneId,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('Türkçe arama ve sıralama (Kabul #8)', () => {
  it('I/İ/ı/i ve aksan farklarını tolere eder, kelime sırasını önemsemez', () => {
    const closet: Closet = { id: 'c1', name: 'Yatak Odası Dolabı', photoBlobId: null, createdAt: 1, updatedAt: 1 };
    const zone: ClosetZone = { id: 'z1', closetId: 'c1', name: '2. Çekmece', type: 'Çekmece', orderNumber: 1, rect: null, createdAt: 1 };
    const cMap = new Map([[closet.id, closet]]);
    const zMap = new Map([[zone.id, zone]]);
    const g = makeGarment('g1', 'İpek Gömlek', 'c1', 'z1');

    expect(normalizeTurkishSearch('İpek Gömlek Çekmece')).toBe('ipek gomlek cekmece');
    expect(matchesTurkishQuery('cekmece ipek', g, cMap, zMap)).toBe(true);
    expect(matchesTurkishQuery('IPek gomlek', g, cMap, zMap)).toBe(true);
    expect(matchesTurkishQuery('cekmece keten', g, cMap, zMap)).toBe(false);
  });

  it('250+ üründe Türkçe arama, filtreleme ve A-Z sıralamayı hızlıca çalıştırır', () => {
    const closets = new Map<string, Closet>([
      ['c1', { id: 'c1', name: 'Giriş Dolabı', photoBlobId: null, createdAt: 1, updatedAt: 1 }],
    ]);
    const zones = new Map<string, ClosetZone>([
      ['z1', { id: 'z1', closetId: 'c1', name: 'Üst Çekmece', type: 'Çekmece', orderNumber: 1, rect: null, createdAt: 1 }],
    ]);

    const items: Garment[] = [];
    for (let i = 0; i < 260; i++) {
      items.push(
        makeGarment(
          `g_${i}`,
          i === 175 ? 'İpek Krem Gömlek' : `Parça ${i}`,
          i % 3 === 0 ? 'c1' : null,
          i === 175 ? 'z1' : null
        )
      );
    }

    const hits = items.filter((g) => matchesTurkishQuery('cekmece ipek', g, closets, zones));
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe('g_175');

    const sorted = ['Şort', 'Çanta', 'İpek Gömlek', 'Elbise', 'Ayakkabı'].sort(compareTurkishAlpha);
    expect(sorted).toEqual(['Ayakkabı', 'Çanta', 'Elbise', 'İpek Gömlek', 'Şort']);
  });
});
