import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { extractMetadataFromHtml, validateExternalHttpsUrl } from './shared/metaParser.ts';
import { extractArxivFiguresFromHtml, isValidArxivId } from './shared/arxivFigures.ts';
import {
  buildWeeklyRoundup,
  isValidWeeklyDate,
  listWeeklyEditionDates,
  renderTopicRssXml,
  renderWeeklyBody,
  renderWeeklyHead,
  renderWeeklyMarkdown,
  renderWeeklyRssXml,
} from './shared/roundup.ts';
import {
  findSeoCollectionPage,
  injectSeo,
  renderCollectionMarkdown,
  renderNotFoundHtml,
  renderSeoHtml,
  sortedDecks,
  sortedTechItems,
  type CuratedTechFile,
} from './shared/seo.ts';
import type { DailyDecksFile } from './src/types/paper.ts';
import { resolveTechPostById } from './functions/api/post.ts';
import {
  buildCatalogIndex,
  parseFeedQuery,
  queryDecksPayload,
  queryTechFeedPayload,
  type CuratedTechPayload,
} from './shared/feedPagination.ts';
import {
  computeBuildCacheVersion,
  renderServiceWorkerSource,
  selectPrecacheUrls,
} from './shared/pwaSw.ts';

function readLocalDecks(): DailyDecksFile | null {
  try {
    return JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/daily-decks.json'), 'utf8'),
    ) as DailyDecksFile;
  } catch {
    return null;
  }
}

function readLocalTechDecks(): CuratedTechFile | null {
  try {
    return JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/tech-decks.json'), 'utf8'),
    ) as CuratedTechFile;
  } catch {
    return null;
  }
}

function readLocalTechPayload(): CuratedTechPayload | null {
  try {
    return JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'data/tech-decks.json'), 'utf8'),
    ) as CuratedTechPayload;
  } catch {
    return null;
  }
}

function devPostPlugin(): Plugin {
  return {
    name: 'quanta-feed-dev-post',
    configureServer(server) {
      server.middlewares.use('/api/post', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const id = (reqUrl.searchParams.get('id') ?? '').trim();
          if (!id) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Missing post id.' }));
            return;
          }
          const localTech = readLocalTechPayload();
          if (localTech) {
            const localMatch = queryTechFeedPayload(localTech, new URLSearchParams({ id }));
            if (localMatch.status === 200 && localMatch.body.items[0]) {
              res.statusCode = 200;
              res.end(JSON.stringify({ item: localMatch.body.items[0] }));
              return;
            }
          }
          const item = await resolveTechPostById(id, { enrich: true });
          res.statusCode = item ? 200 : 404;
          res.end(JSON.stringify({ item }));
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({ item: null }));
        }
      });
    },
  };
}

function devTechFeedPlugin(): Plugin {
  return {
    name: 'quanta-feed-dev-tech-feed',
    configureServer(server) {
      server.middlewares.use('/api/tech-feed', (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const query = parseFeedQuery(reqUrl.searchParams);
          if (!query.hasQuery) {
            const techPath = path.resolve(process.cwd(), 'data/tech-decks.json');
            if (fs.existsSync(techPath)) {
              res.statusCode = 200;
              res.end(fs.readFileSync(techPath, 'utf8'));
              return;
            }
          } else {
            const payload = readLocalTechPayload();
            if (payload) {
              const { status, body } = queryTechFeedPayload(payload, reqUrl.searchParams);
              res.statusCode = status;
              res.end(JSON.stringify(body));
              return;
            }
          }
        } catch {
          // fall through to empty payload
        }
        res.statusCode = 200;
        res.end(JSON.stringify({ version: 1, updatedAt: '', items: [], total: 0, offset: 0, limit: 0, hasMore: false }));
      });
    },
  };
}

function devPaperVisualsPlugin(): Plugin {
  return {
    name: 'quanta-feed-dev-paper-visuals',
    configureServer(server) {
      server.middlewares.use('/api/paper-visuals', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const rawId = (reqUrl.searchParams.get('id') ?? '').trim();
          if (!rawId || !isValidArxivId(rawId)) {
            res.statusCode = 400;
            res.end(JSON.stringify({ visuals: [] }));
            return;
          }
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          try {
            const targetUrl = `https://arxiv.org/html/${encodeURIComponent(rawId)}`;
            const upstream = await fetch(targetUrl, {
              redirect: 'follow',
              signal: controller.signal,
              headers: {
                'User-Agent': 'QuantaFeed/1.0 (dev)',
                Accept: 'text/html, application/xhtml+xml',
              },
            });
            if (!upstream.ok) {
              res.statusCode = 200;
              res.end(JSON.stringify({ visuals: [] }));
              return;
            }
            const html = (await upstream.text()).slice(0, 384 * 1024);
            const visuals = extractArxivFiguresFromHtml(html, upstream.url || targetUrl, 2);
            res.statusCode = 200;
            res.end(JSON.stringify({ visuals }));
          } finally {
            clearTimeout(timer);
          }
        } catch {
          res.statusCode = 200;
          res.end(JSON.stringify({ visuals: [] }));
        }
      });
    },
  };
}

function devDecksPlugin(): Plugin {
  return {
    name: 'quanta-feed-dev-decks',
    configureServer(server) {
      server.middlewares.use('/api/decks', (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const query = parseFeedQuery(reqUrl.searchParams);
          if (!query.hasQuery) {
            const decksPath = path.resolve(process.cwd(), 'data/daily-decks.json');
            if (fs.existsSync(decksPath)) {
              res.statusCode = 200;
              res.end(fs.readFileSync(decksPath, 'utf8'));
              return;
            }
          } else {
            const decksFile = readLocalDecks();
            if (decksFile) {
              const { status, body } = queryDecksPayload(decksFile, reqUrl.searchParams);
              res.statusCode = status;
              res.end(JSON.stringify(body));
              return;
            }
          }
        } catch {
          // fall through to empty payload
        }
        res.statusCode = 200;
        res.end(JSON.stringify({ version: 2, updatedAt: '', decks: {}, order: [], total: 0, offset: 0, limit: 0, hasMore: false }));
      });
    },
  };
}

function devCatalogPlugin(): Plugin {
  return {
    name: 'quanta-feed-dev-catalog',
    configureServer(server) {
      server.middlewares.use('/api/catalog', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const catalog = buildCatalogIndex(readLocalDecks(), readLocalTechPayload());
          res.end(JSON.stringify(catalog));
        } catch {
          res.end(JSON.stringify({ version: 1, updatedAt: '', total: 0, paperCount: 0, techCount: 0, items: [] }));
        }
      });
    },
  };
}

function devPrefersMarkdown(acceptHeader: string | string[] | undefined): boolean {
  const accept = (Array.isArray(acceptHeader) ? acceptHeader.join(',') : acceptHeader ?? '').toLowerCase();
  return accept.includes('text/markdown') && !accept.includes('text/html');
}

/** Dev mirror of functions/_middleware.ts and RSS Functions: server-render `/`, pillar/topic routes, `/weekly`, RSS feeds, real 404s, and `/?paper=<id>`. */
function devSeoPlugin(): Plugin {
  return {
    name: 'quanta-dev-seo',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const reqUrl = new URL(req.url ?? '/', 'http://localhost');
        const pathname = reqUrl.pathname;
        const lower = pathname.toLowerCase();

        if (lower === '/weekly/rss.xml') {
          const xml = renderWeeklyRssXml(readLocalDecks());
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
          res.end(req.method === 'HEAD' ? undefined : xml);
          return;
        }

        const topicRssMatch = lower.match(/^\/topics\/([^/]+)\/rss\.xml$/);
        if (topicRssMatch?.[1]) {
          let slug = '';
          try {
            slug = decodeURIComponent(topicRssMatch[1]).trim().toLowerCase();
          } catch {
            slug = '';
          }
          const page = slug ? findSeoCollectionPage(`/topics/${slug}`) : undefined;
          if (!page || page.kind !== 'topic') {
            res.statusCode = 404;
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('X-Robots-Tag', 'noindex, nofollow');
            res.end(req.method === 'HEAD' ? undefined : renderNotFoundHtml(pathname));
            return;
          }
          const xml = renderTopicRssXml(page, readLocalDecks(), readLocalTechDecks(), 40);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
          res.end(req.method === 'HEAD' ? undefined : xml);
          return;
        }

        if (lower.startsWith('/topics/') && !findSeoCollectionPage(pathname)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.end(req.method === 'HEAD' ? undefined : renderNotFoundHtml(pathname));
          return;
        }

        if (lower === '/weekly' || lower === '/weekly/' || lower.startsWith('/weekly/')) {
          let weekEnding: string | undefined;
          if (lower.startsWith('/weekly/') && lower !== '/weekly/') {
            const segment = pathname.slice('/weekly/'.length).replace(/\/+$/, '');
            if (!isValidWeeklyDate(segment)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.setHeader('X-Robots-Tag', 'noindex, nofollow');
              res.end(req.method === 'HEAD' ? undefined : renderNotFoundHtml(pathname));
              return;
            }
            weekEnding = segment;
          }

          if (devPrefersMarkdown(req.headers.accept)) {
            const roundup = buildWeeklyRoundup(
              readLocalDecks(),
              weekEnding ? { weekEnding } : undefined,
            );
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            if (reqUrl.searchParams.size > 0) {
              res.setHeader('X-Robots-Tag', 'noindex, follow');
            }
            res.end(req.method === 'HEAD' ? undefined : renderWeeklyMarkdown(roundup));
            return;
          }

          if (reqUrl.searchParams.size > 0) {
            res.setHeader('X-Robots-Tag', 'noindex, follow');
          }
          next();
          return;
        }

        const collectionPage = pathname !== '/' ? findSeoCollectionPage(pathname) : undefined;
        if (collectionPage) {
          if (devPrefersMarkdown(req.headers.accept)) {
            const decks = sortedDecks(readLocalDecks());
            const techItems = sortedTechItems(readLocalTechDecks());
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
            if (reqUrl.searchParams.size > 0) {
              res.setHeader('X-Robots-Tag', 'noindex, follow');
            }
            res.end(
              req.method === 'HEAD'
                ? undefined
                : renderCollectionMarkdown(collectionPage, decks, techItems),
            );
            return;
          }
          if (reqUrl.searchParams.size > 0) {
            res.setHeader('X-Robots-Tag', 'noindex, follow');
          }
        }

        next();
      });
    },
    transformIndexHtml(html, ctx) {
      // Production builds keep the plain shell; Cloudflare rewrites it per request.
      if (!ctx.server) return html;
      const reqUrl = new URL(ctx.originalUrl ?? '/', 'http://localhost');
      const pathname = reqUrl.pathname;
      const lower = pathname.toLowerCase();
      const decks = readLocalDecks();
      const techDecks = readLocalTechDecks();

      if (lower === '/weekly' || lower === '/weekly/' || lower.startsWith('/weekly/')) {
        const segment =
          lower.startsWith('/weekly/') && lower !== '/weekly/'
            ? pathname.slice('/weekly/'.length).replace(/\/+$/, '')
            : undefined;
        if (!segment || isValidWeeklyDate(segment)) {
          const roundup = buildWeeklyRoundup(decks, segment ? { weekEnding: segment } : undefined);
          return injectSeo(html, {
            head: renderWeeklyHead(roundup),
            body: renderWeeklyBody(roundup, listWeeklyEditionDates(decks)),
          });
        }
      }

      return renderSeoHtml(html, reqUrl.searchParams.get('paper'), decks, techDecks, pathname);
    },
  };
}

function devFetchMetaPlugin(): Plugin {
  return {
    name: 'quanta-feed-dev-fetch-meta',
    configureServer(server) {
      server.middlewares.use('/api/fetch-meta', async (req, res) => {
        try {
          const reqUrl = new URL(req.url ?? '', 'http://localhost');
          const rawTarget = reqUrl.searchParams.get('url');
          if (!rawTarget) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Missing required url query parameter.' }));
            return;
          }

          const validated = validateExternalHttpsUrl(rawTarget);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const upstream = await fetch(validated.toString(), {
              redirect: 'follow',
              signal: controller.signal,
              headers: {
                'User-Agent': 'QuantaFeed/1.0 (dev)',
                Accept: 'text/html, application/xhtml+xml',
              },
            });
            if (!upstream.ok) {
              res.statusCode = 502;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: `Target returned HTTP ${upstream.status}` }));
              return;
            }
            const html = (await upstream.text()).slice(0, 512 * 1024);
            const metadata = extractMetadataFromHtml(html, upstream.url || validated.toString());
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(metadata));
          } finally {
            clearTimeout(timer);
          }
        } catch (err) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Failed to extract metadata',
            }),
          );
        }
      });
    },
  };
}

function pwaServiceWorkerPlugin(): Plugin {
  return {
    name: 'quanta-feed-pwa-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const precacheUrls = selectPrecacheUrls(Object.keys(bundle));
      const version = computeBuildCacheVersion(precacheUrls);
      const source = renderServiceWorkerSource({ version, precacheUrls });
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source,
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    devDecksPlugin(),
    devCatalogPlugin(),
    devFetchMetaPlugin(),
    devPaperVisualsPlugin(),
    devTechFeedPlugin(),
    devSeoPlugin(),
    devPostPlugin(),
    pwaServiceWorkerPlugin(),
  ],
  server: {
    proxy: {
      '/api/arxiv': {
        target: 'https://export.arxiv.org',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/arxiv/, '/api/query'),
      },
      '/api/trending': {
        target: 'https://huggingface.co',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/trending/, '/api/daily_papers'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
