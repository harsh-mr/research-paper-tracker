import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type UIEvent,
} from 'react';
import {
  ArrowUp,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  ExternalLink,
  FileText,
  Share2,
  X,
} from 'lucide-react';
import type {
  Paper,
  RadarWatch,
  TasteProfile,
  TasteSignalKind,
  TrendingPaper,
} from '../types/paper';
import type { AddPaperOptions } from '../state/useTrackerStore';
import { isTechFeedItem } from '../services/techFeedApi';
import { loadFeedRankingPolicy, rankForYouFeed } from '../services/feedRanker';
import { stabilizeAppendOrder } from '../services/feedOrderStability';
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
import { stripLatex } from '../services/paperSummary';
import { matchesBriefsFilter, type BriefsFilter } from '../services/topicCatalog';
import { PaperSlide, type SlideSourceLink } from './PaperSlide';
import { UNKNOWN_CREATOR } from './feedFormat';
import { postPath } from '../../shared/seo';

export type BriefsChannel = 'for-you' | 'papers' | 'tech';

export interface FlowViewProps {
  items: TrendingPaper[];
  papers: Paper[];
  watches: RadarWatch[];
  tasteProfile: TasteProfile;
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  filter?: BriefsFilter | null;
  onClearFilter?: () => void;
  channel?: BriefsChannel;
  onChannelChange?: (channel: BriefsChannel) => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
    behavior?: { silent?: boolean },
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onTasteSignal?: (
    item: TrendingPaper,
    kind: TasteSignalKind,
    briefing?: PaperBriefing,
  ) => void;
  onMarkFeedSeen?: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
  onBackToFeed?: () => void;
  hasMoreFeed?: boolean;
  loadingMoreFeed?: boolean;
  onLoadMoreFeed?: () => void | Promise<void>;
  onEnsureArchiveMatches?: (filter: { topic?: string; q?: string }) => void | Promise<void>;
}

interface BriefCardProps {
  item: TrendingPaper;
  briefing: PaperBriefing;
  paperIndex: number;
  totalCount: number;
  activeSlide: number;
  isCurrent: boolean;
  isSaved: boolean;
  savedPaperId?: string;
  isLiked: boolean;
  brokenImages: Set<string>;
  onMarkImageBroken: (url: string) => void;
  onZoomFigure?: (arxivId: string, mediaUrl: string) => void;
  onSlideIndexChange: (arxivId: string, slideIdx: number) => void;
  onRegisterSlideScroller: (arxivId: string, fn: ((idx: number) => void) | null) => void;
  onToggleLike: (item: TrendingPaper, briefing: PaperBriefing) => void;
  onSaveOrOpen: (item: TrendingPaper, briefing: PaperBriefing, savedPaperId?: string) => void;
  onOpenExternal: (item: TrendingPaper, briefing: PaperBriefing, kind: 'open_pdf' | 'open_code') => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
  onStepPaper: (delta: -1 | 1) => void;
}

/**
 * Single full-bleed briefing card inside Briefs' native CSS scroll-snap viewport.
 * Both vertical paper scrolling and horizontal slide swiping run 100% on the browser compositor
 * thread (scroll-snap-type mandatory + scroll-snap-stop always), with zero React renders mid-drag.
 */
const BriefCard = memo(function BriefCard({
  item,
  briefing,
  paperIndex,
  totalCount,
  activeSlide,
  isCurrent,
  isSaved,
  savedPaperId,
  isLiked,
  brokenImages,
  onMarkImageBroken,
  onZoomFigure,
  onSlideIndexChange,
  onRegisterSlideScroller,
  onToggleLike,
  onSaveOrOpen,
  onOpenExternal,
  onSharePost,
  onStepPaper,
}: BriefCardProps) {
  const hTrackRef = useRef<HTMLDivElement | null>(null);
  const hScrollRafRef = useRef<number | null>(null);
  const hProgrammaticScrollUntilRef = useRef<number>(0);
  const lastReportedSlideRef = useRef<number>(activeSlide);

  const slides: CarouselSlide[] = useMemo(() => {
    const safeVisuals = briefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
    );
    return buildCarouselSlides({ ...briefing, visuals: safeVisuals });
  }, [briefing, brokenImages]);

  const clampedSlide = Math.max(0, Math.min(activeSlide, Math.max(0, slides.length - 1)));
  lastReportedSlideRef.current = clampedSlide;

  const palette = useMemo(() => getDeckPalette(item.topic, item.arxivId), [item.topic, item.arxivId]);
  const deckStyle = useMemo(() => getDeckStyleVars(palette) as CSSProperties, [palette]);
  const creator = item.orgName || item.authors[0] || UNKNOWN_CREATOR;
  const authorLine =
    item.authors.length > 0
      ? `${item.authors[0]}${item.authors.length > 1 ? ' et al.' : ''}`
      : creator;
  const displayTitle = useMemo(() => stripLatex(item.title), [item.title]);
  const readTime = computeReadTime(slides.length);

  const sourceLinks: SlideSourceLink[] = useMemo(() => {
    const links: SlideSourceLink[] = [];
    if (item.url) {
      links.push({
        label: isTechFeedItem(item) ? 'Article' : 'Paper',
        displayUrl: formatCleanDisplayUrl(item.url),
        href: item.url,
      });
    }
    if (item.githubRepo) {
      links.push({
        label: 'Code',
        displayUrl: formatCleanDisplayUrl(item.githubRepo),
        href: item.githubRepo,
      });
    }
    return links;
  }, [item]);

  const activeSlideObj = slides[clampedSlide];
  const isDeepSlide =
    !activeSlideObj ||
    activeSlideObj.kind === 'cover' ||
    activeSlideObj.kind === 'equation' ||
    activeSlideObj.kind === 'outro' ||
    (activeSlideObj.kind === 'visual' && activeSlideObj.mediaKind === 'video');

  const scrollToSlide = useCallback(
    (nextIdx: number, behavior: ScrollBehavior = 'smooth') => {
      const clamped = Math.max(0, Math.min(Math.max(0, slides.length - 1), nextIdx));
      const track = hTrackRef.current;
      if (track && track.clientWidth > 0) {
        hProgrammaticScrollUntilRef.current = Date.now() + (behavior === 'smooth' ? 420 : 160);
        if (typeof track.scrollTo === 'function') {
          track.scrollTo({ left: clamped * track.clientWidth, behavior });
        } else {
          track.scrollLeft = clamped * track.clientWidth;
        }
      }
      if (clamped !== lastReportedSlideRef.current) {
        lastReportedSlideRef.current = clamped;
        onSlideIndexChange(item.arxivId, clamped);
      }
    },
    [item.arxivId, onSlideIndexChange, slides.length],
  );

  // Restore saved horizontal slide position on re-hydration or if sibling reordering moves this card
  useLayoutEffect(() => {
    const track = hTrackRef.current;
    if (!track || track.clientWidth <= 0) return;
    const targetLeft = clampedSlide * track.clientWidth;
    if (Math.abs(track.scrollLeft - targetLeft) > 2) {
      hProgrammaticScrollUntilRef.current = Date.now() + 180;
      track.scrollLeft = targetLeft;
    }
    // Only on mount or when this card's vertical slot index changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperIndex]);

  useEffect(() => {
    onRegisterSlideScroller(item.arxivId, (idx: number) => scrollToSlide(idx, 'smooth'));
    return () => {
      onRegisterSlideScroller(item.arxivId, null);
      if (hScrollRafRef.current !== null) cancelAnimationFrame(hScrollRafRef.current);
    };
  }, [item.arxivId, onRegisterSlideScroller, scrollToSlide]);

  const clearProgrammaticHScroll = useCallback(() => {
    hProgrammaticScrollUntilRef.current = 0;
  }, []);

  const handleHScroll = useCallback(
    (e: UIEvent<HTMLDivElement>) => {
      if (Date.now() < hProgrammaticScrollUntilRef.current) return;
      const el = e.currentTarget;
      if (hScrollRafRef.current !== null) return;
      hScrollRafRef.current = requestAnimationFrame(() => {
        hScrollRafRef.current = null;
        if (Date.now() < hProgrammaticScrollUntilRef.current) return;
        const width = el.clientWidth;
        if (width <= 0) return;
        const idx = Math.max(0, Math.min(slides.length - 1, Math.round(el.scrollLeft / width)));
        if (idx !== lastReportedSlideRef.current) {
          lastReportedSlideRef.current = idx;
          onSlideIndexChange(item.arxivId, idx);
        }
      });
    },
    [item.arxivId, onSlideIndexChange, slides.length],
  );

  const handleViewportTap = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a')) return;
      const zoomUrl = target?.closest<HTMLElement>('[data-zoom-figure]')?.dataset.zoomFigure;
      if (zoomUrl && onZoomFigure) {
        onZoomFigure(item.arxivId, zoomUrl);
        return;
      }
      if (slides.length <= 1) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = (e.clientX - rect.left) / rect.width;
      if (relX < 0.26 && clampedSlide > 0) {
        scrollToSlide(clampedSlide - 1);
      } else if (relX >= 0.26 && clampedSlide < slides.length - 1) {
        scrollToSlide(clampedSlide + 1);
      }
    },
    [clampedSlide, item.arxivId, onZoomFigure, scrollToSlide, slides.length],
  );

  return (
    <section
      className={`briefs-v-item ${isCurrent ? 'briefs-v-item--current' : ''} ${
        isDeepSlide ? 'flow-card--deep' : 'flow-card--paper'
      }`}
      style={deckStyle}
      data-brief-id={item.arxivId}
      aria-label={displayTitle}
    >
      {slides.length > 1 && (
        <div className="post-progress-bar" aria-hidden="true">
          {slides.map((_, sIdx) => (
            <button
              key={sIdx}
              type="button"
              tabIndex={isCurrent ? 0 : -1}
              className={`post-progress-seg post-progress-seg--btn ${
                sIdx < clampedSlide ? 'is-done' : sIdx === clampedSlide ? 'is-active' : ''
              }`}
              onClick={(e) => {
                e.stopPropagation();
                scrollToSlide(sIdx);
              }}
              aria-label={`Slide ${sIdx + 1}`}
            />
          ))}
        </div>
      )}

      {isCurrent && clampedSlide > 0 && (
        <button
          type="button"
          className="post-carousel-arrow post-carousel-arrow--prev"
          aria-label="Previous slide"
          onClick={(e) => {
            e.stopPropagation();
            scrollToSlide(clampedSlide - 1);
          }}
        >
          <ChevronLeft size={16} />
        </button>
      )}

      {isCurrent && clampedSlide < slides.length - 1 && (
        <button
          type="button"
          className="post-carousel-arrow post-carousel-arrow--next"
          aria-label="Next slide"
          onClick={(e) => {
            e.stopPropagation();
            scrollToSlide(clampedSlide + 1);
          }}
        >
          <ChevronRight size={16} />
        </button>
      )}

      {/* Native CSS Horizontal Scroll-Snap Track (120fps Compositor Thread) */}
      <div className="flow-slides-viewport" onClick={handleViewportTap}>
        <div
          ref={hTrackRef}
          className="briefs-h-track"
          onScroll={handleHScroll}
          onTouchStart={clearProgrammaticHScroll}
          onWheel={clearProgrammaticHScroll}
        >
          {slides.map((sl, sIdx) => (
            <div key={sIdx} className="briefs-h-slide">
              <PaperSlide
                slide={sl}
                briefing={briefing}
                dormant={isCurrent ? Math.abs(sIdx - clampedSlide) > 1 : sIdx !== clampedSlide}
                isActive={isCurrent && sIdx === clampedSlide}
                hasNext={slides.length > 1}
                arxivId={item.arxivId}
                displayTitle={displayTitle}
                authorLine={authorLine}
                slideIndex={sIdx}
                slideCount={slides.length}
                readTime={readTime}
                coverMotif={palette.motif}
                sourceLinks={sl.kind === 'outro' ? sourceLinks : undefined}
                onZoomFigure={
                  onZoomFigure ? (mediaUrl) => onZoomFigure(item.arxivId, mediaUrl) : undefined
                }
                onBrokenImage={onMarkImageBroken}
                outroActions={
                  <>
                    <a
                      href={isTechFeedItem(item) ? item.url : item.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      tabIndex={isCurrent ? 0 : -1}
                      className="post-pill post-pill--primary"
                      onClick={() => onOpenExternal(item, briefing, 'open_pdf')}
                    >
                      {isTechFeedItem(item) ? (
                        <ExternalLink size={13} />
                      ) : (
                        <FileText size={13} />
                      )}
                      <span>{isTechFeedItem(item) ? 'Read Article' : 'Read PDF'}</span>
                    </a>
                    <a
                      href={postPath(item.arxivId)}
                      tabIndex={isCurrent ? 0 : -1}
                      className="post-pill"
                      style={{ textDecoration: 'none' }}
                    >
                      <span>Briefing link</span>
                    </a>
                    {onSharePost && (
                      <button
                        type="button"
                        tabIndex={isCurrent ? 0 : -1}
                        className="post-pill"
                        onClick={() => onSharePost(item, clampedSlide, slides.length)}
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
      </div>

      {/* Mobile Flush Action Dock — Integrated into card bottom edge */}
      <footer
        className="flow-mobile-dock"
        aria-label="Briefing actions"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flow-dock-left">
          <button
            type="button"
            tabIndex={isCurrent ? 0 : -1}
            className={`flow-dock-btn flow-dock-btn--vote ${isLiked ? 'active' : ''}`}
            onClick={() => onToggleLike(item, briefing)}
            aria-label="Upvote"
          >
            <ArrowUp size={16} strokeWidth={2.2} />
            <span>{item.upvotes + (isLiked ? 1 : 0)}</span>
          </button>

          <button
            type="button"
            tabIndex={isCurrent ? 0 : -1}
            className={`flow-dock-btn ${isSaved ? 'active' : ''}`}
            onClick={() => onSaveOrOpen(item, briefing, savedPaperId)}
            aria-label={isSaved ? 'Open saved paper' : 'Save paper'}
          >
            {isSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>

          <a
            href={isTechFeedItem(item) ? item.url : item.pdfUrl}
            target="_blank"
            rel="noreferrer"
            tabIndex={isCurrent ? 0 : -1}
            className="flow-dock-btn"
            aria-label={isTechFeedItem(item) ? 'Read article' : 'Open PDF'}
            onClick={() => onOpenExternal(item, briefing, 'open_pdf')}
          >
            {isTechFeedItem(item) ? <ExternalLink size={16} /> : <FileText size={16} />}
          </a>

          {item.githubRepo && (
            <a
              href={item.githubRepo}
              target="_blank"
              rel="noreferrer"
              tabIndex={isCurrent ? 0 : -1}
              className="flow-dock-btn"
              aria-label="Open Code"
              onClick={() => onOpenExternal(item, briefing, 'open_code')}
            >
              <Code2 size={16} />
            </a>
          )}

          {onSharePost && (
            <button
              type="button"
              tabIndex={isCurrent ? 0 : -1}
              className="flow-dock-btn"
              onClick={() => onSharePost(item, clampedSlide, slides.length)}
              aria-label="Share briefing"
            >
              <Share2 size={16} />
            </button>
          )}
        </div>

        <div className="flow-dock-right">
          <button
            type="button"
            tabIndex={isCurrent ? 0 : -1}
            className="flow-dock-step"
            disabled={clampedSlide === 0}
            onClick={() => scrollToSlide(clampedSlide - 1)}
            aria-label="Previous slide"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="flow-dock-counter">
            {clampedSlide + 1}/{slides.length}
          </span>
          {clampedSlide < slides.length - 1 ? (
            <button
              type="button"
              tabIndex={isCurrent ? 0 : -1}
              className="flow-dock-step"
              onClick={() => scrollToSlide(clampedSlide + 1)}
              aria-label="Next slide"
            >
              <ChevronRight size={16} />
            </button>
          ) : (
            <button
              type="button"
              tabIndex={isCurrent ? 0 : -1}
              className="flow-dock-step flow-dock-step--next-paper"
              disabled={paperIndex >= totalCount - 1}
              onClick={() => onStepPaper(1)}
              aria-label="Next briefing"
            >
              <ChevronDown size={16} />
            </button>
          )}
        </div>
      </footer>
    </section>
  );
});

/**
 * Quanta Briefs — full-screen native CSS Scroll-Snap briefing reader.
 * Combines 120fps native vertical/horizontal scroll physics with an inline
 * For You · Papers · Tech switcher powered by the on-device taste ranker.
 */
export function FlowView({
  items,
  papers,
  watches,
  tasteProfile,
  savedArxivSet,
  likedSet,
  filter,
  onClearFilter,
  channel: controlledChannel,
  onChannelChange,
  onSaveItem,
  onToggleLike,
  onTasteSignal,
  onMarkFeedSeen,
  onOpenPaper,
  onSharePost,
  hasMoreFeed = false,
  loadingMoreFeed = false,
  onLoadMoreFeed,
  onEnsureArchiveMatches,
}: FlowViewProps) {
  const [internalChannel, setInternalChannel] = useState<BriefsChannel>(
    controlledChannel ?? 'for-you',
  );
  const channel = controlledChannel ?? internalChannel;
  const [activeIdx, setActiveIdx] = useState(0);
  const [slideById, setSlideById] = useState<Record<string, number>>({});
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [lightboxState, setLightboxState] = useState<{
    arxivId: string;
    visualIndex: number;
  } | null>(null);

  const [rankingSnapshot, setRankingSnapshot] = useState<{
    tasteProfile: TasteProfile;
    savedPapers: Paper[];
    watches: RadarWatch[];
  }>(() => ({
    tasteProfile,
    savedPapers: papers,
    watches,
  }));

  const vScrollerRef = useRef<HTMLDivElement | null>(null);
  const vScrollRafRef = useRef<number | null>(null);
  const vProgrammaticScrollUntilRef = useRef<number>(0);
  const activeIdxRef = useRef<number>(0);
  const currentArxivIdRef = useRef<string | null>(null);
  const wheelLockUntilRef = useRef<number>(0);
  const slideScrollersRef = useRef<Map<string, (idx: number) => void>>(new Map());
  const seenSentRef = useRef<Set<string>>(new Set());
  const deepSwipeSentRef = useRef<Set<string>>(new Set());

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
      tasteProfile.preset !== 'balanced' ||
      papers.length > 0,
  );

  // Sync persisted taste/library once after IndexedDB hydration, only before the reader interacts
  useEffect(() => {
    if (hydratedSnapshotSyncedRef.current || hasSessionActivityRef.current) {
      return;
    }
    const hasPersistedState =
      tasteProfile.interactionCount > 0 ||
      Object.keys(tasteProfile.seenArxivIds).length > 0 ||
      tasteProfile.preset !== 'balanced' ||
      papers.length > 0;
    if (hasPersistedState) {
      hydratedSnapshotSyncedRef.current = true;
      currentArxivIdRef.current = null;
      setRankingSnapshot({
        tasteProfile: { ...tasteProfile },
        savedPapers: latestPapersRef.current,
        watches: latestWatchesRef.current,
      });
    }
  }, [tasteProfile, papers]);

  const markImageBroken = useCallback((url: string) => {
    setBrokenImages((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  const briefingsById = useMemo(() => {
    const map = new Map<string, PaperBriefing>();
    for (const item of items) {
      map.set(item.arxivId, extractPaperBriefing(item));
    }
    return map;
  }, [items]);

  const openFigureLightbox = useCallback(
    (arxivId: string, mediaUrl: string) => {
      const briefing = briefingsById.get(arxivId);
      if (!briefing) return;
      const imageVisuals = briefing.visuals.filter(
        (v) => v.mediaKind === 'image' && !brokenImages.has(v.mediaUrl),
      );
      if (imageVisuals.length === 0) return;
      const foundIdx = imageVisuals.findIndex((v) => v.mediaUrl === mediaUrl);
      setLightboxState({
        arxivId,
        visualIndex: foundIdx >= 0 ? foundIdx : 0,
      });
    },
    [briefingsById, brokenImages],
  );

  const lightboxBriefing = lightboxState ? briefingsById.get(lightboxState.arxivId) ?? null : null;
  const lightboxVisuals = useMemo(
    () =>
      lightboxBriefing
        ? lightboxBriefing.visuals.filter(
            (v) => v.mediaKind === 'image' && !brokenImages.has(v.mediaUrl),
          )
        : [],
    [lightboxBriefing, brokenImages],
  );
  const activeLightboxVisual =
    lightboxState && lightboxVisuals[lightboxState.visualIndex]
      ? lightboxVisuals[lightboxState.visualIndex]
      : null;

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) map.set(p.arxivId.toLowerCase().trim(), p);
    }
    return map;
  }, [papers]);

  // Channel-aware briefing stack (or focused Topic/Lens/Lab stack launched from Topics)
  const scopeKey = `${channel}|${filter?.kind ?? ''}|${filter?.value ?? ''}`;
  const orderStabilityRef = useRef<{
    contextKey: string;
    snapshot: typeof rankingSnapshot | null;
    ids: string[];
  }>({
    contextKey: '',
    snapshot: null,
    ids: [],
  });

  const activeEntries = useMemo(() => {
    const rawEntries = (() => {
      if (filter) {
        return items
          .filter((item) => matchesBriefsFilter(item, briefingsById.get(item.arxivId), filter))
          .sort((a, b) => {
            if (filter.kind === 'lens' && filter.value === 'open-code') {
              return (
                (b.githubStars ?? 0) - (a.githubStars ?? 0) ||
                b.upvotes - a.upvotes ||
                b.publishedDate.localeCompare(a.publishedDate)
              );
            }
            return (
              (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
              b.upvotes - a.upvotes ||
              b.publishedDate.localeCompare(a.publishedDate)
            );
          })
          .map((item) => ({ item, score: item.upvotes }));
      }

      if (channel === 'for-you') {
        return rankForYouFeed({
          items,
          briefingsById,
          tasteProfile: rankingSnapshot.tasteProfile,
          savedPapers: rankingSnapshot.savedPapers,
          watches: rankingSnapshot.watches,
          sessionSeenSnapshot: rankingSnapshot.tasteProfile.seenArxivIds,
          policy: loadFeedRankingPolicy(),
        });
      }
      const filtered = items.filter((item) =>
        channel === 'tech' ? isTechFeedItem(item) : !isTechFeedItem(item),
      );
      return filtered
        .sort(
          (a, b) =>
            (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
            b.upvotes - a.upvotes ||
            b.publishedDate.localeCompare(a.publishedDate),
        )
        .map((item) => ({ item, score: item.upvotes }));
    })();

    const prevIds =
      orderStabilityRef.current.contextKey === scopeKey &&
      orderStabilityRef.current.snapshot === rankingSnapshot
        ? orderStabilityRef.current.ids
        : [];
    const stabilized = stabilizeAppendOrder(prevIds, rawEntries, (entry) => entry.item.arxivId);
    orderStabilityRef.current = {
      contextKey: scopeKey,
      snapshot: rankingSnapshot,
      ids: stabilized.ids,
    };
    return stabilized.items;
  }, [scopeKey, filter, channel, items, briefingsById, rankingSnapshot]);

  const activeEntriesRef = useRef(activeEntries);
  activeEntriesRef.current = activeEntries;

  const safeIdx =
    activeEntries.length === 0 ? 0 : Math.max(0, Math.min(activeIdx, activeEntries.length - 1));
  activeIdxRef.current = safeIdx;
  const currentEntry = activeEntries[safeIdx] ?? null;
  const currentItem = currentEntry?.item ?? null;
  const currentBriefing = currentItem
    ? briefingsById.get(currentItem.arxivId) ?? extractPaperBriefing(currentItem)
    : null;

  const prevScopeKeyRef = useRef(scopeKey);

  // Reset cleanly on channel/filter switch, and keep the active paper anchored if `items` refreshes
  useLayoutEffect(() => {
    if (prevScopeKeyRef.current !== scopeKey) {
      prevScopeKeyRef.current = scopeKey;
      if (vScrollRafRef.current !== null) {
        cancelAnimationFrame(vScrollRafRef.current);
        vScrollRafRef.current = null;
      }
      currentArxivIdRef.current = null;
      activeIdxRef.current = 0;
      setActiveIdx(0);
      setRankingSnapshot({
        tasteProfile: { ...latestTasteRef.current },
        savedPapers: latestPapersRef.current,
        watches: latestWatchesRef.current,
      });
      const scroller = vScrollerRef.current;
      if (scroller) {
        vProgrammaticScrollUntilRef.current = Date.now() + 180;
        if (typeof scroller.scrollTo === 'function') {
          scroller.scrollTo({ top: 0, behavior: 'auto' });
        } else {
          scroller.scrollTop = 0;
        }
      }
      return;
    }

    const anchoredId = currentArxivIdRef.current;
    if (anchoredId) {
      const newIdx = activeEntries.findIndex((entry) => entry.item.arxivId === anchoredId);
      if (newIdx >= 0) {
        if (newIdx !== activeIdxRef.current || newIdx !== activeIdx) {
          if (vScrollRafRef.current !== null) {
            cancelAnimationFrame(vScrollRafRef.current);
            vScrollRafRef.current = null;
          }
          activeIdxRef.current = newIdx;
          setActiveIdx(newIdx);
        }
        const scroller = vScrollerRef.current;
        if (scroller && scroller.clientHeight > 0) {
          const targetTop = newIdx * scroller.clientHeight;
          if (Math.abs(scroller.scrollTop - targetTop) > 2) {
            vProgrammaticScrollUntilRef.current = Date.now() + 200;
            scroller.scrollTop = targetTop;
          }
        }
        return;
      }
    }

    const clampedIdx =
      activeEntries.length === 0
        ? 0
        : Math.max(0, Math.min(activeIdxRef.current, activeEntries.length - 1));
    currentArxivIdRef.current = activeEntries[clampedIdx]?.item.arxivId ?? null;
    // Intentionally keyed to scopeKey and activeEntries so normal vertical scrolls don't re-anchor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, activeEntries]);

  const currentSlides = useMemo(() => {
    if (!currentBriefing) return [];
    const safeVisuals = currentBriefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
    );
    return buildCarouselSlides({ ...currentBriefing, visuals: safeVisuals });
  }, [currentBriefing, brokenImages]);

  const activeSlide = currentItem
    ? Math.max(0, Math.min(slideById[currentItem.arxivId] ?? 0, Math.max(0, currentSlides.length - 1)))
    : 0;

  // Record seen briefing gently for For You anti-fatigue ranking
  useEffect(() => {
    if (!currentItem || !onMarkFeedSeen) return;
    if (seenSentRef.current.has(currentItem.arxivId)) return;
    const timer = window.setTimeout(() => {
      seenSentRef.current.add(currentItem.arxivId);
      hasSessionActivityRef.current = true;
      onMarkFeedSeen(currentItem.arxivId);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [currentItem, onMarkFeedSeen]);

  // Prefetch next backend page before the reader hits the last loaded briefing
  useEffect(() => {
    if (!hasMoreFeed || loadingMoreFeed || !onLoadMoreFeed) return;
    if (activeEntries.length > 0 && safeIdx >= activeEntries.length - 5) {
      onLoadMoreFeed();
    }
  }, [hasMoreFeed, loadingMoreFeed, onLoadMoreFeed, safeIdx, activeEntries.length]);

  // Pull matching older briefings when launching FlowView on a topic, lab, or search query
  useEffect(() => {
    if (!hasMoreFeed || !onEnsureArchiveMatches || !filter) return;
    if (filter.kind === 'topic') {
      onEnsureArchiveMatches({ topic: filter.value });
    } else if (
      (filter.kind === 'search' || filter.kind === 'org') &&
      filter.value.trim().length >= 2
    ) {
      onEnsureArchiveMatches({ q: filter.value.trim() });
    }
  }, [hasMoreFeed, onEnsureArchiveMatches, filter]);

  const handleSwitchChannel = useCallback(
    (nextChannel: BriefsChannel) => {
      setInternalChannel(nextChannel);
      onChannelChange?.(nextChannel);
      if (nextChannel === channel) {
        currentArxivIdRef.current = null;
        activeIdxRef.current = 0;
        setActiveIdx(0);
        setRankingSnapshot({
          tasteProfile: { ...latestTasteRef.current },
          savedPapers: latestPapersRef.current,
          watches: latestWatchesRef.current,
        });
        const scroller = vScrollerRef.current;
        if (scroller) {
          vProgrammaticScrollUntilRef.current = Date.now() + 180;
          if (typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: 0, behavior: 'auto' });
          } else {
            scroller.scrollTop = 0;
          }
        }
      }
    },
    [channel, onChannelChange],
  );

  const scrollToPaper = useCallback(
    (nextIdx: number) => {
      hasSessionActivityRef.current = true;
      const entries = activeEntriesRef.current;
      const clamped = Math.max(0, Math.min(Math.max(0, entries.length - 1), nextIdx));
      const scroller = vScrollerRef.current;
      if (scroller && scroller.clientHeight > 0) {
        const prefersReduced =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        vProgrammaticScrollUntilRef.current = Date.now() + (prefersReduced ? 160 : 420);
        if (typeof scroller.scrollTo === 'function') {
          scroller.scrollTo({
            top: clamped * scroller.clientHeight,
            behavior: prefersReduced ? 'auto' : 'smooth',
          });
        } else {
          scroller.scrollTop = clamped * scroller.clientHeight;
        }
      }
      currentArxivIdRef.current = entries[clamped]?.item.arxivId ?? null;
      if (clamped !== activeIdxRef.current) {
        activeIdxRef.current = clamped;
        setActiveIdx(clamped);
      }
    },
    [],
  );

  const stepPaper = useCallback(
    (delta: -1 | 1) => {
      scrollToPaper(activeIdxRef.current + delta);
    },
    [scrollToPaper],
  );

  const clearProgrammaticVScroll = useCallback(() => {
    vProgrammaticScrollUntilRef.current = 0;
  }, []);

  // Passive rAF-throttled scroll listener: only triggers a React update when active card index changes
  const handleVScroll = useCallback(
    (e: UIEvent<HTMLDivElement>) => {
      if (Date.now() < vProgrammaticScrollUntilRef.current) return;
      const el = e.currentTarget;
      if (vScrollRafRef.current !== null) return;
      vScrollRafRef.current = requestAnimationFrame(() => {
        vScrollRafRef.current = null;
        if (Date.now() < vProgrammaticScrollUntilRef.current) return;
        const height = el.clientHeight;
        if (height <= 0) return;
        const entries = activeEntriesRef.current;
        const idx = Math.max(
          0,
          Math.min(Math.max(0, entries.length - 1), Math.round(el.scrollTop / height)),
        );
        if (idx !== activeIdxRef.current) {
          hasSessionActivityRef.current = true;
          activeIdxRef.current = idx;
          currentArxivIdRef.current = entries[idx]?.item.arxivId ?? null;
          setActiveIdx(idx);
        }
      });
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (vScrollRafRef.current !== null) cancelAnimationFrame(vScrollRafRef.current);
    };
  }, []);

  const handleRegisterSlideScroller = useCallback(
    (arxivId: string, fn: ((idx: number) => void) | null) => {
      if (fn) slideScrollersRef.current.set(arxivId, fn);
      else slideScrollersRef.current.delete(arxivId);
    },
    [],
  );

  const handleSlideIndexChange = useCallback(
    (arxivId: string, slideIdx: number) => {
      if (slideIdx > 0) {
        hasSessionActivityRef.current = true;
      }
      setSlideById((prev) => (prev[arxivId] === slideIdx ? prev : { ...prev, [arxivId]: slideIdx }));
      if (slideIdx >= 2 && onTasteSignal && !deepSwipeSentRef.current.has(arxivId)) {
        const target = items.find((it) => it.arxivId === arxivId);
        if (target) {
          deepSwipeSentRef.current.add(arxivId);
          onTasteSignal(target, 'deep_swipe', briefingsById.get(arxivId));
        }
      }
    },
    [items, briefingsById, onTasteSignal],
  );

  // Keyboard navigation: Escape closes figure zoom; ↑/↓ or j/k for briefs, ←/→ for horizontal slides
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      if (lightboxState) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setLightboxState(null);
        } else if (e.key === 'ArrowRight' && lightboxVisuals.length > 1) {
          e.preventDefault();
          setLightboxState((prev) =>
            prev ? { ...prev, visualIndex: (prev.visualIndex + 1) % lightboxVisuals.length } : null,
          );
        } else if (e.key === 'ArrowLeft' && lightboxVisuals.length > 1) {
          e.preventDefault();
          setLightboxState((prev) =>
            prev
              ? {
                  ...prev,
                  visualIndex:
                    (prev.visualIndex - 1 + lightboxVisuals.length) % lightboxVisuals.length,
                }
              : null,
          );
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        stepPaper(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        stepPaper(-1);
      } else if (e.key === 'ArrowRight' && currentItem) {
        e.preventDefault();
        slideScrollersRef.current.get(currentItem.arxivId)?.(activeSlide + 1);
      } else if (e.key === 'ArrowLeft' && currentItem) {
        e.preventDefault();
        slideScrollersRef.current.get(currentItem.arxivId)?.(activeSlide - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepPaper, currentItem, activeSlide, lightboxState, lightboxVisuals.length]);

  // Allow desktop mousewheel on the outer ambient margin (outside the native scroller) to step cleanly
  const handleOuterWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (lightboxState) return;
      if ((e.target as HTMLElement | null)?.closest('.briefs-v-scroller')) return;
      const now = Date.now();
      if (now < wheelLockUntilRef.current) return;
      if (Math.abs(e.deltaY) > 36 && Math.abs(e.deltaY) > Math.abs(e.deltaX) * 1.4) {
        wheelLockUntilRef.current = now + 420;
        stepPaper(e.deltaY > 0 ? 1 : -1);
      }
    },
    [lightboxState, stepPaper],
  );

  const handleCardToggleLike = useCallback(
    (item: TrendingPaper, briefing: PaperBriefing) => {
      hasSessionActivityRef.current = true;
      onToggleLike(item.arxivId);
      if (!likedSet.has(item.arxivId)) {
        onTasteSignal?.(item, 'upvote', briefing);
      }
    },
    [likedSet, onToggleLike, onTasteSignal],
  );

  const handleCardSaveOrOpen = useCallback(
    (item: TrendingPaper, briefing: PaperBriefing, savedPaperId?: string) => {
      hasSessionActivityRef.current = true;
      if (savedPaperId) {
        onOpenPaper(savedPaperId);
      } else {
        onSaveItem(item);
        onTasteSignal?.(item, 'save', briefing);
      }
    },
    [onOpenPaper, onSaveItem, onTasteSignal],
  );

  const handleCardOpenExternal = useCallback(
    (item: TrendingPaper, briefing: PaperBriefing, kind: 'open_pdf' | 'open_code') => {
      hasSessionActivityRef.current = true;
      onTasteSignal?.(item, kind, briefing);
    },
    [onTasteSignal],
  );

  if (items.length === 0) {
    return (
      <div className="flow-shell">
        <div className="empty-state" style={{ margin: '48px auto' }}>
          <h3>Loading Briefs…</h3>
          <p>Fetching today&apos;s research papers and engineering briefings.</p>
        </div>
      </div>
    );
  }

  const displayPalette = currentItem
    ? getDeckPalette(currentItem.topic, currentItem.arxivId)
    : getDeckPalette('AI Research', 'default');
  const displayDeckStyle = getDeckStyleVars(displayPalette) as CSSProperties;
  const displaySavedPaper = currentItem
    ? savedPaperByArxiv.get(currentItem.arxivId.toLowerCase())
    : undefined;
  const displayIsSaved = currentItem
    ? Boolean(displaySavedPaper) || savedArxivSet.has(currentItem.arxivId.toLowerCase())
    : false;
  const displayIsLiked = currentItem ? likedSet.has(currentItem.arxivId) : false;

  const activeSlideObj = currentSlides[activeSlide];
  const isActiveDeepSlide =
    !activeSlideObj ||
    activeSlideObj.kind === 'cover' ||
    activeSlideObj.kind === 'equation' ||
    activeSlideObj.kind === 'outro' ||
    (activeSlideObj.kind === 'visual' && activeSlideObj.mediaKind === 'video');
  const anchoredArxivId = currentArxivIdRef.current;

  return (
    <div
      className="flow-shell"
      style={
        {
          ...displayDeckStyle,
          '--flow-ambient': displayPalette.deep,
        } as CSSProperties
      }
      onWheel={handleOuterWheel}
    >
      <div className="flow-stage-row">
        <div
          className={`flow-card-shell ${isActiveDeepSlide ? 'flow-card--deep' : 'flow-card--paper'}`}
        >
          {/* Pinned Editorial Channel Switcher or Active Topic Filter Pill (0px extra chrome) */}
          <header className="briefs-top-bar">
            {filter ? (
              <div className="briefs-filter-bar">
                <button
                  type="button"
                  className="briefs-channel-pill briefs-filter-back"
                  onClick={() => onClearFilter?.()}
                  aria-label="Back to all Briefs"
                >
                  <ChevronLeft size={13} />
                  <span>All Briefs</span>
                </button>
                <span className="briefs-filter-label">{filter.label}</span>
              </div>
            ) : (
              <div className="briefs-channel-switch" role="tablist" aria-label="Briefs channel">
                {(
                  [
                    { id: 'for-you', label: 'For You', href: '/' },
                    { id: 'papers', label: 'Papers', href: '/papers' },
                    { id: 'tech', label: 'Tech', href: '/tech-news' },
                  ] as const
                ).map((tab) => (
                  <a
                    key={tab.id}
                    href={tab.href}
                    role="tab"
                    aria-selected={channel === tab.id}
                    className={`briefs-channel-pill ${channel === tab.id ? 'active' : ''}`}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                        e.preventDefault();
                        handleSwitchChannel(tab.id);
                      }
                    }}
                  >
                    {tab.label}
                  </a>
                ))}
              </div>
            )}
          </header>

          {activeEntries.length === 0 ? (
            <div className="briefs-empty">
              <p>No briefings in this channel yet.</p>
              <button
                type="button"
                className="post-pill post-pill--primary"
                onClick={() => {
                  if (filter && onClearFilter) onClearFilter();
                  else handleSwitchChannel('for-you');
                }}
              >
                Back to For You
              </button>
            </div>
          ) : (
            <div
              ref={vScrollerRef}
              className="briefs-v-scroller"
              aria-label="Daily briefs"
              onScroll={handleVScroll}
              onTouchStart={clearProgrammaticVScroll}
              onWheel={clearProgrammaticVScroll}
            >
              {activeEntries.map((entry, idx) => {
                const { item } = entry;
                const isHydrated =
                  Math.abs(idx - safeIdx) <= 2 ||
                  (anchoredArxivId !== null && item.arxivId === anchoredArxivId);
                if (!isHydrated) {
                  const pal = getDeckPalette(item.topic, item.arxivId);
                  return (
                    <section
                      key={item.arxivId}
                      className="briefs-v-item briefs-v-item--placeholder"
                      style={{ background: pal.deep }}
                      aria-hidden="true"
                    />
                  );
                }

                const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
                const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase());
                const isSaved =
                  Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());

                return (
                  <BriefCard
                    key={item.arxivId}
                    item={item}
                    briefing={briefing}
                    paperIndex={idx}
                    totalCount={activeEntries.length}
                    activeSlide={slideById[item.arxivId] ?? 0}
                    isCurrent={idx === safeIdx}
                    isSaved={isSaved}
                    savedPaperId={savedPaper?.id}
                    isLiked={likedSet.has(item.arxivId)}
                    brokenImages={brokenImages}
                    onMarkImageBroken={markImageBroken}
                    onZoomFigure={openFigureLightbox}
                    onSlideIndexChange={handleSlideIndexChange}
                    onRegisterSlideScroller={handleRegisterSlideScroller}
                    onToggleLike={handleCardToggleLike}
                    onSaveOrOpen={handleCardSaveOrOpen}
                    onOpenExternal={handleCardOpenExternal}
                    onSharePost={onSharePost}
                    onStepPaper={stepPaper}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop External Action Rail */}
        {currentItem && currentBriefing && (
          <aside className="flow-actions-rail" aria-label="Briefing actions">
            <button
              type="button"
              className="flow-rail-btn"
              disabled={safeIdx === 0}
              onClick={() => stepPaper(-1)}
              aria-label="Previous briefing"
              title="Previous briefing (↑)"
            >
              <ChevronUp size={18} />
            </button>

            <button
              type="button"
              className={`flow-rail-btn flow-rail-btn--count ${displayIsLiked ? 'active' : ''}`}
              onClick={() => handleCardToggleLike(currentItem, currentBriefing)}
              aria-label="Upvote"
            >
              <ArrowUp size={17} strokeWidth={2.2} />
              <span>{currentItem.upvotes + (displayIsLiked ? 1 : 0)}</span>
            </button>

            <button
              type="button"
              className={`flow-rail-btn ${displayIsSaved ? 'active' : ''}`}
              onClick={() =>
                handleCardSaveOrOpen(currentItem, currentBriefing, displaySavedPaper?.id)
              }
              aria-label={displayIsSaved ? 'Open saved paper' : 'Save paper'}
            >
              {displayIsSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
            </button>

            <a
              href={isTechFeedItem(currentItem) ? currentItem.url : currentItem.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="flow-rail-btn"
              aria-label={isTechFeedItem(currentItem) ? 'Read article' : 'Open PDF'}
              onClick={() => handleCardOpenExternal(currentItem, currentBriefing, 'open_pdf')}
            >
              {isTechFeedItem(currentItem) ? <ExternalLink size={16} /> : <FileText size={16} />}
            </a>

            {currentItem.githubRepo && (
              <a
                href={currentItem.githubRepo}
                target="_blank"
                rel="noreferrer"
                className="flow-rail-btn"
                aria-label="Open Code"
                onClick={() => handleCardOpenExternal(currentItem, currentBriefing, 'open_code')}
              >
                <Code2 size={16} />
              </a>
            )}

            {onSharePost && (
              <button
                type="button"
                className="flow-rail-btn"
                onClick={() => onSharePost(currentItem, activeSlide, currentSlides.length)}
                aria-label="Share briefing"
              >
                <Share2 size={16} />
              </button>
            )}

            <button
              type="button"
              className="flow-rail-btn"
              disabled={safeIdx >= activeEntries.length - 1}
              onClick={() => stepPaper(1)}
              aria-label="Next briefing"
              title="Next briefing (↓)"
            >
              <ChevronDown size={18} />
            </button>
          </aside>
        )}
      </div>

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
