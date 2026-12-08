import type { RawTechFeedItem } from '../../shared/techFeedParser';
import type { PaperBullet, TrendingPaper } from '../types/paper';
import { inferTopic, stripLatex } from './paperSummary';

const TECH_FEED_CACHE_KEY = 'quanta_tech_feed_cache_v1';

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

function buildTechBullets(raw: RawTechFeedItem, cleanSummary: string): PaperBullet[] {
  const sentences = cleanSummary
    ? cleanSummary
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 24)
    : [];

  const first =
    sentences[0] ||
    (raw.sourceKind === 'hackernews'
      ? `Featured on ${raw.sourceName} from ${raw.articleDomain} with ${raw.points} points and ${raw.numComments} comments.`
      : `Official announcement from ${raw.sourceName} published on ${raw.articleDomain}.`);

  const second =
    sentences[1] ||
    (raw.githubRepo
      ? `Includes linked open-source code at ${raw.githubRepo.replace(/^https?:\/\//, '')}.`
      : raw.sourceKind === 'hackernews'
        ? `Live community discussion on Hacker News (${raw.numComments} comments) covering implications and engineering trade-offs.`
        : `Published by ${raw.authors[0] || raw.sourceName} on ${raw.publishedDate}.`);

  const third =
    raw.sourceKind === 'hackernews'
      ? `Source: ${raw.articleDomain}${raw.authors[0] ? ` · Submitted by ${raw.authors[0]}` : ''} · ${raw.points} HN points.`
      : raw.points > 0
        ? `Published by ${raw.sourceName} · ${raw.points} points (${raw.numComments} comments) on Hacker News.`
        : `Official ${raw.sourceName} engineering & research feed · ${raw.articleDomain}.`;

  return [
    { kind: 'what', label: 'Summary', text: first },
    { kind: 'how', label: raw.githubRepo && !sentences[1] ? 'Code' : 'Details', text: second },
    { kind: 'signal', label: 'Source', text: third },
  ];
}

export function normalizeTechFeedItems(rawItems: RawTechFeedItem[]): TrendingPaper[] {
  const results: TrendingPaper[] = [];

  for (const raw of rawItems) {
    if (!raw?.id || !raw?.title || !raw?.url) continue;
    const cleanTitle = stripLatex(raw.title).trim();
    const cleanSummary = stripLatex(raw.summary || '').trim();
    const tags = Array.isArray(raw.tags) ? raw.tags.filter(Boolean) : [];
    const topic = inferTechTopic(cleanTitle, cleanSummary, tags);
    const mediaUrls =
      raw.imageUrl && raw.imageUrl.startsWith('https://') ? [raw.imageUrl] : [];

    const fallbackSummary =
      cleanSummary ||
      (raw.sourceKind === 'hackernews'
        ? `Featured on ${raw.sourceName} (${raw.points} points, ${raw.numComments} comments) from ${raw.articleDomain}.`
        : `Official announcement published on ${raw.sourceName} (${raw.articleDomain}).`);

    const bullets = buildTechBullets(raw, cleanSummary);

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
