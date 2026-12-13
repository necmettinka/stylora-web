import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, deleteGarmentSafely, saveMediaBlob } from '../../src/db/database';
import { applyBackupZip, exportBackupZip, inspectBackupZip } from '../../src/backup/zipBackup';
import type { Garment, Outfit } from '../../src/domain/types';

function makeSampleGarment(id: string, sharedSourceId: string): Garment {
  return {
    id,
    name: `Parça ${id}`,
    category: 'Üst giyim',
    subCategory: 'gömlek',
    color: 'Beyaz',
    season: 'Tümü',
    style: 'Ofis',
    pattern: 'Düz',
    favorite: true,
    status: 'wearable',
    isOriginalOnly: false,
    sourceBlobId: sharedSourceId,
    cutoutBlobId: `cut_${id}`,
    maskBlobId: null,
    thumbBlobId: `th_${id}`,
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
    extractionMode: 'worn',
    closetId: null,
    zoneId: null,
    createdAt: 100,
    updatedAt: 100,
  };
}

describe('IndexedDB atomik silme ve ZIP yedekleme/geri yükleme (Kabul #6, #8)', () => {
  beforeEach(async () => {
    await db.garments.clear();
    await db.mediaBlobs.clear();
    await db.outfits.clear();
    await db.closets.clear();
    await db.closetZones.clear();
  });

  it('Paylaşılan kaynak fotoğrafı korur ve boş kalan kombini temizler', async () => {
    const sharedSrc = await saveMediaBlob(new Blob(['src'], { type: 'image/jpeg' }), 'shared_src');
    await saveMediaBlob(new Blob(['c1'], { type: 'image/png' }), 'cut_g1');
    await saveMediaBlob(new Blob(['t1'], { type: 'image/png' }), 'th_g1');
    await saveMediaBlob(new Blob(['c2'], { type: 'image/png' }), 'cut_g2');
    await saveMediaBlob(new Blob(['t2'], { type: 'image/png' }), 'th_g2');

    await db.garments.bulkPut([makeSampleGarment('g1', sharedSrc), makeSampleGarment('g2', sharedSrc)]);
    const outfit: Outfit = {
      id: 'o1',
      name: 'Ofis',
      style: 'Ofis',
      mode: 'cabin',
      modelPreference: 'mannequin',
      layers: [
        { garmentId: 'g1', zIndex: 10, x: 0.5, y: 0.4, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, manualAdjusted: false },
      ],
      favorite: false,
      previewBlobId: null,
      createdAt: 1,
      updatedAt: 1,
    };
    await db.outfits.put(outfit);

    const res = await deleteGarmentSafely('g1');
    expect(res.deletedOutfits).toBe(1);
    expect(await db.outfits.count()).toBe(0);
    // g2 hala shared_src kullandığı için kaynak Blob silinmemeli!
    expect(await db.mediaBlobs.get('shared_src')).toBeDefined();
    expect(await db.mediaBlobs.get('cut_g1')).toBeUndefined();
  });

  it('ZIP yedek alır, bozuk arşivi reddeder ve geçerli yedeği temiz veritabanına geri yükler', async () => {
    const srcId = await saveMediaBlob(new Blob(['hello-img'], { type: 'image/jpeg' }), 'src_1');
    await saveMediaBlob(new Blob(['cut-img'], { type: 'image/png' }), 'cut_g1');
    await saveMediaBlob(new Blob(['th-img'], { type: 'image/png' }), 'th_g1');
    await db.garments.put(makeSampleGarment('g1', srcId));

    const zipBlob = await exportBackupZip();
    expect(zipBlob.size).toBeGreaterThan(50);

    // Bozuk arşiv testi
    const corruptFile = new File([new Uint8Array([1, 2, 3, 4])], 'bozuk.zip', { type: 'application/zip' });
    const badInspect = await inspectBackupZip(corruptFile);
    expect(badInspect.valid).toBe(false);
    // Mevcut dolap silinmemiş olmalı
    expect(await db.garments.count()).toBe(1);

    // Temiz veritabanına geri yükleme
    await db.garments.clear();
    await db.mediaBlobs.clear();
    const goodFile = zipBlob as unknown as File;
    // 'yedek.zip', { type: 'application/zip' });
    const goodInspect = await inspectBackupZip(goodFile);
    expect(goodInspect.error).toBeUndefined();
    expect(goodInspect.valid).toBe(true);
    expect(goodInspect.garmentCount).toBe(1);

    await applyBackupZip(goodInspect);
    expect(await db.garments.count()).toBe(1);
    expect(await db.mediaBlobs.get('src_1')).toBeDefined();
  });
});
