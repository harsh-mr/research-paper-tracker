import { loadGithubJson } from '../../shared/edgeJson.ts';
import { normalizeLookupId, type CuratedTechPayload } from '../../shared/feedPagination.ts';
import {
  buildTechSlug,
  extractArticleInsights,
  extractDomain,
  extractGithubRepo,
  extractHnDiscussionHighlights,
  normalizeIsoDate,
  parseRssItems,
  stripHtmlToText,
  type HnItemChild,
  type RawTechFeedItem,
} from '../../shared/techFeedParser.ts';

const TECH_DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/tech-decks.json';

interface LabFeedConfig {
  id: string;
  name: string;
  url: string;
}

const LAB_FEEDS: LabFeedConfig[] = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    url: 'https://openai.com/news/rss.xml',
  },
  {
    id: 'deepmind',
    name: 'Google DeepMind',
    url: 'https://deepmind.google/blog/rss.xml',
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    url: 'https://huggingface.co/blog/feed.xml',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    url: 'https://blog.cloudflare.com/rss/',
  },
];

interface AlgoliaItemResponse {
  id?: number;
  title?: string | null;
  url?: string | null;
  text?: string | null;
  author?: string | null;
  points?: number | null;
  created_at?: string | null;
  children?: unknown[];
  type?: string;
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs: number,
  maxBytes = 128 * 1024,
  accept = '*/*',
): Promise<{ text: string; finalUrl: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'QuantaFeed/1.0 (+https://quantafeed.com)',
        Accept: accept,
      },
    });
    if (!res.ok) return null;

    const reader = res.body?.getReader();
    if (!reader) {
      const text = (await res.text()).slice(0, maxBytes);
      return { text, finalUrl: res.url || url };
    }
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (bytes >= maxBytes) {
        await reader.cancel();
        break;
      }
    }
    text += decoder.decode();
    return { text, finalUrl: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function countCommentTree(children: unknown[] | undefined): number {
  if (!Array.isArray(children) || children.length === 0) return 0;
  let total = 0;
  const stack: unknown[] = [...children];
  while (stack.length > 0 && total < 5000) {
    const node = stack.pop() as { text?: string | null; children?: unknown[] } | null;
    if (!node || typeof node !== 'object') continue;
    if (node.text) total++;
    if (Array.isArray(node.children)) {
      for (const child of node.children) stack.push(child);
    }
  }
  return total;
}

async function enrichSingleTechItem(item: RawTechFeedItem): Promise<RawTechFeedItem> {
  const shouldFetchArticle =
    item.url.startsWith('https://') &&
    !/^https?:\/\/(?:news\.ycombinator\.com|twitter\.com|x\.com)\//i.test(item.url);

  const hnIdMatch = item.discussionUrl?.match(/[?&]id=(\d+)/);
  const shouldFetchHn = Boolean(hnIdMatch?.[1] && item.numComments > 0);

  const [articleRes, hnRes] = await Promise.allSettled([
    shouldFetchArticle
      ? fetchTextWithTimeout(item.url, 3_000, 200 * 1024, 'text/html')
      : Promise.resolve(null),
    shouldFetchHn && hnIdMatch?.[1]
      ? fetchTextWithTimeout(
          `https://hn.algolia.com/api/v1/search?tags=comment,story_${hnIdMatch[1]}&hitsPerPage=24`,
          2_500,
          128 * 1024,
          'application/json',
        )
      : Promise.resolve(null),
  ]);

  let extracted: { description?: string; imageUrl?: string; highlights: string[] } | undefined;
  if (articleRes.status === 'fulfilled' && articleRes.value) {
    extracted = extractArticleInsights(
      articleRes.value.text,
      articleRes.value.finalUrl,
      item.title,
      6,
    );
  }

  let discussionHighlights = item.discussionHighlights;
  if (hnRes.status === 'fulfilled' && hnRes.value && hnIdMatch?.[1]) {
    try {
      const storyId = Number(hnIdMatch[1]);
      const parsed = JSON.parse(hnRes.value.text) as {
        hits?: Array<{
          author?: string;
          comment_text?: string;
          parent_id?: number;
          children?: unknown[];
        }>;
      };
      const hits = Array.isArray(parsed.hits) ? parsed.hits : [];
      const rootHits = hits.filter((h) => h.parent_id === storyId);
      const ordered = [...rootHits, ...hits.filter((h) => h.parent_id !== storyId)];
      const asChildren: HnItemChild[] = ordered.map((h) => ({
        author: h.author,
        text: h.comment_text,
        children: Array.isArray(h.children) ? new Array(h.children.length).fill({}) : [],
      }));
      const comments = extractHnDiscussionHighlights(asChildren, 3);
      if (comments.length > 0) discussionHighlights = comments;
    } catch {
      // ignore malformed JSON
    }
  }

  const summary =
    item.summary && item.summary.length >= 60
      ? item.summary
      : extracted?.description || item.summary || '';
  const highlights =
    extracted?.highlights && extracted.highlights.length > 0
      ? extracted.highlights
      : item.highlights;

  return {
    ...item,
    summary,
    imageUrl: item.imageUrl || extracted?.imageUrl,
    highlights,
    discussionHighlights,
  };
}

function isValidTechPayload(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const items = (data as { items?: unknown }).items;
  return Array.isArray(items) && items.length > 0;
}

export async function lookupCuratedTechDeck(
  rawId: string,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<RawTechFeedItem | null> {
  const normId = normalizeLookupId(rawId);
  if (!normId) return null;
  const loaded = await loadGithubJson<CuratedTechPayload>({
    rawUrl: TECH_DECKS_RAW_URL,
    snapshotName: 'tech-decks',
    emptyPayload: '{"version":1,"updatedAt":"","items":[]}',
    isUsable: isValidTechPayload,
    timeoutMs: 3_500,
    waitUntil,
  });
  if (!loaded) return null;
  const items = Array.isArray(loaded.data.items) ? loaded.data.items : [];
  return items.find((it) => it?.id && normalizeLookupId(it.id) === normId) ?? null;
}

export async function resolveTechPostById(
  rawId: string,
  options: { enrich?: boolean; waitUntil?: (promise: Promise<unknown>) => void } = {},
): Promise<RawTechFeedItem | null> {
  const id = rawId.trim();
  if (!id) return null;
  const enrich = options.enrich !== false;

  // 0. Check curated Schema v2 tech decks first (data/tech-decks.json)
  const curated = await lookupCuratedTechDeck(id, options.waitUntil);
  if (curated) return curated;

  // 1. Hacker News story: hn:<numericId>
  const hnMatch = id.match(/^hn:(\d{4,12})$/i);
  if (hnMatch?.[1]) {
    const objectID = hnMatch[1];
    const fetched = await fetchTextWithTimeout(
      `https://hn.algolia.com/api/v1/items/${encodeURIComponent(objectID)}`,
      4_000,
      256 * 1024,
      'application/json',
    );
    if (!fetched) return null;
    try {
      const data = JSON.parse(fetched.text) as AlgoliaItemResponse;
      const rawTitle = data.title?.trim() ?? '';
      if (!rawTitle) return null;
      const isShowHn = /^show hn:/i.test(rawTitle);
      const discussionUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(objectID)}`;
      const url = data.url?.trim() || discussionUrl;
      const rawStorySummary = data.text ? stripHtmlToText(data.text).slice(0, 320) : '';
      const storySummary =
        rawStorySummary.replace(/https?:\/\/\S+/gi, '').trim().length >= 30 ? rawStorySummary : '';
      const articleDomain = extractDomain(url) || 'news.ycombinator.com';
      const numComments = countCommentTree(data.children);

      const baseItem: RawTechFeedItem = {
        id: `hn:${objectID}`,
        sourceKind: 'hackernews',
        sourceName: isShowHn ? 'Show HN' : 'Hacker News',
        title: rawTitle.replace(/^Show HN:\s*/i, '').trim() || rawTitle,
        summary: storySummary,
        url,
        discussionUrl,
        articleDomain,
        authors: data.author ? [data.author] : [],
        publishedDate: normalizeIsoDate(data.created_at ?? undefined),
        points: typeof data.points === 'number' ? data.points : 0,
        numComments,
        tags: isShowHn ? ['Show HN', 'Open Source'] : ['Hacker News'],
        githubRepo: extractGithubRepo(url, storySummary),
      };

      return enrich ? enrichSingleTechItem(baseItem) : baseItem;
    } catch {
      return null;
    }
  }

  // 2. AI Lab blog story: blog-<labId>:<slug> (or legacy blog-<labId>-<slug>)
  const lowerId = id.toLowerCase();
  const matchedFeed = LAB_FEEDS.find(
    (feed) => lowerId.startsWith(`blog-${feed.id}:`) || lowerId.startsWith(`blog-${feed.id}-`),
  );
  if (matchedFeed) {
    const fetched = await fetchTextWithTimeout(
      matchedFeed.url,
      4_500,
      256 * 1024,
      'application/rss+xml, application/atom+xml, application/xml, text/xml',
    );
    if (!fetched) return null;
    const entries = parseRssItems(fetched.text, 50);
    const entry = entries.find(
      (e) => buildTechSlug(`blog-${matchedFeed.id}`, e.link).toLowerCase() === lowerId,
    );
    if (!entry) return null;

    const articleDomain = extractDomain(entry.link);
    const cleanDesc =
      entry.description.trim().toLowerCase() === entry.title.trim().toLowerCase()
        ? ''
        : entry.description;

    const baseItem: RawTechFeedItem = {
      id: buildTechSlug(`blog-${matchedFeed.id}`, entry.link),
      sourceKind: 'lab_blog',
      sourceName: matchedFeed.name,
      title: entry.title,
      summary: cleanDesc,
      url: entry.link,
      articleDomain,
      authors: entry.authors.length > 0 ? entry.authors : [matchedFeed.name],
      publishedDate: entry.publishedDate,
      points: 0,
      numComments: 0,
      tags: [matchedFeed.name, ...entry.categories].slice(0, 4),
      imageUrl: entry.imageUrl,
      githubRepo: extractGithubRepo(entry.link, cleanDesc),
    };

    return enrich ? enrichSingleTechItem(baseItem) : baseItem;
  }

  return null;
}

export const onRequestGet: PagesFunction = async (context) => {
  const reqUrl = new URL(context.request.url);
  const id = (reqUrl.searchParams.get('id') ?? '').trim();

  if (!id || id.length > 160) {
    return new Response(JSON.stringify({ error: 'Missing or invalid post id.' }), {
      status: 400,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }

  try {
    const item = await resolveTechPostById(id, {
      enrich: true,
      waitUntil: context.waitUntil.bind(context),
    });
    if (!item) {
      return new Response(JSON.stringify({ item: null }), {
        status: 404,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=120',
        },
      });
    }

    return new Response(JSON.stringify({ item }), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=600',
      },
    });
  } catch {
    return new Response(JSON.stringify({ item: null }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
};
