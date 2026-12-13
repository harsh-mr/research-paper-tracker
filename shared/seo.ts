/**
 * Server-side SEO / AEO / GEO rendering for the single-page app shell.
 *
 * The React app mounts into an empty `<div id="root">`, so crawlers that do not run
 * JavaScript (and most AI answer-engine bots) would otherwise see only the default shell.
 * These helpers turn every canonical URL into a full semantic page:
 *   - `/` gets the home intro, visible navigation to all topic/vertical pillar pages,
 *     visible FAQ matching the homepage FAQPage schema, and links to every current briefing.
 *   - Pillar & Topic URLs (`/papers`, `/tech-news`, `/topics`, `/open-code`, `/benchmarks`,
 *     `/topics/<slug>`) get unique titles, descriptions, canonicals, CollectionPage + ItemList
 *     + BreadcrumbList + FAQPage JSON-LD, and full SSR HTML lists.
 *   - `/?paper=<id>` gets the briefing's own title, description, canonical URL, Open Graph tags,
 *     Article + BreadcrumbList + auto-generated FAQPage JSON-LD, and the full briefing HTML.
 *   - `/rss.xml`, `/llms.txt`, `/llms-full.txt`, and `Accept: text/markdown` deliver clean
 *     machine-readable feeds & Markdown corpora for RSS readers and AI agents.
 *
 * Used by `functions/_middleware.ts`, `functions/llms.txt.ts`, `functions/rss.xml.ts`,
 * `functions/sitemap.xml.ts`, and the Vite dev mirror in `vite.config.ts`. Pure functions only.
 */
import type { DailyDecksFile, DeckSlide, PaperDeck } from '../src/types/paper.ts';
import type { RawTechFeedItem } from './techFeedParser.ts';
import { stripLatex } from '../src/services/paperSummary.ts';

export type CuratedTechItem = Omit<RawTechFeedItem, 'deck'> & {
  deck?: PaperDeck;
};

export interface CuratedTechFile {
  version: number;
  updatedAt: string;
  items: CuratedTechItem[];
}

export const SITE_ORIGIN = 'https://quantafeed.com';
export const SITE_NAME = 'Quanta Feed';
export const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/og-feed-v2.png`;
export const DEFAULT_OG_IMAGE_ALT =
  'Quanta Feed: AI research papers and daily tech news explained in short visual briefs with benchmarks, equations, and open code.';
/** Home page <title>; index.html must match (checked in seo.test.ts). */
export const SITE_TITLE = 'Quanta Feed — AI Research Papers & Tech News in Short';
/** Home page meta description; index.html must match (checked in seo.test.ts). */
export const SITE_DESCRIPTION =
  'AI research papers from arXiv and top tech news from Hacker News and AI labs, explained in short visual briefs with benchmarks and open code.';
export const DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/daily-decks.json';
export const TECH_DECKS_RAW_URL =
  'https://raw.githubusercontent.com/harsh-mr/research-paper-tracker/main/data/tech-decks.json';
export const SITE_SUMMARY =
  'Quanta Feed explains daily AI research papers (arXiv, Hugging Face Daily Papers) and top tech news (official AI lab blogs and Hacker News) in short, swipeable visual briefs — the problem, method, benchmark tables, and limitations. Includes arXiv Radar, local-first library with BibTeX export, and a citation graph. Free, no account needed.';

/**
 * What the feed pulls in. The lab list mirrors `LAB_FEEDS` in scripts/fetch-tech-for-decks.mjs
 * (seo.test.ts fails if a lab is added there but not named here).
 */
export const FEED_SOURCES: ReadonlyArray<{ name: string; detail: string }> = [
  {
    name: 'Research papers',
    detail: 'trending arXiv and Hugging Face Daily Papers in short visual briefs',
  },
  {
    name: 'AI lab blogs',
    detail: 'official posts from Anthropic, OpenAI, Google DeepMind, Hugging Face and Cloudflare',
  },
  {
    name: 'Hacker News',
    detail: 'front-page engineering tech news and Show HN launches',
  },
];

export interface FaqItem {
  question: string;
  answer: string;
}

export const HOME_FAQS: ReadonlyArray<FaqItem> = [
  {
    question: 'What is Quanta Feed?',
    answer:
      'A free visual feed explaining daily arXiv AI research papers, official AI lab blogs, and top Hacker News tech news in short, swipeable cards.',
  },
  {
    question: 'Is there an Inshorts-style feed for AI research papers and tech news?',
    answer:
      'Yes. Quanta Feed pairs fast vertical swiping with horizontal deep-dive slides covering method steps, equations, benchmark tables, code links, and limitations.',
  },
  {
    question: 'Is Quanta Feed free without an account?',
    answer:
      'Yes. Everything is free and local-first in your browser, including saved papers, arXiv Radar watches, citation graphs, and BibTeX exports.',
  },
];

export interface SeoCollectionPage {
  /** Clean canonical path without trailing slash (e.g. `/papers`, `/topics/llms`). */
  path: string;
  slug: string;
  kind: 'vertical' | 'topic' | 'lens';
  /** Matches `PaperDeck.topic` for `kind === 'topic'`, or filter key for vertical/lens. */
  filterValue: string;
  label: string;
  title: string;
  h1: string;
  description: string;
  intro: string;
  keywords: string[];
  faqs: FaqItem[];
}

export const SEO_COLLECTION_PAGES: ReadonlyArray<SeoCollectionPage> = [
  {
    path: '/papers',
    slug: 'papers',
    kind: 'vertical',
    filterValue: 'papers',
    label: 'AI Research Papers',
    title: 'AI Research Papers Explained in Short — Daily arXiv Summaries | Quanta Feed',
    h1: 'Daily AI Research Papers Explained in Short',
    description:
      'Read today’s trending arXiv & Hugging Face AI research papers in short 60-second visual briefs with method steps, equations, benchmark tables, and open code.',
    intro:
      'Skip dense 30-page PDFs until you know a paper matters. Quanta Feed distills every trending arXiv and Hugging Face Daily Paper into a plain-English visual briefing with named baselines, real paper figures, code links, and candid limitations.',
    keywords: [
      'AI research papers',
      'arXiv summaries',
      'research papers in short',
      'daily AI papers',
      'Hugging Face Daily Papers',
      'machine learning paper briefs',
    ],
    faqs: [
      {
        question: 'How often are AI research paper summaries updated on Quanta Feed?',
        answer:
          'Curated plain-English paper briefings are updated daily from trending arXiv preprints and Hugging Face Daily Papers across LLMs, Agents, Robotics, Vision, Video & 3D, and Systems.',
      },
      {
        question: 'Do Quanta Feed paper summaries include benchmark numbers and GitHub code?',
        answer:
          'Yes. Every briefing highlights headline metrics against named baselines, full comparison tables from the paper, and direct links to the arXiv PDF and open-source GitHub repository when available.',
      },
    ],
  },
  {
    path: '/tech-news',
    slug: 'tech-news',
    kind: 'vertical',
    filterValue: 'tech',
    label: 'AI & Tech News',
    title: 'AI & Tech News in Short — Daily Hacker News & AI Lab Briefings | Quanta Feed',
    h1: 'Daily AI & Tech News in Short',
    description:
      'Catch up on high-signal tech news in short visual briefs: front-page Hacker News engineering stories, Show HN launches, and official Anthropic, OpenAI & DeepMind blogs.',
    intro:
      'Built for engineers who want signal without clickbait. Quanta Feed condenses top Hacker News technical write-ups, Show HN tools, and official blog posts from Anthropic, OpenAI, Google DeepMind, Hugging Face, and Cloudflare into crisp visual briefs.',
    keywords: [
      'tech news in short',
      'AI news today',
      'Hacker News summaries',
      'Inshorts for tech news',
      'AI lab blogs',
      'software engineering news',
    ],
    faqs: [
      {
        question: 'What tech news sources does Quanta Feed cover?',
        answer:
          'Quanta Feed curates high-signal Hacker News front-page stories, Show HN launches, and official engineering & research blogs from Anthropic, OpenAI, Google DeepMind, Hugging Face, and Cloudflare.',
      },
      {
        question: 'How is Quanta Feed different from generic tech news aggregators?',
        answer:
          'Instead of link lists or PR rewrites, Quanta Feed filters out fluff and presents each story as a 60-second visual briefing with concrete benchmarks, architecture takeaways, and Hacker News community highlights.',
      },
    ],
  },
  {
    path: '/topics',
    slug: 'topics',
    kind: 'vertical',
    filterValue: 'all',
    label: 'Topics',
    title: 'AI Research & Tech News Topics — LLMs, Agents, Robotics & Systems | Quanta Feed',
    h1: 'AI Research & Tech News Topics',
    description:
      'Explore daily AI research papers and engineering tech news organized by frontier: LLMs, AI Agents, Systems, Robotics, Vision, Video & 3D, Open Code, and Benchmarks.',
    intro:
      'Browse every active frontier in AI research and systems engineering. Open any topic to inspect breakout metrics, follow topics to personalize your For You feed, or swipe a topic full-screen in Briefs.',
    keywords: [
      'AI research topics',
      'LLM papers',
      'AI agent papers',
      'robotics AI papers',
      'open source AI code',
      'AI benchmarks',
    ],
    faqs: [
      {
        question: 'Can I filter daily AI papers and tech news by topic?',
        answer:
          'Yes. You can browse dedicated frontier hubs for LLMs, Agents, Systems, Robotics, Vision, Video & 3D, AI Research, and Tech & Labs, or filter by Smart Lenses like Open Code and Benchmarks.',
      },
    ],
  },
  {
    path: '/open-code',
    slug: 'open-code',
    kind: 'lens',
    filterValue: 'open-code',
    label: 'Open Code',
    title: 'Open-Source AI Papers & GitHub Code Releases | Quanta Feed',
    h1: 'Open-Source AI Research Papers & GitHub Code',
    description:
      'Discover trending AI research papers and tech launches with public GitHub repositories, ranked by stars, benchmarks, and plain-English visual summaries.',
    intro:
      'Every paper and engineering release below includes a verified public GitHub repository so builders can jump straight from a 60-second visual briefing to runnable code.',
    keywords: [
      'open source AI papers',
      'AI papers with code',
      'machine learning GitHub repos',
      'Papers with Code alternative',
      'open weights AI models',
    ],
    faqs: [
      {
        question: 'Is Quanta Feed a visual alternative to Papers with Code?',
        answer:
          'Yes. Quanta Feed’s Open Code lens collects trending arXiv papers and Show HN launches with public GitHub repositories and pairs every repo with a plain-English visual deck of benchmarks and caveats.',
      },
    ],
  },
  {
    path: '/benchmarks',
    slug: 'benchmarks',
    kind: 'lens',
    filterValue: 'benchmarks',
    label: 'Benchmarks',
    title: 'AI Benchmarks & SOTA Research Results Explained | Quanta Feed',
    h1: 'AI Benchmarks & Measured SOTA Results',
    description:
      'Compare measured AI research breakthroughs with concrete baseline tables across LLMs, coding agents, robotics, computer vision, and inference systems.',
    intro:
      'Only briefings backed by concrete numbers and named baseline comparisons — cutting through hype to show what actually improved and where methods still fall short.',
    keywords: [
      'AI benchmarks',
      'LLM benchmarks',
      'SOTA AI papers',
      'machine learning evaluation results',
      'AI model comparisons',
    ],
    faqs: [
      {
        question: 'How are benchmark numbers presented in Quanta Feed?',
        answer:
          'Each benchmark briefing pairs the headline metric directly against named baseline models from the paper’s evaluation tables alongside caveats about dataset scope or compute cost.',
      },
    ],
  },
  {
    path: '/topics/llms',
    slug: 'llms',
    kind: 'topic',
    filterValue: 'LLMs',
    label: 'LLMs',
    title: 'LLM Research Papers & News Explained in Short | Quanta Feed',
    h1: 'LLM Research Papers & Tech News in Short',
    description:
      'Latest Large Language Model (LLM) research papers, open-weights releases, post-training breakthroughs, and reasoning benchmarks explained visually.',
    intro:
      'Plain-English visual briefings covering foundation models, test-time reasoning, post-training, RLHF, open-weights releases, and LLM evaluations.',
    keywords: ['LLM papers', 'large language model research', 'open weights LLM', 'LLM reasoning benchmarks'],
    faqs: [
      {
        question: 'What LLM topics are covered on Quanta Feed?',
        answer:
          'Briefings cover open-weights model launches, reasoning and reinforcement learning, post-training efficiency, long-context architectures, and head-to-head coding and math benchmarks.',
      },
    ],
  },
  {
    path: '/topics/agents',
    slug: 'agents',
    kind: 'topic',
    filterValue: 'Agents',
    label: 'Agents',
    title: 'AI Agents & Coding Agent Papers Explained in Short | Quanta Feed',
    h1: 'AI Agents & Coding Agent Briefings in Short',
    description:
      'Latest AI agent research papers, coding agents, tool use, memory systems, and multi-agent evaluations explained in short visual decks.',
    intro:
      'Visual briefings on autonomous coding agents, tool-calling reliability, long-horizon agent memory, computer-use benchmarks, and real-world agent architectures.',
    keywords: ['AI agents papers', 'coding agents research', 'agentic AI benchmarks', 'tool use LLM papers'],
    faqs: [
      {
        question: 'Does Quanta Feed track coding agent benchmarks and open-source agents?',
        answer:
          'Yes. The Agents hub highlights SWE and computer-use evaluations, multi-agent coordination papers, and open-source agent frameworks with measured pass rates and limitations.',
      },
    ],
  },
  {
    path: '/topics/systems',
    slug: 'systems',
    kind: 'topic',
    filterValue: 'Systems',
    label: 'Systems',
    title: 'AI Systems, Inference & Engineering News in Short | Quanta Feed',
    h1: 'AI Systems, Inference & Engineering Briefings',
    description:
      'GPU kernels, LLM inference optimization, quantization, compilers, cryptography, and systems engineering news explained in short visual cards.',
    intro:
      'Deep technical briefings on GPU kernels, KV-cache compression, speculative decoding, compilers, Linux internals, cryptography, and production ML infrastructure.',
    keywords: ['AI systems papers', 'LLM inference optimization', 'GPU kernels', 'systems engineering news'],
    faqs: [
      {
        question: 'What kind of systems content appears in Quanta Feed?',
        answer:
          'Both arXiv systems papers (inference speedup, quantization, memory layouts) and deep Hacker News / engineering blog write-ups on compilers, Linux, security, and distributed systems.',
      },
    ],
  },
  {
    path: '/topics/robotics',
    slug: 'robotics',
    kind: 'topic',
    filterValue: 'Robotics',
    label: 'Robotics',
    title: 'Robotics & Embodied AI Research Papers Explained | Quanta Feed',
    h1: 'Robotics & Embodied AI Papers Explained in Short',
    description:
      'Latest robotics, VLA (Vision-Language-Action) policies, dexterous manipulation, locomotion, and embodied AI papers summarized visually with benchmarks.',
    intro:
      'Stay up to date on Vision-Language-Action (VLA) models, sim-to-real transfer, humanoid locomotion, dexterous manipulation, and real-world robot benchmarks.',
    keywords: ['robotics AI papers', 'VLA models', 'embodied AI research', 'robot manipulation benchmarks'],
    faqs: [
      {
        question: 'Which robotics breakthroughs does Quanta Feed highlight?',
        answer:
          'Daily briefings cover zero-shot manipulation policies, Vision-Language-Action models, latent action pretraining from human video, and sim-to-real benchmarks like RoboTwin and CALVIN.',
      },
    ],
  },
  {
    path: '/topics/vision',
    slug: 'vision',
    kind: 'topic',
    filterValue: 'Vision',
    label: 'Vision',
    title: 'Computer Vision & Multimodal AI Papers Explained | Quanta Feed',
    h1: 'Computer Vision & Multimodal AI Briefings',
    description:
      'Daily computer vision, VLM, diffusion, image generation, and visual perception arXiv papers explained in short visual briefings.',
    intro:
      'Visual decks covering vision-language models (VLMs), fast diffusion and flow matching, image editing, segmentation, and multimodal reasoning.',
    keywords: ['computer vision papers', 'VLM research', 'multimodal AI papers', 'image generation research'],
    faqs: [
      {
        question: 'Do Computer Vision briefings include real figures from the papers?',
        answer:
          'Yes. Curated vision decks pull real architecture diagrams and qualitative comparisons straight from arXiv HTML alongside quantitative benchmark tables.',
      },
    ],
  },
  {
    path: '/topics/video-3d',
    slug: 'video-3d',
    kind: 'topic',
    filterValue: 'Video & 3D',
    label: 'Video & 3D',
    title: 'Video Generation & 3D World Model AI Papers Explained | Quanta Feed',
    h1: 'Video Generation & 3D World Model Briefings',
    description:
      'Latest AI video generation, Gaussian splatting, neural physics, and 3D world model research papers explained visually in short decks.',
    intro:
      'Plain-English briefings on controllable video synthesis, 3D Gaussian splatting, executable 3D scene representations, neural physics simulators, and interactive world models.',
    keywords: ['video generation AI papers', '3D world models', 'Gaussian splatting research', 'neural physics'],
    faqs: [
      {
        question: 'What topics are inside the Video & 3D hub?',
        answer:
          'It tracks video diffusion, interactive world models, 3D reconstruction, cloth and physics simulation, and executable 3D coding surveys.',
      },
    ],
  },
  {
    path: '/topics/ai-research',
    slug: 'ai-research',
    kind: 'topic',
    filterValue: 'AI Research',
    label: 'AI Research',
    title: 'Frontier AI Research, Theory & Alignment Papers Explained | Quanta Feed',
    h1: 'Frontier AI Research, Theory & Alignment Briefings',
    description:
      'Foundational machine learning theory, scaling laws, mechanistic interpretability, and AI alignment papers explained clearly in short visual decks.',
    intro:
      'Core machine learning science: scaling laws, mechanistic interpretability, optimization theory, representation learning, and AI safety research explained clearly.',
    keywords: ['AI research summaries', 'mechanistic interpretability papers', 'scaling laws', 'AI alignment research'],
    faqs: [
      {
        question: 'How does Quanta Feed explain math-heavy AI theory papers?',
        answer:
          'Equation slides present the key formula with a plain-English meaning and a symbol-by-symbol glossary so you can grasp the theoretical insight without decoding ten pages of notation.',
      },
    ],
  },
  {
    path: '/topics/tech-labs',
    slug: 'tech-labs',
    kind: 'topic',
    filterValue: 'Tech & Labs',
    label: 'Tech & Labs',
    title: 'AI Lab Blogs & Hacker News Briefings in Short | Quanta Feed',
    h1: 'Official AI Lab Blogs & Hacker News in Short',
    description:
      'Visual summaries of official blog posts from Anthropic, OpenAI, Google DeepMind, Hugging Face, Cloudflare, and top Hacker News technical threads.',
    intro:
      'Track product engineering launches, safety updates, model cards, and front-page Hacker News technical deep dives in one distraction-free visual briefing feed.',
    keywords: ['AI lab blogs', 'Anthropic blog summary', 'OpenAI blog summary', 'DeepMind blog', 'Hacker News briefs'],
    faqs: [
      {
        question: 'Which official AI lab blogs are tracked?',
        answer:
          'Quanta Feed monitors official engineering and research posts from Anthropic, OpenAI, Google DeepMind, Hugging Face, and Cloudflare alongside top Hacker News stories.',
      },
    ],
  },
];

export function findSeoCollectionPage(pathname: string): SeoCollectionPage | undefined {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '').toLowerCase() : pathname;
  return SEO_COLLECTION_PAGES.find((page) => page.path === normalized);
}

export function topicPathForName(topicName: string | undefined): string {
  if (!topicName) return '/topics';
  const match = SEO_COLLECTION_PAGES.find(
    (p) => p.kind === 'topic' && p.filterValue.toLowerCase() === topicName.trim().toLowerCase(),
  );
  return match ? match.path : '/topics';
}

/** Markers in index.html around the tags that change per URL. */
export const SEO_START = '<!-- seo:start -->';
export const SEO_END = '<!-- seo:end -->';
const EMPTY_ROOT = '<div id="root"></div>';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function escapeXml(value: string): string {
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function plain(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** arXiv titles can carry inline LaTeX; curated deck prose does not (and uses literal `$` for prices). */
function titleText(value: string | undefined): string {
  return plain(stripLatex(value ?? ''));
}

/** Escaped plain text, safe inside element content and attribute values. */
function t(value: string | undefined): string {
  return escapeHtml(plain(value));
}

const ABBREV_BEFORE_DOT_RE =
  /\b(?:e\.g|i\.e|vs|etc|al|fig|eq|tab|sec|no|dr|prof|mr|ms|approx|ca|vol|pp|st|inc|corp|ltd|u\.s|u\.k)$/i;

export function truncate(value: string, max = 160): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  if (max <= 1) return clean.slice(0, Math.max(0, max));

  // Prefer ending cleanly on a complete sentence inside [~35%, 100%] of the budget
  // so shared OG/Twitter previews never cut off mid-thought when a full sentence fits.
  const minSentenceLen = Math.min(40, Math.floor(max * 0.35));
  const window = clean.slice(0, max);
  const endRe = /[.!?](?:["”’)]*)(?=\s|$)/g;
  let bestSentenceEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = endRe.exec(window)) !== null) {
    const endIdx = match.index + match[0].length;
    if (endIdx < minSentenceLen) continue;
    const beforePunct = window.slice(0, match.index);
    if (match[0].startsWith('.') && ABBREV_BEFORE_DOT_RE.test(beforePunct)) continue;
    if (match[0].startsWith('.') && /(?:^|\s)[A-Z]$/.test(beforePunct)) continue;
    bestSentenceEnd = endIdx;
  }
  if (bestSentenceEnd > 0) {
    return window.slice(0, bestSentenceEnd).trim();
  }

  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,;:.–—-]+$/, '')}…`;
}

/** Same matching as the client's `normalizeArxivId` (src/services/trendingApi.ts). */
export function normalizeArxivId(id: string): string {
  return id.trim().toLowerCase().replace(/^arxiv:/, '').replace(/v\d+$/, '');
}

export function paperPath(arxivId: string): string {
  return `/?paper=${encodeURIComponent(arxivId)}`;
}

export function paperUrl(arxivId: string): string {
  return `${SITE_ORIGIN}${paperPath(arxivId)}`;
}

/** Canonical path for any Quanta Feed post (paper, Hacker News, or AI lab blog), keeping colons readable. */
export function postPath(postId: string): string {
  const encodedId = encodeURIComponent(postId).replace(/%3A/gi, ':');
  return `/?paper=${encodedId}`;
}

export function postUrl(postId: string): string {
  return `${SITE_ORIGIN}${postPath(postId)}`;
}

/** Matches Hacker News (`hn:<id>`) and AI lab blog (`blog-<lab>:<slug>` or legacy `blog-<lab>-<slug>`) IDs. */
export function isTechPostId(id: string): boolean {
  return /^(?:hn:\d+|blog-[a-z0-9-]+[:\-])/i.test(id.trim());
}

export function arxivAbsUrl(arxivId: string): string {
  return `https://arxiv.org/abs/${encodeURIComponent(arxivId)}`;
}

export function isHttpsUrl(value: string | undefined): value is string {
  return typeof value === 'string' && /^https:\/\/[^\s"'<>]+$/.test(value);
}

/** Decks newest first, each with a usable arXiv id. */
export function sortedDecks(file: DailyDecksFile | null | undefined): PaperDeck[] {
  return Object.entries(file?.decks ?? {})
    .map(([key, deck]) => ({ ...deck, arxivId: (deck?.arxivId || key || '').trim() }))
    .filter((deck) => deck.arxivId && Array.isArray(deck.slides))
    .sort((a, b) => (b.generatedAt || '').localeCompare(a.generatedAt || ''));
}

export function findDeck(decks: PaperDeck[], requestedId: string): PaperDeck | undefined {
  const wanted = normalizeArxivId(requestedId);
  if (!wanted) return undefined;
  return decks.find((deck) => normalizeArxivId(deck.arxivId) === wanted);
}

export function deckTitle(deck: PaperDeck): string {
  const cover = deck.slides.find((slide) => slide.type === 'cover');
  return titleText(deck.paperTitle) || plain(cover?.heading) || `arXiv:${deck.arxivId}`;
}

export function deckDescription(deck: PaperDeck, max = 160): string {
  const raw = plain(deck.gist);
  if (raw) return truncate(raw, max);
  const cover = deck.slides.find(
    (slide): slide is Extract<DeckSlide, { type: 'cover' }> => slide.type === 'cover',
  );
  const fallback = cover?.metric
    ? `${plain(cover.metric.value)} ${plain(cover.metric.label)} — ${plain(cover.heading)}.`
    : plain(cover?.heading) || deckTitle(deck);
  return truncate(fallback, max);
}

/** Curated Tech / HN items newest first, each with a usable id. */
export function sortedTechItems(file: CuratedTechFile | null | undefined): CuratedTechItem[] {
  const items = Array.isArray(file?.items) ? file.items : [];
  return items
    .map((item) => ({ ...item, id: (item?.id || '').trim() }))
    .filter((item) => Boolean(item.id && (item.title || item.deck?.paperTitle)))
    .sort((a, b) => {
      const aDate = a.deck?.generatedAt || a.publishedDate || '';
      const bDate = b.deck?.generatedAt || b.publishedDate || '';
      return bDate.localeCompare(aDate);
    });
}

export function findTechItem(
  items: CuratedTechItem[],
  requestedId: string,
): CuratedTechItem | undefined {
  const wanted = requestedId.trim().toLowerCase();
  if (!wanted) return undefined;
  return items.find((item) => item.id.trim().toLowerCase() === wanted);
}

export function techItemTitle(item: CuratedTechItem): string {
  const cover = item.deck?.slides?.find((slide) => slide.type === 'cover');
  return titleText(item.title) || titleText(item.deck?.paperTitle) || plain(cover?.heading) || item.id;
}

export function techItemDescription(item: CuratedTechItem): string {
  const gist = plain(item.deck?.gist);
  if (gist) return gist;
  const summary = plain(item.summary);
  if (summary) return summary;
  if (item.sourceKind === 'hackernews') {
    const domain = item.articleDomain ? ` from ${item.articleDomain}` : '';
    return `${item.sourceName} discussion (${item.points} pts · ${item.numComments} comments)${domain}.`;
  }
  return `Visual technical briefing from ${item.sourceName} on ${SITE_NAME}.`;
}

/** Link-preview cards (X, Slack, LinkedIn, iMessage…) and Google's Article image don't support SVG. */
function isRasterUrl(value: string | undefined): value is string {
  return isHttpsUrl(value) && !/\.svg(?:$|[?#])/i.test(value);
}

/** First raster figure (or video poster) for preview cards, with a caption to use as alt text. */
function deckImage(deck: PaperDeck): { url: string; alt: string } | undefined {
  for (const slide of deck.slides) {
    if (slide.type !== 'visual') continue;
    const url = slide.mediaKind === 'image' ? slide.mediaUrl : slide.posterUrl;
    if (isRasterUrl(url)) return { url, alt: plain(slide.caption) || deckTitle(deck) };
  }
  return undefined;
}

/** JSON-LD script tag; `<` is escaped so data can never close the script element. */
export function jsonLdScript(data: unknown): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">${json}</script>`;
}

export interface SsrBootstrapPayload {
  deck?: PaperDeck;
  techItem?: CuratedTechItem;
}

/** Inline JSON bootstrap embedded in `<head>` so React hydrates `/?paper=<id>` on Frame 1 with zero fetch latency. */
export function bootstrapScript(data: SsrBootstrapPayload): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return `<script id="__qf-bootstrap" type="application/json">${json}</script>`;
}

export function buildBreadcrumbList(crumbs: ReadonlyArray<{ name: string; url: string }>) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: crumb.name,
      item: crumb.url,
    })),
  };
}

function buildFaqSchema(faqs: ReadonlyArray<FaqItem>) {
  return {
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}

/** Extract grounded, factual Q&A pairs from a deck's real slides for AEO / AI Answer Engines. */
export function buildDeckFaqs(name: string, gist: string, slides: DeckSlide[]): FaqItem[] {
  const faqs: FaqItem[] = [];
  const cleanGist = plain(gist);
  if (cleanGist) {
    faqs.push({
      question: `What is ${name} about in short?`,
      answer: cleanGist,
    });
  }

  const compare = slides.find((s): s is Extract<DeckSlide, { type: 'compare' }> => s.type === 'compare');
  if (compare) {
    const parts = [
      `${plain(compare.before.label)}: ${plain(compare.before.text)}`,
      `${plain(compare.after.label)}: ${plain(compare.after.text)}`,
      compare.takeaway ? plain(compare.takeaway) : '',
    ].filter(Boolean);
    if (parts.length) {
      faqs.push({
        question: `How does ${name} differ from previous approaches?`,
        answer: parts.join(' '),
      });
    }
  }

  const cover = slides.find((s): s is Extract<DeckSlide, { type: 'cover' }> => s.type === 'cover');
  const results = slides.find((s): s is Extract<DeckSlide, { type: 'results' }> => s.type === 'results');
  if (cover?.metric || results) {
    const metricText = cover?.metric
      ? `${plain(cover.metric.value)} ${plain(cover.metric.label)}${
          cover.metric.baseline ? ` (${plain(cover.metric.baseline)})` : ''
        }.`
      : '';
    const winner = results?.rows.find((r) => r.highlight) ?? results?.rows[0];
    const rowText =
      winner && results
        ? `${plain(winner.method)} achieves ${results.columns
            .map((c, idx) => `${plain(c.label)}: ${plain(winner.values[idx])}`)
            .join(', ')}.`
        : '';
    const combined = [metricText, rowText].filter(Boolean).join(' ').trim();
    if (combined) {
      faqs.push({
        question: `What are the main benchmark results of ${name}?`,
        answer: combined,
      });
    }
  }

  const catchSlide = slides.find((s): s is Extract<DeckSlide, { type: 'catch' }> => s.type === 'catch');
  if (catchSlide) {
    const lims = catchSlide.limitations
      .map((l) => `${plain(l.lead)}: ${plain(l.text)}`)
      .filter(Boolean)
      .join(' ');
    const answer = [lims, plain(catchSlide.bestUsedWhen)].filter(Boolean).join(' ').trim();
    if (answer) {
      faqs.push({
        question: `What are the limitations of ${name} and when is it best used?`,
        answer,
      });
    }
  }

  return faqs.slice(0, 4);
}

function renderFaqSectionHtml(faqs: ReadonlyArray<FaqItem>, heading = 'Quick Q&A'): string {
  if (faqs.length === 0) return '';
  return [
    `<section><h2>${escapeHtml(heading)}</h2><dl>`,
    ...faqs.map((faq) => `<dt>${escapeHtml(faq.question)}</dt><dd>${escapeHtml(faq.answer)}</dd>`),
    '</dl></section>',
  ].join('');
}

export function renderPaperHead(deck: PaperDeck): string {
  const name = deckTitle(deck);
  const title = `${name} — explained | ${SITE_NAME}`;
  const description = deckDescription(deck, 160);
  const url = paperUrl(deck.arxivId);
  const figure = deckImage(deck);
  const image = figure?.url ?? DEFAULT_OG_IMAGE;
  const imageAlt = truncate(figure?.alt ?? DEFAULT_OG_IMAGE_ALT, 420);
  const cover = deck.slides.find((slide) => slide.type === 'cover');
  const topicPath = topicPathForName(deck.topic);
  const faqs = buildDeckFaqs(name, deck.gist, deck.slides);
  const paperAuthors = (deck.authors ?? [])
    .map((a) => plain(a))
    .filter(Boolean)
    .slice(0, 8)
    .map((authorName) => ({ '@type': 'Person', name: authorName }));

  const article = {
    '@type': 'Article',
    headline: truncate(plain(cover?.heading) || name, 110),
    name: `${name} — explained`,
    description: plain(deck.gist),
    url,
    mainEntityOfPage: url,
    image: [image],
    inLanguage: 'en',
    ...(deck.generatedAt ? { datePublished: deck.generatedAt, dateModified: deck.generatedAt } : {}),
    ...(deck.topic
      ? { keywords: [plain(deck.topic), 'AI research paper', 'arXiv summary', 'research in short'] }
      : {}),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    author: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '.qf-gist'] },
    about: {
      '@type': 'ScholarlyArticle',
      name,
      identifier: `arXiv:${deck.arxivId}`,
      url: arxivAbsUrl(deck.arxivId),
      sameAs: arxivAbsUrl(deck.arxivId),
      ...(paperAuthors.length ? { author: paperAuthors } : {}),
    },
  };

  const breadcrumbs = buildBreadcrumbList([
    { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    { name: 'AI Research Papers', url: `${SITE_ORIGIN}/papers` },
    ...(deck.topic && topicPath !== '/topics'
      ? [{ name: plain(deck.topic), url: `${SITE_ORIGIN}${topicPath}` }]
      : []),
    { name, url },
  ]);

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [article, breadcrumbs, ...(faqs.length ? [buildFaqSchema(faqs)] : [])],
  };

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:title" content="${escapeHtml(`${name} — explained`)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(`${name} — explained`)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />`,
    jsonLdScript(graph),
    bootstrapScript({ deck }),
  ].join('\n    ');
}

/**
 * Shown until React boots. base.css zeroes heading/paragraph/list margins and list padding,
 * so spacing is restored here; colors come from the theme tokens so dark mode stays dark.
 */
export const STATIC_STYLE =
  '<style>.qf-static{max-width:720px;margin:0 auto;padding:32px 20px 64px;line-height:1.55;color:var(--ink,#141413)}' +
  '.qf-static h1,.qf-static h2,.qf-static h3{font-family:var(--font-serif,"Source Serif 4 Variable",Georgia,serif);line-height:1.2}' +
  '.qf-static h1{font-size:2em;margin:.4em 0 .5em}.qf-static h2{font-size:1.35em;margin:1.6em 0 .5em}.qf-static h3{font-size:1.1em;margin:1.2em 0 .3em}' +
  '.qf-static p,.qf-static ul,.qf-static ol,.qf-static dl,.qf-static figure,.qf-static table{margin:.75em 0}' +
  '.qf-static ul,.qf-static ol{padding-left:1.4em}.qf-static li{margin:.35em 0}.qf-static dt{font-weight:600}.qf-static dd{margin:0 0 .5em}' +
  '.qf-static a{color:var(--accent,#d64218)}.qf-static small,.qf-static figcaption{color:var(--ink-muted,#65635b)}' +
  '.qf-static img{max-width:100%;height:auto}.qf-static table{border-collapse:collapse;width:100%}' +
  '.qf-static th,.qf-static td{border-bottom:1px solid var(--border,#ddd9ce);padding:4px 8px;text-align:left}</style>';

function renderSlide(slide: DeckSlide): string {
  const heading = `<h2>${t(slide.heading)}</h2>`;
  switch (slide.type) {
    case 'cover': {
      const metric = slide.metric
        ? `<p><strong>${t(slide.metric.value)}</strong> ${t(slide.metric.label)}${
            slide.metric.baseline ? ` (${t(slide.metric.baseline)})` : ''
          }</p>`
        : '';
      return `<section>${heading}${metric}</section>`;
    }
    case 'compare':
      return `<section>${heading}<p><strong>${t(slide.before.label)}:</strong> ${t(slide.before.text)}</p><p><strong>${t(
        slide.after.label,
      )}:</strong> ${t(slide.after.text)}</p>${slide.takeaway ? `<p>${t(slide.takeaway)}</p>` : ''}</section>`;
    case 'visual': {
      const src = slide.mediaKind === 'image' ? slide.mediaUrl : slide.posterUrl;
      const img = isHttpsUrl(src)
        ? `<img src="${escapeHtml(src)}" alt="${t(slide.caption)}" loading="lazy" decoding="async" />`
        : '';
      const lookAt = slide.lookAt ? ` ${t(slide.lookAt)}` : '';
      return `<section>${heading}<figure>${img}<figcaption>${t(slide.caption)}${lookAt}</figcaption></figure></section>`;
    }
    case 'steps':
      return `<section>${heading}<ol>${slide.steps
        .map((step) => `<li><strong>${t(step.title)}.</strong> ${t(step.text)}</li>`)
        .join('')}</ol></section>`;
    case 'results': {
      const head = `<tr><th>Method</th>${slide.columns
        .map((col) => {
          const arrow = col.better === 'higher' ? ' ↑' : col.better === 'lower' ? ' ↓' : '';
          return `<th>${t(col.label)}${arrow}</th>`;
        })
        .join('')}</tr>`;
      const rows = slide.rows
        .map((row) => {
          const method = row.highlight ? `<strong>${t(row.method)}</strong>` : t(row.method);
          const badge = row.badge ? ` (${t(row.badge)})` : '';
          return `<tr><td>${method}${badge}</td>${row.values.map((v) => `<td>${t(v)}</td>`).join('')}</tr>`;
        })
        .join('');
      const note = [slide.footnote, slide.source ? `Source: ${slide.source}` : '']
        .filter(Boolean)
        .map((part) => t(part))
        .join(' ');
      return `<section>${heading}<table><thead>${head}</thead><tbody>${rows}</tbody></table>${
        note ? `<p><small>${note}</small></p>` : ''
      }</section>`;
    }
    case 'equation':
      return `<section>${heading}<p>${t(slide.meaning)}</p><p><code>${escapeHtml(slide.latex)}</code></p><ul>${slide.symbols
        .map((sym) => `<li><code>${escapeHtml(sym.symbol)}</code>: ${t(sym.text)}</li>`)
        .join('')}</ul></section>`;
    case 'bullets':
      return `<section>${heading}<ul>${slide.bullets
        .map((b) => `<li><strong>${t(b.lead)}:</strong> ${t(b.text)}</li>`)
        .join('')}</ul></section>`;
    case 'catch':
      return `<section>${heading}<ul>${slide.limitations
        .map((l) => `<li><strong>${t(l.lead)}:</strong> ${t(l.text)}</li>`)
        .join('')}</ul>${slide.bestUsedWhen ? `<p>${t(slide.bestUsedWhen)}</p>` : ''}${
        slide.whyItMatters ? `<p>${t(slide.whyItMatters)}</p>` : ''
      }</section>`;
    case 'outro':
      return `<section>${heading}<ul>${slide.points.map((p) => `<li>${t(p)}</li>`).join('')}</ul></section>`;
    default:
      return '';
  }
}

export function renderPaperBody(deck: PaperDeck): string {
  const id = escapeHtml(deck.arxivId);
  const name = deckTitle(deck);
  const abs = escapeHtml(arxivAbsUrl(deck.arxivId));
  const pdf = escapeHtml(`https://arxiv.org/pdf/${encodeURIComponent(deck.arxivId)}`);
  const topicPath = topicPathForName(deck.topic);
  const builder = deck.builder ?? {};
  const facts = (
    [
      ['Code', builder.code],
      ['Scope', builder.scope],
      ['Baseline', builder.baseline],
      ['Catch', builder.catch],
    ] as const
  )
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${label}</dt><dd>${t(value)}</dd>`)
    .join('');
  const date = deck.generatedAt
    ? ` · <time datetime="${escapeHtml(deck.generatedAt)}">${escapeHtml(deck.generatedAt.slice(0, 10))}</time>`
    : '';
  const faqs = buildDeckFaqs(name, deck.gist, deck.slides);

  return [
    STATIC_STYLE,
    '<main class="qf-static"><article>',
    `<p><a href="/">${SITE_NAME}</a> · <a href="/papers">Papers</a> · <a href="${escapeHtml(topicPath)}">${t(deck.topic)}</a> · arXiv:${id}${date}</p>`,
    `<h1>${t(name)}</h1>`,
    `<p class="qf-gist">${t(deck.gist)}</p>`,
    facts ? `<dl>${facts}</dl>` : '',
    `<p>Paper: <a href="${abs}">arXiv abstract</a> · <a href="${pdf}">PDF</a></p>`,
    ...deck.slides.map(renderSlide),
    renderFaqSectionHtml(faqs, 'Key Questions Answered'),
    `<p><a href="${escapeHtml(topicPath)}">More ${t(deck.topic)} briefings</a> · <a href="/papers">All AI paper briefings</a> · <a href="/">Back to ${SITE_NAME}</a></p>`,
    '</article></main>',
  ].join('');
}

function techItemImage(item: CuratedTechItem): { url: string; alt: string } | undefined {
  if (item.deck) {
    const fromDeck = deckImage(item.deck);
    if (fromDeck) return fromDeck;
  }
  if (isRasterUrl(item.imageUrl)) {
    return { url: item.imageUrl, alt: techItemTitle(item) };
  }
  return undefined;
}

export function renderTechHead(item: CuratedTechItem): string {
  const name = techItemTitle(item);
  const hasDeck = Boolean(item.deck?.slides?.length);
  const title = hasDeck ? `${name} — explained | ${SITE_NAME}` : `${name} — ${SITE_NAME}`;
  const ogTitle = hasDeck ? `${name} — explained` : name;
  const rawDescription = techItemDescription(item);
  const description = truncate(rawDescription, 160);
  const url = postUrl(item.id);
  const figure = techItemImage(item);
  const image = figure?.url ?? DEFAULT_OG_IMAGE;
  const imageAlt = truncate(figure?.alt ?? DEFAULT_OG_IMAGE_ALT, 420);
  const cover = item.deck?.slides?.find((slide) => slide.type === 'cover');
  const datePublished = item.deck?.generatedAt || item.publishedDate;
  const keywords = Array.from(
    new Set(
      [item.deck?.topic, item.sourceName, 'tech news in short', ...(item.tags ?? [])]
        .map((v) => plain(v))
        .filter(Boolean),
    ),
  );
  const faqs = buildDeckFaqs(name, rawDescription, item.deck?.slides ?? []);

  const article = {
    '@type': 'Article',
    headline: truncate(plain(cover?.heading) || name, 110),
    name: ogTitle,
    description: rawDescription,
    url,
    mainEntityOfPage: url,
    image: [image],
    inLanguage: 'en',
    ...(datePublished ? { datePublished, dateModified: datePublished } : {}),
    ...(keywords.length ? { keywords } : {}),
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    author: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '.qf-gist'] },
    ...(isHttpsUrl(item.url)
      ? {
          about: {
            '@type': 'WebPage',
            name,
            url: item.url,
          },
        }
      : {}),
    ...(isHttpsUrl(item.discussionUrl) ? { discussionUrl: item.discussionUrl } : {}),
  };

  const breadcrumbs = buildBreadcrumbList([
    { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    { name: 'AI & Tech News', url: `${SITE_ORIGIN}/tech-news` },
    { name, url },
  ]);

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [article, breadcrumbs, ...(faqs.length ? [buildFaqSchema(faqs)] : [])],
  };

  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:title" content="${escapeHtml(ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${escapeHtml(image)}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(ogTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />`,
    jsonLdScript(graph),
    bootstrapScript({ techItem: item }),
  ].join('\n    ');
}

export function renderTechBody(item: CuratedTechItem): string {
  const name = techItemTitle(item);
  const deck = item.deck;
  const topic = plain(deck?.topic) || plain(item.tags?.[0]) || item.sourceName;
  const dateRaw = deck?.generatedAt || item.publishedDate;
  const date = dateRaw
    ? ` · <time datetime="${escapeHtml(dateRaw)}">${escapeHtml(dateRaw.slice(0, 10))}</time>`
    : '';
  const builder = deck?.builder ?? {};
  const facts = (
    [
      ['Source', builder.code],
      ['Scope', builder.scope],
      ['Baseline', builder.baseline],
      ['Catch', builder.catch],
    ] as const
  )
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${label}</dt><dd>${t(value)}</dd>`)
    .join('');

  const links: string[] = [];
  if (isHttpsUrl(item.url)) {
    const label = item.articleDomain ? `Original article (${item.articleDomain})` : 'Original article';
    links.push(`<a href="${escapeHtml(item.url)}">${escapeHtml(label)}</a>`);
  }
  if (isHttpsUrl(item.discussionUrl) && item.discussionUrl !== item.url) {
    const stats =
      item.points > 0 || item.numComments > 0
        ? ` (${item.points} pts · ${item.numComments} comments)`
        : '';
    links.push(`<a href="${escapeHtml(item.discussionUrl)}">Hacker News discussion${escapeHtml(stats)}</a>`);
  }
  if (isHttpsUrl(item.githubRepo)) {
    links.push(`<a href="${escapeHtml(item.githubRepo)}">GitHub repository</a>`);
  }

  const sections: string[] = [];
  if (deck?.slides?.length) {
    sections.push(...deck.slides.map(renderSlide));
  } else {
    if (item.highlights?.length) {
      sections.push(
        `<section><h2>Key takeaways</h2><ul>${item.highlights.map((h) => `<li>${t(h)}</li>`).join('')}</ul></section>`,
      );
    }
    if (item.discussionHighlights?.length) {
      sections.push(
        `<section><h2>Hacker News discussion highlights</h2><ul>${item.discussionHighlights
          .map((c) => `<li><strong>${t(c.author)}:</strong> ${t(c.text)}</li>`)
          .join('')}</ul></section>`,
      );
    }
  }

  const desc = techItemDescription(item);
  const faqs = buildDeckFaqs(name, desc, deck?.slides ?? []);

  return [
    STATIC_STYLE,
    '<main class="qf-static"><article>',
    `<p><a href="/">${SITE_NAME}</a> · <a href="/tech-news">Tech News</a> · ${t(item.sourceName)} · ${t(topic)}${date}</p>`,
    `<h1>${t(name)}</h1>`,
    `<p class="qf-gist">${t(desc)}</p>`,
    facts ? `<dl>${facts}</dl>` : '',
    links.length ? `<p>Links: ${links.join(' · ')}</p>` : '',
    ...sections,
    renderFaqSectionHtml(faqs, 'Key Questions Answered'),
    `<p><a href="/tech-news">More AI &amp; tech news briefings</a> · <a href="/">Back to ${SITE_NAME}</a></p>`,
    '</article></main>',
  ].join('');
}

interface CollectionEntry {
  url: string;
  path: string;
  title: string;
  description: string;
  publishedDate?: string;
  sourceAttribution: string;
  externalSourceUrl?: string;
  externalSourceLabel?: string;
  meta: string;
  metric?: string;
}

export type DeckCodeStatus = 'Open code' | 'Resource list' | 'Weights' | 'Paper only';

const RESOURCE_LIST_PATH_RE =
  /(?:^|\/|\s)(?:awesome[-_]|reading[-_]?list|papers?[-_]?list|curated[-_]?list)/i;
const SURVEY_RESOURCE_TERMS_RE = /\b(?:awesome|papers|reading|survey|list|resources)\b/i;
const CODE_NEGATIVE_RE =
  /\b(?:none|no code|no repo|not released|not yet released|closed|unavailable|announced|anonymized|paper only)\b/i;
const WEIGHTS_HINT_RE =
  /hugging\s*face|\bweights\b|\bcheckpoint|\bsafetensors\b|\bgguf\b|\bopen[- ]weights\b/i;
const CODE_FORGE_HOST_RE = /^(?:github\.com|gitlab\.com|codeberg\.org|bitbucket\.org|sr\.ht)$/i;
const GITHUB_SLUG_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const HOST_PATH_TARGET_RE = /^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/[^\s]*)?$/i;

export function parseNumericCell(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const m = cleaned.match(/([+-]?\d+(?:\.\d+)?)\s*([kKmM])?/);
  if (!m) return null;
  let val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  const suffix = (m[2] ?? '').toLowerCase();
  if (suffix === 'k') val *= 1000;
  else if (suffix === 'm') val *= 1_000_000;
  return val;
}

const BENCHMARK_EVAL_UNIT_RE =
  /%|pass@|accuracy|\bacc\b|\bf1\b|\bbleu\b|\bfid\b|\bfvd\b|\bpsnr\b|\bssim\b|\biou\b|\bmiou\b|\bmap\b|\bwer\b|\belo\b|\bsota\b|\bmmlu\b|\bgsm8k\b|\bswe\b|\bhumaneval\b|speedup|latency|throughput|tok\/s|\bfps\b|\berror\b|\bloss\b|\bscore\b|\brate\b|\bsuccess\b|×|\bx\s+faster\b|\bms\b/i;

const STRUCTURAL_COUNT_RE =
  /\b\d+[- ]?(?:part|stage|step|layer|pillar|module|component|axis|axes|track|category|categories|paper|model|smell|yr|yrs|year|years)s?\b/i;

export function isMeasuredBenchmarkMetric(
  metric:
    | {
        value?: string;
        label?: string;
        baseline?: string;
      }
    | undefined,
): boolean {
  if (!metric || !plain(metric.value)) return false;
  const value = plain(metric.value);
  const label = plain(metric.label);
  if (parseNumericCell(value) === null) return false;
  const hasBaseline = Boolean(plain(metric.baseline));
  const combined = `${value} ${label}`;
  const hasEvalUnit = BENCHMARK_EVAL_UNIT_RE.test(combined);
  if (!hasBaseline && STRUCTURAL_COUNT_RE.test(combined) && !hasEvalUnit) {
    return false;
  }
  return hasBaseline || hasEvalUnit;
}

export function deckHasBenchmark(deck: PaperDeck): boolean {
  const hasResultsTable = deck.slides.some(
    (s) =>
      s.type === 'results' &&
      Array.isArray(s.rows) &&
      s.rows.length >= 2 &&
      s.rows.some(
        (r) => Array.isArray(r.values) && r.values.some((v) => parseNumericCell(v) !== null),
      ),
  );
  if (hasResultsTable) return true;
  if (deck.kind === 'benchmark') {
    const cover = deck.slides.find(
      (s): s is Extract<DeckSlide, { type: 'cover' }> => s.type === 'cover',
    );
    return isMeasuredBenchmarkMetric(cover?.metric);
  }
  return false;
}

function isResourceListCode(value: string, deck?: PaperDeck): boolean {
  if (RESOURCE_LIST_PATH_RE.test(value)) return true;
  if (deck?.kind === 'survey' && SURVEY_RESOURCE_TERMS_RE.test(value)) return true;
  return false;
}

export function classifyDeckCodeStatus(deck: PaperDeck): DeckCodeStatus {
  const raw = plain(deck.builder?.code);
  if (!raw || CODE_NEGATIVE_RE.test(raw)) return 'Paper only';

  const target = raw.match(/\(([^()\s]+\/[^()\s]*)\)/)?.[1]?.replace(/[.,;:]+$/, '');
  if (isResourceListCode(raw, deck) || (target && isResourceListCode(target, deck))) {
    return 'Resource list';
  }

  if (target) {
    const hostMatch = target.match(HOST_PATH_TARGET_RE);
    if (hostMatch?.[1]) {
      const host = hostMatch[1];
      if (CODE_FORGE_HOST_RE.test(host) && /^[^/]+\/[^/]+\/[^/]+/.test(target)) {
        return 'Open code';
      }
      return WEIGHTS_HINT_RE.test(raw) ? 'Weights' : 'Paper only';
    }
    if (GITHUB_SLUG_RE.test(target)) {
      if (/hugging\s*face/i.test(raw)) return 'Weights';
      return 'Open code';
    }
  }

  if (WEIGHTS_HINT_RE.test(raw)) {
    return 'Weights';
  }

  if (/\bopen on (?:github|gitlab|codeberg|bitbucket)\b/i.test(raw)) {
    return 'Open code';
  }

  return 'Paper only';
}

export function deckHasCode(deck: PaperDeck): boolean {
  return classifyDeckCodeStatus(deck) === 'Open code';
}

function validDatePrefix(raw: string | undefined): string | undefined {
  const clean = plain(raw);
  return /^\d{4}-\d{2}-\d{2}/.test(clean) ? clean : undefined;
}

function filterEntriesForCollection(
  page: SeoCollectionPage,
  decks: PaperDeck[],
  techItems: CuratedTechItem[],
): CollectionEntry[] {
  const out: CollectionEntry[] = [];

  const pushDeck = (deck: PaperDeck) => {
    const cover = deck.slides.find((s) => s.type === 'cover');
    const metric =
      cover && cover.type === 'cover' && cover.metric?.value ? plain(cover.metric.value) : undefined;
    const topicLabel = plain(deck.topic) || 'AI Research';
    const orgLabel = plain(deck.orgName);
    const arxivId = plain(deck.arxivId);
    const sourceAttribution = [topicLabel, orgLabel, `arXiv:${arxivId}`].filter(Boolean).join(' · ');
    out.push({
      url: paperUrl(deck.arxivId),
      path: paperPath(deck.arxivId),
      title: deckTitle(deck),
      description: plain(deck.gist),
      publishedDate: validDatePrefix(deck.generatedAt),
      sourceAttribution,
      externalSourceUrl: arxivAbsUrl(deck.arxivId),
      externalSourceLabel: `arXiv:${arxivId}`,
      meta: sourceAttribution,
      metric,
    });
  };

  const pushTech = (item: CuratedTechItem) => {
    const topic = plain(item.deck?.topic) || plain(item.articleDomain);
    const cover = item.deck?.slides?.find((s) => s.type === 'cover');
    const metric =
      cover && cover.type === 'cover' && cover.metric?.value ? plain(cover.metric.value) : undefined;
    const sourceName = plain(item.sourceName) || plain(item.articleDomain) || 'Tech News';
    const sourceAttribution = [sourceName, topic].filter(Boolean).join(' · ');
    out.push({
      url: postUrl(item.id),
      path: postPath(item.id),
      title: techItemTitle(item),
      description: techItemDescription(item),
      publishedDate: validDatePrefix(item.deck?.generatedAt || item.publishedDate),
      sourceAttribution,
      externalSourceUrl: isHttpsUrl(item.url) ? item.url : undefined,
      externalSourceLabel: plain(item.articleDomain) || sourceName,
      meta: sourceAttribution,
      metric,
    });
  };

  if (page.kind === 'vertical') {
    if (page.filterValue === 'papers') {
      for (const d of decks) pushDeck(d);
    } else if (page.filterValue === 'tech') {
      for (const it of techItems) pushTech(it);
    } else {
      for (const d of decks) pushDeck(d);
      for (const it of techItems) pushTech(it);
    }
    return out;
  }

  if (page.kind === 'lens') {
    if (page.filterValue === 'open-code') {
      for (const it of techItems) {
        if (
          isHttpsUrl(it.githubRepo) &&
          !isResourceListCode(it.githubRepo, it.deck) &&
          (!it.deck || classifyDeckCodeStatus(it.deck) !== 'Resource list')
        ) {
          pushTech(it);
        }
      }
      for (const d of decks) {
        if (deckHasCode(d)) pushDeck(d);
      }
    } else if (page.filterValue === 'benchmarks') {
      for (const d of decks) {
        if (deckHasBenchmark(d)) pushDeck(d);
      }
      for (const it of techItems) {
        if (it.deck && deckHasBenchmark(it.deck)) pushTech(it);
      }
    }
    return out;
  }

  // kind === 'topic'
  if (page.filterValue === 'Tech & Labs') {
    for (const it of techItems) pushTech(it);
    return out;
  }
  const target = page.filterValue.toLowerCase();
  for (const d of decks) {
    if (plain(d.topic).toLowerCase() === target) pushDeck(d);
  }
  for (const it of techItems) {
    if (plain(it.deck?.topic).toLowerCase() === target) pushTech(it);
  }
  return out;
}

export function renderCollectionHead(
  page: SeoCollectionPage,
  decks: PaperDeck[],
  techItems: CuratedTechItem[],
): string {
  const url = `${SITE_ORIGIN}${page.path}`;
  const description = truncate(page.description, 160);
  const entries = filterEntriesForCollection(page, decks, techItems);

  const collectionSchema = {
    '@type': 'CollectionPage',
    name: page.h1,
    description: page.description,
    url,
    inLanguage: 'en',
    keywords: page.keywords,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: entries.length,
      itemListElement: entries.slice(0, 30).map((entry, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: entry.title,
        url: entry.url,
      })),
    },
  };

  const breadcrumbs = buildBreadcrumbList([
    { name: SITE_NAME, url: `${SITE_ORIGIN}/` },
    ...(page.kind === 'topic' ? [{ name: 'Topics', url: `${SITE_ORIGIN}/topics` }] : []),
    { name: page.label, url },
  ]);

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [collectionSchema, breadcrumbs, ...(page.faqs.length ? [buildFaqSchema(page.faqs)] : [])],
  };

  return [
    `<title>${escapeHtml(page.title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${escapeHtml(url)}" />`,
    ...(page.kind === 'topic'
      ? [
          `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(page.label)} RSS — ${SITE_NAME}" href="${SITE_ORIGIN}/topics/${escapeHtml(page.slug)}/rss.xml" />`,
        ]
      : []),
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${escapeHtml(url)}" />`,
    `<meta property="og:title" content="${escapeHtml(page.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:image" content="${DEFAULT_OG_IMAGE}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(DEFAULT_OG_IMAGE_ALT)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(page.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `<meta name="twitter:image" content="${DEFAULT_OG_IMAGE}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(DEFAULT_OG_IMAGE_ALT)}" />`,
    jsonLdScript(graph),
  ].join('\n    ');
}

export function renderCollectionBody(
  page: SeoCollectionPage,
  decks: PaperDeck[],
  techItems: CuratedTechItem[],
): string {
  const entries = filterEntriesForCollection(page, decks, techItems);
  const navLinks = [
    ...SEO_COLLECTION_PAGES.map((p) => `<a href="${escapeHtml(p.path)}">${escapeHtml(p.label)}</a>`),
    '<a href="/weekly">Weekly Roundup</a>',
  ].join(' · ');

  const topicLinks =
    page.kind === 'topic'
      ? `<p><a href="/topics/${escapeHtml(page.slug)}/rss.xml">${escapeHtml(page.label)} RSS feed</a> · <a href="/weekly">Weekly Roundup</a></p>`
      : '<p><a href="/weekly">Weekly Roundup</a></p>';

  const listHtml = entries
    .slice(0, 80)
    .map((entry) => {
      const datePart = entry.publishedDate
        ? ` · <time datetime="${escapeHtml(entry.publishedDate)}">${escapeHtml(entry.publishedDate.slice(0, 10))}</time>`
        : '';
      const sourceLink = entry.externalSourceUrl
        ? ` · Source: <a href="${escapeHtml(entry.externalSourceUrl)}" rel="noopener noreferrer">${t(
            entry.externalSourceLabel || 'Source',
          )}</a>`
        : '';
      const metricPart = entry.metric ? ` · <strong>${t(entry.metric)}</strong>` : '';
      return `<li><h3><a href="${escapeHtml(entry.path)}">${t(entry.title)}</a></h3><p>${t(
        entry.sourceAttribution,
      )}${datePart}${sourceLink}${metricPart}</p><p>${t(entry.description)}</p></li>`;
    })
    .join('');

  return [
    STATIC_STYLE,
    '<main class="qf-static">',
    `<nav aria-label="Quanta Feed sections"><p><a href="/">${SITE_NAME}</a> · ${navLinks}</p></nav>`,
    `<h1>${escapeHtml(page.h1)}</h1>`,
    `<p class="qf-gist">${escapeHtml(page.intro)}</p>`,
    topicLinks,
    entries.length
      ? `<section><h2>Latest ${escapeHtml(page.label)} briefings (${entries.length})</h2><ul>${listHtml}</ul></section>`
      : '<p>No briefings matched this section yet.</p>',
    renderFaqSectionHtml(page.faqs, `About ${page.label} on ${SITE_NAME}`),
    '</main>',
  ].join('');
}

export function renderHomeBody(decks: PaperDeck[], techItems: CuratedTechItem[] = []): string {
  const pillarNav = [
    ...SEO_COLLECTION_PAGES.map((p) => `<a href="${escapeHtml(p.path)}">${escapeHtml(p.label)}</a>`),
    '<a href="/weekly">Weekly Roundup</a>',
  ].join(' · ');
  const paperList = decks
    .slice(0, 80)
    .map(
      (deck) =>
        `<li><h3><a href="${escapeHtml(paperPath(deck.arxivId))}">${t(deckTitle(deck))}</a></h3><p>${t(
          deck.topic,
        )} · arXiv:${escapeHtml(deck.arxivId)}</p><p>${t(deck.gist)}</p></li>`,
    )
    .join('');
  const techList = techItems
    .slice(0, 40)
    .map((item) => {
      const topic = plain(item.deck?.topic) || plain(item.articleDomain);
      const meta = [item.sourceName, topic].filter(Boolean).map((p) => t(p)).join(' · ');
      return `<li><h3><a href="${escapeHtml(postPath(item.id))}">${t(techItemTitle(item))}</a></h3><p>${meta}</p><p>${t(
        techItemDescription(item),
      )}</p></li>`;
    })
    .join('');
  return [
    STATIC_STYLE,
    '<main class="qf-static">',
    `<h1>${SITE_NAME}: AI research papers &amp; tech news in short</h1>`,
    `<p class="qf-gist">${escapeHtml(SITE_SUMMARY)}</p>`,
    `<nav aria-label="Quanta Feed sections"><p>${pillarNav}</p></nav>`,
    '<h2>What the feed covers</h2>',
    `<ul>${FEED_SOURCES.map((s) => `<li><strong>${escapeHtml(s.name)}:</strong> ${escapeHtml(s.detail)}</li>`).join('')}</ul>`,
    ...(decks.length ? ['<h2>Latest paper briefings</h2>', `<ul>${paperList}</ul>`] : []),
    ...(techItems.length
      ? ['<h2>Latest AI lab blogs &amp; Hacker News briefings</h2>', `<ul>${techList}</ul>`]
      : []),
    renderFaqSectionHtml(HOME_FAQS, 'Frequently asked questions'),
    '</main>',
  ].join('');
}

/** Standalone minimal 404 page (does not boot the SPA bundle, preventing soft-404 indexing). */
export function renderNotFoundHtml(requestedPath: string): string {
  const rawPath = requestedPath || '/';
  const safePath = escapeHtml(rawPath);
  const isTopicRoute = rawPath.toLowerCase().startsWith('/topics');
  const topicPages = SEO_COLLECTION_PAGES.filter((p) => p.kind === 'topic');
  const topicDirectoryHtml = isTopicRoute
    ? [
        '    <h2>Supported topic hubs</h2>',
        '    <ul>',
        '      <li><a href="/topics">All Topics</a></li>',
        ...topicPages.map(
          (p) => `      <li><a href="${escapeHtml(p.path)}">${escapeHtml(p.label)}</a></li>`,
        ),
        '    </ul>',
      ].join('\n')
    : '';
  const titleText = isTopicRoute ? `Topic not found — ${SITE_NAME}` : `Page not found — ${SITE_NAME}`;
  const heading = isTopicRoute ? 'Topic not found' : 'Page not found';
  const message = isTopicRoute
    ? `No topic hub exists at <code>${safePath}</code>. Browse one of the supported topic hubs below or return to ${SITE_NAME}.`
    : `No briefing or page exists at <code>${safePath}</code>.`;

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="UTF-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `  <title>${titleText}</title>`,
    '  <meta name="robots" content="noindex, nofollow" />',
    '  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    `  ${STATIC_STYLE}`,
    '</head>',
    '<body>',
    '  <main class="qf-static">',
    `    <p><a href="/">${SITE_NAME}</a></p>`,
    `    <h1>${heading}</h1>`,
    `    <p>${message}</p>`,
    ...(topicDirectoryHtml ? [topicDirectoryHtml] : []),
    `    <p><a href="/">Browse today&rsquo;s AI papers, lab blogs &amp; Hacker News on ${SITE_NAME}</a></p>`,
    '  </main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** Swap the marked head block and/or fill the empty root. Leaves the shell untouched if markers are missing. */
export function injectSeo(html: string, parts: { head?: string; body?: string }): string {
  let out = html;
  if (parts.head) {
    const start = out.indexOf(SEO_START);
    const end = out.indexOf(SEO_END);
    if (start !== -1 && end > start) {
      out = `${out.slice(0, start + SEO_START.length)}\n    ${parts.head}\n    ${out.slice(end)}`;
    }
  }
  if (parts.body) {
    const root = out.indexOf(EMPTY_ROOT);
    if (root !== -1) {
      out = `${out.slice(0, root)}<div id="root">${parts.body}</div>${out.slice(root + EMPTY_ROOT.length)}`;
    }
  }
  return out;
}

/** Rewrite the app shell for one request. Supports `/`, `/?paper=<id>`, and all SEO pillar/topic paths. */
export function renderSeoHtml(
  html: string,
  paperParam: string | null | undefined,
  file: DailyDecksFile | null | undefined,
  techFile?: CuratedTechFile | null | undefined,
  pathname = '/',
): string {
  const decks = sortedDecks(file);
  const techItems = sortedTechItems(techFile);

  const collectionPage = pathname && pathname !== '/' ? findSeoCollectionPage(pathname) : undefined;
  if (collectionPage) {
    return injectSeo(html, {
      head: renderCollectionHead(collectionPage, decks, techItems),
      body: renderCollectionBody(collectionPage, decks, techItems),
    });
  }

  if (paperParam) {
    const deck = findDeck(decks, paperParam);
    if (deck) {
      return injectSeo(html, { head: renderPaperHead(deck), body: renderPaperBody(deck) });
    }
    const techItem = findTechItem(techItems, paperParam);
    if (techItem) {
      return injectSeo(html, { head: renderTechHead(techItem), body: renderTechBody(techItem) });
    }
    // Items without a curated briefing keep the default shell (canonical = home).
    return html;
  }
  return decks.length || techItems.length
    ? injectSeo(html, { body: renderHomeBody(decks, techItems) })
    : html;
}

/** Escape characters that would end or nest a Markdown link label. */
export function markdownLinkText(value: string): string {
  return plain(value).replace(/([\\[\]])/g, '\\$1');
}

export function renderLlmsTxt(
  file: DailyDecksFile | null | undefined,
  techFile?: CuratedTechFile | null | undefined,
): string {
  const decks = sortedDecks(file);
  const techItems = sortedTechItems(techFile);
  const latestDate = [file?.updatedAt, techFile?.updatedAt]
    .filter((d): d is string => typeof d === 'string' && d.length >= 10)
    .map((d) => d.slice(0, 10))
    .sort()
    .pop();
  const updated = latestDate ? ` Briefings last updated ${latestDate}.` : '';
  const lines = [
    `# ${SITE_NAME}`,
    '',
    `> ${SITE_SUMMARY}`,
    '',
    '## What the feed covers',
    '',
    ...FEED_SOURCES.map((s) => `- ${s.name}: ${s.detail}`),
    '',
    '## Pillar pages & topic hubs',
    '',
    ...SEO_COLLECTION_PAGES.map(
      (p) => `- [${markdownLinkText(p.label)}](${SITE_ORIGIN}${p.path}): ${p.description}`,
    ),
    `- [Weekly Roundup](${SITE_ORIGIN}/weekly): Curated weekly synthesis of top AI research papers with findings, limitations, and code status`,
    '',
    `Each briefing page below is server-rendered HTML (and also supports \`Accept: text/markdown\` for AI agents) with the one-line gist, method steps, results table with baselines, and limitations.${updated}`,
    '',
    '## Paper briefings',
    '',
    ...(decks.length
      ? decks.map((deck) => `- [${markdownLinkText(deckTitle(deck))}](${paperUrl(deck.arxivId)}): ${plain(deck.gist)}`)
      : ['- No briefings are available right now.']),
    ...(techItems.length
      ? [
          '',
          '## AI lab blogs & Hacker News briefings',
          '',
          ...techItems.map(
            (item) =>
              `- [${markdownLinkText(techItemTitle(item))}](${postUrl(item.id)}) (${plain(item.sourceName)}): ${techItemDescription(item)}`,
          ),
        ]
      : []),
    '',
    '## Machine-readable feeds & about',
    '',
    `- [${SITE_NAME}](${SITE_ORIGIN}/): daily AI research papers and tech news in short visual briefs, plus arXiv Radar and reading library`,
    `- [Full briefings (llms-full.txt)](${SITE_ORIGIN}/llms-full.txt): expanded Markdown summaries, benchmark results, and limitations for all current briefings`,
    `- [RSS 2.0 feed (rss.xml)](${SITE_ORIGIN}/rss.xml): real-time feed of newly published paper & tech briefings`,
    `- [Weekly Roundup RSS (weekly/rss.xml)](${SITE_ORIGIN}/weekly/rss.xml): RSS 2.0 feed for the weekly AI research roundup`,
    `- [Sitemap (sitemap.xml)](${SITE_ORIGIN}/sitemap.xml): all canonical URLs for search & AI crawlers`,
    '- [Source code](https://github.com/harsh-mr/research-paper-tracker): React, TypeScript and Cloudflare Pages Functions',
    '',
  ];
  return lines.join('\n');
}

function renderSlideMarkdown(slide: DeckSlide): string[] {
  const out: string[] = [];
  switch (slide.type) {
    case 'cover':
      if (slide.metric) {
        const baseline = slide.metric.baseline ? ` (${plain(slide.metric.baseline)})` : '';
        out.push(`- Key metric: **${plain(slide.metric.value)}** ${plain(slide.metric.label)}${baseline}`);
      }
      break;
    case 'compare':
      out.push(`- **${plain(slide.before.label)}:** ${plain(slide.before.text)}`);
      out.push(`- **${plain(slide.after.label)}:** ${plain(slide.after.text)}`);
      if (slide.takeaway) out.push(`- Takeaway: ${plain(slide.takeaway)}`);
      break;
    case 'steps':
      out.push(`#### ${plain(slide.heading)}`);
      for (const [idx, step] of slide.steps.entries()) {
        out.push(`${idx + 1}. **${plain(step.title)}:** ${plain(step.text)}`);
      }
      break;
    case 'results': {
      out.push(`#### ${plain(slide.heading)}`);
      const cols = ['Method', ...slide.columns.map((c) => plain(c.label))];
      out.push(`| ${cols.join(' | ')} |`);
      out.push(`| ${cols.map(() => '---').join(' | ')} |`);
      for (const row of slide.rows) {
        const method = row.badge ? `${plain(row.method)} (${plain(row.badge)})` : plain(row.method);
        out.push(`| ${method} | ${row.values.map((v) => plain(v)).join(' | ')} |`);
      }
      break;
    }
    case 'equation':
      out.push(`#### ${plain(slide.heading)}`);
      out.push(`- Meaning: ${plain(slide.meaning)}`);
      out.push(`- Formula: \`${slide.latex}\``);
      for (const sym of slide.symbols) {
        out.push(`- \`${sym.symbol}\`: ${plain(sym.text)}`);
      }
      break;
    case 'bullets':
      out.push(`#### ${plain(slide.heading)}`);
      for (const b of slide.bullets) {
        out.push(`- **${plain(b.lead)}:** ${plain(b.text)}`);
      }
      break;
    case 'catch':
      out.push(`#### ${plain(slide.heading)}`);
      for (const l of slide.limitations) {
        out.push(`- **${plain(l.lead)}:** ${plain(l.text)}`);
      }
      if (slide.bestUsedWhen) out.push(`- Best used when: ${plain(slide.bestUsedWhen)}`);
      if (slide.whyItMatters) out.push(`- Why it matters: ${plain(slide.whyItMatters)}`);
      break;
    case 'outro':
      out.push(`#### ${plain(slide.heading)}`);
      for (const p of slide.points) out.push(`- ${plain(p)}`);
      break;
    default:
      break;
  }
  return out;
}

/** Single-paper Markdown response for AI agents requesting `Accept: text/markdown`. */
export function renderPaperMarkdown(deck: PaperDeck): string {
  const lines = [
    `# ${deckTitle(deck)}`,
    '',
    `- Source: ${SITE_NAME} (${paperUrl(deck.arxivId)})`,
    `- Paper: ${arxivAbsUrl(deck.arxivId)} (arXiv:${deck.arxivId})`,
    ...(deck.topic ? [`- Topic: ${plain(deck.topic)} (${SITE_ORIGIN}${topicPathForName(deck.topic)})`] : []),
    ...(deck.generatedAt ? [`- Date: ${deck.generatedAt.slice(0, 10)}`] : []),
    `- Summary: ${plain(deck.gist)}`,
    '',
  ];
  for (const slide of deck.slides) {
    lines.push(...renderSlideMarkdown(slide));
  }
  lines.push('');
  return lines.join('\n');
}

/** Single-tech-item Markdown response for AI agents requesting `Accept: text/markdown`. */
export function renderTechMarkdown(item: CuratedTechItem): string {
  const lines = [
    `# ${techItemTitle(item)}`,
    '',
    `- Briefing: ${postUrl(item.id)}`,
    `- Source: ${plain(item.sourceName)}${isHttpsUrl(item.url) ? ` (${item.url})` : ''}`,
    ...(isHttpsUrl(item.discussionUrl) && item.discussionUrl !== item.url
      ? [`- Discussion: ${item.discussionUrl}`]
      : []),
    ...(isHttpsUrl(item.githubRepo) ? [`- Code: ${item.githubRepo}`] : []),
    `- Summary: ${techItemDescription(item)}`,
    '',
  ];
  for (const slide of item.deck?.slides ?? []) {
    lines.push(...renderSlideMarkdown(slide));
  }
  lines.push('');
  return lines.join('\n');
}

/** Pillar/topic collection Markdown response for AI agents requesting `Accept: text/markdown`. */
export function renderCollectionMarkdown(
  page: SeoCollectionPage,
  decks: PaperDeck[],
  techItems: CuratedTechItem[],
): string {
  const entries = filterEntriesForCollection(page, decks, techItems);
  const lines = [
    `# ${page.h1}`,
    '',
    `> ${page.intro}`,
    '',
    `Canonical URL: ${SITE_ORIGIN}${page.path}`,
    ...(page.kind === 'topic' ? [`RSS feed: ${SITE_ORIGIN}/topics/${page.slug}/rss.xml`] : []),
    `Weekly roundup: ${SITE_ORIGIN}/weekly`,
    '',
    `## Briefings (${entries.length})`,
    '',
    ...entries.map((e) => {
      const dateStr = e.publishedDate ? `${e.publishedDate.slice(0, 10)} · ` : '';
      const srcStr = e.externalSourceUrl ? ` · ${e.externalSourceUrl}` : '';
      return `- [${markdownLinkText(e.title)}](${e.url}) (${dateStr}${e.meta}${e.metric ? ` · ${e.metric}` : ''}${srcStr}): ${e.description}`;
    }),
    '',
  ];
  return lines.join('\n');
}

/** Expanded Markdown corpus for AI answer engines (`/llms-full.txt`). */
export function renderLlmsFullTxt(
  file: DailyDecksFile | null | undefined,
  techFile?: CuratedTechFile | null | undefined,
): string {
  const decks = sortedDecks(file);
  const techItems = sortedTechItems(techFile);
  const lines: string[] = [
    `# ${SITE_NAME} — Full Briefings`,
    '',
    `> ${SITE_SUMMARY}`,
    '',
    `Canonical site: ${SITE_ORIGIN}/`,
    `Compact index: ${SITE_ORIGIN}/llms.txt`,
    `Weekly roundup: ${SITE_ORIGIN}/weekly`,
    `RSS feed: ${SITE_ORIGIN}/rss.xml`,
    '',
  ];

  if (decks.length) {
    lines.push('## Research paper briefings', '');
    for (const deck of decks) {
      lines.push(`### ${deckTitle(deck)}`);
      lines.push(`- Briefing: ${paperUrl(deck.arxivId)}`);
      lines.push(`- Paper: ${arxivAbsUrl(deck.arxivId)} (arXiv:${deck.arxivId})`);
      if (deck.topic) lines.push(`- Topic: ${plain(deck.topic)}`);
      if (deck.generatedAt) lines.push(`- Date: ${deck.generatedAt.slice(0, 10)}`);
      lines.push(`- Gist: ${plain(deck.gist)}`);
      for (const slide of deck.slides) {
        lines.push(...renderSlideMarkdown(slide));
      }
      lines.push('');
    }
  }

  if (techItems.length) {
    lines.push('## AI lab blogs & Hacker News briefings', '');
    for (const item of techItems) {
      lines.push(`### ${techItemTitle(item)}`);
      lines.push(`- Briefing: ${postUrl(item.id)}`);
      lines.push(`- Source: ${plain(item.sourceName)}${isHttpsUrl(item.url) ? ` (${item.url})` : ''}`);
      if (isHttpsUrl(item.discussionUrl) && item.discussionUrl !== item.url) {
        lines.push(`- Discussion: ${item.discussionUrl}`);
      }
      const dateRaw = item.deck?.generatedAt || item.publishedDate;
      if (dateRaw) lines.push(`- Date: ${dateRaw.slice(0, 10)}`);
      lines.push(`- Gist: ${techItemDescription(item)}`);
      for (const slide of item.deck?.slides ?? []) {
        lines.push(...renderSlideMarkdown(slide));
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function toRfc2822Date(iso: string | undefined, fallback: Date): string {
  if (iso) {
    const parsed = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
    if (!Number.isNaN(parsed.getTime())) return parsed.toUTCString();
  }
  return fallback.toUTCString();
}

/** Standards-compliant RSS 2.0 XML feed for RSS readers, Google Discover, and AI news crawlers. */
export function renderRssXml(
  file: DailyDecksFile | null | undefined,
  techFile?: CuratedTechFile | null | undefined,
  limit = 60,
): string {
  const now = new Date();
  const decks = sortedDecks(file);
  const techItems = sortedTechItems(techFile);

  interface RssEntry {
    title: string;
    link: string;
    description: string;
    category: string;
    isoDate: string;
  }

  const combined: RssEntry[] = [];
  for (const deck of decks) {
    const cover = deck.slides.find((s) => s.type === 'cover');
    const metricPrefix =
      cover && cover.type === 'cover' && cover.metric?.value
        ? `[${plain(cover.metric.value)}] `
        : '';
    combined.push({
      title: deckTitle(deck),
      link: paperUrl(deck.arxivId),
      description: `${metricPrefix}${plain(deck.gist)} (arXiv:${deck.arxivId})`,
      category: plain(deck.topic) || 'AI Research',
      isoDate: deck.generatedAt || file?.updatedAt || now.toISOString(),
    });
  }
  for (const item of techItems) {
    combined.push({
      title: techItemTitle(item),
      link: postUrl(item.id),
      description: `${techItemDescription(item)} (${plain(item.sourceName)})`,
      category: plain(item.deck?.topic) || plain(item.sourceName) || 'Tech News',
      isoDate: item.deck?.generatedAt || item.publishedDate || techFile?.updatedAt || now.toISOString(),
    });
  }

  combined.sort((a, b) => b.isoDate.localeCompare(a.isoDate));
  const itemsXml = combined
    .slice(0, limit)
    .map(
      (entry) =>
        [
          '    <item>',
          `      <title>${escapeXml(entry.title)}</title>`,
          `      <link>${escapeXml(entry.link)}</link>`,
          `      <guid isPermaLink="true">${escapeXml(entry.link)}</guid>`,
          `      <pubDate>${escapeXml(toRfc2822Date(entry.isoDate, now))}</pubDate>`,
          `      <category>${escapeXml(entry.category)}</category>`,
          `      <description>${escapeXml(entry.description)}</description>`,
          '    </item>',
        ].join('\n'),
    )
    .join('\n');

  const lastBuild = toRfc2822Date(combined[0]?.isoDate, now);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(SITE_TITLE)}</title>`,
    `    <link>${SITE_ORIGIN}/</link>`,
    `    <atom:link href="${SITE_ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />`,
    `    <description>${escapeXml(SITE_DESCRIPTION)}</description>`,
    '    <language>en-us</language>',
    `    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>`,
    itemsXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

/** Fetch the curated paper decks; `null` on any failure so callers can fall back to the plain shell. */
export async function loadDecksFile(timeoutMs = 2500): Promise<DailyDecksFile | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const init = {
      signal: controller.signal,
      headers: {
        'User-Agent': `QuantaFeed/1.0 (+${SITE_ORIGIN})`,
        Accept: 'application/json',
      },
      // Cloudflare edge cache; ignored outside Workers.
      cf: { cacheTtl: 300, cacheEverything: true },
    } as RequestInit;
    const res = await fetch(DECKS_RAW_URL, init);
    if (!res.ok) return null;
    const payload = (await res.json()) as DailyDecksFile;
    return payload && typeof payload === 'object' && payload.decks ? payload : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch the curated Tech & HN decks; `null` on any failure so callers can fall back cleanly. */
export async function loadTechDecksFile(timeoutMs = 2500): Promise<CuratedTechFile | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const init = {
      signal: controller.signal,
      headers: {
        'User-Agent': `QuantaFeed/1.0 (+${SITE_ORIGIN})`,
        Accept: 'application/json',
      },
      // Cloudflare edge cache; ignored outside Workers.
      cf: { cacheTtl: 300, cacheEverything: true },
    } as RequestInit;
    const res = await fetch(TECH_DECKS_RAW_URL, init);
    if (!res.ok) return null;
    const payload = (await res.json()) as CuratedTechFile;
    return payload && typeof payload === 'object' && Array.isArray(payload.items) ? payload : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const LEGACY_SECURITY_EXACT_PATHS = new Set([
  '/network',
  '/verify',
  '/leaderboard',
  '/openapi.json',
]);

const LEGACY_SECURITY_PREFIXES = [
  '/tools',
  '/fix',
  '/guides',
  '/reports',
  '/report',
  '/compare',
];

/** Paths from the legacy PQC security scanner formerly hosted at (www.)quantafeed.com, now on security.quantafeed.com. */
export function isLegacySecurityPath(pathname: string): boolean {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (LEGACY_SECURITY_EXACT_PATHS.has(normalized)) return true;
  return LEGACY_SECURITY_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}
