import JSZip from 'jszip';
import { db } from '../db/database';
import type {
  AppPreferences,
  Closet,
  ClosetZone,
  Garment,
  MediaBlobRecord,
  ModelProfile,
  Outfit,
} from '../domain/types';

export interface BackupPayloadV1 {
  schemaVersion: 1;
  app: 'stylora-web';
  exportedAt: string;
  garments: Garment[];
  closets: Closet[];
  closetZones: ClosetZone[];
  models: ModelProfile[];
  outfits: Outfit[];
  preferences: AppPreferences | null;
  blobIndex: Array<{
    id: string;
    path: string;
    mimeType: string;
    byteLength: number;
  }>;
}

export interface BackupInspectionSummary {
  valid: boolean;
  error?: string;
  exportedAt?: string;
  garmentCount: number;
  closetCount: number;
  zoneCount: number;
  outfitCount: number;
  blobCount: number;
  totalBytes: number;
  payload?: BackupPayloadV1;
  zip?: JSZip;
}

const ALLOWED_BLOB_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/octet-stream',
]);


async function readBlobBytes(blob: unknown): Promise<ArrayBuffer> {
  if (blob instanceof ArrayBuffer) return blob;
  if (ArrayBuffer.isView(blob)) return blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength) as ArrayBuffer;
  const b = blob as Blob;
  if (b && typeof b.arrayBuffer === 'function') return b.arrayBuffer();
  if (typeof FileReader !== 'undefined' && b instanceof Blob) {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result as ArrayBuffer);
      fr.onerror = () => reject(fr.error || new Error('Blob okunamadı'));
      fr.readAsArrayBuffer(b);
    });
  }
  return new Response(b).arrayBuffer();
}

export async function exportBackupZip(): Promise<Blob> {
  const zip = new JSZip();
  const [garments, closets, closetZones, models, outfits, prefs, blobs] = await Promise.all([
    db.garments.toArray(),
    db.closets.toArray(),
    db.closetZones.toArray(),
    db.models.toArray(),
    db.outfits.toArray(),
    db.preferences.get('prefs'),
    db.mediaBlobs.toArray(),
  ]);

  const blobIndex: BackupPayloadV1['blobIndex'] = [];
  const usedIds = new Set<string>();
  const addId = (id: string | null | undefined) => {
    if (id) usedIds.add(id);
  };
  for (const g of garments) {
    addId(g.sourceBlobId);
    addId(g.cutoutBlobId);
    addId(g.maskBlobId);
    addId(g.thumbBlobId);
  }
  for (const c of closets) addId(c.photoBlobId);
  for (const m of models) {
    addId(m.sourceBlobId);
    addId(m.cutoutBlobId);
  }
  for (const o of outfits) addId(o.previewBlobId);

  for (const rec of blobs) {
    if (!usedIds.has(rec.id)) continue;
    const ext =
      rec.mimeType === 'image/png'
        ? 'png'
        : rec.mimeType === 'image/webp'
        ? 'webp'
        : rec.mimeType === 'image/jpeg'
        ? 'jpg'
        : 'bin';
    const relPath = `blobs/${rec.id}.${ext}`;
    const buf = await readBlobBytes(rec.blob);
    zip.file(relPath, buf);
    blobIndex.push({
      id: rec.id,
      path: relPath,
      mimeType: rec.mimeType,
      byteLength: rec.byteLength,
    });
  }

  const payload: BackupPayloadV1 = {
    schemaVersion: 1,
    app: 'stylora-web',
    exportedAt: new Date().toISOString(),
    garments,
    closets,
    closetZones,
    models,
    outfits,
    preferences: prefs ?? null,
    blobIndex,
  };

  zip.file('stylora-backup.json', JSON.stringify(payload, null, 2));
  const u8 = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return new Blob([u8.slice().buffer], { type: 'application/zip' });
}

/**
 * Yedek dosyasını mevcut veriye dokunmadan önce boyut, tür, yol, JSON şema ve referans açısından doğrular.
 */
export async function inspectBackupZip(file: File): Promise<BackupInspectionSummary> {
  if (file.size === 0 || file.size > 500 * 1024 * 1024) {
    return {
      valid: false,
      error: 'Yedek dosyası boş veya 500 MB sınırını aşıyor.',
      garmentCount: 0,
      closetCount: 0,
      zoneCount: 0,
      outfitCount: 0,
      blobCount: 0,
      totalBytes: file.size,
    };
  }

  let zip: JSZip;
  try {
    const arr = await readBlobBytes(file);
    zip = await JSZip.loadAsync(arr);
  } catch {
    return {
      valid: false,
      error: 'Geçersiz veya bozuk ZIP arşivi.',
      garmentCount: 0,
      closetCount: 0,
      zoneCount: 0,
      outfitCount: 0,
      blobCount: 0,
      totalBytes: file.size,
    };
  }

  const jsonFile = zip.file('stylora-backup.json');
  if (!jsonFile) {
    return {
      valid: false,
      error: 'Arşivde stylora-backup.json bulunamadı.',
      garmentCount: 0,
      closetCount: 0,
      zoneCount: 0,
      outfitCount: 0,
      blobCount: 0,
      totalBytes: file.size,
    };
  }

  let payload: BackupPayloadV1;
  try {
    payload = JSON.parse(await jsonFile.async('string')) as BackupPayloadV1;
  } catch {
    return {
      valid: false,
      error: 'Yedek JSON içeriği bozuk.',
      garmentCount: 0,
      closetCount: 0,
      zoneCount: 0,
      outfitCount: 0,
      blobCount: 0,
      totalBytes: file.size,
    };
  }

  if (
    payload.app !== 'stylora-web' ||
    payload.schemaVersion !== 1 ||
    !Array.isArray(payload.garments) ||
    !Array.isArray(payload.closets) ||
    !Array.isArray(payload.closetZones) ||
    !Array.isArray(payload.outfits) ||
    !Array.isArray(payload.blobIndex)
  ) {
    return {
      valid: false,
      error: 'Yedek sürümü veya şeması uyumlu değil.',
      garmentCount: 0,
      closetCount: 0,
      zoneCount: 0,
      outfitCount: 0,
      blobCount: 0,
      totalBytes: file.size,
    };
  }

  // Yol güvenliği (path traversal engelleme) ve Blob bütünlüğü kontrolü
  const blobSet = new Set<string>();
  let totalBytes = 0;
  for (const b of payload.blobIndex) {
    if (
      !b.path ||
      b.path.includes('..') ||
      b.path.startsWith('/') ||
      !b.path.startsWith('blobs/')
    ) {
      return {
        valid: false,
        error: `Güvensiz dosya yolu tespit edildi: ${b.path}`,
        garmentCount: 0,
        closetCount: 0,
        zoneCount: 0,
        outfitCount: 0,
        blobCount: 0,
        totalBytes: file.size,
      };
    }
    if (!ALLOWED_BLOB_MIME.has(b.mimeType)) {
      return {
        valid: false,
        error: `Desteklenmeyen dosya türü: ${b.mimeType}`,
        garmentCount: 0,
        closetCount: 0,
        zoneCount: 0,
        outfitCount: 0,
        blobCount: 0,
        totalBytes: file.size,
      };
    }
    const entry = zip.file(b.path);
    if (!entry) {
      return {
        valid: false,
        error: `Eksik görsel dosyası: ${b.path}`,
        garmentCount: 0,
        closetCount: 0,
        zoneCount: 0,
        outfitCount: 0,
        blobCount: 0,
        totalBytes: file.size,
      };
    }
    blobSet.add(b.id);
    totalBytes += b.byteLength || 0;
  }

  // Referans bütünlüğü: her kıyafetin sourceBlobId'si arşivde olmalı
  for (const g of payload.garments) {
    if (!blobSet.has(g.sourceBlobId)) {
      return {
        valid: false,
        error: `Parça referansı eksik (${g.name}): kaynak fotoğraf yok.`,
        garmentCount: 0,
        closetCount: 0,
        zoneCount: 0,
        outfitCount: 0,
        blobCount: 0,
        totalBytes: file.size,
      };
    }
  }

  return {
    valid: true,
    exportedAt: payload.exportedAt,
    garmentCount: payload.garments.length,
    closetCount: payload.closets.length,
    zoneCount: payload.closetZones.length,
    outfitCount: payload.outfits.length,
    blobCount: payload.blobIndex.length,
    totalBytes,
    payload,
    zip,
  };
}

/**
 * Doğrulanmış yedeği atomik olarak geri yükler. Hata durumunda mevcut dolap korunur.
 */
export async function applyBackupZip(summary: BackupInspectionSummary): Promise<void> {
  if (!summary.valid || !summary.payload || !summary.zip) {
    throw new Error(summary.error || 'Geçersiz yedek.');
  }
  const { payload, zip } = summary;

  // Önce tüm Blob'ları bellek/hazır hale getir (veritabanına dokunmadan)
  const mediaRecords: MediaBlobRecord[] = [];
  for (const b of payload.blobIndex) {
    const entry = zip.file(b.path)!;
    const rawBuf = await entry.async('arraybuffer');
    const blob = new Blob([rawBuf], { type: b.mimeType });
    mediaRecords.push({
      id: b.id,
      mimeType: b.mimeType,
      blob,
      byteLength: blob.size,
      createdAt: Date.now(),
    });
  }

  await db.transaction(
    'rw',
    [db.garments, db.closets, db.closetZones, db.models, db.outfits, db.mediaBlobs, db.preferences],
    async () => {
      await db.garments.clear();
      await db.closets.clear();
      await db.closetZones.clear();
      await db.models.clear();
      await db.outfits.clear();
      await db.mediaBlobs.clear();

      if (mediaRecords.length > 0) await db.mediaBlobs.bulkPut(mediaRecords);
      if (payload.garments.length > 0) await db.garments.bulkPut(payload.garments);
      if (payload.closets.length > 0) await db.closets.bulkPut(payload.closets);
      if (payload.closetZones.length > 0) await db.closetZones.bulkPut(payload.closetZones);
      if (payload.models.length > 0) await db.models.bulkPut(payload.models);
      if (payload.outfits.length > 0) await db.outfits.bulkPut(payload.outfits);
      if (payload.preferences) await db.preferences.put(payload.preferences);
    }
  );
}
