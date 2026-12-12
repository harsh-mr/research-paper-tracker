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
const DECK_BATCH_LIMIT = 100;

export interface CuratedDecksPageResult {
  decks: Record<string, PaperDeck>;
  order: string[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export async function fetchCuratedDecks(): Promise<Record<string, PaperDeck>> {
  try {
    const res = await fetch('/api/decks', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return {};
    const raw: unknown = await res.json();
    return parseDailyDecksResponse(raw);
  } catch {
    return {};
  }
}

export async function fetchCuratedDecksPage(
  options: { limit?: number; offset?: number; topic?: string } = {},
): Promise<CuratedDecksPageResult> {
  const limit = Math.max(1, Math.min(100, options.limit ?? 24));
  const offset = Math.max(0, options.offset ?? 0);
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (options.topic?.trim()) {
    params.set('topic', options.topic.trim());
  }

  try {
    const res = await fetch(`/api/decks?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { decks: {}, order: [], total: 0, offset, limit, hasMore: false };
    }
    const raw: unknown = await res.json();
    const decks = parseDailyDecksResponse(raw);
    const meta = (raw && typeof raw === 'object' ? raw : {}) as {
      order?: unknown;
      total?: unknown;
      offset?: unknown;
      limit?: unknown;
      hasMore?: unknown;
    };
    const deckKeys = Object.keys(decks);
    const order = Array.isArray(meta.order)
      ? meta.order.filter((id): id is string => typeof id === 'string' && Boolean(decks[id]))
      : deckKeys;
    const total =
      typeof meta.total === 'number' && Number.isFinite(meta.total)
        ? meta.total
        : deckKeys.length;
    const resolvedOffset =
      typeof meta.offset === 'number' && Number.isFinite(meta.offset)
        ? meta.offset
        : offset;
    const resolvedLimit =
      typeof meta.limit === 'number' && Number.isFinite(meta.limit)
        ? meta.limit
        : limit;
    const hasMore = typeof meta.hasMore === 'boolean' ? meta.hasMore : false;

    return {
      decks,
      order,
      total,
      offset: resolvedOffset,
      limit: resolvedLimit,
      hasMore,
    };
  } catch {
    return { decks: {}, order: [], total: 0, offset, limit, hasMore: false };
  }
}

export async function fetchCuratedDecksByIds(
  ids: readonly string[],
): Promise<Record<string, PaperDeck>> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniqueIds.length === 0) return {};

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += DECK_BATCH_LIMIT) {
    chunks.push(uniqueIds.slice(i, i + DECK_BATCH_LIMIT));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const params = new URLSearchParams({ ids: chunk.join(',') });
        const res = await fetch(`/api/decks?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return {};
        const raw: unknown = await res.json();
        return parseDailyDecksResponse(raw);
      } catch {
        return {};
      }
    }),
  );

  const merged: Record<string, PaperDeck> = {};
  for (const part of results) {
    Object.assign(merged, part);
  }
  return merged;
}

export async function fetchCuratedDeckById(id: string): Promise<PaperDeck | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;
  try {
    const res = await fetch(`/api/decks?id=${encodeURIComponent(cleanId)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const raw: unknown = await res.json();
    const decks = parseDailyDecksResponse(raw);
    const targetNorm = normalizeArxivId(cleanId);
    for (const [key, deck] of Object.entries(decks)) {
      if (normalizeArxivId(deck.arxivId || key) === targetNorm) {
        return deck;
      }
    }
    return Object.values(decks)[0] ?? null;
  } catch {
    return null;
  }
}

/** Match key for arXiv ids: case-insensitive, without an `arXiv:` prefix or `v<N>` version. */
export function normalizeArxivId(id: string): string {
  return id.trim().toLowerCase().replace(/^arxiv:/, '').replace(/v\d+$/, '');
}

/**
 * Attach curated decks to trending items. `pinnedIds` are papers the reader arrived on
 * (a shared or indexed `/?paper=<id>` link): their curated deck is always included,
 * even after today's feed has moved on to newer papers.
 */
export function mergeCuratedDecks(
  items: TrendingPaper[],
  decks: Record<string, PaperDeck>,
  pinnedIds: readonly string[] = [],
): TrendingPaper[] {
  const deckByLowerId = new Map<string, PaperDeck>();
  for (const [key, deck] of Object.entries(decks)) {
    deckByLowerId.set((deck.arxivId || key).trim().toLowerCase(), deck);
  }

  const matchedIds = new Set<string>();
  const merged = items.map((item) => {
    const lowerId = item.arxivId.trim().toLowerCase();
    const match = deckByLowerId.get(lowerId);
    if (!match) return item;
    matchedIds.add(lowerId);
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

  // When Hugging Face Daily Papers rotates before today's curation runs, keep recent
  // authored visual decks visible alongside the new papers so the visual feed never goes text-only.
  if (matchedIds.size < 6 && deckByLowerId.size > matchedIds.size) {
    const unmatchedDecks: Record<string, PaperDeck> = {};
    for (const [lowerId, deck] of deckByLowerId.entries()) {
      if (!matchedIds.has(lowerId)) {
        unmatchedDecks[deck.arxivId || lowerId] = deck;
      }
    }
    const extraCurated = buildFallbackTrendingFromDecks(unmatchedDecks);
    if (extraCurated.length > 0) {
      return [...extraCurated, ...merged];
    }
  }

  const pinned = new Set(pinnedIds.map(normalizeArxivId).filter(Boolean));
  if (pinned.size > 0) {
    const pinnedDecks: Record<string, PaperDeck> = {};
    for (const [lowerId, deck] of deckByLowerId.entries()) {
      if (!matchedIds.has(lowerId) && pinned.has(normalizeArxivId(lowerId))) {
        pinnedDecks[deck.arxivId || lowerId] = deck;
      }
    }
    const pinnedItems = buildFallbackTrendingFromDecks(pinnedDecks);
    if (pinnedItems.length > 0) {
      return [...pinnedItems, ...merged];
    }
  }

  return merged;
}

const TRENDING_CACHE_KEY = 'offprint_trending_cache_v1';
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

export const TRENDING_CACHE_LIMIT = 30;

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
      JSON.stringify(items.slice(0, TRENDING_CACHE_LIMIT)),
    );
  } catch {
    // ignore storage quota errors
  }
}
