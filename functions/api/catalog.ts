import { FRESH_TTL_SECONDS, jsonHeaders, loadGithubJson } from '../../shared/edgeJson.ts';
import { buildCatalogIndex, type CuratedTechPayload } from '../../shared/feedPagination.ts';
import type { DailyDecksFile } from '../../src/types/paper.ts';

const DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/daily-decks.json';
const TECH_DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/tech-decks.json';

const EMPTY_CATALOG_PAYLOAD = JSON.stringify({
  version: 1,
  updatedAt: '',
  total: 0,
  paperCount: 0,
  techCount: 0,
  items: [],
});

function hasDecks(data: unknown): boolean {
  const decks = (data as { decks?: unknown } | null)?.decks;
  return Boolean(decks) && typeof decks === 'object' && Object.keys(decks as object).length > 0;
}

function hasTechItems(data: unknown): boolean {
  const items = (data as { items?: unknown } | null)?.items;
  return Array.isArray(items) && items.length > 0;
}

/**
 * Lightweight slide-free index of all curated papers and tech posts for instant
 * search, Topics counts, Smart Lenses, Active Labs, and Library briefing discovery
 * without downloading full slide payloads upfront.
 */
export const onRequestGet: PagesFunction = async (context) => {
  const waitUntil = (p: Promise<unknown>) => context.waitUntil(p);
  const [decksLoaded, techLoaded] = await Promise.all([
    loadGithubJson<DailyDecksFile>({
      rawUrl: DECKS_RAW_URL,
      snapshotName: 'daily-decks',
      emptyPayload: '{"version":2,"updatedAt":"","decks":{}}',
      isUsable: hasDecks,
      waitUntil,
    }),
    loadGithubJson<CuratedTechPayload>({
      rawUrl: TECH_DECKS_RAW_URL,
      snapshotName: 'tech-decks',
      emptyPayload: '{"version":1,"updatedAt":"","items":[]}',
      isUsable: hasTechItems,
      waitUntil,
    }),
  ]);

  if (!decksLoaded && !techLoaded) {
    return new Response(EMPTY_CATALOG_PAYLOAD, {
      status: 503,
      headers: jsonHeaders('no-store', { 'retry-after': '60' }),
    });
  }

  const catalog = buildCatalogIndex(decksLoaded?.data ?? null, techLoaded?.data ?? null);
  const stale = Boolean(decksLoaded?.stale || techLoaded?.stale);

  return new Response(JSON.stringify(catalog), {
    status: 200,
    headers: stale
      ? jsonHeaders('public, max-age=60', { 'x-quanta-stale': '1' })
      : jsonHeaders(`public, max-age=${FRESH_TTL_SECONDS}`),
  });
};
