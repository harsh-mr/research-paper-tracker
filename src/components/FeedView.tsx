import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  Layers,
  Play,
  Radar,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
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
import { createDefaultTasteProfile } from '../data/seedData';
import {
  buildCarouselSlides,
  computeFeedSignalScore,
  computeReadTime,
  extractPaperBriefing,
  getDeckPalette,
  getTopicSlug,
  trimAtWordBoundary,
  type CarouselSlide,
  type PaperBriefing,
} from '../services/deckBuilder';
import { generateBibtexKey } from '../services/bibtex';
import { stripLatex } from '../services/paperSummary';
import {
  getTopLearnedInterests,
  rankForYouFeed,
} from '../services/feedRanker';
import { DeckCoverArt } from './DeckCoverArt';
import { DeckResultsTable } from './DeckResultsTable';
import { EquationMath } from './EquationMath';

const POSITIVE_TASTE_SIGNALS = new Set<TasteSignalKind>([
  'save',
  'open_pdf',
  'open_code',
  'compare',
  'deep_swipe',
  'upvote',
  'brief',
  'visual_swipe',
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
  unreadRadarCount?: number;
  totalPapersCount?: number;
  statusCounts?: Record<ReadingStatus, number>;
  searchQuery: string;
  focusedArxivId?: string | null;
  isModalOpen: boolean;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenRadar: () => void;
  onOpenSaved?: () => void;
  onClearFocusedArxiv?: () => void;
  onTasteSignal?: (item: TrendingPaper, signal: TasteSignalKind) => void;
  onMarkFeedSeen?: (arxivId: string) => void;
  onSetTastePreset?: (preset: TastePreset) => void;
  onResetTaste?: () => void;
  onUnmuteArxiv?: (arxivId: string) => void;
  onNotify: (message: string) => void;
}

type FeedMode = 'trending' | 'demos' | 'code' | 'latest';
type DeeperTab = 'builder' | 'visuals' | 'source';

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

function formatCompactStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatShortDate(dateStr: string): string {
  if (!dateStr) return 'Recent';
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatRelativeAge(dateStr: string): string {
  if (!dateStr) return 'Recent';
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  const diffDays = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 86_400_000));
  if (diffDays === 0) return 'Today';
  if (diffDays <= 30) return `${diffDays}d`;
  return formatShortDate(dateStr);
}

function getMonogram(name: string): string {
  const words = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'OP';
  if (words.length === 1) {
    const w = words[0];
    const caps = w.replace(/[^A-Z]/g, '');
    return (caps.length >= 2 ? caps.slice(0, 2) : w.slice(0, 2)).toUpperCase();
  }
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

interface CarouselVideoProps {
  src: string;
  label: string;
  posterUrl?: string;
  isActiveSlide?: boolean;
  variant?: 'slide' | 'drawer';
}

function CarouselVideo({
  src,
  label,
  posterUrl,
  isActiveSlide = true,
  variant = 'slide',
}: CarouselVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [inView, setInView] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [hasActivated, setHasActivated] = useState(isActiveSlide);

  useEffect(() => {
    if (isActiveSlide) {
      setHasActivated(true);
    }
  }, [isActiveSlide]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setInView(entry.isIntersecting && entry.intersectionRatio >= 0.35);
        }
      },
      { threshold: [0.1, 0.35, 0.6] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasActivated]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (inView && isActiveSlide) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [inView, isActiveSlide]);

  const effectiveSrc = !posterUrl && !src.includes('#') ? `${src}#t=0.1` : src;

  return (
    <div
      className={
        variant === 'drawer'
          ? 'exhibition-plate exhibition-plate--video'
          : 'post-video-stage'
      }
      onClick={(e) => {
        e.stopPropagation();
        const el = videoRef.current;
        if (!el) return;
        if (el.paused) {
          el.play().catch(() => {});
        } else {
          el.pause();
        }
      }}
    >
      <video
        ref={videoRef}
        src={effectiveSrc}
        poster={posterUrl}
        muted={muted}
        loop
        playsInline
        preload={hasActivated ? 'auto' : 'metadata'}
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      {!playing && (
        <span className="post-video-play-indicator" aria-hidden="true">
          <Play size={18} fill="currentColor" />
        </span>
      )}
      <button
        type="button"
        className="post-video-mute"
        onClick={(e) => {
          e.stopPropagation();
          setMuted((m) => !m);
        }}
        aria-label={muted ? 'Unmute demo clip' : 'Mute demo clip'}
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
      <span className="post-video-badge">{label}</span>
    </div>
  );
}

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
  unreadRadarCount = 0,
  totalPapersCount = papers.length,
  statusCounts,
  searchQuery,
  focusedArxivId,
  isModalOpen,
  onSearchChange,
  onRefresh,
  onSaveItem,
  onToggleLike,
  onOpenPaper,
  onOpenRadar,
  onOpenSaved,
  onClearFocusedArxiv,
  onTasteSignal,
  onMarkFeedSeen,
  onSetTastePreset,
  onResetTaste,
  onUnmuteArxiv,
  onNotify,
}: FeedViewProps) {
  const [activeTrack, setActiveTrack] = useState<string>('All');
  const [feedMode, setFeedMode] = useState<FeedMode>('trending');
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

  // Carousel active slide index and expanded inline Brief panels per arxivId
  const [activeSlideById, setActiveSlideById] = useState<Record<string, number>>({});
  const [expandedBriefIds, setExpandedBriefIds] = useState<Set<string>>(() => new Set());

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const carouselRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const tuneContainerRef = useRef<HTMLDivElement | null>(null);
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

  const checkSlideSignals = useCallback(
    (item: TrendingPaper, slideIdx: number, slides: CarouselSlide[]) => {
      if (slideIdx <= 0) return;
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
    [fireSignal],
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

  // Topic counts across items (pre-filter so users see frontier breakdown)
  const trackCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('All', items.length);
    for (const item of items) {
      counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const visibleTracks = useMemo(
    () =>
      TRACK_ORDER.filter(
        (t) => t === 'All' || (trackCounts.get(t) ?? 0) > 0,
      ),
    [trackCounts],
  );

  const mutedKey = tasteProfile.mutedArxivIds.join(',');

  const { visibleItems, reasonById } = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const reasons = new Map<string, string>();
    const liveMutedSet = new Set(
      mutedKey
        .split(',')
        .map((id) => id.toLowerCase().trim())
        .filter(Boolean),
    );

    if (focusedArxivId) {
      const target = items.filter(
        (i) => i.arxivId.toLowerCase() === focusedArxivId.toLowerCase(),
      );
      if (target.length > 0) {
        return { visibleItems: target, reasonById: reasons };
      }
    }

    const matchesTrackAndSearch = (item: TrendingPaper) => {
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
        (item.orgName ?? '').toLowerCase().includes(q) ||
        item.authors.some((a) => a.toLowerCase().includes(q)) ||
        item.aiKeywords.some((k) => k.toLowerCase().includes(q)) ||
        (briefing?.shortTitle.toLowerCase().includes(q) ?? false) ||
        (briefing?.hookHeadline.toLowerCase().includes(q) ?? false) ||
        (briefing?.gist.toLowerCase().includes(q) ?? false)
      );
    };

    const partitionCuratedFirst = (arr: TrendingPaper[]) => {
      const curated: TrendingPaper[] = [];
      const rest: TrendingPaper[] = [];
      for (const item of arr) {
        if (briefingsById.get(item.arxivId)?.isCurated) curated.push(item);
        else rest.push(item);
      }
      return [...curated, ...rest];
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
        if (entry.reason) {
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
    searchQuery,
    focusedArxivId,
  ]);

  useEffect(() => {
    setFocusedIndex((idx) =>
      visibleItems.length === 0 ? 0 : Math.min(idx, visibleItems.length - 1),
    );
  }, [visibleItems.length]);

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

        if (bestIdx >= 0 && now >= keyboardScrollUntilRef.current) {
          setFocusedIndex(bestIdx);
        }
      },
      {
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
  }, [visibleItems]);

  // Curated SOTA Head-to-Head matchups sorted by combined signal score
  const smartMatchups = useMemo(() => {
    const byTopic = new Map<string, Array<{ item: TrendingPaper; score: number }>>();
    for (const item of items) {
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

    if (pairs.length === 0 && items.length >= 2) {
      const top = [...items].sort((x, y) => {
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

  const handleSharePaper = async (item: TrendingPaper) => {
    interactedSessionRef.current.add(item.arxivId);
    const shareUrl = `${window.location.origin}${window.location.pathname}#feed/${encodeURIComponent(item.arxivId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onNotify(`Copied feed link for arXiv:${item.arxivId}`);
    } catch {
      onNotify(`Share link: ${shareUrl}`);
    }
  };

  const handleCopyBibtex = async (item: TrendingPaper, paperTitle?: string) => {
    interactedSessionRef.current.add(item.arxivId);
    const title = paperTitle || stripLatex(item.title);
    const year = Number((item.publishedDate || '').slice(0, 4)) || new Date().getFullYear();
    const key = generateBibtexKey(item.authors, year, title);
    const authorsLine = item.authors.length > 0 ? item.authors.join(' and ') : 'Unknown';
    const bib = [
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
      onNotify(`Copied BibTeX for arXiv:${item.arxivId}`);
    } catch {
      onNotify('Unable to copy BibTeX to clipboard.');
    }
  };

  const scrollToCardSlide = useCallback(
    (arxivId: string, targetIdx: number) => {
      programmaticScrollUntilRef.current[arxivId] = Date.now() + 450;
      setActiveSlideById((prev) =>
        prev[arxivId] === targetIdx ? prev : { ...prev, [arxivId]: targetIdx },
      );
      const track = carouselRefs.current.get(arxivId);
      if (track) {
        track.scrollTo({ left: targetIdx * track.clientWidth, behavior: 'smooth' });
      }
      const item = itemById.get(arxivId);
      const slides = slidesById.get(arxivId);
      if (item && slides && targetIdx > 0) {
        checkSlideSignals(item, targetIdx, slides);
      }
    },
    [itemById, slidesById, checkSlideSignals],
  );

  const toggleBrief = useCallback((arxivId: string) => {
    setExpandedBriefIds((prev) => {
      const next = new Set(prev);
      if (next.has(arxivId)) next.delete(arxivId);
      else next.add(arxivId);
      return next;
    });
  }, []);

  // Feed-specific keyboard navigation: j/k card move, Left/Right swipe, b brief, o deeper, c compare, s save, l like, Esc close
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

  return (
    <div className="feed-shell">
      {/* Mode Underline Tabs & Colored-Dot Topic Pills */}
      <div className="feed-controls-bar">
        <div className="feed-controls-inner">
          <div className="feed-modes-row">
            <div className="feed-mode-tabs" role="tablist" aria-label="Feed mode">
              <button
                id="feed-mode-trending"
                type="button"
                role="tab"
                aria-selected={feedMode === 'trending'}
                className={`feed-mode-tab ${feedMode === 'trending' ? 'active' : ''}`}
                onClick={() => setFeedMode('trending')}
              >
                For you
              </button>
              <button
                id="feed-mode-latest"
                type="button"
                role="tab"
                aria-selected={feedMode === 'latest'}
                className={`feed-mode-tab ${feedMode === 'latest' ? 'active' : ''}`}
                onClick={() => setFeedMode('latest')}
              >
                Latest
              </button>
              <button
                id="feed-mode-demos"
                type="button"
                role="tab"
                aria-selected={feedMode === 'demos'}
                className={`feed-mode-tab ${feedMode === 'demos' ? 'active' : ''}`}
                onClick={() => setFeedMode('demos')}
              >
                Demos
              </button>
              <button
                id="feed-mode-code"
                type="button"
                role="tab"
                aria-selected={feedMode === 'code'}
                className={`feed-mode-tab ${feedMode === 'code' ? 'active' : ''}`}
                onClick={() => setFeedMode('code')}
              >
                With code
              </button>
            </div>

            <div className="feed-modes-actions">
              <div className="feed-tune-anchor" ref={tuneContainerRef}>
                <button
                  id="btn-feed-tune"
                  type="button"
                  className={`feed-tune-btn ${
                    tuneOpen || tasteProfile.preset !== 'balanced' ? 'active' : ''
                  }`}
                  aria-expanded={tuneOpen}
                  aria-haspopup="dialog"
                  onClick={() => setTuneOpen((v) => !v)}
                  title="Tune your For You ranking"
                >
                  <SlidersHorizontal size={13} />
                  <span>Tune</span>
                  {tasteProfile.preset !== 'balanced' && (
                    <span className="feed-tune-badge">
                      {tasteProfile.preset === 'builder' ? 'Builder' : 'Radar'}
                    </span>
                  )}
                </button>

                {tuneOpen && (
                  <div
                    className="tune-popover"
                    role="dialog"
                    aria-label="Tune For You feed"
                    onClick={(e) => e.stopPropagation()}
                  >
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

          <div className="topic-pill-strip" role="tablist" aria-label="Topics">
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
        </div>
      </div>

      <div className="feed-layout">
        {/* Scrollable Primary Poster Briefing Stream */}
        <section className="feed-stream" aria-label="Paper briefings stream">
          {focusedArxivId && (
            <div className="feed-focus-banner">
              <span>
                Focused shared paper <code>arXiv:{focusedArxivId}</code>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onClearFocusedArxiv?.()}
              >
                Show full feed
              </button>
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

          {pendingSignalCount >= 4 && feedMode === 'trending' && !focusedArxivId && (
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

          {loading && items.length === 0 && (
            <div className="feed-skeleton-list" aria-busy="true">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="feed-post feed-post--skeleton">
                  <div className="skel skel-meta" />
                  <div className="skel skel-plate" />
                  <div className="skel skel-title" />
                  <div className="skel skel-line" />
                </div>
              ))}
            </div>
          )}

          {!loading && visibleItems.length === 0 && (
            <div className="empty-state">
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
                {(activeTrack !== 'All' || feedMode !== 'trending') && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setActiveTrack('All');
                      setFeedMode('trending');
                    }}
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          )}

          {visibleItems.map((item, idx) => {
            const briefing = briefingsById.get(item.arxivId)!;
            const topicSlug = getTopicSlug(item.topic);
            const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase());
            const isSaved =
              Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());
            const isLiked = likedSet.has(item.arxivId);
            const isCompared = compareIds.includes(item.arxivId);
            const isFocused = idx === focusedIndex;
            const isBriefOpen = expandedBriefIds.has(item.arxivId);
            const reason =
              feedMode === 'trending' ? reasonById.get(item.arxivId) : undefined;
            const displayTitle = briefing.paperTitle || stripLatex(item.title);
            const creator = item.orgName || item.authors[0] || 'arXiv preprint';
            const prevItem = idx > 0 ? visibleItems[idx - 1] : undefined;
            const isFirstAlsoTrending =
              !briefing.isCurated &&
              (idx === 0 || Boolean(prevItem && briefingsById.get(prevItem.arxivId)?.isCurated));

            // Uncurated papers render as clean, compact editorial rows under "Also trending"
            if (!briefing.isCurated) {
              const uncuratedCount = visibleItems.reduce(
                (acc, it) => acc + (briefingsById.get(it.arxivId)?.isCurated ? 0 : 1),
                0,
              );
              const rawSummary = stripLatex(
                item.aiSummary?.trim() || item.abstract?.trim() || '',
              );
              const cleanSummary =
                rawSummary &&
                rawSummary.toLowerCase() !== displayTitle.toLowerCase()
                  ? trimAtWordBoundary(rawSummary, 165)
                  : '';

              return (
                <div key={item.arxivId} className="also-trending-entry-wrap">
                  {isFirstAlsoTrending && (
                    <div className="also-trending-divider" role="heading" aria-level={2}>
                      <div className="also-trending-divider-head">
                        <span className="also-trending-title">Also trending</span>
                        <span className="also-trending-count">
                          {uncuratedCount} {uncuratedCount === 1 ? 'paper' : 'papers'}
                        </span>
                      </div>
                      <p className="also-trending-sub">
                        Not yet authored into full slide decks — open PDF, code, or Go Deeper to inspect.
                      </p>
                    </div>
                  )}

                  <article
                    data-arxiv-id={item.arxivId}
                    data-topic={topicSlug}
                    ref={(el) => {
                      if (el) cardRefs.current.set(item.arxivId, el);
                      else cardRefs.current.delete(item.arxivId);
                    }}
                    className={`also-trending-row ${isFocused ? 'focused' : ''}`}
                    onClick={() => setFocusedIndex(idx)}
                  >
                    <div className="also-trending-meta">
                      <span className="also-trending-topic" data-topic={topicSlug}>
                        <span className="topic-dot" aria-hidden="true" />
                        {item.topic}
                      </span>
                      <span className="also-trending-dot" aria-hidden="true">·</span>
                      <span className="also-trending-creator">{creator}</span>
                      <span className="also-trending-dot" aria-hidden="true">·</span>
                      <span className="also-trending-arxiv">arXiv:{item.arxivId}</span>
                      <span className="also-trending-dot" aria-hidden="true">·</span>
                      <span className="also-trending-age">{formatRelativeAge(item.publishedDate)}</span>
                    </div>

                    <button
                      type="button"
                      className="also-trending-headline"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDeeperDrawer(item.arxivId, 'builder');
                      }}
                    >
                      {displayTitle}
                    </button>

                    {cleanSummary && (
                      <p className="also-trending-summary">{cleanSummary}</p>
                    )}

                    <div className="also-trending-actions">
                      <div className="also-trending-actions-left">
                        <a
                          href={item.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="also-trending-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            fireSignal(item, 'open_pdf');
                          }}
                        >
                          <FileText size={13} />
                          <span>PDF</span>
                        </a>
                        {item.githubRepo && (
                          <a
                            href={item.githubRepo}
                            target="_blank"
                            rel="noreferrer"
                            className="also-trending-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              fireSignal(item, 'open_code');
                            }}
                          >
                            <Code2 size={13} />
                            <span>
                              {item.githubStars && item.githubStars > 0
                                ? `${formatCompactStars(item.githubStars)}★`
                                : 'Code'}
                            </span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="also-trending-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDeeperDrawer(item.arxivId, 'builder');
                          }}
                        >
                          <span>Go Deeper</span>
                          <ArrowUpRight size={13} />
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
                      >
                        {isSaved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
                      </button>
                    </div>
                  </article>
                </div>
              );
            }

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
            const activeSlide = Math.min(
              activeSlideById[item.arxivId] ?? 0,
              Math.max(0, slides.length - 1),
            );
            const computedReadTime = computeReadTime(slides.length);
            const palette = getDeckPalette(item.topic, item.arxivId);
            const deckStyle = {
              '--deck-deep': palette.deep,
              '--deck-deep-soft': palette.deepSoft,
              '--deck-paper': palette.paper,
              '--deck-paper-alt': palette.paperAlt,
              '--deck-ink': palette.ink,
              '--deck-ink-soft': palette.inkSoft,
              '--deck-glow': palette.glow,
              '--deck-mark': palette.mark,
              '--deck-hairline': palette.hairline,
            } as CSSProperties;

            const activeSlideObj = slides[activeSlide];
            const isDarkActiveSlide =
              activeSlideObj?.kind === 'cover' ||
              activeSlideObj?.kind === 'equation' ||
              (activeSlideObj?.kind === 'outro' && Boolean(activeSlideObj.points?.length)) ||
              (activeSlideObj?.kind === 'visual' && activeSlideObj.mediaKind === 'video');

            const authorLine =
              item.authors.length > 0
                ? `${item.authors[0]}${item.authors.length > 1 ? ' et al.' : ''}`
                : creator;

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
                        {formatRelativeAge(item.publishedDate)} · {slides.length} slides,{' '}
                        {computedReadTime} ·{' '}
                        <span className="post-arxiv-tag">arXiv:{item.arxivId}</span>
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

                {/* 4:5 Portrait Editorial Carousel Stage */}
                <div className={`post-stage ${isDarkActiveSlide ? 'post-stage--dark' : 'post-stage--light'}`}>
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

                  {slides.length > 1 && (
                    <span className="post-slide-counter" aria-live="polite">
                      {activeSlide + 1} / {slides.length}
                    </span>
                  )}

                  {slides.length > 1 && activeSlide > 0 && (
                    <button
                      type="button"
                      className="post-carousel-arrow post-carousel-arrow--prev"
                      aria-label="Previous slide"
                      onClick={(e) => {
                        e.stopPropagation();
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
                        scrollToCardSlide(item.arxivId, activeSlide + 1);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}

                  <div
                    ref={(el) => {
                      if (el) carouselRefs.current.set(item.arxivId, el);
                      else carouselRefs.current.delete(item.arxivId);
                    }}
                    className="post-carousel-track"
                    onScroll={(e) => {
                      if (Date.now() < (programmaticScrollUntilRef.current[item.arxivId] ?? 0)) {
                        return;
                      }
                      const track = e.currentTarget;
                      const width = track.clientWidth;
                      if (!width) return;
                      const nextIdx = Math.round(track.scrollLeft / width);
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
                      if (slide.kind === 'cover') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--cover">
                            <DeckCoverArt
                              motif={palette.motif}
                              seedKey={`${item.arxivId}-${sIdx}`}
                            />

                            <div className="post-cover-top">
                              {slide.tag && (
                                <span className="post-cover-kicker">{slide.tag}</span>
                              )}
                              {slide.paperKind === 'vision' && (
                                <span className="post-cover-kind-pill">Position / Vision</span>
                              )}
                            </div>

                            <div className="post-cover-main">
                              <h2 className="post-cover-headline">{slide.heading}</h2>

                              {slide.metric ? (
                                <div className="post-cover-metric">
                                  <strong className="post-cover-metric-val">
                                    {slide.metric.value}
                                  </strong>
                                  <div className="post-cover-metric-meta">
                                    <span className="post-cover-metric-label">
                                      {slide.metric.label}
                                    </span>
                                    {slide.metric.baseline && (
                                      <span className="post-cover-metric-baseline">
                                        {slide.metric.baseline}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <p className="post-cover-gist">
                                  {slide.overview || briefing.gist}
                                </p>
                              )}
                            </div>

                            <div className="post-cover-bottom">
                              <div className="post-cover-paper-meta">
                                <p className="post-cover-paper-title">{displayTitle}</p>
                                <p className="post-cover-paper-byline">
                                  {authorLine} · {slides.length} slides, {computedReadTime}
                                </p>
                              </div>
                              <div className="post-cover-folio">
                                <span>Offprint · arXiv:{item.arxivId}</span>
                                {slides.length > 1 && (
                                  <button
                                    type="button"
                                    className="post-cover-cta"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      scrollToCardSlide(item.arxivId, 1);
                                    }}
                                  >
                                    <span>{slide.swipeCta}</span>
                                    <ChevronRight size={14} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      }

                      if (slide.kind === 'compare') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--compare">
                            <div className="post-slide-head">
                              <span className="post-slide-kicker">{slide.tag}</span>
                              <h3 className="post-slide-heading">{slide.heading}</h3>
                            </div>
                            <div className="post-compare-rows">
                              <div className="post-compare-row post-compare-row--before">
                                <span className="post-compare-label">{slide.before.label}</span>
                                <p className="post-compare-text">{slide.before.text}</p>
                              </div>
                              <div className="post-compare-row post-compare-row--after">
                                <span className="post-compare-label">{slide.after.label}</span>
                                <p className="post-compare-text">{slide.after.text}</p>
                              </div>
                            </div>
                            {slide.takeaway && (
                              <p className="post-compare-takeaway">{slide.takeaway}</p>
                            )}
                            <span className="post-slide-folio">arXiv:{item.arxivId}</span>
                          </div>
                        );
                      }

                      if (slide.kind === 'steps') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--steps">
                            <div className="post-slide-head">
                              <span className="post-slide-kicker">{slide.tag}</span>
                              <h3 className="post-slide-heading">{slide.heading}</h3>
                            </div>
                            <ol className="post-steps-list">
                              {slide.steps.map((st, stIdx) => (
                                <li key={stIdx} className="post-step-item">
                                  <span className="post-step-num" aria-hidden="true">
                                    {stIdx + 1}
                                  </span>
                                  <div className="post-step-body">
                                    <strong className="post-step-title">{st.title}</strong>
                                    <p className="post-step-text">{st.text}</p>
                                  </div>
                                </li>
                              ))}
                            </ol>
                            <span className="post-slide-folio">arXiv:{item.arxivId}</span>
                          </div>
                        );
                      }

                      if (slide.kind === 'results') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--results">
                            <div className="post-slide-head">
                              <span className="post-slide-kicker">{slide.tag}</span>
                              <h3 className="post-slide-heading">{slide.heading}</h3>
                            </div>
                            <DeckResultsTable
                              columns={slide.columns}
                              rows={slide.rows}
                              footnote={slide.footnote}
                              source={slide.source}
                              variant="slide"
                            />
                            <span className="post-slide-folio">arXiv:{item.arxivId}</span>
                          </div>
                        );
                      }

                      if (slide.kind === 'equation') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--equation">
                            <div className="post-slide-head post-slide-head--dark">
                              <span className="post-slide-kicker">{slide.tag}</span>
                              <h3 className="post-slide-heading">{slide.heading}</h3>
                            </div>
                            <div className="post-eq-box">
                              <EquationMath
                                latex={slide.latex}
                                displayMode
                                className="post-eq-formula"
                              />
                            </div>
                            <p className="post-eq-meaning">{slide.meaning}</p>
                            <dl className="post-eq-glossary">
                              {slide.symbols.map((sym, symIdx) => (
                                <div key={symIdx} className="post-eq-glossary-row">
                                  <dt className="post-eq-sym">
                                    <EquationMath latex={sym.symbol} />
                                  </dt>
                                  <dd className="post-eq-def">{sym.text}</dd>
                                </div>
                              ))}
                            </dl>
                            <span className="post-slide-folio post-slide-folio--dark">
                              arXiv:{item.arxivId}
                            </span>
                          </div>
                        );
                      }

                      if (slide.kind === 'bullets') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--bullets">
                            <div className="post-slide-head">
                              {slide.tag && <span className="post-slide-kicker">{slide.tag}</span>}
                              <h3 className="post-slide-heading">{slide.heading}</h3>
                              {slide.overview && (
                                <p className="post-slide-overview">{slide.overview}</p>
                              )}
                            </div>
                            <ul className="post-bullets-list">
                              {slide.bullets.map((b, bIdx) => (
                                <li key={bIdx} className="post-bullet-row">
                                  <span className="post-bullet-num">
                                    {String(slide.startIndex + bIdx + 1).padStart(2, '0')}
                                  </span>
                                  <div className="post-bullet-copy">
                                    <strong>{b.lead}</strong> <span>{b.text}</span>
                                  </div>
                                </li>
                              ))}
                            </ul>
                            <span className="post-slide-folio">arXiv:{item.arxivId}</span>
                          </div>
                        );
                      }

                      if (slide.kind === 'visual') {
                        return slide.mediaKind === 'video' ? (
                          <div key={sIdx} className="post-slide post-slide--video">
                            <div className="post-video-media-wrap">
                              <CarouselVideo
                                src={slide.mediaUrl}
                                posterUrl={slide.posterUrl}
                                label={slide.tag}
                                isActiveSlide={activeSlide === sIdx}
                                variant="slide"
                              />
                            </div>
                            <div className="post-video-caption-bar">
                              <strong className="post-video-heading">{slide.heading}</strong>
                              <p className="post-video-caption">
                                {slide.lookAt || slide.caption}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div key={sIdx} className="post-slide post-slide--figure">
                            <div className="post-slide-head">
                              <span className="post-slide-kicker">{slide.tag}</span>
                              <h3 className="post-slide-heading post-slide-heading--sm">
                                {slide.heading}
                              </h3>
                            </div>
                            <button
                              type="button"
                              className="post-figure-plate"
                              onClick={(e) => {
                                e.stopPropagation();
                                interactedSessionRef.current.add(item.arxivId);
                                const imgIdx = safeVisuals
                                  .filter((v) => v.mediaKind === 'image')
                                  .findIndex((v) => v.mediaUrl === slide.mediaUrl);
                                setLightboxState({
                                  arxivId: item.arxivId,
                                  visualIndex: Math.max(0, imgIdx),
                                });
                              }}
                              aria-label={`Zoom figure: ${slide.heading}`}
                            >
                              <img
                                src={slide.mediaUrl}
                                alt={slide.caption || slide.heading}
                                loading="lazy"
                                onError={() =>
                                  setBrokenImages((prev) => new Set(prev).add(slide.mediaUrl))
                                }
                              />
                              <span className="post-figure-zoom-badge" aria-hidden="true">
                                <ZoomIn size={14} />
                              </span>
                            </button>
                            <p className="post-figure-lookat">
                              {slide.lookAt || slide.caption}
                            </p>
                          </div>
                        );
                      }

                      if (slide.kind === 'catch') {
                        return (
                          <div key={sIdx} className="post-slide post-slide--catch">
                            <div className="post-slide-head">
                              <span className="post-slide-kicker">{slide.tag}</span>
                              <h3 className="post-slide-heading">{slide.heading}</h3>
                            </div>
                            <ul className="post-catch-list">
                              {slide.limitations.map((lim, lIdx) => (
                                <li key={lIdx} className="post-catch-item">
                                  <span className="post-catch-diamond" aria-hidden="true">◇</span>
                                  <div>
                                    <strong className="post-catch-lead">{lim.lead}</strong>
                                    <p className="post-catch-text">{lim.text}</p>
                                  </div>
                                </li>
                              ))}
                            </ul>
                            {slide.bestUsedWhen ? (
                              <div className="post-best-used">
                                <span className="post-best-used-label">Best used when</span>
                                <p className="post-best-used-text">
                                  {slide.bestUsedWhen.replace(/^Best used when\s*/i, '')}
                                </p>
                              </div>
                            ) : (
                              slide.whyItMatters && (
                                <div className="post-best-used">
                                  <span className="post-best-used-label">Why it matters</span>
                                  <p className="post-best-used-text">{slide.whyItMatters}</p>
                                </div>
                              )
                            )}
                            <span className="post-slide-folio">arXiv:{item.arxivId}</span>
                          </div>
                        );
                      }

                      // Outro slide (v2 dark "Why it matters" takeaways OR v1 combined catch + whyItMatters)
                      const isV2Outro = Boolean(slide.points && slide.points.length > 0);
                      if (isV2Outro) {
                        return (
                          <div key={sIdx} className="post-slide post-slide--outro-v2">
                            <div className="post-slide-head post-slide-head--dark">
                              <span className="post-slide-kicker">
                                {slide.tag || 'Takeaways'}
                              </span>
                              <h3 className="post-slide-heading">
                                {slide.heading || 'Why it matters'}
                              </h3>
                            </div>
                            <ul className="post-outro-points">
                              {slide.points!.map((pt, pIdx) => (
                                <li key={pIdx} className="post-outro-point">
                                  <span className="post-outro-dash" aria-hidden="true">—</span>
                                  <span>{pt}</span>
                                </li>
                              ))}
                            </ul>
                            <div
                              className="post-outro-pills"
                              onClick={(e) => e.stopPropagation()}
                            >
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
                              {item.githubRepo && (
                                <a
                                  href={item.githubRepo}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="post-pill"
                                  onClick={() => fireSignal(item, 'open_code')}
                                >
                                  <Code2 size={13} />
                                  <span>Code</span>
                                </a>
                              )}
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="post-pill"
                              >
                                <ExternalLink size={13} />
                                <span>arXiv</span>
                              </a>
                              <button
                                type="button"
                                className="post-pill"
                                onClick={() => void handleCopyBibtex(item, displayTitle)}
                              >
                                <Copy size={13} />
                                <span>Copy BibTeX</span>
                              </button>
                              <button
                                type="button"
                                className="post-pill"
                                onClick={() => toggleCompare(item.arxivId)}
                              >
                                <ArrowLeftRight size={13} />
                                <span>{isCompared ? 'Comparing' : 'Compare'}</span>
                              </button>
                            </div>
                            <span className="post-slide-folio post-slide-folio--dark">
                              Offprint · arXiv:{item.arxivId}
                            </span>
                          </div>
                        );
                      }

                      // v1 outro fallback — ALWAYS show whyItMatters even when limitations exist
                      return (
                        <div key={sIdx} className="post-slide post-slide--catch">
                          <div className="post-slide-head">
                            <span className="post-slide-kicker">{slide.tag || 'The Catch'}</span>
                            <h3 className="post-slide-heading">
                              {slide.heading || 'Before you adopt it'}
                            </h3>
                          </div>

                          <ul className="post-catch-list">
                            {slide.limitations.length > 0 ? (
                              slide.limitations.slice(0, 3).map((lim, lIdx) => (
                                <li key={lIdx} className="post-catch-item">
                                  <span className="post-catch-diamond" aria-hidden="true">◇</span>
                                  <div>
                                    <strong className="post-catch-lead">{lim.lead}</strong>
                                    <p className="post-catch-text">{lim.text}</p>
                                  </div>
                                </li>
                              ))
                            ) : (
                              <li className="post-catch-item">
                                <span className="post-catch-diamond" aria-hidden="true">◇</span>
                                <div>
                                  <strong className="post-catch-lead">Primary catch</strong>
                                  <p className="post-catch-text">{slide.catchText}</p>
                                </div>
                              </li>
                            )}
                          </ul>

                          {slide.whyItMatters && (
                            <div className="post-best-used">
                              <span className="post-best-used-label">Why it matters</span>
                              <p className="post-best-used-text">{slide.whyItMatters}</p>
                            </div>
                          )}

                          <span className="post-slide-folio">arXiv:{item.arxivId}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Pagination Dots + Title + Action Bar */}
                <div className="post-footer">
                  {slides.length > 1 && (
                    <div className="post-dots" role="tablist" aria-label="Slide selector">
                      {slides.map((_, dIdx) => (
                        <button
                          key={dIdx}
                          type="button"
                          role="tab"
                          aria-selected={activeSlide === dIdx}
                          aria-label={`Go to slide ${dIdx + 1}`}
                          className={`post-dot ${activeSlide === dIdx ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            scrollToCardSlide(item.arxivId, dIdx);
                          }}
                        />
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    className="post-paper-title"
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
                      >
                        <ArrowUp size={15} strokeWidth={2.2} />
                        <span>{item.upvotes + (isLiked ? 1 : 0)}</span>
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
                        className="post-action-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleSharePaper(item);
                        }}
                        aria-label={`Copy share link for ${displayTitle}`}
                        title="Share link"
                      >
                        <Send size={14} />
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
              <span><kbd>←</kbd> / <kbd>→</kbd> swipe</span>
              <span><kbd>b</kbd> brief</span>
              <span><kbd>o</kbd> go deeper</span>
              <span><kbd>c</kbd> compare</span>
              <span><kbd>s</kbd> save</span>
            </div>
          </div>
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
                          {compareItemA.topic} · arXiv:{compareItemA.arxivId}
                        </span>
                        <strong>{compareBriefA.hookHeadline}</strong>
                      </div>
                    </th>
                    <th>
                      <div className="compare-paper-head">
                        <span className="compare-paper-meta">
                          {compareItemB.topic} · arXiv:{compareItemB.arxivId}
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
                          href={compareItemA.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          onClick={() => fireSignal(compareItemA, 'open_pdf')}
                        >
                          <FileText size={13} />
                          <span>PDF</span>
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
                          href={compareItemB.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          onClick={() => fireSignal(compareItemB, 'open_pdf')}
                        >
                          <FileText size={13} />
                          <span>PDF</span>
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
                <span>arXiv:{deeperItem.arxivId}</span>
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
                      <FileText size={24} />
                      <h4>No author visuals attached</h4>
                      <p>
                        This paper has no curated HTML figures or demo videos yet. Open the PDF to
                        inspect plots and tables.
                      </p>
                      <a
                        href={deeperItem.pdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-primary btn-sm"
                      >
                        Open PDF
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
                    <h3>Authors</h3>
                    <p className="deeper-prose">
                      {deeperItem.authors.length > 0
                        ? deeperItem.authors.join(', ')
                        : 'Authors unlisted'}
                    </p>
                  </section>

                  <section className="deeper-block">
                    <h3>Abstract</h3>
                    <p className="deeper-prose">{deeperItem.abstract}</p>
                  </section>

                  <section className="deeper-block">
                    <h3>External Links</h3>
                    <div className="deeper-quick-links">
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
    </div>
  );
}

export default FeedView;
