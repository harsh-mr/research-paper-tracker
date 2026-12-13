import { findSeoCollectionPage } from '../../shared/seo';
import type { RawTechFeedItem } from '../../shared/techFeedParser';
import type { AppView, Paper, PaperDeck, RadarEntry, TrendingPaper } from '../types/paper';
import type { PaperBriefing } from './deckBuilder';
import type { BriefsFilter } from './topicCatalog';
import {
  fetchArxivById,
  fetchDoiMetadata,
  fetchedDraftToTrendingPaper,
} from './paperApis';
import { stripLatex } from './paperSummary';
import { isTechFeedItem, normalizeTechFeedItems } from './techFeedApi';
import {
  buildFallbackTrendingFromDecks,
  fetchCuratedDecksPage,
  normalizeArxivId,
} from './trendingApi';

export interface ShareablePost {
  /** Canonical Quanta Feed post ID (arXiv ID, hn:<id>, blog-..., doi:..., or empty if URL-only). */
  postId?: string;
  /** External fallback URL when a saved item has no canonical Quanta Feed post ID. */
  externalUrl?: string;
  title: string;
  summary: string;
  sourceLabel: string;
  topic?: string;
  /** 0-based active slide index when sharing from a visual deck. */
  slideIndex?: number;
  /** Total slide count when sharing from a visual deck. */
  slideCount?: number;
  enableConciseCard?: boolean;
  finding?: string;
  caveat?: string;
  metricValue?: string;
  metricLabel?: string;
  metricBaseline?: string;
  authorsLine?: string;
  publishedDate?: string;
  surface?: 'feed' | 'topics' | 'radar' | 'library' | 'shared_link';
}

export interface ParsedShareLocation {
  view: AppView;
  focusedArxivId?: string;
  /** 0-based slide index parsed from &slide=<1-based>. */
  focusedSlideIndex?: number;
  selectedPaperId?: string;
  initialBriefsChannel?: 'for-you' | 'papers' | 'tech';
  initialTopicRoom?: BriefsFilter;
}

export interface ShareChannelLinks {
  url: string;
  title: string;
  summary: string;
  shareText: string;
  textWithUrl: string;
  whatsappUrl: string;
  xUrl: string;
  linkedinUrl: string;
  emailUrl: string;
}

const ARXIV_ID_RE = /^(?:\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?)$/i;

const ABBREVIATION_END_RE =
  /\b(?:vs|e\.g|i\.e|et al|fig|figs|eq|eqs|tab|tabs|sec|secs|dr|prof|mr|mrs|ms|no|nos|vol|pp|approx|cf|etc|al|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.$/i;

function getDefaultOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'https://quantafeed.com';
}

function clampSentence(text: string, maxLen: number): string {
  const clean = stripLatex(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

function sliceToCodePoints(str: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) return '';
  const chars = Array.from(str);
  if (chars.length <= maxCodePoints) return str;
  return chars.slice(0, maxCodePoints).join('');
}

function findSentenceEndIndices(clean: string): number[] {
  const ends: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === '。' || ch === '！' || ch === '？') {
      ends.push(i + 1);
      continue;
    }
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    let end = i + 1;
    while (end < clean.length && /["'”’)\]]/.test(clean[end])) {
      end++;
    }

    const next = clean[end];
    if (next !== undefined && !/\s/.test(next)) continue;

    if (ch === '.') {
      const before = clean.slice(0, i + 1);
      if (ABBREVIATION_END_RE.test(before)) continue;
      if (/(?:^|\s)[A-Z]\.$/.test(before)) continue;
      if (/^\d+\.$/.test(before.trim())) continue;
    }

    ends.push(end);
  }
  return ends;
}

export function pickCompleteSentence(text: string, maxLen: number): string {
  if (!text || maxLen <= 0) return '';
  const clean = stripLatex(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  if (maxLen === 1) return '…';

  const ends = findSentenceEndIndices(clean).filter((end) => end <= maxLen);
  const minAcceptableSentenceEnd = Math.min(18, Math.floor(maxLen * 0.25));
  const lastEnd = ends.length > 0 ? ends[ends.length - 1] : 0;
  if (lastEnd >= minAcceptableSentenceEnd) {
    return clean.slice(0, lastEnd).trim();
  }

  const budget = Math.max(1, maxLen - 1);
  const rawSlice = sliceToCodePoints(clean, budget);
  const remainder = clean.slice(rawSlice.length);
  const endsOnCompleteWord =
    !remainder || /^\s/.test(remainder) || /^[,.;:!?)}\]]+(?:\s|$)/.test(remainder);

  let candidate = rawSlice;
  if (!endsOnCompleteWord) {
    const lastSpace = rawSlice.lastIndexOf(' ');
    const minClauseIdx = Math.floor(rawSlice.length * 0.68);
    let clauseBreak = -1;
    for (const m of rawSlice.matchAll(/[,;:—–](?=\s)/g)) {
      const idx = m.index ?? -1;
      if (idx >= minClauseIdx) {
        clauseBreak = idx;
      }
    }
    if (clauseBreak > 0) {
      candidate = rawSlice.slice(0, clauseBreak);
    } else if (lastSpace > 0) {
      candidate = rawSlice.slice(0, lastSpace);
    } else {
      const hasCjk = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(rawSlice);
      if (!hasCjk) {
        const sepMatch = Math.max(
          rawSlice.lastIndexOf('/'),
          rawSlice.lastIndexOf('-'),
          rawSlice.lastIndexOf('_'),
          rawSlice.lastIndexOf('&'),
          rawSlice.lastIndexOf('?'),
        );
        if (sepMatch >= Math.floor(rawSlice.length * 0.4)) {
          candidate = rawSlice.slice(0, sepMatch + 1);
        }
      }
    }
  }

  const stripped = candidate.replace(/[,:;.\-–—\s]+$/, '').trim();
  return stripped ? `${stripped}…` : `${rawSlice.trim()}…`;
}

function extractFirstCompleteSentence(text: string, maxLen: number): string {
  if (!text || maxLen <= 0) return '';
  const clean = stripLatex(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const ends = findSentenceEndIndices(clean);
  if (ends.length > 0) {
    const firstEnd = ends[0];
    if (firstEnd >= 18 && firstEnd <= maxLen) {
      return clean.slice(0, firstEnd).trim();
    }
  }
  return pickCompleteSentence(clean, maxLen);
}

export function buildPostShareUrl(
  postId: string,
  options: { origin?: string; slideNumber?: number } = {},
): string {
  const origin = (options.origin || getDefaultOrigin()).replace(/\/+$/, '');
  const cleanId = postId.trim();
  const encodedId = encodeURIComponent(cleanId).replace(/%3A/gi, ':');
  const base = `${origin}/?paper=${encodedId}`;
  const slideNum =
    typeof options.slideNumber === 'number' && Number.isFinite(options.slideNumber)
      ? Math.floor(options.slideNumber)
      : 1;
  return slideNum >= 2 ? `${base}&slide=${slideNum}` : base;
}

function parseSlideParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 2 || parsed > 50) return undefined;
  return parsed - 1;
}

export function parseShareLocation(loc: {
  pathname: string;
  search: string;
  hash: string;
}): ParsedShareLocation {
  const searchParams = new URLSearchParams(loc.search || '');
  const slideIndex = parseSlideParam(searchParams.get('slide'));

  // 1. Canonical query param: /?paper=<id>(&slide=<1-based>)
  const queryPaper = searchParams.get('paper')?.trim();
  if (queryPaper) {
    return {
      view: 'feed',
      focusedArxivId: queryPaper,
      focusedSlideIndex: slideIndex,
    };
  }

  // 2. Clean path alias: /p/<id>(?slide=<1-based>)
  if (loc.pathname && loc.pathname.startsWith('/p/') && loc.pathname.length > 3) {
    try {
      const id = decodeURIComponent(loc.pathname.slice(3)).replace(/\/+$/, '').trim();
      if (id) {
        return {
          view: 'feed',
          focusedArxivId: id,
          focusedSlideIndex: slideIndex,
        };
      }
    } catch {
      // Ignore malformed URI components
    }
  }

  // 3. Clean programmatic SEO pillar & topic paths (/papers, /tech-news, /topics, /topics/<slug>, /open-code, /benchmarks)
  const rawHash = (loc.hash || '').replace(/^#/, '').trim();
  if (!rawHash && loc.pathname && loc.pathname !== '/') {
    const seoPage = findSeoCollectionPage(loc.pathname);
    if (seoPage) {
      if (seoPage.path === '/papers') {
        return { view: 'flow', initialBriefsChannel: 'papers' };
      }
      if (seoPage.path === '/tech-news') {
        return { view: 'flow', initialBriefsChannel: 'tech' };
      }
      if (seoPage.path === '/topics') {
        return { view: 'explore' };
      }
      if (seoPage.kind === 'lens') {
        return {
          view: 'explore',
          initialTopicRoom: { kind: 'lens', value: seoPage.filterValue, label: seoPage.label },
        };
      }
      if (seoPage.kind === 'topic') {
        return {
          view: 'explore',
          initialTopicRoom: { kind: 'topic', value: seoPage.filterValue, label: seoPage.label },
        };
      }
    }
  }

  // 4. Hash routes (including legacy #feed/<id>, #flow, #explore, #topics/<slug>, #explore/<slug>)
  if (!rawHash || rawHash === 'briefs' || rawHash === 'flow') return { view: 'flow' };
  if (rawHash === 'feed') return { view: 'feed' };
  if (rawHash.startsWith('feed/')) {
    try {
      const id = decodeURIComponent(rawHash.slice('feed/'.length)).trim();
      return {
        view: 'feed',
        focusedArxivId: id || undefined,
        focusedSlideIndex: slideIndex,
      };
    } catch {
      return { view: 'feed' };
    }
  }
  if (rawHash === 'topics' || rawHash === 'explore') return { view: 'explore' };
  const lowerHash = rawHash.toLowerCase();
  if (lowerHash.startsWith('topics/') || lowerHash.startsWith('explore/')) {
    const slashIdx = rawHash.indexOf('/');
    const rawSlug = rawHash.slice(slashIdx + 1).replace(/\/+$/, '').trim();
    let slug = rawSlug;
    try {
      slug = decodeURIComponent(rawSlug).replace(/\/+$/, '').trim();
    } catch {
      // Keep rawSlug if malformed URI component
    }
    if (slug) {
      const topicPage = findSeoCollectionPage(`/topics/${slug}`);
      const fallbackPage = !topicPage ? findSeoCollectionPage(`/${slug}`) : undefined;
      const seoPage =
        topicPage ?? (fallbackPage?.kind === 'lens' ? fallbackPage : undefined);
      if (seoPage?.kind === 'topic') {
        return {
          view: 'explore',
          initialTopicRoom: { kind: 'topic', value: seoPage.filterValue, label: seoPage.label },
        };
      }
      if (seoPage?.kind === 'lens') {
        return {
          view: 'explore',
          initialTopicRoom: { kind: 'lens', value: seoPage.filterValue, label: seoPage.label },
        };
      }
    }
    return { view: 'explore' };
  }
  if (rawHash === 'radar') return { view: 'radar' };
  if (rawHash === 'library' || rawHash === 'saved') return { view: 'library' };
  if (rawHash === 'graph') return { view: 'graph' };
  if (rawHash === 'watches') return { view: 'watches' };
  if (rawHash.startsWith('paper/')) {
    try {
      const id = decodeURIComponent(rawHash.slice('paper/'.length)).trim();
      return { view: 'library', selectedPaperId: id || undefined };
    } catch {
      return { view: 'library' };
    }
  }
  return { view: 'flow' };
}

export function buildConciseShareChannels(
  target: ShareablePost,
  options: { origin?: string; includeSlide?: boolean } = {},
): ShareChannelLinks {
  const slideNumber =
    options.includeSlide && typeof target.slideIndex === 'number' && target.slideIndex > 0
      ? target.slideIndex + 1
      : undefined;

  const url = target.postId
    ? buildPostShareUrl(target.postId, { origin: options.origin, slideNumber })
    : target.externalUrl || getDefaultOrigin();

  const title = pickCompleteSentence(target.title, 140);
  const slideSuffix = slideNumber ? ` (Slide ${slideNumber})` : '';

  const rawFinding = (target.finding || target.summary || '').trim();
  const cleanRawFinding = stripLatex(rawFinding).replace(/\s+/g, ' ').trim();
  const finding =
    cleanRawFinding && cleanRawFinding.toLowerCase() !== title.toLowerCase()
      ? extractFirstCompleteSentence(rawFinding, 260)
      : '';

  const metricValue = target.metricValue
    ? stripLatex(target.metricValue).replace(/\s+/g, ' ').trim()
    : '';
  const metricLabel = target.metricLabel ? pickCompleteSentence(target.metricLabel, 80) : '';
  const metricBaseline = target.metricBaseline ? pickCompleteSentence(target.metricBaseline, 80) : '';
  const metricText = metricValue
    ? [
        metricValue,
        metricLabel,
        metricBaseline
          ? metricBaseline.startsWith('(') && metricBaseline.endsWith(')')
            ? metricBaseline
            : `(${metricBaseline})`
          : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  const cleanCaveat = target.caveat ? pickCompleteSentence(target.caveat, 120) : '';
  const cleanSource = stripLatex(target.sourceLabel || 'Quanta Feed')
    .replace(/\s+/g, ' ')
    .trim();

  const lines = [`${title}${slideSuffix}`];
  if (finding) lines.push(finding);
  if (metricText) lines.push(`Result: ${metricText}`);
  if (cleanCaveat) lines.push(`Caveat: ${cleanCaveat}`);
  if (cleanSource) lines.push(`Source: ${cleanSource}`);

  const shareText = lines.join('\n');
  const textWithUrl = `${shareText}\n${url}`;

  const tweetCandidate = finding
    ? `${title}${slideSuffix} — ${finding}`
    : `${title}${slideSuffix} (${cleanSource || 'Quanta Feed'})`;
  const shortTweetText = pickCompleteSentence(tweetCandidate, 215);

  return {
    url,
    title,
    summary: finding,
    shareText,
    textWithUrl,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(textWithUrl)}`,
    xUrl: `https://x.com/intent/tweet?text=${encodeURIComponent(shortTweetText)}&url=${encodeURIComponent(url)}`,
    linkedinUrl: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    emailUrl: `mailto:?subject=${encodeURIComponent(`${title || 'Research Briefing'} — Quanta Feed`)}&body=${encodeURIComponent(`${shareText}\n\nRead the full visual briefing on Quanta Feed:\n${url}`)}`,
  };
}

export function buildShareChannels(
  target: ShareablePost,
  options: { origin?: string; includeSlide?: boolean; format?: 'standard' | 'concise' } = {},
): ShareChannelLinks {
  if (
    options.format === 'concise' ||
    (target.enableConciseCard && options.format !== 'standard')
  ) {
    return buildConciseShareChannels(target, options);
  }

  const slideNumber =
    options.includeSlide && typeof target.slideIndex === 'number' && target.slideIndex > 0
      ? target.slideIndex + 1
      : undefined;

  const url = target.postId
    ? buildPostShareUrl(target.postId, { origin: options.origin, slideNumber })
    : target.externalUrl || getDefaultOrigin();

  const title = clampSentence(target.title, 140);
  const summary = clampSentence(target.summary, 180);
  const slideSuffix = slideNumber ? ` (Slide ${slideNumber})` : '';
  const shareText = summary
    ? `${title}${slideSuffix} — ${summary}`
    : `${title}${slideSuffix} (${target.sourceLabel})`;
  const textWithUrl = `${shareText}\n${url}`;

  const shortTweetText = clampSentence(
    summary ? `${title}${slideSuffix} — ${summary}` : `${title}${slideSuffix}`,
    215,
  );

  return {
    url,
    title,
    summary,
    shareText,
    textWithUrl,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(textWithUrl)}`,
    xUrl: `https://x.com/intent/tweet?text=${encodeURIComponent(shortTweetText)}&url=${encodeURIComponent(url)}`,
    linkedinUrl: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    emailUrl: `mailto:?subject=${encodeURIComponent(`${title} — Quanta Feed`)}&body=${encodeURIComponent(`${shareText}\n\nRead the full visual briefing on Quanta Feed:\n${url}`)}`,
  };
}

export interface TrendingShareOptions {
  enableConciseCard?: boolean;
  surface?: ShareablePost['surface'];
}

function formatAuthorsLine(
  authors: readonly string[] | undefined,
  orgName?: string,
): string | undefined {
  const clean = (authors ?? []).map((a) => stripLatex(a).trim()).filter(Boolean);
  if (clean.length === 0) {
    const org = orgName ? stripLatex(orgName).trim() : '';
    return org || undefined;
  }
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]}, ${clean[1]}`;
  if (clean.length === 3) {
    const three = `${clean[0]}, ${clean[1]}, ${clean[2]}`;
    if (three.length <= 68) return three;
  }
  return `${clean[0]}, ${clean[1]} et al.`;
}

export function trendingItemToShareablePost(
  item: TrendingPaper,
  briefing?: PaperBriefing,
  slideIndex?: number,
  slideCount?: number,
  options?: TrendingShareOptions,
): ShareablePost {
  const isTech = isTechFeedItem(item);
  const title = stripLatex(briefing?.paperTitle || item.title);
  const rawSummary =
    briefing?.gist ||
    item.deck?.gist ||
    briefing?.hookHeadline ||
    item.aiSummary ||
    item.bullets[0]?.text ||
    item.abstract ||
    '';
  const summary =
    rawSummary.trim().toLowerCase() === title.trim().toLowerCase() ? '' : rawSummary;
  const sourceLabel = isTech
    ? item.sourceName || item.articleDomain || 'Quanta Feed'
    : `arXiv:${item.arxivId}`;

  const coverSlide = item.deck?.slides.find(
    (s): s is Extract<PaperDeck['slides'][number], { type: 'cover' }> => s.type === 'cover',
  );
  const catchSlide = item.deck?.slides.find(
    (s): s is Extract<PaperDeck['slides'][number], { type: 'catch' }> => s.type === 'catch',
  );

  const findingCandidates = [
    briefing?.gist,
    item.deck?.gist,
    briefing?.outroPoints?.[0],
    briefing?.glanceBullets?.[0]?.text,
    item.aiSummary,
    item.bullets[0]?.text,
    item.abstract,
  ];
  let finding: string | undefined;
  for (const cand of findingCandidates) {
    if (!cand) continue;
    const picked = extractFirstCompleteSentence(cand, 260);
    if (picked && picked.toLowerCase() !== title.trim().toLowerCase()) {
      finding = picked;
      break;
    }
  }

  const firstLim = briefing?.limitations?.[0] ?? catchSlide?.limitations?.[0];
  const rawCaveat =
    briefing?.builder.catch?.trim() ||
    item.deck?.builder?.catch?.trim() ||
    (firstLim ? firstLim.text?.trim() || firstLim.lead?.trim() : '');
  const caveat = rawCaveat ? pickCompleteSentence(rawCaveat, 140) : undefined;

  const isSurvey = item.deck?.kind === 'survey' || briefing?.kind === 'survey';
  const rawMetric = isSurvey
    ? coverSlide?.metric
    : briefing?.metric ?? coverSlide?.metric;
  const metricValue = rawMetric?.value?.trim() || undefined;
  const metricLabel = metricValue ? rawMetric?.label?.trim() || undefined : undefined;
  const metricBaseline = metricValue ? rawMetric?.baseline?.trim() || undefined : undefined;

  const authorsLine = formatAuthorsLine(
    item.authors?.length ? item.authors : item.deck?.authors,
    item.orgName || item.deck?.orgName,
  );
  const publishedDate =
    item.publishedDate?.trim() ||
    (item.deck?.generatedAt ? item.deck.generatedAt.slice(0, 10) : undefined) ||
    undefined;

  return {
    postId: item.arxivId,
    externalUrl: item.url,
    title,
    summary,
    sourceLabel,
    topic: item.topic,
    slideIndex,
    slideCount,
    ...(finding ? { finding } : {}),
    ...(caveat ? { caveat } : {}),
    ...(metricValue ? { metricValue } : {}),
    ...(metricLabel ? { metricLabel } : {}),
    ...(metricBaseline ? { metricBaseline } : {}),
    ...(authorsLine ? { authorsLine } : {}),
    ...(publishedDate ? { publishedDate } : {}),
    ...(options?.enableConciseCard !== undefined
      ? { enableConciseCard: options.enableConciseCard }
      : {}),
    ...(options?.surface !== undefined ? { surface: options.surface } : {}),
  };
}

export function getShareableIdForPaper(paper: Paper): string | undefined {
  if (paper.arxivId?.trim()) return paper.arxivId.trim();
  if (paper.doi?.trim()) return `doi:${paper.doi.trim().toLowerCase()}`;
  return undefined;
}

export function paperToShareablePost(paper: Paper): ShareablePost {
  const postId = getShareableIdForPaper(paper);
  const sourceLabel = paper.arxivId
    ? `arXiv:${paper.arxivId}`
    : paper.doi
      ? `DOI:${paper.doi}`
      : paper.venue || 'Quanta Feed';

  return {
    postId,
    externalUrl: paper.url || paper.pdfUrl,
    title: stripLatex(paper.title),
    summary: paper.summary || paper.abstract || '',
    sourceLabel,
    topic: paper.tags[0],
  };
}

export function radarEntryToShareablePost(entry: RadarEntry): ShareablePost {
  return {
    postId: entry.arxivId,
    externalUrl: entry.url,
    title: stripLatex(entry.title),
    summary: entry.abstract || '',
    sourceLabel: `arXiv:${entry.arxivId}`,
    topic: entry.primaryCategory,
  };
}

export function getFallbackExternalUrlForPostId(
  postId: string,
): { label: string; url: string } | null {
  const clean = postId.trim();
  const hnMatch = clean.match(/^hn:(\d{4,12})$/i);
  if (hnMatch?.[1]) {
    return {
      label: 'Open on Hacker News',
      url: `https://news.ycombinator.com/item?id=${encodeURIComponent(hnMatch[1])}`,
    };
  }
  const doiMatch = clean.match(/^doi:(.+)$/i);
  if (doiMatch?.[1]) {
    return {
      label: 'Open DOI',
      url: `https://doi.org/${encodeURIComponent(doiMatch[1].trim())}`,
    };
  }
  const bareArxiv = clean.replace(/^arxiv:/i, '');
  if (ARXIV_ID_RE.test(bareArxiv)) {
    return {
      label: `Open arXiv:${bareArxiv}`,
      url: `https://arxiv.org/abs/${encodeURIComponent(bareArxiv)}`,
    };
  }
  return null;
}

async function fetchHnItemDirectly(objectId: string): Promise<TrendingPaper | null> {
  try {
    const res = await fetch(
      `https://hn.algolia.com/api/v1/items/${encodeURIComponent(objectId)}`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string | null;
      url?: string | null;
      text?: string | null;
      author?: string | null;
      points?: number | null;
      created_at?: string | null;
      children?: Array<{ author?: string | null; text?: string | null }>;
    };
    const rawTitle = data.title?.trim() ?? '';
    if (!rawTitle) return null;
    const isShowHn = /^show hn:/i.test(rawTitle);
    const discussionUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(objectId)}`;
    const url = data.url?.trim() || discussionUrl;
    let articleDomain = 'news.ycombinator.com';
    try {
      articleDomain = new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
      // keep default
    }
    const rawItem: RawTechFeedItem = {
      id: `hn:${objectId}`,
      sourceKind: 'hackernews',
      sourceName: isShowHn ? 'Show HN' : 'Hacker News',
      title: rawTitle.replace(/^Show HN:\s*/i, '').trim() || rawTitle,
      summary: data.text ? data.text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320) : '',
      url,
      discussionUrl,
      articleDomain,
      authors: data.author ? [data.author] : [],
      publishedDate: (data.created_at || new Date().toISOString()).slice(0, 10),
      points: typeof data.points === 'number' ? data.points : 0,
      numComments: Array.isArray(data.children) ? data.children.length : 0,
      tags: isShowHn ? ['Show HN', 'Open Source'] : ['Hacker News'],
    };
    return normalizeTechFeedItems([rawItem])[0] ?? null;
  } catch {
    return null;
  }
}

export async function resolveSharedPostById(
  rawPostId: string,
  curatedDecks: Record<string, PaperDeck> = {},
): Promise<TrendingPaper | null> {
  const postId = rawPostId.trim();
  if (!postId) return null;
  const lowerId = postId.toLowerCase();

  // 1. Check already-loaded curated decks in memory (matching canonical arXiv IDs too)
  const normId = normalizeArxivId(postId);
  for (const [key, deck] of Object.entries(curatedDecks)) {
    const deckId = (deck.arxivId || key).trim();
    if (deckId.toLowerCase() === lowerId || normalizeArxivId(deckId) === normId) {
      const built = buildFallbackTrendingFromDecks({ [deckId]: deck });
      if (built[0]) return built[0];
    }
  }

  // 2. Tech posts (Hacker News or AI Lab blog): resolve via /api/post (with Algolia fallback for HN)
  if (/^(?:hn:\d+|blog-[a-z0-9-]+[:\-])/i.test(postId)) {
    try {
      const res = await fetch(`/api/post?id=${encodeURIComponent(postId)}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as { item?: RawTechFeedItem | null };
        if (data.item) {
          const normalized = normalizeTechFeedItems([data.item])[0];
          if (normalized) return normalized;
        }
      }
    } catch {
      // Fall through to client fallback
    }

    const hnMatch = postId.match(/^hn:(\d{4,12})$/i);
    if (hnMatch?.[1]) {
      return fetchHnItemDirectly(hnMatch[1]);
    }
    return null;
  }

  // 3. DOI posts
  const doiMatch = postId.match(/^doi:(.+)$/i);
  if (doiMatch?.[1]) {
    try {
      const draft = await fetchDoiMetadata(doiMatch[1].trim());
      const item = fetchedDraftToTrendingPaper(draft);
      return { ...item, arxivId: postId };
    } catch {
      return null;
    }
  }

  // 4. Lookup older curated paper decks directly from backend archive (`/api/decks?id=...`)
  // before falling back to raw arXiv metadata so deep links always get their authored v2 deck.
  const bareArxiv = postId.replace(/^arxiv:/i, '');
  try {
    const page = await fetchCuratedDecksPage({ id: bareArxiv });
    const built = buildFallbackTrendingFromDecks(page.decks);
    if (built[0]) return built[0];
  } catch {
    // Fall through to arXiv API lookup
  }

  // 5. Any arXiv paper (past trending, Radar, Saved Library, or any arXiv ID ever published)
  if (ARXIV_ID_RE.test(bareArxiv)) {
    try {
      const draft = await fetchArxivById(bareArxiv);
      return fetchedDraftToTrendingPaper(draft);
    } catch {
      return null;
    }
  }

  return null;
}
