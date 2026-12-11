import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type TransitionEvent as ReactTransitionEvent,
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
} from 'lucide-react';
import type { Paper, TrendingPaper } from '../types/paper';
import type { AddPaperOptions } from '../state/useTrackerStore';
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
import { stripLatex } from '../services/paperSummary';
import { PaperSlide, type SlideSourceLink } from './PaperSlide';
import { formatRelativeAge, getMonogram, UNKNOWN_CREATOR } from './feedFormat';

export interface FlowViewProps {
  items: TrendingPaper[];
  papers: Paper[];
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
    behavior?: { silent?: boolean },
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
  onBackToFeed: () => void;
}

type VerticalMotion =
  | { kind: 'idle' }
  | { kind: 'dragging'; pct: number }
  | { kind: 'settling'; targetDelta: -1 | 0 | 1; durationMs: number };

interface PointerSample {
  x: number;
  y: number;
  t: number;
}

interface FlowPaperCardProps {
  item: TrendingPaper;
  slot: 'prev' | 'curr' | 'next';
  paperIndex: number;
  totalCount: number;
  activeSlide: number;
  isCurrent: boolean;
  dragXPct: number;
  isDraggingX: boolean;
  isSaved: boolean;
  savedPaperId?: string;
  isLiked: boolean;
  brokenImages: Set<string>;
  onMarkImageBroken: (url: string) => void;
  onSetActiveSlide: (arxivId: string, slideCount: number, nextIdx: number) => void;
  onToggleLike: (arxivId: string) => void;
  onSaveItem: (item: TrendingPaper) => void;
  onOpenPaper: (paperId: string) => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
  onStepPaper: (delta: -1 | 1) => void;
  onBackToFeed: () => void;
}

/**
 * Single full-bleed briefing card mounted inside Flow's 3-slot vertical pager.
 * Keyed by `item.arxivId` so advancing papers promotes the incoming card with zero DOM flash.
 */
const FlowPaperCard = memo(function FlowPaperCard({
  item,
  slot,
  paperIndex,
  totalCount,
  activeSlide,
  isCurrent,
  dragXPct,
  isDraggingX,
  isSaved,
  savedPaperId,
  isLiked,
  brokenImages,
  onMarkImageBroken,
  onSetActiveSlide,
  onToggleLike,
  onSaveItem,
  onOpenPaper,
  onSharePost,
  onStepPaper,
  onBackToFeed,
}: FlowPaperCardProps) {
  const briefing: PaperBriefing = useMemo(() => extractPaperBriefing(item), [item]);

  const slides: CarouselSlide[] = useMemo(() => {
    const safeVisuals = briefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
    );
    return buildCarouselSlides({ ...briefing, visuals: safeVisuals });
  }, [briefing, brokenImages]);

  const clampedSlide = Math.max(0, Math.min(activeSlide, Math.max(0, slides.length - 1)));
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

  return (
    <article
      className={`flow-v-card flow-v-card--${slot} ${isDeepSlide ? 'flow-card--deep' : 'flow-card--paper'}`}
      style={deckStyle}
      aria-hidden={!isCurrent}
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
                onSetActiveSlide(item.arxivId, slides.length, sIdx);
              }}
              aria-label={`Slide ${sIdx + 1}`}
            />
          ))}
        </div>
      )}

      {/* Slim overlaid creator strip inside top of full-bleed card (0px dead margin) */}
      <header className="flow-overlay-top">
        <div className="flow-overlay-left">
          <button
            type="button"
            tabIndex={isCurrent ? 0 : -1}
            className="flow-overlay-back"
            onClick={(e) => {
              e.stopPropagation();
              onBackToFeed();
            }}
            aria-label="Browse Feed"
            title="Browse Feed"
          >
            <ChevronLeft size={16} />
          </button>
          <span
            className="flow-overlay-avatar"
            style={{ background: palette.deepSoft, color: palette.glow }}
            aria-hidden="true"
          >
            {getMonogram(creator)}
          </span>
          <span className="flow-overlay-meta">
            <strong>{creator}</strong>
            <span>
              · {item.topic} · {formatRelativeAge(item.publishedDate)}
            </span>
          </span>
        </div>
        <span className="flow-overlay-count">
          {paperIndex + 1}/{totalCount}
        </span>
      </header>

      {isCurrent && clampedSlide > 0 && (
        <button
          type="button"
          className="post-carousel-arrow post-carousel-arrow--prev"
          aria-label="Previous slide"
          onClick={(e) => {
            e.stopPropagation();
            onSetActiveSlide(item.arxivId, slides.length, clampedSlide - 1);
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
            onSetActiveSlide(item.arxivId, slides.length, clampedSlide + 1);
          }}
        >
          <ChevronRight size={16} />
        </button>
      )}

      {/* GPU Horizontal Slide Track — Fills 100% of available height */}
      <div className="flow-slides-viewport">
        <div
          className="flow-h-track"
          style={{
            transform: `translate3d(${-clampedSlide * 100 + (isCurrent ? dragXPct : 0)}%, 0, 0)`,
            transition:
              isCurrent && isDraggingX ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {slides.map((sl, sIdx) => (
            <div key={sIdx} className="flow-h-slide">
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
                onBrokenImage={onMarkImageBroken}
                outroActions={
                  <>
                    <a
                      href={isTechFeedItem(item) ? item.url : item.pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      tabIndex={isCurrent ? 0 : -1}
                      className="post-pill post-pill--primary"
                    >
                      {isTechFeedItem(item) ? (
                        <ExternalLink size={13} />
                      ) : (
                        <FileText size={13} />
                      )}
                      <span>{isTechFeedItem(item) ? 'Read Article' : 'Read PDF'}</span>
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

      {/* Mobile Flush Action Dock — Integrated into card bottom edge (0px void) */}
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
            onClick={() => onToggleLike(item.arxivId)}
            aria-label="Upvote"
          >
            <ArrowUp size={16} strokeWidth={2.2} />
            <span>{item.upvotes + (isLiked ? 1 : 0)}</span>
          </button>

          <button
            type="button"
            tabIndex={isCurrent ? 0 : -1}
            className={`flow-dock-btn ${isSaved ? 'active' : ''}`}
            onClick={() => {
              if (savedPaperId) onOpenPaper(savedPaperId);
              else onSaveItem(item);
            }}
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
            onClick={() => onSetActiveSlide(item.arxivId, slides.length, clampedSlide - 1)}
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
              onClick={() => onSetActiveSlide(item.arxivId, slides.length, clampedSlide + 1)}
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
    </article>
  );
});

/**
 * Full-screen Inshorts / Reels-style Flow view:
 * Mounts 3 cards (prev / current / next) in a GPU-composited vertical pager so swiping up or down
 * drags the current post off-screen 1:1 while scrolling the next/previous post smoothly into view,
 * with velocity flick physics and matching transitions for keyboard, mousewheel, and button taps.
 */
export function FlowView({
  items,
  papers,
  savedArxivSet,
  likedSet,
  onSaveItem,
  onToggleLike,
  onOpenPaper,
  onSharePost,
  onBackToFeed,
}: FlowViewProps) {
  const [paperIdx, setPaperIdx] = useState(0);
  const [slideById, setSlideById] = useState<Record<string, number>>({});
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [dragX, setDragX] = useState<{ active: boolean; px: number }>({ active: false, px: 0 });
  const [verticalMotion, setVerticalMotion] = useState<VerticalMotion>({ kind: 'idle' });

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    axis: 'x' | 'y' | null;
    samples: PointerSample[];
  } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wheelLockUntilRef = useRef<number>(0);
  const verticalMotionRef = useRef<VerticalMotion>({ kind: 'idle' });
  const settleTimerRef = useRef<number | null>(null);
  const settleGenRef = useRef<number>(0);
  const queuedStepRafRef = useRef<number | null>(null);

  const markImageBroken = useCallback((url: string) => {
    setBrokenImages((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  const orderedItems = useMemo(
    () =>
      [...items].sort(
        (a, b) =>
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate),
      ),
    [items],
  );

  const orderedItemsLenRef = useRef(orderedItems.length);
  orderedItemsLenRef.current = orderedItems.length;

  const safePaperIdx =
    orderedItems.length === 0 ? 0 : Math.max(0, Math.min(paperIdx, orderedItems.length - 1));
  const safePaperIdxRef = useRef(safePaperIdx);
  safePaperIdxRef.current = safePaperIdx;

  const currentItem = orderedItems[safePaperIdx] ?? null;

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) map.set(p.arxivId.toLowerCase().trim(), p);
    }
    return map;
  }, [papers]);

  const currentSlideCount = useMemo(() => {
    if (!currentItem) return 0;
    const briefing = extractPaperBriefing(currentItem);
    const safeVisuals = briefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
    );
    return buildCarouselSlides({ ...briefing, visuals: safeVisuals }).length;
  }, [currentItem, brokenImages]);

  const activeSlide = currentItem
    ? Math.max(
        0,
        Math.min(slideById[currentItem.arxivId] ?? 0, Math.max(0, currentSlideCount - 1)),
      )
    : 0;

  const setActiveSlideForItem = useCallback((arxivId: string, slideCount: number, nextIdx: number) => {
    const clamped = Math.max(0, Math.min(Math.max(0, slideCount - 1), nextIdx));
    setSlideById((prev) => (prev[arxivId] === clamped ? prev : { ...prev, [arxivId]: clamped }));
  }, []);

  const setCurrentActiveSlide = useCallback(
    (nextIdx: number) => {
      if (!currentItem) return;
      setActiveSlideForItem(currentItem.arxivId, currentSlideCount, nextIdx);
    },
    [currentItem, currentSlideCount, setActiveSlideForItem],
  );

  const finalizeSettle = useCallback((expectedGen?: number) => {
    if (expectedGen !== undefined && expectedGen !== settleGenRef.current) return;
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const cur = verticalMotionRef.current;
    if (cur.kind !== 'settling') return;
    settleGenRef.current += 1;
    const delta = cur.targetDelta;
    verticalMotionRef.current = { kind: 'idle' };
    setVerticalMotion({ kind: 'idle' });
    if (delta !== 0) {
      setPaperIdx((prev) =>
        Math.max(0, Math.min(orderedItemsLenRef.current - 1, prev + delta)),
      );
    }
  }, []);

  const startSettle = useCallback(
    (targetDelta: -1 | 0 | 1, durationMs: number) => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      const cur = verticalMotionRef.current;
      if (targetDelta === 0 && (cur.kind !== 'dragging' || Math.abs(cur.pct) < 0.1)) {
        verticalMotionRef.current = { kind: 'idle' };
        setVerticalMotion({ kind: 'idle' });
        return;
      }

      const prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReduced || durationMs <= 0) {
        verticalMotionRef.current = { kind: 'idle' };
        setVerticalMotion({ kind: 'idle' });
        if (targetDelta !== 0) {
          setPaperIdx((prev) =>
            Math.max(0, Math.min(orderedItemsLenRef.current - 1, prev + targetDelta)),
          );
        }
        return;
      }

      const gen = ++settleGenRef.current;
      const nextMotion: VerticalMotion = { kind: 'settling', targetDelta, durationMs };
      verticalMotionRef.current = nextMotion;
      setVerticalMotion(nextMotion);
      settleTimerRef.current = window.setTimeout(() => {
        finalizeSettle(gen);
      }, durationMs + 70);
    },
    [finalizeSettle],
  );

  const animateStepPaper = useCallback(
    (delta: -1 | 1) => {
      if (queuedStepRafRef.current !== null) {
        cancelAnimationFrame(queuedStepRafRef.current);
        queuedStepRafRef.current = null;
      }

      if (verticalMotionRef.current.kind === 'settling') {
        const pendingDelta = verticalMotionRef.current.targetDelta;
        const idxAfterCommit = Math.max(
          0,
          Math.min(orderedItemsLenRef.current - 1, safePaperIdxRef.current + pendingDelta),
        );
        finalizeSettle();
        const nextTarget = idxAfterCommit + delta;
        if (nextTarget < 0 || nextTarget >= orderedItemsLenRef.current) return;
        queuedStepRafRef.current = requestAnimationFrame(() => {
          queuedStepRafRef.current = requestAnimationFrame(() => {
            queuedStepRafRef.current = null;
            startSettle(delta, 300);
          });
        });
        return;
      }

      const target = safePaperIdxRef.current + delta;
      if (target < 0 || target >= orderedItemsLenRef.current) return;
      startSettle(delta, 320);
    },
    [finalizeSettle, startSettle],
  );

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      if (queuedStepRafRef.current !== null) cancelAnimationFrame(queuedStepRafRef.current);
    };
  }, []);

  // Keyboard navigation: ↑/↓ or j/k for papers, ←/→ for slides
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
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        animateStepPaper(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        animateStepPaper(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentActiveSlide(activeSlide + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentActiveSlide(activeSlide - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [animateStepPaper, setCurrentActiveSlide, activeSlide]);

  // Smooth debounced mousewheel vertical paper switching
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const now = Date.now();
      if (now < wheelLockUntilRef.current) return;
      if (Math.abs(e.deltaY) > 36 && Math.abs(e.deltaY) > Math.abs(e.deltaX) * 1.4) {
        wheelLockUntilRef.current = now + 420;
        animateStepPaper(e.deltaY > 0 ? 1 : -1);
      }
    },
    [animateStepPaper],
  );

  const handleVTrackTransitionEnd = useCallback(
    (e: ReactTransitionEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget || e.propertyName !== 'transform') return;
      finalizeSettle();
    },
    [finalizeSettle],
  );

  // Axis-locked 2D pointer gesture with 1:1 vertical card tracking & flick velocity physics
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button, a')) return;

    // Allow instant rapid consecutive swipes even mid-animation
    if (verticalMotionRef.current.kind === 'settling') {
      finalizeSettle();
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }

    const now = performance.now();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      axis: null,
      samples: [{ x: e.clientX, y: e.clientY, t: now }],
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const now = performance.now();
    d.samples.push({ x: e.clientX, y: e.clientY, t: now });
    if (d.samples.length > 6) d.samples.shift();

    if (!d.axis && Math.hypot(dx, dy) > 8) {
      d.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }

    if (d.axis === 'x') {
      const atEdge = (dx > 0 && activeSlide === 0) || (dx < 0 && activeSlide >= currentSlideCount - 1);
      setDragX({ active: true, px: atEdge ? dx * 0.28 : dx });
    } else if (d.axis === 'y') {
      const atEdge =
        (dy > 0 && safePaperIdxRef.current === 0) ||
        (dy < 0 && safePaperIdxRef.current >= orderedItemsLenRef.current - 1);
      const effectiveDy = atEdge ? dy * 0.26 : dy;
      const stageH = Math.max(240, stageRef.current?.clientHeight ?? 760);
      const pct = Math.max(-100, Math.min(100, (effectiveDy / stageH) * 100));
      const nextMotion: VerticalMotion = { kind: 'dragging', pct };
      verticalMotionRef.current = nextMotion;
      setVerticalMotion(nextMotion);
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const axis = d.axis;
    const now = performance.now();

    // Compute instantaneous release velocity from the last ~90ms of motion
    let vx = 0;
    let vy = 0;
    const lastSample = d.samples[d.samples.length - 1];
    if (lastSample && now - lastSample.t <= 90) {
      let refSample = d.samples[0];
      for (let i = d.samples.length - 1; i >= 0; i--) {
        refSample = d.samples[i];
        if (now - refSample.t >= 60) break;
      }
      const dt = Math.max(12, now - refSample.t);
      vx = (e.clientX - refSample.x) / dt;
      vy = (e.clientY - refSample.y) / dt;
    }

    dragRef.current = null;
    setDragX({ active: false, px: 0 });

    if (!axis) {
      // Quick tap left/right edges flips slides
      const rect = stageRef.current?.getBoundingClientRect();
      if (rect && currentSlideCount > 1) {
        const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
        if (relX < 0.26 && activeSlide > 0) setCurrentActiveSlide(activeSlide - 1);
        else if (relX >= 0.26 && activeSlide < currentSlideCount - 1) {
          setCurrentActiveSlide(activeSlide + 1);
        }
      }
      return;
    }

    if (axis === 'x') {
      const stageW = Math.max(200, stageRef.current?.clientWidth ?? 390);
      const thresholdX = Math.min(80, stageW * 0.18);
      if ((dx < -thresholdX || (vx < -0.32 && dx < -18)) && activeSlide < currentSlideCount - 1) {
        setCurrentActiveSlide(activeSlide + 1);
      } else if ((dx > thresholdX || (vx > 0.32 && dx > 18)) && activeSlide > 0) {
        setCurrentActiveSlide(activeSlide - 1);
      }
      return;
    }

    // Vertical release: commit next/prev with momentum-scaled settle or bounce cleanly back
    const stageH = Math.max(240, stageRef.current?.clientHeight ?? 760);
    const thresholdY = Math.min(110, stageH * 0.16);
    const canGoNext = safePaperIdxRef.current < orderedItemsLenRef.current - 1;
    const canGoPrev = safePaperIdxRef.current > 0;

    if (canGoNext && (dy < -thresholdY || (vy < -0.32 && dy < -20))) {
      const traveled = Math.min(1, Math.abs(dy) / stageH);
      const rem = Math.max(0.18, 1 - traveled);
      const velBoost = Math.min(85, Math.abs(vy) * 55);
      const durationMs = Math.round(Math.max(165, Math.min(320, rem * 330 - velBoost)));
      startSettle(1, durationMs);
    } else if (canGoPrev && (dy > thresholdY || (vy > 0.32 && dy > 20))) {
      const traveled = Math.min(1, Math.abs(dy) / stageH);
      const rem = Math.max(0.18, 1 - traveled);
      const velBoost = Math.min(85, Math.abs(vy) * 55);
      const durationMs = Math.round(Math.max(165, Math.min(320, rem * 330 - velBoost)));
      startSettle(-1, durationMs);
    } else {
      startSettle(0, 230);
    }
  };

  const handleSaveCard = useCallback(
    (item: TrendingPaper) => {
      onSaveItem(item);
    },
    [onSaveItem],
  );

  if (!currentItem) {
    return (
      <div className="flow-shell">
        <div className="empty-state" style={{ margin: '48px auto' }}>
          <h3>Loading Flow…</h3>
          <p>Fetching your daily briefings.</p>
        </div>
      </div>
    );
  }

  // Anticipate incoming paper immediately during settle so desktop ambient tint & rail feel instant
  const displayIdx =
    verticalMotion.kind === 'settling'
      ? Math.max(0, Math.min(orderedItems.length - 1, safePaperIdx + verticalMotion.targetDelta))
      : safePaperIdx;
  const displayItem = orderedItems[displayIdx] ?? currentItem;
  const displayPalette = getDeckPalette(displayItem.topic, displayItem.arxivId);
  const displayDeckStyle = getDeckStyleVars(displayPalette) as CSSProperties;
  const displaySavedPaper = savedPaperByArxiv.get(displayItem.arxivId.toLowerCase());
  const displayIsSaved =
    Boolean(displaySavedPaper) || savedArxivSet.has(displayItem.arxivId.toLowerCase());
  const displayIsLiked = likedSet.has(displayItem.arxivId);
  const displaySlideIdx = slideById[displayItem.arxivId] ?? 0;
  const displaySlideCount =
    displayItem.arxivId === currentItem.arxivId
      ? currentSlideCount
      : buildCarouselSlides(extractPaperBriefing(displayItem)).length;

  const cardWidth = stageRef.current?.clientWidth ?? 420;
  const dragXPct = dragX.active ? (dragX.px / Math.max(1, cardWidth)) * 100 : 0;

  const trackYPct =
    verticalMotion.kind === 'dragging'
      ? verticalMotion.pct
      : verticalMotion.kind === 'settling'
        ? -verticalMotion.targetDelta * 100
        : 0;
  const trackTransition =
    verticalMotion.kind === 'settling'
      ? `transform ${verticalMotion.durationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
      : 'none';
  const isVerticalMoving = verticalMotion.kind !== 'idle';

  const slots: Array<{ item: TrendingPaper; slot: 'prev' | 'curr' | 'next'; idx: number }> = [];
  if (safePaperIdx > 0) {
    slots.push({ item: orderedItems[safePaperIdx - 1], slot: 'prev', idx: safePaperIdx - 1 });
  }
  slots.push({ item: currentItem, slot: 'curr', idx: safePaperIdx });
  if (safePaperIdx < orderedItems.length - 1) {
    slots.push({ item: orderedItems[safePaperIdx + 1], slot: 'next', idx: safePaperIdx + 1 });
  }

  return (
    <div
      className="flow-shell"
      style={
        {
          ...displayDeckStyle,
          '--flow-ambient': displayPalette.deep,
        } as CSSProperties
      }
      onWheel={handleWheel}
    >
      <div className="flow-stage-row">
        <div
          ref={stageRef}
          className={`flow-card-shell ${isVerticalMoving ? 'is-vertical-moving' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <div
            className="flow-v-track"
            style={{
              transform: `translate3d(0, ${trackYPct}%, 0)`,
              transition: trackTransition,
            }}
            onTransitionEnd={handleVTrackTransitionEnd}
          >
            {slots.map(({ item, slot, idx }) => {
              const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase());
              const isSaved =
                Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());
              const isCurrent = slot === 'curr';
              return (
                <FlowPaperCard
                  key={item.arxivId}
                  item={item}
                  slot={slot}
                  paperIndex={idx}
                  totalCount={orderedItems.length}
                  activeSlide={slideById[item.arxivId] ?? 0}
                  isCurrent={isCurrent}
                  dragXPct={isCurrent ? dragXPct : 0}
                  isDraggingX={isCurrent && dragX.active}
                  isSaved={isSaved}
                  savedPaperId={savedPaper?.id}
                  isLiked={likedSet.has(item.arxivId)}
                  brokenImages={brokenImages}
                  onMarkImageBroken={markImageBroken}
                  onSetActiveSlide={setActiveSlideForItem}
                  onToggleLike={onToggleLike}
                  onSaveItem={handleSaveCard}
                  onOpenPaper={onOpenPaper}
                  onSharePost={onSharePost}
                  onStepPaper={animateStepPaper}
                  onBackToFeed={onBackToFeed}
                />
              );
            })}
          </div>
        </div>

        {/* Desktop External Action Rail (hidden on mobile where flush dock is used) */}
        <aside className="flow-actions-rail" aria-label="Briefing actions">
          <button
            type="button"
            className="flow-rail-btn"
            disabled={displayIdx === 0}
            onClick={() => animateStepPaper(-1)}
            aria-label="Previous briefing"
            title="Previous briefing (↑)"
          >
            <ChevronUp size={18} />
          </button>

          <button
            type="button"
            className={`flow-rail-btn flow-rail-btn--count ${displayIsLiked ? 'active' : ''}`}
            onClick={() => onToggleLike(displayItem.arxivId)}
            aria-label="Upvote"
          >
            <ArrowUp size={17} strokeWidth={2.2} />
            <span>{displayItem.upvotes + (displayIsLiked ? 1 : 0)}</span>
          </button>

          <button
            type="button"
            className={`flow-rail-btn ${displayIsSaved ? 'active' : ''}`}
            onClick={() => {
              if (displaySavedPaper) onOpenPaper(displaySavedPaper.id);
              else onSaveItem(displayItem);
            }}
            aria-label={displayIsSaved ? 'Open saved paper' : 'Save paper'}
          >
            {displayIsSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>

          <a
            href={isTechFeedItem(displayItem) ? displayItem.url : displayItem.pdfUrl}
            target="_blank"
            rel="noreferrer"
            className="flow-rail-btn"
            aria-label={isTechFeedItem(displayItem) ? 'Read article' : 'Open PDF'}
          >
            {isTechFeedItem(displayItem) ? <ExternalLink size={16} /> : <FileText size={16} />}
          </a>

          {displayItem.githubRepo && (
            <a
              href={displayItem.githubRepo}
              target="_blank"
              rel="noreferrer"
              className="flow-rail-btn"
              aria-label="Open Code"
            >
              <Code2 size={16} />
            </a>
          )}

          {onSharePost && (
            <button
              type="button"
              className="flow-rail-btn"
              onClick={() => onSharePost(displayItem, displaySlideIdx, displaySlideCount)}
              aria-label="Share briefing"
            >
              <Share2 size={16} />
            </button>
          )}

          <button
            type="button"
            className="flow-rail-btn"
            disabled={displayIdx >= orderedItems.length - 1}
            onClick={() => animateStepPaper(1)}
            aria-label="Next briefing"
            title="Next briefing (↓)"
          >
            <ChevronDown size={18} />
          </button>
        </aside>
      </div>
    </div>
  );
}
