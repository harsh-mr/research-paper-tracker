import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type React from 'react';
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  Info,
  MessageSquare,
  MoreHorizontal,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  STATUS_LABELS,
  type Collection,
  type Paper,
  type RadarEntry,
  type RadarRefreshProgress,
  type RadarWatch,
  type ReadingProgress,
  type ReadingStatus,
  type TastePreset,
  type TasteProfile,
  type TasteSignalKind,
  type TrendingPaper,
} from '../types/paper';
import type { AddPaperOptions, FeedPaginationState } from '../state/useTrackerStore';
import { stabilizeAppendOrder } from '../services/feedOrderStability';
import {
  normalizeCanonicalArxivId,
  type PaperCommunityCounts,
} from '../services/votesApi';
import { isTechFeedItem } from '../services/techFeedApi';
import {
  buildPostShareUrl,
  getFallbackExternalUrlForPostId,
  pickCompleteSentence,
  trendingItemToShareablePost,
  type ShareablePost,
} from '../services/sharePost';
import { createDefaultTasteProfile } from '../data/seedData';
import {
  buildCarouselSlides,
  computeFeedSignalScore,
  computeReadTime,
  extractPaperBriefing,
  formatCleanDisplayUrl,
  getCarouselSlideLabel,
  getDeckPalette,
  getDeckStyleVars,
  getTopicSlug,
  type CarouselSlide,
  type PaperBriefing,
} from '../services/deckBuilder';
import { generateBibtexKey } from '../services/bibtex';
import { stripLatex } from '../services/paperSummary';
import { normalizeArxivId } from '../services/trendingApi';
import { topicPathForName } from '../../shared/seo';
import {
  getTopLearnedInterests,
  loadFeedRankingPolicy,
  rankForYouFeed,
  saveFeedRankingPolicy,
  type FeedRankingPolicy,
} from '../services/feedRanker';
import {
  SWIPE_BATCH_SIZE,
  SWIPE_PINNED_HEAD,
  SWIPE_RERANK_EVERY,
  SWIPE_RERANK_NOTICE_MIN_LEFT,
  buildSwipeDeck,
  loadFeedViewMode,
  loadPassedIds,
  loadSlideNavHintSeen,
  loadSwipeHintSeen,
  saveFeedViewMode,
  savePassedIds,
  saveSlideNavHintSeen,
  saveSwipeHintSeen,
  sliceSwipeBatch,
  type FeedViewMode,
  type SwipeDecision,
  type SwipeDecisionKind,
} from '../services/swipeDeck';
import { DeckResultsTable } from './DeckResultsTable';
import { EquationMath } from './EquationMath';
import { CarouselVideo, PaperSlide, type SlideSourceLink } from './PaperSlide';
import { SectionSearchBar } from './SectionSearchBar';
import { useLearnHint } from '../state/hints';
import type { SwipeSessionStats } from './SwipeDeck';
import {
  canonicalizePaperId,
  matchesParsedSearchQuery,
  parseSearchQuery,
} from '../services/searchQuery';
import { selectFeedPulse } from '../services/feedPulse';
import {
  dismissDailyPicksForDay,
  getLocalDateKey,
  isDailyPicksEnabled,
  loadDailyPicksState,
  markDailyPickCompleted,
  saveDailyPicksState,
  selectDailyPicks,
  setDailyPicksEnabled,
  type DailySelectionState,
} from '../services/dailyPicks';
import { formatVoteDisplay } from '../services/voteDisplay';
import { computeCatalogCounts, type CatalogCounts } from '../services/catalogCounts';
import { buildCorrectionIssueUrl, extractEvidenceSummary } from '../services/evidence';
import { recordReadingMetric, type ReadingMetricInputType } from '../services/readingMetrics';

// Only people who open Swipe mode download the card stack.
const SwipeDeck = lazy(() => import('./SwipeDeck').then((m) => ({ default: m.SwipeDeck })));
import {
  formatCompactStars,
  formatRelativeAge,
  formatShortDate,
  UNKNOWN_CREATOR,
} from './feedFormat';

const EMPTY_TOPICS: string[] = [];
const EMPTY_RADAR_ENTRIES: RadarEntry[] = [];
const EMPTY_DISMISSED_IDS: string[] = [];
const DEFAULT_RADAR_PROGRESS: RadarRefreshProgress = {
  running: false,
  currentWatchName: '',
  completed: 0,
  total: 0,
  errors: [],
};

function areDailyStatesEqual(
  a: DailySelectionState | null,
  b: DailySelectionState | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.dateKey !== b.dateKey || a.dismissedDateKey !== b.dismissedDateKey) return false;
  if (
    a.pickIds.length !== b.pickIds.length ||
    a.completedIds.length !== b.completedIds.length ||
    a.lastVisitIds.length !== b.lastVisitIds.length
  ) {
    return false;
  }
  for (let i = 0; i < a.pickIds.length; i++) {
    if (a.pickIds[i] !== b.pickIds[i]) return false;
  }
  for (let i = 0; i < a.completedIds.length; i++) {
    if (a.completedIds[i] !== b.completedIds[i]) return false;
  }
  for (let i = 0; i < a.lastVisitIds.length; i++) {
    if (a.lastVisitIds[i] !== b.lastVisitIds[i]) return false;
  }
  return true;
}

function formatFeedRadarSummary(counts: CatalogCounts, isOnline: boolean): string {
  switch (counts.radarState) {
    case 'scanning':
      return 'Radar scanning…';
    case 'error':
      return 'Radar sync issue';
    case 'never_scanned':
      return isOnline ? 'Not scanned yet' : 'Offline · not scanned';
    case 'empty':
      return '0 new Radar matches';
    case 'ready':
      if (counts.radarUniqueOnlyCount > 0) {
        return `${counts.radarUniqueOnlyCount} new Radar ${
          counts.radarUniqueOnlyCount === 1 ? 'match' : 'matches'
        }`;
      }
      return `${counts.radarMatchesCount} Radar ${
        counts.radarMatchesCount === 1 ? 'match' : 'matches'
      } (all in Feed)`;
  }
}

const POSITIVE_TASTE_SIGNALS = new Set<TasteSignalKind>([
  'save',
  'open_pdf',
  'open_code',
  'compare',
  'deep_swipe',
  'upvote',
  'brief',
  'visual_swipe',
  'must_read',
]);

export interface FeedViewProps {
  items: TrendingPaper[];
  loading: boolean;
  error: string;
  papers: Paper[];
  collections: Collection[];
  watches?: RadarWatch[];
  tasteProfile?: TasteProfile;
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  customArxivSet?: Set<string>;
  communityCounts?: Record<string, PaperCommunityCounts>;
  communityVotesEnabled?: boolean;
  unreadRadarCount?: number;
  radarEntriesCount?: number;
  totalPapersCount?: number;
  statusCounts?: Record<ReadingStatus, number>;
  searchQuery: string;
  focusedArxivId?: string | null;
  focusedSlideIndex?: number | null;
  resolvingFocusedPost?: boolean;
  isModalOpen: boolean;
  followedTopics?: string[];
  lastRadarRefreshAt?: string;
  radarProgress?: RadarRefreshProgress;
  isOnline?: boolean;
  desktopSearchInputRef?: React.RefObject<HTMLInputElement | null>;
  onOpenImportWithInput?: (rawInput: string) => void;
  onReadingProgress?: (progress: ReadingProgress) => void;
  radarEntries?: RadarEntry[];
  dismissedArxivIds?: string[];
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
    behavior?: { silent?: boolean },
  ) => { paper: Paper; duplicate: boolean };
  /** Quietly removes a paper saved by a swipe that the user then undid. */
  onRemoveSavedPaper?: (paperId: string) => void;
  onToggleLike: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenRadar: () => void;
  onOpenSaved?: () => void;
  onClearFocusedArxiv?: () => void;
  onSharePost?: (target: ShareablePost) => void;
  onTasteSignal?: (item: TrendingPaper, signal: TasteSignalKind) => void;
  /** Puts back an earlier taste profile (Undo of a swipe). */
  onRestoreTaste?: (profile: TasteProfile) => void;
  onMarkFeedSeen?: (arxivId: string) => void;
  onSetTastePreset?: (preset: TastePreset) => void;
  onResetTaste?: () => void;
  onUnmuteArxiv?: (arxivId: string) => void;
  feedPagination?: FeedPaginationState;
  onLoadMoreFeed?: () => void | Promise<void>;
  onEnsureArchiveMatches?: (filter: { topic?: string; q?: string }) => void | Promise<void>;
  onNotify: (message: string) => void;
}

type FeedMode = 'trending' | 'demos' | 'code' | 'latest';
type SourceFilter = 'all' | 'papers' | 'tech';
type DeeperTab = 'builder' | 'visuals' | 'source';

/**
 * Cards this many positions either side of the focused one render their full
 * stage; the rest keep only a lightweight placeholder. Mounting every card's
 * nested scroll containers, figures, demo videos, KaTeX and cover art at once
 * exhausted iOS WebKit memory ("Can't open this page" in mobile Chrome).
 */
const FEED_RENDER_WINDOW = 2;

/**
 * Scroll mode mounts cards progressively in small batches so even a 1,000+ post
 * archive keeps initial DOM size light and auto-loads older pages as you scroll.
 */
const INITIAL_SCROLL_RENDER_COUNT = 20;
const SCROLL_RENDER_STEP = 20;

const TRACK_ORDER = [
  'All',
  'Agents',
  'Systems',
  'Video & 3D',
  'Robotics',
  'Vision',
  'LLMs',
  'AI Research',
] as const;

export function FeedView({
  items,
  loading,
  error,
  papers,
  collections,
  watches = [],
  tasteProfile: propTasteProfile,
  savedArxivSet,
  likedSet,
  customArxivSet,
  communityCounts = {},
  communityVotesEnabled = false,
  unreadRadarCount = 0,
  totalPapersCount = papers.length,
  searchQuery,
  focusedArxivId,
  focusedSlideIndex,
  resolvingFocusedPost = false,
  isModalOpen,
  followedTopics = EMPTY_TOPICS,
  lastRadarRefreshAt,
  radarProgress = DEFAULT_RADAR_PROGRESS,
  isOnline = true,
  desktopSearchInputRef,
  onOpenImportWithInput,
  onReadingProgress,
  radarEntries = EMPTY_RADAR_ENTRIES,
  dismissedArxivIds = EMPTY_DISMISSED_IDS,
  onSearchChange,
  onRefresh,
  onSaveItem,
  onRemoveSavedPaper,
  onToggleLike,
  onOpenPaper,
  onOpenRadar,
  onOpenSaved,
  onClearFocusedArxiv,
  onSharePost,
  onTasteSignal,
  onRestoreTaste,
  onMarkFeedSeen,
  onSetTastePreset,
  onResetTaste,
  onUnmuteArxiv,
  feedPagination,
  onLoadMoreFeed,
  onEnsureArchiveMatches,
  onNotify,
}: FeedViewProps) {
  const [activeTrack, setActiveTrack] = useState<string>('All');
  const [feedMode, setFeedMode] = useState<FeedMode>('trending');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [scrollRenderCount, setScrollRenderCount] = useState<number>(INITIAL_SCROLL_RENDER_COUNT);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const stableOrderRef = useRef<{ scopeKey: string; ids: string[] }>({ scopeKey: '', ids: [] });
  const [rankingPolicy, setRankingPolicy] = useState<FeedRankingPolicy>(() =>
    loadFeedRankingPolicy(),
  );
  const [refreshAnchor, setRefreshAnchor] = useState<{
    arxivId: string;
    index: number;
  } | null>(null);
  const [focusedHeroExpanded, setFocusedHeroExpanded] = useState<boolean>(false);
  const [dailyPicksEnabled, setDailyPicksEnabledState] = useState<boolean>(() =>
    isDailyPicksEnabled(),
  );
  const [dailyPicksState, setDailyPicksState] = useState<DailySelectionState | null>(() =>
    loadDailyPicksState(),
  );

  const tasteProfile = useMemo(
    () => propTasteProfile ?? createDefaultTasteProfile(),
    [propTasteProfile],
  );
  const [tuneOpen, setTuneOpen] = useState<boolean>(false);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);
  const [pendingSignalCount, setPendingSignalCount] = useState<number>(0);
  const [rankingSnapshot, setRankingSnapshot] = useState<{
    tasteProfile: TasteProfile;
    savedPapers: Paper[];
    watches: RadarWatch[];
  }>(() => ({
    tasteProfile,
    savedPapers: papers,
    watches,
  }));

  // Compare two papers side-by-side
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  // Go Deeper slide-over drawer
  const [deeperArxivId, setDeeperArxivId] = useState<string | null>(null);
  const [deeperTab, setDeeperTab] = useState<DeeperTab>('builder');
  const [saveStatus, setSaveStatus] = useState<ReadingStatus>('to_read');
  const [saveCollectionId, setSaveCollectionId] = useState<string>('');
  const [saveNote, setSaveNote] = useState('');

  // Figure lightbox
  const [lightboxState, setLightboxState] = useState<{
    arxivId: string;
    visualIndex: number;
  } | null>(null);

  // Broken image URLs cleanly hidden without broken icon chrome
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const markImageBroken = useCallback((url: string) => {
    setBrokenImages((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  // Viewport detection for responsive feed behaviors
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (ev: MediaQueryListEvent) => setIsMobileViewport(ev.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Feed defaults to smooth native Scroll on both desktop and mobile (vertical Flow lives in its own tab).
  const [viewMode, setViewMode] = useState<FeedViewMode>(() => {
    const saved = loadFeedViewMode('scroll');
    return saved === 'swipe' ? 'swipe' : 'scroll';
  });
  const [mobileModesHidden, setMobileModesHidden] = useState<boolean>(false);
  const [passedIds, setPassedIds] = useState<Record<string, number>>(() => loadPassedIds());
  const [swipeDecisions, setSwipeDecisions] = useState<SwipeDecision[]>([]);
  const [restoredCard, setRestoredCard] = useState<{
    id: string;
    kind: SwipeDecisionKind;
  } | null>(null);
  const [rerankedAt, setRerankedAt] = useState<number>(0);
  /** The batch ends when this many decisions have been made (15, 30, ...). */
  const [batchEnd, setBatchEnd] = useState<number>(SWIPE_BATCH_SIZE);
  const [swipeHintSeen, setSwipeHintSeen] = useState<boolean>(() => loadSwipeHintSeen());
  const [slideNavHintSeen, setSlideNavHintSeen] = useState<boolean>(() => loadSlideNavHintSeen());
  const slideNavHintSeenRef = useRef<boolean>(slideNavHintSeen);
  slideNavHintSeenRef.current = slideNavHintSeen;
  /** After a swipe session, papers just triaged sit at the end of the scroll feed. */
  const [keepTriagedInPlace, setKeepTriagedInPlace] = useState<boolean>(false);
  const deckHeadRef = useRef<string[]>([]);
  const batchLeftRef = useRef<number>(0);
  const swipeRerankPendingRef = useRef<boolean>(false);

  // Carousel active slide index and expanded inline Brief panels per arxivId
  const [activeSlideById, setActiveSlideById] = useState<Record<string, number>>({});
  const [expandedBriefIds, setExpandedBriefIds] = useState<Set<string>>(() => new Set());

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const carouselRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const tuneContainerRef = useRef<HTMLDivElement | null>(null);
  const lastMobileScrollTopRef = useRef<number>(0);
  const activeSlideRef = useRef<Record<string, number>>({});
  activeSlideRef.current = activeSlideById;
  const keyboardScrollUntilRef = useRef<number>(0);
  const programmaticScrollUntilRef = useRef<Record<string, number>>({});

  const latestTasteRef = useRef(tasteProfile);
  latestTasteRef.current = tasteProfile;
  const latestPapersRef = useRef(papers);
  latestPapersRef.current = papers;
  const latestWatchesRef = useRef(watches);
  latestWatchesRef.current = watches;
  const hasSessionActivityRef = useRef<boolean>(false);
  const hydratedSnapshotSyncedRef = useRef<boolean>(
    tasteProfile.interactionCount > 0 ||
      Object.keys(tasteProfile.seenArxivIds).length > 0 ||
      tasteProfile.preset !== 'balanced',
  );
  const seenSessionSetRef = useRef<Set<string>>(new Set());
  const swipeSignalSentRef = useRef<
    Map<string, Set<'deep_swipe' | 'visual_swipe'>>
  >(new Map());
  const interactedSessionRef = useRef<Set<string>>(new Set());
  const fastSkipSentRef = useRef<Set<string>>(new Set());
  const dwellEnterMapRef = useRef<Map<string, number>>(new Map());
  const dwellTimerMapRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (hydratedSnapshotSyncedRef.current || hasSessionActivityRef.current) {
      return;
    }
    const hasPersistedTaste =
      tasteProfile.interactionCount > 0 ||
      Object.keys(tasteProfile.seenArxivIds).length > 0 ||
      tasteProfile.preset !== 'balanced';
    if (hasPersistedTaste) {
      hydratedSnapshotSyncedRef.current = true;
      setRankingSnapshot({
        tasteProfile: { ...tasteProfile },
        savedPapers: latestPapersRef.current,
        watches: latestWatchesRef.current,
      });
    }
  }, [tasteProfile]);

  useEffect(() => {
    if (!tuneOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        tuneContainerRef.current &&
        !tuneContainerRef.current.contains(e.target as Node)
      ) {
        setTuneOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTuneOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [tuneOpen]);

  useEffect(() => {
    if (!openCardMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.post-overflow-anchor')) {
        setOpenCardMenuId(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCardMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [openCardMenuId]);

  useEffect(() => {
    const reveal = () => setMobileModesHidden(false);
    window.addEventListener('quanta:reveal-modes', reveal);
    return () => window.removeEventListener('quanta:reveal-modes', reveal);
  }, []);

  const feedSurface: 'feed' | 'shared_link' = focusedArxivId ? 'shared_link' : 'feed';

  useEffect(() => {
    recordReadingMetric({
      event: 'discovery_entry',
      surface: feedSurface,
    });
  }, [feedSurface]);

  useEffect(() => {
    setFocusedHeroExpanded(false);
  }, [focusedArxivId]);

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) {
        map.set(p.arxivId.toLowerCase().trim(), p);
      }
    }
    return map;
  }, [papers]);

  const briefingsById = useMemo(() => {
    const map = new Map<string, PaperBriefing>();
    for (const item of items) {
      map.set(item.arxivId, extractPaperBriefing(item));
    }
    return map;
  }, [items]);

  const slidesById = useMemo(() => {
    const map = new Map<string, CarouselSlide[]>();
    for (const item of items) {
      const briefing = briefingsById.get(item.arxivId);
      if (!briefing) continue;
      const safeVisuals = briefing.visuals.filter(
        (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
      );
      map.set(item.arxivId, buildCarouselSlides({ ...briefing, visuals: safeVisuals }));
    }
    return map;
  }, [items, briefingsById, brokenImages]);

  const itemById = useMemo(() => {
    const map = new Map<string, TrendingPaper>();
    for (const item of items) {
      map.set(item.arxivId, item);
    }
    return map;
  }, [items]);

  const learnedInterests = useMemo(
    () => getTopLearnedInterests(tasteProfile, 4),
    [tasteProfile],
  );

  const parsedQuery = useMemo(() => parseSearchQuery(searchQuery), [searchQuery]);

  const itemMatchesParsedSearch = useCallback(
    (item: TrendingPaper, briefing: PaperBriefing | undefined) => {
      if (parsedQuery.inputKind === 'empty') return true;
      return matchesParsedSearchQuery(
        {
          arxivId: item.arxivId,
          fields: [
            item.title,
            item.topic,
            item.arxivId,
            item.sourceName,
            item.articleDomain,
            item.orgName,
            ...item.authors,
            ...item.aiKeywords,
            briefing?.paperTitle,
            briefing?.shortTitle,
            briefing?.hookHeadline,
            briefing?.gist,
            item.url,
            item.discussionUrl,
            item.githubRepo,
          ],
        },
        parsedQuery,
      );
    },
    [parsedQuery],
  );

  const matchedUnfilteredItem = useMemo(() => {
    if (!parsedQuery.canonicalPaperId) return null;
    const target = parsedQuery.canonicalPaperId;
    return items.find((it) => canonicalizePaperId(it.arxivId) === target) ?? null;
  }, [items, parsedQuery.canonicalPaperId]);

  const isMatchedItemMuted = useMemo(() => {
    if (!matchedUnfilteredItem) return false;
    const canon = canonicalizePaperId(matchedUnfilteredItem.arxivId);
    return tasteProfile.mutedArxivIds.some((id) => canonicalizePaperId(id) === canon);
  }, [matchedUnfilteredItem, tasteProfile.mutedArxivIds]);

  const fireSignal = useCallback(
    (item: TrendingPaper, signal: TasteSignalKind) => {
      hasSessionActivityRef.current = true;
      if (signal !== 'fast_skip' && signal !== 'mute') {
        interactedSessionRef.current.add(item.arxivId);
      }
      onTasteSignal?.(item, signal);
      if (POSITIVE_TASTE_SIGNALS.has(signal)) {
        setPendingSignalCount((c) => c + 1);
      }
    },
    [onTasteSignal],
  );

  const saveItemAndTrack = useCallback(
    (
      item: TrendingPaper,
      options?: AddPaperOptions,
      behavior?: { silent?: boolean },
    ) => {
      hasSessionActivityRef.current = true;
      const res = onSaveItem(item, options, behavior);
      if (!res.duplicate) {
        recordReadingMetric(
          { event: 'save_success', surface: feedSurface },
          { dedupeKey: item.arxivId },
        );
      }
      return res;
    },
    [onSaveItem, feedSurface],
  );

  const emitReadingProgress = useCallback(
    (item: TrendingPaper, slideIdx: number, slidesLen?: number) => {
      if (!onReadingProgress) return;
      const slides = slidesById.get(item.arxivId);
      const count = Math.max(1, slidesLen ?? slides?.length ?? 1);
      const clampedSlide = Math.max(0, Math.min(Math.floor(slideIdx), count - 1));
      const briefing = briefingsById.get(item.arxivId);
      const displayTitle = briefing?.paperTitle || stripLatex(item.title);
      onReadingProgress({
        postId: item.arxivId,
        title: displayTitle,
        topic: item.topic,
        slideIndex: clampedSlide,
        slideCount: count,
        source: focusedArxivId ? 'shared_link' : 'feed',
        updatedAt: new Date().toISOString(),
      });
    },
    [onReadingProgress, slidesById, briefingsById, focusedArxivId],
  );

  const learnHint = useLearnHint();

  const dismissSlideNavHint = useCallback(() => {
    // Any move past slide 1, in any view, means the person has found the slides.
    learnHint('cards-slide-swipe');
    if (slideNavHintSeenRef.current) return;
    slideNavHintSeenRef.current = true;
    setSlideNavHintSeen(true);
    saveSlideNavHintSeen();
  }, [learnHint]);

  const checkSlideSignals = useCallback(
    (item: TrendingPaper, slideIdx: number, slides: CarouselSlide[]) => {
      if (slideIdx <= 0) return;
      dismissSlideNavHint();
      interactedSessionRef.current.add(item.arxivId);
      let sent = swipeSignalSentRef.current.get(item.arxivId);
      if (!sent) {
        sent = new Set();
        swipeSignalSentRef.current.set(item.arxivId, sent);
      }
      const active = slides[slideIdx];
      if (active?.kind === 'visual' && !sent.has('visual_swipe')) {
        sent.add('visual_swipe');
        fireSignal(item, 'visual_swipe');
      }
      const deepThreshold = slides.length >= 3 ? 2 : 1;
      if (slideIdx >= deepThreshold && !sent.has('deep_swipe')) {
        sent.add('deep_swipe');
        fireSignal(item, 'deep_swipe');
      }
    },
    [fireSignal, dismissSlideNavHint],
  );

  const visibleItemsRef = useRef<TrendingPaper[]>([]);
  const focusedIndexRef = useRef<number>(0);
  focusedIndexRef.current = focusedIndex;

  const refreshForYouSnapshot = useCallback(() => {
    const curList = visibleItemsRef.current;
    const curIdx = focusedIndexRef.current;
    const curItem = !focusedArxivId && viewMode !== 'swipe' ? curList[curIdx] : undefined;
    if (curItem) {
      setRefreshAnchor({ arxivId: curItem.arxivId, index: curIdx });
    }
    setRankingSnapshot({
      tasteProfile: { ...latestTasteRef.current },
      savedPapers: latestPapersRef.current,
      watches: latestWatchesRef.current,
    });
    setPendingSignalCount(0);
  }, [focusedArxivId, viewMode]);

  const handleRefreshClick = useCallback(() => {
    refreshForYouSnapshot();
    onRefresh();
  }, [refreshForYouSnapshot, onRefresh]);

  const handlePresetChange = useCallback(
    (preset: TastePreset) => {
      setRefreshAnchor(null);
      setRankingSnapshot({
        tasteProfile: { ...latestTasteRef.current, preset },
        savedPapers: latestPapersRef.current,
        watches: latestWatchesRef.current,
      });
      setPendingSignalCount(0);
      onSetTastePreset?.(preset);
    },
    [onSetTastePreset],
  );

  const handleResetTasteClick = useCallback(() => {
    seenSessionSetRef.current.clear();
    swipeSignalSentRef.current.clear();
    interactedSessionRef.current.clear();
    fastSkipSentRef.current.clear();
    setRefreshAnchor(null);
    setRankingSnapshot({
      tasteProfile: createDefaultTasteProfile(),
      savedPapers: latestPapersRef.current,
      watches: latestWatchesRef.current,
    });
    setPendingSignalCount(0);
    onResetTaste?.();
    onNotify('Reset personalization taste profile');
  }, [onResetTaste, onNotify]);

  const handleRestoreMuted = useCallback(() => {
    for (const id of tasteProfile.mutedArxivIds) {
      onUnmuteArxiv?.(id);
    }
    setRankingSnapshot({
      tasteProfile: {
        ...latestTasteRef.current,
        mutedArxivIds: [],
      },
      savedPapers: latestPapersRef.current,
      watches: latestWatchesRef.current,
    });
    onNotify('Restored hidden papers');
  }, [tasteProfile.mutedArxivIds, onUnmuteArxiv, onNotify]);

  useEffect(() => {
    setRefreshAnchor(null);
  }, [activeTrack, sourceFilter, feedMode, searchQuery, focusedArxivId]);

  // Topic counts across items (scoped to active sourceFilter so topic pills stay accurate)
  const trackCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const item of items) {
      const itemIsTech = isTechFeedItem(item);
      if (sourceFilter === 'papers' && itemIsTech) continue;
      if (sourceFilter === 'tech' && !itemIsTech) continue;
      total += 1;
      counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
    }
    counts.set('All', total);
    return counts;
  }, [items, sourceFilter]);

  const visibleTracks = useMemo(
    () =>
      TRACK_ORDER.filter(
        (t) => t === 'All' || (trackCounts.get(t) ?? 0) > 0,
      ),
    [trackCounts],
  );

  // If the selected topic has no items under the newly chosen source filter, fall back to All
  useEffect(() => {
    if (activeTrack !== 'All' && (trackCounts.get(activeTrack) ?? 0) === 0) {
      setActiveTrack('All');
    }
  }, [activeTrack, trackCounts]);

  const mutedKey = tasteProfile.mutedArxivIds.join(',');

  const { visibleItems: rankedVisibleItems, reasonById } = useMemo(() => {
    const reasons = new Map<string, string>();
    const liveMutedSet = new Set(
      mutedKey
        .split(',')
        .map((id) => canonicalizePaperId(id))
        .filter(Boolean),
    );

    if (focusedArxivId) {
      // Same matching as the server (shared/seo.ts): `arXiv:` prefix and `v2` suffix are ignored.
      const focusKey = normalizeArxivId(focusedArxivId);
      const target = items.filter((i) => normalizeArxivId(i.arxivId) === focusKey);
      return { visibleItems: target, reasonById: reasons };
    }

    const matchesTrackAndSearch = (item: TrendingPaper) => {
      const itemIsTech = isTechFeedItem(item);
      if (sourceFilter === 'papers' && itemIsTech) return false;
      if (sourceFilter === 'tech' && !itemIsTech) return false;
      if (activeTrack !== 'All' && item.topic !== activeTrack) return false;
      const briefing = briefingsById.get(item.arxivId);
      if (feedMode === 'demos' && (!briefing || briefing.visuals.length === 0)) {
        return false;
      }
      if (feedMode === 'code' && !item.githubRepo) {
        return false;
      }
      return itemMatchesParsedSearch(item, briefing);
    };

    const isCustomItem = (it: TrendingPaper) =>
      Boolean(customArxivSet?.has(it.arxivId.toLowerCase().trim()));

    const partitionCuratedFirst = (arr: TrendingPaper[]) => {
      const custom: TrendingPaper[] = [];
      const curated: TrendingPaper[] = [];
      const labBlogs: TrendingPaper[] = [];
      const hnStories: TrendingPaper[] = [];
      const rest: TrendingPaper[] = [];
      for (const item of arr) {
        if (isCustomItem(item)) {
          custom.push(item);
          reasons.set(item.arxivId, 'Added by you');
        } else if (item.sourceKind === 'lab_blog') {
          labBlogs.push(item);
        } else if (item.sourceKind === 'hackernews') {
          hnStories.push(item);
        } else if (briefingsById.get(item.arxivId)?.isCurated) {
          curated.push(item);
        } else {
          rest.push(item);
        }
      }

      // Sort lab blogs newest-first (curated v2 decks first)
      labBlogs.sort(
        (a, b) =>
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.publishedDate.localeCompare(a.publishedDate) ||
          (b.mediaUrls.length > 0 ? 1 : 0) - (a.mediaUrls.length > 0 ? 1 : 0),
      );

      // Sort HN items with curated v2 decks first, then by points / recency
      hnStories.sort(
        (a, b) =>
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate),
      );

      // Interleave Official AI Lab Blogs & Hacker News 1:1 so neither drowns the other
      const tech: TrendingPaper[] = [];
      let lIdx = 0;
      let hIdx = 0;
      while (lIdx < labBlogs.length || hIdx < hnStories.length) {
        if (hIdx < hnStories.length) tech.push(hnStories[hIdx++]);
        if (lIdx < labBlogs.length) tech.push(labBlogs[lIdx++]);
      }

      if (sourceFilter === 'tech') {
        return [...custom, ...tech];
      }
      if (sourceFilter === 'papers' || tech.length === 0) {
        return [...custom, ...curated, ...rest];
      }

      // Unified "All" mode: interleave 1 high-signal Tech/HN/Lab card after every 2 papers
      const papersStream = [...curated, ...rest];
      const blended: TrendingPaper[] = [];
      let pIdx = 0;
      let tIdx = 0;
      while (pIdx < papersStream.length || tIdx < tech.length) {
        for (let k = 0; k < 2 && pIdx < papersStream.length; k++) {
          blended.push(papersStream[pIdx++]);
        }
        if (tIdx < tech.length) {
          blended.push(tech[tIdx++]);
        }
      }
      return [...custom, ...blended];
    };

    if (feedMode === 'trending') {
      const ranked = rankForYouFeed({
        items,
        briefingsById,
        tasteProfile: rankingSnapshot.tasteProfile,
        savedPapers: rankingSnapshot.savedPapers,
        watches: rankingSnapshot.watches,
        sessionSeenSnapshot: rankingSnapshot.tasteProfile.seenArxivIds,
        followedTopics,
        policy: rankingPolicy,
      });
      const filtered: TrendingPaper[] = [];
      for (const entry of ranked) {
        if (liveMutedSet.has(canonicalizePaperId(entry.item.arxivId))) continue;
        if (!matchesTrackAndSearch(entry.item)) continue;
        filtered.push(entry.item);
        if (isCustomItem(entry.item)) {
          reasons.set(entry.item.arxivId, 'Added by you');
        } else if (entry.reason) {
          reasons.set(entry.item.arxivId, entry.reason);
        }
      }
      if (rankingPolicy === 'balanced_v2') {
        const custom: TrendingPaper[] = [];
        const rest: TrendingPaper[] = [];
        for (const item of filtered) {
          if (isCustomItem(item)) custom.push(item);
          else rest.push(item);
        }
        return { visibleItems: [...custom, ...rest], reasonById: reasons };
      }
      return { visibleItems: partitionCuratedFirst(filtered), reasonById: reasons };
    }

    const list = items.filter(
      (item) =>
        !liveMutedSet.has(canonicalizePaperId(item.arxivId)) &&
        matchesTrackAndSearch(item),
    );

    if (feedMode === 'latest') {
      const sorted = [...list].sort(
        (a, b) => b.publishedDate.localeCompare(a.publishedDate) || b.upvotes - a.upvotes,
      );
      return { visibleItems: partitionCuratedFirst(sorted), reasonById: reasons };
    }

    const sorted = [...list].sort((a, b) => {
      const aBrief = briefingsById.get(a.arxivId)!;
      const bBrief = briefingsById.get(b.arxivId)!;
      return (
        computeFeedSignalScore(b, bBrief) - computeFeedSignalScore(a, aBrief) ||
        b.upvotes - a.upvotes ||
        b.publishedDate.localeCompare(a.publishedDate)
      );
    });
    return { visibleItems: partitionCuratedFirst(sorted), reasonById: reasons };
  }, [
    items,
    briefingsById,
    rankingSnapshot,
    mutedKey,
    activeTrack,
    feedMode,
    sourceFilter,
    itemMatchesParsedSearch,
    focusedArxivId,
    customArxivSet,
    followedTopics,
    rankingPolicy,
  ]);

  // Coming back to Scroll or Inshorts after swiping: what you just triaged moves to the end.
  const triagedKey =
    viewMode !== 'swipe' && !keepTriagedInPlace && !focusedArxivId
      ? swipeDecisions.map((d) => d.arxivId).join(',')
      : '';
  const scrollScopeKey = `${feedMode}|${sourceFilter}|${activeTrack}|${searchQuery}|${focusedArxivId ?? ''}|${triagedKey}|${rankingPolicy}|${rerankedAt}`;
  const userScrolledBeyondTopRef = useRef<boolean>(false);
  if (scrollRenderCount > INITIAL_SCROLL_RENDER_COUNT || focusedIndex > 1) {
    userScrolledBeyondTopRef.current = true;
  }

  const visibleItems = useMemo(() => {
    let base = rankedVisibleItems;
    if (triagedKey) {
      const triaged = new Set(triagedKey.split(','));
      const fresh: TrendingPaper[] = [];
      const later: TrendingPaper[] = [];
      for (const item of rankedVisibleItems) {
        (triaged.has(item.arxivId) ? later : fresh).push(item);
      }
      if (later.length > 0) {
        base = [...fresh, ...later];
      }
    }
    if (refreshAnchor && !focusedArxivId && viewMode !== 'swipe' && base.length > 1) {
      const anchorIdx = base.findIndex((item) => item.arxivId === refreshAnchor.arxivId);
      if (anchorIdx >= 0) {
        const targetIdx = Math.max(0, Math.min(refreshAnchor.index, base.length - 1));
        if (anchorIdx !== targetIdx) {
          const next = [...base];
          const [anchored] = next.splice(anchorIdx, 1);
          next.splice(targetIdx, 0, anchored);
          base = next;
        }
      }
    }

    // When paginating older archive pages while already scrolled down, lock previously ordered
    // items in place, pin newly user-imported cards to top, and append archive pages below.
    const prevOrder = stableOrderRef.current;
    if (
      !focusedArxivId &&
      viewMode !== 'swipe' &&
      userScrolledBeyondTopRef.current &&
      prevOrder.scopeKey === scrollScopeKey &&
      prevOrder.ids.length > 0
    ) {
      const stabilized = stabilizeAppendOrder(
        prevOrder.ids,
        base,
        (it) => it.arxivId,
        (it) => Boolean(customArxivSet?.has(it.arxivId.toLowerCase().trim())),
      );
      base = stabilized.items;
      stableOrderRef.current = { scopeKey: scrollScopeKey, ids: stabilized.ids };
    } else {
      stableOrderRef.current = { scopeKey: scrollScopeKey, ids: base.map((it) => it.arxivId) };
    }
    return base;
  }, [
    rankedVisibleItems,
    triagedKey,
    refreshAnchor,
    focusedArxivId,
    viewMode,
    scrollScopeKey,
    customArxivSet,
  ]);
  visibleItemsRef.current = visibleItems;
  const demotedCount = triagedKey ? swipeDecisions.length : 0;

  // Reset progressive render window when the user changes feed tab, topic, or search query
  useEffect(() => {
    userScrolledBeyondTopRef.current = false;
    setScrollRenderCount(INITIAL_SCROLL_RENDER_COUNT);
  }, [feedMode, sourceFilter, activeTrack, searchQuery, focusedArxivId]);

  // Expand render window automatically if keyboard navigation or focus targets a deeper item
  useEffect(() => {
    if (focusedIndex + 4 > scrollRenderCount && scrollRenderCount < visibleItems.length) {
      setScrollRenderCount((prev) =>
        Math.min(visibleItems.length, Math.max(prev + SCROLL_RENDER_STEP, focusedIndex + 6)),
      );
    }
  }, [focusedIndex, scrollRenderCount, visibleItems.length]);

  const renderedScrollItems = useMemo(
    () => (focusedArxivId ? visibleItems : visibleItems.slice(0, scrollRenderCount)),
    [visibleItems, focusedArxivId, scrollRenderCount],
  );

  const hasMoreLocalScroll = !focusedArxivId && scrollRenderCount < visibleItems.length;
  const hasMoreBackendForScope = Boolean(
    !focusedArxivId &&
      feedPagination &&
      ((sourceFilter === 'papers' && feedPagination.hasMorePapers) ||
        (sourceFilter === 'tech' && feedPagination.hasMoreTech) ||
        (sourceFilter === 'all' && feedPagination.hasMore)),
  );
  const hasMoreScrollItems = hasMoreLocalScroll || hasMoreBackendForScope;

  const handleLoadMoreScroll = useCallback(() => {
    if (scrollRenderCount < visibleItems.length) {
      const nextCount = Math.min(visibleItems.length, scrollRenderCount + SCROLL_RENDER_STEP);
      setScrollRenderCount(nextCount);
      if (
        nextCount + SCROLL_RENDER_STEP >= visibleItems.length &&
        hasMoreBackendForScope &&
        !feedPagination?.loadingMore
      ) {
        onLoadMoreFeed?.();
      }
      return;
    }
    if (hasMoreBackendForScope && !feedPagination?.loadingMore) {
      onLoadMoreFeed?.();
    }
  }, [
    scrollRenderCount,
    visibleItems.length,
    hasMoreBackendForScope,
    feedPagination?.loadingMore,
    onLoadMoreFeed,
  ]);

  // Infinite scroll sentinel: reveals the next local batch and prefetches the next backend page
  useEffect(() => {
    if (
      focusedArxivId ||
      viewMode === 'swipe' ||
      !hasMoreScrollItems ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          handleLoadMoreScroll();
        }
      },
      { rootMargin: '900px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    focusedArxivId,
    viewMode,
    hasMoreScrollItems,
    handleLoadMoreScroll,
    renderedScrollItems.length,
    visibleItems.length,
    feedPagination?.loadingMore,
  ]);

  // Pull matching older briefings from the backend archive when filtering by topic or search
  useEffect(() => {
    if (!onEnsureArchiveMatches || !feedPagination?.hasMore) return;
    const cleanQ = searchQuery.trim();
    const cleanTopic = activeTrack !== 'All' ? activeTrack : undefined;
    if (!cleanTopic && cleanQ.length < 2) return;
    const delay = cleanQ.length >= 2 ? 250 : 0;
    const timer = window.setTimeout(() => {
      onEnsureArchiveMatches({ topic: cleanTopic, q: cleanQ || undefined });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeTrack, searchQuery, feedPagination?.hasMore, onEnsureArchiveMatches]);

  useEffect(() => {
    if (refreshAnchor && !focusedArxivId && viewMode !== 'swipe') {
      const anchorIdx = visibleItems.findIndex(
        (item) => item.arxivId === refreshAnchor.arxivId,
      );
      if (anchorIdx >= 0) {
        setFocusedIndex(anchorIdx);
        return;
      }
    }
    setFocusedIndex((idx) =>
      visibleItems.length === 0 ? 0 : Math.min(idx, visibleItems.length - 1),
    );
  }, [visibleItems, refreshAnchor, focusedArxivId, viewMode]);

  const eligiblePulseItems = useMemo(() => {
    const liveMutedSet = new Set(
      mutedKey
        .split(',')
        .map((id) => canonicalizePaperId(id))
        .filter(Boolean),
    );
    return items.filter((item) => {
      if (liveMutedSet.has(canonicalizePaperId(item.arxivId))) return false;
      const itemIsTech = isTechFeedItem(item);
      if (sourceFilter === 'papers' && itemIsTech) return false;
      if (sourceFilter === 'tech' && !itemIsTech) return false;
      if (activeTrack !== 'All' && item.topic !== activeTrack) return false;
      return itemMatchesParsedSearch(item, briefingsById.get(item.arxivId));
    });
  }, [items, mutedKey, sourceFilter, activeTrack, itemMatchesParsedSearch, briefingsById]);

  const pulseResult = useMemo(
    () => selectFeedPulse(eligiblePulseItems, { windowHours: 24, limit: 5 }),
    [eligiblePulseItems],
  );

  const catalogCounts = useMemo(
    () =>
      computeCatalogCounts({
        items,
        visibleFeedCount: visibleItems.length,
        radarEntries,
        dismissedArxivIds,
        savedArxivSet,
        radarProgress,
        lastRadarRefreshAt,
        isOnline,
      }),
    [
      items,
      visibleItems.length,
      radarEntries,
      dismissedArxivIds,
      savedArxivSet,
      radarProgress,
      lastRadarRefreshAt,
      isOnline,
    ],
  );

  const archiveDeckTotal = Math.max(
    catalogCounts.fullDeckCount,
    (feedPagination?.totalPaperDecks ?? 0) + (feedPagination?.totalTechDecks ?? 0),
  );
  const archiveCatalogTotal = Math.max(
    catalogCounts.totalFeedItems,
    archiveDeckTotal + catalogCounts.otherStoriesCount,
  );
  const remainingArchiveDecks = Math.max(0, archiveDeckTotal - catalogCounts.fullDeckCount);
  const remainingLocalScroll = Math.max(0, visibleItems.length - renderedScrollItems.length);
  const isUnfilteredAllFeed =
    activeTrack === 'All' &&
    sourceFilter === 'all' &&
    feedMode !== 'code' &&
    feedMode !== 'demos' &&
    searchQuery.trim().length === 0;
  const remainingScrollDisplay = isUnfilteredAllFeed
    ? remainingLocalScroll + remainingArchiveDecks
    : remainingLocalScroll;

  const dailyPicksResult = useMemo(() => {
    if (focusedArxivId || !dailyPicksEnabled) return null;
    return selectDailyPicks({
      items,
      briefingsById,
      followedTopics,
      mutedArxivIds: tasteProfile.mutedArxivIds,
      savedArxivSet,
      previousState: dailyPicksState,
    });
  }, [
    focusedArxivId,
    dailyPicksEnabled,
    items,
    briefingsById,
    followedTopics,
    tasteProfile.mutedArxivIds,
    savedArxivSet,
    dailyPicksState,
  ]);

  useEffect(() => {
    if (!dailyPicksResult || items.length === 0) return;
    if (dailyPicksResult.state.pickIds.length === 0 && !dailyPicksResult.isDismissed) {
      return;
    }
    if (!areDailyStatesEqual(dailyPicksState, dailyPicksResult.state)) {
      saveDailyPicksState(dailyPicksResult.state);
      setDailyPicksState(dailyPicksResult.state);
    }
  }, [dailyPicksResult, dailyPicksState, items.length]);

  const handleToggleDailyPickComplete = useCallback(
    (arxivId: string) => {
      const base = dailyPicksResult?.state ?? dailyPicksState ?? {
        dateKey: getLocalDateKey(),
        pickIds: [],
        completedIds: [],
        lastVisitIds: [],
      };
      const canon = canonicalizePaperId(arxivId);
      const alreadyDone = base.completedIds.some((id) => canonicalizePaperId(id) === canon);
      const next = alreadyDone
        ? {
            ...base,
            completedIds: base.completedIds.filter((id) => canonicalizePaperId(id) !== canon),
          }
        : markDailyPickCompleted(base, arxivId);
      saveDailyPicksState(next);
      setDailyPicksState(next);
    },
    [dailyPicksResult, dailyPicksState],
  );

  const handleDismissDailyPicks = useCallback(() => {
    const base = dailyPicksResult?.state ?? dailyPicksState ?? {
      dateKey: getLocalDateKey(),
      pickIds: [],
      completedIds: [],
      lastVisitIds: [],
    };
    const next = dismissDailyPicksForDay(base, dailyPicksResult?.dateKey ?? base.dateKey);
    saveDailyPicksState(next);
    setDailyPicksState(next);
  }, [dailyPicksResult, dailyPicksState]);

  const lastNoResultsKeyRef = useRef<string>('');
  useEffect(() => {
    if (
      focusedArxivId ||
      loading ||
      items.length === 0 ||
      visibleItems.length > 0 ||
      parsedQuery.inputKind === 'empty'
    ) {
      if (visibleItems.length > 0 || parsedQuery.inputKind === 'empty') {
        lastNoResultsKeyRef.current = '';
      }
      return;
    }
    const key = `${parsedQuery.lower}|${parsedQuery.inputKind}|${activeTrack}|${sourceFilter}|${feedMode}`;
    if (lastNoResultsKeyRef.current === key) return;
    const timer = window.setTimeout(() => {
      if (lastNoResultsKeyRef.current === key) return;
      lastNoResultsKeyRef.current = key;
      recordReadingMetric({
        event: 'no_results',
        surface: 'feed',
        inputType: parsedQuery.inputKind as ReadingMetricInputType,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    focusedArxivId,
    loading,
    items.length,
    visibleItems.length,
    parsedQuery.inputKind,
    parsedQuery.lower,
    activeTrack,
    sourceFilter,
    feedMode,
  ]);

  const focusedItem = focusedArxivId ? visibleItems[0] ?? null : null;
  const relatedFocusedItems = useMemo(() => {
    if (!focusedItem) return [];
    const focusCanon = canonicalizePaperId(focusedItem.arxivId);
    const mutedCanonSet = new Set(
      mutedKey
        .split(',')
        .map((id) => canonicalizePaperId(id))
        .filter(Boolean),
    );
    return items
      .filter((candidate) => {
        const canon = canonicalizePaperId(candidate.arxivId);
        if (!canon || canon === focusCanon) return false;
        if (mutedCanonSet.has(canon)) return false;
        return candidate.topic === focusedItem.topic;
      })
      .sort(
        (a, b) =>
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate),
      )
      .slice(0, 3);
  }, [focusedItem, items, mutedKey]);

  // A shared paper link (?paper=<id> or #feed/<id>) always opens as a normal post; vertical Flow lives in its own tab.
  const effectiveViewMode: FeedViewMode =
    focusedArxivId || viewMode === 'snap' ? 'scroll' : viewMode;

  // Auto-hide the mobile mode tabs on downward scroll
  useEffect(() => {
    setMobileModesHidden(false);
    lastMobileScrollTopRef.current = 0;
  }, [effectiveViewMode, feedMode, activeTrack, sourceFilter, isMobileViewport]);

  useEffect(() => {
    if (effectiveViewMode === 'swipe') {
      if (typeof window !== 'undefined' && window.scrollY > 0 && typeof window.scrollTo === 'function') {
        window.scrollTo(0, 0);
      }
    }
  }, [effectiveViewMode, feedMode, activeTrack, sourceFilter]);

  useEffect(() => {
    if (tuneOpen) {
      setMobileModesHidden(false);
    }
  }, [tuneOpen]);

  useEffect(() => {
    if (!isMobileViewport || effectiveViewMode !== 'scroll') return;

    const handleScrollPosition = (top: number) => {
      if (tuneOpen) return;
      const delta = top - lastMobileScrollTopRef.current;
      if (top <= 18) {
        setMobileModesHidden(false);
      } else if (delta > 10 && top > 44) {
        setMobileModesHidden(true);
      } else if (delta < -10) {
        setMobileModesHidden(false);
      }
      lastMobileScrollTopRef.current = top;
    };

    const onWindowScroll = () => handleScrollPosition(window.scrollY || 0);
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    return () => window.removeEventListener('scroll', onWindowScroll);
  }, [isMobileViewport, effectiveViewMode, tuneOpen]);

  const itemByIdRef = useRef(itemById);
  itemByIdRef.current = itemById;
  const onMarkFeedSeenRef = useRef(onMarkFeedSeen);
  onMarkFeedSeenRef.current = onMarkFeedSeen;
  const fireSignalRef = useRef(fireSignal);
  fireSignalRef.current = fireSignal;

  // Lightweight scroll-spy + 2s seen / <1.2s fast-skip dwell tracker
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || visibleItems.length === 0) return;

    const indexById = new Map<string, number>();
    visibleItems.forEach((item, idx) => {
      indexById.set(item.arxivId, idx);
    });

    const observer = new IntersectionObserver(
      (entries) => {
        const now = Date.now();
        let bestIdx = -1;
        let bestRatio = -1;

        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.arxivId;
          if (!id) continue;

          if (entry.isIntersecting) {
            if (!dwellEnterMapRef.current.has(id)) {
              dwellEnterMapRef.current.set(id, now);
              if (!seenSessionSetRef.current.has(id)) {
                const timerId = window.setTimeout(() => {
                  dwellTimerMapRef.current.delete(id);
                  if (
                    dwellEnterMapRef.current.has(id) &&
                    !seenSessionSetRef.current.has(id)
                  ) {
                    seenSessionSetRef.current.add(id);
                    hasSessionActivityRef.current = true;
                    onMarkFeedSeenRef.current?.(id);
                  }
                }, 2000);
                dwellTimerMapRef.current.set(id, timerId);
              }
            }

            if (now >= keyboardScrollUntilRef.current) {
              const idx = indexById.get(id);
              if (idx !== undefined && entry.intersectionRatio > bestRatio) {
                bestRatio = entry.intersectionRatio;
                bestIdx = idx;
              }
            }
          } else if (dwellEnterMapRef.current.has(id)) {
            const enteredAt = dwellEnterMapRef.current.get(id)!;
            dwellEnterMapRef.current.delete(id);
            const timerId = dwellTimerMapRef.current.get(id);
            if (timerId !== undefined) {
              window.clearTimeout(timerId);
              dwellTimerMapRef.current.delete(id);
            }
            const elapsed = now - enteredAt;
            if (elapsed >= 2000) {
              if (!seenSessionSetRef.current.has(id)) {
                seenSessionSetRef.current.add(id);
                hasSessionActivityRef.current = true;
                onMarkFeedSeenRef.current?.(id);
              }
            } else if (
              elapsed > 180 &&
              elapsed < 1200 &&
              !interactedSessionRef.current.has(id) &&
              !fastSkipSentRef.current.has(id)
            ) {
              const targetItem = itemByIdRef.current.get(id);
              if (targetItem) {
                fastSkipSentRef.current.add(id);
                fireSignalRef.current(targetItem, 'fast_skip');
              }
            }
          }
        }

        if (bestIdx >= 0 && now >= keyboardScrollUntilRef.current && focusedIndexRef.current !== bestIdx) {
          setRefreshAnchor((anchor) => (anchor && anchor.index === bestIdx ? anchor : null));
          setFocusedIndex(bestIdx);
        }
      },
      {
        rootMargin: '-28% 0px -48% 0px',
        threshold: 0.1,
      },
    );

    for (const item of renderedScrollItems) {
      const el = cardRefs.current.get(item.arxivId);
      if (el) observer.observe(el);
    }

    return () => {
      observer.disconnect();
      for (const timerId of dwellTimerMapRef.current.values()) {
        window.clearTimeout(timerId);
      }
      dwellTimerMapRef.current.clear();
      dwellEnterMapRef.current.clear();
    };
  }, [renderedScrollItems, effectiveViewMode]);

  // ── Swipe triage: decisions are explicit taste signals on the same ranked list ──
  const swipeExcluded = useMemo(() => {
    const excluded = new Set<string>(Object.keys(passedIds));
    for (const d of swipeDecisions) excluded.add(d.arxivId);
    for (const item of visibleItems) {
      const key = item.arxivId.toLowerCase().trim();
      if (savedArxivSet.has(key) || savedPaperByArxiv.has(key)) excluded.add(item.arxivId);
    }
    return excluded;
  }, [passedIds, swipeDecisions, visibleItems, savedArxivSet, savedPaperByArxiv]);

  const swipeDeckIds = useMemo(
    () =>
      buildSwipeDeck({
        orderedIds: visibleItems.map((i) => i.arxivId),
        excluded: swipeExcluded,
        pinnedHead: deckHeadRef.current,
        restoredId: restoredCard?.id ?? null,
      }),
    [visibleItems, swipeExcluded, restoredCard],
  );

  useEffect(() => {
    deckHeadRef.current = swipeDeckIds.slice(0, SWIPE_PINNED_HEAD);
  }, [swipeDeckIds]);

  const swipeDeckAll = useMemo(
    () =>
      swipeDeckIds
        .map((id) => itemById.get(id))
        .filter((i): i is TrendingPaper => Boolean(i)),
    [swipeDeckIds, itemById],
  );
  const swipeDeckItems = useMemo(
    () => sliceSwipeBatch(swipeDeckAll, swipeDecisions.length, batchEnd),
    [swipeDeckAll, swipeDecisions.length, batchEnd],
  );
  const swipeMoreAvailable = swipeDeckAll.length - swipeDeckItems.length;
  batchLeftRef.current = swipeDeckItems.length;

  // Prefetch next backend page in Swipe mode before the unswiped stack runs dry
  useEffect(() => {
    if (
      effectiveViewMode === 'swipe' &&
      hasMoreBackendForScope &&
      !feedPagination?.loadingMore &&
      swipeDeckAll.length < SWIPE_BATCH_SIZE + 6
    ) {
      onLoadMoreFeed?.();
    }
  }, [
    effectiveViewMode,
    hasMoreBackendForScope,
    feedPagination?.loadingMore,
    swipeDeckAll.length,
    onLoadMoreFeed,
  ]);

  const swipeStats = useMemo<SwipeSessionStats>(() => {
    const stats: SwipeSessionStats = { save: 0, must_read: 0, pass: 0 };
    for (const d of swipeDecisions) stats[d.kind] += 1;
    return stats;
  }, [swipeDecisions]);

  // Re-rank the rest of the stack once the store has applied the latest swipe signals.
  useEffect(() => {
    if (!swipeRerankPendingRef.current) return;
    swipeRerankPendingRef.current = false;
    refreshForYouSnapshot();
    if (batchLeftRef.current >= SWIPE_RERANK_NOTICE_MIN_LEFT) setRerankedAt(Date.now());
  }, [tasteProfile, refreshForYouSnapshot]);

  const handleSwipeDecision = useCallback(
    (item: TrendingPaper, kind: SwipeDecisionKind) => {
      const decision: SwipeDecision = {
        arxivId: item.arxivId,
        kind,
        tasteBefore: latestTasteRef.current,
        at: Date.now(),
      };

      if (kind === 'pass') {
        fireSignal(item, 'swipe_pass');
        setPassedIds((prev) => {
          const next = { ...prev, [item.arxivId]: Date.now() };
          savePassedIds(next);
          return next;
        });
      } else {
        fireSignal(item, kind === 'must_read' ? 'must_read' : 'save');
        const existing = savedPaperByArxiv.get(item.arxivId.toLowerCase().trim());
        if (!existing) {
          const { paper, duplicate } = saveItemAndTrack(
            item,
            kind === 'must_read' ? { priority: 'high' } : undefined,
            { silent: true },
          );
          if (!duplicate) decision.createdPaperId = paper.id;
        }
      }

      if (!seenSessionSetRef.current.has(item.arxivId)) {
        seenSessionSetRef.current.add(item.arxivId);
        onMarkFeedSeen?.(item.arxivId);
      }

      if (!swipeHintSeen) {
        setSwipeHintSeen(true);
        saveSwipeHintSeen();
      }
      setRestoredCard(null);
      setSwipeDecisions((prev) => {
        const next = [...prev, decision];
        if (feedMode === 'trending' && next.length % SWIPE_RERANK_EVERY === 0) {
          swipeRerankPendingRef.current = true;
        }
        return next;
      });
    },
    [fireSignal, savedPaperByArxiv, saveItemAndTrack, onMarkFeedSeen, feedMode, swipeHintSeen],
  );

  const handleSwipeUndo = useCallback(() => {
    const last = swipeDecisions[swipeDecisions.length - 1];
    if (!last) return;
    setSwipeDecisions((prev) => prev.slice(0, -1));
    if (last.kind === 'pass') {
      setPassedIds((prev) => {
        const next = { ...prev };
        delete next[last.arxivId];
        savePassedIds(next);
        return next;
      });
    }
    if (last.createdPaperId) onRemoveSavedPaper?.(last.createdPaperId);
    // Take back what the feed learned from that swipe, not just the save or pass.
    if (last.tasteBefore) onRestoreTaste?.(last.tasteBefore);
    swipeRerankPendingRef.current = false;
    setRestoredCard({ id: last.arxivId, kind: last.kind });
  }, [swipeDecisions, onRemoveSavedPaper, onRestoreTaste]);

  const handleReviewPassed = useCallback(() => {
    const kept = swipeDecisions.filter((d) => d.kind !== 'pass');
    setPassedIds({});
    savePassedIds({});
    setSwipeDecisions(kept);
    setBatchEnd(kept.length + SWIPE_BATCH_SIZE);
    setRestoredCard(null);
  }, [swipeDecisions]);

  const handleContinueBatch = useCallback(() => {
    setBatchEnd(swipeDecisions.length + SWIPE_BATCH_SIZE);
  }, [swipeDecisions.length]);

  const dismissSwipeHint = useCallback(() => {
    setSwipeHintSeen(true);
    saveSwipeHintSeen();
  }, []);

  const changeViewMode = useCallback(
    (mode: FeedViewMode) => {
      setViewMode(mode);
      saveFeedViewMode(mode);
      setKeepTriagedInPlace(false);
      // The topic row is hidden while swiping, so never leave a filter applied out of sight.
      if (mode === 'swipe') setActiveTrack('All');
      setMobileModesHidden(false);
      if (mode !== 'swipe' && swipeDecisions.length > 0) {
        // Land on a feed that already reflects this session's swipes.
        refreshForYouSnapshot();
      }
    },
    [swipeDecisions.length, refreshForYouSnapshot],
  );

  // Curated SOTA Head-to-Head matchups sorted by combined signal score (papers only)
  const smartMatchups = useMemo(() => {
    const byTopic = new Map<string, Array<{ item: TrendingPaper; score: number }>>();
    const paperItems = items.filter((it) => !isTechFeedItem(it));
    for (const item of paperItems) {
      const brief = briefingsById.get(item.arxivId);
      const score = brief ? computeFeedSignalScore(item, brief) : item.upvotes * 2;
      const arr = byTopic.get(item.topic) ?? [];
      arr.push({ item, score });
      byTopic.set(item.topic, arr);
    }

    const candidates: Array<{ topic: string; a: TrendingPaper; b: TrendingPaper; pairScore: number }> = [];
    for (const [topic, group] of byTopic.entries()) {
      if (group.length < 2) continue;
      group.sort((x, y) => y.score - x.score || y.item.upvotes - x.item.upvotes);
      const first = group[0];
      const second = group[1];
      const signalBonus =
        (first.item.deck ? 100 : 0) +
        (second.item.deck ? 100 : 0) +
        (first.item.upvotes > 0 && second.item.upvotes > 0 ? 50 : 0);
      candidates.push({
        topic,
        a: first.item,
        b: second.item,
        pairScore: signalBonus + first.score + second.score,
      });
    }

    candidates.sort((x, y) => y.pairScore - x.pairScore);
    const pairs = candidates.slice(0, 3).map(({ topic, a, b }) => ({ topic, a, b }));

    if (pairs.length === 0 && paperItems.length >= 2) {
      const top = [...paperItems].sort((x, y) => {
        const xb = briefingsById.get(x.arxivId);
        const yb = briefingsById.get(y.arxivId);
        const xs = xb ? computeFeedSignalScore(x, xb) : x.upvotes;
        const ys = yb ? computeFeedSignalScore(y, yb) : y.upvotes;
        return ys - xs;
      });
      pairs.push({ topic: 'Top Ranked', a: top[0], b: top[1] });
    }
    return pairs;
  }, [items, briefingsById]);

  const deeperItem = deeperArxivId ? itemById.get(deeperArxivId) ?? null : null;
  const deeperBriefing = deeperItem ? briefingsById.get(deeperItem.arxivId) ?? null : null;
  const deeperSavedPaper = deeperItem
    ? savedPaperByArxiv.get(deeperItem.arxivId.toLowerCase()) ?? null
    : null;
  const deeperEvidence = useMemo(
    () =>
      deeperItem && deeperBriefing
        ? extractEvidenceSummary(deeperItem, deeperBriefing)
        : null,
    [deeperItem, deeperBriefing],
  );
  const deeperCorrectionUrl = useMemo(
    () =>
      deeperItem && deeperBriefing
        ? buildCorrectionIssueUrl(deeperItem, deeperBriefing.results?.source)
        : '',
    [deeperItem, deeperBriefing],
  );

  const compareItemA = compareIds[0] ? itemById.get(compareIds[0]) ?? null : null;
  const compareItemB = compareIds[1] ? itemById.get(compareIds[1]) ?? null : null;
  const compareBriefA = compareItemA ? briefingsById.get(compareItemA.arxivId) ?? null : null;
  const compareBriefB = compareItemB ? briefingsById.get(compareItemB.arxivId) ?? null : null;

  const toggleCompare = useCallback(
    (arxivId: string) => {
      const alreadyIncluded = compareIds.includes(arxivId);
      if (!alreadyIncluded) {
        const target = itemById.get(arxivId);
        if (target) fireSignal(target, 'compare');
      }
      setCompareIds((prev) => {
        if (prev.includes(arxivId)) {
          const next = prev.filter((id) => id !== arxivId);
          if (next.length < 2) setCompareModalOpen(false);
          return next;
        }
        if (prev.length >= 2) {
          const next = [prev[1], arxivId];
          setCompareModalOpen(true);
          return next;
        }
        const next = [...prev, arxivId];
        if (next.length === 2) {
          setCompareModalOpen(true);
        }
        return next;
      });
    },
    [compareIds, itemById, fireSignal],
  );

  const openQuickPair = (baseId: string) => {
    const baseItem = itemById.get(baseId);
    if (!baseItem) return;
    const candidate =
      visibleItems.find((i) => i.arxivId !== baseId && i.topic === baseItem.topic) ||
      visibleItems.find((i) => i.arxivId !== baseId) ||
      items.find((i) => i.arxivId !== baseId);
    if (!candidate) {
      onNotify('Load another paper to compare side-by-side.');
      return;
    }
    fireSignal(baseItem, 'compare');
    setCompareIds([baseId, candidate.arxivId]);
    setCompareModalOpen(true);
  };

  const openDeeperDrawer = useCallback(
    (arxivId: string, initialTab: DeeperTab = 'builder') => {
      interactedSessionRef.current.add(arxivId);
      setDeeperArxivId(arxivId);
      setDeeperTab(initialTab);
      setSaveNote('');
      setSaveCollectionId('');
      setSaveStatus('to_read');
      const target = itemById.get(arxivId);
      if (target) {
        emitReadingProgress(target, activeSlideRef.current[arxivId] ?? 0);
      }
    },
    [itemById, emitReadingProgress],
  );

  const handleSharePaper = useCallback(
    async (item: TrendingPaper, slideIndex?: number, slideCount?: number) => {
      interactedSessionRef.current.add(item.arxivId);
      const briefing = briefingsById.get(item.arxivId);
      const resolvedSlideCount =
        typeof slideCount === 'number'
          ? slideCount
          : (slidesById.get(item.arxivId)?.length ?? 1);
      const resolvedSlideIndex =
        typeof slideIndex === 'number'
          ? slideIndex
          : (activeSlideRef.current[item.arxivId] ?? 0);

      if (onSharePost) {
        onSharePost(
          trendingItemToShareablePost(item, briefing, resolvedSlideIndex, resolvedSlideCount, {
            enableConciseCard: true,
            surface: feedSurface,
          }),
        );
        return;
      }

      const shareUrl = buildPostShareUrl(item.arxivId, {
        slideNumber: resolvedSlideIndex > 0 ? resolvedSlideIndex + 1 : undefined,
      });
      const shareTitle = stripLatex(item.title);
      const isTech = isTechFeedItem(item);
      const shareText = isTech
        ? `${shareTitle} (${item.sourceName || item.articleDomain || 'Quanta Feed'})`
        : `${shareTitle} (arXiv:${item.arxivId})`;

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: shareTitle,
            text: shareText,
            url: shareUrl,
          });
          recordReadingMetric({ event: 'share_initiated', surface: feedSurface });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
        }
      }
      try {
        await navigator.clipboard.writeText(shareUrl);
        recordReadingMetric({ event: 'share_initiated', surface: feedSurface });
        onNotify(
          isTech
            ? `Copied Quanta Feed link for ${item.sourceName || 'briefing'}`
            : `Copied feed link for arXiv:${item.arxivId}`,
        );
      } catch {
        onNotify(`Share link: ${shareUrl}`);
      }
    },
    [briefingsById, slidesById, onSharePost, onNotify, feedSurface],
  );

  const handleCopyBibtex = async (item: TrendingPaper, paperTitle?: string) => {
    interactedSessionRef.current.add(item.arxivId);
    const isTech = isTechFeedItem(item);
    const title = paperTitle || stripLatex(item.title);
    const year = Number((item.publishedDate || '').slice(0, 4)) || new Date().getFullYear();
    const key = generateBibtexKey(item.authors, year, title);
    const authorsLine = item.authors.length > 0 ? item.authors.join(' and ') : item.sourceName || 'Unknown';
    const bib = isTech
      ? [
          `@misc{${key},`,
          `  title={${title}},`,
          `  author={${authorsLine}},`,
          `  howpublished={${item.sourceName || item.articleDomain || 'Web'}},`,
          `  year={${year}},`,
          `  url={${item.url}}`,
          `}`,
        ].join('\n')
      : [
          `@article{${key},`,
          `  title={${title}},`,
          `  author={${authorsLine}},`,
          `  journal={arXiv preprint arXiv:${item.arxivId}},`,
          `  year={${year}},`,
          `  url={${item.url}}`,
          `}`,
        ].join('\n');
    try {
      await navigator.clipboard.writeText(bib);
      onNotify(isTech ? 'Copied citation' : `Copied BibTeX for arXiv:${item.arxivId}`);
    } catch {
      onNotify('Unable to copy BibTeX to clipboard.');
    }
  };

  const openFigureLightbox = useCallback(
    (
      arxivId: string,
      visuals: ReadonlyArray<{ mediaKind: string; mediaUrl: string }>,
      mediaUrl: string,
    ) => {
      interactedSessionRef.current.add(arxivId);
      const imgIdx = visuals
        .filter((v) => v.mediaKind === 'image')
        .findIndex((v) => v.mediaUrl === mediaUrl);
      setLightboxState({ arxivId, visualIndex: Math.max(0, imgIdx) });
    },
    [],
  );

  const scrollToCardSlide = useCallback(
    (arxivId: string, targetIdx: number, options?: { userInitiated?: boolean }) => {
      const slides = slidesById.get(arxivId);
      const maxIdx = slides ? Math.max(0, slides.length - 1) : Math.max(0, targetIdx);
      const clamped = Math.max(0, Math.min(targetIdx, maxIdx));
      const prevIdx = activeSlideRef.current[arxivId] ?? 0;
      const isMultiSlideJump = Math.abs(clamped - prevIdx) > 1;
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const instant = isMultiSlideJump || reducedMotion;

      programmaticScrollUntilRef.current[arxivId] = Date.now() + (instant ? 180 : 450);
      setActiveSlideById((prev) =>
        prev[arxivId] === clamped ? prev : { ...prev, [arxivId]: clamped },
      );
      const track = carouselRefs.current.get(arxivId);
      if (track && typeof track.scrollTo === 'function') {
        track.scrollTo({
          left: clamped * track.clientWidth,
          behavior: instant ? 'auto' : 'smooth',
        });
      }
      if (options?.userInitiated !== false) {
        const item = itemById.get(arxivId);
        if (item) {
          if (slides && clamped > 0) {
            checkSlideSignals(item, clamped, slides);
          }
          emitReadingProgress(item, clamped, slides?.length);
        }
      }
    },
    [itemById, slidesById, checkSlideSignals, emitReadingProgress],
  );

  // Restore saved horizontal slide offset when a previously dormant card mounts its track.
  const attachCarouselTrack = useCallback((arxivId: string, el: HTMLDivElement | null) => {
    if (!el) {
      carouselRefs.current.delete(arxivId);
      return;
    }
    const prevEl = carouselRefs.current.get(arxivId);
    carouselRefs.current.set(arxivId, el);
    if (prevEl === el) return;
    const savedSlide = activeSlideRef.current[arxivId] ?? 0;
    if (savedSlide <= 0) return;
    const restore = () => {
      const width = el.clientWidth;
      if (width > 0) {
        programmaticScrollUntilRef.current[arxivId] = Date.now() + 200;
        el.scrollLeft = savedSlide * width;
      }
    };
    if (el.clientWidth > 0) restore();
    else window.requestAnimationFrame(restore);
  }, []);

  const toggleBrief = useCallback((arxivId: string) => {
    setExpandedBriefIds((prev) => {
      const next = new Set(prev);
      if (next.has(arxivId)) next.delete(arxivId);
      else next.add(arxivId);
      return next;
    });
  }, []);

  const appliedDeepSlideKeyRef = useRef<string>('');
  const lastFocusedProgressKeyRef = useRef<string>('');

  useEffect(() => {
    if (!focusedArxivId) {
      appliedDeepSlideKeyRef.current = '';
      return;
    }
    if (typeof focusedSlideIndex !== 'number' || !Number.isFinite(focusedSlideIndex)) {
      return;
    }
    const focusKey = normalizeArxivId(focusedArxivId);
    const targetItem = visibleItems.find(
      (i) => normalizeArxivId(i.arxivId) === focusKey,
    );
    if (!targetItem) return;
    const slides = slidesById.get(targetItem.arxivId);
    if (!slides || slides.length === 0) return;

    const clamped = Math.max(0, Math.min(Math.floor(focusedSlideIndex), slides.length - 1));
    const key = `${targetItem.arxivId}:${focusedSlideIndex}:${clamped}`;
    if (appliedDeepSlideKeyRef.current === key) return;
    appliedDeepSlideKeyRef.current = key;

    setActiveSlideById((prev) =>
      prev[targetItem.arxivId] === clamped ? prev : { ...prev, [targetItem.arxivId]: clamped },
    );

    const raf = window.requestAnimationFrame(() => {
      scrollToCardSlide(targetItem.arxivId, clamped, { userInitiated: false });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusedArxivId, focusedSlideIndex, visibleItems, slidesById, scrollToCardSlide]);

  useEffect(() => {
    if (!focusedArxivId) {
      lastFocusedProgressKeyRef.current = '';
      return;
    }
    const focusKey = normalizeArxivId(focusedArxivId);
    const targetItem = visibleItems.find(
      (i) => normalizeArxivId(i.arxivId) === focusKey,
    );
    if (!targetItem) return;
    const slides = slidesById.get(targetItem.arxivId);
    const count = Math.max(1, slides?.length ?? 1);
    const initialSlide =
      typeof focusedSlideIndex === 'number' && Number.isFinite(focusedSlideIndex)
        ? Math.max(0, Math.min(Math.floor(focusedSlideIndex), count - 1))
        : Math.max(0, Math.min(activeSlideRef.current[targetItem.arxivId] ?? 0, count - 1));
    const key = `${targetItem.arxivId}:${initialSlide}:${count}`;
    if (lastFocusedProgressKeyRef.current === key) return;
    lastFocusedProgressKeyRef.current = key;
    emitReadingProgress(targetItem, initialSlide, count);
  }, [focusedArxivId, focusedSlideIndex, visibleItems, slidesById, emitReadingProgress]);

  // Feed-specific keyboard navigation: j/k card move, Left/Right swipe, b brief, o deeper, c compare, s save, Shift+S share, l like, Esc close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (lightboxState) {
          setLightboxState(null);
          return;
        }
        if (compareModalOpen) {
          setCompareModalOpen(false);
          return;
        }
        if (deeperArxivId) {
          setDeeperArxivId(null);
          return;
        }
      }

      // The swipe stack owns its own keys (← → ↑ Space Z O).
      if (effectiveViewMode === 'swipe') return;
      if (isModalOpen || isTyping || e.metaKey || e.ctrlKey || e.altKey) return;
      if (visibleItems.length === 0) return;

      const current = visibleItems[focusedIndex] ?? visibleItems[0];

      if (e.key === 'j') {
        e.preventDefault();
        const nextIdx = Math.min(focusedIndex + 1, visibleItems.length - 1);
        keyboardScrollUntilRef.current = Date.now() + 450;
        setRefreshAnchor(null);
        setFocusedIndex(nextIdx);
        if (
          nextIdx >= visibleItems.length - 3 &&
          hasMoreBackendForScope &&
          !feedPagination?.loadingMore
        ) {
          onLoadMoreFeed?.();
        }
        const nextItem = visibleItems[nextIdx];
        if (nextItem) {
          cardRefs.current
            .get(nextItem.arxivId)
            ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
      } else if (e.key === 'k') {
        e.preventDefault();
        const prevIdx = Math.max(focusedIndex - 1, 0);
        keyboardScrollUntilRef.current = Date.now() + 450;
        setRefreshAnchor(null);
        setFocusedIndex(prevIdx);
        const prevItem = visibleItems[prevIdx];
        if (prevItem) {
          cardRefs.current
            .get(prevItem.arxivId)
            ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }
      } else if (
        (e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
        current &&
        !lightboxState &&
        !compareModalOpen &&
        !deeperArxivId
      ) {
        const slides = slidesById.get(current.arxivId);
        if (!slides || slides.length <= 1) return;
        e.preventDefault();
        const curSlide = activeSlideRef.current[current.arxivId] ?? 0;
        const nextSlide =
          e.key === 'ArrowRight'
            ? Math.min(slides.length - 1, curSlide + 1)
            : Math.max(0, curSlide - 1);
        scrollToCardSlide(current.arxivId, nextSlide);
      } else if (e.key === 'b' && current) {
        e.preventDefault();
        if (!expandedBriefIds.has(current.arxivId)) fireSignal(current, 'brief');
        toggleBrief(current.arxivId);
      } else if (e.key === 'o' && current) {
        e.preventDefault();
        if (deeperArxivId === current.arxivId) {
          setDeeperArxivId(null);
        } else {
          openDeeperDrawer(current.arxivId, 'builder');
        }
      } else if (e.key === 'c' && current) {
        e.preventDefault();
        toggleCompare(current.arxivId);
      } else if (e.key === 'S' && e.shiftKey && current) {
        e.preventDefault();
        const slides = slidesById.get(current.arxivId);
        void handleSharePaper(
          current,
          activeSlideRef.current[current.arxivId] ?? 0,
          slides?.length ?? 1,
        );
      } else if (e.key === 's' && current) {
        e.preventDefault();
        const existing = savedPaperByArxiv.get(current.arxivId.toLowerCase());
        if (existing) {
          onOpenPaper(existing.id);
        } else {
          fireSignal(current, 'save');
          saveItemAndTrack(current);
        }
      } else if (e.key === 'l' && current) {
        e.preventDefault();
        if (!likedSet.has(current.arxivId)) fireSignal(current, 'upvote');
        onToggleLike(current.arxivId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    effectiveViewMode,
    isModalOpen,
    visibleItems,
    focusedIndex,
    lightboxState,
    compareModalOpen,
    deeperArxivId,
    savedPaperByArxiv,
    slidesById,
    expandedBriefIds,
    likedSet,
    scrollToCardSlide,
    toggleBrief,
    toggleCompare,
    openDeeperDrawer,
    handleSharePaper,
    fireSignal,
    onOpenPaper,
    saveItemAndTrack,
    onToggleLike,
    hasMoreBackendForScope,
    feedPagination?.loadingMore,
    onLoadMoreFeed,
  ]);

  const lightboxItem = lightboxState ? itemById.get(lightboxState.arxivId) ?? null : null;
  const lightboxBriefing = lightboxItem ? briefingsById.get(lightboxItem.arxivId) ?? null : null;
  const lightboxVisuals = lightboxBriefing
    ? lightboxBriefing.visuals.filter((v) => v.mediaKind === 'image')
    : [];
  const activeLightboxVisual =
    lightboxState && lightboxVisuals[lightboxState.visualIndex]
      ? lightboxVisuals[lightboxState.visualIndex]
      : null;

  const hasSearchQuery = searchQuery.trim().length > 0;
  const hasFeedScopeFilters =
    activeTrack !== 'All' || sourceFilter !== 'all' || feedMode !== 'trending';

  const hasActiveFilters =
    activeTrack !== 'All' ||
    tasteProfile.preset !== 'balanced' ||
    feedMode === 'demos' ||
    feedMode === 'code' ||
    effectiveViewMode === 'swipe';

  const feedSubtitle =
    activeTrack !== 'All'
      ? `Showing ${activeTrack} briefings`
      : feedMode === 'latest'
        ? 'Newest papers, lab blogs, and Hacker News stories'
        : sourceFilter === 'papers'
          ? 'Curated visual breakdowns of trending arXiv papers'
          : sourceFilter === 'tech'
            ? 'Official AI lab engineering blogs and top Hacker News posts'
            : feedMode === 'code'
              ? 'Papers and engineering drops with public code'
              : feedMode === 'demos'
                ? 'Visual demos, architecture diagrams, and benchmark plots'
                : 'A blend of trending AI papers, lab blogs, and Hacker News';

  const radarSummaryLabel = formatFeedRadarSummary(catalogCounts, isOnline);

  const handleJumpToItem = useCallback(
    (targetItem: TrendingPaper) => {
      const el = cardRefs.current.get(targetItem.arxivId);
      const vIdx = visibleItems.findIndex((v) => v.arxivId === targetItem.arxivId);
      if (el && vIdx >= 0) {
        keyboardScrollUntilRef.current = Date.now() + 500;
        setRefreshAnchor(null);
        setFocusedIndex(vIdx);
        el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      } else {
        openDeeperDrawer(targetItem.arxivId, 'builder');
      }
    },
    [visibleItems, openDeeperDrawer],
  );

  const renderDailyPicksBlock = (keyPrefix: string) => {
    if (
      focusedArxivId ||
      !dailyPicksEnabled ||
      !dailyPicksResult ||
      dailyPicksResult.isDismissed ||
      dailyPicksResult.picks.length === 0
    ) {
      return null;
    }

    return (
      <div className="ig-rail-block daily-picks-card">
        <div className="ig-rail-head-split">
          <h3 className="ig-rail-subhead">Daily 3</h3>
          <button
            type="button"
            className="tune-link-btn"
            aria-label="Dismiss Daily 3 for today"
            onClick={handleDismissDailyPicks}
          >
            Dismiss
          </button>
        </div>
        <div className="daily-picks-list">
          {dailyPicksResult.picks.map((pick) => {
            const pickTitle = stripLatex(pick.item.title);
            return (
              <div
                key={`${keyPrefix}-${pick.item.arxivId}`}
                className={`daily-pick-row ${pick.completed ? 'is-completed' : ''}`}
              >
                <button
                  type="button"
                  className={`daily-pick-check ${pick.completed ? 'active' : ''}`}
                  aria-pressed={pick.completed}
                  aria-label={
                    pick.completed
                      ? `Mark ${pickTitle} unread`
                      : `Mark ${pickTitle} read`
                  }
                  onClick={() => handleToggleDailyPickComplete(pick.item.arxivId)}
                >
                  <Check size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="daily-pick-body"
                  onClick={() => handleJumpToItem(pick.item)}
                >
                  <strong className="daily-pick-title">{pickTitle}</strong>
                  <span className="daily-pick-meta">
                    {formatShortDate(pick.item.publishedDate)} · {pick.readTime}
                  </span>
                  <span className="daily-pick-reason">{pick.reason}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const focusedBriefing = focusedItem
    ? briefingsById.get(focusedItem.arxivId) ?? extractPaperBriefing(focusedItem)
    : null;
  const focusedHeroTitle = focusedItem
    ? focusedBriefing?.paperTitle || stripLatex(focusedItem.title)
    : '';
  const focusedHeroTakeaway = focusedItem
    ? pickCompleteSentence(
        focusedBriefing?.gist ||
          focusedItem.aiSummary ||
          focusedItem.abstract ||
          focusedHeroTitle,
        260,
      )
    : '';
  const focusedHeroSavedPaper = focusedItem
    ? savedPaperByArxiv.get(focusedItem.arxivId.toLowerCase()) ?? null
    : null;
  const focusedHeroIsSaved = Boolean(
    focusedItem &&
      (focusedHeroSavedPaper || savedArxivSet.has(focusedItem.arxivId.toLowerCase())),
  );
  const focusedHeroSlidesCount = focusedItem
    ? slidesById.get(focusedItem.arxivId)?.length ?? 1
    : 1;

  return (
    <div
      className={`feed-shell ${
        effectiveViewMode === 'swipe' ? 'feed-shell--swipe' : ''
      }`}
    >
      <div className="feed-layout">
        {/* Scrollable Primary Poster Briefing Stream */}
        <section
          className={`feed-stream ${focusedArxivId ? 'feed-stream--focused' : ''}`}
          aria-label="Paper briefings stream"
        >
          {!focusedArxivId && (
            <>
              <SectionSearchBar
                id="feed-search-input"
                sectionLabel="Feed"
                placeholder="Search Feed titles, topics, labs, or paste arXiv / HF link…"
                ariaLabel="Search Feed briefings"
                value={searchQuery}
                resultCount={visibleItems.length}
                totalCount={items.length}
                inputRef={desktopSearchInputRef}
                onChange={onSearchChange}
                onClear={() => onSearchChange('')}
              />

              <div
                className={`ig-feed-tabs-bar ${
                  mobileModesHidden ? 'feed-controls-bar--mobile-hidden' : ''
                }`}
              >
                <div className="feed-mode-tabs" role="tablist" aria-label="Feed mode">
                  <button
                    id="feed-mode-trending"
                    type="button"
                    role="tab"
                    aria-selected={feedMode === 'trending' && sourceFilter === 'all'}
                    className={`feed-mode-tab ${
                      feedMode === 'trending' && sourceFilter === 'all' ? 'active' : ''
                    }`}
                    onClick={() => {
                      setFeedMode('trending');
                      setSourceFilter('all');
                    }}
                  >
                    For you
                  </button>
                  <button
                    id="feed-mode-papers"
                    type="button"
                    role="tab"
                    aria-selected={sourceFilter === 'papers' && feedMode === 'trending'}
                    className={`feed-mode-tab ${
                      sourceFilter === 'papers' && feedMode === 'trending' ? 'active' : ''
                    }`}
                    onClick={() => {
                      setSourceFilter('papers');
                      setFeedMode('trending');
                    }}
                  >
                    Papers
                  </button>
                  <button
                    id="feed-mode-tech"
                    type="button"
                    role="tab"
                    aria-selected={sourceFilter === 'tech' && feedMode === 'trending'}
                    className={`feed-mode-tab ${
                      sourceFilter === 'tech' && feedMode === 'trending' ? 'active' : ''
                    }`}
                    onClick={() => {
                      setSourceFilter('tech');
                      setFeedMode('trending');
                    }}
                  >
                    Tech
                  </button>
                  <button
                    id="feed-mode-latest"
                    type="button"
                    role="tab"
                    aria-selected={feedMode === 'latest'}
                    className={`feed-mode-tab ${feedMode === 'latest' ? 'active' : ''}`}
                    onClick={() => {
                      setFeedMode('latest');
                      setSourceFilter('all');
                    }}
                  >
                    Latest
                  </button>
                </div>

                <div className="feed-modes-actions">
                  <div className="feed-tune-anchor" ref={tuneContainerRef}>
                    <button
                      id="btn-feed-tune"
                      type="button"
                      className={`ig-filter-icon-btn ${tuneOpen || hasActiveFilters ? 'active' : ''}`}
                      aria-expanded={tuneOpen}
                      aria-haspopup="dialog"
                      aria-label="Filter and tune feed"
                      title="Filter & tune feed"
                      onClick={() => setTuneOpen((v) => !v)}
                    >
                      <SlidersHorizontal size={16} />
                      {hasActiveFilters && <span className="feed-tune-dot" aria-hidden="true" />}
                    </button>

                    {tuneOpen && (
                      <div
                        className="tune-popover"
                        role="dialog"
                        aria-label="Filter and tune feed"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="tune-popover-head">
                          <span className="tune-popover-title">Filter &amp; Tune</span>
                          <span className="tune-popover-meta">On-device · Private</span>
                        </div>

                        <div className="tune-section">
                          <span className="tune-section-label">Topics</span>
                          <div className="tune-topic-chips" role="tablist" aria-label="Topics">
                            {visibleTracks.map((track) => {
                              const isAll = track === 'All';
                              const slug = isAll ? undefined : getTopicSlug(track);
                              return (
                                <button
                                  key={track}
                                  type="button"
                                  role="tab"
                                  aria-selected={activeTrack === track}
                                  data-topic={slug}
                                  className={`topic-filter-pill ${
                                    isAll ? 'topic-filter-pill--all' : ''
                                  } ${activeTrack === track ? 'active' : ''}`}
                                  onClick={() => setActiveTrack(track)}
                                >
                                  {!isAll && <span className="topic-dot" aria-hidden="true" />}
                                  <span>{isAll ? 'All' : track}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="tune-section">
                          <span className="tune-section-label">Quick filters</span>
                          <div className="tune-preset-row" role="group" aria-label="Quick filters">
                            <button
                              type="button"
                              className={`tune-preset-btn ${feedMode === 'code' ? 'active' : ''}`}
                              onClick={() => setFeedMode((m) => (m === 'code' ? 'trending' : 'code'))}
                            >
                              With code
                            </button>
                            <button
                              type="button"
                              className={`tune-preset-btn ${feedMode === 'demos' ? 'active' : ''}`}
                              onClick={() => setFeedMode((m) => (m === 'demos' ? 'trending' : 'demos'))}
                            >
                              Visuals
                            </button>
                            <button
                              type="button"
                              className={`tune-preset-btn ${effectiveViewMode === 'swipe' ? 'active' : ''}`}
                              onClick={() => {
                                changeViewMode(effectiveViewMode === 'swipe' ? 'scroll' : 'swipe');
                                setTuneOpen(false);
                              }}
                            >
                              Triage
                            </button>
                          </div>
                        </div>

                        <div className="tune-section">
                          <span className="tune-section-label">Ranking preset</span>
                          <div className="tune-preset-row" role="group" aria-label="Ranking preset">
                            {(
                              [
                                { id: 'balanced', label: 'Balanced' },
                                { id: 'builder', label: 'Builder' },
                                { id: 'radar', label: 'My Radar' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={`tune-preset-btn ${
                                  tasteProfile.preset === opt.id ? 'active' : ''
                                }`}
                                aria-pressed={tasteProfile.preset === opt.id}
                                onClick={() => handlePresetChange(opt.id)}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="tune-section">
                          <span className="tune-section-label">Ranking engine</span>
                          <div className="tune-preset-row" role="group" aria-label="Ranking engine">
                            {(
                              [
                                { id: 'balanced_v2', label: 'Balanced v2' },
                                { id: 'legacy', label: 'Classic' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={`tune-preset-btn ${
                                  rankingPolicy === opt.id ? 'active' : ''
                                }`}
                                aria-pressed={rankingPolicy === opt.id}
                                onClick={() => {
                                  setRankingPolicy(opt.id);
                                  saveFeedRankingPolicy(opt.id);
                                }}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="tune-section">
                          <span className="tune-section-label">Daily 3 picks</span>
                          <div className="tune-preset-row" role="group" aria-label="Daily 3 picks">
                            <button
                              type="button"
                              className={`tune-preset-btn ${dailyPicksEnabled ? 'active' : ''}`}
                              aria-pressed={dailyPicksEnabled}
                              onClick={() => {
                                const next = !dailyPicksEnabled;
                                setDailyPicksEnabled(next);
                                setDailyPicksEnabledState(next);
                              }}
                            >
                              {dailyPicksEnabled ? 'Daily 3: On' : 'Daily 3: Off'}
                            </button>
                          </div>
                        </div>

                        <div className="tune-interests">
                          <span className="tune-section-label">Learned interests</span>
                          {learnedInterests.length > 0 ? (
                            <div className="tune-interest-chips">
                              {learnedInterests.map((tag) => (
                                <span key={tag.label} className="tune-interest-chip">
                                  {tag.label}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="tune-empty-hint">
                              Swipe slides, save papers, or open code to shape your ranking.
                            </p>
                          )}
                        </div>

                        <div className="tune-popover-footer">
                          <button
                            type="button"
                            className="tune-link-btn"
                            disabled={loading}
                            onClick={() => {
                              handleRefreshClick();
                              setTuneOpen(false);
                            }}
                          >
                            <RefreshCw size={12} className={loading ? 'spin-icon' : undefined} />
                            <span>{loading ? 'Refreshing…' : 'Refresh feed'}</span>
                          </button>
                          {tasteProfile.mutedArxivIds.length > 0 && (
                            <button
                              type="button"
                              className="tune-link-btn"
                              onClick={handleRestoreMuted}
                            >
                              Restore {tasteProfile.mutedArxivIds.length} hidden
                            </button>
                          )}
                          <button
                            type="button"
                            className="tune-link-btn tune-link-btn--reset"
                            disabled={
                              tasteProfile.interactionCount === 0 &&
                              tasteProfile.mutedArxivIds.length === 0 &&
                              tasteProfile.preset === 'balanced' &&
                              activeTrack === 'All' &&
                              feedMode === 'trending'
                            }
                            onClick={() => {
                              setActiveTrack('All');
                              setFeedMode('trending');
                              setSourceFilter('all');
                              handleResetTasteClick();
                            }}
                          >
                            Reset
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="ig-feed-subtitle-row">
                <span className="ig-feed-subtitle">{feedSubtitle}</span>
                {(activeTrack !== 'All' || feedMode === 'code' || feedMode === 'demos') && (
                  <button
                    type="button"
                    className="ig-clear-filter-btn"
                    onClick={() => {
                      setActiveTrack('All');
                      if (feedMode === 'code' || feedMode === 'demos') setFeedMode('trending');
                    }}
                  >
                    Clear
                    <X size={11} />
                  </button>
                )}
              </div>

              {effectiveViewMode === 'scroll' && (
                <details className="feed-mobile-stats">
                  <summary className="feed-mobile-stats-summary">
                    <span>
                      Today · {archiveDeckTotal} decks · {catalogCounts.otherStoriesCount}{' '}
                      stories
                      {hasFeedScopeFilters || hasSearchQuery
                        ? ` · ${catalogCounts.visibleFeedCount} shown`
                        : ''}
                    </span>
                  </summary>
                  <div className="feed-mobile-stats-body">
                    <div className="feed-mobile-stats-counts">
                      <span>Full decks: {archiveDeckTotal}</span>
                      <span>Other stories: {catalogCounts.otherStoriesCount}</span>
                      <button
                        type="button"
                        className="tune-link-btn"
                        onClick={onOpenRadar}
                      >
                        Radar: {radarSummaryLabel}
                      </button>
                      {onOpenSaved && (
                        <button
                          type="button"
                          className="tune-link-btn"
                          onClick={onOpenSaved}
                        >
                          Saved ({totalPapersCount})
                        </button>
                      )}
                    </div>

                    {renderDailyPicksBlock('mobile')}

                    {smartMatchups.length > 0 && (
                      <div className="feed-mobile-stats-compare">
                        <span className="ig-rail-subhead">Head-to-head compare</span>
                        <div className="ig-matchup-list">
                          {smartMatchups.slice(0, 2).map((pair, idx) => (
                            <button
                              key={idx}
                              type="button"
                              className="ig-matchup-link"
                              onClick={() => {
                                setCompareIds([pair.a.arxivId, pair.b.arxivId]);
                                setCompareModalOpen(true);
                              }}
                            >
                              <ArrowLeftRight size={13} aria-hidden="true" />
                              <span>
                                {briefingsById.get(pair.a.arxivId)?.shortTitle ?? pair.a.title}
                                {' vs '}
                                {briefingsById.get(pair.b.arxivId)?.shortTitle ?? pair.b.title}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              )}
            </>
          )}

          {focusedArxivId && (
            <div className="feed-focus-banner feed-focus-banner--compact">
              <div className="feed-focus-banner-info">
                <span className="feed-focus-badge">Shared briefing</span>
                <span className="feed-focus-label">
                  {/^(hn:|blog-|doi:|custom:)/i.test(focusedArxivId) ? (
                    <>
                      {focusedItem?.sourceName || 'Quanta Feed'}
                      {focusedItem?.articleDomain ? ` · ${focusedItem.articleDomain}` : ''}
                    </>
                  ) : (
                    <code>arXiv:{focusedArxivId.trim().replace(/^arxiv:/i, '')}</code>
                  )}
                </span>
              </div>
              <div className="feed-focus-actions">
                {focusedItem && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const slides = slidesById.get(focusedItem.arxivId);
                      void handleSharePaper(
                        focusedItem,
                        activeSlideById[focusedItem.arxivId] ?? 0,
                        slides?.length ?? 1,
                      );
                    }}
                  >
                    <Share2 size={13} />
                    <span>Share</span>
                  </button>
                )}
                <a
                  href="/"
                  className="btn btn-primary btn-sm"
                  style={{ textDecoration: 'none' }}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                      e.preventDefault();
                      onClearFocusedArxiv?.();
                    }
                  }}
                >
                  Browse full feed
                </a>
              </div>
            </div>
          )}

          {focusedArxivId && focusedItem && focusedBriefing && (
            <header className="feed-focus-hero">
              <div className="feed-focus-hero-top">
                <div className="feed-focus-hero-title-wrap">
                  <span className="feed-focus-hero-meta">
                    <a
                      href={isTechFeedItem(focusedItem) ? '/tech-news' : '/papers'}
                      style={{ color: 'inherit', textDecoration: 'none' }}
                    >
                      {isTechFeedItem(focusedItem) ? 'Tech News' : 'Papers'}
                    </a>
                    {' · '}
                    <a
                      href={topicPathForName(focusedItem.topic)}
                      style={{ color: 'inherit', textDecoration: 'none' }}
                    >
                      {focusedItem.topic}
                    </a>
                    {' · '}
                    {focusedItem.orgName || focusedItem.authors[0] || UNKNOWN_CREATOR} ·{' '}
                    {formatShortDate(focusedItem.publishedDate)} ·{' '}
                    {computeReadTime(focusedHeroSlidesCount)}
                  </span>
                  <h1 className="feed-focus-hero-title">{focusedHeroTitle}</h1>
                </div>
                <div className="feed-focus-hero-actions">
                  {isTechFeedItem(focusedItem) ? (
                    <a
                      href={focusedItem.url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        fireSignal(focusedItem, 'open_pdf');
                        recordReadingMetric({ event: 'source_open', surface: 'shared_link' });
                      }}
                    >
                      <ExternalLink size={13} />
                      <span>Read Article</span>
                    </a>
                  ) : (
                    <a
                      href={focusedItem.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        fireSignal(focusedItem, 'open_pdf');
                        recordReadingMetric({ event: 'source_open', surface: 'shared_link' });
                      }}
                    >
                      <FileText size={13} />
                      <span>PDF</span>
                    </a>
                  )}
                  <button
                    type="button"
                    className={`btn btn-sm ${focusedHeroIsSaved ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={() => {
                      if (focusedHeroSavedPaper) {
                        onOpenPaper(focusedHeroSavedPaper.id);
                      } else if (focusedHeroIsSaved) {
                        onOpenSaved?.();
                      } else {
                        fireSignal(focusedItem, 'save');
                        saveItemAndTrack(focusedItem);
                      }
                    }}
                  >
                    {focusedHeroIsSaved ? (
                      <BookmarkCheck size={13} />
                    ) : (
                      <BookmarkPlus size={13} />
                    )}
                    <span>{focusedHeroIsSaved ? 'In Library' : 'Save'}</span>
                  </button>
                </div>
              </div>

              {focusedHeroTakeaway && (
                <p className="feed-focus-takeaway">{focusedHeroTakeaway}</p>
              )}

              {(focusedItem.abstract || focusedBriefing.allBullets.length > 0) && (
                <div className="feed-focus-hero-expand">
                  <button
                    type="button"
                    className="feed-focus-expand-btn"
                    aria-expanded={focusedHeroExpanded}
                    onClick={() => setFocusedHeroExpanded((v) => !v)}
                  >
                    {focusedHeroExpanded
                      ? 'Hide full abstract'
                      : 'Read full abstract & takeaways'}
                  </button>
                  {focusedHeroExpanded && (
                    <div className="feed-focus-expanded-body">
                      {focusedItem.abstract && <p>{focusedItem.abstract}</p>}
                      {focusedBriefing.allBullets.length > 0 && (
                        <ul className="glance-bullets">
                          {focusedBriefing.allBullets.map((b, bIdx) => (
                            <li key={bIdx} className="glance-bullet-row">
                              <span className="glance-bullet-num">0{bIdx + 1}</span>
                              <div className="glance-bullet-copy">
                                <strong>{b.lead}</strong> <span>{b.text}</span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </header>
          )}

          {error && (
            <div className="feed-error-banner">
              <span>{error}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleRefreshClick}>
                Retry
              </button>
            </div>
          )}

          {pendingSignalCount >= 4 &&
            feedMode === 'trending' &&
            !focusedArxivId &&
            effectiveViewMode === 'scroll' && (
            <div className="feed-nudge-bar">
              <button
                type="button"
                className="feed-nudge-btn"
                onClick={refreshForYouSnapshot}
              >
                <Sparkles size={14} />
                <span>Feed updated — Refresh For You</span>
              </button>
            </div>
          )}

          {effectiveViewMode === 'scroll' && demotedCount > 0 && (
            <div className="feed-triaged-note">
              <span>
                {demotedCount} paper{demotedCount === 1 ? '' : 's'} you just triaged{' '}
                {demotedCount === 1 ? 'is' : 'are'} at the end, so new picks come first.
              </span>
              <button
                type="button"
                className="tune-link-btn"
                onClick={() => setKeepTriagedInPlace(true)}
              >
                Keep in place
              </button>
            </div>
          )}

          {effectiveViewMode === 'swipe' && (
            <Suspense fallback={<div className="swipe-deck" aria-busy="true" />}>
            <SwipeDeck
              deck={swipeDeckItems}
              moreAvailable={swipeMoreAvailable}
              batchSize={SWIPE_BATCH_SIZE}
              showHint={!swipeHintSeen}
              briefingsById={briefingsById}
              slidesById={slidesById}
              reasonById={reasonById}
              brokenImages={brokenImages}
              learnedInterests={learnedInterests}
              stats={swipeStats}
              passedCount={Object.keys(passedIds).length}
              canUndo={swipeDecisions.length > 0}
              restored={restoredCard}
              rerankedAt={rerankedAt}
              loading={loading && items.length === 0}
              keyboardEnabled={
                !isModalOpen && !compareModalOpen && !deeperArxivId && !lightboxState && !tuneOpen
              }
              onDecide={handleSwipeDecision}
              onUndo={handleSwipeUndo}
              onOpenDetails={(arxivId) => openDeeperDrawer(arxivId, 'builder')}
              onShare={(item, slideIdx, slideCount) =>
                void handleSharePaper(item, slideIdx, slideCount)
              }
              onSlideChange={(slideItem, slideIdx, slides) => {
                checkSlideSignals(slideItem, slideIdx, slides);
                emitReadingProgress(slideItem, slideIdx, slides.length);
              }}
              onOpenLink={(linkItem, kind) => {
                fireSignal(linkItem, kind);
                recordReadingMetric({
                  event: kind === 'open_code' ? 'code_open' : 'source_open',
                  surface: feedSurface,
                });
              }}
              onBrokenImage={markImageBroken}
              onSwitchToScroll={() => {
                changeViewMode('scroll');
                if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              onReviewPassed={handleReviewPassed}
              onContinue={handleContinueBatch}
              onDismissHint={dismissSwipeHint}
              onOpenSaved={onOpenSaved}
            />
            </Suspense>
          )}


          {effectiveViewMode === 'scroll' &&
            ((loading && items.length === 0) ||
              (Boolean(focusedArxivId) &&
                visibleItems.length === 0 &&
                (loading || resolvingFocusedPost))) && (
            <div className="feed-skeleton-list" aria-busy="true">
              {(focusedArxivId ? [0] : [0, 1, 2]).map((idx) => (
                <div key={idx} className="feed-post feed-post--skeleton">
                  <div className="skel skel-meta" />
                  <div className="skel skel-plate" />
                  <div className="skel skel-title" />
                  <div className="skel skel-line" />
                </div>
              ))}
            </div>
          )}

          {effectiveViewMode === 'scroll' &&
            !loading &&
            !(focusedArxivId && resolvingFocusedPost) &&
            visibleItems.length === 0 && (
            <div className="empty-state">
              {focusedArxivId ? (
                (() => {
                  const externalFallback = getFallbackExternalUrlForPostId(focusedArxivId);
                  return (
                    <>
                      <Share2 size={28} />
                      <h3>Shared briefing unavailable</h3>
                      <p>
                        We couldn&apos;t load <code>{focusedArxivId}</code> right now. It may have
                        rotated off the live feed or the ID may be invalid.
                      </p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                        {externalFallback && (
                          <a
                            href={externalFallback.url}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              recordReadingMetric({ event: 'source_open', surface: 'shared_link' })
                            }
                          >
                            <ExternalLink size={13} />
                            <span>{externalFallback.label}</span>
                          </a>
                        )}
                      </div>
                    </>
                  );
                })()
              ) : parsedQuery.canonicalPaperId ? (
                matchedUnfilteredItem ? (
                  <>
                    <Flame size={28} />
                    <h3>Hidden by current filters</h3>
                    <p>
                      {isMatchedItemMuted
                        ? `"${stripLatex(matchedUnfilteredItem.title)}" is currently muted in your Feed preferences.`
                        : `"${stripLatex(matchedUnfilteredItem.title)}" is in ${matchedUnfilteredItem.topic}, outside your active filters.`}
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                      {isMatchedItemMuted && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handleRestoreMuted}
                        >
                          Restore hidden
                        </button>
                      )}
                      {hasFeedScopeFilters && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setActiveTrack('All');
                            setSourceFilter('all');
                            setFeedMode('trending');
                          }}
                        >
                          Reset filters
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onSearchChange('')}
                      >
                        Clear search
                      </button>
                      {hasSearchQuery && hasFeedScopeFilters && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            onSearchChange('');
                            setActiveTrack('All');
                            setSourceFilter('all');
                            setFeedMode('trending');
                          }}
                        >
                          Clear search &amp; filters
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <Flame size={28} />
                    <h3>Not in today&apos;s Feed</h3>
                    <p>
                      {parsedQuery.arxivId
                        ? `arXiv:${parsedQuery.arxivId} isn't in the current Feed stream yet. Import it to your Library or view it on arXiv.`
                        : `"${searchQuery.trim()}" isn't in the current Feed stream yet.`}
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenImportWithInput?.(searchQuery.trim())}
                      >
                        {`Import ${parsedQuery.arxivId ? `arXiv:${parsedQuery.arxivId}` : 'paper'}`}
                      </button>
                      {parsedQuery.arxivId && (
                        <a
                          href={`https://arxiv.org/abs/${encodeURIComponent(parsedQuery.arxivId)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            recordReadingMetric({ event: 'source_open', surface: 'feed' })
                          }
                        >
                          <ExternalLink size={13} />
                          <span>Open on arXiv</span>
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onSearchChange('')}
                      >
                        Clear search
                      </button>
                      {hasSearchQuery && hasFeedScopeFilters && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            onSearchChange('');
                            setActiveTrack('All');
                            setSourceFilter('all');
                            setFeedMode('trending');
                          }}
                        >
                          Clear search &amp; filters
                        </button>
                      )}
                    </div>
                  </>
                )
              ) : (
                <>
                  <Flame size={28} />
                  <h3>No matching briefings</h3>
                  <p>
                    {hasSearchQuery
                      ? `Nothing matched "${searchQuery.trim()}" in the current view.`
                      : 'Try switching back to All topics or For you mode.'}
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                    {hasSearchQuery && hasFeedScopeFilters && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onSearchChange('');
                          setActiveTrack('All');
                          setSourceFilter('all');
                          setFeedMode('trending');
                        }}
                      >
                        Clear search &amp; filters
                      </button>
                    )}
                    {hasSearchQuery && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onSearchChange('')}
                      >
                        Clear search
                      </button>
                    )}
                    {hasFeedScopeFilters && (
                      <button
                        type="button"
                        className={`btn btn-sm ${hasSearchQuery ? 'btn-secondary' : 'btn-primary'}`}
                        onClick={() => {
                          setActiveTrack('All');
                          setSourceFilter('all');
                          setFeedMode('trending');
                        }}
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {effectiveViewMode === 'scroll' && renderedScrollItems.map((item, idx) => {
            const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
            const topicSlug = getTopicSlug(item.topic);
            const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase());
            const isSaved =
              Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());
            const isLiked = likedSet.has(item.arxivId);
            const canonicalId = normalizeCanonicalArxivId(item.arxivId);
            const counts = canonicalId ? communityCounts[canonicalId] : undefined;
            const voteInfo = formatVoteDisplay({
              item,
              isLiked,
              communityCount: counts,
              communityVotesEnabled,
            });
            const isCompared = compareIds.includes(item.arxivId);
            const isFocused = idx === focusedIndex;
            const isDormant = Math.abs(idx - focusedIndex) > FEED_RENDER_WINDOW;
            const isBriefOpen = expandedBriefIds.has(item.arxivId);
            const reason =
              feedMode === 'trending' ? reasonById.get(item.arxivId) : undefined;
            const displayTitle = briefing.paperTitle || stripLatex(item.title);
            const creator = item.orgName || item.authors[0] || UNKNOWN_CREATOR;
            const isTech = isTechFeedItem(item);
            const safeVisuals = briefing.visuals.filter(
              (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
            );
            const slides =
              slidesById.get(item.arxivId) ??
              buildCarouselSlides({ ...briefing, visuals: safeVisuals });
            const activeSlide = Math.max(
              0,
              Math.min(
                activeSlideById[item.arxivId] ?? 0,
                Math.max(0, slides.length - 1),
              ),
            );
            const computedReadTime = computeReadTime(slides.length);
            const palette = getDeckPalette(item.topic, item.arxivId);
            const deckStyle = getDeckStyleVars(palette) as CSSProperties;

            const activeSlideObj = slides[activeSlide];
            const isVideoActiveSlide =
              activeSlideObj?.kind === 'visual' && activeSlideObj.mediaKind === 'video';

            const authorLine =
              item.authors.length > 0
                ? `${item.authors[0]}${item.authors.length > 1 ? ' et al.' : ''}`
                : creator;

            const sourceLinks: SlideSourceLink[] = [];
            if (isTechFeedItem(item)) {
              if (item.url) {
                sourceLinks.push({
                  label: 'Article',
                  displayUrl: formatCleanDisplayUrl(item.url),
                  href: item.url,
                  onClick: () => {
                    fireSignal(item, 'open_pdf');
                    recordReadingMetric({ event: 'source_open', surface: feedSurface });
                  },
                });
              }
            } else if (item.url) {
              sourceLinks.push({
                label: 'Paper',
                displayUrl: formatCleanDisplayUrl(item.url),
                href: item.url,
                onClick: () => {
                  fireSignal(item, 'open_pdf');
                  recordReadingMetric({ event: 'source_open', surface: feedSurface });
                },
              });
            }
            if (item.githubRepo) {
              sourceLinks.push({
                label: 'Code',
                displayUrl: formatCleanDisplayUrl(item.githubRepo),
                href: item.githubRepo,
                onClick: () => {
                  fireSignal(item, 'open_code');
                  recordReadingMetric({ event: 'code_open', surface: feedSurface });
                },
              });
            }
            if (item.discussionUrl) {
              sourceLinks.push({
                label: 'HN',
                displayUrl:
                  item.numComments > 0
                    ? `${formatCleanDisplayUrl(item.discussionUrl)} (${item.numComments})`
                    : formatCleanDisplayUrl(item.discussionUrl),
                href: item.discussionUrl,
                onClick: () => fireSignal(item, 'brief'),
              });
            }

            return (
              <article
                key={item.arxivId}
                data-arxiv-id={item.arxivId}
                data-topic={topicSlug}
                style={deckStyle}
                ref={(el) => {
                  if (el) cardRefs.current.set(item.arxivId, el);
                  else cardRefs.current.delete(item.arxivId);
                }}
                className={`feed-post ${isFocused ? 'focused' : ''}`}
                onClick={() => {
                  if (focusedIndex !== idx) setRefreshAnchor(null);
                  setFocusedIndex(idx);
                }}
              >
                {/* Editorial Quanta Signal Header (No Instagram square profile avatar) */}
                <header className="post-header">
                  <div className="qf-signal-head">
                    <span
                      className="qf-signal-badge"
                      style={{ '--sig-accent': palette.mark, '--sig-glow': palette.glow } as CSSProperties}
                    >
                      <span className="qf-signal-dot" aria-hidden="true" />
                      {isTech ? 'TECH' : 'PAPER'}
                    </span>
                    <div className="post-creator-meta">
                      <span className="post-creator-name">{creator}</span>
                      <span className="post-creator-sub">
                        {item.topic} · {formatRelativeAge(item.publishedDate)}
                        {reason && <span className="post-reason-tag"> · {reason}</span>}
                      </span>
                    </div>
                  </div>

                  <div className="post-header-right">
                    {item.githubRepo && (
                      <a
                        href={item.githubRepo}
                        target="_blank"
                        rel="noreferrer"
                        className="post-code-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          fireSignal(item, 'open_code');
                          recordReadingMetric({ event: 'code_open', surface: feedSurface });
                        }}
                        title="Open code repository"
                      >
                        <Code2 size={12} />
                        <span>
                          {item.githubStars && item.githubStars > 0
                            ? formatCompactStars(item.githubStars)
                            : 'Code'}
                        </span>
                      </a>
                    )}

                    <div className="post-overflow-anchor">
                      <button
                        type="button"
                        className={`post-overflow-btn ${openCardMenuId === item.arxivId ? 'active' : ''}`}
                        aria-label={`More actions for ${displayTitle}`}
                        aria-expanded={openCardMenuId === item.arxivId}
                        aria-haspopup="menu"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenCardMenuId((cur) => (cur === item.arxivId ? null : item.arxivId));
                        }}
                      >
                        <MoreHorizontal size={17} />
                      </button>

                      {openCardMenuId === item.arxivId && (
                        <div
                          className="post-overflow-menu"
                          role="menu"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            role="menuitem"
                            className="post-overflow-item"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              openDeeperDrawer(item.arxivId, 'builder');
                            }}
                          >
                            <ArrowUpRight size={14} />
                            <span>Go Deeper</span>
                          </button>
                          {!isTechFeedItem(item) && (
                            <>
                              <button
                                type="button"
                                role="menuitem"
                                className="post-overflow-item"
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  toggleCompare(item.arxivId);
                                }}
                              >
                                <ArrowLeftRight size={14} />
                                <span>{isCompared ? 'Remove from Compare' : 'Compare paper'}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="post-overflow-item"
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  void handleCopyBibtex(item, displayTitle);
                                }}
                              >
                                <Copy size={14} />
                                <span>Copy BibTeX</span>
                              </button>
                            </>
                          )}
                          <a
                            href={isTechFeedItem(item) ? item.url : item.pdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            role="menuitem"
                            className="post-overflow-item"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              fireSignal(item, 'open_pdf');
                              recordReadingMetric({ event: 'source_open', surface: feedSurface });
                            }}
                          >
                            {isTechFeedItem(item) ? <ExternalLink size={14} /> : <FileText size={14} />}
                            <span>{isTechFeedItem(item) ? 'Open article' : 'Open arXiv PDF'}</span>
                          </a>
                          <button
                            type="button"
                            role="menuitem"
                            className="post-overflow-item post-overflow-item--muted"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              fireSignal(item, 'mute');
                              onNotify(`Showing fewer briefings like ${briefing.shortTitle}`);
                            }}
                          >
                            <X size={14} />
                            <span>Less like this</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </header>

                {/* 4:5 Portrait Editorial Carousel Stage */}
                {isDormant ? (
                  <div className="post-stage post-stage--dormant" aria-hidden="true" />
                ) : (
                <div
                  className={`post-stage ${isVideoActiveSlide ? 'post-stage--video-active' : ''}`}
                  onClick={(e) => {
                    if (slides.length <= 1) return;
                    const target = e.target as HTMLElement | null;
                    if (
                      target?.closest(
                        'button, a, video[controls], .post-carousel-arrow, .post-video-mute, .post-video-play-btn, [data-no-drag]',
                      )
                    ) {
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
                    const zoomUrl = target?.closest<HTMLElement>('[data-zoom-figure]')?.dataset
                      .zoomFigure;
                    if (zoomUrl && !(relX < 0.28 && activeSlide > 0)) {
                      openFigureLightbox(item.arxivId, safeVisuals, zoomUrl);
                      return;
                    }
                    if (relX < 0.28 && activeSlide > 0) {
                      scrollToCardSlide(item.arxivId, activeSlide - 1);
                    } else if (relX >= 0.28 && activeSlide < slides.length - 1) {
                      scrollToCardSlide(item.arxivId, activeSlide + 1);
                    }
                  }}
                >
                  {/* Segmented top progress bar */}
                  {slides.length > 1 && (
                    <div className="post-progress-bar" aria-hidden="true">
                      {slides.map((_, sIdx) => (
                        <span
                          key={sIdx}
                          className={`post-progress-seg ${
                            sIdx < activeSlide
                              ? 'is-done'
                              : sIdx === activeSlide
                                ? 'is-active'
                                : ''
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  {slides.length > 1 && activeSlide > 0 && (
                    <button
                      type="button"
                      className="post-carousel-arrow post-carousel-arrow--prev"
                      aria-label="Previous slide"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedIndex(idx);
                        scrollToCardSlide(item.arxivId, activeSlide - 1);
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                  )}

                  {slides.length > 1 && activeSlide < slides.length - 1 && (
                    <button
                      type="button"
                      className="post-carousel-arrow post-carousel-arrow--next"
                      aria-label="Next slide"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFocusedIndex(idx);
                        scrollToCardSlide(item.arxivId, activeSlide + 1);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}

                  <div
                    ref={(el) => attachCarouselTrack(item.arxivId, el)}
                    className="post-carousel-track"
                    onScroll={(e) => {
                      if (Date.now() < (programmaticScrollUntilRef.current[item.arxivId] ?? 0)) {
                        return;
                      }
                      const track = e.currentTarget;
                      const width = track.clientWidth;
                      if (!width) return;
                      const rawIdx = Math.round(track.scrollLeft / width);
                      const nextIdx = Math.max(
                        0,
                        Math.min(Math.max(0, slides.length - 1), rawIdx),
                      );
                      if (activeSlideRef.current[item.arxivId] !== nextIdx) {
                        setActiveSlideById((prev) => ({
                          ...prev,
                          [item.arxivId]: nextIdx,
                        }));
                        checkSlideSignals(item, nextIdx, slides);
                        emitReadingProgress(item, nextIdx, slides.length);
                      }
                    }}
                  >
                    {slides.map((slide, sIdx) => {
                      const isSlideDormant =
                        !focusedArxivId && Math.abs(sIdx - activeSlide) > (isFocused ? 1 : 0);
                      return (
                        <PaperSlide
                          key={sIdx}
                          slide={slide}
                          briefing={briefing}
                          dormant={isSlideDormant}
                          isActive={isFocused && activeSlide === sIdx}
                          hasNext={slides.length > 1}
                          coverCtaLabel={
                            slides.length > 1
                              ? `Next: ${getCarouselSlideLabel(slides[1])}`
                              : undefined
                          }
                          arxivId={item.arxivId}
                          displayTitle={displayTitle}
                          authorLine={authorLine}
                          slideIndex={sIdx}
                          slideCount={slides.length}
                          readTime={computedReadTime}
                          coverMotif={palette.motif}
                          sourceLinks={slide.kind === 'outro' ? sourceLinks : undefined}
                          onAdvance={() => {
                            setFocusedIndex(idx);
                            scrollToCardSlide(item.arxivId, 1);
                          }}
                          onZoomFigure={(mediaUrl) => openFigureLightbox(item.arxivId, safeVisuals, mediaUrl)}
                          onBrokenImage={markImageBroken}
                          outroActions={
                            <>
                              {!isTechFeedItem(item) && (
                                <a
                                  href={item.pdfUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="post-pill post-pill--primary"
                                  onClick={() => {
                                    fireSignal(item, 'open_pdf');
                                    recordReadingMetric({ event: 'source_open', surface: feedSurface });
                                  }}
                                >
                                  <FileText size={13} />
                                  <span>Read PDF</span>
                                </a>
                              )}
                              {!isTechFeedItem(item) && (
                                <>
                                  <button
                                    type="button"
                                    className="post-pill"
                                    onClick={() => void handleCopyBibtex(item, displayTitle)}
                                  >
                                    <Copy size={13} />
                                    <span>BibTeX</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="post-pill"
                                    onClick={() => toggleCompare(item.arxivId)}
                                  >
                                    <ArrowLeftRight size={13} />
                                    <span>{isCompared ? 'Comparing' : 'Compare'}</span>
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                className="post-pill"
                                onClick={() =>
                                  void handleSharePaper(item, activeSlide, slides.length)
                                }
                              >
                                <Share2 size={13} />
                                <span>Share</span>
                              </button>
                            </>
                          }
                        />
                      );
                    })}
                  </div>
                </div>
                )}

                {/* Clean Instagram-native Action Bar + 2-line Caption */}
                <div className="post-footer">
                  <footer className="ig-action-bar">
                    <div className="ig-action-left">
                      <button
                        type="button"
                        className={`ig-action-btn vote-quanta-btn ${isLiked ? 'active' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isLiked) fireSignal(item, 'upvote');
                          onToggleLike(item.arxivId);
                        }}
                        aria-label={voteInfo.quantaAriaLabel}
                        aria-pressed={isLiked}
                        title={voteInfo.quantaTitle}
                      >
                        <ArrowUp size={18} strokeWidth={2.1} />
                        <span>{voteInfo.quantaButtonText}</span>
                      </button>

                      {voteInfo.sourceBadgeText && (
                        <span
                          className="vote-source-pill"
                          aria-label={voteInfo.sourceAriaLabel}
                          title={voteInfo.sourceAriaLabel}
                        >
                          {voteInfo.sourceBadgeText}
                        </span>
                      )}

                      <button
                        type="button"
                        className={`ig-action-btn ${isBriefOpen ? 'active' : ''}`}
                        aria-expanded={isBriefOpen}
                        aria-label={`Toggle brief for ${displayTitle}`}
                        title="Quick brief (b)"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isBriefOpen) fireSignal(item, 'brief');
                          toggleBrief(item.arxivId);
                        }}
                      >
                        <Info size={18} strokeWidth={1.85} />
                      </button>

                      {isTechFeedItem(item) ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="ig-action-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'open_pdf');
                            recordReadingMetric({ event: 'source_open', surface: feedSurface });
                          }}
                          aria-label={`Read article: ${displayTitle}`}
                          title="Read article"
                        >
                          <ExternalLink size={17} strokeWidth={1.85} />
                        </a>
                      ) : (
                        <a
                          href={item.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="ig-action-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'open_pdf');
                            recordReadingMetric({ event: 'source_open', surface: feedSurface });
                          }}
                          aria-label={`Open PDF for ${displayTitle}`}
                          title="Open PDF"
                        >
                          <FileText size={17} strokeWidth={1.85} />
                        </a>
                      )}

                      {item.discussionUrl && (
                        <a
                          href={item.discussionUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="ig-action-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'brief');
                          }}
                          aria-label="Open Hacker News discussion"
                          title={
                            item.numComments > 0
                              ? `Hacker News (${item.numComments} comments)`
                              : 'Hacker News discussion'
                          }
                        >
                          <MessageSquare size={17} strokeWidth={1.85} />
                        </a>
                      )}

                      <button
                        type="button"
                        className="ig-action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleSharePaper(item, activeSlide, slides.length);
                        }}
                        aria-label={`Share ${displayTitle}`}
                        title="Share briefing (Shift+S)"
                      >
                        <Share2 size={17} strokeWidth={1.85} />
                      </button>

                      {slides.length > 1 && (
                        <span
                          className="ig-slide-counter"
                          aria-live={isFocused ? 'polite' : undefined}
                          aria-atomic="true"
                          aria-label={`Slide ${activeSlide + 1} of ${slides.length}`}
                        >
                          {activeSlide + 1} / {slides.length}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      className={`ig-action-btn ig-action-btn--save ${isSaved ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (savedPaper) {
                          onOpenPaper(savedPaper.id);
                        } else {
                          fireSignal(item, 'save');
                          saveItemAndTrack(item);
                        }
                      }}
                      aria-label={isSaved ? 'Open saved paper' : 'Save paper to library'}
                      title={isSaved ? 'Open in Saved Library' : 'Save paper (s)'}
                    >
                      {isSaved ? <BookmarkCheck size={19} /> : <Bookmark size={19} />}
                      {!voteInfo.isLocalOnly && (voteInfo.quantaSaveCount ?? 0) > 0 && (
                        <span className="post-bookmark-count">{voteInfo.quantaSaveCount}</span>
                      )}
                    </button>
                  </footer>

                  <div className="ig-post-meta-line">
                    <span>{slides.length} slides</span>
                    <span aria-hidden="true">·</span>
                    <span>{computedReadTime}</span>
                    {!isTechFeedItem(item) ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="ig-post-ref">arXiv:{item.arxivId}</span>
                      </>
                    ) : (
                      item.articleDomain && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="ig-post-ref">{item.articleDomain}</span>
                        </>
                      )
                    )}
                  </div>

                  <div className="ig-caption">
                    <p className={`ig-caption-body ${isBriefOpen ? 'is-expanded' : ''}`}>
                      <strong className="ig-caption-author">{creator}</strong>{' '}
                      <span>{briefing.gist || displayTitle}</span>
                    </p>
                    <button
                      type="button"
                      className="ig-caption-more"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isBriefOpen) fireSignal(item, 'brief');
                        toggleBrief(item.arxivId);
                      }}
                    >
                      {isBriefOpen ? 'less' : 'more'}
                    </button>
                  </div>
                </div>

                {/* Expandable Inline Brief & Builder Reality Panel */}
                {isBriefOpen && (
                  <div className="post-brief-panel">
                    <button
                      type="button"
                      className="post-brief-title-link"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDeeperDrawer(item.arxivId, 'builder');
                      }}
                    >
                      {displayTitle}
                    </button>

                    <div className="post-brief-specs">
                      <div className="post-brief-spec">
                        <span className="post-brief-spec-label">Code</span>
                        <span className="post-brief-spec-val">{briefing.builder.code}</span>
                      </div>
                      <div className="post-brief-spec">
                        <span className="post-brief-spec-label">Scope</span>
                        <span className="post-brief-spec-val">{briefing.builder.scope}</span>
                      </div>
                      <div className="post-brief-spec">
                        <span className="post-brief-spec-label">Baseline</span>
                        <span className="post-brief-spec-val">{briefing.builder.baseline}</span>
                      </div>
                      <div className="post-brief-spec">
                        <span className="post-brief-spec-label">Catch</span>
                        <span className="post-brief-spec-val">{briefing.builder.catch}</span>
                      </div>
                    </div>

                    <div className="post-brief-footer">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeeperDrawer(item.arxivId, 'builder');
                        }}
                      >
                        <span>Go Deeper</span>
                        <ArrowUpRight size={13} />
                      </button>
                      {!isTechFeedItem(item) && (
                        <button
                          type="button"
                          className={`btn btn-sm ${isCompared ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCompare(item.arxivId);
                          }}
                        >
                          <ArrowLeftRight size={13} />
                          <span>{isCompared ? 'Comparing' : 'Compare'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="post-outro-mute-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          fireSignal(item, 'mute');
                          onNotify(`Showing fewer briefings like ${briefing.shortTitle}`);
                        }}
                      >
                        Less like this
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {effectiveViewMode === 'scroll' &&
            !focusedArxivId &&
            renderedScrollItems.length > 0 && (
              <footer className="feed-pagination-footer" aria-live="polite">
                {hasMoreScrollItems && (
                  <div
                    ref={loadMoreSentinelRef}
                    className="feed-scroll-sentinel"
                    aria-hidden="true"
                  />
                )}
                {feedPagination?.loadingMore && !hasMoreLocalScroll ? (
                  <div className="feed-loading-more" role="status">
                    <RefreshCw size={14} className="spin" aria-hidden="true" />
                    <span>Loading older briefings…</span>
                  </div>
                ) : hasMoreScrollItems ? (
                  <div className="feed-load-more-block">
                    {feedPagination?.error && (
                      <p className="feed-load-more-error">{feedPagination.error}</p>
                    )}
                    <button
                      type="button"
                      className="feed-load-more-btn"
                      onClick={handleLoadMoreScroll}
                    >
                      <span>
                        Load more briefings
                        {remainingScrollDisplay > 0
                          ? ` (${remainingScrollDisplay} more)`
                          : ''}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="feed-end-card">
                    <span className="feed-end-kicker">Archive end</span>
                    <h3 className="feed-end-title">You&apos;re caught up</h3>
                    <p className="feed-end-copy">
                      Browsed all {visibleItems.length}{' '}
                      {visibleItems.length === 1 ? 'briefing' : 'briefings'}
                      {hasFeedScopeFilters || hasSearchQuery
                        ? ' matching this view.'
                        : ' in the feed.'}
                    </p>
                    <div className="feed-end-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (typeof window !== 'undefined') {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                          setFocusedIndex(0);
                        }}
                      >
                        <ArrowUp size={13} />
                        <span>Back to top</span>
                      </button>
                      {hasFeedScopeFilters || hasSearchQuery ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            if (hasSearchQuery) onSearchChange('');
                            setActiveTrack('All');
                            setSourceFilter('all');
                            setFeedMode('trending');
                          }}
                        >
                          <span>Show full archive</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={onOpenRadar}
                        >
                          <span>Open arXiv Radar</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </footer>
            )}

          {effectiveViewMode === 'scroll' &&
            focusedArxivId &&
            focusedItem &&
            relatedFocusedItems.length > 0 && (
              <section className="feed-related-reading" aria-label="Related reading">
                <div className="feed-related-head">
                  <h2 className="ig-rail-subhead">Related reading</h2>
                  <span className="ig-rail-count">More in {focusedItem.topic}</span>
                </div>
                <div className="feed-related-list">
                  {relatedFocusedItems.map((rel) => {
                    const relTitle =
                      briefingsById.get(rel.arxivId)?.paperTitle || stripLatex(rel.title);
                    const relSlidesCount =
                      slidesById.get(rel.arxivId)?.length ?? rel.deck?.slides.length ?? 4;
                    return (
                      <button
                        key={rel.arxivId}
                        type="button"
                        className="feed-related-item"
                        onClick={() => openDeeperDrawer(rel.arxivId, 'builder')}
                      >
                        <strong className="feed-related-item-title">{relTitle}</strong>
                        <span className="feed-related-item-meta">
                          {rel.orgName || rel.authors[0] || UNKNOWN_CREATOR} ·{' '}
                          {formatRelativeAge(rel.publishedDate)} · {relSlidesCount} slides
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
        </section>

        {/* Unboxed Editorial Right Index Rail (Desktop >= 1120px) */}
        <aside className="ig-right-rail" aria-label="Today on Quanta">
          {effectiveViewMode === 'swipe' ? (
            <>
              <div className="ig-rail-block">
                <div className="ig-rail-head-split">
                  <h2 className="ig-rail-subhead">Kept this session</h2>
                  <span className="ig-rail-count">
                    {swipeStats.save + swipeStats.must_read} kept · {swipeStats.pass} passed
                  </span>
                </div>
                {swipeStats.save + swipeStats.must_read === 0 ? (
                  <p className="ig-rail-copy">
                    Drag right to save a briefing, or tap the star for a high-priority must-read.
                  </p>
                ) : (
                  <ul className="rail-kept-list">
                    {swipeDecisions
                      .filter((d) => d.kind !== 'pass')
                      .slice(-6)
                      .reverse()
                      .map((d) => {
                        const keptItem = itemById.get(d.arxivId);
                        const keptPaper = savedPaperByArxiv.get(d.arxivId.toLowerCase().trim());
                        const label =
                          briefingsById.get(d.arxivId)?.shortTitle ?? keptItem?.title ?? d.arxivId;
                        return (
                          <li key={d.arxivId}>
                            <button
                              type="button"
                              className="rail-kept-btn"
                              disabled={!keptPaper}
                              onClick={() => keptPaper && onOpenPaper(keptPaper.id)}
                            >
                              {d.kind === 'must_read' ? (
                                <Star size={12} className="rail-kept-star" />
                              ) : (
                                <Bookmark size={12} />
                              )}
                              <span>{label}</span>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                )}
                {Object.keys(passedIds).length > 0 && (
                  <button type="button" className="tune-link-btn" onClick={handleReviewPassed}>
                    Review {Object.keys(passedIds).length} passed
                  </button>
                )}
              </div>

              <div className="ig-rail-block">
                <h3 className="ig-rail-subhead">Triage keys</h3>
                <div className="rail-kbd-grid">
                  <span><kbd>←</kbd> pass</span>
                  <span><kbd>→</kbd> save</span>
                  <span><kbd>↑</kbd> must read</span>
                  <span><kbd>Space</kbd> next slide</span>
                  <span><kbd>z</kbd> undo</span>
                  <span><kbd>o</kbd> details</span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="ig-rail-block">
                <h2 className="ig-rail-title">Today on Quanta</h2>
                <p className="ig-rail-copy">
                  Visual briefings of trending AI papers, lab engineering posts, and Hacker News.
                </p>
                <div className="ig-stat-grid">
                  <div className="ig-stat-card">
                    <span className="ig-stat-label">Full decks</span>
                    <strong className="ig-stat-value">{archiveDeckTotal}</strong>
                  </div>
                  <div className="ig-stat-card">
                    <span className="ig-stat-label">Other stories</span>
                    <strong className="ig-stat-value">{catalogCounts.otherStoriesCount}</strong>
                  </div>
                </div>
                {(hasFeedScopeFilters ||
                  hasSearchQuery ||
                  renderedScrollItems.length < archiveCatalogTotal) && (
                  <span className="ig-rail-count">
                    {hasFeedScopeFilters || hasSearchQuery
                      ? `Showing ${catalogCounts.visibleFeedCount} matching (${archiveCatalogTotal} in archive)`
                      : `Showing ${renderedScrollItems.length} of ${archiveCatalogTotal} in Feed`}
                  </span>
                )}
                <button type="button" className="feed-radar-row" onClick={onOpenRadar}>
                  <span>arXiv Radar</span>
                  <span>{radarSummaryLabel}</span>
                </button>
              </div>

              {renderDailyPicksBlock('rail')}

              {(items.length > 0 ||
                pulseResult.freshItems.length > 0 ||
                pulseResult.popularItems.length > 0) && (
                <div className="ig-rail-block">
                  <div className="ig-rail-head-split">
                    <h3 className="ig-rail-subhead">Today&apos;s Pulse</h3>
                    <span className="ig-rail-count">Last 24h</span>
                  </div>
                  {pulseResult.freshItems.length > 0 ? (
                    <div className="ig-top-list">
                      {pulseResult.freshItems.map((entry, rankIdx) => {
                        const topItem = entry.item;
                        const pal = getDeckPalette(topItem.topic, topItem.arxivId);
                        const count =
                          slidesById.get(topItem.arxivId)?.length ??
                          topItem.deck?.slides.length ??
                          4;
                        return (
                          <button
                            key={topItem.arxivId}
                            type="button"
                            className="ig-top-row"
                            onClick={() => handleJumpToItem(topItem)}
                          >
                            <span
                              className="qf-pulse-rank"
                              style={{ '--sig-accent': pal.mark, '--sig-glow': pal.glow } as CSSProperties}
                              aria-hidden="true"
                            >
                              {String(rankIdx + 1).padStart(2, '0')}
                            </span>
                            <span className="ig-top-meta">
                              <strong className="ig-top-title">{stripLatex(topItem.title)}</strong>
                              <span className="ig-top-sub">
                                {topItem.topic} · {formatRelativeAge(topItem.publishedDate)} · {count} slides
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="ig-rail-copy">No fresh drops in the last 24h</p>
                  )}
                </div>
              )}

              {pulseResult.popularItems.length > 0 && (
                <div className="ig-rail-block feed-pulse-popular">
                  <div className="ig-rail-head-split">
                    <h3 className="ig-rail-subhead">Popular</h3>
                    <span className="ig-rail-count">Earlier</span>
                  </div>
                  <div className="ig-top-list">
                    {pulseResult.popularItems.map((entry, rankIdx) => {
                      const popItem = entry.item;
                      const pal = getDeckPalette(popItem.topic, popItem.arxivId);
                      const count =
                        slidesById.get(popItem.arxivId)?.length ??
                        popItem.deck?.slides.length ??
                        4;
                      return (
                        <button
                          key={popItem.arxivId}
                          type="button"
                          className="ig-top-row"
                          onClick={() => handleJumpToItem(popItem)}
                        >
                          <span
                            className="qf-pulse-rank"
                            style={{ '--sig-accent': pal.mark, '--sig-glow': pal.glow } as CSSProperties}
                            aria-hidden="true"
                          >
                            {String(rankIdx + 1).padStart(2, '0')}
                          </span>
                          <span className="ig-top-meta">
                            <strong className="ig-top-title">{stripLatex(popItem.title)}</strong>
                            <span className="ig-top-sub">
                              {popItem.topic} · {formatRelativeAge(popItem.publishedDate)} · {count} slides
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="ig-rail-block">
                <h3 className="ig-rail-subhead">Browse by topic</h3>
                <div className="ig-topic-pills">
                  {visibleTracks
                    .filter((t) => t !== 'All')
                    .map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        className={`ig-topic-pill ${activeTrack === topic ? 'active' : ''}`}
                        onClick={() =>
                          setActiveTrack((prev) => (prev === topic ? 'All' : topic))
                        }
                      >
                        {topic}
                      </button>
                    ))}
                </div>
              </div>

              {smartMatchups.length > 0 && (
                <div className="ig-rail-block">
                  <h3 className="ig-rail-subhead">Head-to-head compare</h3>
                  <div className="ig-matchup-list">
                    {smartMatchups.slice(0, 2).map((pair, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="ig-matchup-link"
                        onClick={() => {
                          setCompareIds([pair.a.arxivId, pair.b.arxivId]);
                          setCompareModalOpen(true);
                        }}
                      >
                        <ArrowLeftRight size={13} aria-hidden="true" />
                        <span>
                          {briefingsById.get(pair.a.arxivId)?.shortTitle ?? pair.a.title}
                          {' vs '}
                          {briefingsById.get(pair.b.arxivId)?.shortTitle ?? pair.b.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ig-rail-foot">
                <button type="button" className="ig-rail-foot-link" onClick={onOpenRadar}>
                  Radar{unreadRadarCount > 0 ? ` (${unreadRadarCount})` : ''}
                </button>
                <span aria-hidden="true">·</span>
                {onOpenSaved && (
                  <>
                    <button type="button" className="ig-rail-foot-link" onClick={onOpenSaved}>
                      Saved ({totalPapersCount})
                    </button>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>
                  <kbd>j</kbd>/<kbd>k</kbd> · <kbd>←</kbd>/<kbd>→</kbd>
                </span>
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Floating Compare Dock when 1 paper is staged */}
      {compareIds.length === 1 && compareItemA && !compareModalOpen && (
        <div className="compare-dock" role="region" aria-label="Compare queue">
          <div className="compare-dock-info">
            <ArrowLeftRight size={15} />
            <span>
              <strong>1/2 staged:</strong>{' '}
              {compareBriefA?.shortTitle ?? compareItemA.title}
            </span>
          </div>
          <div className="compare-dock-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => openQuickPair(compareItemA.arxivId)}
            >
              Quick Pair
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setCompareIds([])}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Side-by-Side SOTA Compare Modal */}
      {compareModalOpen && compareItemA && compareItemB && compareBriefA && compareBriefB && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="compare-modal-title"
          onClick={() => setCompareModalOpen(false)}
        >
          <div
            id="compare-modal"
            className="modal-card compare-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="compare-modal-title" className="modal-title">
                Side-by-Side Compare
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCompareIds([compareItemB.arxivId, compareItemA.arxivId])}
                >
                  <ArrowLeftRight size={13} />
                  <span>Swap</span>
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setCompareModalOpen(false)}
                  aria-label="Close compare modal"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="compare-table-wrap">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th>Dimension</th>
                    <th>
                      <div className="compare-paper-head">
                        <span className="compare-paper-meta">
                          {compareItemA.topic} ·{' '}
                          {isTechFeedItem(compareItemA)
                            ? compareItemA.sourceName || compareItemA.articleDomain || 'Tech'
                            : `arXiv:${compareItemA.arxivId}`}
                        </span>
                        <strong>{compareBriefA.hookHeadline}</strong>
                      </div>
                    </th>
                    <th>
                      <div className="compare-paper-head">
                        <span className="compare-paper-meta">
                          {compareItemB.topic} ·{' '}
                          {isTechFeedItem(compareItemB)
                            ? compareItemB.sourceName || compareItemB.articleDomain || 'Tech'
                            : `arXiv:${compareItemB.arxivId}`}
                        </span>
                        <strong>{compareBriefB.hookHeadline}</strong>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>Headline Metric</th>
                    <td>
                      {compareBriefA.metric ? (
                        <>
                          <strong>{compareBriefA.metric.value}</strong> — {compareBriefA.metric.label}
                        </>
                      ) : (
                        compareBriefA.gist
                      )}
                    </td>
                    <td>
                      {compareBriefB.metric ? (
                        <>
                          <strong>{compareBriefB.metric.value}</strong> — {compareBriefB.metric.label}
                        </>
                      ) : (
                        compareBriefB.gist
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th>Core Approach</th>
                    <td>
                      {compareBriefA.compare
                        ? `${compareBriefA.compare.after.label}: ${compareBriefA.compare.after.text}`
                        : compareBriefA.approachSummary}
                    </td>
                    <td>
                      {compareBriefB.compare
                        ? `${compareBriefB.compare.after.label}: ${compareBriefB.compare.after.text}`
                        : compareBriefB.approachSummary}
                    </td>
                  </tr>
                  <tr>
                    <th>Prior Baseline</th>
                    <td>
                      {compareBriefA.compare
                        ? `${compareBriefA.compare.before.label}: ${compareBriefA.compare.before.text}`
                        : compareBriefA.baselineSummary}
                    </td>
                    <td>
                      {compareBriefB.compare
                        ? `${compareBriefB.compare.before.label}: ${compareBriefB.compare.before.text}`
                        : compareBriefB.baselineSummary}
                    </td>
                  </tr>
                  <tr>
                    <th>Code & Scope</th>
                    <td>
                      <div>{compareBriefA.builder.code}</div>
                      <div className="compare-muted">{compareBriefA.builder.scope}</div>
                    </td>
                    <td>
                      <div>{compareBriefB.builder.code}</div>
                      <div className="compare-muted">{compareBriefB.builder.scope}</div>
                    </td>
                  </tr>
                  <tr>
                    <th>Catch / Risk</th>
                    <td>{compareBriefA.builder.catch}</td>
                    <td>{compareBriefB.builder.catch}</td>
                  </tr>
                  <tr>
                    <th>Actions</th>
                    <td>
                      <div className="compare-cell-actions">
                        <a
                          href={isTechFeedItem(compareItemA) ? compareItemA.url : compareItemA.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            fireSignal(compareItemA, 'open_pdf');
                            recordReadingMetric({ event: 'source_open', surface: feedSurface });
                          }}
                        >
                          {isTechFeedItem(compareItemA) ? (
                            <ExternalLink size={13} />
                          ) : (
                            <FileText size={13} />
                          )}
                          <span>{isTechFeedItem(compareItemA) ? 'Read' : 'PDF'}</span>
                        </a>
                        {compareItemA.githubRepo && (
                          <a
                            href={compareItemA.githubRepo}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              fireSignal(compareItemA, 'open_code');
                              recordReadingMetric({ event: 'code_open', surface: feedSurface });
                            }}
                          >
                            <Code2 size={13} />
                            <span>Repo</span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            const existing = savedPaperByArxiv.get(
                              compareItemA.arxivId.toLowerCase(),
                            );
                            if (existing) onOpenPaper(existing.id);
                            else {
                              fireSignal(compareItemA, 'save');
                              saveItemAndTrack(compareItemA);
                            }
                          }}
                        >
                          {savedPaperByArxiv.has(compareItemA.arxivId.toLowerCase())
                            ? 'Open Saved'
                            : 'Save'}
                        </button>
                      </div>
                    </td>
                    <td>
                      <div className="compare-cell-actions">
                        <a
                          href={isTechFeedItem(compareItemB) ? compareItemB.url : compareItemB.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            fireSignal(compareItemB, 'open_pdf');
                            recordReadingMetric({ event: 'source_open', surface: feedSurface });
                          }}
                        >
                          {isTechFeedItem(compareItemB) ? (
                            <ExternalLink size={13} />
                          ) : (
                            <FileText size={13} />
                          )}
                          <span>{isTechFeedItem(compareItemB) ? 'Read' : 'PDF'}</span>
                        </a>
                        {compareItemB.githubRepo && (
                          <a
                            href={compareItemB.githubRepo}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              fireSignal(compareItemB, 'open_code');
                              recordReadingMetric({ event: 'code_open', surface: feedSurface });
                            }}
                          >
                            <Code2 size={13} />
                            <span>Repo</span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            const existing = savedPaperByArxiv.get(
                              compareItemB.arxivId.toLowerCase(),
                            );
                            if (existing) onOpenPaper(existing.id);
                            else {
                              fireSignal(compareItemB, 'save');
                              saveItemAndTrack(compareItemB);
                            }
                          }}
                        >
                          {savedPaperByArxiv.has(compareItemB.arxivId.toLowerCase())
                            ? 'Open Saved'
                            : 'Save'}
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setCompareIds([]);
                  setCompareModalOpen(false);
                }}
              >
                Clear Pair
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setCompareModalOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Go Deeper Slide-Over Drawer */}
      {deeperItem && deeperBriefing && (
        <div
          className="deeper-backdrop"
          onClick={() => setDeeperArxivId(null)}
        >
          <aside
            id="feed-preview-pane"
            className="deeper-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Go Deeper paper details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="deeper-drawer-header">
              <div className="deeper-drawer-meta">
                <span>{deeperItem.topic}</span>
                <span>·</span>
                <span>
                  {isTechFeedItem(deeperItem)
                    ? deeperItem.sourceName || deeperItem.articleDomain || 'Tech'
                    : `arXiv:${deeperItem.arxivId}`}
                </span>
                <span>·</span>
                <span>{formatShortDate(deeperItem.publishedDate)}</span>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setDeeperArxivId(null)}
                aria-label="Close drawer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="deeper-drawer-title-block">
              <h2>{deeperItem.title}</h2>
              {deeperBriefing.hookHeadline.trim().toLowerCase() !==
                deeperItem.title.trim().toLowerCase() && (
                <p className="deeper-drawer-hook">{deeperBriefing.hookHeadline}</p>
              )}

              <div className="deeper-quick-links">
                {isTechFeedItem(deeperItem) ? (
                  <a
                    href={deeperItem.url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      fireSignal(deeperItem, 'open_pdf');
                      recordReadingMetric({ event: 'source_open', surface: feedSurface });
                    }}
                  >
                    <ExternalLink size={13} />
                    <span>Read Article</span>
                  </a>
                ) : (
                  <a
                    href={deeperItem.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      fireSignal(deeperItem, 'open_pdf');
                      recordReadingMetric({ event: 'source_open', surface: feedSurface });
                    }}
                  >
                    <FileText size={13} />
                    <span>PDF</span>
                  </a>
                )}
                {deeperItem.discussionUrl && (
                  <a
                    href={deeperItem.discussionUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                    onClick={() => fireSignal(deeperItem, 'brief')}
                  >
                    <MessageSquare size={13} />
                    <span>
                      {deeperItem.numComments > 0
                        ? `HN Thread (${deeperItem.numComments})`
                        : 'HN Thread'}
                    </span>
                  </a>
                )}
                {deeperItem.githubRepo && (
                  <a
                    href={deeperItem.githubRepo}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      fireSignal(deeperItem, 'open_code');
                      recordReadingMetric({ event: 'code_open', surface: feedSurface });
                    }}
                  >
                    <Code2 size={13} />
                    <span>GitHub</span>
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => toggleCompare(deeperItem.arxivId)}
                >
                  <ArrowLeftRight size={13} />
                  <span>
                    {compareIds.includes(deeperItem.arxivId) ? 'Comparing' : 'Compare'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const slides = slidesById.get(deeperItem.arxivId);
                    void handleSharePaper(
                      deeperItem,
                      activeSlideById[deeperItem.arxivId] ?? 0,
                      slides?.length ?? 1,
                    );
                  }}
                >
                  <Share2 size={13} />
                  <span>Share</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    if (deeperSavedPaper) {
                      setDeeperArxivId(null);
                      onOpenPaper(deeperSavedPaper.id);
                    } else {
                      fireSignal(deeperItem, 'save');
                      saveItemAndTrack(deeperItem);
                    }
                  }}
                >
                  {deeperSavedPaper ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
                  <span>{deeperSavedPaper ? 'Open in Library' : 'Save'}</span>
                </button>
              </div>
            </div>

            <div className="deeper-tabs" role="tablist" aria-label="Deep inspection tabs">
              <button
                type="button"
                role="tab"
                aria-selected={deeperTab === 'builder'}
                className={`deeper-tab ${deeperTab === 'builder' ? 'active' : ''}`}
                onClick={() => setDeeperTab('builder')}
              >
                Builder
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deeperTab === 'visuals'}
                className={`deeper-tab ${deeperTab === 'visuals' ? 'active' : ''}`}
                onClick={() => setDeeperTab('visuals')}
              >
                Visuals ({deeperBriefing.visuals.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deeperTab === 'source'}
                className={`deeper-tab ${deeperTab === 'source' ? 'active' : ''}`}
                onClick={() => setDeeperTab('source')}
              >
                Source & Save
              </button>
            </div>

            <div className="deeper-body">
              {deeperTab === 'builder' && (
                <div className="deeper-section-stack">
                  <div className="builder-spec-grid">
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Code & Artifacts</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.code}</span>
                    </div>
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Eval Scope</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.scope}</span>
                    </div>
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Claim vs Baseline</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.baseline}</span>
                    </div>
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Primary Catch</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.catch}</span>
                    </div>
                  </div>

                  {deeperBriefing.results && (
                    <section className="deeper-block">
                      <h3>{deeperBriefing.results.heading}</h3>
                      <DeckResultsTable
                        columns={deeperBriefing.results.columns}
                        rows={deeperBriefing.results.rows}
                        footnote={deeperBriefing.results.footnote}
                        takeawayLabel={deeperBriefing.results.takeawayLabel}
                        takeaway={deeperBriefing.results.takeaway}
                        source={deeperBriefing.results.source}
                        sourceUrl={
                          deeperBriefing.results.sourceUrl ?? deeperEvidence?.primarySourceUrl
                        }
                        differentSetup={
                          deeperBriefing.results.differentSetup ?? deeperEvidence?.differentSetup
                        }
                        reportedBy={
                          deeperBriefing.results.reportedBy ?? deeperEvidence?.reportedBy
                        }
                        variant="drawer"
                      />
                    </section>
                  )}

                  {deeperEvidence && (
                    <section className="deeper-block evidence-card" aria-label="Evidence and provenance">
                      <div className="evidence-card-head">
                        <h3>Evidence &amp; Provenance</h3>
                        {deeperEvidence.reportedByLabel && (
                          <span className="evidence-provenance-badge">
                            {deeperEvidence.reportedByLabel}
                          </span>
                        )}
                      </div>

                      {deeperBriefing.metric && (
                        <p className="evidence-headline-metric">
                          <strong>{deeperBriefing.metric.value}</strong>
                          {deeperBriefing.metric.label ? ` — ${deeperBriefing.metric.label}` : ''}
                          {deeperEvidence.improvementDelta
                            ? ` (${deeperEvidence.improvementDelta})`
                            : ''}
                        </p>
                      )}

                      {(deeperEvidence.baseline || deeperBriefing.builder.baseline) && (
                        <p className="evidence-card-meta">
                          <strong>Baseline:</strong>{' '}
                          {deeperEvidence.baseline || deeperBriefing.builder.baseline}
                        </p>
                      )}

                      {deeperEvidence.setup && (
                        <p className="evidence-card-meta">
                          <strong>Setup:</strong> {deeperEvidence.setup}
                        </p>
                      )}

                      {deeperEvidence.differentSetup && (
                        <p className="evidence-warning" role="note">
                          {deeperEvidence.setupWarning ||
                            'Different test setups — baselines cannot be compared directly.'}
                        </p>
                      )}

                      <div className="evidence-card-actions">
                        {(deeperEvidence.primarySourceUrl ?? deeperEvidence.fallbackUrl) && (
                          <a
                            href={deeperEvidence.primarySourceUrl ?? deeperEvidence.fallbackUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              fireSignal(deeperItem, 'open_pdf');
                              recordReadingMetric({ event: 'source_open', surface: feedSurface });
                            }}
                          >
                            <ExternalLink size={12} aria-hidden="true" />
                            <span>{deeperEvidence.primarySourceLabel}</span>
                          </a>
                        )}
                        <a
                          href={deeperCorrectionUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="evidence-correction-link"
                        >
                          Suggest a correction
                        </a>
                      </div>
                    </section>
                  )}

                  {deeperBriefing.steps ? (
                    <section className="deeper-block">
                      <h3>{deeperBriefing.steps.heading}</h3>
                      <ul className="glance-bullets">
                        {deeperBriefing.steps.steps.map((st, i) => (
                          <li key={i} className="glance-bullet-row">
                            <span className="glance-bullet-num">0{i + 1}</span>
                            <div className="glance-bullet-copy">
                              <strong>{st.title}</strong> <span>{st.text}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : (
                    deeperBriefing.allBullets.length > 0 && (
                      <section className="deeper-block">
                        <h3>Key Takeaways</h3>
                        <ul className="glance-bullets">
                          {deeperBriefing.allBullets.map((b, i) => (
                            <li key={i} className="glance-bullet-row">
                              <span className="glance-bullet-num">0{i + 1}</span>
                              <div className="glance-bullet-copy">
                                <strong>{b.lead}</strong> <span>{b.text}</span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )
                  )}

                  {deeperBriefing.equation && (
                    <section className="deeper-block">
                      <h3>{deeperBriefing.equation.heading}</h3>
                      <div className="deeper-eq-box">
                        <EquationMath latex={deeperBriefing.equation.latex} displayMode />
                      </div>
                      <p className="deeper-prose">{deeperBriefing.equation.meaning}</p>
                    </section>
                  )}

                  {deeperBriefing.compare && (
                    <section className="deeper-block">
                      <h3>{deeperBriefing.compare.heading}</h3>
                      <div className="builder-delta-grid">
                        <div className="builder-delta-col">
                          <span className="builder-delta-label">
                            {deeperBriefing.compare.before.label}
                          </span>
                          <p>{deeperBriefing.compare.before.text}</p>
                        </div>
                        <div className="builder-delta-col builder-delta-col--after">
                          <span className="builder-delta-label">
                            {deeperBriefing.compare.after.label}
                          </span>
                          <p>{deeperBriefing.compare.after.text}</p>
                        </div>
                      </div>
                      {deeperBriefing.compare.takeaway && (
                        <p className="deeper-takeaway">{deeperBriefing.compare.takeaway}</p>
                      )}
                    </section>
                  )}

                  {deeperBriefing.limitations.length > 0 && (
                    <section className="deeper-block">
                      <h3>Limitations & Caveats</h3>
                      <ul className="glance-bullets">
                        {deeperBriefing.limitations.map((lim, i) => (
                          <li key={i} className="glance-bullet-row">
                            <span className="glance-bullet-num">0{i + 1}</span>
                            <div className="glance-bullet-copy">
                              <strong>{lim.lead}</strong> <span>{lim.text}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                      {deeperBriefing.bestUsedWhen && (
                        <p className="deeper-takeaway">{deeperBriefing.bestUsedWhen}</p>
                      )}
                    </section>
                  )}

                  {deeperBriefing.outroPoints && deeperBriefing.outroPoints.length > 0 ? (
                    <section className="deeper-block">
                      <h3>Why It Matters</h3>
                      <ul className="glance-bullets">
                        {deeperBriefing.outroPoints.map((pt, i) => (
                          <li key={i} className="glance-bullet-row">
                            <span className="glance-bullet-num">—</span>
                            <div className="glance-bullet-copy">
                              <span>{pt}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : (
                    deeperBriefing.whyItMatters &&
                    deeperBriefing.whyItMatters.trim().toLowerCase() !==
                      deeperBriefing.builder.baseline.trim().toLowerCase() && (
                      <section className="deeper-block">
                        <h3>Why It Matters</h3>
                        <p className="deeper-prose">{deeperBriefing.whyItMatters}</p>
                      </section>
                    )
                  )}
                </div>
              )}

              {deeperTab === 'visuals' && (
                <div className="deeper-visuals-list">
                  {deeperBriefing.visuals.length === 0 ? (
                    <div className="empty-state">
                      {isTechFeedItem(deeperItem) ? <ExternalLink size={24} /> : <FileText size={24} />}
                      <h4>
                        {isTechFeedItem(deeperItem)
                          ? 'No preview image attached'
                          : 'No author visuals attached'}
                      </h4>
                      <p>
                        {isTechFeedItem(deeperItem)
                          ? 'Open the original announcement to view charts, benchmarks, and screenshots.'
                          : 'This paper has no curated HTML figures or demo videos yet. Open the PDF to inspect plots and tables.'}
                      </p>
                      <a
                        href={isTechFeedItem(deeperItem) ? deeperItem.url : deeperItem.pdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          fireSignal(deeperItem, 'open_pdf');
                          recordReadingMetric({ event: 'source_open', surface: feedSurface });
                        }}
                      >
                        {isTechFeedItem(deeperItem) ? 'Read Article' : 'Open PDF'}
                      </a>
                    </div>
                  ) : (
                    deeperBriefing.visuals.map((v, vIdx) => (
                      <figure key={vIdx} className="deeper-visual-figure">
                        {v.mediaKind === 'video' ? (
                          <CarouselVideo
                            src={v.mediaUrl}
                            label={v.tag}
                            variant="drawer"
                            isActiveSlide
                          />
                        ) : (
                          <button
                            type="button"
                            className="exhibition-plate exhibition-plate--clickable"
                            onClick={() => {
                              const imgIdx = deeperBriefing.visuals
                                .filter((item) => item.mediaKind === 'image')
                                .findIndex((item) => item.mediaUrl === v.mediaUrl);
                              setLightboxState({
                                arxivId: deeperItem.arxivId,
                                visualIndex: Math.max(0, imgIdx),
                              });
                            }}
                          >
                            <img src={v.mediaUrl} alt={v.caption || v.heading} loading="lazy" />
                            <span className="exhibition-zoom-hint">{v.tag}</span>
                          </button>
                        )}
                        <figcaption>
                          <strong>{v.heading}</strong>
                          {v.caption && <span>{v.caption}</span>}
                        </figcaption>
                      </figure>
                    ))
                  )}
                </div>
              )}

              {deeperTab === 'source' && (
                <div className="deeper-section-stack">
                  <section className="deeper-block">
                    <h3>{isTechFeedItem(deeperItem) ? 'Publisher & Author' : 'Authors'}</h3>
                    <p className="deeper-prose">
                      {deeperItem.authors.length > 0
                        ? deeperItem.authors.join(', ')
                        : deeperItem.sourceName || 'Authors unlisted'}
                    </p>
                  </section>

                  <section className="deeper-block">
                    <h3>{isTechFeedItem(deeperItem) ? 'Summary' : 'Abstract'}</h3>
                    <p className="deeper-prose">{deeperItem.abstract}</p>
                  </section>

                  <section className="deeper-block">
                    <h3>External Links</h3>
                    <div className="deeper-quick-links">
                      {isTechFeedItem(deeperItem) ? (
                        <>
                          <a
                            href={deeperItem.url}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              fireSignal(deeperItem, 'open_pdf');
                              recordReadingMetric({ event: 'source_open', surface: feedSurface });
                            }}
                          >
                            <ExternalLink size={13} />
                            <span>
                              {deeperItem.articleDomain
                                ? `Read on ${deeperItem.articleDomain}`
                                : 'Original Article'}
                            </span>
                          </a>
                          {deeperItem.discussionUrl && (
                            <a
                              href={deeperItem.discussionUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-secondary btn-sm"
                            >
                              <MessageSquare size={13} />
                              <span>
                                {deeperItem.numComments > 0
                                  ? `HN Discussion (${deeperItem.numComments})`
                                  : 'HN Discussion'}
                              </span>
                            </a>
                          )}
                        </>
                      ) : (
                        <>
                          <a
                            href={deeperItem.url}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              fireSignal(deeperItem, 'open_pdf');
                              recordReadingMetric({ event: 'source_open', surface: feedSurface });
                            }}
                          >
                            <ExternalLink size={13} />
                            <span>arXiv Page</span>
                          </a>
                          <a
                            href={`https://huggingface.co/papers/${deeperItem.arxivId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              recordReadingMetric({ event: 'source_open', surface: feedSurface })
                            }
                          >
                            <ExternalLink size={13} />
                            <span>HF Discussion</span>
                          </a>
                        </>
                      )}
                    </div>
                  </section>

                  <section className="deeper-block">
                    <h3>Save to Library</h3>
                    {deeperSavedPaper ? (
                      <div className="deeper-saved-row">
                        <span>
                          Already saved under{' '}
                          <strong>{STATUS_LABELS[deeperSavedPaper.status]}</strong>.
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setDeeperArxivId(null);
                            onOpenPaper(deeperSavedPaper.id);
                          }}
                        >
                          Edit Notes & Links
                        </button>
                      </div>
                    ) : (
                      <form
                        className="deeper-save-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          fireSignal(deeperItem, 'save');
                          saveItemAndTrack(deeperItem, {
                            status: saveStatus,
                            collectionIds: saveCollectionId ? [saveCollectionId] : [],
                            notes: saveNote.trim(),
                          });
                        }}
                      >
                        <div className="deeper-save-row">
                          <label>
                            <span>Reading Status</span>
                            <select
                              className="select"
                              value={saveStatus}
                              onChange={(e) => setSaveStatus(e.target.value as ReadingStatus)}
                            >
                              {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label>
                            <span>Collection</span>
                            <select
                              className="select"
                              value={saveCollectionId}
                              onChange={(e) => setSaveCollectionId(e.target.value)}
                            >
                              <option value="">None</option>
                              {collections.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <label>
                          <span>Quick Note</span>
                          <textarea
                            rows={3}
                            className="textarea"
                            placeholder="Why is this relevant to your work?"
                            value={saveNote}
                            onChange={(e) => setSaveNote(e.target.value)}
                          />
                        </label>

                        <button type="submit" className="btn btn-primary btn-sm">
                          <BookmarkPlus size={14} />
                          <span>Save with Note</span>
                        </button>
                      </form>
                    )}
                  </section>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Full Figure Lightbox */}
      {lightboxState && activeLightboxVisual && (
        <div
          className="figure-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Inspect figure"
          onClick={() => setLightboxState(null)}
        >
          <div className="figure-lightbox" onClick={(e) => e.stopPropagation()}>
            <div className="figure-lightbox-bar">
              <span>{activeLightboxVisual.heading}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {lightboxVisuals.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label="Previous visual"
                      onClick={() =>
                        setLightboxState((prev) =>
                          prev
                            ? {
                                ...prev,
                                visualIndex:
                                  (prev.visualIndex - 1 + lightboxVisuals.length) %
                                  lightboxVisuals.length,
                              }
                            : null,
                        )
                      }
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="figure-lightbox-count">
                      {lightboxState.visualIndex + 1} / {lightboxVisuals.length}
                    </span>
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label="Next visual"
                      onClick={() =>
                        setLightboxState((prev) =>
                          prev
                            ? {
                                ...prev,
                                visualIndex: (prev.visualIndex + 1) % lightboxVisuals.length,
                              }
                            : null,
                        )
                      }
                    >
                      <ChevronRight size={16} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Close figure zoom"
                  onClick={() => setLightboxState(null)}
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="figure-lightbox-stage">
              <img
                src={activeLightboxVisual.mediaUrl}
                alt={activeLightboxVisual.caption || activeLightboxVisual.heading}
              />
            </div>

            {activeLightboxVisual.caption && (
              <p className="figure-lightbox-caption">{activeLightboxVisual.caption}</p>
            )}
          </div>
        </div>
      )}

    </div>
  );
}

export default FeedView;
