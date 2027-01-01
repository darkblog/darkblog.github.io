const CACHE_IMAGES = 'blunder-images-v1';
const IMAGE_EXTENSIONS = /\.(avif|webp|png|jpe?g|gif|svg|ico)(\?.*)?$/i;
const PRECACHE_IMAGES = ['/logo.svg', '/logo.png', '/favicon.ico', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_IMAGES).then((cache) => cache.addAll(PRECACHE_IMAGES))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_IMAGES).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

function isImageRequest(request, url) {
  if (request.destination === 'image') return true;
  return IMAGE_EXTENSIONS.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') return;

  const url = new URL(request.url);
  if (!isImageRequest(request, url)) return;

  event.respondWith(
    caches.open(CACHE_IMAGES).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (response && (response.ok || response.type === 'opaque')) {
        cache.put(request, response.clone());
      }
      return response;
    })
  );
});
