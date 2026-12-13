import { fetchAsset } from './fetchAsset';
import { db } from '../db/database';

export interface ModelManifestEntry {
  id: string;
  name: string;
  version: string;
  path: string;
  sizeBytes: number;
  sha256: string;
  license: string;
  inputSize: [number, number];
  purpose: string;
}

export interface OrtFileEntry {
  path: string;
  sizeBytes: number;
  sha256: string;
}

export interface ModelManifest {
  schemaVersion: number;
  generatedAt: string;
  models: ModelManifestEntry[];
  ortFiles: OrtFileEntry[];
}

export interface OfflineProgress {
  phase: 'checking' | 'downloading' | 'verifying' | 'testing' | 'ready' | 'error';
  totalBytes: number;
  loadedBytes: number;
  currentFile: string;
  message: string;
  error?: string;
}

export const MODEL_CACHE_NAME = 'stylora-models-v1';
export const APP_CACHE_NAME = 'stylora-app-v1';

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function fetchManifest(): Promise<ModelManifest> {
  const res = await fetch('/models/manifest.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('Model manifesti okunamadı.');
  return res.json();
}

export async function getOfflineStatus(): Promise<{
  cached: boolean;
  tested: boolean;
  totalBytes: number;
  cachedBytes: number;
  manifest: ModelManifest | null;
}> {
  let manifest: ModelManifest | null = null;
  try {
    const cache = await caches.open(MODEL_CACHE_NAME);
    const cachedManifest = await cache.match('/models/manifest.json');
    if (cachedManifest) {
      manifest = await cachedManifest.json();
    } else {
      manifest = await fetchManifest();
    }
  } catch {
    const prefs = await db.preferences.get('prefs');
    return {
      cached: Boolean(prefs?.offlineReadyVersion),
      tested: Boolean(prefs?.offlineTested),
      totalBytes: 0,
      cachedBytes: 0,
      manifest: null,
    };
  }

  const cache = await caches.open(MODEL_CACHE_NAME);
  if (!manifest) return { cached: false, tested: false, totalBytes: 0, cachedBytes: 0, manifest: null };
  const allEntries = [
    ...manifest.models.map((m) => ({ path: m.path, sizeBytes: m.sizeBytes })),
    ...manifest.ortFiles.map((o) => ({ path: o.path, sizeBytes: o.sizeBytes })),
  ];
  let totalBytes = 0;
  let cachedBytes = 0;
  let allPresent = true;
  for (const item of allEntries) {
    totalBytes += item.sizeBytes;
    const hit = await cache.match(item.path);
    if (hit) cachedBytes += item.sizeBytes;
    else allPresent = false;
  }
  const prefs = await db.preferences.get('prefs');
  return {
    cached: allPresent && allEntries.length > 0,
    tested: Boolean(prefs?.offlineTested),
    totalBytes,
    cachedBytes,
    manifest,
  };
}

/**
 * Tüm model ağırlıklarını, ORT WASM dosyalarını ve marka varlıklarını
 * SHA-256 doğrulaması ile indirip önbelleğe alır; yarım kalan kurulumu sürdürür.
 * Son olarak testInferenceFn ile gerçek model çıkarımı doğrulanmadan "ready" demez.
 */
export async function prepareOfflineAssets(
  onProgress: (p: OfflineProgress) => void,
  testInferenceFn: () => Promise<boolean>
): Promise<boolean> {
  onProgress({
    phase: 'checking',
    totalBytes: 0,
    loadedBytes: 0,
    currentFile: '',
    message: 'Çevrimdışı paket listesi denetleniyor...',
  });

  const manifest = await fetchManifest();
  const modelCache = await caches.open(MODEL_CACHE_NAME);
  const appCache = await caches.open(APP_CACHE_NAME);

  const items: Array<{ path: string; sizeBytes: number; sha256: string; cache: Cache }> = [
    ...manifest.models.map((m) => ({ path: m.path, sizeBytes: m.sizeBytes, sha256: m.sha256, cache: modelCache })),
    ...manifest.ortFiles.map((o) => ({ path: o.path, sizeBytes: o.sizeBytes, sha256: o.sha256, cache: modelCache })),
  ];

  
  // Uygulama kabuğunu (HTML, JS, CSS) da çevrimdışı önbelleğe ekle
  try {
    const shellUrls = new Set<string>([
      "/",
      "/index.html",
      "/manifest.webmanifest",
      "/icons/logo.svg",
      "/icons/favicon-32.png",
      "/icons/apple-touch-icon.png",
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/assets/brand/rack-hero.webp",
      "/assets/brand/stylist-cover.webp",
      "/assets/brand/mannequin.png",
      "/assets/brand/licenses.json"
    ]);
    document.querySelectorAll('script[src], link[rel="stylesheet"], link[rel="icon"]').forEach((el) => {
      const u = el.getAttribute('src') || el.getAttribute('href');
      if (u && u.startsWith('/')) shellUrls.add(u);
    });
    for (const su of shellUrls) {
      if (!(await appCache.match(su))) {
        const sr = await fetch(su, { cache: 'no-cache' });
        if (sr.ok) await appCache.put(su, sr);
      }
    }
  } catch {}

  // Font CSS içindeki woff2 dosyalarını da önbelleğe al
  try {
    const fontCssRes = await fetch('/fonts/fonts.css');
    if (fontCssRes.ok) {
      await appCache.put('/fonts/fonts.css', fontCssRes.clone());
      const cssText = await fontCssRes.text();
      const matches = [...cssText.matchAll(/url\(['"]?(\/fonts\/[^'")]+)['"]?\)/g)];
      for (const m of matches) {
        const fontPath = m[1];
        if (!(await appCache.match(fontPath))) {
          const fr = await fetch(fontPath);
          if (fr.ok) await appCache.put(fontPath, fr);
        }
      }
    }
  } catch {
    // Fontlar zaten sw.js tarafından önbelleğe alınır
  }

  const totalBytes = items.reduce((acc, i) => acc + i.sizeBytes, 0);
  let loadedBytes = 0;

  for (const item of items) {
    const existing = await item.cache.match(item.path);
    if (existing) {
      const buf = await existing.clone().arrayBuffer();
      const digest = await computeSha256Hex(buf);
      if (digest === item.sha256) {
        loadedBytes += item.sizeBytes;
        onProgress({
          phase: 'downloading',
          totalBytes,
          loadedBytes,
          currentFile: item.path,
          message: `Doğrulandı: ${item.path.split('/').pop()}`,
        });
        continue;
      }
    }

    onProgress({
      phase: 'downloading',
      totalBytes,
      loadedBytes,
      currentFile: item.path,
      message: `İndiriliyor: ${item.path.split('/').pop()}`,
    });

    const res = await fetchAsset(item.path, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Dosya indirilemedi (${res.status}): ${item.path}`);
    }
    const buf = await res.arrayBuffer();
    onProgress({
      phase: 'verifying',
      totalBytes,
      loadedBytes,
      currentFile: item.path,
      message: `Bütünlük doğrulanıyor: ${item.path.split('/').pop()}`,
    });
    const digest = await computeSha256Hex(buf);
    if (digest !== item.sha256) {
      throw new Error(`SHA-256 doğrulama hatası: ${item.path}`);
    }

    const contentType = item.path.endsWith('.wasm')
      ? 'application/wasm'
      : item.path.endsWith('.mjs')
      ? 'application/javascript'
      : 'application/octet-stream';

    await item.cache.put(
      item.path,
      new Response(buf, {
        status: 200,
        headers: { 'Content-Type': contentType },
      })
    );
    loadedBytes += item.sizeBytes;
  }

  await modelCache.put(
    '/models/manifest.json',
    new Response(JSON.stringify(manifest), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  );

  onProgress({
    phase: 'testing',
    totalBytes,
    loadedBytes: totalBytes,
    currentFile: '',
    message: 'Yapay zeka modelleri cihazda test ediliyor...',
  });

  const ok = await testInferenceFn();
  if (!ok) {
    throw new Error('Model çıkarım testi başarısız oldu.');
  }

  await db.preferences.update('prefs', {
    offlineReadyVersion: manifest.generatedAt,
    offlineTested: true,
  });

  onProgress({
    phase: 'ready',
    totalBytes,
    loadedBytes: totalBytes,
    currentFile: '',
    message: 'Çevrimdışı hazır',
  });

  return true;
}
