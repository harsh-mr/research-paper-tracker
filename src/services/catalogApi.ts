import type { CatalogIndexEntry, CatalogIndexPayload } from '../../shared/feedPagination';
import type { TrendingPaper } from '../types/paper';
import { ALLOWED_DECK_TOPICS } from './deckBuilder';

const VALID_TOPICS = new Set<string>(ALLOWED_DECK_TOPICS);

/**
 * Fetches the compact, slide-free `/api/catalog` archive index so Topics, Smart Lenses,
 * Active Labs, Library briefing badges, and full-archive search cover every post
 * without downloading megabytes of slide payloads upfront.
 */
export async function fetchCatalogIndex(): Promise<CatalogIndexPayload | null> {
  try {
    const res = await fetch('/api/catalog', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as Partial<CatalogIndexPayload> | null;
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) {
      return null;
    }
    return {
      version: typeof raw.version === 'number' ? raw.version : 1,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      total: typeof raw.total === 'number' ? raw.total : raw.items.length,
      paperCount: typeof raw.paperCount === 'number' ? raw.paperCount : 0,
      techCount: typeof raw.techCount === 'number' ? raw.techCount : 0,
      items: raw.items,
    };
  } catch {
    return null;
  }
}

/**
 * Converts a lightweight `/api/catalog` entry into a preview `TrendingPaper`
 * (with `catalogMeta` set and `deck: undefined`) for ExploreView topic counts,
 * smart lenses, active labs, and room browsing prior to on-demand full deck hydration.
 */
export function catalogEntryToPreviewItem(entry: CatalogIndexEntry): TrendingPaper {
  const isTech = entry.kind === 'tech';
  const topic = VALID_TOPICS.has(entry.topic)
    ? entry.topic
    : isTech
      ? 'Systems'
      : 'AI Research';
  const aiKeywords = Array.from(
    new Set(
      [entry.topic, entry.coverTag, ...(entry.tags ?? [])].filter(
        (v): v is string => typeof v === 'string' && v.trim().length > 0,
      ),
    ),
  );

  return {
    arxivId: entry.id,
    title: entry.title,
    abstract: entry.gist,
    aiSummary: entry.gist || undefined,
    aiKeywords,
    authors: entry.authors,
    publishedDate: entry.publishedDate || '',
    upvotes: typeof entry.points === 'number' ? entry.points : 0,
    numComments: typeof entry.numComments === 'number' ? entry.numComments : 0,
    thumbnailUrl: '',
    mediaUrls: [],
    orgName: entry.orgName,
    githubRepo: entry.githubRepo,
    url: entry.url,
    pdfUrl: entry.pdfUrl || entry.url,
    topic,
    bullets: entry.gist
      ? [{ kind: 'what', label: 'Core idea', text: entry.gist }]
      : [],
    catalogMeta: {
      slideCount: entry.slideCount,
      hasResults: entry.hasResults,
      hasVideo: entry.hasVideo,
      deckKind: entry.deckKind,
      builderCode: entry.builderCode,
      coverTag: entry.coverTag,
      coverHeading: entry.coverHeading,
      metric: entry.metric,
    },
    ...(isTech
      ? {
          sourceKind: entry.sourceKind ?? 'hackernews',
          sourceName: entry.sourceName,
          discussionUrl: entry.discussionUrl,
          articleDomain: entry.articleDomain,
        }
      : {}),
  };
}
