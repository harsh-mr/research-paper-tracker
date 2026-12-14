export type ReadingStatus = 'to_read' | 'reading' | 'skimmed' | 'done';

export type Priority = 'high' | 'medium' | 'low';

export type TakeawayCategory = 'finding' | 'method' | 'limitation' | 'question';

export interface Takeaway {
  id: string;
  text: string;
  category: TakeawayCategory;
}

export type CitationRelation = 'cites' | 'extends' | 'contrasts' | 'related';

export interface CitationLink {
  id: string;
  fromPaperId: string;
  toPaperId: string;
  relation: CitationRelation;
  note?: string;
  createdAt: string;
}

export interface Paper {
  id: string;
  title: string;
  authors: string[];
  abstract: string;
  publishedDate: string;
  year: number;
  venue: string;
  primaryCategory?: string;
  categories: string[];
  arxivId?: string;
  doi?: string;
  url: string;
  pdfUrl?: string;
  status: ReadingStatus;
  priority: Priority;
  rating: number;
  tags: string[];
  collectionIds: string[];
  summary: string;
  takeaways: Takeaway[];
  notes: string;
  bibtexKey: string;
  referenceDois?: string[];
  sourceWatchIds?: string[];
  isStarter?: boolean;
  addedAt: string;
  updatedAt: string;
}

export interface RadarWatch {
  id: string;
  name: string;
  categories: string[];
  keywords: string;
  authors: string[];
  maxResults: number;
  enabled: boolean;
  color: string;
  lastCheckedAt?: string;
  lastCount?: number;
  baselineEstablished?: boolean;
}

export interface RadarEntry {
  arxivId: string;
  title: string;
  authors: string[];
  abstract: string;
  publishedDate: string;
  updatedDate: string;
  primaryCategory: string;
  categories: string[];
  url: string;
  pdfUrl: string;
  doi?: string;
  matchedWatchIds: string[];
  firstSeenAt: string;
  isBaseline?: boolean;
}

export interface Collection {
  id: string;
  name: string;
  color: string;
  description?: string;
  createdAt: string;
}

export interface AppSettings {
  autoRefreshHours: 0 | 6 | 12 | 24;
  lastRadarRefreshAt?: string;
  lastDigestSeenAt?: string;
  radarSetupCompleted?: boolean;
}

export interface PaperBullet {
  kind: 'what' | 'how' | 'signal';
  label: string;
  text: string;
}

/*
 * Deck schema v2 (Dec 2026).
 *
 * Slide grammar (recommended order for an empirical paper):
 *   cover → compare (problem/before-after) → visual (overview figure, `lookAt`) →
 *   steps (method) → [equation] → results (table) → [visual (result plot)] →
 *   [bullets (extra findings)] → catch (limits + bestUsedWhen) → outro (why it matters)
 *
 * v1 decks (cover/bullets/compare/visual/catch only) remain valid and render unchanged.
 */

export interface DeckCoverSlide {
  type: 'cover';
  tag: string;
  heading: string;
  metric?: {
    value: string;
    label: string;
    /** v2: explicit comparison point, e.g. "vs 79.7% for GENMO". */
    baseline?: string;
  };
  readTime?: string;
}

export interface DeckBulletsSlide {
  type: 'bullets';
  tag: string;
  heading: string;
  bullets: Array<{
    lead: string;
    text: string;
    /** Optional headline metric displayed in a left stat-callout tile (e.g. "2.4×", "+45%", "−33%"). */
    stat?: string;
  }>;
}

export interface DeckCompareSlide {
  type: 'compare';
  tag: string;
  heading: string;
  /** Optional 1-2 sentence context setup defining the domain/problem before the Before/After contrast. */
  setup?: string;
  before: {
    label: string;
    text: string;
  };
  after: {
    label: string;
    text: string;
  };
  takeawayLabel?: string;
  takeaway?: string;
}

export interface DeckVisualSlide {
  type: 'visual';
  tag: string;
  heading: string;
  mediaUrl: string;
  mediaKind: 'image' | 'video';
  caption: string;
  /** v2: guided-gaze sentence telling the reader where to look ("In panel (b), …"). */
  lookAt?: string;
  /** v2: poster frame for videos so the slide never renders as a black box. */
  posterUrl?: string;
}

export interface DeckCatchSlide {
  type: 'catch';
  tag: string;
  heading: string;
  limitations: Array<{
    lead: string;
    text: string;
  }>;
  /** Required for v1 decks; v2 decks move "why it matters" into the `outro` slide. */
  whyItMatters?: string;
  /** v2: practical rule of thumb, e.g. "Best used when you have >100M training images." */
  bestUsedWhen?: string;
}

/** v2: numbered method walkthrough (2–4 steps). */
export interface DeckStepsSlide {
  type: 'steps';
  tag: string;
  heading: string;
  steps: Array<{
    title: string;
    text: string;
  }>;
}

/** v2: benchmark table with named baselines. Values are display strings copied from the paper. */
export interface DeckResultsSlide {
  type: 'results';
  tag: string;
  heading: string;
  columns: Array<{
    label: string;
    /** Direction of improvement, rendered as ↑ / ↓ and used to scale spark-bars. */
    better?: 'higher' | 'lower';
  }>;
  rows: Array<{
    method: string;
    /** Optional short role subtitle below method name (e.g. "Untuned 12B base", "Fastest baseline"). */
    sublabel?: string;
    values: string[];
    /** The paper's own method / best configuration. */
    highlight?: boolean;
    /** Short pill on the highlighted row, e.g. "4× less compute". */
    badge?: string;
  }>;
  /** Setup / dataset / hardware context, e.g. "Qwen3-8B, 8 tasks, mean of 3 seeds". */
  footnote?: string;
  /** Optional framed context callout below the table (e.g. "Why it's not reward hacking"). */
  takeawayLabel?: string;
  takeaway?: string;
  /** Where the numbers come from, e.g. "Table 2". */
  source?: string;
  sourceUrl?: string;
  differentSetup?: boolean;
  reportedBy?: 'authors' | 'independent' | 'community';
}

/** v2: one display equation with a plain-English meaning and symbol glossary. */
export interface DeckEquationSlide {
  type: 'equation';
  tag: string;
  heading: string;
  /** KaTeX-compatible LaTeX (display mode). */
  latex: string;
  meaning: string;
  symbols: Array<{
    /** KaTeX-compatible LaTeX for the symbol. */
    symbol: string;
    text: string;
  }>;
}

/** v2: closing slide, "why it matters" in 2–3 lines. */
export interface DeckOutroSlide {
  type: 'outro';
  tag: string;
  heading: string;
  points: string[];
}

export type DeckSlide =
  | DeckCoverSlide
  | DeckBulletsSlide
  | DeckCompareSlide
  | DeckVisualSlide
  | DeckCatchSlide
  | DeckStepsSlide
  | DeckResultsSlide
  | DeckEquationSlide
  | DeckOutroSlide;

export type PaperKind = 'empirical' | 'benchmark' | 'system' | 'vision' | 'survey' | 'theory';

export interface EvidenceReference {
  claim?: string;
  sourceUrl?: string;
  location?: string;
  evaluation?: string;
  units?: string;
  baseline?: string;
  setup?: string;
  differentSetup?: boolean;
  reportedBy?: 'authors' | 'independent' | 'community';
}

export interface PaperDeck {
  arxivId: string;
  generatedAt: string;
  topic: string;
  gist: string;
  /** v2: exact current arXiv title (searchable name). */
  paperTitle?: string;
  /** Paper author names preserved on the deck so rotated/archived decks never lose attribution. */
  authors?: string[];
  /** Optional organization / lab attribution when known. */
  orgName?: string;
  /** v2: vision/survey/theory decks may omit a results slide. */
  kind?: PaperKind;
  builder?: {
    code?: string;
    scope?: string;
    baseline?: string;
    catch?: string;
  };
  evidence?: EvidenceReference[];
  slides: DeckSlide[];
}

export interface DailyDecksFile {
  version: 1 | 2;
  updatedAt: string;
  decks: Record<string, PaperDeck>;
}

export type FeedItemSource = 'paper' | 'hackernews' | 'lab_blog';

export interface CatalogItemMeta {
  slideCount: number;
  hasResults: boolean;
  hasVideo: boolean;
  deckKind?: PaperKind;
  builderCode?: string;
  coverTag?: string;
  coverHeading?: string;
  metric?: {
    value: string;
    label: string;
    baseline?: string;
  };
}

export interface TrendingPaper {
  arxivId: string;
  title: string;
  abstract: string;
  aiSummary?: string;
  aiKeywords: string[];
  authors: string[];
  publishedDate: string;
  upvotes: number;
  numComments: number;
  thumbnailUrl: string;
  mediaUrls: string[];
  orgName?: string;
  orgAvatar?: string;
  githubRepo?: string;
  githubStars?: number;
  url: string;
  pdfUrl: string;
  topic: string;
  bullets: PaperBullet[];
  deck?: PaperDeck;
  /** Lightweight metadata from `/api/catalog` for archived posts whose full slides are hydrated on demand. */
  catalogMeta?: CatalogItemMeta;
  /** Content origin: defaults to 'paper' when omitted. */
  sourceKind?: FeedItemSource;
  /** Publisher / platform label, e.g. 'Hacker News', 'Show HN', 'Anthropic', 'OpenAI', 'Cloudflare'. */
  sourceName?: string;
  /** Discussion URL (e.g. HN comments thread). */
  discussionUrl?: string;
  /** Clean host domain of the linked article (e.g. 'blog.cloudflare.com'). */
  articleDomain?: string;
  /** Extracted key article takeaways for rich multi-slide tech/blog briefings. */
  highlights?: string[];
  /** Top community engineering insights from Hacker News discussion threads. */
  discussionHighlights?: Array<{ author: string; text: string }>;
}

export type TastePreset = 'balanced' | 'builder' | 'radar';

export type TasteSignalKind =
  | 'save'
  | 'open_pdf'
  | 'open_code'
  | 'compare'
  | 'deep_swipe'
  | 'upvote'
  | 'brief'
  | 'visual_swipe'
  | 'fast_skip'
  | 'swipe_pass'
  | 'must_read'
  | 'mute';

export interface TasteProfile {
  preset: TastePreset;
  topicWeights: Record<string, number>;
  keywordWeights: Record<string, number>;
  creatorWeights: Record<string, number>;
  codePreference: number;
  demoPreference: number;
  seenArxivIds: Record<string, { count: number; lastSeenAt: string }>;
  mutedArxivIds: string[];
  interactionCount: number;
  updatedAt?: string;
}

export interface ReadingProgress {
  postId: string;
  title: string;
  topic?: string;
  slideIndex: number;
  slideCount?: number;
  source: 'feed' | 'shared_link';
  updatedAt: string;
}

export interface WorkspaceState {
  papers: Paper[];
  watches: RadarWatch[];
  radarEntries: RadarEntry[];
  dismissedArxivIds: string[];
  likedArxivIds?: string[];
  followedTopics?: string[];
  readingProgress?: ReadingProgress | null;
  tasteProfile?: TasteProfile;
  collections: Collection[];
  links: CitationLink[];
  settings: AppSettings;
}

export interface WorkspaceBackup extends WorkspaceState {
  version: 1;
  exportedAt: string;
}

export type AppView = 'feed' | 'explore' | 'flow' | 'radar' | 'library' | 'graph' | 'watches';
export type LibraryDisplayMode = 'list' | 'board';
export type LibrarySortField = 'updated' | 'published' | 'priority' | 'rating' | 'title';
export type PaperDetailTab = 'overview' | 'notes' | 'citations' | 'bibtex';

export interface RadarRefreshProgress {
  running: boolean;
  currentWatchName: string;
  completed: number;
  total: number;
  errors: Array<{ watchId: string; watchName: string; message: string }>;
}

export const STATUS_LABELS: Record<ReadingStatus, string> = {
  to_read: 'To Read',
  reading: 'Reading',
  skimmed: 'Skimmed',
  done: 'Done',
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const TAKEAWAY_CATEGORY_LABELS: Record<TakeawayCategory, string> = {
  finding: 'Finding',
  method: 'Method',
  limitation: 'Limitation',
  question: 'Question',
};

export const CITATION_RELATION_LABELS: Record<CitationRelation, string> = {
  cites: 'Cites',
  extends: 'Extends',
  contrasts: 'Contrasts with',
  related: 'Related to',
};
