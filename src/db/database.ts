import Dexie, { type Table } from 'dexie';
import type {
  AppPreferences,
  Closet,
  ClosetZone,
  Garment,
  MediaBlobRecord,
  ModelProfile,
  Outfit,
  ProcessingQueueItem,
} from '../domain/types';
import { DEFAULT_MANNEQUIN_PROFILE } from '../domain/constants';

export interface DraftRecord {
  id: string;
  payload: unknown;
  updatedAt: number;
}

class StyloraDatabase extends Dexie {
  garments!: Table<Garment, string>;
  mediaBlobs!: Table<MediaBlobRecord, string>;
  closets!: Table<Closet, string>;
  closetZones!: Table<ClosetZone, string>;
  models!: Table<ModelProfile, 'mannequin' | 'user'>;
  outfits!: Table<Outfit, string>;
  processingQueue!: Table<ProcessingQueueItem, string>;
  preferences!: Table<AppPreferences, 'prefs'>;
  drafts!: Table<DraftRecord, string>;

  constructor() {
    super('stylora-db');
    this.version(1).stores({
      garments: 'id, category, color, season, style, favorite, status, closetId, zoneId, createdAt, updatedAt',
      mediaBlobs: 'id, createdAt',
      closets: 'id, name, createdAt',
      closetZones: 'id, closetId, orderNumber, type',
      models: 'id, updatedAt',
      outfits: 'id, style, favorite, createdAt, updatedAt',
      processingQueue: 'id, status, createdAt',
      preferences: 'id',
      drafts: 'id, updatedAt',
    });
  }
}

export const db = new StyloraDatabase();

export async function ensureInitialData(): Promise<AppPreferences> {
  const existingPrefs = await db.preferences.get('prefs');
  if (!existingPrefs) {
    const initial: AppPreferences = {
      id: 'prefs',
      columns: 2,
      sortOrder: 'newest',
      activeModel: 'mannequin',
      offlineReadyVersion: null,
      offlineTested: false,
      persistentStorageGranted: false,
    };
    await db.preferences.put(initial);
  }
  const mannequin = await db.models.get('mannequin');
  if (!mannequin) {
    await db.models.put({ ...DEFAULT_MANNEQUIN_PROFILE, updatedAt: Date.now() });
  }
  return (await db.preferences.get('prefs'))!;
}

export async function saveMediaBlob(blob: Blob, id?: string): Promise<string> {
  const blobId = id ?? `blob_${crypto.randomUUID()}`;
  await db.mediaBlobs.put({
    id: blobId,
    mimeType: blob.type || 'application/octet-stream',
    blob,
    byteLength: blob.size,
    createdAt: Date.now(),
  });
  return blobId;
}

export async function getMediaBlob(id: string | null | undefined): Promise<Blob | null> {
  if (!id) return null;
  const rec = await db.mediaBlobs.get(id);
  return rec?.blob ?? null;
}

/**
 * Aynı fotoğrafı paylaşan başka kayıt yokken silinmesini sağlayan sahipsiz Blob temizliği.
 */
export async function cleanOrphanBlobs(): Promise<number> {
  const referenced = new Set<string>();
  const [garments, closets, models, outfits, queue] = await Promise.all([
    db.garments.toArray(),
    db.closets.toArray(),
    db.models.toArray(),
    db.outfits.toArray(),
    db.processingQueue.toArray(),
  ]);

  for (const g of garments) {
    if (g.sourceBlobId) referenced.add(g.sourceBlobId);
    if (g.cutoutBlobId) referenced.add(g.cutoutBlobId);
    if (g.maskBlobId) referenced.add(g.maskBlobId);
    if (g.thumbBlobId) referenced.add(g.thumbBlobId);
  }
  for (const c of closets) {
    if (c.photoBlobId) referenced.add(c.photoBlobId);
  }
  for (const m of models) {
    if (m.sourceBlobId) referenced.add(m.sourceBlobId);
    if (m.cutoutBlobId) referenced.add(m.cutoutBlobId);
  }
  for (const o of outfits) {
    if (o.previewBlobId) referenced.add(o.previewBlobId);
  }
  for (const q of queue) {
    if (q.sourceBlobId) referenced.add(q.sourceBlobId);
    if (q.thumbBlobId) referenced.add(q.thumbBlobId);
  }

  const allKeys = await db.mediaBlobs.toCollection().primaryKeys();
  const toDelete = allKeys.filter((k) => !referenced.has(k));
  if (toDelete.length > 0) {
    await db.mediaBlobs.bulkDelete(toDelete);
  }
  return toDelete.length;
}

/**
 * Bir parçayı atomik olarak siler, etkilenen kombinlerden katmanı çıkarır,
 * boş kalan kombinleri temizler ve paylaşılmayan Blob'ları siler.
 */
export async function deleteGarmentSafely(garmentId: string): Promise<{ updatedOutfits: number; deletedOutfits: number }> {
  let updatedOutfits = 0;
  let deletedOutfits = 0;
  await db.transaction('rw', [db.garments, db.outfits, db.mediaBlobs, db.closets, db.models, db.processingQueue], async () => {
    await db.garments.delete(garmentId);
    const allOutfits = await db.outfits.toArray();
    for (const outfit of allOutfits) {
      const nextLayers = outfit.layers.filter((l) => l.garmentId !== garmentId);
      const nextBoard = outfit.boardLayers?.filter((l) => l.garmentId !== garmentId);
      if (nextLayers.length !== outfit.layers.length || (nextBoard && outfit.boardLayers && nextBoard.length !== outfit.boardLayers.length)) {
        if (nextLayers.length === 0) {
          await db.outfits.delete(outfit.id);
          deletedOutfits++;
        } else {
          await db.outfits.put({
            ...outfit,
            layers: nextLayers,
            boardLayers: nextBoard,
            updatedAt: Date.now(),
          });
          updatedOutfits++;
        }
      }
    }
  });
  await cleanOrphanBlobs();
  return { updatedOutfits, deletedOutfits };
}

export async function requestPersistentStorage(): Promise<{
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}> {
  let persisted = false;
  if (typeof navigator !== 'undefined' && navigator.storage) {
    if (navigator.storage.persisted) {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && navigator.storage.persist) {
      try {
        persisted = await navigator.storage.persist();
      } catch {
        persisted = false;
      }
    }
    const est = navigator.storage.estimate ? await navigator.storage.estimate() : { usage: 0, quota: 0 };
    await db.preferences.update('prefs', { persistentStorageGranted: persisted }).catch(() => {});
    return {
      persisted,
      usageBytes: est.usage ?? 0,
      quotaBytes: est.quota ?? 0,
    };
  }
  return { persisted: false, usageBytes: 0, quotaBytes: 0 };
}
