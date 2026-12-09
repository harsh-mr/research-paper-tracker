import { serveGithubJson } from '../../shared/edgeJson.ts';

const TECH_DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/tech-decks.json';

const EMPTY_TECH_FEED_PAYLOAD = JSON.stringify({
  version: 1,
  updatedAt: '',
  items: [],
});

/**
 * Serves curated Tech & HN Schema v2 editorial decks directly from GitHub `main`
 * (`data/tech-decks.json`) with a 5-minute Cloudflare edge cache and a last-good snapshot — matching `/api/decks`.
 * Scheduled runs of `update-tech-decks` commit & push `data/tech-decks.json` to `main`
 * so `quantafeed.com` refreshes automatically without needing a Pages rebuild.
 */
export const onRequestGet: PagesFunction = async (context) =>
  serveGithubJson({
    rawUrl: TECH_DECKS_RAW_URL,
    snapshotName: 'tech-decks',
    emptyPayload: EMPTY_TECH_FEED_PAYLOAD,
    isUsable: (data) => {
      const items = (data as { items?: unknown } | null)?.items;
      return Array.isArray(items) && items.length > 0;
    },
    waitUntil: (p) => context.waitUntil(p),
  });
