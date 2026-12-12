import type { RawTechFeedItem } from '../../shared/techFeedParser';
import type { PaperBullet, PaperDeck, TrendingPaper } from '../types/paper';
import { isValidPaperDeck } from './deckBuilder';
import { inferTopic, stripLatex } from './paperSummary';

const TECH_FEED_CACHE_KEY = 'quanta_tech_feed_cache_v3';

export function isTechFeedItem(
  item: Pick<TrendingPaper, 'sourceKind'> | null | undefined,
): boolean {
  return Boolean(item && (item.sourceKind === 'hackernews' || item.sourceKind === 'lab_blog'));
}

const TECH_SYSTEMS_RE =
  /\b(?:security|cve|rce|zero-day|0-day|vulnerability|exploit|linux|kernel|tcp|http|quic|ssh|tls|cryptograph|post-quantum|pqc|ml-kem|cloudflare|hashicorp|ci systems|postgres|postgresql|sqlite|duckdb|database|compiler|lua|rust|zig|wasm|ebpf|docker|kubernetes|browser|codec|video decoder|dns|domain|url|enigma|cipher|environment variables|schema validation|cli|runtime)\b/i;

function inferTechTopic(title: string, summary: string, tags: string[]): string {
  const combined = `${title} ${summary} ${tags.join(' ')}`;
  const inferred = inferTopic(title, summary, tags);
  if (inferred === 'AI Research' && TECH_SYSTEMS_RE.test(combined)) {
    return 'Systems';
  }
  return inferred;
}

function inferInsightLabel(text: string, idx: number): string {
  if (/\b(?:vulnerabilit|exploit|rce|cve|patch|mitigat|hijack|attack|malicious|overflow|security)\b/i.test(text)) {
    return 'Security impact';
  }
  if (/\d+(?:\.\d+)?%|\d+x\b|\b\d+\s*(?:ms|s|GB|MB|KB|px|bits|years|days|months)\b/i.test(text)) {
    return 'Key numbers';
  }
  if (/\b(?:how |works by|architecture|pipeline|protocol|algorithm|uses |built on|written in|powered by|decoder|kernel|compiler)\b/i.test(text)) {
    return 'How it works';
  }
  if (/\b(?:open-source|github|mit |apache|release|available|deploy|launch|support|standard)\b/i.test(text)) {
    return 'Availability';
  }
  if (idx === 0) return 'Core finding';
  if (idx === 1) return 'Technical detail';
  return 'Takeaway';
}

function buildTechBullets(
  raw: RawTechFeedItem,
  cleanSummary: string,
  highlights: string[],
  discussionHighlights: Array<{ author: string; text: string }>,
): PaperBullet[] {
  const pool: Array<{ label: string; text: string }> = [];

  if (cleanSummary && cleanSummary.length >= 45) {
    pool.push({ label: 'Overview', text: cleanSummary });
  }
  for (const h of highlights) {
    if (pool.length >= 4) break;
    if (h && !pool.some((p) => p.text.slice(0, 48).toLowerCase() === h.slice(0, 48).toLowerCase())) {
      pool.push({ label: inferInsightLabel(h, pool.length), text: h });
    }
  }
  if (pool.length < 3 && discussionHighlights.length > 0) {
    for (const d of discussionHighlights) {
      if (pool.length >= 3) break;
      pool.push({ label: `@${d.author} on HN`, text: d.text });
    }
  }

  if (pool.length === 0) {
    pool.push({
      label: 'Summary',
      text:
        raw.sourceKind === 'hackernews'
          ? `Featured on ${raw.sourceName} from ${raw.articleDomain} with ${raw.points} points and ${raw.numComments} comments.`
          : `Official announcement from ${raw.sourceName} published on ${raw.articleDomain}.`,
    });
  }
  if (pool.length === 1) {
    pool.push({
      label: raw.githubRepo ? 'Open Source' : 'Source',
      text: raw.githubRepo
        ? `Includes open-source code repository at ${raw.githubRepo.replace(/^https?:\/\//, '')}.`
        : `Published on ${raw.articleDomain}${raw.numComments > 0 ? ` · ${raw.numComments} comments on Hacker News` : ''}.`,
    });
  }

  const kinds: Array<'what' | 'how' | 'signal'> = ['what', 'how', 'signal'];
  return pool.slice(0, 4).map((entry, idx) => ({
    kind: kinds[Math.min(idx, 2)],
    label: entry.label,
    text: entry.text,
  }));
}

export function normalizeTechFeedItems(rawItems: RawTechFeedItem[]): TrendingPaper[] {
  const results: TrendingPaper[] = [];

  for (const raw of rawItems) {
    if (!raw?.id || !raw?.title || !raw?.url) continue;
    const validDeck: PaperDeck | undefined = isValidPaperDeck(raw.deck) ? raw.deck : undefined;
    const cleanTitle = stripLatex(validDeck?.paperTitle || raw.title).trim();
    const cleanSummary = stripLatex(validDeck?.gist || raw.summary || '').trim();
    const highlights = Array.isArray(raw.highlights)
      ? raw.highlights.map((h) => stripLatex(h).trim()).filter((h) => h.length >= 35)
      : [];
    const discussionHighlights = Array.isArray(raw.discussionHighlights)
      ? raw.discussionHighlights
          .filter((d) => d?.author && d?.text)
          .map((d) => ({ author: d.author.trim(), text: stripLatex(d.text).trim() }))
          .filter((d) => d.text.length >= 35)
      : [];

    const tags = Array.isArray(raw.tags) ? raw.tags.filter(Boolean) : [];
    const topic =
      validDeck?.topic || inferTechTopic(cleanTitle, `${cleanSummary} ${highlights.join(' ')}`, tags);

    const deckVisualUrls = validDeck
      ? validDeck.slides
          .filter((s): s is Extract<PaperDeck['slides'][number], { type: 'visual' }> => s.type === 'visual')
          .map((s) => s.mediaUrl)
      : [];
    const mediaUrls = Array.from(
      new Set([
        ...deckVisualUrls,
        ...(raw.imageUrl && raw.imageUrl.startsWith('https://') ? [raw.imageUrl] : []),
      ]),
    );

    const leadAbstract =
      cleanSummary ||
      highlights[0] ||
      discussionHighlights[0]?.text ||
      (raw.sourceKind === 'hackernews'
        ? `Featured on ${raw.sourceName} (${raw.points} points, ${raw.numComments} comments) from ${raw.articleDomain}.`
        : `Official announcement published on ${raw.sourceName} (${raw.articleDomain}).`);

    const bullets = buildTechBullets(raw, cleanSummary, highlights, discussionHighlights);

    results.push({
      arxivId: raw.id,
      title: cleanTitle,
      abstract: leadAbstract,
      aiSummary: cleanSummary || highlights[0] || undefined,
      aiKeywords: tags,
      authors: Array.isArray(raw.authors) ? raw.authors : [],
      publishedDate: raw.publishedDate || new Date().toISOString().slice(0, 10),
      upvotes: typeof raw.points === 'number' ? raw.points : 0,
      numComments: typeof raw.numComments === 'number' ? raw.numComments : 0,
      thumbnailUrl: '',
      mediaUrls,
      orgName: raw.sourceName,
      githubRepo: raw.githubRepo,
      url: raw.url,
      pdfUrl: raw.url,
      topic,
      bullets,
      deck: validDeck,
      sourceKind: raw.sourceKind,
      sourceName: raw.sourceName,
      discussionUrl: raw.discussionUrl,
      articleDomain: raw.articleDomain,
      highlights: highlights.length > 0 ? highlights : undefined,
      discussionHighlights: discussionHighlights.length > 0 ? discussionHighlights : undefined,
    });
  }

  return results;
}

const TECH_BATCH_LIMIT = 100;
export const TECH_FEED_CACHE_LIMIT = 20;

export interface TechFeedPageResult {
  items: TrendingPaper[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export async function fetchTechFeedItems(): Promise<TrendingPaper[]> {
  try {
    const res = await fetch('/api/tech-feed', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return readCachedTechFeedItems();
    const data = (await res.json()) as { items?: RawTechFeedItem[] };
    const normalized = normalizeTechFeedItems(Array.isArray(data.items) ? data.items : []);
    if (normalized.length > 0) {
      writeCachedTechFeedItems(normalized);
      return normalized;
    }
    return readCachedTechFeedItems();
  } catch {
    return readCachedTechFeedItems();
  }
}

export async function fetchTechFeedPage(
  options: { limit?: number; offset?: number; topic?: string } = {},
): Promise<TechFeedPageResult> {
  const limit = Math.max(1, Math.min(100, options.limit ?? 20));
  const offset = Math.max(0, options.offset ?? 0);
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (options.topic?.trim()) {
    params.set('topic', options.topic.trim());
  }

  try {
    const res = await fetch(`/api/tech-feed?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      if (offset === 0) {
        const cached = readCachedTechFeedItems();
        return { items: cached, total: cached.length, offset: 0, limit, hasMore: false };
      }
      return { items: [], total: 0, offset, limit, hasMore: false };
    }
    const data = (await res.json()) as {
      items?: RawTechFeedItem[];
      total?: unknown;
      offset?: unknown;
      limit?: unknown;
      hasMore?: unknown;
    };
    const normalized = normalizeTechFeedItems(Array.isArray(data.items) ? data.items : []);
    if (offset === 0) {
      if (normalized.length > 0) {
        writeCachedTechFeedItems(normalized);
      } else {
        const cached = readCachedTechFeedItems();
        if (cached.length > 0) {
          return { items: cached, total: cached.length, offset: 0, limit, hasMore: false };
        }
      }
    }
    const total =
      typeof data.total === 'number' && Number.isFinite(data.total)
        ? data.total
        : normalized.length;
    const resolvedOffset =
      typeof data.offset === 'number' && Number.isFinite(data.offset)
        ? data.offset
        : offset;
    const resolvedLimit =
      typeof data.limit === 'number' && Number.isFinite(data.limit)
        ? data.limit
        : limit;
    const hasMore = typeof data.hasMore === 'boolean' ? data.hasMore : false;

    return {
      items: normalized,
      total,
      offset: resolvedOffset,
      limit: resolvedLimit,
      hasMore,
    };
  } catch {
    if (offset === 0) {
      const cached = readCachedTechFeedItems();
      return { items: cached, total: cached.length, offset: 0, limit, hasMore: false };
    }
    return { items: [], total: 0, offset, limit, hasMore: false };
  }
}

export async function fetchTechFeedByIds(
  ids: readonly string[],
): Promise<TrendingPaper[]> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniqueIds.length === 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += TECH_BATCH_LIMIT) {
    chunks.push(uniqueIds.slice(i, i + TECH_BATCH_LIMIT));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const params = new URLSearchParams({ ids: chunk.join(',') });
        const res = await fetch(`/api/tech-feed?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return [];
        const data = (await res.json()) as { items?: RawTechFeedItem[] };
        return normalizeTechFeedItems(Array.isArray(data.items) ? data.items : []);
      } catch {
        return [];
      }
    }),
  );

  return results.flat();
}

export async function fetchTechFeedById(id: string): Promise<TrendingPaper | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;
  try {
    const res = await fetch(`/api/tech-feed?id=${encodeURIComponent(cleanId)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { items?: RawTechFeedItem[] };
    const normalized = normalizeTechFeedItems(Array.isArray(data.items) ? data.items : []);
    return normalized[0] ?? null;
  } catch {
    return null;
  }
}

export function readCachedTechFeedItems(): TrendingPaper[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(TECH_FEED_CACHE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrendingPaper[]) : [];
  } catch {
    return [];
  }
}

export function writeCachedTechFeedItems(items: TrendingPaper[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || items.length === 0) return;
    window.localStorage.setItem(
      TECH_FEED_CACHE_KEY,
      JSON.stringify(items.slice(0, TECH_FEED_CACHE_LIMIT)),
    );
  } catch {
    // ignore storage errors
  }
}
