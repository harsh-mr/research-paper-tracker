import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeBuildCacheVersion,
  renderServiceWorkerSource,
  selectPrecacheUrls,
} from '../../../shared/pwaSw';
import {
  THEME_COLOR_DARK,
  THEME_COLOR_LIGHT,
  detectInstallPlatform,
  detectIosSafari,
  extractSharedImportInput,
  hasImportActionParam,
  stripPwaLaunchParams,
  syncThemeColorMeta,
} from '../pwa';

const ROOT_DIR = path.resolve(__dirname, '../../..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  // PNG 8-byte signature
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('PWA Service Worker generator', () => {
  it('selects critical shell JS, CSS, and primary Latin WOFF2 fonts while excluding heavy/legacy fonts', () => {
    const bundleFiles = [
      'index.html',
      'assets/index-ABC123.js',
      'assets/SwipeDeck-DEF456.js',
      'assets/index-XYZ789.css',
      'assets/index-ABC123.js.map',
      'assets/source-sans-3-latin-wght-normal-AAA.woff2',
      'assets/source-serif-4-latin-wght-normal-BBB.woff2',
      'assets/jetbrains-mono-latin-wght-normal-CCC.woff2',
      'assets/source-sans-3-cyrillic-wght-normal-DDD.woff2',
      'assets/KaTeX_Main-Regular-EEE.woff2',
      'assets/KaTeX_Main-Regular-EEE.woff',
      'assets/KaTeX_Main-Regular-EEE.ttf',
    ];

    const selected = selectPrecacheUrls(bundleFiles);

    expect(selected).toContain('/');
    expect(selected).toContain('/manifest.webmanifest');
    expect(selected).toContain('/favicon.svg');
    expect(selected).toContain('/icons/icon-192.png');
    expect(selected).toContain('/assets/index-ABC123.js');
    expect(selected).toContain('/assets/SwipeDeck-DEF456.js');
    expect(selected).toContain('/assets/index-XYZ789.css');
    expect(selected).toContain('/assets/source-sans-3-latin-wght-normal-AAA.woff2');
    expect(selected).toContain('/assets/source-serif-4-latin-wght-normal-BBB.woff2');
    expect(selected).toContain('/assets/jetbrains-mono-latin-wght-normal-CCC.woff2');

    expect(selected).not.toContain('/assets/index-ABC123.js.map');
    expect(selected).not.toContain('/assets/source-sans-3-cyrillic-wght-normal-DDD.woff2');
    expect(selected).not.toContain('/assets/KaTeX_Main-Regular-EEE.woff2');
    expect(selected).not.toContain('/assets/KaTeX_Main-Regular-EEE.woff');
    expect(selected).not.toContain('/assets/KaTeX_Main-Regular-EEE.ttf');
  });

  it('computes a deterministic, order-independent cache version that changes on asset updates', () => {
    const a = ['/', '/assets/index-111.js', '/assets/index-222.css'];
    const b = ['/assets/index-222.css', '/', '/assets/index-111.js'];
    const c = ['/', '/assets/index-999.js', '/assets/index-222.css'];

    const va = computeBuildCacheVersion(a);
    const vb = computeBuildCacheVersion(b);
    const vc = computeBuildCacheVersion(c);

    expect(va).toMatch(/^[0-9a-f]{16}$/);
    expect(va).toBe(vb);
    expect(va).not.toBe(vc);
  });

  it('renders syntactically valid Service Worker JavaScript with precache manifest and SKIP_WAITING support', () => {
    const precacheUrls = ['/', '/assets/index-123.js', '/assets/index-456.css'];
    const version = computeBuildCacheVersion(precacheUrls);
    const source = renderServiceWorkerSource({ version, precacheUrls });

    // Parsing with Function verifies there are no syntax errors in the generated SW
    expect(() => new Function(source)).not.toThrow();
    expect(source).toContain(`const CACHE_VERSION = "${version}"`);
    expect(source).toContain('"/assets/index-123.js"');
    expect(source).toContain('SKIP_WAITING');
    expect(source).toContain('/api/decks');
    expect(source).toContain('/api/tech-feed');
    expect(source).toContain('/api/catalog');
    expect(source).toContain('/api/trending');
  });

  it('executes install, activate cleanup, SKIP_WAITING, and offline navigation/API fallbacks', async () => {
    const precacheUrls = ['/', '/assets/index-123.js'];
    const version = computeBuildCacheVersion(precacheUrls);
    const source = renderServiceWorkerSource({ version, precacheUrls });

    const store = new Map<string, Map<string, Response>>();
    store.set('qf-precache-oldversion', new Map([['/', new Response('old')]]));
    store.set('qf-api-v1', new Map());

    const makeCache = (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      const bucket = store.get(name)!;
      const keyOf = (req: RequestInfo | URL) =>
        typeof req === 'string' ? new URL(req, 'https://quantafeed.com').toString() : req instanceof URL ? req.toString() : req.url;
      return {
        async match(req: RequestInfo | URL) {
          return bucket.get(keyOf(req))?.clone();
        },
        async put(req: RequestInfo | URL, res: Response) {
          bucket.set(keyOf(req), res.clone());
        },
        async addAll(urls: string[]) {
          for (const u of urls) {
            const res = await mockFetch(new Request(new URL(u, 'https://quantafeed.com')));
            bucket.set(keyOf(u), res.clone());
          }
        },
        async keys() {
          return Array.from(bucket.keys()).map((u) => new Request(u));
        },
        async delete(req: RequestInfo | URL) {
          return bucket.delete(keyOf(req));
        },
      };
    };

    const mockCaches = {
      async open(name: string) {
        return makeCache(name);
      },
      async keys() {
        return Array.from(store.keys());
      },
      async delete(name: string) {
        return store.delete(name);
      },
      async match(req: RequestInfo | URL) {
        for (const name of store.keys()) {
          const hit = await makeCache(name).match(req);
          if (hit) return hit;
        }
        return undefined;
      },
    };

    let online = true;
    let emptyOutage = false;
    const mockFetch = async (input: RequestInfo | URL): Promise<Response> => {
      if (!online) throw new TypeError('NetworkError');
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const pathname = new URL(url, 'https://quantafeed.com').pathname;
      if (pathname === '/') {
        return new Response('<!doctype html><div id="root"></div>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      if (pathname === '/assets/index-123.js') {
        return new Response('console.log("ok")', {
          status: 200,
          headers: { 'content-type': 'application/javascript' },
        });
      }
      if (pathname === '/api/decks') {
        const body = emptyOutage
          ? JSON.stringify({ version: 2, decks: {} })
          : JSON.stringify({ version: 2, decks: { '2612.00001': { arxivId: '2612.00001' } } });
        return new Response(body, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const listeners = new Map<string, (event: unknown) => void>();
    let skipWaitingCalled = false;
    let clientsClaimCalled = false;

    const mockSelf = {
      location: new URL('https://quantafeed.com/sw.js'),
      clients: {
        claim: async () => {
          clientsClaimCalled = true;
        },
      },
      skipWaiting: () => {
        skipWaitingCalled = true;
      },
      addEventListener: (type: string, fn: (event: unknown) => void) => {
        listeners.set(type, fn);
      },
    };

    class SwRequest extends Request {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        const resolved =
          typeof input === 'string' && input.startsWith('/')
            ? new URL(input, 'https://quantafeed.com').toString()
            : input;
        super(resolved, init);
      }
    }

    const runSw = new Function('self', 'caches', 'fetch', 'Request', 'Response', 'URL', source);
    runSw(mockSelf, mockCaches, mockFetch, SwRequest, Response, URL);

    const runExtendable = async (type: string, extra: Record<string, unknown> = {}) => {
      const pending: Promise<unknown>[] = [];
      let responded: Promise<Response> | undefined;
      listeners.get(type)?.({
        ...extra,
        waitUntil: (p: Promise<unknown>) => pending.push(p),
        respondWith: (p: Promise<Response>) => {
          responded = p;
        },
      });
      const result = responded ? await responded : undefined;
      await Promise.all(pending);
      return result;
    };

    // 1. Install precaches shell + hashed JS
    await runExtendable('install');
    expect(store.has(`qf-precache-${version}`)).toBe(true);
    expect(store.get(`qf-precache-${version}`)?.has('https://quantafeed.com/')).toBe(true);
    expect(store.get(`qf-precache-${version}`)?.has('https://quantafeed.com/assets/index-123.js')).toBe(true);

    // 2. Activate removes old precache but keeps runtime API cache
    await runExtendable('activate');
    expect(store.has('qf-precache-oldversion')).toBe(false);
    expect(store.has('qf-api-v1')).toBe(true);
    expect(clientsClaimCalled).toBe(true);

    // 3. Message SKIP_WAITING triggers skipWaiting()
    listeners.get('message')?.({ data: { type: 'SKIP_WAITING' } });
    expect(skipWaitingCalled).toBe(true);

    // 4. Online /api/decks caches meaningful payload; outage & offline return cached payload
    const apiReq = new Request('https://quantafeed.com/api/decks');
    const freshApi = await runExtendable('fetch', { request: apiReq });
    expect(await freshApi?.text()).toContain('2612.00001');

    emptyOutage = true;
    const outageApi = await runExtendable('fetch', { request: apiReq });
    expect(await outageApi?.text()).toContain('2612.00001');
    emptyOutage = false;

    // 5. Offline navigation & API fall back cleanly to caches
    online = false;
    const offlineApi = await runExtendable('fetch', { request: apiReq });
    expect(await offlineApi?.text()).toContain('2612.00001');

    const navReq = {
      url: 'https://quantafeed.com/?paper=2612.00001',
      method: 'GET',
      mode: 'navigate',
      destination: 'document',
    };
    const offlineNav = await runExtendable('fetch', { request: navReq });
    expect(offlineNav?.status).toBe(200);
    expect(await offlineNav?.text()).toContain('<div id="root"></div>');
  });
});

describe('PWA client helpers', () => {
  it('extracts share target URLs, arXiv IDs, and DOIs cleanly', () => {
    expect(
      extractSharedImportInput('?share=1&share_url=https%3A%2F%2Farxiv.org%2Fabs%2F2612.04464'),
    ).toBe('https://arxiv.org/abs/2612.04464');

    expect(
      extractSharedImportInput(
        '?share=1&share_text=Check+out+this+paper+https%3A%2F%2Farxiv.org%2Fpdf%2F2501.12345.pdf.',
      ),
    ).toBe('https://arxiv.org/pdf/2501.12345.pdf');

    expect(extractSharedImportInput('?share=1&share_text=Reading+arXiv%3A2408.01234v2+today')).toBe(
      '2408.01234v2',
    );

    expect(extractSharedImportInput('?share=1&share_text=DOI+10.48550%2FarXiv.1706.03762.')).toBe(
      '10.48550/arXiv.1706.03762',
    );

    expect(extractSharedImportInput('?paper=2612.04464')).toBeNull();
  });

  it('detects import shortcut param and strips one-shot PWA launch params without touching paper links', () => {
    expect(hasImportActionParam('?action=import')).toBe(true);
    expect(hasImportActionParam('?action=other')).toBe(false);

    expect(
      stripPwaLaunchParams({
        pathname: '/',
        search: '?share=1&share_url=https%3A%2F%2Farxiv.org%2Fabs%2F2612.04464&paper=2612.04464',
        hash: '#feed',
      }),
    ).toBe('/?paper=2612.04464#feed');

    expect(
      stripPwaLaunchParams({
        pathname: '/',
        search: '?action=import',
        hash: '',
      }),
    ).toBe('/');
  });

  it('identifies iOS Safari accurately without matching iOS Chrome or desktop Safari', () => {
    expect(
      detectIosSafari({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
      }),
    ).toBe(true);

    expect(
      detectIosSafari({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
      }),
    ).toBe(false);

    expect(
      detectIosSafari({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      }),
    ).toBe(false);

    expect(
      detectIosSafari({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it('classifies mobile and desktop install platforms accurately', () => {
    expect(
      detectInstallPlatform({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
      }),
    ).toBe('ios-safari');

    expect(
      detectInstallPlatform({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
      }),
    ).toBe('ios-chrome');

    expect(
      detectInstallPlatform({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      }),
    ).toBe('ios-other');

    expect(
      detectInstallPlatform({
        userAgent:
          'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      }),
    ).toBe('android');

    expect(
      detectInstallPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      }),
    ).toBe('desktop');
  });

  it('syncs the theme-color meta element on theme changes', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#ffffff" />';
    syncThemeColorMeta('dark', document);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_COLOR_DARK,
    );
    syncThemeColorMeta('light', document);
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      THEME_COLOR_LIGHT,
    );
  });
});

describe('PWA manifest, icons, HTML, and headers contract', () => {
  it('ships a complete installable manifest with verified PNG and maskable icons on disk', () => {
    const manifestPath = path.join(PUBLIC_DIR, 'manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
      shortcuts: Array<{ name: string; url: string }>;
      share_target: { action: string; method: string; params: Record<string, string> };
    };

    expect(manifest.id).toBe('/');
    expect(manifest.name).toBe('Quanta Feed');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.shortcuts.length).toBeGreaterThanOrEqual(3);
    expect(manifest.share_target.action).toBe('/?share=1');

    const pngIcons = manifest.icons.filter((icon) => icon.type === 'image/png');
    expect(pngIcons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
    expect(pngIcons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(pngIcons.some((i) => i.sizes === '192x192' && i.purpose === 'maskable')).toBe(true);
    expect(pngIcons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);

    for (const icon of manifest.icons) {
      const diskPath = path.join(PUBLIC_DIR, icon.src.replace(/^\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      if (icon.type === 'image/png') {
        const [w, h] = icon.sizes.split('x').map(Number);
        expect(readPngDimensions(diskPath)).toEqual({ width: w, height: h });
      }
    }

    const appleIconPath = path.join(PUBLIC_DIR, 'icons/apple-touch-icon.png');
    expect(fs.existsSync(appleIconPath)).toBe(true);
    expect(readPngDimensions(appleIconPath)).toEqual({ width: 180, height: 180 });
  });

  it('wires PWA meta tags in index.html and cache headers in public/_headers', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
    expect(html).toContain('<meta name="theme-color" content="#ffffff" />');
    expect(html).toContain('__quantaDeferredInstallPrompt');

    const headers = fs.readFileSync(path.join(PUBLIC_DIR, '_headers'), 'utf8');
    expect(headers).toContain('/sw.js');
    expect(headers).toContain('Cache-Control: no-cache, no-store, must-revalidate');
    expect(headers).toContain('/manifest.webmanifest');
    expect(headers).toContain('Content-Type: application/manifest+json; charset=utf-8');
  });
});
