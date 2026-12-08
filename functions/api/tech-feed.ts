import {
  buildTechSlug,
  extractArticleInsights,
  extractDomain,
  extractGithubRepo,
  extractHnDiscussionHighlights,
  isHighSignalTechStory,
  normalizeIsoDate,
  parseRssItems,
  stripHtmlToText,
  type HnItemChild,
  type RawTechFeedItem,
} from '../../shared/techFeedParser.ts';

interface AlgoliaHit {
  objectID?: string;
  title?: string;
  url?: string | null;
  story_text?: string | null;
  author?: string;
  points?: number;
  num_comments?: number;
  created_at?: string;
  _tags?: string[];
}

interface LabFeedConfig {
  id: string;
  name: string;
  url: string;
  limit: number;
  requireTechFilter?: boolean;
}

const LAB_FEEDS: LabFeedConfig[] = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    url: 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml',
    limit: 4,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    url: 'https://openai.com/news/rss.xml',
    limit: 6,
    requireTechFilter: true,
  },
  {
    id: 'deepmind',
    name: 'Google DeepMind',
    url: 'https://deepmind.google/blog/rss.xml',
    limit: 4,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    url: 'https://huggingface.co/blog/feed.xml',
    limit: 4,
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    url: 'https://blog.cloudflare.com/rss/',
    limit: 4,
  },
];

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

async function fetchHnStories(): Promise<RawTechFeedItem[]> {
  const cutoffSec = Math.floor(Date.now() / 1000) - 72 * 3600;
  const [frontRes, showRes] = await Promise.allSettled([
    fetchTextWithTimeout(
      'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=35',
      4_500,
      256 * 1024,
      'application/json',
    ),
    fetchTextWithTimeout(
      `https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&numericFilters=created_at_i>${cutoffSec},points>35&hitsPerPage=20`,
      4_500,
      256 * 1024,
      'application/json',
    ),
  ]);

  const rawHits: AlgoliaHit[] = [];
  for (const res of [frontRes, showRes]) {
    if (res.status !== 'fulfilled' || !res.value) continue;
    try {
      const parsed = JSON.parse(res.value.text) as { hits?: AlgoliaHit[] };
      if (Array.isArray(parsed.hits)) rawHits.push(...parsed.hits);
    } catch {
      // ignore malformed JSON
    }
  }

  const seen = new Set<string>();
  const items: RawTechFeedItem[] = [];

  for (const hit of rawHits) {
    const objectID = hit.objectID?.trim();
    const title = hit.title?.trim() ?? '';
    if (!objectID || !title || seen.has(objectID)) continue;
    seen.add(objectID);

    const points = typeof hit.points === 'number' ? hit.points : 0;
    const tags = Array.isArray(hit._tags) ? hit._tags : [];
    const isShowHn = /^show hn:/i.test(title) || tags.includes('show_hn');
    if (points < (isShowHn ? 35 : 65)) continue;

    const discussionUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(objectID)}`;
    const url = hit.url?.trim() || discussionUrl;
    // Skip direct arXiv paper links on HN since they already live in the Papers stream
    if (/^https?:\/\/(?:www\.)?arxiv\.org\//i.test(url)) continue;

    const rawStorySummary = hit.story_text ? stripHtmlToText(hit.story_text).slice(0, 320) : '';
    // Ignore HN story_text that is just a bare URL or link dump with no prose
    const storySummary =
      rawStorySummary.replace(/https?:\/\/\S+/gi, '').trim().length >= 30 ? rawStorySummary : '';
    if (!isHighSignalTechStory(title, url, tags, storySummary)) continue;

    const articleDomain = extractDomain(url) || 'news.ycombinator.com';
    items.push({
      id: `hn:${objectID}`,
      sourceKind: 'hackernews',
      sourceName: isShowHn ? 'Show HN' : 'Hacker News',
      title: title.replace(/^Show HN:\s*/i, '').trim() || title,
      summary: storySummary,
      url,
      discussionUrl,
      articleDomain,
      authors: hit.author ? [hit.author] : [],
      publishedDate: normalizeIsoDate(hit.created_at),
      points,
      numComments: typeof hit.num_comments === 'number' ? hit.num_comments : 0,
      tags: isShowHn ? ['Show HN', 'Open Source'] : ['Hacker News'],
      githubRepo: extractGithubRepo(url, storySummary),
    });
  }

  items.sort((a, b) => b.points - a.points || b.numComments - a.numComments);
  return items.slice(0, 12);
}

async function fetchLabBlogStories(): Promise<RawTechFeedItem[]> {
  const settled = await Promise.allSettled(
    LAB_FEEDS.map(async (feed) => {
      const fetched = await fetchTextWithTimeout(
        feed.url,
        4_500,
        96 * 1024,
        'application/rss+xml, application/atom+xml, application/xml, text/xml',
      );
      if (!fetched) return [] as RawTechFeedItem[];
      const parsed = parseRssItems(fetched.text, feed.limit);
      const out: RawTechFeedItem[] = [];
      for (const entry of parsed) {
        if (
          feed.requireTechFilter &&
          !isHighSignalTechStory(entry.title, entry.link, entry.categories, entry.description)
        ) {
          continue;
        }
        const articleDomain = extractDomain(entry.link);
        const cleanDesc =
          entry.description.trim().toLowerCase() === entry.title.trim().toLowerCase()
            ? ''
            : entry.description;
        out.push({
          id: buildTechSlug(`blog-${feed.id}`, entry.link),
          sourceKind: 'lab_blog',
          sourceName: feed.name,
          title: entry.title,
          summary: cleanDesc,
          url: entry.link,
          articleDomain,
          authors: entry.authors.length > 0 ? entry.authors : [feed.name],
          publishedDate: entry.publishedDate,
          points: 0,
          numComments: 0,
          tags: [feed.name, ...entry.categories].slice(0, 4),
          imageUrl: entry.imageUrl,
          githubRepo: extractGithubRepo(entry.link, cleanDesc),
        });
        if (out.length >= 3) break;
      }
      return out;
    }),
  );

  const items: RawTechFeedItem[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') items.push(...res.value);
  }
  items.sort((a, b) => b.publishedDate.localeCompare(a.publishedDate));
  return items.slice(0, 14);
}

async function enrichArticleAndDiscussion(items: RawTechFeedItem[]): Promise<RawTechFeedItem[]> {
  // Keep subrequest count safely under Cloudflare Workers' 50-subrequest limit:
  // 7 discovery calls + up to 16 article HTML fetches + up to 9 HN item calls = <= 32 subrequests.
  const articleTargets = items
    .filter(
      (it) =>
        it.url.startsWith('https://') &&
        !/^https?:\/\/(?:news\.ycombinator\.com|twitter\.com|x\.com)\//i.test(it.url),
    )
    .slice(0, 16);

  const hnTargets = items
    .filter((it) => it.discussionUrl && it.numComments > 0)
    .slice(0, 9);

  const articleById = new Map<
    string,
    { description?: string; imageUrl?: string; highlights: string[] }
  >();
  const discussionById = new Map<string, Array<{ author: string; text: string }>>();

  await Promise.allSettled([
    ...articleTargets.map(async (item) => {
      const res = await fetchTextWithTimeout(item.url, 3_000, 200 * 1024, 'text/html');
      if (!res) return;
      const extracted = extractArticleInsights(res.text, res.finalUrl, item.title, 6);
      if (extracted.description || extracted.imageUrl || extracted.highlights.length > 0) {
        articleById.set(item.id, extracted);
      }
    }),
    ...hnTargets.map(async (item) => {
      const idMatch = item.discussionUrl?.match(/[?&]id=(\d+)/);
      if (!idMatch?.[1]) return;
      const storyId = Number(idMatch[1]);
      const res = await fetchTextWithTimeout(
        `https://hn.algolia.com/api/v1/search?tags=comment,story_${idMatch[1]}&hitsPerPage=24`,
        2_500,
        128 * 1024,
        'application/json',
      );
      if (!res) return;
      try {
        const parsed = JSON.parse(res.text) as {
          hits?: Array<{ author?: string; comment_text?: string; parent_id?: number; children?: unknown[] }>;
        };
        const hits = Array.isArray(parsed.hits) ? parsed.hits : [];
        // Prefer direct top-level comments discussing the story itself, then fall back to all hits
        const rootHits = hits.filter((h) => h.parent_id === storyId);
        const ordered = [...rootHits, ...hits.filter((h) => h.parent_id !== storyId)];
        const asChildren: HnItemChild[] = ordered.map((h) => ({
          author: h.author,
          text: h.comment_text,
          children: Array.isArray(h.children) ? new Array(h.children.length).fill({}) : [],
        }));
        const comments = extractHnDiscussionHighlights(asChildren, 3);
        if (comments.length > 0) {
          discussionById.set(item.id, comments);
        }
      } catch {
        // ignore malformed JSON
      }
    }),
  ]);

  return items.map((item) => {
    const art = articleById.get(item.id);
    const disc = discussionById.get(item.id);
    const summary =
      item.summary && item.summary.length >= 60
        ? item.summary
        : art?.description || item.summary || '';
    const highlights = art?.highlights && art.highlights.length > 0 ? art.highlights : item.highlights;
    return {
      ...item,
      summary,
      imageUrl: item.imageUrl || art?.imageUrl,
      highlights,
      discussionHighlights: disc && disc.length > 0 ? disc : item.discussionHighlights,
    };
  });
}

export async function buildTechFeedPayload(): Promise<{
  updatedAt: string;
  items: RawTechFeedItem[];
}> {
  const [hnItems, blogItems] = await Promise.all([fetchHnStories(), fetchLabBlogStories()]);

  // Deduplicate by normalized URL (prefer Lab Blog when both exist, preserving HN discussion link & points)
  const hnByUrl = new Map<string, RawTechFeedItem>();
  for (const h of hnItems) {
    hnByUrl.set(h.url.replace(/\/+$/, '').toLowerCase(), h);
  }

  const combined: RawTechFeedItem[] = [];
  const usedUrls = new Set<string>();

  for (const b of blogItems) {
    const key = b.url.replace(/\/+$/, '').toLowerCase();
    const matchedHn = hnByUrl.get(key);
    usedUrls.add(key);
    combined.push(
      matchedHn
        ? {
            ...b,
            points: matchedHn.points,
            numComments: matchedHn.numComments,
            discussionUrl: matchedHn.discussionUrl,
          }
        : b,
    );
  }

  for (const h of hnItems) {
    const key = h.url.replace(/\/+$/, '').toLowerCase();
    if (usedUrls.has(key)) continue;
    usedUrls.add(key);
    combined.push(h);
  }

  // Interleave blogs & HN cleanly: top 9 blogs + top 9 HN so every card gets full article + HN enrichment
  const labs = combined.filter((i) => i.sourceKind === 'lab_blog');
  const hns = combined.filter((i) => i.sourceKind === 'hackernews');
  const interleaved: RawTechFeedItem[] = [];
  const maxLen = Math.max(labs.length, hns.length);
  for (let i = 0; i < maxLen; i++) {
    if (labs[i]) interleaved.push(labs[i]);
    if (hns[i]) interleaved.push(hns[i]);
  }

  const enriched = await enrichArticleAndDiscussion(interleaved.slice(0, 18));
  return {
    updatedAt: new Date().toISOString(),
    items: enriched,
  };
}

export const onRequestGet: PagesFunction = async () => {
  try {
    const payload = await buildTechFeedPayload();
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=600',
      },
    });
  } catch {
    return new Response(
      JSON.stringify({ updatedAt: new Date().toISOString(), items: [] }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=120',
        },
      },
    );
  }
};
