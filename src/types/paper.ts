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
}

export interface PaperBullet {
  kind: 'what' | 'how' | 'signal';
  label: string;
  text: string;
}

export interface DeckCoverSlide {
  type: 'cover';
  tag: string;
  heading: string;
  metric?: {
    value: string;
    label: string;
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
  }>;
}

export interface DeckCompareSlide {
  type: 'compare';
  tag: string;
  heading: string;
  before: {
    label: string;
    text: string;
  };
  after: {
    label: string;
    text: string;
  };
  takeaway?: string;
}

export interface DeckVisualSlide {
  type: 'visual';
  tag: string;
  heading: string;
  mediaUrl: string;
  mediaKind: 'image' | 'video';
  caption: string;
}

export interface DeckCatchSlide {
  type: 'catch';
  tag: string;
  heading: string;
  limitations: Array<{
    lead: string;
    text: string;
  }>;
  whyItMatters: string;
}

export type DeckSlide =
  | DeckCoverSlide
  | DeckBulletsSlide
  | DeckCompareSlide
  | DeckVisualSlide
  | DeckCatchSlide;

export interface PaperDeck {
  arxivId: string;
  generatedAt: string;
  topic: string;
  gist: string;
  builder?: {
    code?: string;
    scope?: string;
    baseline?: string;
    catch?: string;
  };
  slides: DeckSlide[];
}

export interface DailyDecksFile {
  version: 1;
  updatedAt: string;
  decks: Record<string, PaperDeck>;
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

export interface WorkspaceState {
  papers: Paper[];
  watches: RadarWatch[];
  radarEntries: RadarEntry[];
  dismissedArxivIds: string[];
  likedArxivIds?: string[];
  tasteProfile?: TasteProfile;
  collections: Collection[];
  links: CitationLink[];
  settings: AppSettings;
}

export interface WorkspaceBackup extends WorkspaceState {
  version: 1;
  exportedAt: string;
}

export type AppView = 'feed' | 'radar' | 'library' | 'graph' | 'watches';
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
