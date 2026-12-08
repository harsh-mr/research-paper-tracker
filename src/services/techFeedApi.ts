import type { RawTechFeedItem } from '../../shared/techFeedParser';
import type { TrendingPaper } from '../types/paper';
import { distillThreeBullets, inferTopic, stripLatex } from './paperSummary';

const TECH_FEED_CACHE_KEY = 'quanta_tech_feed_cache_v1';

export function isTechFeedItem(
  item: Pick<TrendingPaper, 'sourceKind'> | null | undefined,
): boolean {
  return Boolean(item && (item.sourceKind === 'hackernews' || item.sourceKind === 'lab_blog'));
}

export function normalizeTechFeedItems(rawItems: RawTechFeedItem[]): TrendingPaper[] {
  const results: TrendingPaper[] = [];

  for (const raw of rawItems) {
    if (!raw?.id || !raw?.title || !raw?.url) continue;
    const cleanTitle = stripLatex(raw.title).trim();
    const cleanSummary = stripLatex(raw.summary || '').trim();
    const tags = Array.isArray(raw.tags) ? raw.tags.filter(Boolean) : [];
    const topic = inferTopic(cleanTitle, cleanSummary, tags);
    const mediaUrls =
      raw.imageUrl && raw.imageUrl.startsWith('https://') ? [raw.imageUrl] : [];

    const fallbackSummary =
      cleanSummary ||
      (raw.sourceKind === 'hackernews'
        ? `Trending on ${raw.sourceName} (${raw.points} points, ${raw.numComments} comments) from ${raw.articleDomain}.`
        : `Official announcement published on ${raw.sourceName} (${raw.articleDomain}).`);

    const bullets = distillThreeBullets({
      title: cleanTitle,
      abstract: fallbackSummary,
      aiSummary: cleanSummary || undefined,
      aiKeywords: tags,
      githubRepo: raw.githubRepo,
      upvotes: raw.points,
      orgName: raw.sourceName,
      hasDemoVideo: false,
    });

    results.push({
      arxivId: raw.id,
      title: cleanTitle,
      abstract: fallbackSummary,
      aiSummary: cleanSummary || undefined,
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
      sourceKind: raw.sourceKind,
      sourceName: raw.sourceName,
      discussionUrl: raw.discussionUrl,
      articleDomain: raw.articleDomain,
    });
  }

  return results;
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
    window.localStorage.setItem(TECH_FEED_CACHE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}
