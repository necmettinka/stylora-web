const APP_CACHE = 'stylora-app-v1';
const MODEL_CACHE = 'stylora-models-v1';

const CORE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/fonts/fonts.css',
  '/icons/logo.svg',
  '/icons/favicon-32.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512-maskable.png',
  '/assets/brand/rack-hero.webp',
  '/assets/brand/stylist-cover.webp',
  '/assets/brand/mannequin.png',
  '/assets/brand/licenses.json',
  '/models/manifest.json'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(APP_CACHE).then(async (cache) => {
      for (const url of CORE_ASSETS) {
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (res.ok) await cache.put(url, res);
        } catch {
          // Bireysel hata eski çalışan önbelleği bozmaz
        }
      }
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      for (const key of keys) {
        if (key !== APP_CACHE && key !== MODEL_CACHE) {
          await caches.delete(key);
        }
      }
      await self.clients.claim();
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Modeller ve ORT dosyaları -> MODEL_CACHE
  if (url.pathname.startsWith('/models/') || url.pathname.startsWith('/ort/')) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(req, { ignoreVary: true });
        if (cached) return cached;
        const net = await fetch(req);
        if (net.ok) await cache.put(req, net.clone());
        return net;
      })
    );
    return;
  }

  // Navigasyon ve uygulama varlıkları: cache-first + arka plan güncelleme (kullanıcıyı yenilemeden)
  event.respondWith(
    caches.open(APP_CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreVary: true });
      const fetchPromise = fetch(req)
        .then((net) => {
          if (net.ok) cache.put(req, net.clone());
          return net;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(fetchPromise);
        return cached;
      }
      const net = await fetchPromise;
      if (net) return net;
      if (req.mode === 'navigate') {
        const fallback = await cache.match('/index.html');
        if (fallback) return fallback;
      }
      return new Response('Çevrimdışı — içerik önbellekte bulunamadı.', { status: 503 });
    })
  );
});
