import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  GalleryVerticalEnd,
  Info,
  Layers,
  Layers2,
  MessageSquare,
  Radar,
  RefreshCw,
  Share2,
  SlidersHorizontal,
  Rows3,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  STATUS_LABELS,
  type Collection,
  type Paper,
  type RadarWatch,
  type ReadingStatus,
  type TastePreset,
  type TasteProfile,
  type TasteSignalKind,
  type TrendingPaper,
} from '../types/paper';
import type { AddPaperOptions } from '../state/useTrackerStore';
import {
  normalizeCanonicalArxivId,
  type PaperCommunityCounts,
} from '../services/votesApi';
import { isTechFeedItem } from '../services/techFeedApi';
import {
  buildPostShareUrl,
  getFallbackExternalUrlForPostId,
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
import {
  getTopLearnedInterests,
  rankForYouFeed,
} from '../services/feedRanker';
import {
  SWIPE_BATCH_SIZE,
  SWIPE_PINNED_HEAD,
  SWIPE_RERANK_EVERY,
  SWIPE_RERANK_NOTICE_MIN_LEFT,
  buildSwipeDeck,
  hasSavedFeedViewMode,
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
import { CoachMark } from './CoachMark';
import { useHint, useLearnHint } from '../state/hints';
import type { SwipeSessionStats } from './SwipeDeck';

// Only people who open Swipe mode download the card stack.
const SwipeDeck = lazy(() => import('./SwipeDeck').then((m) => ({ default: m.SwipeDeck })));
import {
  formatCompactStars,
  formatRelativeAge,
  formatShortDate,
  getMonogram,
  UNKNOWN_CREATOR,
} from './feedFormat';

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
  totalPapersCount?: number;
  statusCounts?: Record<ReadingStatus, number>;
  searchQuery: string;
  focusedArxivId?: string | null;
  focusedSlideIndex?: number | null;
  resolvingFocusedPost?: boolean;
  isModalOpen: boolean;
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
 * Full-screen Cards view shows one 100%-height card at a time, so only the
 * previous, current, and next cards mount inner DOM and horizontal scrollers.
 */
const SNAP_RENDER_WINDOW = 1;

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
  statusCounts,
  searchQuery,
  focusedArxivId,
  focusedSlideIndex,
  resolvingFocusedPost = false,
  isModalOpen,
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
  onNotify,
}: FeedViewProps) {
  const [activeTrack, setActiveTrack] = useState<string>('All');
  const [feedMode, setFeedMode] = useState<FeedMode>('trending');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  const tasteProfile = useMemo(
    () => propTasteProfile ?? createDefaultTasteProfile(),
    [propTasteProfile],
  );
  const [tuneOpen, setTuneOpen] = useState<boolean>(false);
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

  // Mobile viewport detection: default mobile to Inshorts ('snap'), desktop to 'scroll'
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

  // Inshorts (tall snap) vs Scroll vs Swipe (triage stack) layout over the same ranked list
  const [viewMode, setViewMode] = useState<FeedViewMode>(() => {
    const mobile =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 767px)').matches
        : false;
    return loadFeedViewMode(mobile ? 'snap' : 'scroll');
  });
  const [viewMenuOpen, setViewMenuOpen] = useState<boolean>(false);
  const [showViewOnboarding, setShowViewOnboarding] = useState<boolean>(
    () => !hasSavedFeedViewMode(),
  );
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
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const inshortsScrollerRef = useRef<HTMLDivElement | null>(null);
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
    if (!viewMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        viewMenuRef.current &&
        !viewMenuRef.current.contains(e.target as Node)
      ) {
        setViewMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [viewMenuOpen]);

  useEffect(() => {
    const reveal = () => setMobileModesHidden(false);
    window.addEventListener('quanta:reveal-modes', reveal);
    return () => window.removeEventListener('quanta:reveal-modes', reveal);
  }, []);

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

  const refreshForYouSnapshot = useCallback(() => {
    setRankingSnapshot({
      tasteProfile: { ...latestTasteRef.current },
      savedPapers: latestPapersRef.current,
      watches: latestWatchesRef.current,
    });
    setPendingSignalCount(0);
  }, []);

  const handleRefreshClick = useCallback(() => {
    refreshForYouSnapshot();
    onRefresh();
  }, [refreshForYouSnapshot, onRefresh]);

  const handlePresetChange = useCallback(
    (preset: TastePreset) => {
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
    const q = searchQuery.trim().toLowerCase();
    const reasons = new Map<string, string>();
    const liveMutedSet = new Set(
      mutedKey
        .split(',')
        .map((id) => id.toLowerCase().trim())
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
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.arxivId.toLowerCase().includes(q) ||
        (item.sourceName ?? '').toLowerCase().includes(q) ||
        (item.articleDomain ?? '').toLowerCase().includes(q) ||
        (item.orgName ?? '').toLowerCase().includes(q) ||
        item.authors.some((a) => a.toLowerCase().includes(q)) ||
        item.aiKeywords.some((k) => k.toLowerCase().includes(q)) ||
        (briefing?.shortTitle.toLowerCase().includes(q) ?? false) ||
        (briefing?.hookHeadline.toLowerCase().includes(q) ?? false) ||
        (briefing?.gist.toLowerCase().includes(q) ?? false)
      );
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
      });
      const filtered: TrendingPaper[] = [];
      for (const entry of ranked) {
        if (liveMutedSet.has(entry.item.arxivId.toLowerCase().trim())) continue;
        if (!matchesTrackAndSearch(entry.item)) continue;
        filtered.push(entry.item);
        if (entry.reason && !isCustomItem(entry.item)) {
          reasons.set(entry.item.arxivId, entry.reason);
        }
      }
      return { visibleItems: partitionCuratedFirst(filtered), reasonById: reasons };
    }

    const list = items.filter(
      (item) =>
        !liveMutedSet.has(item.arxivId.toLowerCase().trim()) &&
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
    searchQuery,
    focusedArxivId,
    customArxivSet,
  ]);

  // Coming back to Scroll or Inshorts after swiping: what you just triaged moves to the end.
  const triagedKey =
    viewMode !== 'swipe' && !keepTriagedInPlace && !focusedArxivId
      ? swipeDecisions.map((d) => d.arxivId).join(',')
      : '';
  const visibleItems = useMemo(() => {
    if (!triagedKey) return rankedVisibleItems;
    const triaged = new Set(triagedKey.split(','));
    const fresh: TrendingPaper[] = [];
    const later: TrendingPaper[] = [];
    for (const item of rankedVisibleItems) {
      (triaged.has(item.arxivId) ? later : fresh).push(item);
    }
    return later.length === 0 ? rankedVisibleItems : [...fresh, ...later];
  }, [rankedVisibleItems, triagedKey]);
  const demotedCount = triagedKey ? swipeDecisions.length : 0;

  useEffect(() => {
    setFocusedIndex((idx) =>
      visibleItems.length === 0 ? 0 : Math.min(idx, visibleItems.length - 1),
    );
  }, [visibleItems.length]);

  // A shared paper link (?paper=<id> or #feed/<id>) always opens as a normal post; desktop stays Scroll | Swipe.
  const effectiveViewMode: FeedViewMode = focusedArxivId
    ? 'scroll'
    : !isMobileViewport && viewMode === 'snap'
      ? 'scroll'
      : viewMode;

  // First-run gesture hints for Cards view: one at a time, only over the card in view,
  // and never while a sheet, menu or modal has the person's attention.
  const focusedSnapItem = effectiveViewMode === 'snap' ? visibleItems[focusedIndex] : undefined;
  const focusedSnapSlideCount = focusedSnapItem
    ? (slidesById.get(focusedSnapItem.arxivId)?.length ?? 0)
    : 0;
  const focusedSnapSlide = focusedSnapItem ? (activeSlideById[focusedSnapItem.arxivId] ?? 0) : 0;
  const snapHintsAllowed =
    Boolean(focusedSnapItem) &&
    !isModalOpen &&
    !compareModalOpen &&
    !deeperArxivId &&
    !lightboxState &&
    !tuneOpen &&
    !viewMenuOpen &&
    !showViewOnboarding;
  const slideSwipeHint = useHint(
    'cards-slide-swipe',
    snapHintsAllowed && focusedSnapSlideCount > 1 && focusedSnapSlide === 0,
    1100,
  );
  // Teach "next paper" once they are into a deck, so it does not compete with the slides.
  const nextPaperHint = useHint(
    'cards-next-paper',
    snapHintsAllowed && focusedSnapSlide >= 1 && focusedIndex < visibleItems.length - 1,
    2600,
  );
  const slideSwipeHintVisibleRef = useRef(false);
  slideSwipeHintVisibleRef.current = slideSwipeHint.visible;

  // The focused card also moves without the person doing anything (a re-rank can carry the
  // snapped card far down the list), so only count moves that closely follow their input.
  const snapInputAtRef = useRef<number>(0);
  useEffect(() => {
    if (effectiveViewMode !== 'snap' || visibleItems.length === 0) return;
    const scroller = inshortsScrollerRef.current;
    if (!scroller) return;
    const noteInput = () => {
      snapInputAtRef.current = Date.now();
    };
    const inputEvents = ['touchstart', 'touchmove', 'pointerdown', 'wheel'] as const;
    for (const type of inputEvents) {
      scroller.addEventListener(type, noteInput, { passive: true });
    }
    window.addEventListener('keydown', noteInput);
    return () => {
      for (const type of inputEvents) scroller.removeEventListener(type, noteInput);
      window.removeEventListener('keydown', noteInput);
    };
  }, [effectiveViewMode, visibleItems.length]);

  // Moving to a later card in Cards view is the "next paper" gesture.
  const lastSnapIndexRef = useRef<number | null>(null);
  useEffect(() => {
    if (effectiveViewMode !== 'snap') {
      lastSnapIndexRef.current = null;
      return;
    }
    const prev = lastSnapIndexRef.current;
    lastSnapIndexRef.current = focusedIndex;
    if (prev === null || focusedIndex <= prev) return;
    if (Date.now() - snapInputAtRef.current > 1500) return;
    learnHint('cards-next-paper');
    // They saw the slide hint and moved on anyway: it has done its job.
    if (slideSwipeHintVisibleRef.current) learnHint('cards-slide-swipe');
  }, [effectiveViewMode, focusedIndex, learnHint]);

  // Auto-hide the mobile mode switcher on downward scroll (Scroll view only — collapsing it
  // in full-screen Cards view resizes the scroll-snap container and shifts every snap offset).
  useEffect(() => {
    setMobileModesHidden(false);
    lastMobileScrollTopRef.current = 0;
  }, [effectiveViewMode, feedMode, activeTrack, sourceFilter, isMobileViewport]);

  // Reset Cards view to the top card when entering snap mode or switching feeds/filters
  // so card 0 is always mounted immediately on frame 1.
  useEffect(() => {
    if (effectiveViewMode === 'snap' || effectiveViewMode === 'swipe') {
      if (typeof window !== 'undefined' && window.scrollY > 0) {
        window.scrollTo(0, 0);
      }
    }
    if (effectiveViewMode !== 'snap') return;
    setFocusedIndex(0);
    if (inshortsScrollerRef.current) {
      inshortsScrollerRef.current.scrollTop = 0;
    }
  }, [effectiveViewMode, feedMode, activeTrack, sourceFilter]);

  useEffect(() => {
    if (tuneOpen || viewMenuOpen) {
      setMobileModesHidden(false);
    }
  }, [tuneOpen, viewMenuOpen]);

  useEffect(() => {
    if (!isMobileViewport || effectiveViewMode !== 'scroll') return;

    const handleScrollPosition = (top: number) => {
      if (tuneOpen || viewMenuOpen) return;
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
  }, [isMobileViewport, effectiveViewMode, tuneOpen, viewMenuOpen]);

  // Keep focusedIndex synced during fast vertical flings in Cards (snap) view so the
  // ±1 render window always tracks the visible card immediately.
  useEffect(() => {
    if (effectiveViewMode !== 'snap' || visibleItems.length === 0) return;
    const scroller = inshortsScrollerRef.current;
    if (!scroller) return;

    let rafId: number | null = null;
    const syncIndex = () => {
      rafId = null;
      if (Date.now() < keyboardScrollUntilRef.current) return;
      const cardHeight = scroller.clientHeight;
      if (cardHeight <= 0) return;
      const nextIdx = Math.max(
        0,
        Math.min(visibleItems.length - 1, Math.round(scroller.scrollTop / cardHeight)),
      );
      setFocusedIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(syncIndex);
      }
    };

    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [effectiveViewMode, visibleItems.length]);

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

    const isSnap = effectiveViewMode === 'snap';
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

        if (bestIdx >= 0 && now >= keyboardScrollUntilRef.current) {
          setFocusedIndex((prev) => (prev === bestIdx ? prev : bestIdx));
        }
      },
      isSnap
        ? {
            root: inshortsScrollerRef.current,
            rootMargin: '0px',
            threshold: 0.5,
          }
        : {
            rootMargin: '-28% 0px -48% 0px',
            threshold: 0.1,
          },
    );

    for (const item of visibleItems) {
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
  }, [visibleItems, effectiveViewMode]);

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
          const { paper, duplicate } = onSaveItem(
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
    [fireSignal, savedPaperByArxiv, onSaveItem, onMarkFeedSeen, feedMode, swipeHintSeen],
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
      setViewMenuOpen(false);
      setShowViewOnboarding(false);
      setMobileModesHidden(false);
      if (mode !== 'swipe' && swipeDecisions.length > 0) {
        // Land on a feed that already reflects this session's swipes.
        refreshForYouSnapshot();
      }
    },
    [swipeDecisions.length, refreshForYouSnapshot],
  );

  const dismissViewOnboarding = useCallback(() => {
    saveFeedViewMode(effectiveViewMode);
    setShowViewOnboarding(false);
  }, [effectiveViewMode]);

  useEffect(() => {
    if (!showViewOnboarding) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissViewOnboarding();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [showViewOnboarding, dismissViewOnboarding]);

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

  const openDeeperDrawer = (arxivId: string, initialTab: DeeperTab = 'builder') => {
    interactedSessionRef.current.add(arxivId);
    setDeeperArxivId(arxivId);
    setDeeperTab(initialTab);
    setSaveNote('');
    setSaveCollectionId('');
    setSaveStatus('to_read');
  };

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
          trendingItemToShareablePost(item, briefing, resolvedSlideIndex, resolvedSlideCount),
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
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
        }
      }
      try {
        await navigator.clipboard.writeText(shareUrl);
        onNotify(
          isTech
            ? `Copied Quanta Feed link for ${item.sourceName || 'briefing'}`
            : `Copied feed link for arXiv:${item.arxivId}`,
        );
      } catch {
        onNotify(`Share link: ${shareUrl}`);
      }
    },
    [briefingsById, slidesById, onSharePost, onNotify],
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
      if (track) {
        track.scrollTo({
          left: clamped * track.clientWidth,
          behavior: instant ? 'auto' : 'smooth',
        });
      }
      if (options?.userInitiated !== false) {
        const item = itemById.get(arxivId);
        if (item && slides && clamped > 0) {
          checkSlideSignals(item, clamped, slides);
        }
      }
    },
    [itemById, slidesById, checkSlideSignals],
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

  useEffect(() => {
    if (!focusedArxivId || typeof focusedSlideIndex !== 'number' || focusedSlideIndex < 1) {
      return;
    }
    const targetItem = visibleItems.find(
      (i) => i.arxivId.toLowerCase() === focusedArxivId.toLowerCase(),
    );
    if (!targetItem) return;
    const slides = slidesById.get(targetItem.arxivId);
    if (!slides || slides.length <= 1) return;

    const clamped = Math.min(focusedSlideIndex, slides.length - 1);
    const key = `${targetItem.arxivId}:${clamped}`;
    if (appliedDeepSlideKeyRef.current === key) return;
    appliedDeepSlideKeyRef.current = key;

    const raf = window.requestAnimationFrame(() => {
      scrollToCardSlide(targetItem.arxivId, clamped, { userInitiated: false });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusedArxivId, focusedSlideIndex, visibleItems, slidesById, scrollToCardSlide]);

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
        setFocusedIndex(nextIdx);
        const nextItem = visibleItems[nextIdx];
        if (nextItem) {
          cardRefs.current
            .get(nextItem.arxivId)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (e.key === 'k') {
        e.preventDefault();
        const prevIdx = Math.max(focusedIndex - 1, 0);
        keyboardScrollUntilRef.current = Date.now() + 450;
        setFocusedIndex(prevIdx);
        const prevItem = visibleItems[prevIdx];
        if (prevItem) {
          cardRefs.current
            .get(prevItem.arxivId)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
        setDeeperArxivId((prev) => (prev === current.arxivId ? null : current.arxivId));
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
          onSaveItem(current);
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
    handleSharePaper,
    fireSignal,
    onOpenPaper,
    onSaveItem,
    onToggleLike,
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

  const currentViewLabel =
    effectiveViewMode === 'snap'
      ? 'Cards'
      : effectiveViewMode === 'swipe'
        ? 'Triage'
        : 'Scroll';

  return (
    <div
      className={`feed-shell ${
        effectiveViewMode === 'snap'
          ? 'feed-shell--snap'
          : effectiveViewMode === 'swipe'
            ? 'feed-shell--swipe'
            : ''
      }`}
    >
      {/* Mode Underline Tabs & Colored-Dot Topic Pills (auto-hides on mobile downward scroll) */}
      <div
        className={`feed-controls-bar ${
          mobileModesHidden ? 'feed-controls-bar--mobile-hidden' : ''
        }`}
      >
        <div className="feed-controls-inner">
          <div className="feed-modes-row">
            <div className="feed-mode-tabs" role="tablist" aria-label="Feed mode">
              <button
                id="feed-mode-trending"
                type="button"
                role="tab"
                aria-selected={feedMode === 'trending' && (!isMobileViewport || sourceFilter === 'all')}
                className={`feed-mode-tab ${
                  feedMode === 'trending' && (!isMobileViewport || sourceFilter === 'all')
                    ? 'active'
                    : ''
                }`}
                onClick={() => {
                  setFeedMode('trending');
                  if (isMobileViewport) setSourceFilter('all');
                }}
              >
                For you
              </button>
              <button
                id="feed-mode-papers-mobile"
                type="button"
                role="tab"
                aria-selected={isMobileViewport && sourceFilter === 'papers' && feedMode === 'trending'}
                className={`feed-mode-tab feed-tab-mobile-only ${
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
                id="feed-mode-tech-mobile"
                type="button"
                role="tab"
                aria-selected={isMobileViewport && sourceFilter === 'tech' && feedMode === 'trending'}
                className={`feed-mode-tab feed-tab-mobile-only ${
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
                  if (isMobileViewport) setSourceFilter('all');
                }}
              >
                Latest
              </button>
              <button
                id="feed-mode-demos"
                type="button"
                role="tab"
                aria-selected={feedMode === 'demos'}
                className={`feed-mode-tab feed-tab-desktop-only ${feedMode === 'demos' ? 'active' : ''}`}
                onClick={() => setFeedMode('demos')}
              >
                Demos
              </button>
              <button
                id="feed-mode-code"
                type="button"
                role="tab"
                aria-selected={feedMode === 'code'}
                className={`feed-mode-tab feed-tab-desktop-only ${feedMode === 'code' ? 'active' : ''}`}
                onClick={() => setFeedMode('code')}
              >
                <span className="feed-mode-code-full">With code</span>
                <span className="feed-mode-code-short">Code</span>
              </button>
            </div>

            <div className="feed-modes-actions">
              {!focusedArxivId && (
                <div className="feed-view-toggle" role="group" aria-label="Feed layout">
                  <button
                    id="feed-view-scroll"
                    type="button"
                    className={`feed-view-toggle-btn ${effectiveViewMode === 'scroll' ? 'active' : ''}`}
                    aria-pressed={effectiveViewMode === 'scroll'}
                    onClick={() => changeViewMode('scroll')}
                    title="Scroll the feed"
                  >
                    <Rows3 size={14} />
                    <span>Scroll</span>
                  </button>
                  <button
                    id="feed-view-swipe"
                    type="button"
                    className={`feed-view-toggle-btn ${effectiveViewMode === 'swipe' ? 'active' : ''}`}
                    aria-pressed={effectiveViewMode === 'swipe'}
                    onClick={() => changeViewMode('swipe')}
                    title="Swipe to triage: right saves, left passes"
                  >
                    <Layers2 size={14} />
                    <span>Swipe</span>
                  </button>
                </div>
              )}
              {!focusedArxivId && (
                <div className="feed-view-menu-anchor" ref={viewMenuRef}>
                  <button
                    id="feed-view-switch"
                    type="button"
                    className={`feed-view-switch ${viewMenuOpen ? 'active' : ''}`}
                    onClick={() => setViewMenuOpen((v) => !v)}
                    aria-haspopup="menu"
                    aria-expanded={viewMenuOpen}
                    aria-label={`Feed view: ${currentViewLabel}. Change layout`}
                  >
                    {effectiveViewMode === 'snap' ? (
                      <GalleryVerticalEnd size={14} />
                    ) : effectiveViewMode === 'swipe' ? (
                      <Layers2 size={14} />
                    ) : (
                      <Rows3 size={14} />
                    )}
                    <span>{currentViewLabel}</span>
                    <ChevronDown size={12} />
                  </button>

                  {viewMenuOpen && (
                    <div className="feed-view-menu" role="menu" aria-label="Choose mobile feed layout">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={effectiveViewMode === 'snap'}
                        className={`feed-view-menu-item ${effectiveViewMode === 'snap' ? 'active' : ''}`}
                        onClick={() => changeViewMode('snap')}
                      >
                        <GalleryVerticalEnd size={15} />
                        <span className="feed-view-menu-text">
                          <strong>Cards</strong>
                          <small>Full-screen snap cards</small>
                        </span>
                        {effectiveViewMode === 'snap' && <Check size={14} className="feed-view-menu-check" />}
                      </button>

                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={effectiveViewMode === 'scroll'}
                        className={`feed-view-menu-item ${effectiveViewMode === 'scroll' ? 'active' : ''}`}
                        onClick={() => changeViewMode('scroll')}
                      >
                        <Rows3 size={15} />
                        <span className="feed-view-menu-text">
                          <strong>Scroll</strong>
                          <small>Continuous paper feed</small>
                        </span>
                        {effectiveViewMode === 'scroll' && <Check size={14} className="feed-view-menu-check" />}
                      </button>

                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={effectiveViewMode === 'swipe'}
                        className={`feed-view-menu-item ${effectiveViewMode === 'swipe' ? 'active' : ''}`}
                        onClick={() => changeViewMode('swipe')}
                      >
                        <Layers2 size={15} />
                        <span className="feed-view-menu-text">
                          <strong>Triage</strong>
                          <small>Drag right to save, left to pass</small>
                        </span>
                        {effectiveViewMode === 'swipe' && <Check size={14} className="feed-view-menu-check" />}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="feed-tune-anchor" ref={tuneContainerRef}>
                <button
                  id="btn-feed-tune"
                  type="button"
                  className={`feed-tune-btn ${
                    tuneOpen || tasteProfile.preset !== 'balanced' || activeTrack !== 'All'
                      ? 'active'
                      : ''
                  }`}
                  aria-expanded={tuneOpen}
                  aria-haspopup="dialog"
                  onClick={() => setTuneOpen((v) => !v)}
                  title="Filter & tune feed"
                >
                  <SlidersHorizontal size={13} />
                  <span>Tune</span>
                  {tasteProfile.preset !== 'balanced' && (
                    <span className="feed-tune-badge">
                      {tasteProfile.preset === 'builder' ? 'Builder' : 'Radar'}
                    </span>
                  )}
                  {(activeTrack !== 'All' || tasteProfile.preset !== 'balanced') && (
                    <span className="feed-tune-dot" aria-hidden="true" />
                  )}
                </button>

                {tuneOpen && (
                  <div
                    className="tune-popover"
                    role="dialog"
                    aria-label="Filter and tune feed"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {effectiveViewMode !== 'swipe' && (
                      <div className="tune-topics-mobile">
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
                                onClick={() => {
                                  setActiveTrack(track);
                                  setTuneOpen(false);
                                }}
                              >
                                {!isAll && <span className="topic-dot" aria-hidden="true" />}
                                <span>{isAll ? 'All' : track}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="tune-popover-head">
                      <span className="tune-popover-title">Tune For You</span>
                      <span className="tune-popover-meta">On-device · Private</span>
                    </div>

                    <div
                      className="tune-preset-row"
                      role="group"
                      aria-label="Ranking preset"
                    >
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
                        className="tune-link-btn tune-refresh-mobile"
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
                          tasteProfile.preset === 'balanced'
                        }
                        onClick={handleResetTasteClick}
                      >
                        Reset taste
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="feed-refresh-icon-btn"
                onClick={handleRefreshClick}
                disabled={loading}
                aria-label="Refresh trending papers"
                title="Refresh trending papers"
              >
                <RefreshCw size={14} className={loading ? 'spin-icon' : undefined} />
              </button>
            </div>
          </div>

          {effectiveViewMode !== 'swipe' && activeTrack !== 'All' && (
            <div className="mobile-active-topic-row">
              <button
                type="button"
                className="topic-filter-pill active"
                data-topic={getTopicSlug(activeTrack)}
                onClick={() => setActiveTrack('All')}
                aria-label={`Clear ${activeTrack} topic filter`}
              >
                <span className="topic-dot" aria-hidden="true" />
                <span>{activeTrack}</span>
                <X size={12} />
              </button>
            </div>
          )}

          {/* Swipe mode is one card at a time: no topic filter row. */}
          {effectiveViewMode !== 'swipe' && (
          <div className="topic-pill-strip" role="tablist" aria-label="Topics and sources">
            <div className="feed-source-switch" role="group" aria-label="Content source">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'papers', label: 'Papers' },
                  { id: 'tech', label: 'Tech & HN' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  id={`feed-source-${opt.id}`}
                  type="button"
                  aria-pressed={sourceFilter === opt.id}
                  className={`feed-source-btn ${sourceFilter === opt.id ? 'active' : ''}`}
                  onClick={() => setSourceFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="topic-strip-divider" aria-hidden="true" />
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
                  <span>{isAll ? 'All topics' : track}</span>
                </button>
              );
            })}
          </div>
          )}
        </div>
      </div>

      <div className="feed-layout">
        {/* Scrollable Primary Poster Briefing Stream */}
        <section className="feed-stream" aria-label="Paper briefings stream">
          {focusedArxivId && (
            <div className="feed-focus-banner">
              <div className="feed-focus-banner-info">
                <span className="feed-focus-badge">Shared briefing</span>
                <span className="feed-focus-label">
                  {/^(hn:|blog-|doi:|custom:)/i.test(focusedArxivId) ? (
                    <>
                      {visibleItems[0]?.sourceName || 'Quanta Feed'}
                      {visibleItems[0]?.articleDomain ? ` · ${visibleItems[0].articleDomain}` : ''}
                    </>
                  ) : (
                    <code>arXiv:{focusedArxivId.trim().replace(/^arxiv:/i, '')}</code>
                  )}
                </span>
              </div>
              <div className="feed-focus-actions">
                {visibleItems[0] && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const focusedItem = visibleItems[0];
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
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onClearFocusedArxiv?.()}
                >
                  Browse full feed
                </button>
              </div>
            </div>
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
              onSlideChange={checkSlideSignals}
              onOpenLink={fireSignal}
              onBrokenImage={markImageBroken}
              onSwitchToScroll={() => {
                changeViewMode(isMobileViewport ? 'snap' : 'scroll');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onReviewPassed={handleReviewPassed}
              onContinue={handleContinueBatch}
              onDismissHint={dismissSwipeHint}
              onOpenSaved={onOpenSaved}
            />
            </Suspense>
          )}

          {effectiveViewMode === 'snap' && loading && items.length === 0 && (
            <div className="inshorts-scroller" aria-busy="true">
              <div className="inshorts-card inshorts-card--skeleton">
                <div className="skel skel-meta" />
                <div className="skel skel-plate" style={{ flex: 1 }} />
              </div>
            </div>
          )}

          {effectiveViewMode === 'snap' && !loading && visibleItems.length === 0 && (
            <div className="empty-state" style={{ margin: '24px 14px' }}>
              <Flame size={28} />
              <h3>No matching briefings</h3>
              <p>
                {searchQuery.trim()
                  ? `Nothing matched "${searchQuery.trim()}" in the current topic.`
                  : 'Try switching back to All topics or For you mode.'}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onSearchChange('')}
                  >
                    Clear search
                  </button>
                )}
                {(activeTrack !== 'All' || sourceFilter !== 'all' || feedMode !== 'trending') && (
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
              </div>
            </div>
          )}

          {effectiveViewMode === 'snap' && visibleItems.length > 0 && (
              <div
                ref={inshortsScrollerRef}
                className="inshorts-scroller"
                aria-label="Cards vertical paper feed"
              >
                {visibleItems.map((item, idx) => {
                  const palette = getDeckPalette(item.topic, item.arxivId);
                  const isDormant = Math.abs(idx - focusedIndex) > SNAP_RENDER_WINDOW;

                  if (isDormant) {
                    return (
                      <article
                        key={item.arxivId}
                        data-arxiv-id={item.arxivId}
                        ref={(el) => {
                          if (el) cardRefs.current.set(item.arxivId, el);
                          else cardRefs.current.delete(item.arxivId);
                        }}
                        className="inshorts-card inshorts-card--dormant"
                        aria-hidden="true"
                      />
                    );
                  }

                  const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
                  const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase()) ?? null;
                  const isSaved = Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());
                  const isLiked = likedSet.has(item.arxivId.toLowerCase());
                  const canonicalId = normalizeCanonicalArxivId(item.arxivId);
                  const community = canonicalId ? communityCounts[canonicalId] : undefined;
                  const quantaFeedUpvotes = community?.upvotes ?? 0;
                  const displayUpvotes = item.upvotes + (quantaFeedUpvotes > 0 ? quantaFeedUpvotes : isLiked ? 1 : 0);
                  const creator = item.orgName || item.authors[0] || UNKNOWN_CREATOR;
                  const topicSlug = getTopicSlug(item.topic);
                  const reason = reasonById.get(item.arxivId);
                  const displayTitle = stripLatex(item.title);
                  const showAvatarImage = Boolean(
                    item.orgAvatar &&
                      !item.orgAvatar.includes('gravatar.com') &&
                      !brokenImages.has(item.orgAvatar),
                  );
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
                  const deckStyle = getDeckStyleVars(palette) as CSSProperties;
                  const activeSlideObj = slides[activeSlide];
                  const isVideoActiveSlide =
                    activeSlideObj?.kind === 'visual' && activeSlideObj.mediaKind === 'video';
                  const authorLine =
                    item.authors.length > 0
                      ? `${item.authors[0]}${item.authors.length > 1 ? ' et al.' : ''}`
                      : creator;
                  const isCompared = compareIds.includes(item.arxivId);
                  const isFocused = idx === focusedIndex;
                  const slideWindow = isFocused ? 1 : 0;
                  const sourceLinks: SlideSourceLink[] = [];
                  if (isTechFeedItem(item)) {
                    if (item.url) {
                      sourceLinks.push({
                        label: 'Article',
                        displayUrl: formatCleanDisplayUrl(item.url),
                        href: item.url,
                        onClick: () => fireSignal(item, 'open_pdf'),
                      });
                    }
                  } else if (item.url) {
                    sourceLinks.push({
                      label: 'Paper',
                      displayUrl: formatCleanDisplayUrl(item.url),
                      href: item.url,
                      onClick: () => fireSignal(item, 'open_pdf'),
                    });
                  }
                  if (item.githubRepo) {
                    sourceLinks.push({
                      label: 'Code',
                      displayUrl: formatCleanDisplayUrl(item.githubRepo),
                      href: item.githubRepo,
                      onClick: () => fireSignal(item, 'open_code'),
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
                      className="inshorts-card"
                      onClick={() => setFocusedIndex(idx)}
                    >
                      <div
                        className={`post-stage inshorts-stage ${
                          isVideoActiveSlide ? 'post-stage--video-active' : ''
                        }`}
                        onClick={(e) => {
                          if (slides.length <= 1) return;
                          const target = e.target as HTMLElement | null;
                          if (
                            target?.closest(
                              'button, a, video[controls], .inshorts-rail, .post-video-mute, .post-video-play-btn, [data-no-drag]',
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
                          } else if (relX >= 0.28 && relX < 0.86 && activeSlide < slides.length - 1) {
                            scrollToCardSlide(item.arxivId, activeSlide + 1);
                          }
                        }}
                      >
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
                            }
                          }}
                        >
                          {slides.map((slide, sIdx) => {
                            const isSlideDormant = Math.abs(sIdx - activeSlide) > slideWindow;
                            const cardChapters =
                              sIdx === 0 && slides.length > 1
                                ? slides.slice(1).map((sl, cIdx) => ({
                                    index: cIdx + 1,
                                    label: getCarouselSlideLabel(sl),
                                  }))
                                : undefined;
                            return (
                              <PaperSlide
                                key={sIdx}
                                slide={slide}
                                briefing={briefing}
                                dormant={isSlideDormant}
                                fitToCard
                                isActive={isFocused && activeSlide === sIdx}
                                hasNext={slides.length > 1}
                                coverCtaLabel={
                                  slides.length > 1
                                    ? `Next: ${getCarouselSlideLabel(slides[1])}`
                                    : undefined
                                }
                                coverChapters={cardChapters}
                                onSelectSlide={(targetIdx) =>
                                  scrollToCardSlide(item.arxivId, targetIdx)
                                }
                                arxivId={item.arxivId}
                                displayTitle={displayTitle}
                                authorLine={authorLine}
                                slideIndex={sIdx}
                                slideCount={slides.length}
                                readTime={computedReadTime}
                                coverMotif={palette.motif}
                                sourceLinks={slide.kind === 'outro' ? sourceLinks : undefined}
                                onAdvance={() => scrollToCardSlide(item.arxivId, 1)}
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
                                        onClick={() => fireSignal(item, 'open_pdf')}
                                      >
                                        <FileText size={13} />
                                        <span>Read PDF</span>
                                      </a>
                                    )}
                                    {!isTechFeedItem(item) && (
                                      <button
                                        type="button"
                                        className="post-pill"
                                        onClick={() => toggleCompare(item.arxivId)}
                                      >
                                        <ArrowLeftRight size={13} />
                                        <span>{isCompared ? 'Comparing' : 'Compare'}</span>
                                      </button>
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

                        {/* Compact Creator Strip overlaid cleanly on Cover Slide */}
                        {activeSlide === 0 && (
                          <div className="inshorts-cover-byline">
                            {showAvatarImage && item.orgAvatar ? (
                              <img
                                src={item.orgAvatar}
                                alt={creator}
                                className="inshorts-byline-avatar"
                                loading="lazy"
                                decoding="async"
                                onError={() =>
                                  setBrokenImages((prev) => new Set(prev).add(item.orgAvatar!))
                                }
                              />
                            ) : (
                              <span className="inshorts-byline-avatar" aria-hidden="true">
                                {getMonogram(creator)}
                              </span>
                            )}
                            <span className="inshorts-byline-text">
                              {creator} · {formatRelativeAge(item.publishedDate)}
                              {reason ? ` · ${reason}` : ''}
                            </span>
                          </div>
                        )}

                        {/* Concept B: Floating Right-Edge Reels/TikTok Action Rail */}
                        <aside
                          className={`inshorts-rail ${
                            isVideoActiveSlide ? 'inshorts-rail--video' : ''
                          }`}
                          aria-label="Paper actions"
                        >
                          <button
                            type="button"
                            className={`inshorts-rail-btn inshorts-rail-btn--vote ${isLiked ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!isLiked) fireSignal(item, 'upvote');
                              onToggleLike(item.arxivId);
                            }}
                            aria-label={`Upvote ${displayTitle}`}
                            aria-pressed={isLiked}
                          >
                            <ArrowUp size={16} strokeWidth={2.3} />
                            <span>{displayUpvotes}</span>
                          </button>

                          <button
                            type="button"
                            className={`inshorts-rail-btn ${isSaved ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (savedPaper) {
                                onOpenPaper(savedPaper.id);
                              } else {
                                fireSignal(item, 'save');
                                onSaveItem(item);
                              }
                            }}
                            aria-label={isSaved ? 'Open saved paper' : 'Save paper to library'}
                          >
                            {isSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
                          </button>

                          <button
                            type="button"
                            className="inshorts-rail-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              fireSignal(item, 'brief');
                              openDeeperDrawer(item.arxivId, 'builder');
                            }}
                            aria-label={`Brief and details for ${displayTitle}`}
                          >
                            <Info size={17} />
                          </button>

                          {isTechFeedItem(item) ? (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inshorts-rail-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                fireSignal(item, 'open_pdf');
                              }}
                              aria-label={`Read article: ${displayTitle}`}
                              title="Read article"
                            >
                              <ExternalLink size={16} />
                            </a>
                          ) : (
                            <a
                              href={item.pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inshorts-rail-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                fireSignal(item, 'open_pdf');
                              }}
                              aria-label={`Open PDF for ${displayTitle}`}
                            >
                              <FileText size={16} />
                            </a>
                          )}

                          {item.discussionUrl && (
                            <a
                              href={item.discussionUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inshorts-rail-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                fireSignal(item, 'brief');
                              }}
                              aria-label={`Open Hacker News discussion (${item.numComments} comments)`}
                              title="Hacker News discussion"
                            >
                              <MessageSquare size={15} />
                            </a>
                          )}

                          {item.githubRepo && (
                            <a
                              href={item.githubRepo}
                              target="_blank"
                              rel="noreferrer"
                              className="inshorts-rail-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                fireSignal(item, 'open_code');
                              }}
                              aria-label={item.githubRepo.startsWith('https://github.com/') ? 'Open GitHub repository' : 'Open code or project page'}
                            >
                              <Code2 size={16} />
                            </a>
                          )}

                          <button
                            type="button"
                            className="inshorts-rail-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSharePaper(item, activeSlide, slides.length);
                            }}
                            aria-label={`Share ${displayTitle}`}
                            title="Share post"
                          >
                            <Share2 size={15} />
                          </button>
                        </aside>

                        {isFocused &&
                          slideSwipeHint.visible &&
                          activeSlide === 0 &&
                          slides.length > 1 && (
                            <CoachMark
                              gesture="swipe-left"
                              label="Swipe for the breakdown"
                              peekKey={item.arxivId}
                              getPeekTargets={() => {
                                const track = carouselRefs.current.get(item.arxivId);
                                return track
                                  ? (Array.from(track.children).slice(0, 2) as HTMLElement[])
                                  : [];
                              }}
                            />
                          )}

                        {isFocused &&
                          nextPaperHint.visible &&
                          idx < visibleItems.length - 1 && (
                            <CoachMark
                              gesture="swipe-up"
                              label="Swipe up for next paper"
                              peekKey={item.arxivId}
                              getPeekTargets={() =>
                                [
                                  cardRefs.current.get(item.arxivId),
                                  cardRefs.current.get(visibleItems[idx + 1]?.arxivId ?? ''),
                                ].filter((el): el is HTMLElement => Boolean(el))
                              }
                            />
                          )}
                      </div>

                      {slides.length > 1 && (
                        <nav className="inshorts-slide-nav" aria-label="Slide navigation">
                          <button
                            type="button"
                            className="inshorts-nav-btn inshorts-nav-btn--prev"
                            disabled={activeSlide === 0}
                            aria-label="Previous slide"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (activeSlide > 0) scrollToCardSlide(item.arxivId, activeSlide - 1);
                            }}
                          >
                            <ChevronLeft size={16} />
                          </button>

                          <div
                            className="inshorts-nav-center"
                            aria-live={isFocused ? 'polite' : undefined}
                            aria-atomic="true"
                          >
                            {!slideNavHintSeen && isFocused && activeSlide === 0 ? (
                              <span className="inshorts-nav-hint">
                                Swipe or tap · {slides.length} slides
                              </span>
                            ) : (
                              <span className="inshorts-nav-status">
                                <strong className="inshorts-nav-counter">
                                  {String(activeSlide + 1).padStart(2, '0')}/
                                  {String(slides.length).padStart(2, '0')}
                                </strong>
                                <span className="inshorts-nav-chapter">
                                  {getCarouselSlideLabel(activeSlideObj ?? slides[0])}
                                </span>
                              </span>
                            )}
                          </div>

                          {activeSlide < slides.length - 1 ? (
                            <button
                              type="button"
                              className={`inshorts-nav-btn inshorts-nav-btn--next ${
                                activeSlide === 0 ? 'inshorts-nav-btn--primary' : ''
                              }`}
                              aria-label={`Next slide: ${getCarouselSlideLabel(slides[activeSlide + 1])}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                scrollToCardSlide(item.arxivId, activeSlide + 1);
                              }}
                            >
                              <span>
                                {activeSlide === 0
                                  ? `Next: ${getCarouselSlideLabel(slides[1])}`
                                  : 'Next'}
                              </span>
                              <ChevronRight size={15} />
                            </button>
                          ) : idx < visibleItems.length - 1 ? (
                            <button
                              type="button"
                              className="inshorts-nav-btn inshorts-nav-btn--next inshorts-nav-btn--paper"
                              aria-label="Next paper"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextItem = visibleItems[idx + 1];
                                const nextEl = nextItem ? cardRefs.current.get(nextItem.arxivId) : null;
                                const scroller = inshortsScrollerRef.current;
                                const reducedMotion =
                                  typeof window !== 'undefined' &&
                                  typeof window.matchMedia === 'function' &&
                                  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                                keyboardScrollUntilRef.current = Date.now() + 450;
                                setFocusedIndex(idx + 1);
                                if (scroller) {
                                  scroller.scrollTo({
                                    top: nextEl ? nextEl.offsetTop : (idx + 1) * scroller.clientHeight,
                                    behavior: reducedMotion ? 'auto' : 'smooth',
                                  });
                                } else {
                                  nextEl?.scrollIntoView({
                                    behavior: reducedMotion ? 'auto' : 'smooth',
                                    block: 'start',
                                  });
                                }
                              }}
                            >
                              <span>Next paper</span>
                              <ChevronDown size={15} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="inshorts-nav-btn inshorts-nav-btn--next"
                              aria-label="Back to cover slide"
                              onClick={(e) => {
                                e.stopPropagation();
                                scrollToCardSlide(item.arxivId, 0);
                              }}
                            >
                              <span>Cover</span>
                            </button>
                          )}
                        </nav>
                      )}
                    </article>
                  );
                })}
              </div>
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
                          >
                            <ExternalLink size={13} />
                            <span>{externalFallback.label}</span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onClearFocusedArxiv?.()}
                        >
                          Browse full feed
                        </button>
                      </div>
                    </>
                  );
                })()
              ) : (
                <>
                  <Flame size={28} />
                  <h3>No matching briefings</h3>
                  <p>
                    {searchQuery.trim()
                      ? `Nothing matched "${searchQuery.trim()}" in the current topic.`
                      : 'Try switching back to All topics or For you mode.'}
                  </p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {searchQuery.trim() && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onSearchChange('')}
                      >
                        Clear search
                      </button>
                    )}
                    {(activeTrack !== 'All' || sourceFilter !== 'all' || feedMode !== 'trending') && (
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
                  </div>
                </>
              )}
            </div>
          )}

          {effectiveViewMode === 'scroll' && visibleItems.map((item, idx) => {
            const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
            const topicSlug = getTopicSlug(item.topic);
            const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase());
            const isSaved =
              Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());
            const isLiked = likedSet.has(item.arxivId);
            const canonicalId = normalizeCanonicalArxivId(item.arxivId);
            const counts = canonicalId ? communityCounts[canonicalId] : undefined;
            const quantaFeedUpvotes = counts?.upvotes ?? 0;
            const quantaFeedSaves = counts?.saves ?? 0;
            const displayUpvotes = communityVotesEnabled
              ? item.upvotes + quantaFeedUpvotes
              : item.upvotes + (isLiked ? 1 : 0);
            const isCompared = compareIds.includes(item.arxivId);
            const isFocused = idx === focusedIndex;
            const isDormant = Math.abs(idx - focusedIndex) > FEED_RENDER_WINDOW;
            const isBriefOpen = expandedBriefIds.has(item.arxivId);
            const reason =
              feedMode === 'trending' ? reasonById.get(item.arxivId) : undefined;
            const displayTitle = briefing.paperTitle || stripLatex(item.title);
            const creator = item.orgName || item.authors[0] || UNKNOWN_CREATOR;

            const showAvatarImage = Boolean(
              item.orgAvatar &&
                !item.orgAvatar.includes('gravatar.com') &&
                !brokenImages.has(item.orgAvatar),
            );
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
                  onClick: () => fireSignal(item, 'open_pdf'),
                });
              }
            } else if (item.url) {
              sourceLinks.push({
                label: 'Paper',
                displayUrl: formatCleanDisplayUrl(item.url),
                href: item.url,
                onClick: () => fireSignal(item, 'open_pdf'),
              });
            }
            if (item.githubRepo) {
              sourceLinks.push({
                label: 'Code',
                displayUrl: formatCleanDisplayUrl(item.githubRepo),
                href: item.githubRepo,
                onClick: () => fireSignal(item, 'open_code'),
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
                onClick={() => setFocusedIndex(idx)}
              >
                {/* Header: Org Avatar + Creator + Age/Slides/Read-time/arXiv ID + Topic Pill */}
                <header className="post-header">
                  <div className="post-creator">
                    {showAvatarImage && item.orgAvatar ? (
                      <img
                        src={item.orgAvatar}
                        alt={creator}
                        className="post-avatar"
                        loading="lazy"
                        decoding="async"
                        onError={() =>
                          setBrokenImages((prev) => new Set(prev).add(item.orgAvatar!))
                        }
                      />
                    ) : (
                      <span
                        className="post-avatar post-avatar-monogram post-avatar-monogram--deck"
                        aria-hidden="true"
                      >
                        {getMonogram(creator)}
                      </span>
                    )}
                    <div className="post-creator-meta">
                      <span className="post-creator-name">{creator}</span>
                      <span className="post-creator-sub">
                        {formatRelativeAge(item.publishedDate)}
                        <span className="post-meta-verbose">
                          {' '}· {slides.length} slides, {computedReadTime} ·{' '}
                          <span className="post-arxiv-tag">
                            {isTechFeedItem(item)
                              ? item.articleDomain || item.sourceName || 'Tech'
                              : `arXiv:${item.arxivId}`}
                          </span>
                        </span>
                        {reason && <span className="post-reason-tag"> · {reason}</span>}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="post-topic-pill"
                    data-topic={topicSlug}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveTrack((prev) => (prev === item.topic ? 'All' : item.topic));
                    }}
                    title={`Filter by ${item.topic}`}
                  >
                    <span className="topic-dot" aria-hidden="true" />
                    <span>{item.topic}</span>
                  </button>
                </header>

                {idx === 0 && !slideNavHintSeen && slides.length > 1 && (
                  <div
                    className="slide-nav-onboarding-bar"
                    role="note"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="slide-nav-onboarding-text">
                      {isMobileViewport
                        ? `${slides.length} slides — swipe left or tap sides`
                        : `${slides.length}-slide summary — use arrows, tap the card, or press ← →`}
                    </span>
                    <div className="slide-nav-onboarding-actions">
                      <button
                        type="button"
                        className="slide-nav-onboarding-next"
                        onClick={() => {
                          setFocusedIndex(idx);
                          scrollToCardSlide(item.arxivId, 1);
                        }}
                      >
                        <span>Next slide</span>
                        <ChevronRight size={13} />
                      </button>
                      <button
                        type="button"
                        className="slide-nav-onboarding-close"
                        aria-label="Dismiss slide navigation tip"
                        onClick={dismissSlideNavHint}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  </div>
                )}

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
                      }
                    }}
                  >
                    {slides.map((slide, sIdx) => {
                      const isSlideDormant = Math.abs(sIdx - activeSlide) > (isFocused ? 1 : 0);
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
                                  onClick={() => fireSignal(item, 'open_pdf')}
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

                {/* Pagination Stepper + Title + Action Bar */}
                <div className="post-footer">
                  {slides.length > 1 && (
                    <nav className="post-stepper" aria-label="Slide navigation">
                      <button
                        type="button"
                        className="post-stepper-btn"
                        disabled={activeSlide === 0}
                        aria-label="Previous slide"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedIndex(idx);
                          if (activeSlide > 0) scrollToCardSlide(item.arxivId, activeSlide - 1);
                        }}
                      >
                        <ChevronLeft size={14} />
                      </button>

                      <div className="post-dots" role="group" aria-label="Slide selector">
                        {slides.map((_, dIdx) => (
                          <button
                            key={dIdx}
                            type="button"
                            aria-current={activeSlide === dIdx ? 'step' : undefined}
                            aria-label={`Go to slide ${dIdx + 1} of ${slides.length}`}
                            className={`post-dot ${activeSlide === dIdx ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocusedIndex(idx);
                              scrollToCardSlide(item.arxivId, dIdx);
                            }}
                          />
                        ))}
                      </div>

                      <span
                        className="post-stepper-count"
                        aria-live={isFocused ? 'polite' : undefined}
                        aria-atomic="true"
                        aria-label={`Slide ${activeSlide + 1} of ${slides.length}`}
                      >
                        {activeSlide + 1}/{slides.length}
                      </span>

                      <button
                        type="button"
                        className="post-stepper-btn"
                        disabled={activeSlide >= slides.length - 1}
                        aria-label="Next slide"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedIndex(idx);
                          if (activeSlide < slides.length - 1) {
                            scrollToCardSlide(item.arxivId, activeSlide + 1);
                          }
                        }}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </nav>
                  )}

                  <button
                    type="button"
                    className={`post-paper-title ${activeSlide === 0 ? 'post-paper-title--cover' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openDeeperDrawer(item.arxivId, 'builder');
                    }}
                  >
                    {displayTitle}
                  </button>

                  <footer className="post-actions">
                    <div className="post-actions-left">
                      <button
                        type="button"
                        className={`post-action-btn ${isLiked ? 'liked' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isLiked) fireSignal(item, 'upvote');
                          onToggleLike(item.arxivId);
                        }}
                        aria-label={`Upvote ${displayTitle}`}
                        aria-pressed={isLiked}
                        title={
                          communityVotesEnabled && quantaFeedUpvotes > 0
                            ? `${item.upvotes} on Hugging Face · ${quantaFeedUpvotes} on Quanta Feed`
                            : undefined
                        }
                      >
                        <ArrowUp size={15} strokeWidth={2.2} />
                        <span>{displayUpvotes}</span>
                      </button>

                      <button
                        type="button"
                        className={`post-brief-btn ${isBriefOpen ? 'active' : ''}`}
                        aria-expanded={isBriefOpen}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isBriefOpen) fireSignal(item, 'brief');
                          toggleBrief(item.arxivId);
                        }}
                      >
                        <span>Brief</span>
                        <ChevronDown
                          size={14}
                          className={`post-brief-chevron ${isBriefOpen ? 'open' : ''}`}
                        />
                      </button>

                      {isTechFeedItem(item) ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="post-action-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'open_pdf');
                          }}
                        >
                          <ExternalLink size={14} />
                          <span>Read</span>
                        </a>
                      ) : (
                        <a
                          href={item.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="post-action-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'open_pdf');
                          }}
                        >
                          <FileText size={14} />
                          <span>PDF</span>
                        </a>
                      )}

                      {item.discussionUrl && (
                        <a
                          href={item.discussionUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="post-action-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'brief');
                          }}
                          title="Open Hacker News discussion"
                        >
                          <MessageSquare size={14} />
                          <span>{item.numComments > 0 ? `HN (${item.numComments})` : 'HN'}</span>
                        </a>
                      )}

                      {item.githubRepo && (
                        <a
                          href={item.githubRepo}
                          target="_blank"
                          rel="noreferrer"
                          className="post-action-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'open_code');
                          }}
                          title="Open GitHub repository"
                        >
                          <Code2 size={14} />
                          <span>
                            {item.githubStars && item.githubStars > 0
                              ? `${formatCompactStars(item.githubStars)}★`
                              : 'Code'}
                          </span>
                        </a>
                      )}

                      <button
                        type="button"
                        className="post-action-btn post-action-btn--share"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleSharePaper(item, activeSlide, slides.length);
                        }}
                        aria-label={`Share ${displayTitle}`}
                        title="Share post (Shift+S)"
                      >
                        <Share2 size={14} />
                        <span>Share</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      className={`post-bookmark-btn ${isSaved ? 'saved' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (savedPaper) {
                          onOpenPaper(savedPaper.id);
                        } else {
                          fireSignal(item, 'save');
                          onSaveItem(item);
                        }
                      }}
                      aria-label={isSaved ? 'Open saved paper' : 'Save paper to library'}
                      title={isSaved ? 'Open in Saved Library' : 'Save paper'}
                    >
                      {isSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
                      {communityVotesEnabled && quantaFeedSaves > 0 && (
                        <span className="post-bookmark-count">{quantaFeedSaves}</span>
                      )}
                    </button>
                  </footer>
                </div>

                {/* Expandable Inline Brief & Builder Reality Panel */}
                {isBriefOpen && (
                  <div className="post-brief-panel">
                    <p className="post-brief-gist">{briefing.gist}</p>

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
                      <button
                        type="button"
                        className="post-outro-mute-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          fireSignal(item, 'mute');
                          onNotify(`Showing fewer papers like ${briefing.shortTitle}`);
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
        </section>

        {/* Desktop Frontier Rail */}
        <aside className="frontier-rail" aria-label="Frontier tools and reading queue">
          {effectiveViewMode !== 'swipe' && (
          <>
          <div className="rail-section">
            <div className="rail-section-head">
              <ArrowLeftRight size={14} />
              <h3>SOTA Head-to-Head</h3>
            </div>
            <p className="rail-section-desc">
              Compare benchmarks, mechanisms, and failure modes across two papers in one table.
            </p>
            <div className="rail-matchup-list">
              {smartMatchups.map((pair, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="rail-matchup-btn"
                  onClick={() => {
                    setCompareIds([pair.a.arxivId, pair.b.arxivId]);
                    setCompareModalOpen(true);
                  }}
                >
                  <span className="rail-matchup-topic">{pair.topic}</span>
                  <span className="rail-matchup-titles">
                    {briefingsById.get(pair.a.arxivId)?.shortTitle ?? pair.a.title}
                    {' vs '}
                    {briefingsById.get(pair.b.arxivId)?.shortTitle ?? pair.b.title}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rail-section">
            <div className="rail-section-head">
              <Layers size={14} />
              <h3>Your Workspace</h3>
            </div>
            <div className="rail-stat-rows">
              <div className="rail-stat-row">
                <span>Saved Library</span>
                <strong>{totalPapersCount}</strong>
              </div>
              {statusCounts && (
                <div className="rail-stat-row">
                  <span>To Read Queue</span>
                  <strong>{statusCounts.to_read}</strong>
                </div>
              )}
              <div className="rail-stat-row">
                <span>Unread arXiv Radar</span>
                <strong>{unreadRadarCount}</strong>
              </div>
            </div>
            <div className="rail-jump-links">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenRadar}
              >
                <Radar size={13} />
                <span>arXiv Radar</span>
              </button>
              {onOpenSaved && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenSaved}
                >
                  <span>Open Saved</span>
                </button>
              )}
            </div>
          </div>

          </>
          )}

          {effectiveViewMode === 'swipe' ? (
            <>
            <div className="rail-section rail-section--quiet">
              <div className="rail-section-head rail-section-head--split">
                <div className="rail-section-title-group">
                  <Layers2 size={14} />
                  <h3>Kept This Session</h3>
                </div>
                <span className="rail-depth-count" aria-label="Swipe session tally">
                  {swipeStats.save + swipeStats.must_read} kept · {swipeStats.pass} passed
                </span>
              </div>
              {swipeStats.save + swipeStats.must_read === 0 ? (
                <p className="rail-section-desc">
                  Drag right to add a paper to your To Read queue. Tap the star for a
                  high-priority must-read. Passing shows you less like it.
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
                            title={keptPaper ? 'Open in Saved Library' : undefined}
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
            <div className="rail-section rail-section--quiet">
              <div className="rail-section-head">
                <Sparkles size={14} />
                <h3>Swipe Keys</h3>
              </div>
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
          <div className="rail-section rail-section--quiet">
            <div className="rail-section-head rail-section-head--split">
              <div className="rail-section-title-group">
                <Sparkles size={14} />
                <h3>Scroll Keys</h3>
              </div>
              {visibleItems.length > 0 && (
                <span className="rail-depth-count" aria-label="Feed scroll depth">
                  {focusedIndex + 1} / {visibleItems.length}
                </span>
              )}
            </div>
            <div className="rail-kbd-grid">
              <span><kbd>j</kbd> / <kbd>k</kbd> next / prev</span>
              <span><kbd>←</kbd> / <kbd>→</kbd> slides</span>
              <span><kbd>b</kbd> brief</span>
              <span><kbd>o</kbd> go deeper</span>
              <span><kbd>c</kbd> compare</span>
              <span><kbd>s</kbd> save</span>
            </div>
          </div>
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
                          onClick={() => fireSignal(compareItemA, 'open_pdf')}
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
                            onClick={() => fireSignal(compareItemA, 'open_code')}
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
                              onSaveItem(compareItemA);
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
                          onClick={() => fireSignal(compareItemB, 'open_pdf')}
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
                            onClick={() => fireSignal(compareItemB, 'open_code')}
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
                              onSaveItem(compareItemB);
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
                    onClick={() => fireSignal(deeperItem, 'open_pdf')}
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
                    onClick={() => fireSignal(deeperItem, 'open_pdf')}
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
                    onClick={() => fireSignal(deeperItem, 'open_code')}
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
                      onSaveItem(deeperItem);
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
                        source={deeperBriefing.results.source}
                        variant="drawer"
                      />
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
                          >
                            <ExternalLink size={13} />
                            <span>arXiv Page</span>
                          </a>
                          <a
                            href={`https://huggingface.co/papers/${deeperItem.arxivId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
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
                          onSaveItem(deeperItem, {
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

      {isMobileViewport && !focusedArxivId && showViewOnboarding && (
        <div
          className="view-onboarding-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-onboarding-title"
          onClick={dismissViewOnboarding}
        >
          <div className="view-onboarding-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="view-onboarding-grab" aria-hidden="true" />
            <div className="view-onboarding-head">
              <div>
                <h2 id="view-onboarding-title">Choose your feed style</h2>
                <p>Pick how you want to browse papers — switch anytime from the top bar.</p>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Keep default Cards view"
                onClick={dismissViewOnboarding}
              >
                <X size={17} />
              </button>
            </div>

            <div className="view-onboarding-options">
              <button
                type="button"
                className="view-onboarding-card view-onboarding-card--featured"
                onClick={() => changeViewMode('snap')}
              >
                <span className="view-onboarding-icon" aria-hidden="true">
                  <GalleryVerticalEnd size={20} />
                </span>
                <span className="view-onboarding-copy">
                  <strong>
                    Cards <span className="view-onboarding-tag">Recommended</span>
                  </strong>
                  <small>
                    Full-screen tall cards. Swipe up for the next paper, tap sides for slides.
                  </small>
                </span>
              </button>

              <button
                type="button"
                className="view-onboarding-card"
                onClick={() => changeViewMode('scroll')}
              >
                <span className="view-onboarding-icon" aria-hidden="true">
                  <Rows3 size={20} />
                </span>
                <span className="view-onboarding-copy">
                  <strong>Scroll</strong>
                  <small>
                    Classic continuous feed for skimming decks, inline briefs, and trending rows.
                  </small>
                </span>
              </button>

              <button
                type="button"
                className="view-onboarding-card"
                onClick={() => changeViewMode('swipe')}
              >
                <span className="view-onboarding-icon" aria-hidden="true">
                  <Layers2 size={20} />
                </span>
                <span className="view-onboarding-copy">
                  <strong>Triage</strong>
                  <small>
                    Drag right to save or left to pass — actively trains your For you ranking.
                  </small>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default FeedView;
