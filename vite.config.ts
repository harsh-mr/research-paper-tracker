import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { extractMetadataFromHtml, validateExternalHttpsUrl } from './shared/metaParser.ts';

function devDecksPlugin(): Plugin {
  return {
    name: 'offprint-dev-decks',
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

function devFetchMetaPlugin(): Plugin {
  return {
    name: 'offprint-dev-fetch-meta',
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
                'User-Agent': 'OffprintPaperTracker/1.0 (dev)',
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

export default defineConfig({
  plugins: [react(), devDecksPlugin(), devFetchMetaPlugin()],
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
