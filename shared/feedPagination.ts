import type {
  DailyDecksFile,
  DeckCoverSlide,
  PaperDeck,
  PaperKind,
} from '../src/types/paper.ts';
import type { RawTechFeedItem } from './techFeedParser.ts';

export interface CuratedTechPayload {
  version: number;
  updatedAt: string;
  items: RawTechFeedItem[];
}

export interface PaginatedDecksResponse {
  version: number;
  updatedAt: string;
  decks: Record<string, PaperDeck>;
  order: string[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface PaginatedTechFeedResponse {
  version: number;
  updatedAt: string;
  items: RawTechFeedItem[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface CatalogIndexEntry {
  id: string;
  kind: 'paper' | 'tech';
  title: string;
  topic: string;
  gist: string;
  publishedDate: string;
  generatedAt?: string;
  authors: string[];
  orgName?: string;
  url: string;
  pdfUrl?: string;
  githubRepo?: string;
  builderCode?: string;
  deckKind?: PaperKind;
  slideCount: number;
  hasResults: boolean;
  hasVideo: boolean;
  coverTag?: string;
  coverHeading?: string;
  metric?: {
    value: string;
    label: string;
    baseline?: string;
  };
  sourceKind?: 'hackernews' | 'lab_blog';
  sourceName?: string;
  discussionUrl?: string;
  articleDomain?: string;
  points?: number;
  numComments?: number;
  tags?: string[];
}

export interface CatalogIndexPayload {
  version: number;
  updatedAt: string;
  total: number;
  paperCount: number;
  techCount: number;
  items: CatalogIndexEntry[];
}

export const DEFAULT_PAGE_LIMIT = 24;
export const MAX_PAGE_LIMIT = 100;
export const MAX_BATCH_IDS = 100;

const DECK_CODE_TARGET_RE = /\(([^()\s]+\/[^()\s]*)\)/;
const GITHUB_REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const HOST_PATH_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s]*)?$/i;

/** Normalizes both arXiv IDs (stripping `arXiv:` prefix and `vN` suffix) and tech post IDs. */
export function normalizeLookupId(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  if (/^(?:hn:|blog-|doi:|custom:)/.test(trimmed)) {
    return trimmed;
  }
  return trimmed.replace(/^arxiv:/, '').replace(/v\d+$/, '');
}

function resolveDeckCodeUrl(code: string | undefined | null): string | undefined {
  if (!code) return undefined;
  const target = code.match(DECK_CODE_TARGET_RE)?.[1]?.replace(/[.,;:]+$/, '');
  if (!target) return undefined;
  const firstSegment = target.split('/')[0];
  if (firstSegment.includes('.')) {
    return HOST_PATH_RE.test(target) ? `https://${target}` : undefined;
  }
  if (!GITHUB_REPO_RE.test(target)) return undefined;
  if (/hugging\s*face/i.test(code)) return `https://huggingface.co/${target}`;
  return `https://github.com/${target}`;
}

export interface ParsedFeedQuery {
  hasQuery: boolean;
  id?: string;
  ids?: string[];
  limit: number;
  offset: number;
  topic?: string;
}

export function parseFeedQuery(searchParams: URLSearchParams): ParsedFeedQuery {
  const rawId = searchParams.get('id')?.trim() || '';
  const rawIds = searchParams.get('ids')?.trim() || '';
  const rawLimit = searchParams.get('limit');
  const rawOffset = searchParams.get('offset');
  const rawTopic = searchParams.get('topic')?.trim() || '';

  const hasQuery = Boolean(
    rawId || rawIds || rawLimit !== null || rawOffset !== null || rawTopic,
  );

  let ids: string[] | undefined;
  if (rawIds) {
    const parsed = Array.from(
      new Set(
        rawIds
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean),
      ),
    ).slice(0, MAX_BATCH_IDS);
    if (parsed.length > 0) ids = parsed;
  }

  const parsedLimit = rawLimit !== null ? Number.parseInt(rawLimit, 10) : DEFAULT_PAGE_LIMIT;
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(MAX_PAGE_LIMIT, parsedLimit))
    : DEFAULT_PAGE_LIMIT;

  const parsedOffset = rawOffset !== null ? Number.parseInt(rawOffset, 10) : 0;
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0;

  return {
    hasQuery,
    ...(rawId ? { id: rawId } : {}),
    ...(ids ? { ids } : {}),
    limit,
    offset,
    ...(rawTopic ? { topic: rawTopic } : {}),
  };
}

export function sortDeckEntries(
  decks: Record<string, PaperDeck> | undefined | null,
): Array<[string, PaperDeck]> {
  if (!decks || typeof decks !== 'object') return [];
  return Object.entries(decks)
    .filter(([, deck]) => Boolean(deck && typeof deck === 'object' && Array.isArray(deck.slides)))
    .sort((a, b) => {
      const dateCmp = String(b[1].generatedAt || '').localeCompare(String(a[1].generatedAt || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b[1].arxivId || b[0]).localeCompare(String(a[1].arxivId || a[0]));
    });
}

export function sortTechEntries(
  items: readonly RawTechFeedItem[] | undefined | null,
): RawTechFeedItem[] {
  if (!Array.isArray(items)) return [];
  return [...items]
    .filter((item) => Boolean(item && typeof item === 'object' && item.id && item.title))
    .sort((a, b) => {
      const dateCmp = String(b.publishedDate || '').localeCompare(String(a.publishedDate || ''));
      if (dateCmp !== 0) return dateCmp;
      const pointsCmp = (b.points || 0) - (a.points || 0);
      if (pointsCmp !== 0) return pointsCmp;
      return String(a.id).localeCompare(String(b.id));
    });
}

export function queryDecksPayload(
  file: DailyDecksFile,
  searchParams: URLSearchParams,
): { status: number; body: PaginatedDecksResponse } {
  const query = parseFeedQuery(searchParams);
  const version = file.version ?? 2;
  const updatedAt = file.updatedAt ?? '';
  const sorted = sortDeckEntries(file.decks);

  const byNormId = new Map<string, [string, PaperDeck]>();
  for (const entry of sorted) {
    const key = entry[1].arxivId?.trim() || entry[0];
    const norm = normalizeLookupId(key);
    if (norm && !byNormId.has(norm)) {
      byNormId.set(norm, [key, entry[1]]);
    }
  }

  if (query.id) {
    const found = byNormId.get(normalizeLookupId(query.id));
    if (!found) {
      return {
        status: 404,
        body: {
          version,
          updatedAt,
          decks: {},
          order: [],
          total: 0,
          offset: 0,
          limit: 1,
          hasMore: false,
        },
      };
    }
    return {
      status: 200,
      body: {
        version,
        updatedAt,
        decks: { [found[0]]: found[1] },
        order: [found[0]],
        total: 1,
        offset: 0,
        limit: 1,
        hasMore: false,
      },
    };
  }

  if (query.ids) {
    const matchedDecks: Record<string, PaperDeck> = {};
    const order: string[] = [];
    const seen = new Set<string>();
    for (const rawId of query.ids) {
      const found = byNormId.get(normalizeLookupId(rawId));
      if (!found || seen.has(found[0])) continue;
      seen.add(found[0]);
      matchedDecks[found[0]] = found[1];
      order.push(found[0]);
    }
    return {
      status: 200,
      body: {
        version,
        updatedAt,
        decks: matchedDecks,
        order,
        total: order.length,
        offset: 0,
        limit: order.length,
        hasMore: false,
      },
    };
  }

  const topicLower = query.topic?.toLowerCase();
  const filtered = topicLower
    ? sorted.filter(([, deck]) => deck.topic.trim().toLowerCase() === topicLower)
    : sorted;
  const page = filtered.slice(query.offset, query.offset + query.limit);
  const decksMap: Record<string, PaperDeck> = {};
  const order: string[] = [];
  for (const [key, deck] of page) {
    const outKey = deck.arxivId?.trim() || key;
    decksMap[outKey] = deck;
    order.push(outKey);
  }

  return {
    status: 200,
    body: {
      version,
      updatedAt,
      decks: decksMap,
      order,
      total: filtered.length,
      offset: query.offset,
      limit: query.limit,
      hasMore: query.offset + page.length < filtered.length,
    },
  };
}

export function queryTechFeedPayload(
  file: CuratedTechPayload,
  searchParams: URLSearchParams,
): { status: number; body: PaginatedTechFeedResponse } {
  const query = parseFeedQuery(searchParams);
  const version = file.version ?? 1;
  const updatedAt = file.updatedAt ?? '';
  const sorted = sortTechEntries(file.items);

  const byNormId = new Map<string, RawTechFeedItem>();
  for (const item of sorted) {
    const norm = normalizeLookupId(item.id);
    if (norm && !byNormId.has(norm)) {
      byNormId.set(norm, item);
    }
  }

  if (query.id) {
    const found = byNormId.get(normalizeLookupId(query.id));
    if (!found) {
      return {
        status: 404,
        body: {
          version,
          updatedAt,
          items: [],
          total: 0,
          offset: 0,
          limit: 1,
          hasMore: false,
        },
      };
    }
    return {
      status: 200,
      body: {
        version,
        updatedAt,
        items: [found],
        total: 1,
        offset: 0,
        limit: 1,
        hasMore: false,
      },
    };
  }

  if (query.ids) {
    const matched: RawTechFeedItem[] = [];
    const seen = new Set<string>();
    for (const rawId of query.ids) {
      const found = byNormId.get(normalizeLookupId(rawId));
      if (!found || seen.has(found.id)) continue;
      seen.add(found.id);
      matched.push(found);
    }
    return {
      status: 200,
      body: {
        version,
        updatedAt,
        items: matched,
        total: matched.length,
        offset: 0,
        limit: matched.length,
        hasMore: false,
      },
    };
  }

  const topicLower = query.topic?.toLowerCase();
  const filtered = topicLower
    ? sorted.filter((item) => {
        const deck = asPaperDeck(item.deck);
        return (deck?.topic || '').trim().toLowerCase() === topicLower;
      })
    : sorted;
  const page = filtered.slice(query.offset, query.offset + query.limit);

  return {
    status: 200,
    body: {
      version,
      updatedAt,
      items: page,
      total: filtered.length,
      offset: query.offset,
      limit: query.limit,
      hasMore: query.offset + page.length < filtered.length,
    },
  };
}

function asPaperDeck(raw: unknown): PaperDeck | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Partial<PaperDeck>;
  if (!Array.isArray(candidate.slides)) return undefined;
  return candidate as PaperDeck;
}

function extractCoverSlide(deck: PaperDeck | undefined): DeckCoverSlide | undefined {
  if (!deck || !Array.isArray(deck.slides)) return undefined;
  return deck.slides.find((s): s is DeckCoverSlide => s?.type === 'cover');
}

function deckHasResults(deck: PaperDeck | undefined): boolean {
  return Boolean(deck?.slides?.some((s) => s?.type === 'results'));
}

function deckHasVideo(deck: PaperDeck | undefined): boolean {
  return Boolean(deck?.slides?.some((s) => s?.type === 'visual' && s.mediaKind === 'video'));
}

/**
 * Builds a lightweight full-archive index stripping `slides[]` so search, Topics counts,
 * Smart Lenses, Active Labs, and Library briefing links cover every post (400-1,000+)
 * in ~30-50 KB gzipped instead of downloading megabytes of slide payloads upfront.
 */
export function buildCatalogIndex(
  decksFile: DailyDecksFile | null,
  techFile: CuratedTechPayload | null,
): CatalogIndexPayload {
  const items: CatalogIndexEntry[] = [];
  const seenIds = new Set<string>();

  const sortedPapers = sortDeckEntries(decksFile?.decks);
  for (const [key, deck] of sortedPapers) {
    const id = deck.arxivId?.trim() || key;
    const norm = normalizeLookupId(id);
    if (!norm || seenIds.has(norm)) continue;
    seenIds.add(norm);

    const cover = extractCoverSlide(deck);
    const title = deck.paperTitle?.trim() || cover?.heading?.trim() || id;
    const githubRepo = resolveDeckCodeUrl(deck.builder?.code);
    const authors = Array.isArray(deck.authors)
      ? deck.authors.map((a) => a.trim()).filter(Boolean).slice(0, 2)
      : [];

    items.push({
      id,
      kind: 'paper',
      title,
      topic: deck.topic,
      gist: deck.gist,
      publishedDate: (deck.generatedAt || '').slice(0, 10),
      ...(deck.generatedAt ? { generatedAt: deck.generatedAt } : {}),
      authors,
      ...(deck.orgName?.trim() ? { orgName: deck.orgName.trim() } : {}),
      url: `https://arxiv.org/abs/${id}`,
      pdfUrl: `https://arxiv.org/pdf/${id}`,
      ...(githubRepo ? { githubRepo } : {}),
      ...(deck.builder?.code?.trim() ? { builderCode: deck.builder.code.trim() } : {}),
      ...(deck.kind ? { deckKind: deck.kind } : {}),
      slideCount: Array.isArray(deck.slides) ? deck.slides.length : 0,
      hasResults: deckHasResults(deck),
      hasVideo: deckHasVideo(deck),
      ...(cover?.tag ? { coverTag: cover.tag } : {}),
      ...(cover?.heading ? { coverHeading: cover.heading } : {}),
      ...(cover?.metric ? { metric: cover.metric } : {}),
    });
  }

  const sortedTech = sortTechEntries(techFile?.items);
  let techCount = 0;
  for (const raw of sortedTech) {
    const norm = normalizeLookupId(raw.id);
    if (!norm || seenIds.has(norm)) continue;
    seenIds.add(norm);
    techCount++;

    const deck = asPaperDeck(raw.deck);
    const cover = extractCoverSlide(deck);
    const title = deck?.paperTitle?.trim() || raw.title.trim();
    const githubRepo = raw.githubRepo || resolveDeckCodeUrl(deck?.builder?.code);
    const authors = Array.isArray(raw.authors)
      ? raw.authors.map((a) => a.trim()).filter(Boolean).slice(0, 2)
      : [];

    items.push({
      id: raw.id,
      kind: 'tech',
      title,
      topic: deck?.topic || 'Systems',
      gist: deck?.gist || raw.summary || '',
      publishedDate: raw.publishedDate || (deck?.generatedAt || '').slice(0, 10),
      ...(deck?.generatedAt ? { generatedAt: deck.generatedAt } : {}),
      authors,
      orgName: raw.sourceName,
      url: raw.url,
      ...(githubRepo ? { githubRepo } : {}),
      ...(deck?.builder?.code?.trim() ? { builderCode: deck.builder.code.trim() } : {}),
      ...(deck?.kind ? { deckKind: deck.kind } : {}),
      slideCount: Array.isArray(deck?.slides) ? deck.slides.length : 0,
      hasResults: deckHasResults(deck),
      hasVideo: deckHasVideo(deck),
      ...(cover?.tag ? { coverTag: cover.tag } : {}),
      ...(cover?.heading ? { coverHeading: cover.heading } : {}),
      ...(cover?.metric ? { metric: cover.metric } : {}),
      sourceKind: raw.sourceKind,
      sourceName: raw.sourceName,
      ...(raw.discussionUrl ? { discussionUrl: raw.discussionUrl } : {}),
      articleDomain: raw.articleDomain,
      points: typeof raw.points === 'number' ? raw.points : 0,
      numComments: typeof raw.numComments === 'number' ? raw.numComments : 0,
      ...(Array.isArray(raw.tags) && raw.tags.length > 0 ? { tags: raw.tags.slice(0, 4) } : {}),
    });
  }

  const updatedAt = [decksFile?.updatedAt || '', techFile?.updatedAt || '']
    .filter(Boolean)
    .sort()
    .pop() || '';

  return {
    version: 1,
    updatedAt,
    total: items.length,
    paperCount: items.length - techCount,
    techCount,
    items,
  };
}
