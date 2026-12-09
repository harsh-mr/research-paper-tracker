import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { extractMetadataFromHtml, validateExternalHttpsUrl } from './shared/metaParser.ts';
import { extractArxivFiguresFromHtml, isValidArxivId } from './shared/arxivFigures.ts';
import { renderSeoHtml } from './shared/seo.ts';
import { resolveTechPostById } from './functions/api/post.ts';
import {
  computeBuildCacheVersion,
  renderServiceWorkerSource,
  selectPrecacheUrls,
} from './shared/pwaSw.ts';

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
      server.middlewares.use('/api/tech-feed', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const techPath = path.resolve(process.cwd(), 'data/tech-decks.json');
          if (fs.existsSync(techPath)) {
            res.end(fs.readFileSync(techPath, 'utf8'));
            return;
          }
        } catch {
          // fall through to empty payload
        }
        res.end(JSON.stringify({ version: 1, updatedAt: '', items: [] }));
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
      server.middlewares.use('/api/decks', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          const decksPath = path.resolve(process.cwd(), 'data/daily-decks.json');
          if (fs.existsSync(decksPath)) {
            res.end(fs.readFileSync(decksPath, 'utf8'));
            return;
          }
        } catch {
          // fall through to empty payload
        }
        res.end(JSON.stringify({ version: 1, updatedAt: '', decks: {} }));
      });
    },
  };
}

/** Dev mirror of functions/_middleware.ts: server-render `/` and `/?paper=<id>` from local decks. */
function devSeoPlugin(): Plugin {
  return {
    name: 'quanta-dev-seo',
    transformIndexHtml(html, ctx) {
      // Production builds keep the plain shell; Cloudflare rewrites it per request.
      if (!ctx.server) return html;
      const reqUrl = new URL(ctx.originalUrl ?? '/', 'http://localhost');
      if (reqUrl.pathname !== '/') return html;
      let decks = null;
      let techDecks = null;
      try {
        decks = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'data/daily-decks.json'), 'utf8'));
      } catch {
        // fall back to the plain shell
      }
      try {
        techDecks = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'data/tech-decks.json'), 'utf8'));
      } catch {
        // optional tech decks
      }
      return renderSeoHtml(html, reqUrl.searchParams.get('paper'), decks, techDecks);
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
