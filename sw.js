const STATIC_CACHE = 'echidna-static-v27';
const IMAGE_CACHE = 'echidna-images-v16';

// Core shell only — backgrounds, wardrobe outfits, JP classroom images/packs, and Live2D PNGs are lazily cached on demand.
const STATIC_SHELL = [
  '/',
  '/manifest.json',
  '/css/style.css?v=20261224s',
  '/js/live2d-controller.js?v=20261224s',
  '/js/wardrobe.js?v=20261224s',
  '/js/calendar.js?v=20261224s',
  '/js/app.js?v=20261224s',
  '/js/jp-classroom.js?v=20261224s',
  '/assets/firebase-client.js?v=20261224s',
  '/data/greetings.json',
  '/data/outfits.json',
  '/images/icons/app_icon_192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE && key !== IMAGE_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;

  // Never intercept Range requests or MP4 video streams so iOS Safari 206 Partial Content works natively
  if (request.headers.has('range') || url.pathname.endsWith('.mp4')) return;

  // Cache-first for scene/outfit/icon images and Live2D part/skin textures once lazily loaded
  if (
    url.pathname.startsWith('/images/') ||
    url.pathname.startsWith('/live2d/echidna/parts/') ||
    (url.pathname.startsWith('/live2d/echidna/skins/') && url.pathname.endsWith('.png'))
  ) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.status === 200) {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // Network-first (bypassing stale HTTP cache) with offline fallback for HTML, CSS, JS, and JSON data
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
