import {
  FRESH_TTL_SECONDS,
  jsonHeaders,
  loadGithubJson,
  serveGithubJson,
} from '../../shared/edgeJson.ts';
import {
  parseFeedQuery,
  queryTechFeedPayload,
  type CuratedTechPayload,
} from '../../shared/feedPagination.ts';

const TECH_DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/tech-decks.json';

const EMPTY_TECH_FEED_PAYLOAD = JSON.stringify({
  version: 1,
  updatedAt: '',
  items: [],
});

function hasTechItems(data: unknown): boolean {
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) && items.length > 0;
}

/**
 * Serves curated Tech & HN Schema v2 editorial decks directly from GitHub `main`
 * (`data/tech-decks.json`) with a 5-minute Cloudflare edge cache and a last-good snapshot — matching `/api/decks`.
 *
 * Supports optional query parameters to avoid shipping the entire archive to browsers:
 *   - `?id=<postId>`                   single item lookup (404 when not found)
 *   - `?ids=<id1>,<id2>,...`           batch item lookup (up to 100 IDs)
 *   - `?limit=<1..100>&offset=<0..>`   paginated newest-first slice (+ optional `&topic=`)
 *   - no query params                  full file pass-through (backwards compatible)
 */
export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const query = parseFeedQuery(url.searchParams);
  const options = {
    rawUrl: TECH_DECKS_RAW_URL,
    snapshotName: 'tech-decks',
    emptyPayload: EMPTY_TECH_FEED_PAYLOAD,
    isUsable: hasTechItems,
    waitUntil: (p: Promise<unknown>) => context.waitUntil(p),
  };

  if (!query.hasQuery) {
    return serveGithubJson(options);
  }

  const loaded = await loadGithubJson<CuratedTechPayload>(options);
  if (!loaded) {
    return new Response(EMPTY_TECH_FEED_PAYLOAD, {
      status: 503,
      headers: jsonHeaders('no-store', { 'retry-after': '60' }),
    });
  }

  const result = queryTechFeedPayload(loaded.data, url.searchParams);
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: loaded.stale
      ? jsonHeaders('public, max-age=60', { 'x-quanta-stale': '1' })
      : jsonHeaders(`public, max-age=${FRESH_TTL_SECONDS}`),
  });
};
