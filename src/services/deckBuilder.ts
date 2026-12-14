import type {
  DeckBulletsSlide,
  DeckCatchSlide,
  DeckCompareSlide,
  DeckCoverSlide,
  DeckEquationSlide,
  DeckOutroSlide,
  DeckResultsSlide,
  DeckSlide,
  DeckStepsSlide,
  DeckVisualSlide,
  PaperDeck,
  PaperKind,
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
const ALLOWED_KIND_SET = new Set<string>([
  'empirical',
  'benchmark',
  'system',
  'vision',
  'survey',
  'theory',
]);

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
    if (m.baseline !== undefined && typeof m.baseline !== 'string') return false;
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
  if (s.lookAt !== undefined && typeof s.lookAt !== 'string') return false;
  if (s.posterUrl !== undefined && !isCleanMediaUrl(s.posterUrl)) return false;
  return isCleanMediaUrl(s.mediaUrl);
}

function isValidCatchSlide(raw: unknown): raw is DeckCatchSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'catch' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (!isNonEmptyString(s.whyItMatters) && !isNonEmptyString(s.bestUsedWhen)) {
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

function isValidStepsSlide(raw: unknown): raw is DeckStepsSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'steps' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (!Array.isArray(s.steps) || s.steps.length < 2 || s.steps.length > 4) {
    return false;
  }
  return s.steps.every((st) => {
    if (!st || typeof st !== 'object') return false;
    const item = st as Record<string, unknown>;
    return isNonEmptyString(item.title) && isNonEmptyString(item.text);
  });
}

function isValidResultsSlide(raw: unknown): raw is DeckResultsSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'results' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (!Array.isArray(s.columns) || s.columns.length < 1 || s.columns.length > 3) {
    return false;
  }
  const colsOk = s.columns.every((c) => {
    if (!c || typeof c !== 'object') return false;
    const col = c as Record<string, unknown>;
    return (
      isNonEmptyString(col.label) &&
      (col.better === undefined || col.better === 'higher' || col.better === 'lower')
    );
  });
  if (!colsOk) return false;
  if (!Array.isArray(s.rows) || s.rows.length < 2 || s.rows.length > 6) {
    return false;
  }
  const colCount = s.columns.length;
  return s.rows.every((r) => {
    if (!r || typeof r !== 'object') return false;
    const row = r as Record<string, unknown>;
    return (
      isNonEmptyString(row.method) &&
      Array.isArray(row.values) &&
      row.values.length === colCount &&
      row.values.every((v) => isNonEmptyString(v))
    );
  });
}

function isValidEquationSlide(raw: unknown): raw is DeckEquationSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (
    s.type !== 'equation' ||
    !isNonEmptyString(s.tag) ||
    !isNonEmptyString(s.heading) ||
    !isNonEmptyString(s.latex) ||
    !isNonEmptyString(s.meaning)
  ) {
    return false;
  }
  if (!Array.isArray(s.symbols) || s.symbols.length < 2 || s.symbols.length > 5) {
    return false;
  }
  return s.symbols.every((sym) => {
    if (!sym || typeof sym !== 'object') return false;
    const item = sym as Record<string, unknown>;
    return isNonEmptyString(item.symbol) && isNonEmptyString(item.text);
  });
}

function isValidOutroSlide(raw: unknown): raw is DeckOutroSlide {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (s.type !== 'outro' || !isNonEmptyString(s.tag) || !isNonEmptyString(s.heading)) {
    return false;
  }
  if (!Array.isArray(s.points) || s.points.length < 2 || s.points.length > 3) {
    return false;
  }
  return s.points.every((p) => isNonEmptyString(p));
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
    case 'steps':
      return isValidStepsSlide(raw);
    case 'results':
      return isValidResultsSlide(raw);
    case 'equation':
      return isValidEquationSlide(raw);
    case 'outro':
      return isValidOutroSlide(raw);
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
  if (d.paperTitle !== undefined && typeof d.paperTitle !== 'string') return false;
  if (
    d.authors !== undefined &&
    (!Array.isArray(d.authors) || !d.authors.every((a) => typeof a === 'string'))
  ) {
    return false;
  }
  if (d.orgName !== undefined && typeof d.orgName !== 'string') return false;
  if (d.kind !== undefined && (typeof d.kind !== 'string' || !ALLOWED_KIND_SET.has(d.kind))) {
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
  if (!Array.isArray(d.slides) || d.slides.length < 2 || d.slides.length > 14) {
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
  const isTech = item.sourceKind === 'hackernews' || item.sourceKind === 'lab_blog';
  const bullets = item.bullets
    .filter((b) => isNonEmptyString(b.label) && isNonEmptyString(b.text))
    .map((b) => ({
      lead: b.label.trim(),
      text: b.text.trim(),
    }));

  const sourceDetail = isTech
    ? `Published ${item.publishedDate} via ${item.sourceName || 'Tech Feed'}${item.articleDomain ? ` (${item.articleDomain})` : ''}.`
    : `Published ${item.publishedDate} on arXiv:${item.arxivId}.`;

  const slides: DeckSlide[] = [
    {
      type: 'bullets',
      tag: isTech ? item.sourceName || item.topic : item.topic,
      heading: item.title,
      bullets:
        bullets.length >= 2
          ? bullets
          : [
              { lead: 'Summary', text: item.aiSummary?.trim() || item.abstract.slice(0, 145) || item.title },
              { lead: 'Source', text: sourceDetail },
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
      tag: isVideo
        ? 'Author Demo'
        : isTech
          ? `${item.sourceName || 'Tech'} Visual`
          : `Paper Visual ${idx + 1}`,
      heading: isVideo
        ? 'Demo clip from the authors'
        : isTech
          ? 'Preview from the announcement'
          : 'Visual preview from the paper',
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
    case 'steps':
      return 'Steps';
    case 'results':
      return 'Results';
    case 'equation':
      return 'Equation';
    case 'catch':
      return 'Catch';
    case 'outro':
      return 'Outro';
    default:
      return 'Slide';
  }
}

export function computeReadTime(slideCount: number): string {
  if (slideCount >= 14) return '4 min';
  if (slideCount >= 10) return '3 min';
  return '2 min';
}

export type CoverMotif = 'grid' | 'orbit' | 'halftone' | 'contour' | 'strata';

export interface DeckPalette {
  /** Deep archival editorial dark ground (cover, equation, outro). */
  deep: string;
  /** Slightly lighter deep shade for subtle surfaces inside dark slides. */
  deepSoft: string;
  /** Soft tinted paper ground for interior slides. */
  paper: string;
  /** Secondary paper ground for catch/limitations slides. */
  paperAlt: string;
  /** Primary ink on paper ground (WCAG AA >= 10:1). */
  ink: string;
  /** Secondary ink on paper ground. */
  inkSoft: string;
  /** Luminous highlight accent on dark ground (hero metric, pills). */
  glow: string;
  /** Editorial accent ink on light paper ground (kickers, step numbers, bars). */
  mark: string;
  /** Subtle border tint on paper ground. */
  hairline: string;
  /** Procedural SVG motif for cover background. */
  motif: CoverMotif;
}

const PALETTE_SWATCHES: Record<string, Array<Omit<DeckPalette, 'motif'>>> = {
  Agents: [
    {
      deep: '#10213B',
      deepSoft: '#193155',
      paper: '#EFF2F6',
      paperAlt: '#E7ECF2',
      ink: '#111827',
      inkSoft: '#424E61',
      glow: '#60A5FA',
      mark: '#2563EB',
      hairline: '#D3DCE8',
    },
    {
      deep: '#161D38',
      deepSoft: '#222C52',
      paper: '#F0F1F7',
      paperAlt: '#E7E9F3',
      ink: '#141729',
      inkSoft: '#474D66',
      glow: '#818CF8',
      mark: '#4338CA',
      hairline: '#D6D9EA',
    },
  ],
  Systems: [
    {
      deep: '#08292D',
      deepSoft: '#113C42',
      paper: '#ECF3F2',
      paperAlt: '#E2ECEB',
      ink: '#102224',
      inkSoft: '#3D5658',
      glow: '#2DD4BF',
      mark: '#0F766E',
      hairline: '#CBE0DE',
    },
    {
      deep: '#0E2429',
      deepSoft: '#17363D',
      paper: '#EEF3F4',
      paperAlt: '#E4ECEE',
      ink: '#112024',
      inkSoft: '#41555B',
      glow: '#38BDF8',
      mark: '#0369A1',
      hairline: '#CDDEE2',
    },
    {
      deep: '#102920',
      deepSoft: '#193E31',
      paper: '#EDF5F1',
      paperAlt: '#E2EFE8',
      ink: '#10221B',
      inkSoft: '#3D574C',
      glow: '#6EE7B7',
      mark: '#047857',
      hairline: '#CBE0D5',
    },
  ],
  'Video & 3D': [
    {
      deep: '#331510',
      deepSoft: '#4A2019',
      paper: '#F6F1EC',
      paperAlt: '#EFE7DF',
      ink: '#211411',
      inkSoft: '#5A453F',
      glow: '#FB923C',
      mark: '#C2410C',
      hairline: '#E2D4C9',
    },
    {
      deep: '#36131D',
      deepSoft: '#4E1D2B',
      paper: '#F6EFF1',
      paperAlt: '#EEE4E7',
      ink: '#221217',
      inkSoft: '#5A4049',
      glow: '#F472B6',
      mark: '#BE185D',
      hairline: '#E2CFD5',
    },
  ],
  Robotics: [
    {
      deep: '#11291D',
      deepSoft: '#1B3D2C',
      paper: '#EEF4EF',
      paperAlt: '#E4EDE6',
      ink: '#122119',
      inkSoft: '#40574A',
      glow: '#4ADE80',
      mark: '#15803D',
      hairline: '#CFE0D3',
    },
    {
      deep: '#1B2814',
      deepSoft: '#293B1F',
      paper: '#F1F3EC',
      paperAlt: '#E8ECE1',
      ink: '#1A2114',
      inkSoft: '#4B5740',
      glow: '#A3E635',
      mark: '#4D7C0F',
      hairline: '#D6DEC9',
    },
  ],
  Vision: [
    {
      deep: '#271232',
      deepSoft: '#3A1C4A',
      paper: '#F3EFF6',
      paperAlt: '#EAE4F0',
      ink: '#1D1324',
      inkSoft: '#51425C',
      glow: '#C084FC',
      mark: '#7E22CE',
      hairline: '#DDD2E6',
    },
    {
      deep: '#1F1638',
      deepSoft: '#2E2252',
      paper: '#F1EFF7',
      paperAlt: '#E7E4F2',
      ink: '#181429',
      inkSoft: '#494361',
      glow: '#A78BFA',
      mark: '#6D28D9',
      hairline: '#D8D3E8',
    },
  ],
  LLMs: [
    {
      deep: '#2A1C05',
      deepSoft: '#402B0B',
      paper: '#F6F1E4',
      paperAlt: '#EDE5D2',
      ink: '#221807',
      inkSoft: '#5A4A30',
      glow: '#FFCD4D',
      mark: '#9A6300',
      hairline: '#E0D5BC',
    },
    {
      deep: '#1F142D',
      deepSoft: '#312046',
      paper: '#F2EEF7',
      paperAlt: '#E8E2F0',
      ink: '#1A1226',
      inkSoft: '#4E4161',
      glow: '#E4A8FF',
      mark: '#7C2D9C',
      hairline: '#D9CFE6',
    },
    {
      deep: '#10243E',
      deepSoft: '#1A365C',
      paper: '#EDF3FA',
      paperAlt: '#E2EBF6',
      ink: '#0E1B30',
      inkSoft: '#3E516D',
      glow: '#7DD3FC',
      mark: '#0284C7',
      hairline: '#CEDCEF',
    },
    {
      deep: '#351422',
      deepSoft: '#4E1E33',
      paper: '#F8EFF3',
      paperAlt: '#F0E2E9',
      ink: '#261019',
      inkSoft: '#5E3D4B',
      glow: '#FF9FB6',
      mark: '#BE185D',
      hairline: '#E6D0DA',
    },
  ],
  'AI Research': [
    {
      deep: '#181A20',
      deepSoft: '#262933',
      paper: '#F2F1EC',
      paperAlt: '#E8E6DF',
      ink: '#15161A',
      inkSoft: '#4D4E55',
      glow: '#EEDCC0',
      mark: '#7A6236',
      hairline: '#DCD9CF',
    },
    {
      deep: '#2C140A',
      deepSoft: '#422011',
      paper: '#F5EEE8',
      paperAlt: '#ECE2D9',
      ink: '#22120B',
      inkSoft: '#5A4238',
      glow: '#FFB98A',
      mark: '#AD521A',
      hairline: '#E0D0C4',
    },
  ],
};

const MOTIFS: CoverMotif[] = ['grid', 'orbit', 'halftone', 'contour', 'strata'];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getDeckPalette(topic: string, arxivId: string): DeckPalette {
  const family = PALETTE_SWATCHES[topic] ?? PALETTE_SWATCHES['AI Research'];
  const hash = hashString(`${topic}:${arxivId}`);
  const swatch = family[hash % family.length];
  const motif = MOTIFS[(hash >>> 3) % MOTIFS.length];
  return { ...swatch, motif };
}

/** Shared CSS custom properties applied on every deck container (Feed, Cards, Swipe, Import preview). */
export function getDeckStyleVars(palette: DeckPalette): Record<string, string> {
  return {
    '--deck-deep': palette.deep,
    '--deck-deep-soft': palette.deepSoft,
    '--deck-paper': palette.paper,
    '--deck-paper-alt': palette.paperAlt,
    '--deck-ink': palette.ink,
    '--deck-ink-soft': palette.inkSoft,
    '--deck-glow': palette.glow,
    '--deck-mark': palette.mark,
    '--deck-hairline': palette.hairline,
    '--deck-accent-light': palette.mark,
    '--deck-accent-dark': palette.glow,
  };
}

/** Format an external URL cleanly for outro link cards (e.g. "arxiv.org/abs/2612.10354"). */
export function formatCleanDisplayUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    const combined = `${host}${path}`;
    return combined.length > 42 ? `${combined.slice(0, 41)}…` : combined;
  } catch {
    return rawUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '');
  }
}

/** Parse leading numeric value from a formatted table cell (e.g. "88.55%", "2.5k", "14.6 ms"). */
export function parseNumericCell(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  // Match optional sign + digits + optional decimal + optional k/M suffix
  const m = cleaned.match(/([+-]?\d+(?:\.\d+)?)\s*([kKmM])?/);
  if (!m) return null;
  let val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  const suffix = (m[2] ?? '').toLowerCase();
  if (suffix === 'k') val *= 1000;
  else if (suffix === 'm') val *= 1_000_000;
  return val;
}

/** Returns true only when a table cell represents a single numeric value (not "a / b" or "a → b"). */
export function isSingleNumericCell(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned) return false;
  if (/\d\s*(?:\/|→|->)\s*[-+]?\d/.test(cleaned)) return false;
  return parseNumericCell(cleaned) !== null;
}

export interface PaperBriefing {
  shortTitle: string;
  isCurated: boolean;
  isV2: boolean;
  isTech?: boolean;
  sourceTag?: string;
  paperTitle?: string;
  kind?: PaperKind;
  readTime: string;
  slideCount: number;
  hookHeadline: string;
  metric?: {
    value: string;
    label: string;
    baseline?: string;
  };
  gist: string;
  glanceBullets: Array<{
    lead: string;
    text: string;
    stat?: string;
  }>;
  allBullets: Array<{
    lead: string;
    text: string;
    stat?: string;
  }>;
  approachSummary: string;
  baselineSummary: string;
  compare?: {
    heading: string;
    setup?: string;
    before: { label: string; text: string };
    after: { label: string; text: string };
    takeawayLabel?: string;
    takeaway?: string;
  };
  steps?: {
    tag: string;
    heading: string;
    steps: Array<{ title: string; text: string }>;
  };
  results?: DeckResultsSlide;
  equation?: DeckEquationSlide;
  visuals: Array<{
    tag: string;
    heading: string;
    mediaUrl: string;
    mediaKind: 'image' | 'video';
    caption: string;
    lookAt?: string;
    posterUrl?: string;
  }>;
  limitations: Array<{
    lead: string;
    text: string;
  }>;
  bestUsedWhen?: string;
  whyItMatters: string;
  outroPoints?: string[];
  extraBulletsSlide?: {
    tag: string;
    heading: string;
    bullets: Array<{ lead: string; text: string; stat?: string }>;
  };
  discussionSteps?: {
    tag: string;
    heading: string;
    steps: Array<{ title: string; text: string }>;
  };
  rawDeckSlides?: DeckSlide[];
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

/**
 * Like trimAtWordBoundary, but ends on a whole sentence when one fits in most of
 * the budget, so fallback bullets read as complete thoughts instead of "…".
 */
export function trimToSentence(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const window = clean.slice(0, maxLen);
  const ends = [...window.matchAll(/[.!?](?=\s|$)/g)].map((m) => (m.index ?? 0) + 1);
  const lastEnd = ends.length > 0 ? ends[ends.length - 1] : 0;
  if (lastEnd >= Math.floor(maxLen * 0.35)) return window.slice(0, lastEnd).trim();
  return trimAtWordBoundary(clean, maxLen);
}

/** Heading for an auto-built bullets slide: never just the paper's name again. */
function fallbackBulletsHeading(shortTitle: string): string {
  return shortTitle && shortTitle !== 'Untitled' && shortTitle.length <= 36
    ? `What ${shortTitle} does`
    : 'What the paper does';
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

function isDeckV2(deck: PaperDeck | undefined): boolean {
  if (!deck) return false;
  if (isNonEmptyString(deck.paperTitle) || isNonEmptyString(deck.kind)) return true;
  return deck.slides.some(
    (s) =>
      s.type === 'steps' ||
      s.type === 'results' ||
      s.type === 'equation' ||
      s.type === 'outro',
  );
}

export function extractPaperBriefing(item: TrendingPaper): PaperBriefing {
  const isTech = item.sourceKind === 'hackernews' || item.sourceKind === 'lab_blog';
  const isCurated = Boolean(item.deck);
  const v2 = isDeckV2(item.deck);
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
  const stepsSlide = deck.slides.find(
    (s): s is DeckStepsSlide => s.type === 'steps',
  );
  const resultsSlide = deck.slides.find(
    (s): s is DeckResultsSlide => s.type === 'results',
  );
  const equationSlide = deck.slides.find(
    (s): s is DeckEquationSlide => s.type === 'equation',
  );
  const catchSlide = deck.slides.find(
    (s): s is DeckCatchSlide => s.type === 'catch',
  );
  const outroSlide = deck.slides.find(
    (s): s is DeckOutroSlide => s.type === 'outro',
  );

  const paperTitle = item.deck?.paperTitle?.trim() || undefined;
  const shortTitle = getShortPaperName(paperTitle || item.title);
  const hookHeadline = coverSlide?.heading.trim() || item.title;
  const fallbackMetric = !isCurated ? extractFallbackMetric(item.abstract, item.aiSummary) : undefined;
  const hnMetric =
    isTech && item.upvotes > 0
      ? {
          value: `${item.upvotes} pts`,
          label: `${item.numComments} comments on ${item.sourceName || 'Hacker News'}`,
          baseline: item.articleDomain ? `Source: ${item.articleDomain}` : undefined,
        }
      : undefined;
  const metric = coverSlide?.metric ?? (isTech ? hnMetric ?? fallbackMetric : fallbackMetric);
  const gist = deck.gist.trim() || item.aiSummary?.trim() || item.title;

  let rawBullets: Array<{ lead: string; text: string }> = [];
  if (bulletsSlide && bulletsSlide.bullets.length > 0) {
    rawBullets = bulletsSlide.bullets;
  } else if (stepsSlide && stepsSlide.steps.length > 0) {
    rawBullets = stepsSlide.steps.map((st) => ({ lead: st.title, text: st.text }));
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
        text: isTech
          ? trimAtWordBoundary(b.text.trim(), 220)
          : trimToSentence(stripFallbackBulletBoilerplate(b.text), 220),
      }));

  const glanceBullets = normalizedBullets.slice(0, 3);
  const allBullets = normalizedBullets;

  // For Tech/HN articles with deeper extracted prose beyond the main slide, build a second "Deep Dive" slide
  let extraBulletsSlide: PaperBriefing['extraBulletsSlide'];
  if (isTech && Array.isArray(item.highlights) && item.highlights.length > 0) {
    const usedTexts = allBullets.map((b) => b.text);
    const remaining = item.highlights.filter(
      (h) => !usedTexts.some((u) => textOverlaps(h, u)) && !textOverlaps(h, item.title),
    );
    if (remaining.length >= 2) {
      extraBulletsSlide = {
        tag: 'Inside the Post',
        heading: 'Deeper technical details',
        bullets: remaining.slice(0, 3).map((txt, idx) => ({
          lead: idx === 0 ? 'Detail' : idx === 1 ? 'Context' : 'Takeaway',
          text: trimAtWordBoundary(txt, 220),
        })),
      };
    }
  }

  // For HN stories with substantive engineering comments, build a dedicated "HN Discussion" slide
  let discussionSteps: PaperBriefing['discussionSteps'];
  if (isTech && Array.isArray(item.discussionHighlights) && item.discussionHighlights.length >= 2) {
    const alreadyShownInMain = allBullets.some((b) => b.lead.startsWith('@'));
    if (!alreadyShownInMain) {
      discussionSteps = {
        tag: 'HN Discussion',
        heading: 'What engineers are pointing out',
        steps: item.discussionHighlights.slice(0, 3).map((d) => ({
          title: `@${d.author}`,
          text: trimAtWordBoundary(d.text, 210),
        })),
      };
    }
  }

  // Collect clean visuals from deck.slides + any unused author mediaUrls (NEVER thumbnailUrl)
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
        tag: isVid ? 'Author Demo' : isTech ? `${item.sourceName || 'Tech'} Visual` : 'Paper Visual',
        heading: isVid
          ? 'Demo clip from the authors'
          : isTech
            ? 'Preview from the announcement'
            : 'Visual from the paper',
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
    lookAt: v.lookAt,
    posterUrl: v.posterUrl,
  }));

  const limitations = catchSlide?.limitations ?? [];
  const bestUsedWhen = catchSlide?.bestUsedWhen?.trim() || undefined;
  let outroPoints = outroSlide?.points?.map((p) => p.trim()).filter(Boolean);
  const abstractSentences = splitCleanSentences(item.abstract);

  const customBuilder = item.deck?.builder;
  const code =
    customBuilder?.code?.trim() ||
    (item.githubRepo
      ? item.githubStars && item.githubStars > 0
        ? `Open on GitHub (${formatCompactStars(item.githubStars)}★)`
        : 'Open repo on GitHub'
      : isTech
        ? item.articleDomain
          ? `Article on ${item.articleDomain}`
          : item.sourceName || 'External announcement'
        : 'Paper only (no repo linked)');

  const scope =
    customBuilder?.scope?.trim() ||
    (isTech
      ? `${item.sourceName || 'Tech'} · ${item.topic}`
      : item.orgName
        ? `${item.orgName} · ${item.topic}`
        : item.topic);

  let baselineSummary = '';
  if (customBuilder?.baseline?.trim()) {
    baselineSummary = customBuilder.baseline.trim();
  } else if (compareSlide) {
    baselineSummary = `${compareSlide.before.label}: ${compareSlide.before.text}`;
  } else if (isTech) {
    baselineSummary = item.discussionUrl
      ? `${item.upvotes} points · ${item.numComments} comments on ${item.sourceName || 'Hacker News'}`
      : `Official ${item.sourceName || 'engineering'} announcement (${item.publishedDate})`;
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
  } else if (stepsSlide && stepsSlide.steps.length > 0) {
    approachSummary = stepsSlide.steps.map((st) => st.title).join(' → ');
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

  let whyItMatters =
    outroPoints?.[0] ||
    catchSlide?.whyItMatters?.trim() ||
    '';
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
    (isTech
      ? item.sourceKind === 'hackernews'
        ? `Community discussion on ${item.sourceName || 'Hacker News'} — verify claims in the primary post & thread`
        : `Official release post from ${item.sourceName || 'engineering blog'}`
      : 'Preprint — independent reproduction pending');

  // Synthesize crisp dark outro-v2 takeaways for Tech/HN & uncurated fallback cards so the final slide
  // always delivers bottom-line insight + prominent Read / HN / Code / PDF action pills.
  if (!outroPoints || outroPoints.length === 0) {
    if (isTech) {
      const synth: string[] = [];
      const addUnique = (candidate?: string) => {
        const clean = candidate?.trim();
        if (!clean || clean.length < 24) return;
        if (synth.some((s) => textOverlaps(s, clean))) return;
        synth.push(trimAtWordBoundary(clean, 170));
      };
      addUnique(item.highlights?.[item.highlights.length - 1]);
      addUnique(gist);
      if (item.discussionHighlights?.[0]) {
        addUnique(`HN take (@${item.discussionHighlights[0].author}): ${item.discussionHighlights[0].text}`);
      }
      if (item.githubRepo) {
        addUnique(`Source code is linked directly on GitHub (${item.githubRepo.replace(/^https?:\/\//, '')}).`);
      } else if (item.discussionUrl) {
        addUnique(
          `Read the original post on ${item.articleDomain || 'the publisher site'} or jump into the ${item.numComments}-comment Hacker News thread below.`,
        );
      } else {
        addUnique(
          `Read the full ${item.sourceName || 'official'} write-up on ${item.articleDomain || 'the original post'} for complete details.`,
        );
      }
      outroPoints = synth.slice(0, 3);
    } else if (!isCurated) {
      const synth: string[] = [];
      if (whyItMatters) synth.push(trimAtWordBoundary(whyItMatters, 165));
      else if (gist) synth.push(trimAtWordBoundary(gist, 165));
      if (baselineSummary && !baselineSummary.startsWith('See abstract')) {
        synth.push(trimAtWordBoundary(baselineSummary, 165));
      }
      synth.push(
        item.githubRepo
          ? 'Open the PDF or linked GitHub repo below to inspect benchmarks and code.'
          : 'Preprint — open the full PDF below to inspect figures, ablations, and baselines.',
      );
      outroPoints = synth.slice(0, 3);
    }
  }

  const slideCount = v2
    ? deck.slides.length
    : Math.max(
        3,
        2 +
          orderedVisuals.slice(0, 2).length +
          (extraBulletsSlide ? 1 : 0) +
          (discussionSteps ? 1 : 0) +
          1,
      );
  const readTime = computeReadTime(slideCount);

  return {
    shortTitle,
    isCurated,
    isV2: v2,
    isTech,
    sourceTag: isTech ? item.sourceName || 'Tech' : undefined,
    paperTitle,
    kind: item.deck?.kind,
    readTime,
    slideCount,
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
          setup: compareSlide.setup,
          before: compareSlide.before,
          after: compareSlide.after,
          takeawayLabel: compareSlide.takeawayLabel,
          takeaway: compareSlide.takeaway,
        }
      : undefined,
    steps: stepsSlide
      ? {
          tag: stepsSlide.tag,
          heading: stepsSlide.heading,
          steps: stepsSlide.steps,
        }
      : undefined,
    results: resultsSlide,
    equation: equationSlide,
    visuals: orderedVisuals,
    limitations,
    bestUsedWhen,
    whyItMatters,
    outroPoints,
    extraBulletsSlide,
    discussionSteps,
    rawDeckSlides: isCurated ? deck.slides : undefined,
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
      tag?: string;
      heading: string;
      metric?: { value: string; label: string; baseline?: string };
      overview?: string;
      paperTitle?: string;
      paperKind?: PaperKind;
      swipeCta: string;
    }
  | {
      kind: 'compare';
      tag: string;
      heading: string;
      setup?: string;
      before: { label: string; text: string };
      after: { label: string; text: string };
      takeawayLabel?: string;
      takeaway?: string;
    }
  | {
      kind: 'steps';
      tag: string;
      heading: string;
      steps: Array<{ title: string; text: string }>;
    }
  | {
      kind: 'results';
      tag: string;
      heading: string;
      columns: Array<{ label: string; better?: 'higher' | 'lower' }>;
      rows: Array<{
        method: string;
        sublabel?: string;
        values: string[];
        highlight?: boolean;
        badge?: string;
      }>;
      footnote?: string;
      takeawayLabel?: string;
      takeaway?: string;
      source?: string;
      sourceUrl?: string;
      differentSetup?: boolean;
      reportedBy?: 'authors' | 'independent' | 'community';
    }
  | {
      kind: 'equation';
      tag: string;
      heading: string;
      latex: string;
      meaning: string;
      symbols: Array<{ symbol: string; text: string }>;
    }
  | {
      kind: 'bullets';
      tag: string;
      heading: string;
      overview?: string;
      bullets: Array<{ lead: string; text: string; stat?: string }>;
      startIndex: number;
    }
  | {
      kind: 'visual';
      tag: string;
      heading: string;
      mediaUrl: string;
      mediaKind: 'image' | 'video';
      caption: string;
      lookAt?: string;
      posterUrl?: string;
    }
  | {
      kind: 'catch';
      tag: string;
      heading: string;
      catchText: string;
      limitations: Array<{ lead: string; text: string }>;
      bestUsedWhen?: string;
      code: string;
      scope: string;
      whyItMatters?: string;
    }
  | {
      kind: 'outro';
      tag?: string;
      heading?: string;
      points?: string[];
      catchText: string;
      limitations: Array<{ lead: string; text: string }>;
      bestUsedWhen?: string;
      code: string;
      scope: string;
      whyItMatters?: string;
    };

/** Concise human-readable chapter label for a rendered slide (used in nav cues and cover deck outline). */
export function getCarouselSlideLabel(slide: CarouselSlide): string {
  const cleanTag = slide.tag?.trim();
  if (slide.kind === 'cover') return 'Overview';
  if (slide.kind === 'visual') {
    if (cleanTag && cleanTag.length <= 18) return cleanTag;
    return slide.mediaKind === 'video' ? 'Demo' : 'Figure';
  }
  if (cleanTag && cleanTag.length <= 20) return cleanTag;
  switch (slide.kind) {
    case 'compare':
      return 'Before & After';
    case 'steps':
      return 'How it works';
    case 'results':
      return 'Results';
    case 'equation':
      return 'Core Equation';
    case 'bullets':
      return 'Key Points';
    case 'catch':
      return 'Limitations';
    case 'outro':
      return 'Takeaways';
    default:
      return 'Slide';
  }
}

export function buildCarouselSlides(briefing: PaperBriefing): CarouselSlide[] {
  const allowedImageUrls = new Set(
    briefing.visuals.filter((v) => v.mediaKind === 'image').map((v) => v.mediaUrl),
  );

  // v2 curated decks render in exact authored narrative order
  if (briefing.isV2 && briefing.rawDeckSlides && briefing.rawDeckSlides.length > 0) {
    const slides: CarouselSlide[] = [];
    for (const s of briefing.rawDeckSlides) {
      switch (s.type) {
        case 'cover': {
          const coverOverview =
            briefing.gist &&
            !textOverlaps(briefing.gist, s.heading) &&
            !(s.metric && textOverlaps(briefing.gist, s.metric.label))
              ? trimAtWordBoundary(briefing.gist, 300)
              : !s.metric && briefing.gist
                ? trimAtWordBoundary(briefing.gist, 280)
                : undefined;
          slides.push({
            kind: 'cover',
            tag: s.tag,
            heading: s.heading,
            metric: s.metric,
            overview: coverOverview,
            paperTitle: briefing.paperTitle,
            paperKind: briefing.kind,
            swipeCta: 'Start deck',
          });
          break;
        }
        case 'compare':
          slides.push({
            kind: 'compare',
            tag: s.tag,
            heading: s.heading,
            setup: s.setup,
            before: s.before,
            after: s.after,
            takeawayLabel: s.takeawayLabel,
            takeaway: s.takeaway,
          });
          break;
        case 'steps':
          slides.push({
            kind: 'steps',
            tag: s.tag,
            heading: s.heading,
            steps: s.steps,
          });
          break;
        case 'results':
          slides.push({
            kind: 'results',
            tag: s.tag,
            heading: s.heading,
            columns: s.columns,
            rows: s.rows,
            footnote: s.footnote,
            takeawayLabel: s.takeawayLabel,
            takeaway: s.takeaway,
            source: s.source,
            sourceUrl: s.sourceUrl,
            differentSetup: s.differentSetup,
            reportedBy: s.reportedBy,
          });
          break;
        case 'equation':
          slides.push({
            kind: 'equation',
            tag: s.tag,
            heading: s.heading,
            latex: s.latex,
            meaning: s.meaning,
            symbols: s.symbols,
          });
          break;
        case 'bullets':
          slides.push({
            kind: 'bullets',
            tag: s.tag,
            heading: s.heading,
            bullets: s.bullets,
            startIndex: 0,
          });
          break;
        case 'visual':
          if (s.mediaKind === 'image' && !allowedImageUrls.has(s.mediaUrl)) {
            break;
          }
          slides.push({
            kind: 'visual',
            tag: s.tag,
            heading: s.heading,
            mediaUrl: s.mediaUrl,
            mediaKind: s.mediaKind,
            caption: s.caption,
            lookAt: s.lookAt,
            posterUrl: s.posterUrl,
          });
          break;
        case 'catch':
          slides.push({
            kind: 'catch',
            tag: s.tag,
            heading: s.heading,
            catchText: briefing.builder.catch,
            limitations: s.limitations,
            bestUsedWhen: s.bestUsedWhen,
            code: briefing.builder.code,
            scope: briefing.builder.scope,
            whyItMatters: s.whyItMatters,
          });
          break;
        case 'outro':
          slides.push({
            kind: 'outro',
            tag: s.tag,
            heading: s.heading,
            points: s.points,
            catchText: briefing.builder.catch,
            limitations: briefing.limitations.slice(0, 2),
            bestUsedWhen: briefing.bestUsedWhen,
            code: briefing.builder.code,
            scope: briefing.builder.scope,
            whyItMatters: s.points[0] ?? briefing.whyItMatters,
          });
          break;
      }
    }
    return slides;
  }

  // v1 curated & fallback path (backward compatible; dense insights + dark outro-v2 takeaways & action pills)
  const coverOverview =
    briefing.gist &&
    !textOverlaps(briefing.gist, briefing.hookHeadline) &&
    !(briefing.metric && textOverlaps(briefing.gist, briefing.metric.label)) &&
    !/^(?:featured on|official announcement published on)/i.test(briefing.gist)
      ? trimAtWordBoundary(briefing.gist, briefing.isTech ? 165 : 145)
      : !briefing.metric
        ? briefing.gist
        : undefined;

  const rawCover = briefing.rawDeckSlides?.find(
    (s): s is DeckCoverSlide => s.type === 'cover',
  );
  const rawBullets = briefing.rawDeckSlides?.find(
    (s): s is DeckBulletsSlide => s.type === 'bullets',
  );

  const slides: CarouselSlide[] = [
    {
      kind: 'cover',
      tag: rawCover?.tag || briefing.sourceTag,
      heading: briefing.hookHeadline,
      metric: briefing.metric,
      overview: coverOverview,
      swipeCta: briefing.isTech
        ? 'Swipe for insights'
        : briefing.compare
          ? 'Swipe for the breakdown'
          : 'Swipe to see how it works',
    },
  ];

  if (briefing.compare) {
    slides.push({
      kind: 'compare',
      tag: 'Before & After',
      heading: briefing.compare.heading,
      setup: briefing.compare.setup,
      before: briefing.compare.before,
      after: briefing.compare.after,
      takeawayLabel: briefing.compare.takeawayLabel,
      takeaway: briefing.compare.takeaway,
    });
  }

  const bullets = briefing.allBullets;
  if (bullets.length === 0 && !briefing.compare) {
    slides.push({
      kind: 'bullets',
      tag: 'Overview',
      heading: briefing.isTech ? 'What you need to know' : fallbackBulletsHeading(briefing.shortTitle),
      bullets: [{ lead: 'Core idea', text: briefing.gist }],
      startIndex: 0,
    });
  } else if (bullets.length > 0) {
    const rawTag =
      rawBullets?.tag?.trim() || (briefing.isTech ? 'Key Insights' : 'How It Works');
    const rawHeading =
      rawBullets?.heading?.trim() ||
      (briefing.isTech ? 'What you need to know' : fallbackBulletsHeading(briefing.shortTitle));
    const dedupTag =
      rawTag.toLowerCase() === rawHeading.toLowerCase() ? 'Key Points' : rawTag;
    slides.push({
      kind: 'bullets',
      tag: dedupTag,
      heading: rawHeading,
      overview:
        !briefing.compare &&
        bullets.length <= 2 &&
        !(bullets[0] && textOverlaps(briefing.gist, bullets[0].text))
          ? briefing.gist
          : undefined,
      bullets: bullets.slice(0, 4),
      startIndex: 0,
    });
  }

  const vis = briefing.visuals.slice(0, 2);
  for (const v of vis) {
    slides.push({
      kind: 'visual',
      tag: v.tag,
      heading: v.heading,
      mediaUrl: v.mediaUrl,
      mediaKind: v.mediaKind,
      caption: v.caption,
      lookAt: v.lookAt,
      posterUrl: v.posterUrl,
    });
  }

  if (briefing.extraBulletsSlide) {
    slides.push({
      kind: 'bullets',
      tag: briefing.extraBulletsSlide.tag,
      heading: briefing.extraBulletsSlide.heading,
      bullets: briefing.extraBulletsSlide.bullets,
      startIndex: bullets.length,
    });
  }

  if (briefing.discussionSteps) {
    slides.push({
      kind: 'steps',
      tag: briefing.discussionSteps.tag,
      heading: briefing.discussionSteps.heading,
      steps: briefing.discussionSteps.steps,
    });
  }

  slides.push({
    kind: 'outro',
    tag: briefing.isTech ? briefing.sourceTag || 'Announcement' : 'Takeaways',
    heading: briefing.isTech ? 'Read & discuss' : 'Key takeaways & links',
    points: briefing.outroPoints,
    catchText: briefing.builder.catch,
    limitations: briefing.limitations.slice(0, 2),
    bestUsedWhen: briefing.bestUsedWhen,
    code: briefing.builder.code,
    scope: briefing.builder.scope,
    whyItMatters:
      briefing.whyItMatters && briefing.whyItMatters !== briefing.gist
        ? briefing.whyItMatters
        : undefined,
  });

  return slides;
}
