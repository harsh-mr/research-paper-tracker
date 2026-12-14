import type {
  DailyDecksFile,
  DeckCoverSlide,
  PaperDeck,
  PaperKind,
} from '../src/types/paper.ts';
import type { RawTechFeedItem } from './techFeedParser.ts';

export type PaginatedTechItem = Omit<RawTechFeedItem, 'deck'> & {
  deck?: Partial<PaperDeck>;
};

export interface CuratedTechPayload {
  version?: number;
  updatedAt?: string;
  items?: RawTechFeedItem[];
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

/**
 * Finds a curated tech deck item by raw or normalized ID inside a `data/tech-decks.json` payload.
 */
export function findCuratedTechItemById(
  payload: CuratedTechPayload | null | undefined,
  rawId: string,
): RawTechFeedItem | null {
  const normId = normalizeLookupId(rawId);
  if (!normId || !payload || !Array.isArray(payload.items)) return null;
  return payload.items.find((it) => Boolean(it?.id && normalizeLookupId(it.id) === normId)) ?? null;
}

const DECK_CODE_TARGET_RE = /\(([^()\s]+\/[^()\s]*)\)/;
const GITHUB_REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const HOST_PATH_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s]*)?$/i;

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
 * Builds a lightweight full-archive index stripping `slides[]` so Topics counts,
 * Smart Lenses, Active Labs, Library briefing links, and instant search cover every
 * post (200-2,000+) without downloading full slide payloads upfront.
 */
export function buildCatalogIndex(
  decksFile: DailyDecksFile | null,
  techFile: CuratedTechPayload | null,
): CatalogIndexPayload {
  const items: CatalogIndexEntry[] = [];
  const seenIds = new Set<string>();

  const rawDecks =
    decksFile?.decks && typeof decksFile.decks === 'object' && !Array.isArray(decksFile.decks)
      ? decksFile.decks
      : {};
  const sortedPapers = Object.entries(rawDecks)
    .filter(([, deck]) => Boolean(deck && typeof deck === 'object'))
    .sort((a, b) => {
      const dateCmp = String(b[1].generatedAt || '').localeCompare(String(a[1].generatedAt || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b[1].arxivId || b[0]).localeCompare(String(a[1].arxivId || a[0]));
    });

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

  const rawTech = Array.isArray(techFile?.items) ? techFile.items : [];
  const sortedTech = rawTech
    .filter((item) => Boolean(item && typeof item === 'object' && item.id && item.title))
    .slice()
    .sort(
      (a, b) =>
        String(b.publishedDate || '').localeCompare(String(a.publishedDate || '')) ||
        (b.points || 0) - (a.points || 0) ||
        String(b.id || '').localeCompare(String(a.id || '')),
    );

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

  const updatedAt =
    [decksFile?.updatedAt || '', techFile?.updatedAt || ''].filter(Boolean).sort().pop() || '';

  return {
    version: 1,
    updatedAt,
    total: items.length,
    paperCount: items.length - techCount,
    techCount,
    items,
  };
}
