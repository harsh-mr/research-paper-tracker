import {
  FRESH_TTL_SECONDS,
  jsonHeaders,
  loadGithubJson,
  serveGithubJson,
} from '../../shared/edgeJson.ts';
import { parseFeedQuery, queryDecksPayload } from '../../shared/feedPagination.ts';
import type { DailyDecksFile } from '../../src/types/paper.ts';

const DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/daily-decks.json';

const EMPTY_DECKS_PAYLOAD = JSON.stringify({
  version: 2,
  updatedAt: '',
  decks: {},
});

function hasDecks(data: unknown): boolean {
  const decks = (data as { decks?: unknown } | null)?.decks;
  return Boolean(decks) && typeof decks === 'object' && Object.keys(decks as object).length > 0;
}

/**
 * Curated paper decks from GitHub `main` (`data/daily-decks.json`), edge-cached for
 * 5 minutes, with a last-good snapshot if GitHub is unavailable.
 *
 * Supports optional query parameters to avoid shipping the entire archive to browsers:
 *   - `?id=<arxivId>`                  single deck lookup (404 when not curated)
 *   - `?ids=<id1>,<id2>,...`           batch deck lookup (up to 100 IDs)
 *   - `?limit=<1..100>&offset=<0..>`   paginated newest-first slice (+ optional `&topic=`)
 *   - no query params                  full file pass-through (backwards compatible)
 */
export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const query = parseFeedQuery(url.searchParams);
  const options = {
    rawUrl: DECKS_RAW_URL,
    snapshotName: 'daily-decks',
    emptyPayload: EMPTY_DECKS_PAYLOAD,
    isUsable: hasDecks,
    waitUntil: (p: Promise<unknown>) => context.waitUntil(p),
  };

  if (!query.hasQuery) {
    return serveGithubJson(options);
  }

  const loaded = await loadGithubJson<DailyDecksFile>(options);
  if (!loaded) {
    return new Response(EMPTY_DECKS_PAYLOAD, {
      status: 503,
      headers: jsonHeaders('no-store', { 'retry-after': '60' }),
    });
  }

  const result = queryDecksPayload(loaded.data, url.searchParams);
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: loaded.stale
      ? jsonHeaders('public, max-age=60', { 'x-quanta-stale': '1' })
      : jsonHeaders(`public, max-age=${FRESH_TTL_SECONDS}`),
  });
};
