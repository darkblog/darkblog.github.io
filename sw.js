'use strict';

// ============================================================
// Blunder PWA Service Worker
// - HTML (صفحات و پست‌ها): Network-First + کش بسیار کوتاه‌مدت (۲ دقیقه)
// - تصاویر: Cache-First + کش بلندمدت (۳۰ روز)
// - فونت‌ها: Cache-First + کش متوسط (۷ روز)
// - سایر استاتیک (CSS/JS/JSON): Stale-While-Revalidate + کش متوسط
// ============================================================

const VERSION = 'v3';
const HTML_CACHE   = 'blunder-html-'   + VERSION;
const IMAGE_CACHE  = 'blunder-img-'    + VERSION;
const STATIC_CACHE = 'blunder-static-' + VERSION;

// ---------- مدت اعتبار کش (میلی‌ثانیه) ----------
const HTML_MAX_AGE   = 2  * 60 * 1000;                // ۲ دقیقه
const IMAGE_MAX_AGE  = 30 * 24 * 60 * 60 * 1000;      // ۳۰ روز
const STATIC_MAX_AGE =  7 * 24 * 60 * 60 * 1000;      // ۷ روز

// ---------- Install ----------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(HTML_CACHE).then((cache) => cache.add('/404.html').catch(() => {}))
  );
  self.skipWaiting();
});

// ---------- Activate ----------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => !k.endsWith(VERSION)).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// ---------- Helpers ----------
function isHTML(req) {
  return req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');
}
function isImage(req) {
  return req.destination === 'image' ||
    /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(new URL(req.url).pathname);
}
function isFont(req) {
  return req.destination === 'font' ||
    /\.(woff2?|ttf|otf)$/i.test(new URL(req.url).pathname);
}

// ذخیرهٔ پاسخ همراه با مهر زمانی
async function putWithAge(request, response, cacheName) {
  const cache = await caches.open(cacheName);

  // پاسخ‌های opaque (cross-origin بدون CORS) را نمی‌توان دستکاری کرد
  if (response.type === 'opaque') {
    await cache.put(request, response);
    return;
  }

  const headers = new Headers(response.headers);
  headers.set('sw-cached-at', String(Date.now()));
  const body = await response.blob();

  await cache.put(
    request,
    new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  );
}

// بازیابی از کش فقط اگر از مهر زمانی عبور نکرده باشد
async function getCachedWithAge(request, cacheName, maxAge) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (!cached) return null;
  if (cached.type === 'opaque') return cached;

  const stamp = cached.headers.get('sw-cached-at');
  if (!stamp) {
    await cache.delete(request);
    return null;
  }

  if (Date.now() - parseInt(stamp, 10) > maxAge) {
    await cache.delete(request);
    return null;
  }
  return cached;
}

// ---------- Fetch ----------
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isGoogleFont =
    url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

  if (!sameOrigin && !isGoogleFont) return;

  // ---------- ۱) تصاویر: Cache-First با کش بلندمدت ----------
  if (isImage(req)) {
    event.respondWith((async () => {
      const cached = await getCachedWithAge(req, IMAGE_CACHE, IMAGE_MAX_AGE);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.status === 200) {
          await putWithAge(req, res.clone(), IMAGE_CACHE).catch(() => {});
        }
        return res;
      } catch (e) {
        return (await caches.match('/blog/icon.svg')) ||
               new Response('', { status: 504 });
      }
    })());
    return;
  }

  // ---------- ۲) فونت‌ها: Cache-First با کش متوسط ----------
  if (isFont(req)) {
    event.respondWith((async () => {
      const cached = await getCachedWithAge(req, STATIC_CACHE, STATIC_MAX_AGE);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.status === 200) {
          await putWithAge(req, res.clone(), STATIC_CACHE).catch(() => {});
        }
        return res;
      } catch (e) {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  // ---------- ۳) HTML (صفحات و پست‌ها): Network-First + کش کوتاه ----------
  if (isHTML(req)) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.status === 200) {
          await putWithAge(req, res.clone(), HTML_CACHE).catch(() => {});
        }
        return res;
      } catch (e) {
        const cached = await getCachedWithAge(req, HTML_CACHE, HTML_MAX_AGE);
        if (cached) return cached;
        return (await caches.match('/404.html')) ||
               new Response('', { status: 504 });
      }
    })());
    return;
  }

  // ---------- ۴) سایر استاتیک: Stale-While-Revalidate ----------
  event.respondWith((async () => {
    const cached = await getCachedWithAge(req, STATIC_CACHE, STATIC_MAX_AGE);
    const network = fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          putWithAge(req, res.clone(), STATIC_CACHE).catch(() => {});
        }
        return res;
      })
      .catch(() => null);
    return cached || (await network) || new Response('', { status: 504 });
  })());
});
