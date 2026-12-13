import type { PaperDeck, TrendingPaper } from '../types/paper';
import { ALLOWED_DECK_TOPICS, parseDailyDecksResponse } from './deckBuilder';
import { distillThreeBullets, inferTopic, stripLatex } from './paperSummary';

const SUPPORTED_MEDIA_RE = /\.(mp4|webm|png|jpe?g|webp|gif)(\?.*)?$/i;
const VIDEO_MEDIA_RE = /\.(mp4|webm)(\?.*)?$/i;

interface RawDailyPaperRecord {
  title?: string;
  summary?: string;
  thumbnail?: string;
  mediaUrls?: unknown;
  publishedAt?: string;
  numComments?: number;
  organization?: {
    name?: string;
    fullname?: string;
    avatar?: string;
  } | null;
  submittedBy?: {
    name?: string;
    fullname?: string;
  } | null;
  paper?: {
    id?: string;
    title?: string;
    summary?: string;
    ai_summary?: string | null;
    ai_keywords?: unknown;
    authors?: Array<{ name?: string }>;
    publishedAt?: string;
    upvotes?: number;
    githubRepo?: string | null;
    githubStars?: number | null;
  };
}

export function isVideoMediaUrl(url: string): boolean {
  return VIDEO_MEDIA_RE.test(url);
}

export function buildOrderedMediaSlides(item: Pick<TrendingPaper, 'mediaUrls' | 'thumbnailUrl'>): Array<{
  url: string;
  kind: 'video' | 'image';
}> {
  const videos: Array<{ url: string; kind: 'video' | 'image' }> = [];
  const images: Array<{ url: string; kind: 'video' | 'image' }> = [];
  const seen = new Set<string>();

  for (const url of item.mediaUrls) {
    if (seen.has(url)) continue;
    seen.add(url);
    if (isVideoMediaUrl(url)) {
      videos.push({ url, kind: 'video' });
    } else {
      images.push({ url, kind: 'image' });
    }
  }

  if (item.thumbnailUrl && !seen.has(item.thumbnailUrl)) {
    images.push({ url: item.thumbnailUrl, kind: 'image' });
  }

  return [...videos, ...images];
}

export function normalizeDailyPapersResponse(raw: unknown): TrendingPaper[] {
  if (!Array.isArray(raw)) return [];

  const seenIds = new Set<string>();
  const results: TrendingPaper[] = [];

  for (const entry of raw as RawDailyPaperRecord[]) {
    const p = entry.paper;
    const arxivId = p?.id?.trim();
    if (!arxivId || seenIds.has(arxivId)) continue;
    seenIds.add(arxivId);

    const title = stripLatex(entry.title ?? p?.title ?? '');
    if (!title) continue;

    const abstract = stripLatex(p?.summary ?? entry.summary ?? '');
    const aiSummaryRaw = typeof p?.ai_summary === 'string' ? stripLatex(p.ai_summary) : '';
    const aiSummary = aiSummaryRaw || undefined;

    const aiKeywords = Array.isArray(p?.ai_keywords)
      ? p.ai_keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).slice(0, 8)
      : [];

    const authors = Array.isArray(p?.authors)
      ? p.authors.map((a) => (a.name ?? '').trim()).filter(Boolean)
      : [];

    const publishedIso = p?.publishedAt ?? entry.publishedAt ?? '';
    const publishedDate = publishedIso ? publishedIso.slice(0, 10) : new Date().toISOString().slice(0, 10);

    const rawMedia = Array.isArray(entry.mediaUrls)
      ? entry.mediaUrls.filter(
          (m): m is string =>
            typeof m === 'string' &&
            m.startsWith('https://') &&
            SUPPORTED_MEDIA_RE.test(m),
        )
      : [];

    const thumbnailUrl =
      typeof entry.thumbnail === 'string' && entry.thumbnail.startsWith('https://')
        ? entry.thumbnail
        : `https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/${arxivId}.png`;

    const githubRepo =
      typeof p?.githubRepo === 'string' && p.githubRepo.startsWith('https://')
        ? p.githubRepo
        : undefined;
    const githubStars =
      typeof p?.githubStars === 'number' && Number.isFinite(p.githubStars)
        ? p.githubStars
        : undefined;

    const orgName =
      entry.organization?.fullname?.trim() ||
      entry.organization?.name?.trim() ||
      undefined;
    const orgAvatar =
      entry.organization?.avatar && entry.organization.avatar.startsWith('https://')
        ? entry.organization.avatar
        : undefined;

    const upvotes = typeof p?.upvotes === 'number' && Number.isFinite(p.upvotes) ? p.upvotes : 0;
    const numComments =
      typeof entry.numComments === 'number' && Number.isFinite(entry.numComments)
        ? entry.numComments
        : 0;

    const hasDemoVideo = rawMedia.some((u) => isVideoMediaUrl(u));
    const topic = inferTopic(title, abstract, aiKeywords);
    const bullets = distillThreeBullets({
      title,
      abstract,
      aiSummary,
      aiKeywords,
      githubRepo,
      githubStars,
      upvotes,
      orgName,
      hasDemoVideo,
    });

    results.push({
      arxivId,
      title,
      abstract,
      aiSummary,
      aiKeywords,
      authors,
      publishedDate,
      upvotes,
      numComments,
      thumbnailUrl,
      mediaUrls: rawMedia,
      orgName,
      orgAvatar,
      githubRepo,
      githubStars,
      url: `https://arxiv.org/abs/${arxivId}`,
      pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
      topic,
      bullets,
    });
  }

  return results;
}

export async function fetchTrendingPapers(limit = 40): Promise<TrendingPaper[]> {
  const res = await fetch(`/api/trending?limit=${limit}`, {
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) detail = json.error;
    } catch {
      // ignore non-json
    }
    throw new Error(`Unable to load visual paper feed: ${detail}`);
  }

  const raw: unknown = await res.json();
  return normalizeDailyPapersResponse(raw);
}

const VALID_TOPICS = new Set<string>(ALLOWED_DECK_TOPICS);

export interface CuratedDecksPageOptions {
  limit?: number;
  offset?: number;
  id?: string;
  ids?: readonly string[];
  topic?: string;
  q?: string;
}

export interface CuratedDecksPage {
  decks: Record<string, PaperDeck>;
  total: number;
  totalAll: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export async function fetchCuratedDecksPage(
  options: CuratedDecksPageOptions = {},
): Promise<CuratedDecksPage> {
  const empty: CuratedDecksPage = {
    decks: {},
    total: 0,
    totalAll: 0,
    offset: options.offset ?? 0,
    limit: options.limit ?? 0,
    hasMore: false,
    nextOffset: null,
  };
  try {
    const params = new URLSearchParams();
    if (typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0) {
      params.set('limit', String(Math.floor(options.limit)));
    }
    if (typeof options.offset === 'number' && Number.isFinite(options.offset) && options.offset >= 0) {
      params.set('offset', String(Math.floor(options.offset)));
    }
    if (options.id?.trim()) {
      params.set('id', options.id.trim());
    }
    if (options.ids && options.ids.length > 0) {
      const cleaned = Array.from(
        new Set(options.ids.map((id) => id.trim()).filter(Boolean)),
      ).slice(0, 100);
      if (cleaned.length > 0) {
        params.set('ids', cleaned.join(','));
      }
    }
    if (options.topic?.trim() && options.topic.trim().toLowerCase() !== 'all') {
      params.set('topic', options.topic.trim());
    }
    if (options.q?.trim()) {
      params.set('q', options.q.trim());
    }
    const qs = params.toString();
    const res = await fetch(qs ? `/api/decks?${qs}` : '/api/decks', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return empty;
    const raw: unknown = await res.json();
    const decks = parseDailyDecksResponse(raw);
    const count = Object.keys(decks).length;
    const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const total = typeof rec.total === 'number' && Number.isFinite(rec.total) ? rec.total : count;
    const totalAll =
      typeof rec.totalAll === 'number' && Number.isFinite(rec.totalAll) ? rec.totalAll : total;
    const offset =
      typeof rec.offset === 'number' && Number.isFinite(rec.offset)
        ? rec.offset
        : options.offset ?? 0;
    const limit =
      typeof rec.limit === 'number' && Number.isFinite(rec.limit)
        ? rec.limit
        : options.limit ?? count;
    const hasMore = typeof rec.hasMore === 'boolean' ? rec.hasMore : false;
    const nextOffset =
      typeof rec.nextOffset === 'number' && Number.isFinite(rec.nextOffset)
        ? rec.nextOffset
        : hasMore
          ? offset + count
          : null;

    return {
      decks,
      total,
      totalAll,
      offset,
      limit,
      hasMore,
      nextOffset,
    };
  } catch {
    return empty;
  }
}

export async function fetchCuratedDecks(): Promise<Record<string, PaperDeck>> {
  const page = await fetchCuratedDecksPage();
  return page.decks;
}

/** Match key for arXiv ids: case-insensitive, without an `arXiv:` prefix or `v<N>` version. */
export function normalizeArxivId(id: string): string {
  return id.trim().toLowerCase().replace(/^arxiv:/, '').replace(/v\d+$/, '');
}

/**
 * Attach curated decks to trending items and append any additional loaded curated archive
 * decks (sorted newest-first) so authored briefings remain browsable after Hugging Face Daily
 * Papers rotates. `pinnedIds` are papers the reader arrived on (a shared or indexed
 * `/?paper=<id>` link): their curated deck is placed first if not already in `items`.
 */
export function mergeCuratedDecks(
  items: TrendingPaper[],
  decks: Record<string, PaperDeck>,
  pinnedIds: readonly string[] = [],
): TrendingPaper[] {
  const deckByNormId = new Map<string, PaperDeck>();
  for (const [key, deck] of Object.entries(decks)) {
    const rawId = (deck.arxivId || key).trim();
    const norm = normalizeArxivId(rawId);
    if (norm && !deckByNormId.has(norm)) {
      deckByNormId.set(norm, deck);
    }
  }

  const matchedNormIds = new Set<string>();
  const merged = items.map((item) => {
    const normId = normalizeArxivId(item.arxivId);
    const match = deckByNormId.get(normId);
    if (!match) return item;
    matchedNormIds.add(normId);
    const deckAuthors = Array.isArray(match.authors)
      ? match.authors.map((a) => a.trim()).filter(Boolean)
      : [];
    return {
      ...item,
      authors: item.authors.length > 0 ? item.authors : deckAuthors,
      orgName: item.orgName || match.orgName?.trim() || undefined,
      topic: VALID_TOPICS.has(match.topic) ? match.topic : item.topic,
      deck: match,
    };
  });

  const pinned = new Set(pinnedIds.map(normalizeArxivId).filter(Boolean));
  const pinnedDecks: Record<string, PaperDeck> = {};
  const archiveEntries: Array<[string, PaperDeck]> = [];

  for (const [normId, deck] of deckByNormId.entries()) {
    if (matchedNormIds.has(normId)) continue;
    const deckKey = deck.arxivId || normId;
    if (pinned.has(normId)) {
      pinnedDecks[deckKey] = deck;
    } else {
      archiveEntries.push([deckKey, deck]);
    }
  }

  archiveEntries.sort((a, b) =>
    String(b[1].generatedAt || '').localeCompare(String(a[1].generatedAt || '')) ||
    String(b[0]).localeCompare(String(a[0])),
  );

  const pinnedItems =
    Object.keys(pinnedDecks).length > 0 ? buildFallbackTrendingFromDecks(pinnedDecks) : [];
  const archiveItems =
    archiveEntries.length > 0
      ? buildFallbackTrendingFromDecks(Object.fromEntries(archiveEntries))
      : [];

  if (pinnedItems.length === 0 && archiveItems.length === 0) {
    return merged;
  }

  // If fewer than 6 live HF items matched curated decks (e.g., right after HF daily rotation),
  // surface recent curated decks ahead of uncurated text-only papers so the feed stays visual.
  if (matchedNormIds.size < 6 && archiveItems.length > 0) {
    return [...pinnedItems, ...archiveItems, ...merged];
  }

  return [...pinnedItems, ...merged, ...archiveItems];
}

const TRENDING_CACHE_KEY = 'offprint_trending_cache_v1';
const TRENDING_CACHE_MAX_ITEMS = 48;
const DECK_CODE_TARGET_RE = /\(([^()\s]+\/[^()\s]*)\)/;
const GITHUB_REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const HOST_PATH_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[^\s]*)?$/i;

/**
 * Turns a deck's `builder.code` text such as "Open on GitHub (owner/repo)",
 * "Project page (lab.github.io/page)" or "Open on Hugging Face (org/model)"
 * into a working URL. Anything whose first segment is a domain links to that
 * site directly instead of being forced into a github.com URL.
 */
export function deckCodeUrl(code: string | undefined | null): string | undefined {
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

export function buildFallbackTrendingFromDecks(
  decks: Record<string, PaperDeck>,
): TrendingPaper[] {
  const kinds: Array<'what' | 'how' | 'signal'> = ['what', 'how', 'signal'];
  const items: TrendingPaper[] = [];

  for (const deck of Object.values(decks)) {
    const arxivId = deck.arxivId?.trim();
    if (!arxivId) continue;

    const cover = deck.slides.find(
      (s): s is Extract<PaperDeck['slides'][number], { type: 'cover' }> =>
        s.type === 'cover',
    );
    const bulletSlides = deck.slides.filter(
      (s): s is Extract<PaperDeck['slides'][number], { type: 'bullets' }> =>
        s.type === 'bullets',
    );
    const visualSlides = deck.slides.filter(
      (s): s is Extract<PaperDeck['slides'][number], { type: 'visual' }> =>
        s.type === 'visual',
    );

    const githubRepo = deckCodeUrl(deck.builder?.code);

    const rawBullets = bulletSlides.flatMap((s) => s.bullets).slice(0, 3);
    const bullets =
      rawBullets.length > 0
        ? rawBullets.map((b, idx) => ({
            kind: kinds[idx] ?? 'how',
            label: b.lead,
            text: b.text,
          }))
        : [
            {
              kind: 'what' as const,
              label: 'Core idea',
              text: deck.gist,
            },
          ];

    const authors = Array.isArray(deck.authors)
      ? deck.authors.map((a) => a.trim()).filter(Boolean)
      : [];

    items.push({
      arxivId,
      title: deck.paperTitle?.trim() || cover?.heading || `arXiv:${arxivId}`,
      abstract: deck.gist,
      aiKeywords: Array.from(
        new Set(
          [deck.topic, cover?.tag].filter(
            (v): v is string => typeof v === 'string' && v.trim().length > 0,
          ),
        ),
      ),
      authors,
      publishedDate: (deck.generatedAt || new Date().toISOString()).slice(0, 10),
      upvotes: 0,
      numComments: 0,
      thumbnailUrl: '',
      mediaUrls: visualSlides.map((v) => v.mediaUrl),
      orgName: deck.orgName?.trim() || undefined,
      githubRepo,
      url: `https://arxiv.org/abs/${arxivId}`,
      pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
      topic: VALID_TOPICS.has(deck.topic) ? deck.topic : 'AI Research',
      bullets,
      deck,
    });
  }

  return items;
}

export function readCachedTrendingPapers(): TrendingPaper[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(TRENDING_CACHE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrendingPaper[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedTrendingPapers(items: TrendingPaper[]): void {
  try {
    if (
      typeof window === 'undefined' ||
      !window.localStorage ||
      items.length === 0
    ) {
      return;
    }
    window.localStorage.setItem(
      TRENDING_CACHE_KEY,
      JSON.stringify(items.slice(0, TRENDING_CACHE_MAX_ITEMS)),
    );
  } catch {
    // ignore storage quota errors
  }
}
