import { serveGithubJson } from '../../shared/edgeJson.ts';
import {
  hasPaginationOrFilterParams,
  paginateDailyDecksPayload,
} from '../../shared/feedPagination.ts';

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
 * Supports `?limit`, `?offset`, `?id`, `?ids`, `?topic`, and `?q` for backend pagination.
 */
export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const usePagination = hasPaginationOrFilterParams(url);

  return serveGithubJson({
    rawUrl: DECKS_RAW_URL,
    snapshotName: 'daily-decks',
    emptyPayload: EMPTY_DECKS_PAYLOAD,
    isUsable: hasDecks,
    transform: usePagination ? (data) => paginateDailyDecksPayload(data, url) : undefined,
    waitUntil: (p) => context.waitUntil(p),
  });
};
