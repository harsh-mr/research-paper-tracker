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

function formatCompactStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function extractPaperBriefing(item: TrendingPaper): PaperBriefing {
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

  const hookHeadline = coverSlide?.heading.trim() || item.title;
  const metric = coverSlide?.metric;
  const gist = deck.gist.trim() || item.aiSummary?.trim() || item.title;

  let glanceBullets: Array<{ lead: string; text: string }> = [];
  if (bulletsSlide && bulletsSlide.bullets.length > 0) {
    glanceBullets = bulletsSlide.bullets.slice(0, 3);
  } else if (compareSlide) {
    glanceBullets = [
      { lead: compareSlide.before.label, text: compareSlide.before.text },
      { lead: compareSlide.after.label, text: compareSlide.after.text },
    ];
  } else {
    glanceBullets = item.bullets.slice(0, 3).map((b) => ({
      lead: b.label,
      text: b.text,
    }));
  }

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
  const whyItMatters = catchSlide?.whyItMatters || gist;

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

  const baseline =
    customBuilder?.baseline?.trim() ||
    (metric
      ? `${metric.value} — ${metric.label}`
      : compareSlide?.takeaway?.trim() || gist);

  const mainCatch =
    customBuilder?.catch?.trim() ||
    limitations[0]?.lead ||
    'Preprint — independent reproduction pending';

  return {
    hookHeadline,
    metric,
    gist,
    glanceBullets,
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
      baseline,
      catch: mainCatch,
    },
  };
}
