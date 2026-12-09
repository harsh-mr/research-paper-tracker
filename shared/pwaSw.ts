/**
 * Build-time Service Worker generator for Quanta Feed PWA.
 *
 * Pure ES2022 (no Node-only imports) so it typechecks cleanly under both the
 * client tsconfig and functions/tsconfig.json, and is unit-testable in Vitest.
 */

export const SHELL_PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
] as const;

const PRIMARY_LATIN_FONT_RE =
  /^\/assets\/(?:source-sans-3|source-serif-4|jetbrains-mono)-latin-wght-normal-[^/]+\.woff2$/i;

/**
 * Select critical app-shell assets from Vite's emitted bundle for install-time precaching.
 * Keeps install fast by precaching JS, CSS, and primary Latin WOFF2 variable fonts while
 * leaving KaTeX and non-Latin font subsets to lazy cache-first runtime caching.
 */
export function selectPrecacheUrls(bundleFileNames: readonly string[]): string[] {
  const urls = new Set<string>(SHELL_PRECACHE_URLS);

  for (const rawName of bundleFileNames) {
    const clean = rawName.replace(/^\/+/, '');
    if (!clean || clean.endsWith('.map')) continue;
    const urlPath = `/${clean}`;

    if (urlPath.startsWith('/assets/')) {
      if (urlPath.endsWith('.js') || urlPath.endsWith('.css') || PRIMARY_LATIN_FONT_RE.test(urlPath)) {
        urls.add(urlPath);
      }
    }
  }

  return Array.from(urls).sort();
}

/**
 * Deterministic 16-hex-char cache version derived from the sorted precache manifest
 * (two independent 32-bit FNV-1a passes so deploys with changed chunk hashes always
 * mint a fresh precache bucket without requiring Node's crypto module).
 */
export function computeBuildCacheVersion(precacheUrls: readonly string[]): string {
  const payload = [...precacheUrls].sort().join('\n');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const c = payload.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

export interface ServiceWorkerRenderOptions {
  version: string;
  precacheUrls: readonly string[];
}

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Offline — Quanta Feed</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #f6f5f0;
      color: #141413;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #0e0f11; color: #f3f2ec; }
      .card { background: #15171a; border-color: #282b31; }
      p { color: #939188; }
    }
    .card {
      max-width: 400px;
      width: 100%;
      background: #ffffff;
      border: 1px solid #ddd9ce;
      border-radius: 6px;
      padding: 28px 24px;
      text-align: center;
    }
    .mark {
      display: inline-block;
      width: 10px;
      height: 22px;
      border-radius: 2px;
      background: #d64218;
      margin-bottom: 14px;
    }
    h1 { font-size: 1.25rem; margin: 0 0 8px; font-weight: 700; }
    p { font-size: 0.92rem; line-height: 1.5; color: #65635b; margin: 0 0 20px; }
    button {
      border: none;
      border-radius: 4px;
      background: #d64218;
      color: #ffffff;
      font-size: 0.9rem;
      font-weight: 600;
      padding: 10px 18px;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="mark" aria-hidden="true"></div>
    <h1>You&rsquo;re offline</h1>
    <p>Quanta Feed needs a connection the first time it loads. Reconnect to fetch today&rsquo;s AI briefings and cache them for offline reading.</p>
    <button type="button" onclick="window.location.reload()">Try again</button>
  </main>
</body>
</html>`;

export function renderServiceWorkerSource({
  version,
  precacheUrls,
}: ServiceWorkerRenderOptions): string {
  const safeVersion = version.replace(/[^a-zA-Z0-9_-]/g, '');
  const precacheJson = JSON.stringify(precacheUrls, null, 2);
  const offlineHtmlJson = JSON.stringify(OFFLINE_FALLBACK_HTML);

  return `/* Quanta Feed Service Worker — build ${safeVersion} */
'use strict';

const CACHE_VERSION = ${JSON.stringify(safeVersion)};
const PRECACHE_PREFIX = 'qf-precache-';
const PRECACHE_NAME = PRECACHE_PREFIX + CACHE_VERSION;
const ASSET_CACHE = 'qf-assets-v1';
const API_CACHE = 'qf-api-v1';
const MEDIA_CACHE = 'qf-media-v1';
const ACTIVE_CACHES = new Set([PRECACHE_NAME, ASSET_CACHE, API_CACHE, MEDIA_CACHE]);

const PRECACHE_URLS = ${precacheJson};
const OFFLINE_FALLBACK_HTML = ${offlineHtmlJson};

const MAX_ASSET_ENTRIES = 140;
const MAX_MEDIA_ENTRIES = 45;

const BYPASS_PATHS = new Set([
  '/sw.js',
  '/robots.txt',
  '/sitemap.xml',
  '/sitemap-index.xml',
  '/llms.txt',
]);

const CACHEABLE_API_PATHS = new Set([
  '/api/decks',
  '/api/tech-feed',
  '/api/trending',
  '/api/paper-visuals',
]);

const STATIC_PUBLIC_PATHS = new Set([
  '/favicon.svg',
  '/manifest.webmanifest',
  '/og-image.png',
  '/og-feed-v2.png',
]);

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
  } catch {
    // Ignore cache maintenance errors
  }
}

async function isMeaningfulApiPayload(pathname, response) {
  try {
    const clone = response.clone();
    const data = await clone.json();
    if (pathname === '/api/decks') {
      return Boolean(data && typeof data === 'object' && data.decks && Object.keys(data.decks).length > 0);
    }
    if (pathname === '/api/tech-feed') {
      return Boolean(data && typeof data === 'object' && Array.isArray(data.items) && data.items.length > 0);
    }
    if (pathname === '/api/trending') {
      return Array.isArray(data) && data.length > 0;
    }
    if (pathname === '/api/paper-visuals') {
      return Boolean(data && typeof data === 'object' && Array.isArray(data.visuals));
    }
    return true;
  } catch {
    return false;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE_NAME);
      const shellReq = new Request('/', { cache: 'reload' });
      const otherUrls = PRECACHE_URLS.filter((u) => u !== '/');
      const [shellRes] = await Promise.all([
        fetch(shellReq),
        otherUrls.length > 0 ? cache.addAll(otherUrls) : Promise.resolve(),
      ]);
      if (!shellRes || !shellRes.ok) {
        throw new Error('Failed to precache app shell');
      }
      await cache.put('/', shellRes);
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('qf-') && !ACTIVE_CACHES.has(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && typeof data === 'object' && data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function handleNavigation(event, request, url) {
  try {
    const response = await fetch(request);
    if (
      response &&
      response.ok &&
      url.pathname === '/' &&
      url.search === '' &&
      (response.headers.get('content-type') || '').includes('text/html')
    ) {
      const copy = response.clone();
      event.waitUntil(caches.open(PRECACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {}));
    }
    return response;
  } catch {
    const precache = await caches.open(PRECACHE_NAME);
    const cachedShell = (await precache.match('/')) || (await caches.match('/'));
    if (cachedShell) {
      return cachedShell;
    }
    return new Response(OFFLINE_FALLBACK_HTML, {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
}

async function handleCacheableApi(event, request, url) {
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const meaningful = await isMeaningfulApiPayload(url.pathname, response);
      if (meaningful) {
        const copy = response.clone();
        event.waitUntil(cache.put(request, copy).catch(() => {}));
        return response;
      }
      const cached = await cache.match(request);
      if (cached) return cached;
      return response;
    }
    if (response && response.status >= 500) {
      const cached = await cache.match(request);
      if (cached) return cached;
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw new Error('Offline and no cached API payload available');
  }
}

async function handleImmutableAsset(event, request) {
  const precache = await caches.open(PRECACHE_NAME);
  const precached = await precache.match(request);
  if (precached) return precached;

  const assetCache = await caches.open(ASSET_CACHE);
  const cached = await assetCache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok) {
    const copy = response.clone();
    event.waitUntil(
      assetCache
        .put(request, copy)
        .then(() => trimCache(ASSET_CACHE, MAX_ASSET_ENTRIES))
        .catch(() => {}),
    );
  }
  return response;
}

async function handleStaleWhileRevalidate(event, request, cacheName, maxEntries, allowOpaque) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then((response) => {
      if (response && (response.ok || (allowOpaque && response.type === 'opaque'))) {
        return cache
          .put(request, response.clone())
          .then(() => trimCache(cacheName, maxEntries))
          .catch(() => {})
          .then(() => response);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return cached;
  }

  const fresh = await networkPromise;
  if (fresh) return fresh;
  return new Response('', { status: 504, statusText: 'Offline' });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin) {
    if (BYPASS_PATHS.has(url.pathname)) return;

    if (request.mode === 'navigate') {
      if (url.pathname.startsWith('/api/')) return;
      event.respondWith(handleNavigation(event, request, url));
      return;
    }

    if (CACHEABLE_API_PATHS.has(url.pathname)) {
      event.respondWith(handleCacheableApi(event, request, url));
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      return;
    }

    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(handleImmutableAsset(event, request));
      return;
    }

    if (url.pathname.startsWith('/icons/') || STATIC_PUBLIC_PATHS.has(url.pathname)) {
      event.respondWith(handleStaleWhileRevalidate(event, request, ASSET_CACHE, MAX_ASSET_ENTRIES, false));
      return;
    }

    return;
  }

  // Cache viewed paper figures / editorial images for offline reading (bounded LRU)
  if (url.protocol === 'https:' && request.destination === 'image') {
    event.respondWith(handleStaleWhileRevalidate(event, request, MEDIA_CACHE, MAX_MEDIA_ENTRIES, true));
  }
});
`;
}
