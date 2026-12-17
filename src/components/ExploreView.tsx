import type React from 'react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowUp,
  BarChart3,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Cpu,
  ExternalLink,
  FileText,
  Layers,
  Newspaper,
  Plus,
  Radar,
  Rss,
  Search,
  Share2,
  X,
} from 'lucide-react';
import type { Paper, RadarWatch, TasteProfile, TrendingPaper } from '../types/paper';
import type { AddPaperOptions, FeedPaginationState } from '../state/useTrackerStore';
import { isTechFeedItem } from '../services/techFeedApi';
import {
  buildCarouselSlides,
  computeReadTime,
  extractPaperBriefing,
  formatCleanDisplayUrl,
  getDeckPalette,
  getDeckStyleVars,
  type CarouselSlide,
  type PaperBriefing,
} from '../services/deckBuilder';
import {
  buildActiveLabs,
  buildFrontierHubs,
  classifyCodeLink,
  hasImplementationCode,
  hasMeasuredBenchmark,
  isSurveyOrDeepGuide,
  matchesBriefsFilter,
  matchesSmartLens,
  SMART_LENSES,
  TOPIC_CATALOG,
  type BriefsFilter,
  type SmartLensId,
} from '../services/topicCatalog';
import { computeCatalogCounts } from '../services/catalogCounts';
import { catalogEntryToPreviewItem } from '../services/catalogApi';
import { recordReadingMetric } from '../services/readingMetrics';
import { matchesParsedSearchQuery, parseSearchQuery } from '../services/searchQuery';
import { formatVoteDisplay } from '../services/voteDisplay';
import { normalizeCanonicalArxivId, type PaperCommunityCounts } from '../services/votesApi';
import { stripLatex } from '../services/paperSummary';
import { normalizeLookupId, type CatalogIndexEntry } from '../../shared/feedPagination';
import { postPath, topicPathForName } from '../../shared/seo';
import { DeckCoverArt } from './DeckCoverArt';
import { PaperSlide, type SlideSourceLink } from './PaperSlide';
import { formatCompactStars, formatRelativeAge, UNKNOWN_CREATOR } from './feedFormat';

export interface ExploreViewProps {
  items: TrendingPaper[];
  catalogEntries?: CatalogIndexEntry[];
  papers: Paper[];
  watches: RadarWatch[];
  tasteProfile: TasteProfile;
  followedTopics?: string[];
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  communityCounts?: Record<string, PaperCommunityCounts>;
  communityVotesEnabled?: boolean;
  searchQuery: string;
  activeRoom?: BriefsFilter | null;
  desktopSearchInputRef?: React.RefObject<HTMLInputElement | null>;
  feedPagination?: FeedPaginationState;
  onLoadMoreFeed?: () => void | Promise<void>;
  onEnsureArchiveMatches?: (filter: { topic?: string; q?: string }) => void | Promise<void>;
  onEnsurePostsLoaded?: (ids: readonly string[]) => Promise<TrendingPaper[]>;
  onRoomChange?: (room: BriefsFilter | null) => void;
  onSearchChange: (value: string) => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
    behavior?: { silent?: boolean },
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onToggleFollowTopic: (topic: string) => void;
  onCreateRadarWatch: (watch: Omit<RadarWatch, 'id'>) => void;
  onLaunchBriefsFilter: (filter: BriefsFilter) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenImportWithInput?: (rawInput: string) => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
}

type RoomSubFilter = 'all' | 'code' | 'benchmarks';
const INITIAL_ROOM_RENDER_COUNT = 30;
const ROOM_RENDER_STEP = 30;
const ROOM_PREFETCH_COUNT = 8;

function LensIcon({ id }: { id: SmartLensId }) {
  switch (id) {
    case 'open-code':
      return <Code2 size={17} strokeWidth={2} />;
    case 'benchmarks':
      return <BarChart3 size={17} strokeWidth={2} />;
    case 'systems-infra':
      return <Cpu size={17} strokeWidth={2} />;
    case 'surveys':
      return <BookOpen size={17} strokeWidth={2} />;
  }
}

/**
 * Quanta Topics — Visual Frontier Map, Smart Lenses, Active Labs, and Topic Rooms.
 * Designed as a distinct discovery & personalization workspace (not a duplicate Feed list)
 * that connects directly into 120fps filtered Briefs, For You ranking, and arXiv Radar.
 */
export function ExploreView({
  items,
  catalogEntries = [],
  papers,
  watches,
  tasteProfile,
  followedTopics = [],
  savedArxivSet,
  likedSet,
  communityCounts = {},
  communityVotesEnabled = false,
  searchQuery,
  activeRoom: controlledRoom,
  desktopSearchInputRef,
  feedPagination,
  onLoadMoreFeed,
  onEnsureArchiveMatches,
  onEnsurePostsLoaded,
  onRoomChange,
  onSearchChange,
  onSaveItem,
  onToggleLike,
  onToggleFollowTopic,
  onCreateRadarWatch,
  onLaunchBriefsFilter,
  onOpenPaper,
  onOpenImportWithInput,
  onSharePost,
}: ExploreViewProps) {
  const [internalRoom, setInternalRoom] = useState<BriefsFilter | null>(controlledRoom ?? null);
  const activeRoom = controlledRoom !== undefined ? controlledRoom : internalRoom;
  const [roomSubFilter, setRoomSubFilter] = useState<RoomSubFilter>('all');
  const [roomRenderCount, setRoomRenderCount] = useState<number>(INITIAL_ROOM_RENDER_COUNT);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [modalItemId, setModalItemId] = useState<string | null>(null);
  const [modalSlideIdx, setModalSlideIdx] = useState<number>(0);
  const [modalHydratingId, setModalHydratingId] = useState<string | null>(null);
  const modalTrackRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const roomLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const prefetchedIdsRef = useRef<Set<string>>(new Set());
  const lastNoResultsKeyRef = useRef<string>('');

  const setSearchInputRef = useCallback(
    (el: HTMLInputElement | null) => {
      searchRef.current = el;
      if (desktopSearchInputRef) {
        desktopSearchInputRef.current = el;
      }
    },
    [desktopSearchInputRef],
  );

  useEffect(() => {
    recordReadingMetric({ event: 'discovery_entry', surface: 'topics' });
  }, []);

  const markImageBroken = useCallback((url: string) => {
    setBrokenImages((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) {
        const lower = p.arxivId.toLowerCase().trim();
        map.set(lower, p);
        const canonical = normalizeCanonicalArxivId(p.arxivId);
        if (canonical && !map.has(canonical)) {
          map.set(canonical, p);
        }
      }
    }
    return map;
  }, [papers]);

  const allItems = useMemo(() => {
    if (catalogEntries.length === 0) return items;
    const seen = new Set<string>();
    const merged: TrendingPaper[] = [];
    for (const item of items) {
      const norm = normalizeLookupId(item.arxivId);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      merged.push(item);
    }
    for (const entry of catalogEntries) {
      const norm = normalizeLookupId(entry.id);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      merged.push(catalogEntryToPreviewItem(entry));
    }
    return merged;
  }, [items, catalogEntries]);

  const briefingsById = useMemo(() => {
    const map = new Map<string, PaperBriefing>();
    for (const item of allItems) {
      map.set(item.arxivId, extractPaperBriefing(item));
    }
    return map;
  }, [allItems]);

  const frontierHubs = useMemo(
    () => buildFrontierHubs(allItems, briefingsById),
    [allItems, briefingsById],
  );

  const catalogCounts = useMemo(
    () =>
      computeCatalogCounts({
        items: allItems,
        savedArxivSet,
        radarEntries: [],
        dismissedArxivIds: [],
        radarProgress: {
          running: false,
          currentWatchName: '',
          completed: 0,
          total: 0,
          errors: [],
        },
      }),
    [allItems, savedArxivSet],
  );

  const lensCounts = useMemo(() => {
    const counts: Record<SmartLensId, number> = {
      'open-code': 0,
      benchmarks: 0,
      'systems-infra': 0,
      surveys: 0,
    };
    for (const item of allItems) {
      const b = briefingsById.get(item.arxivId);
      for (const lens of SMART_LENSES) {
        if (matchesSmartLens(item, lens.id, b)) counts[lens.id] += 1;
      }
    }
    return counts;
  }, [allItems, briefingsById]);

  const activeLabs = useMemo(() => buildActiveLabs(allItems, 14), [allItems]);

  const followedTopicsSet = useMemo(() => new Set(followedTopics ?? []), [followedTopics]);

  const followedTopicsCount = useMemo(
    () =>
      TOPIC_CATALOG.filter(
        (t) => t.id !== 'Tech & Labs' && followedTopicsSet.has(t.id),
      ).length,
    [followedTopicsSet],
  );

  const handleToggleFollow = useCallback(
    (topicId: string) => {
      const willFollow = !followedTopicsSet.has(topicId);
      onToggleFollowTopic(topicId);
      if (willFollow) {
        recordReadingMetric({ event: 'explicit_follow', surface: 'topics' });
      }
    },
    [followedTopicsSet, onToggleFollowTopic],
  );

  const trimmedQuery = searchQuery.trim();
  const parsedQuery = useMemo(() => parseSearchQuery(trimmedQuery), [trimmedQuery]);
  const effectiveFilter: BriefsFilter | null = trimmedQuery
    ? { kind: 'search', value: trimmedQuery, label: `“${trimmedQuery}”` }
    : activeRoom;

  const roomBaseItems = useMemo(() => {
    if (!effectiveFilter) return [];
    return allItems
      .filter((item) => matchesBriefsFilter(item, briefingsById.get(item.arxivId), effectiveFilter))
      .sort((a, b) => {
        if (effectiveFilter.kind === 'lens' && effectiveFilter.value === 'open-code') {
          return (
            (b.githubStars ?? 0) - (a.githubStars ?? 0) ||
            b.upvotes - a.upvotes ||
            b.publishedDate.localeCompare(a.publishedDate)
          );
        }
        return (
          (b.deck || (b.catalogMeta?.slideCount ?? 0) > 0 ? 1 : 0) -
            (a.deck || (a.catalogMeta?.slideCount ?? 0) > 0 ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate)
        );
      });
  }, [effectiveFilter, allItems, briefingsById]);

  const roomItems = useMemo(() => {
    if (roomSubFilter === 'all') return roomBaseItems;
    if (roomSubFilter === 'code') return roomBaseItems.filter((it) => hasImplementationCode(it));
    return roomBaseItems.filter((it) =>
      hasMeasuredBenchmark(it, briefingsById.get(it.arxivId)),
    );
  }, [roomBaseItems, roomSubFilter, briefingsById]);

  const renderedRoomItems = useMemo(
    () => roomItems.slice(0, roomRenderCount),
    [roomItems, roomRenderCount],
  );
  const hasMoreRoomItems = renderedRoomItems.length < roomItems.length;

  // Reset room render slice when switching rooms, subfilters, or search query
  useEffect(() => {
    setRoomRenderCount(INITIAL_ROOM_RENDER_COUNT);
  }, [effectiveFilter?.kind, effectiveFilter?.value, roomSubFilter]);

  const prefetchItems = useCallback(
    (candidates: readonly TrendingPaper[], limit = ROOM_PREFETCH_COUNT) => {
      if (!onEnsurePostsLoaded) return;
      const idsToPrefetch: string[] = [];
      const normsToPrefetch: string[] = [];
      for (const item of candidates) {
        if (item.deck || (item.catalogMeta?.slideCount ?? 0) <= 0) continue;
        const norm = normalizeLookupId(item.arxivId);
        if (!norm || prefetchedIdsRef.current.has(norm)) continue;
        prefetchedIdsRef.current.add(norm);
        idsToPrefetch.push(item.arxivId);
        normsToPrefetch.push(norm);
        if (idsToPrefetch.length >= limit) break;
      }
      if (idsToPrefetch.length > 0) {
        void onEnsurePostsLoaded(idsToPrefetch)
          .then((hydrated) => {
            const hydratedNorms = new Set(
              hydrated.map((it) => normalizeLookupId(it.arxivId)),
            );
            for (const norm of normsToPrefetch) {
              if (!hydratedNorms.has(norm)) {
                prefetchedIdsRef.current.delete(norm);
              }
            }
          })
          .catch(() => {
            for (const norm of normsToPrefetch) {
              prefetchedIdsRef.current.delete(norm);
            }
          });
      }
    },
    [onEnsurePostsLoaded],
  );

  // Warm the top unloaded decks silently when entering a Topic Room, Lens, Lab, or Search
  useEffect(() => {
    if (!effectiveFilter || renderedRoomItems.length === 0) return;
    if (effectiveFilter.kind === 'search') {
      const timer = window.setTimeout(() => {
        prefetchItems(renderedRoomItems, ROOM_PREFETCH_COUNT);
      }, 180);
      return () => window.clearTimeout(timer);
    }
    prefetchItems(renderedRoomItems, ROOM_PREFETCH_COUNT);
    return undefined;
  }, [effectiveFilter?.kind, effectiveFilter?.value, roomSubFilter, renderedRoomItems, prefetchItems]);

  // Progressive infinite scroll inside long topic rooms
  useEffect(() => {
    if (!hasMoreRoomItems || typeof IntersectionObserver === 'undefined') return;
    const sentinel = roomLoadMoreRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRoomRenderCount((prev) => prev + ROOM_RENDER_STEP);
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreRoomItems]);

  // Fallback: if /api/catalog has not loaded, pull older matching briefings directly from paginated endpoints
  useEffect(() => {
    if (
      catalogEntries.length > 0 ||
      !onEnsureArchiveMatches ||
      !feedPagination?.hasMore ||
      !effectiveFilter
    ) {
      return;
    }
    if (effectiveFilter.kind === 'topic') {
      onEnsureArchiveMatches({ topic: effectiveFilter.value });
      return;
    }
    if (effectiveFilter.kind === 'org' && effectiveFilter.value.trim().length >= 2) {
      onEnsureArchiveMatches({ q: effectiveFilter.value.trim() });
      return;
    }
    if (effectiveFilter.kind === 'search' && effectiveFilter.value.trim().length >= 2) {
      const timer = window.setTimeout(() => {
        onEnsureArchiveMatches({ q: effectiveFilter.value.trim() });
      }, 250);
      return () => window.clearTimeout(timer);
    }
  }, [catalogEntries.length, effectiveFilter, feedPagination?.hasMore, onEnsureArchiveMatches]);

  const archiveDeckTotal = Math.max(
    catalogCounts.fullDeckCount,
    (feedPagination?.totalPaperDecks ?? 0) + (feedPagination?.totalTechDecks ?? 0),
  );
  const archiveCatalogTotal = Math.max(
    catalogCounts.totalFeedItems,
    archiveDeckTotal + catalogCounts.otherStoriesCount,
  );

  const roomCodeCount = useMemo(
    () => roomBaseItems.filter((it) => hasImplementationCode(it)).length,
    [roomBaseItems],
  );
  const roomBenchCount = useMemo(
    () => roomBaseItems.filter((it) => hasMeasuredBenchmark(it, briefingsById.get(it.arxivId))).length,
    [roomBaseItems, briefingsById],
  );

  const canonicalMatchInItems = useMemo(() => {
    if (!parsedQuery.canonicalPaperId) return undefined;
    return allItems.find((it) =>
      matchesParsedSearchQuery({ arxivId: it.arxivId, fields: [] }, parsedQuery),
    );
  }, [allItems, parsedQuery]);

  useEffect(() => {
    if (!trimmedQuery || parsedQuery.inputKind === 'empty' || roomItems.length > 0) {
      if (!trimmedQuery || roomItems.length > 0) {
        lastNoResultsKeyRef.current = '';
      }
      return;
    }
    const key = `${parsedQuery.inputKind}:${parsedQuery.lower}`;
    if (lastNoResultsKeyRef.current === key) return;
    lastNoResultsKeyRef.current = key;
    recordReadingMetric({
      event: 'no_results',
      surface: 'topics',
      inputType: parsedQuery.inputKind,
    });
  }, [trimmedQuery, parsedQuery, roomItems.length]);

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape') return;
    if (searchQuery.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      onSearchChange('');
    } else {
      e.currentTarget.blur();
    }
  };

  // Modal state & keyboard navigation
  const modalItem = useMemo(
    () => (modalItemId ? allItems.find((i) => i.arxivId === modalItemId) ?? null : null),
    [allItems, modalItemId],
  );
  const isModalHydrating = Boolean(
    modalItem && modalHydratingId === modalItem.arxivId && !modalItem.deck,
  );
  const modalBriefing = modalItem ? briefingsById.get(modalItem.arxivId) ?? null : null;
  const modalSlides: CarouselSlide[] = useMemo(() => {
    if (!modalBriefing) return [];
    const safeVisuals = modalBriefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
    );
    return buildCarouselSlides({ ...modalBriefing, visuals: safeVisuals });
  }, [modalBriefing, brokenImages]);

  const goModalSlide = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, modalSlides.length - 1), nextIdx));
      setModalSlideIdx(clamped);
      const track = modalTrackRef.current;
      if (track) {
        track.scrollTo({ left: clamped * track.clientWidth, behavior: 'smooth' });
      }
    },
    [modalSlides.length],
  );

  useEffect(() => {
    if (!modalItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalItemId(null);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goModalSlide(modalSlideIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goModalSlide(modalSlideIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalItem, modalSlideIdx, goModalSlide]);

  const launchBriefsWithHydration = useCallback(
    (filterObj: BriefsFilter, candidates: TrendingPaper[]) => {
      if (onEnsurePostsLoaded) {
        const unloadedIds = candidates
          .filter((it) => !it.deck && (it.catalogMeta?.slideCount ?? 0) > 0)
          .slice(0, 16)
          .map((it) => it.arxivId);
        if (unloadedIds.length > 0) {
          void onEnsurePostsLoaded(unloadedIds);
        }
      }
      onLaunchBriefsFilter(filterObj);
    },
    [onEnsurePostsLoaded, onLaunchBriefsFilter],
  );

  const openModalFor = (arxivId: string) => {
    setModalItemId(arxivId);
    setModalSlideIdx(0);
    const target = allItems.find((i) => i.arxivId === arxivId);
    if (
      target &&
      !target.deck &&
      (target.catalogMeta?.slideCount ?? 0) > 0 &&
      onEnsurePostsLoaded
    ) {
      setModalHydratingId(arxivId);
      void onEnsurePostsLoaded([arxivId]).finally(() => {
        setModalHydratingId((cur) => (cur === arxivId ? null : cur));
      });
    } else {
      setModalHydratingId(null);
    }
    requestAnimationFrame(() => {
      if (modalTrackRef.current) modalTrackRef.current.scrollLeft = 0;
    });
  };

  const openRoom = (room: BriefsFilter) => {
    setInternalRoom(room);
    onRoomChange?.(room);
    setRoomSubFilter('all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeRoom = () => {
    setInternalRoom(null);
    onRoomChange?.(null);
    setRoomSubFilter('all');
    if (searchQuery) onSearchChange('');
  };

  // Room banner metadata (palette, subtitle, follow & radar watch status)
  const roomTopicMeta =
    effectiveFilter?.kind === 'topic'
      ? TOPIC_CATALOG.find((t) => t.id === effectiveFilter.value)
      : undefined;
  const roomLensMeta =
    effectiveFilter?.kind === 'lens'
      ? SMART_LENSES.find((l) => l.id === effectiveFilter.value)
      : undefined;

  const roomPalette = effectiveFilter
    ? getDeckPalette(
        roomTopicMeta?.paletteTopic ?? roomLensMeta?.paletteTopic ?? 'AI Research',
        `${effectiveFilter.kind}-${effectiveFilter.value}`,
      )
    : getDeckPalette('AI Research', 'topics');
  const roomDeckStyle = getDeckStyleVars(roomPalette) as CSSProperties;

  const canFollowRoom = Boolean(
    effectiveFilter?.kind === 'topic' && effectiveFilter.value !== 'Tech & Labs',
  );
  const isFollowingRoom = Boolean(
    canFollowRoom && effectiveFilter && followedTopicsSet.has(effectiveFilter.value),
  );

  const topicBasePath =
    effectiveFilter?.kind === 'topic' ? topicPathForName(effectiveFilter.value) : null;
  const topicRssHref =
    topicBasePath && topicBasePath !== '/topics'
      ? `${topicBasePath}/rss.xml`
      : topicBasePath === '/topics'
        ? '/rss.xml'
        : null;

  const canWatchRoom = Boolean(
    effectiveFilter && (effectiveFilter.kind === 'topic' || effectiveFilter.kind === 'org'),
  );
  const isWatchingRoom = useMemo(() => {
    if (!effectiveFilter || !canWatchRoom) return false;
    const needle = effectiveFilter.value.toLowerCase();
    return watches.some(
      (w) =>
        w.enabled &&
        (w.name.toLowerCase().includes(needle) ||
          w.keywords.toLowerCase().includes(needle) ||
          w.authors.some((a) => a.toLowerCase() === needle)),
    );
  }, [effectiveFilter, canWatchRoom, watches]);

  const handleWatchRoom = () => {
    if (!effectiveFilter || isWatchingRoom) return;
    if (effectiveFilter.kind === 'topic' && roomTopicMeta) {
      onCreateRadarWatch({
        name: `${roomTopicMeta.label} Frontier`,
        enabled: true,
        categories: roomTopicMeta.radarCategories,
        keywords: roomTopicMeta.radarKeywords,
        authors: [],
        maxResults: 20,
        color: roomPalette.mark,
      });
    } else if (effectiveFilter.kind === 'org') {
      onCreateRadarWatch({
        name: effectiveFilter.label,
        enabled: true,
        categories: ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV'],
        keywords: effectiveFilter.label.toLowerCase(),
        authors: [],
        maxResults: 15,
        color: roomPalette.mark,
      });
    }
  };

  return (
    <div className="topics-workspace">
      {/* Compact Search & Telemetry Header */}
      <header className="topics-header">
        <div className="topics-header-top">
          <div>
            {effectiveFilter ? (
              <a
                href="/topics"
                className="topics-title"
                style={{ color: 'inherit', textDecoration: 'none', display: 'inline-block' }}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                    e.preventDefault();
                    closeRoom();
                  }
                }}
              >
                Topics
              </a>
            ) : (
              <h1 className="topics-title">Topics</h1>
            )}
            <p className="topics-subtitle">
              {frontierHubs.length} frontiers · {archiveDeckTotal}{' '}
              {archiveDeckTotal === 1 ? 'deck' : 'decks'} ·{' '}
              {catalogCounts.otherStoriesCount}{' '}
              {catalogCounts.otherStoriesCount === 1 ? 'other story' : 'other stories'} (
              {archiveCatalogTotal}{' '}
              {archiveCatalogTotal === 1 ? 'briefing' : 'briefings'})
              {followedTopicsCount > 0
                ? ` · ${followedTopicsCount} followed`
                : ' · Follow any topic to tune For You'}
            </p>
          </div>
          {!effectiveFilter && (
            <a
              href="/weekly"
              className="topic-room-cta"
              style={{
                height: '30px',
                padding: '0 11px',
                fontSize: '12px',
                textDecoration: 'none',
                alignSelf: 'flex-start',
              }}
            >
              <Newspaper size={13} aria-hidden="true" />
              <span>Weekly Roundup</span>
            </a>
          )}
        </div>

        <div className="explore-search-wrap">
          <Search size={16} className="explore-search-icon" aria-hidden="true" />
          <input
            ref={setSearchInputRef}
            type="search"
            className="explore-search-input"
            placeholder="Search papers, benchmarks, labs, authors, or paste arXiv / HF link…"
            aria-label="Search topics and briefings"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={handleSearchKeyDown}
          />
          {searchQuery && (
            <button
              type="button"
              className="explore-search-clear"
              onClick={() => {
                onSearchChange('');
                searchRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {trimmedQuery.length > 0 && (
          <div className="section-query-status" role="status" aria-live="polite">
            <span className="section-query-count">
              {roomItems.length} of {allItems.length} in Topics
            </span>
            <button
              type="button"
              className="section-query-chip"
              onClick={() => {
                onSearchChange('');
                searchRef.current?.focus();
              }}
              aria-label={`Clear search query ${trimmedQuery}`}
            >
              <span>{trimmedQuery}</span>
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      {/* STATE 1: Visual Frontier Map + Smart Lenses + Active Labs */}
      {!effectiveFilter ? (
        <div className="topics-hub-body">
          {/* Section 1: Visual Jewel Frontier Hubs */}
          <section className="topics-section" aria-labelledby="topics-frontiers-heading">
            <div className="topics-section-head">
              <h2 id="topics-frontiers-heading" className="topics-section-title">
                Research &amp; Tech Frontiers
              </h2>
              <span className="topics-section-hint">Tap to open · Follow tunes For You</span>
            </div>

            <div className="frontier-grid" role="list">
              {frontierHubs.map((hub) => {
                const pal = getDeckPalette(hub.meta.paletteTopic, `hub-${hub.meta.id}`);
                const hubStyle = getDeckStyleVars(pal) as CSSProperties;
                const followable = hub.meta.id !== 'Tech & Labs';
                const isFollowed = followable && followedTopicsSet.has(hub.meta.id);
                const isSuggestedFromReading =
                  followable && !isFollowed && (tasteProfile.topicWeights[hub.meta.id] ?? 0) >= 6;
                const filterObj: BriefsFilter = {
                  kind: 'topic',
                  value: hub.meta.id,
                  label: hub.meta.label,
                };
                const topicHref = topicPathForName(hub.meta.id);

                return (
                  <article
                    key={hub.meta.id}
                    role="listitem"
                    className="frontier-card"
                    style={hubStyle}
                    onClick={() => openRoom(filterObj)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openRoom(filterObj);
                      }
                    }}
                    tabIndex={0}
                    aria-label={`${hub.meta.label}: ${hub.items.length} briefings`}
                  >
                    <DeckCoverArt motif={pal.motif} seedKey={`hub-${hub.meta.id}`} />

                    <div className="frontier-card-inner">
                      <div className="frontier-card-top">
                        <div className="frontier-title-group">
                          <h3 className="frontier-card-name">
                            <a
                              href={topicHref}
                              style={{ color: 'inherit', textDecoration: 'none' }}
                              onClick={(e) => {
                                if (
                                  !e.metaKey &&
                                  !e.ctrlKey &&
                                  !e.shiftKey &&
                                  !e.altKey &&
                                  e.button === 0
                                ) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openRoom(filterObj);
                                } else {
                                  e.stopPropagation();
                                }
                              }}
                            >
                              {hub.meta.label}
                            </a>
                          </h3>
                          <span className="frontier-card-count">{hub.items.length}</span>
                        </div>

                        {followable && (
                          <button
                            type="button"
                            className={`frontier-follow-btn ${isFollowed ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleFollow(hub.meta.id);
                            }}
                            aria-pressed={isFollowed}
                            title={
                              isFollowed
                                ? `Following ${hub.meta.label} in For You`
                                : `Boost ${hub.meta.label} in For You`
                            }
                          >
                            {isFollowed ? <Check size={12} strokeWidth={2.5} /> : <Plus size={12} strokeWidth={2.4} />}
                            <span>{isFollowed ? 'Following' : 'Follow'}</span>
                          </button>
                        )}
                      </div>

                      <div className="frontier-lead">
                        {isSuggestedFromReading && (
                          <span
                            className="frontier-suggested-hint"
                            style={{
                              alignSelf: 'flex-start',
                              fontFamily: 'var(--font-sans)',
                              fontSize: '10.5px',
                              fontWeight: 600,
                              lineHeight: 1.2,
                              padding: '2px 7px',
                              borderRadius: '999px',
                              border: '1px solid rgba(255, 255, 255, 0.2)',
                              background: 'rgba(9, 11, 16, 0.28)',
                              color:
                                'color-mix(in srgb, var(--deck-paper, #edf3fa) 82%, transparent)',
                            }}
                          >
                            Suggested from your reading
                          </span>
                        )}
                        {hub.leadMetric && (
                          <span className="frontier-lead-metric">{hub.leadMetric.value}</span>
                        )}
                        <p className="frontier-lead-title">{hub.leadHeadline}</p>
                      </div>

                      <div className="frontier-card-foot">
                        <span className="frontier-card-stats">
                          {hub.codeCount > 0 ? `${hub.codeCount} code` : `${hub.items.length} briefs`}
                          {hub.benchmarkCount > 0 && (
                            <span className="frontier-stat-extra">
                              {' '}
                              · {hub.benchmarkCount} benchmarks
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          className="frontier-swipe-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            launchBriefsWithHydration(filterObj, hub.items);
                          }}
                          aria-label={`Swipe ${hub.meta.label} in Briefs`}
                        >
                          <Layers size={12} />
                          <span>Swipe</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Section 2: Smart Lenses (Unique Slices Feed/Briefs Don't Offer) */}
          <section className="topics-section" aria-labelledby="topics-lenses-heading">
            <div className="topics-section-head">
              <h2 id="topics-lenses-heading" className="topics-section-title">
                Smart Lenses
              </h2>
              <span className="topics-section-hint">High-signal cuts across all feeds</span>
            </div>

            <div className="lenses-grid">
              {SMART_LENSES.map((lens) => {
                const count = lensCounts[lens.id];
                const pal = getDeckPalette(lens.paletteTopic, lens.paletteSeed);
                const lensStyle = getDeckStyleVars(pal) as CSSProperties;
                const lensHref =
                  lens.id === 'open-code'
                    ? '/open-code'
                    : lens.id === 'benchmarks'
                      ? '/benchmarks'
                      : null;
                if (lensHref && count > 0) {
                  return (
                    <a
                      key={lens.id}
                      href={lensHref}
                      className="lens-card"
                      style={lensStyle}
                      onClick={(e) => {
                        if (
                          !e.metaKey &&
                          !e.ctrlKey &&
                          !e.shiftKey &&
                          !e.altKey &&
                          e.button === 0
                        ) {
                          e.preventDefault();
                          openRoom({ kind: 'lens', value: lens.id, label: lens.label });
                        }
                      }}
                    >
                      <div className="lens-card-top">
                        <span className="lens-icon-box" aria-hidden="true">
                          <LensIcon id={lens.id} />
                        </span>
                        <span className="lens-count">{count}</span>
                      </div>
                      <strong className="lens-label">{lens.label}</strong>
                      <span className="lens-sub">{lens.subtitle}</span>
                    </a>
                  );
                }
                return (
                  <button
                    key={lens.id}
                    type="button"
                    className="lens-card"
                    style={lensStyle}
                    disabled={count === 0}
                    onClick={() =>
                      openRoom({ kind: 'lens', value: lens.id, label: lens.label })
                    }
                  >
                    <div className="lens-card-top">
                      <span className="lens-icon-box" aria-hidden="true">
                        <LensIcon id={lens.id} />
                      </span>
                      <span className="lens-count">{count}</span>
                    </div>
                    <strong className="lens-label">{lens.label}</strong>
                    <span className="lens-sub">{lens.subtitle}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 3: Active Labs & Sources */}
          {activeLabs.length > 0 && (
            <section className="topics-section" aria-labelledby="topics-labs-heading">
              <div className="topics-section-head">
                <h2 id="topics-labs-heading" className="topics-section-title">
                  Active Labs &amp; Sources
                </h2>
                <span className="topics-section-hint">Filter by publisher or research lab</span>
              </div>

              <div className="labs-cloud">
                {activeLabs.map((lab) => (
                  <button
                    key={lab.name}
                    type="button"
                    className="lab-chip"
                    onClick={() =>
                      openRoom({ kind: 'org', value: lab.name, label: lab.name })
                    }
                  >
                    <span
                      className={`lab-chip-dot ${lab.isTechSource ? 'is-tech' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="lab-chip-name">{lab.name}</span>
                    <span className="lab-chip-count">{lab.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* STATE 2 & 3: Focused Topic / Lens / Lab Room or Instant Search Results */
        <div className="topic-room">
          <section className="topic-room-banner" style={roomDeckStyle}>
            <DeckCoverArt
              motif={roomPalette.motif}
              seedKey={`room-${effectiveFilter.kind}-${effectiveFilter.value}`}
            />
            <div className="topic-room-banner-inner">
              <div className="topic-room-banner-top">
                <a
                  href="/topics"
                  className="topic-room-back"
                  style={{ textDecoration: 'none' }}
                  onClick={(e) => {
                    if (
                      !e.metaKey &&
                      !e.ctrlKey &&
                      !e.shiftKey &&
                      !e.altKey &&
                      e.button === 0
                    ) {
                      e.preventDefault();
                      closeRoom();
                    }
                  }}
                >
                  <ArrowLeft size={14} />
                  <span>All Topics</span>
                </a>
                <span className="topic-room-meta-pill">
                  {roomBaseItems.length} {roomBaseItems.length === 1 ? 'brief' : 'briefs'}
                  {roomCodeCount > 0 ? ` · ${roomCodeCount} with code` : ''}
                </span>
              </div>

              <div className="topic-room-heading-block">
                <h1 className="topic-room-title">
                  {effectiveFilter.kind === 'search'
                    ? `Results for ${effectiveFilter.label}`
                    : effectiveFilter.label}
                </h1>
                <p className="topic-room-sub">
                  {roomTopicMeta?.subtitle ??
                    roomLensMeta?.subtitle ??
                    (effectiveFilter.kind === 'org'
                      ? `Latest briefings from ${effectiveFilter.label}`
                      : 'Matching titles, metrics, labs, and arXiv IDs')}
                </p>
              </div>

              <div className="topic-room-actions">
                {roomBaseItems.length > 0 && (
                  <button
                    type="button"
                    className="topic-room-cta topic-room-cta--primary"
                    onClick={() => launchBriefsWithHydration(effectiveFilter, roomBaseItems)}
                  >
                    <Layers size={14} />
                    <span>Swipe {roomBaseItems.length} in Briefs</span>
                  </button>
                )}

                {canFollowRoom && (
                  <button
                    type="button"
                    className={`topic-room-cta ${isFollowingRoom ? 'is-active' : ''}`}
                    aria-pressed={isFollowingRoom}
                    onClick={() => handleToggleFollow(effectiveFilter.value)}
                  >
                    {isFollowingRoom ? <Check size={14} /> : <Plus size={14} />}
                    <span>{isFollowingRoom ? 'Following in For You' : 'Follow in For You'}</span>
                  </button>
                )}

                {canWatchRoom && (
                  <button
                    type="button"
                    className={`topic-room-cta ${isWatchingRoom ? 'is-active' : ''}`}
                    disabled={isWatchingRoom}
                    onClick={handleWatchRoom}
                  >
                    <Radar size={14} />
                    <span>{isWatchingRoom ? 'Watched in Radar' : 'Watch in Radar'}</span>
                  </button>
                )}

                {topicRssHref && (
                  <>
                    <a
                      href={topicRssHref}
                      target="_blank"
                      rel="noreferrer"
                      className="topic-room-cta"
                      style={{
                        height: '30px',
                        padding: '0 11px',
                        fontSize: '12px',
                        opacity: 0.9,
                        textDecoration: 'none',
                      }}
                    >
                      <Rss size={13} aria-hidden="true" />
                      <span>Topic RSS</span>
                    </a>
                    <a
                      href="/weekly"
                      className="topic-room-cta"
                      style={{
                        height: '30px',
                        padding: '0 11px',
                        fontSize: '12px',
                        opacity: 0.9,
                        textDecoration: 'none',
                      }}
                    >
                      <Newspaper size={13} aria-hidden="true" />
                      <span>Weekly Roundup</span>
                    </a>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Compact Sub-Filter Bar inside Room */}
          {(roomBaseItems.length > 2 || roomSubFilter !== 'all') &&
            effectiveFilter.kind !== 'lens' &&
            (roomCodeCount > 0 || roomBenchCount > 0 || roomSubFilter !== 'all') && (
              <div className="room-subfilters" role="tablist" aria-label="Refine topic">
                <button
                  type="button"
                  role="tab"
                  aria-selected={roomSubFilter === 'all'}
                  className={`explore-chip ${roomSubFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setRoomSubFilter('all')}
                >
                  All ({roomBaseItems.length})
                </button>
                {roomCodeCount > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomSubFilter === 'code'}
                    className={`explore-chip ${roomSubFilter === 'code' ? 'active' : ''}`}
                    onClick={() => setRoomSubFilter('code')}
                  >
                    Open Code ({roomCodeCount})
                  </button>
                )}
                {roomBenchCount > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomSubFilter === 'benchmarks'}
                    className={`explore-chip ${roomSubFilter === 'benchmarks' ? 'active' : ''}`}
                    onClick={() => setRoomSubFilter('benchmarks')}
                  >
                    Benchmarks ({roomBenchCount})
                  </button>
                )}
              </div>
            )}

          {roomItems.length === 0 ? (
            (() => {
              const isHiddenBySubFilter =
                roomSubFilter !== 'all' &&
                (Boolean(canonicalMatchInItems) || roomBaseItems.length > 0);
              const importLabel = parsedQuery.arxivId
                ? `Import arXiv:${parsedQuery.arxivId}`
                : 'Import paper';
              const arxivHref = parsedQuery.arxivId
                ? `https://arxiv.org/abs/${encodeURIComponent(parsedQuery.arxivId)}`
                : null;

              if (isHiddenBySubFilter) {
                return (
                  <div className="empty-state" style={{ marginTop: 20 }}>
                    <h3>Matching briefing hidden by room filter</h3>
                    <p>
                      This paper exists in Topics, but doesn’t match the active “
                      {roomSubFilter === 'code' ? 'Open Code' : 'Benchmarks'}” filter.
                    </p>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'center',
                        gap: '8px',
                        marginTop: '4px',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setRoomSubFilter('all')}
                      >
                        Reset room filter
                      </button>
                      {trimmedQuery && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            onSearchChange('');
                            searchRef.current?.focus();
                          }}
                        >
                          Clear search
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={closeRoom}
                      >
                        Back to Topics
                      </button>
                    </div>
                  </div>
                );
              }

              if (parsedQuery.canonicalPaperId) {
                return (
                  <div className="empty-state" style={{ marginTop: 20 }}>
                    <h3>
                      {parsedQuery.arxivId
                        ? `arXiv:${parsedQuery.arxivId} isn’t in today’s Topics catalog`
                        : 'Paper not in today’s Topics catalog'}
                    </h3>
                    <p>
                      Import this paper directly into your library or open the source page on
                      arXiv.
                    </p>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'center',
                        gap: '8px',
                        marginTop: '4px',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenImportWithInput?.(trimmedQuery)}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span>{importLabel}</span>
                      </button>
                      {arxivHref && (
                        <a
                          href={arxivHref}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            recordReadingMetric({ event: 'source_open', surface: 'topics' })
                          }
                        >
                          <ExternalLink size={14} aria-hidden="true" />
                          <span>Open on arXiv</span>
                        </a>
                      )}
                      {trimmedQuery && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            onSearchChange('');
                            searchRef.current?.focus();
                          }}
                        >
                          Clear search
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={closeRoom}
                      >
                        Back to Topics
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div className="empty-state" style={{ marginTop: 20 }}>
                  <h3>No matching briefings</h3>
                  <p>Try a broader query, paste an arXiv ID or URL, or return to all frontiers.</p>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'center',
                      gap: '8px',
                      marginTop: '4px',
                    }}
                  >
                    {trimmedQuery && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onSearchChange('');
                          searchRef.current?.focus();
                        }}
                      >
                        Clear search
                      </button>
                    )}
                    <button
                      type="button"
                      className={trimmedQuery ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'}
                      onClick={closeRoom}
                    >
                      Back to Topics
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="room-list" role="list" aria-label="Topic briefings">
              {renderedRoomItems.map((item) => {
                const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
                const pal = getDeckPalette(item.topic, item.arxivId);
                const rowStyle = getDeckStyleVars(pal) as CSSProperties;
                const isTech = isTechFeedItem(item);
                const slideCount =
                  item.deck?.slides.length ??
                  item.catalogMeta?.slideCount ??
                  Math.max(1, buildCarouselSlides({ ...briefing, visuals: [] }).length);
                const creator = item.orgName || item.sourceName || item.authors[0] || UNKNOWN_CREATOR;
                const headline =
                  briefing.hookHeadline || item.catalogMeta?.coverHeading || stripLatex(item.title);
                const gist = briefing.gist || item.aiSummary || item.abstract;
                const rowMetric = briefing.metric ?? item.catalogMeta?.metric;
                const canonicalId = normalizeCanonicalArxivId(item.arxivId);
                const communityCount = canonicalId ? communityCounts[canonicalId] : undefined;
                const isLiked = likedSet.has(item.arxivId);
                const voteInfo = formatVoteDisplay({
                  item,
                  isLiked,
                  communityCount,
                  communityVotesEnabled,
                });
                const codeLink = classifyCodeLink(item);
                const isSurvey = isSurveyOrDeepGuide(item);

                return (
                  <article
                    key={item.arxivId}
                    role="listitem"
                    tabIndex={0}
                    className="room-row"
                    style={rowStyle}
                    onMouseEnter={() => prefetchItems([item], 1)}
                    onFocus={() => prefetchItems([item], 1)}
                    onTouchStart={() => prefetchItems([item], 1)}
                    onClick={() => openModalFor(item.arxivId)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        openModalFor(item.arxivId);
                      }
                    }}
                    aria-label={headline}
                  >
                    <div className="room-row-main">
                      <div className="room-row-meta-top">
                        <span className="room-row-kind">
                          <span className="topic-card-dot" aria-hidden="true" />
                          {isTech ? 'TECH' : 'PAPER'} · {item.topic}
                        </span>
                        <span
                          className="room-row-right-meta"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            justifyContent: 'flex-end',
                            gap: '6px',
                            flexShrink: 1,
                            minWidth: 0,
                          }}
                        >
                          <span>{slideCount} slides</span>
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
                            className={`vote-quanta-btn ${isLiked ? 'active' : ''}`}
                            aria-pressed={isLiked}
                            aria-label={voteInfo.quantaAriaLabel}
                            title={voteInfo.quantaTitle}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleLike(item.arxivId);
                            }}
                          >
                            <ArrowUp size={12} strokeWidth={2.2} aria-hidden="true" />
                            <span>{voteInfo.quantaButtonText}</span>
                          </button>
                          <span>{formatRelativeAge(item.publishedDate)}</span>
                        </span>
                      </div>

                      <h3 className="room-row-title">
                        <a
                          href={postPath(item.arxivId)}
                          style={{ color: 'inherit', textDecoration: 'none' }}
                          onClick={(e) => {
                            if (
                              !e.metaKey &&
                              !e.ctrlKey &&
                              !e.shiftKey &&
                              !e.altKey &&
                              e.button === 0
                            ) {
                              e.preventDefault();
                              e.stopPropagation();
                              openModalFor(item.arxivId);
                            } else {
                              e.stopPropagation();
                            }
                          }}
                        >
                          {headline}
                        </a>
                      </h3>

                      {gist && <p className="room-row-gist">{gist}</p>}

                      <div className="room-row-tags">
                        <span className="room-row-creator">{creator}</span>
                        {rowMetric && (
                          <span className="room-row-metric">{rowMetric.value}</span>
                        )}
                        {isSurvey && (
                          <span className="room-row-code">
                            <BookOpen size={11} aria-hidden="true" />
                            <span>Survey</span>
                          </span>
                        )}
                        {codeLink.kind !== 'none' && codeLink.url && (
                          <a
                            href={codeLink.url}
                            target="_blank"
                            rel="noreferrer"
                            className="room-row-code"
                            style={{ textDecoration: 'none' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              recordReadingMetric({
                                event:
                                  codeLink.kind === 'implementation' ? 'code_open' : 'source_open',
                                surface: 'topics',
                              });
                            }}
                          >
                            {codeLink.kind === 'implementation' ? (
                              <Code2 size={11} aria-hidden="true" />
                            ) : (
                              <ExternalLink size={11} aria-hidden="true" />
                            )}
                            <span>
                              {codeLink.kind === 'implementation' &&
                              item.githubStars &&
                              item.githubStars > 0
                                ? formatCompactStars(item.githubStars)
                                : codeLink.label}
                            </span>
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
              {(hasMoreRoomItems || (catalogEntries.length === 0 && feedPagination?.hasMore)) && (
                <div ref={roomLoadMoreRef} className="explore-load-more-wrap">
                  <button
                    type="button"
                    className="feed-load-more-btn"
                    disabled={
                      catalogEntries.length === 0 &&
                      Boolean(feedPagination?.loadingMore) &&
                      !hasMoreRoomItems
                    }
                    onClick={() => {
                      if (hasMoreRoomItems) {
                        setRoomRenderCount((c) => c + ROOM_RENDER_STEP);
                        if (
                          catalogEntries.length === 0 &&
                          roomRenderCount + ROOM_RENDER_STEP >= roomItems.length &&
                          feedPagination?.hasMore &&
                          !feedPagination.loadingMore
                        ) {
                          onLoadMoreFeed?.();
                        }
                      } else if (
                        catalogEntries.length === 0 &&
                        feedPagination?.hasMore &&
                        !feedPagination.loadingMore
                      ) {
                        onLoadMoreFeed?.();
                      }
                    }}
                  >
                    {catalogEntries.length === 0 &&
                    feedPagination?.loadingMore &&
                    !hasMoreRoomItems
                      ? 'Loading older briefings…'
                      : hasMoreRoomItems
                        ? `Show more (${roomItems.length - roomRenderCount} more${catalogEntries.length === 0 && feedPagination?.hasMore ? '+' : ''})`
                        : 'Load older briefings from archive'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* In-Place Focused Deck Viewer Modal */}
      {modalItem && (isModalHydrating || (modalBriefing && modalSlides.length > 0)) && (() => {
        const pal = getDeckPalette(modalItem.topic, modalItem.arxivId);
        const deckStyle = getDeckStyleVars(pal) as CSSProperties;
        const modalCanonicalId = normalizeCanonicalArxivId(modalItem.arxivId);
        const savedPaper =
          savedPaperByArxiv.get(modalItem.arxivId.toLowerCase().trim()) ??
          (modalCanonicalId ? savedPaperByArxiv.get(modalCanonicalId) : undefined);
        const isSaved =
          Boolean(savedPaper) || savedArxivSet.has(modalItem.arxivId.toLowerCase());
        const isLiked = likedSet.has(modalItem.arxivId);
        const modalCommunityCount = modalCanonicalId
          ? communityCounts[modalCanonicalId]
          : undefined;
        const modalVoteInfo = formatVoteDisplay({
          item: modalItem,
          isLiked,
          communityCount: modalCommunityCount,
          communityVotesEnabled,
        });
        const modalCodeLink = classifyCodeLink(modalItem);
        const creator = modalItem.orgName || modalItem.authors[0] || UNKNOWN_CREATOR;
        const authorLine =
          modalItem.authors.length > 0
            ? `${modalItem.authors[0]}${modalItem.authors.length > 1 ? ' et al.' : ''}`
            : creator;
        const displayTitle = stripLatex(modalItem.title);
        const sourceLinks: SlideSourceLink[] = [];
        if (modalItem.url) {
          sourceLinks.push({
            label: isTechFeedItem(modalItem) ? 'Article' : 'Paper',
            displayUrl: formatCleanDisplayUrl(modalItem.url),
            href: modalItem.url,
            onClick: () => {
              recordReadingMetric({ event: 'source_open', surface: 'topics' });
            },
          });
        }
        if (modalCodeLink.kind !== 'none' && modalCodeLink.url) {
          sourceLinks.push({
            label: modalCodeLink.label,
            displayUrl: formatCleanDisplayUrl(modalCodeLink.url),
            href: modalCodeLink.url,
            onClick: () => {
              recordReadingMetric({
                event: modalCodeLink.kind === 'implementation' ? 'code_open' : 'source_open',
                surface: 'topics',
              });
            },
          });
        }

        return (
          <div
            className="explore-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={displayTitle}
            onClick={() => setModalItemId(null)}
          >
            <div
              className="explore-modal-card"
              style={deckStyle}
              onClick={(e) => e.stopPropagation()}
            >
              <header className="explore-modal-head">
                <div className="qf-signal-head">
                  <span
                    className="qf-signal-badge"
                    style={{ '--sig-accent': pal.mark, '--sig-glow': pal.glow } as CSSProperties}
                  >
                    <span className="qf-signal-dot" aria-hidden="true" />
                    {isTechFeedItem(modalItem) ? 'TECH' : 'PAPER'}
                  </span>
                  <div className="explore-modal-creator-meta">
                    <strong>{creator}</strong>
                    <span>{modalItem.topic}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setModalItemId(null)}
                  aria-label="Close briefing"
                >
                  <X size={18} />
                </button>
              </header>

              <div className="post-stage explore-modal-stage">
                {isModalHydrating ? (
                  <div className="explore-modal-loading" role="status" aria-live="polite">
                    <span className="explore-modal-loading-eyebrow">{modalItem.topic}</span>
                    <strong className="explore-modal-loading-title">{displayTitle}</strong>
                    <span className="explore-modal-loading-sub">
                      Loading {modalItem.catalogMeta?.slideCount ?? ''} briefing slides…
                    </span>
                  </div>
                ) : (
                  <>
                    {modalSlides.length > 1 && (
                      <div className="post-progress-bar" aria-hidden="true">
                        {modalSlides.map((_, sIdx) => (
                          <span
                            key={sIdx}
                            className={`post-progress-seg ${
                              sIdx < modalSlideIdx
                                ? 'is-done'
                                : sIdx === modalSlideIdx
                                  ? 'is-active'
                                  : ''
                            }`}
                          />
                        ))}
                      </div>
                    )}

                    {modalSlideIdx > 0 && (
                      <button
                        type="button"
                        className="post-carousel-arrow post-carousel-arrow--prev"
                        aria-label="Previous slide"
                        onClick={() => goModalSlide(modalSlideIdx - 1)}
                      >
                        <ChevronLeft size={16} />
                      </button>
                    )}

                    {modalSlideIdx < modalSlides.length - 1 && (
                      <button
                        type="button"
                        className="post-carousel-arrow post-carousel-arrow--next"
                        aria-label="Next slide"
                        onClick={() => goModalSlide(modalSlideIdx + 1)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    )}

                    <div
                      ref={modalTrackRef}
                      className="post-carousel-track"
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        if (el.clientWidth > 0) {
                          const next = Math.round(el.scrollLeft / el.clientWidth);
                          if (next !== modalSlideIdx) setModalSlideIdx(next);
                        }
                      }}
                    >
                      {modalBriefing &&
                        modalSlides.map((sl, sIdx) => (
                          <div key={sIdx} className="post-carousel-slide">
                            <PaperSlide
                              slide={sl}
                              briefing={modalBriefing}
                              dormant={Math.abs(sIdx - modalSlideIdx) > 1}
                              isActive={sIdx === modalSlideIdx}
                              hasNext={modalSlides.length > 1}
                              arxivId={modalItem.arxivId}
                              displayTitle={displayTitle}
                              authorLine={authorLine}
                              slideIndex={sIdx}
                              slideCount={modalSlides.length}
                              readTime={computeReadTime(modalSlides.length)}
                              coverMotif={pal.motif}
                              sourceLinks={sl.kind === 'outro' ? sourceLinks : undefined}
                              onBrokenImage={markImageBroken}
                              outroActions={
                                <>
                                  <a
                                    href={isTechFeedItem(modalItem) ? modalItem.url : modalItem.pdfUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="post-pill post-pill--primary"
                                    onClick={() =>
                                      recordReadingMetric({ event: 'source_open', surface: 'topics' })
                                    }
                                  >
                                    {isTechFeedItem(modalItem) ? (
                                      <ExternalLink size={13} />
                                    ) : (
                                      <FileText size={13} />
                                    )}
                                    <span>{isTechFeedItem(modalItem) ? 'Read Article' : 'Read PDF'}</span>
                                  </a>
                                  {onSharePost && (
                                    <button
                                      type="button"
                                      className="post-pill"
                                      onClick={() =>
                                        onSharePost(modalItem, modalSlideIdx, modalSlides.length)
                                      }
                                    >
                                      <Share2 size={13} />
                                      <span>Share</span>
                                    </button>
                                  )}
                                </>
                              }
                            />
                          </div>
                        ))}
                    </div>
                  </>
                )}
              </div>

              <footer className="explore-modal-actions">
                <div
                  className="explore-modal-actions-left"
                  style={{ flexWrap: 'wrap', gap: '6px' }}
                >
                  {modalVoteInfo.sourceBadgeText && (
                    <span
                      className="vote-source-pill"
                      aria-label={modalVoteInfo.sourceAriaLabel}
                      title={modalVoteInfo.sourceAriaLabel}
                    >
                      {modalVoteInfo.sourceBadgeText}
                    </span>
                  )}

                  <button
                    type="button"
                    className={`post-action-btn vote-quanta-btn ${isLiked ? 'active' : ''}`}
                    onClick={() => onToggleLike(modalItem.arxivId)}
                    aria-pressed={isLiked}
                    aria-label={modalVoteInfo.quantaAriaLabel}
                    title={modalVoteInfo.quantaTitle}
                  >
                    <ArrowUp size={17} strokeWidth={2} aria-hidden="true" />
                    <span>{modalVoteInfo.quantaButtonText}</span>
                  </button>

                  <a
                    href={isTechFeedItem(modalItem) ? modalItem.url : modalItem.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="post-action-btn"
                    title={isTechFeedItem(modalItem) ? 'Read article' : 'Open PDF'}
                    aria-label={isTechFeedItem(modalItem) ? 'Read article' : 'Open PDF'}
                    onClick={() =>
                      recordReadingMetric({ event: 'source_open', surface: 'topics' })
                    }
                  >
                    {isTechFeedItem(modalItem) ? (
                      <ExternalLink size={16} aria-hidden="true" />
                    ) : (
                      <FileText size={16} aria-hidden="true" />
                    )}
                  </a>

                  {modalCodeLink.kind !== 'none' && modalCodeLink.url && (
                    <a
                      href={modalCodeLink.url}
                      target="_blank"
                      rel="noreferrer"
                      className="post-action-btn"
                      title={
                        modalCodeLink.kind === 'implementation'
                          ? 'Open Code'
                          : `Open ${modalCodeLink.label}`
                      }
                      aria-label={
                        modalCodeLink.kind === 'implementation' &&
                        modalItem.githubStars &&
                        modalItem.githubStars > 0
                          ? `Open Code (${formatCompactStars(modalItem.githubStars)} stars)`
                          : modalCodeLink.label
                      }
                      onClick={() =>
                        recordReadingMetric({
                          event:
                            modalCodeLink.kind === 'implementation' ? 'code_open' : 'source_open',
                          surface: 'topics',
                        })
                      }
                    >
                      {modalCodeLink.kind === 'implementation' ? (
                        <Code2 size={16} aria-hidden="true" />
                      ) : (
                        <ExternalLink size={15} aria-hidden="true" />
                      )}
                      <span>
                        {modalCodeLink.kind === 'implementation' &&
                        modalItem.githubStars &&
                        modalItem.githubStars > 0
                          ? formatCompactStars(modalItem.githubStars)
                          : modalCodeLink.label}
                      </span>
                    </a>
                  )}

                  {onSharePost && (
                    <button
                      type="button"
                      className="post-action-btn"
                      onClick={() => onSharePost(modalItem, modalSlideIdx, modalSlides.length)}
                      aria-label="Share briefing"
                    >
                      <Share2 size={16} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={`post-action-btn ${isSaved ? 'active' : ''}`}
                  onClick={() => {
                    if (savedPaper) {
                      onOpenPaper(savedPaper.id);
                    } else {
                      const res = onSaveItem(modalItem);
                      if (!res.duplicate) {
                        recordReadingMetric(
                          { event: 'save_success', surface: 'topics' },
                          { dedupeKey: modalItem.arxivId },
                        );
                      }
                    }
                  }}
                  aria-label={isSaved ? 'Open saved paper' : 'Save paper'}
                >
                  {isSaved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
                </button>
              </footer>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
