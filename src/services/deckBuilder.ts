import type {
  DeckBulletsSlide,
  DeckCatchSlide,
  DeckCompareSlide,
  DeckCoverSlide,
  DeckSlide,
  DeckVisualSlide,
  PaperDeck,
  TrendingPaper,
} from '../types/paper';
import { isVideoMediaUrl } from './trendingApi';
import { stripLatex } from './paperSummary';

export const ALLOWED_DECK_TOPICS = [
  'Agents',
  'Video & 3D',
  'LLMs',
  'Vision',
  'Systems',
  'Robotics',
  'AI Research',
] as const;

const ALLOWED_TOPIC_SET = new Set<string>(ALLOWED_DECK_TOPICS);

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function isCleanMediaUrl(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    url.startsWith('https://') &&
    !url.includes('cdn-thumbnails.huggingface.co')
  );
}

function isValidCoverSlide(raw: unknown): raw is DeckCoverSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'cover' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (s.metric !== undefined) {
    if (!s.metric || typeof s.metric !== 'object') return false;
    const m = s.metric as Record<string, unknown>;
    if (!isNonEmptyString(m.value) || !isNonEmptyString(m.label)) return false;
  }
  if (s.readTime !== undefined && typeof s.readTime !== 'string') {
    return false;
  }
  return true;
}

function isValidBulletsSlide(raw: unknown): raw is DeckBulletsSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'bullets' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (!Array.isArray(s.bullets) || s.bullets.length < 2 || s.bullets.length > 4) {
    return false;
  }
  return s.bullets.every((b) => {
    if (!b || typeof b !== 'object') return false;
    const item = b as Record<string, unknown>;
    return isNonEmptyString(item.lead) && isNonEmptyString(item.text);
  });
}

function isValidCompareSlide(raw: unknown): raw is DeckCompareSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'compare' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (!s.before || typeof s.before !== 'object' || !s.after || typeof s.after !== 'object') {
    return false;
  }
  const before = s.before as Record<string, unknown>;
  const after = s.after as Record<string, unknown>;
  if (
    !isNonEmptyString(before.label) ||
    !isNonEmptyString(before.text) ||
    !isNonEmptyString(after.label) ||
    !isNonEmptyString(after.text)
  ) {
    return false;
  }
  if (s.takeaway !== undefined && typeof s.takeaway !== 'string') {
    return false;
  }
  return true;
}

function isValidVisualSlide(raw: unknown): raw is DeckVisualSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (
    s.type !== 'visual' ||
    !isNonEmptyString(s.tag) ||
    !isNonEmptyString(s.heading) ||
    !isNonEmptyString(s.caption)
  ) {
    return false;
  }
  if (s.mediaKind !== 'image' && s.mediaKind !== 'video') {
    return false;
  }
  return isCleanMediaUrl(s.mediaUrl);
}

function isValidCatchSlide(raw: unknown): raw is DeckCatchSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (
    s.type !== 'catch' ||
    !isNonEmptyString(s.tag) ||
    !isNonEmptyString(s.heading) ||
    !isNonEmptyString(s.whyItMatters)
  ) {
    return false;
  }
  if (!Array.isArray(s.limitations) || s.limitations.length < 1 || s.limitations.length > 3) {
    return false;
  }
  return s.limitations.every((lim) => {
    if (!lim || typeof lim !== 'object') return false;
    const item = lim as Record<string, unknown>;
    return isNonEmptyString(item.lead) && isNonEmptyString(item.text);
  });
}

function isValidDeckSlide(raw: unknown): raw is DeckSlide {
  if (!raw || typeof raw !== 'object') return false;
  const t = (raw as Record<string, unknown>).type;
  switch (t) {
    case 'cover':
      return isValidCoverSlide(raw);
    case 'bullets':
      return isValidBulletsSlide(raw);
    case 'compare':
      return isValidCompareSlide(raw);
    case 'visual':
      return isValidVisualSlide(raw);
    case 'catch':
      return isValidCatchSlide(raw);
    default:
      return false;
  }
}

export function isValidPaperDeck(raw: unknown): raw is PaperDeck {
  if (!raw || typeof raw !== 'object') return false;
  const d = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(d.arxivId) ||
    typeof d.generatedAt !== 'string' ||
    !isNonEmptyString(d.topic) ||
    !ALLOWED_TOPIC_SET.has(d.topic) ||
    !isNonEmptyString(d.gist)
  ) {
    return false;
  }
  if (d.builder !== undefined) {
    if (!d.builder || typeof d.builder !== 'object' || Array.isArray(d.builder)) {
      return false;
    }
    const b = d.builder as Record<string, unknown>;
    for (const k of ['code', 'scope', 'baseline', 'catch']) {
      if (b[k] !== undefined && typeof b[k] !== 'string') return false;
    }
  }
  if (!Array.isArray(d.slides) || d.slides.length < 2 || d.slides.length > 7) {
    return false;
  }
  return d.slides.every((s) => isValidDeckSlide(s));
}

export function parseDailyDecksResponse(raw: unknown): Record<string, PaperDeck> {
  const result: Record<string, PaperDeck> = {};
  if (!raw || typeof raw !== 'object') return result;

  const container = raw as Record<string, unknown>;
  const source =
    container.decks && typeof container.decks === 'object'
      ? (container.decks as Record<string, unknown>)
      : container;

  if (Array.isArray(source)) {
    for (const entry of source) {
      if (isValidPaperDeck(entry)) {
        result[entry.arxivId] = entry;
      }
    }
    return result;
  }

  for (const [key, val] of Object.entries(source)) {
    if (isValidPaperDeck(val)) {
      result[val.arxivId || key] = val;
    }
  }

  return result;
}

export function buildFallbackDeck(item: TrendingPaper): PaperDeck {
  const bullets = item.bullets
    .filter((b) => isNonEmptyString(b.label) && isNonEmptyString(b.text))
    .map((b) => ({
      lead: b.label.trim(),
      text: b.text.trim(),
    }));

  const slides: DeckSlide[] = [
    {
      type: 'bullets',
      tag: item.topic,
      heading: item.title,
      bullets:
        bullets.length >= 2
          ? bullets
          : [
              { lead: 'Summary', text: item.aiSummary?.trim() || item.abstract.slice(0, 145) || item.title },
              { lead: 'Source', text: `Published ${item.publishedDate} on arXiv:${item.arxivId}.` },
            ],
    },
  ];

  // Include ONLY real author-uploaded mediaUrls (never thumbnailUrl)
  const cleanMedia = item.mediaUrls.filter(
    (u) => isCleanMediaUrl(u) && u !== item.thumbnailUrl,
  );
  const videos = cleanMedia.filter((u) => isVideoMediaUrl(u));
  const images = cleanMedia.filter((u) => !isVideoMediaUrl(u));
  const orderedVisuals = [...videos, ...images].slice(0, 2);

  orderedVisuals.forEach((mediaUrl, idx) => {
    const isVideo = isVideoMediaUrl(mediaUrl);
    slides.push({
      type: 'visual',
      tag: isVideo ? 'Author Demo' : `Paper Visual ${idx + 1}`,
      heading: isVideo ? 'Demo clip from the authors' : 'Visual preview from the paper',
      mediaUrl,
      mediaKind: isVideo ? 'video' : 'image',
      caption: item.aiSummary?.trim() || item.bullets[0]?.text || item.title,
    });
  });

  const gist =
    item.aiSummary?.trim() ||
    item.bullets[0]?.text ||
    item.title;

  return {
    arxivId: item.arxivId,
    generatedAt: item.publishedDate,
    topic: ALLOWED_TOPIC_SET.has(item.topic) ? item.topic : 'AI Research',
    gist,
    slides,
  };
}

export function getSlidePillLabel(slide: DeckSlide, _index: number): string {
  switch (slide.type) {
    case 'cover':
      return 'Cover';
    case 'bullets':
      return 'Bullets';
    case 'compare':
      return 'Compare';
    case 'visual':
      return slide.mediaKind === 'video' ? 'Demo' : 'Figure';
    case 'catch':
      return 'Catch';
    default:
      return 'Slide';
  }
}

export interface PaperBriefing {
  shortTitle: string;
  isCurated: boolean;
  readTime: string;
  hookHeadline: string;
  metric?: {
    value: string;
    label: string;
  };
  gist: string;
  glanceBullets: Array<{
    lead: string;
    text: string;
  }>;
  allBullets: Array<{
    lead: string;
    text: string;
  }>;
  approachSummary: string;
  baselineSummary: string;
  compare?: {
    heading: string;
    before: { label: string; text: string };
    after: { label: string; text: string };
    takeaway?: string;
  };
  visuals: Array<{
    tag: string;
    heading: string;
    mediaUrl: string;
    mediaKind: 'image' | 'video';
    caption: string;
  }>;
  limitations: Array<{
    lead: string;
    text: string;
  }>;
  whyItMatters: string;
  builder: {
    code: string;
    scope: string;
    baseline: string;
    catch: string;
  };
}

const SHORT_TITLE_STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'of',
  'in',
  'on',
  'for',
  'to',
  'and',
  'with',
  'via',
  'by',
  'from',
  'as',
  'at',
]);

export function trimAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, Math.max(1, maxLen - 1));
  const lastSpace = slice.lastIndexOf(' ');
  let trimmed = (lastSpace >= Math.min(12, Math.floor(maxLen / 2)) ? slice.slice(0, lastSpace) : slice)
    .replace(/[,:;.\-–—\s]+$/, '');
  const words = trimmed.split(/\s+/).filter(Boolean);
  while (words.length > 2 && SHORT_TITLE_STOPWORDS.has(words[words.length - 1].toLowerCase())) {
    words.pop();
  }
  trimmed = words.join(' ').replace(/[,:;.\-–—\s]+$/, '');
  return trimmed ? `${trimmed}…` : `${slice.trim()}…`;
}

export function getShortPaperName(title: string): string {
  const clean = stripLatex(title).replace(/\s+/g, ' ').trim();
  if (!clean) return 'Untitled';
  const colonIdx = clean.indexOf(':');
  if (colonIdx >= 2 && colonIdx <= 34) {
    return clean.slice(0, colonIdx).trim();
  }
  if (clean.length <= 34) return clean;
  return trimAtWordBoundary(clean, 34);
}

export function computeFeedSignalScore(
  item: TrendingPaper,
  briefing: Pick<PaperBriefing, 'isCurated' | 'visuals'>,
): number {
  const repoScore =
    item.githubStars && item.githubStars > 0
      ? Math.min(20, Math.log10(item.githubStars + 1) * 5)
      : item.githubRepo
        ? 3
        : 0;
  return (
    item.upvotes * 2 +
    (briefing.isCurated ? 14 : 0) +
    (briefing.visuals.length > 0 ? 6 : 0) +
    repoScore
  );
}

function splitCleanSentences(text: string): string[] {
  const clean = stripLatex(text);
  if (!clean) return [];
  return clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);
}

function textOverlaps(a: string, b: string): boolean {
  const normA = a.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const normB = b.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.slice(0, 36) === normB.slice(0, 36)) return true;
  const wordsA = new Set(normA.split(' ').filter((w) => w.length > 2));
  const wordsB = new Set(normB.split(' ').filter((w) => w.length > 2));
  if (wordsA.size === 0 || wordsB.size === 0) return false;
  let shared = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) shared++;
  }
  return shared / Math.min(wordsA.size, wordsB.size) >= 0.72;
}

function stripFallbackBulletBoilerplate(text: string): string {
  const stripped = text
    .replace(
      /^(?:in this (?:paper|work),?\s*)?(?:we\s+(?:propose|introduce|present)|this (?:paper|work)\s+(?:proposes|introduces|presents))\s+/i,
      '',
    )
    .trim();
  if (!stripped) return text.trim();
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function extractFallbackMetric(
  abstract: string,
  aiSummary?: string,
): { value: string; label: string } | undefined {
  const sentences = [...splitCleanSentences(aiSummary ?? ''), ...splitCleanSentences(abstract)];
  for (const sentence of sentences) {
    const multMatch = sentence.match(
      /\b(\d+(?:\.\d+)?)\s*(?:×|x)\s+(faster|speedup|smaller|lower|higher|more|fewer|cheaper|compression)\b/i,
    );
    if (multMatch) {
      const value = `${multMatch[1]}× ${multMatch[2].toLowerCase()}`;
      const cleaned = stripFallbackBulletBoilerplate(sentence);
      return { value, label: trimAtWordBoundary(cleaned, 65) };
    }

    const pctDeltaMatch = sentence.match(
      /(?:\+|\b(?:by|up to)\s+)(\d+(?:\.\d+)?%)\s*(?:higher|lower|faster|better|accuracy|success|gain|improvement|reduction|points?|pts)?\b/i,
    );
    if (pctDeltaMatch && /\b(outperform|improv|achiev|reduc|gain|faster|lower|higher|beats?)\b/i.test(sentence)) {
      const value = `+${pctDeltaMatch[1]}`;
      const cleaned = stripFallbackBulletBoilerplate(sentence);
      return { value, label: trimAtWordBoundary(cleaned, 65) };
    }

    const rangeMatch = sentence.match(
      /\b(\d+(?:\.\d+)?%)\s*(?:to|→)\s*(\d+(?:\.\d+)?%)\b/,
    );
    if (rangeMatch) {
      const value = `${rangeMatch[1]} → ${rangeMatch[2]}`;
      const cleaned = stripFallbackBulletBoilerplate(sentence);
      return { value, label: trimAtWordBoundary(cleaned, 65) };
    }

    const accMatch = sentence.match(
      /\b(\d+(?:\.\d+)?%)\s+(accuracy|success(?:\s+rate)?|pass\s+rate|reduction)\b/i,
    );
    if (accMatch) {
      const value = accMatch[1];
      const cleaned = stripFallbackBulletBoilerplate(sentence);
      return { value, label: trimAtWordBoundary(cleaned, 65) };
    }
  }
  return undefined;
}

function formatCompactStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function extractPaperBriefing(item: TrendingPaper): PaperBriefing {
  const isCurated = Boolean(item.deck);
  const deck = item.deck ?? buildFallbackDeck(item);

  const coverSlide = deck.slides.find(
    (s): s is DeckCoverSlide => s.type === 'cover',
  );
  const bulletsSlide = deck.slides.find(
    (s): s is DeckBulletsSlide => s.type === 'bullets',
  );
  const compareSlide = deck.slides.find(
    (s): s is DeckCompareSlide => s.type === 'compare',
  );
  const catchSlide = deck.slides.find(
    (s): s is DeckCatchSlide => s.type === 'catch',
  );

  const shortTitle = getShortPaperName(item.title);
  const readTime = coverSlide?.readTime?.trim() || '2 min';
  const hookHeadline = coverSlide?.heading.trim() || item.title;
  const metric =
    coverSlide?.metric ?? (!isCurated ? extractFallbackMetric(item.abstract, item.aiSummary) : undefined);
  const gist = deck.gist.trim() || item.aiSummary?.trim() || item.title;

  let rawBullets: Array<{ lead: string; text: string }> = [];
  if (bulletsSlide && bulletsSlide.bullets.length > 0) {
    rawBullets = bulletsSlide.bullets;
  } else if (compareSlide) {
    rawBullets = [
      { lead: compareSlide.before.label, text: compareSlide.before.text },
      { lead: compareSlide.after.label, text: compareSlide.after.text },
    ];
  } else {
    rawBullets = item.bullets.map((b) => ({
      lead: b.label,
      text: b.text,
    }));
  }

  const normalizedBullets = isCurated
    ? rawBullets.map((b) => ({ lead: b.lead.trim(), text: b.text.trim() }))
    : rawBullets.map((b) => ({
        lead: b.lead.trim(),
        text: trimAtWordBoundary(stripFallbackBulletBoilerplate(b.text), 108),
      }));

  const glanceBullets = normalizedBullets.slice(0, 3);
  const allBullets = normalizedBullets;

  // Collect clean visuals from deck.slides + any unused author mediaUrls (videos first, NEVER thumbnailUrl)
  const rawVisuals: DeckVisualSlide[] = [];
  const seenUrls = new Set<string>();

  for (const s of deck.slides) {
    if (s.type === 'visual' && isCleanMediaUrl(s.mediaUrl) && s.mediaUrl !== item.thumbnailUrl) {
      if (!seenUrls.has(s.mediaUrl)) {
        seenUrls.add(s.mediaUrl);
        rawVisuals.push(s);
      }
    }
  }

  for (const u of item.mediaUrls) {
    if (isCleanMediaUrl(u) && u !== item.thumbnailUrl && !seenUrls.has(u)) {
      seenUrls.add(u);
      const isVid = isVideoMediaUrl(u);
      rawVisuals.push({
        type: 'visual',
        tag: isVid ? 'Author Demo' : 'Paper Visual',
        heading: isVid ? 'Demo clip from the authors' : 'Visual from the paper',
        mediaUrl: u,
        mediaKind: isVid ? 'video' : 'image',
        caption: gist,
      });
    }
  }

  const orderedVisuals = [
    ...rawVisuals.filter((v) => v.mediaKind === 'video'),
    ...rawVisuals.filter((v) => v.mediaKind === 'image'),
  ].map((v) => ({
    tag: v.tag,
    heading: v.heading,
    mediaUrl: v.mediaUrl,
    mediaKind: v.mediaKind,
    caption: v.caption,
  }));

  const limitations = catchSlide?.limitations ?? [];
  const abstractSentences = splitCleanSentences(item.abstract);

  const customBuilder = item.deck?.builder;
  const code =
    customBuilder?.code?.trim() ||
    (item.githubRepo
      ? item.githubStars && item.githubStars > 0
        ? `Open on GitHub (${formatCompactStars(item.githubStars)}★)`
        : 'Open repo on GitHub'
      : 'Paper only (no repo linked)');

  const scope =
    customBuilder?.scope?.trim() ||
    (item.orgName ? `${item.orgName} · ${item.topic}` : item.topic);

  let baselineSummary = '';
  if (customBuilder?.baseline?.trim()) {
    baselineSummary = customBuilder.baseline.trim();
  } else if (compareSlide) {
    baselineSummary = `${compareSlide.before.label}: ${compareSlide.before.text}`;
  } else {
    const evalCandidate = abstractSentences.find(
      (s) =>
        /\b(baseline|outperform|achiev|benchmark|evaluat|compar|state-of-the-art|sota|versus|vs\.|exceed|surpass)\b/i.test(
          s,
        ) &&
        !textOverlaps(s, gist) &&
        !(metric && textOverlaps(s, metric.label)) &&
        !(glanceBullets[0] && textOverlaps(s, glanceBullets[0].text)),
    );
    baselineSummary = evalCandidate
      ? trimAtWordBoundary(stripFallbackBulletBoilerplate(evalCandidate), 115)
      : 'See abstract & PDF for baseline metrics';
  }

  let approachSummary = '';
  if (compareSlide) {
    approachSummary = `${compareSlide.after.label}: ${compareSlide.after.text}`;
  } else if (glanceBullets[1] && !textOverlaps(glanceBullets[1].text, gist)) {
    approachSummary = `${glanceBullets[1].lead}: ${glanceBullets[1].text}`;
  } else if (glanceBullets[0] && !textOverlaps(glanceBullets[0].text, gist)) {
    approachSummary = `${glanceBullets[0].lead}: ${glanceBullets[0].text}`;
  } else if (glanceBullets[1]) {
    approachSummary = `${glanceBullets[1].lead}: ${glanceBullets[1].text}`;
  } else if (glanceBullets[0]) {
    approachSummary = `${glanceBullets[0].lead}: ${glanceBullets[0].text}`;
  } else {
    approachSummary = gist;
  }

  let whyItMatters = catchSlide?.whyItMatters?.trim() || '';
  if (!whyItMatters && !isCurated) {
    const impactCandidates = [
      ...abstractSentences.slice(-2).reverse(),
      ...abstractSentences.filter((s) =>
        /\b(unlock|practi|enabl|general|limit|bottleneck|future|toward|conclud|suggest|demons)\b/i.test(
          s,
        ),
      ),
    ];
    const distinctImpact = impactCandidates.find(
      (s) =>
        !textOverlaps(s, gist) &&
        !textOverlaps(s, baselineSummary) &&
        !(glanceBullets[0] && textOverlaps(s, glanceBullets[0].text)),
    );
    whyItMatters = distinctImpact ? trimAtWordBoundary(distinctImpact, 125) : '';
  }

  const builderBaseline =
    customBuilder?.baseline?.trim() ||
    (metric
      ? `${metric.value} — ${metric.label}`
      : compareSlide?.takeaway?.trim() || baselineSummary);

  const mainCatch =
    customBuilder?.catch?.trim() ||
    limitations[0]?.lead ||
    'Preprint — independent reproduction pending';

  return {
    shortTitle,
    isCurated,
    readTime,
    hookHeadline,
    metric,
    gist,
    glanceBullets,
    allBullets,
    approachSummary,
    baselineSummary,
    compare: compareSlide
      ? {
          heading: compareSlide.heading,
          before: compareSlide.before,
          after: compareSlide.after,
          takeaway: compareSlide.takeaway,
        }
      : undefined,
    visuals: orderedVisuals,
    limitations,
    whyItMatters,
    builder: {
      code,
      scope,
      baseline: builderBaseline,
      catch: mainCatch,
    },
  };
}

export function getTopicSlug(topic: string): string {
  switch (topic) {
    case 'Agents':
      return 'agents';
    case 'Systems':
      return 'systems';
    case 'Video & 3D':
      return 'video-3d';
    case 'Robotics':
      return 'robotics';
    case 'Vision':
      return 'vision';
    case 'LLMs':
      return 'llms';
    default:
      return 'ai-research';
  }
}

export type CarouselSlide =
  | {
      kind: 'cover';
      heading: string;
      metric?: { value: string; label: string };
      overview?: string;
      swipeCta: string;
    }
  | {
      kind: 'compare';
      tag: string;
      heading: string;
      before: { label: string; text: string };
      after: { label: string; text: string };
      takeaway?: string;
    }
  | {
      kind: 'bullets';
      tag: string;
      heading: string;
      overview?: string;
      bullets: Array<{ lead: string; text: string }>;
      startIndex: number;
    }
  | {
      kind: 'visual';
      tag: string;
      heading: string;
      mediaUrl: string;
      mediaKind: 'image' | 'video';
      caption: string;
    }
  | {
      kind: 'outro';
      catchText: string;
      limitations: Array<{ lead: string; text: string }>;
      code: string;
      scope: string;
      whyItMatters?: string;
    };

export function buildCarouselSlides(briefing: PaperBriefing): CarouselSlide[] {
  const coverOverview =
    briefing.gist &&
    !textOverlaps(briefing.gist, briefing.hookHeadline) &&
    !(briefing.metric && textOverlaps(briefing.gist, briefing.metric.label))
      ? trimAtWordBoundary(briefing.gist, 145)
      : !briefing.metric
        ? briefing.gist
        : undefined;

  const slides: CarouselSlide[] = [
    {
      kind: 'cover',
      heading: briefing.hookHeadline,
      metric: briefing.metric,
      overview: coverOverview,
      swipeCta: briefing.compare ? 'Swipe for the breakdown' : 'Swipe to see how it works',
    },
  ];

  // 1. Explanation slides (Before vs. After comparison + dynamic chunked How It Works bullets)
  if (briefing.compare) {
    slides.push({
      kind: 'compare',
      tag: 'Before vs. After',
      heading: briefing.compare.heading,
      before: briefing.compare.before,
      after: briefing.compare.after,
      takeaway: briefing.compare.takeaway,
    });
  }

  const bullets = briefing.allBullets;
  if (bullets.length === 0 && !briefing.compare) {
    slides.push({
      kind: 'bullets',
      tag: 'How It Works',
      heading: 'How it works',
      bullets: [{ lead: 'Overview', text: briefing.gist }],
      startIndex: 0,
    });
  } else if (bullets.length > 0) {
    const shouldSplitChunks = bullets.length >= 4;

    if (!shouldSplitChunks) {
      slides.push({
        kind: 'bullets',
        tag: 'How It Works',
        heading: 'How it works',
        overview: !briefing.compare && bullets.length <= 2 ? briefing.gist : undefined,
        bullets,
        startIndex: 0,
      });
    } else {
      const totalChunks = Math.ceil(bullets.length / 2);
      for (let c = 0; c < totalChunks; c++) {
        const startIndex = c * 2;
        slides.push({
          kind: 'bullets',
          tag: `How It Works (${c + 1}/${totalChunks})`,
          heading: c === 0 ? 'How it works' : 'How it works (cont.)',
          bullets: bullets.slice(startIndex, startIndex + 2),
          startIndex,
        });
      }
    }
  }

  // 2. Verified Visual Proof slides (immediately before final Outro slide)
  const vis = briefing.visuals.slice(0, 2);
  for (const v of vis) {
    slides.push({
      kind: 'visual',
      tag: v.tag,
      heading: v.heading,
      mediaUrl: v.mediaUrl,
      mediaKind: v.mediaKind,
      caption: v.caption,
    });
  }

  // 3. Final Catch & Direct Links Outro slide (always last)
  slides.push({
    kind: 'outro',
    catchText: briefing.builder.catch,
    limitations: briefing.limitations.slice(0, 2),
    code: briefing.builder.code,
    scope: briefing.builder.scope,
    whyItMatters:
      briefing.whyItMatters && briefing.whyItMatters !== briefing.gist
        ? briefing.whyItMatters
        : undefined,
  });

  return slides;
}
