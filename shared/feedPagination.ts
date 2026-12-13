import type { DailyDecksFile, PaperDeck } from '../src/types/paper.ts';
import type { RawTechFeedItem } from './techFeedParser.ts';

export type PaginatedTechItem = Omit<RawTechFeedItem, 'deck'> & {
  deck?: Partial<PaperDeck>;
};

export interface PaginatedDecksResponse {
  version: number;
  updatedAt: string;
  decks: Record<string, PaperDeck>;
  total: number;
  totalAll: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface PaginatedTechFeedResponse {
  version: number;
  updatedAt: string;
  items: PaginatedTechItem[];
  total: number;
  totalAll: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export const DEFAULT_DECKS_PAGE_LIMIT = 40;
export const DEFAULT_TECH_PAGE_LIMIT = 24;
export const MAX_PAGE_LIMIT = 100;
const MAX_LOOKUP_IDS = 100;

const ARXIV_ID_RE = /^(?:arxiv:)?(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?$/i;

/** Canonical match key: strips `arXiv:` prefix and `v<N>` version suffix for arXiv IDs; lowercases others. */
export function normalizeLookupId(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  const arxivMatch = trimmed.match(ARXIV_ID_RE);
  if (arxivMatch?.[1]) return arxivMatch[1];
  return trimmed;
}

/** True when the request explicitly asks for pagination, ID lookup, or server-side filtering. */
export function hasPaginationOrFilterParams(url: URL): boolean {
  const sp = url.searchParams;
  return (
    sp.has('limit') ||
    sp.has('offset') ||
    sp.has('id') ||
    sp.has('ids') ||
    sp.has('topic') ||
    sp.has('q')
  );
}

function parseOffset(raw: string | null): number {
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function parseLimit(raw: string | null, fallback: number, maxLimit = MAX_PAGE_LIMIT): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, 1), maxLimit);
}

function parseLookupIds(url: URL): Set<string> | null {
  const rawSingle = url.searchParams.get('id')?.trim();
  const rawMulti = url.searchParams.get('ids')?.trim();
  if (!rawSingle && !rawMulti) return null;

  const out = new Set<string>();
  const addId = (candidate: string) => {
    const trimmed = candidate.trim().toLowerCase();
    if (!trimmed || out.size >= MAX_LOOKUP_IDS * 2) return;
    out.add(trimmed);
    const canonical = normalizeLookupId(trimmed);
    if (canonical) out.add(canonical);
  };

  if (rawSingle) addId(rawSingle);
  if (rawMulti) {
    let count = 0;
    for (const part of rawMulti.split(',')) {
      if (count >= MAX_LOOKUP_IDS) break;
      if (part.trim()) {
        addId(part);
        count++;
      }
    }
  }
  return out;
}

function splitSearchTerms(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 12);
}

function deckSearchHaystack(key: string, deck: PaperDeck): string {
  const parts: string[] = [
    key,
    deck.arxivId || '',
    deck.paperTitle || '',
    deck.topic || '',
    deck.gist || '',
    deck.orgName || '',
    Array.isArray(deck.authors) ? deck.authors.join(' ') : '',
    deck.builder?.code || '',
    deck.builder?.scope || '',
    deck.builder?.baseline || '',
    deck.builder?.catch || '',
  ];
  if (Array.isArray(deck.slides)) {
    for (const slide of deck.slides) {
      if (slide && typeof slide === 'object') {
        if ('heading' in slide && typeof slide.heading === 'string') parts.push(slide.heading);
        if ('tag' in slide && typeof slide.tag === 'string') parts.push(slide.tag);
      }
    }
  }
  return parts.join(' ').toLowerCase();
}

function techSearchHaystack(item: PaginatedTechItem): string {
  const parts: string[] = [
    item.id || '',
    item.title || '',
    item.summary || '',
    item.sourceName || '',
    item.articleDomain || '',
    Array.isArray(item.tags) ? item.tags.join(' ') : '',
    Array.isArray(item.authors) ? item.authors.join(' ') : '',
    item.deck?.paperTitle || '',
    item.deck?.topic || '',
    item.deck?.gist || '',
  ];
  return parts.join(' ').toLowerCase();
}

/**
 * Slices/filters a `data/daily-decks.json` payload according to URL query params:
 * `?limit`, `?offset`, `?id`, `?ids`, `?topic`, and `?q`.
 */
export function paginateDailyDecksPayload(
  rawPayload: unknown,
  url: URL,
): PaginatedDecksResponse {
  const file = (rawPayload && typeof rawPayload === 'object' ? rawPayload : {}) as Partial<DailyDecksFile>;
  const version = typeof file.version === 'number' ? file.version : 2;
  const updatedAt = typeof file.updatedAt === 'string' ? file.updatedAt : '';
  const rawDecks =
    file.decks && typeof file.decks === 'object' && !Array.isArray(file.decks) ? file.decks : {};

  const sortedEntries = Object.entries(rawDecks)
    .filter(([, deck]) => Boolean(deck && typeof deck === 'object'))
    .sort((a, b) => {
      const dateCmp = String(b[1].generatedAt || '').localeCompare(String(a[1].generatedAt || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b[1].arxivId || b[0]).localeCompare(String(a[1].arxivId || a[0]));
    });

  const totalAll = sortedEntries.length;
  const lookupIds = parseLookupIds(url);

  if (lookupIds) {
    const matched: Array<[string, PaperDeck]> = [];
    for (const [key, deck] of sortedEntries) {
      const idRaw = (deck.arxivId || key).trim().toLowerCase();
      const idCanon = normalizeLookupId(idRaw);
      const keyCanon = normalizeLookupId(key);
      if (
        lookupIds.has(idRaw) ||
        lookupIds.has(idCanon) ||
        lookupIds.has(key.trim().toLowerCase()) ||
        lookupIds.has(keyCanon)
      ) {
        matched.push([deck.arxivId || key, deck]);
      }
    }
    return {
      version,
      updatedAt,
      decks: Object.fromEntries(matched),
      total: matched.length,
      totalAll,
      offset: 0,
      limit: matched.length,
      hasMore: false,
      nextOffset: null,
    };
  }

  const topicFilter = (url.searchParams.get('topic') ?? '').trim().toLowerCase();
  const terms = splitSearchTerms(url.searchParams.get('q'));

  const filtered = sortedEntries.filter(([key, deck]) => {
    if (topicFilter && topicFilter !== 'all') {
      if ((deck.topic || '').trim().toLowerCase() !== topicFilter) return false;
    }
    if (terms.length > 0) {
      const haystack = deckSearchHaystack(key, deck);
      for (const term of terms) {
        if (!haystack.includes(term)) return false;
      }
    }
    return true;
  });

  const offset = parseOffset(url.searchParams.get('offset'));
  const limit = parseLimit(url.searchParams.get('limit'), DEFAULT_DECKS_PAGE_LIMIT);
  const sliced = filtered.slice(offset, offset + limit);
  const hasMore = offset + sliced.length < filtered.length;

  return {
    version,
    updatedAt,
    decks: Object.fromEntries(sliced.map(([key, deck]) => [deck.arxivId || key, deck])),
    total: filtered.length,
    totalAll,
    offset,
    limit,
    hasMore,
    nextOffset: hasMore ? offset + sliced.length : null,
  };
}

/**
 * Slices/filters a `data/tech-decks.json` payload according to URL query params:
 * `?limit`, `?offset`, `?id`, `?ids`, `?topic`, and `?q`.
 */
export function paginateTechDecksPayload(
  rawPayload: unknown,
  url: URL,
): PaginatedTechFeedResponse {
  const file = (rawPayload && typeof rawPayload === 'object' ? rawPayload : {}) as {
    version?: unknown;
    updatedAt?: unknown;
    items?: unknown;
  };
  const version = typeof file.version === 'number' ? file.version : 1;
  const updatedAt = typeof file.updatedAt === 'string' ? file.updatedAt : '';
  const rawItems = Array.isArray(file.items) ? (file.items as PaginatedTechItem[]) : [];

  const sortedItems = rawItems
    .filter((item) => Boolean(item && typeof item === 'object' && item.id))
    .slice()
    .sort(
      (a, b) =>
        String(b.publishedDate || '').localeCompare(String(a.publishedDate || '')) ||
        (b.points || 0) - (a.points || 0) ||
        String(b.id || '').localeCompare(String(a.id || '')),
    );

  const totalAll = sortedItems.length;
  const lookupIds = parseLookupIds(url);

  if (lookupIds) {
    const matched = sortedItems.filter((item) => {
      const idRaw = item.id.trim().toLowerCase();
      return lookupIds.has(idRaw) || lookupIds.has(normalizeLookupId(idRaw));
    });
    return {
      version,
      updatedAt,
      items: matched,
      total: matched.length,
      totalAll,
      offset: 0,
      limit: matched.length,
      hasMore: false,
      nextOffset: null,
    };
  }

  const topicFilter = (url.searchParams.get('topic') ?? '').trim().toLowerCase();
  const terms = splitSearchTerms(url.searchParams.get('q'));

  const filtered = sortedItems.filter((item) => {
    if (topicFilter && topicFilter !== 'all' && topicFilter !== 'tech & labs' && topicFilter !== 'tech') {
      const deckTopic = (item.deck?.topic || '').trim().toLowerCase();
      const tagMatch = Array.isArray(item.tags)
        ? item.tags.some((t) => t.trim().toLowerCase() === topicFilter)
        : false;
      if (deckTopic !== topicFilter && !tagMatch) return false;
    }
    if (terms.length > 0) {
      const haystack = techSearchHaystack(item);
      for (const term of terms) {
        if (!haystack.includes(term)) return false;
      }
    }
    return true;
  });

  const offset = parseOffset(url.searchParams.get('offset'));
  const limit = parseLimit(url.searchParams.get('limit'), DEFAULT_TECH_PAGE_LIMIT);
  const sliced = filtered.slice(offset, offset + limit);
  const hasMore = offset + sliced.length < filtered.length;

  return {
    version,
    updatedAt,
    items: sliced,
    total: filtered.length,
    totalAll,
    offset,
    limit,
    hasMore,
    nextOffset: hasMore ? offset + sliced.length : null,
  };
}
