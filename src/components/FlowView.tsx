import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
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

/**
 * Full-screen ambient Flow view: each paper floats centered over a softly tinted backdrop
 * derived from its own `--deck-deep` hue, with all actions cleanly outside the card and an
 * axis-locked gesture + keyboard controller (up/down papers, left/right slides) for 60fps flow.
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
  const [dragOffset, setDragOffset] = useState<{ axis: 'x' | 'y' | null; px: number }>({
    axis: null,
    px: 0,
  });

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    axis: 'x' | 'y' | null;
  } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wheelLockUntilRef = useRef<number>(0);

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

  const safePaperIdx =
    orderedItems.length === 0 ? 0 : Math.max(0, Math.min(paperIdx, orderedItems.length - 1));
  const currentItem = orderedItems[safePaperIdx] ?? null;

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) map.set(p.arxivId.toLowerCase().trim(), p);
    }
    return map;
  }, [papers]);

  const currentBriefing: PaperBriefing | null = useMemo(
    () => (currentItem ? extractPaperBriefing(currentItem) : null),
    [currentItem],
  );

  const currentSlides: CarouselSlide[] = useMemo(() => {
    if (!currentBriefing) return [];
    const safeVisuals = currentBriefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
    );
    return buildCarouselSlides({ ...currentBriefing, visuals: safeVisuals });
  }, [currentBriefing, brokenImages]);

  const activeSlide = currentItem
    ? Math.max(
        0,
        Math.min(slideById[currentItem.arxivId] ?? 0, Math.max(0, currentSlides.length - 1)),
      )
    : 0;

  const setActiveSlide = useCallback(
    (nextIdx: number) => {
      if (!currentItem) return;
      const clamped = Math.max(0, Math.min(Math.max(0, currentSlides.length - 1), nextIdx));
      setSlideById((prev) =>
        prev[currentItem.arxivId] === clamped ? prev : { ...prev, [currentItem.arxivId]: clamped },
      );
    },
    [currentItem, currentSlides.length],
  );

  const stepPaper = useCallback(
    (delta: number) => {
      setPaperIdx((prev) => Math.max(0, Math.min(orderedItems.length - 1, prev + delta)));
    },
    [orderedItems.length],
  );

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
        stepPaper(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        stepPaper(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActiveSlide(activeSlide + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveSlide(activeSlide - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepPaper, setActiveSlide, activeSlide]);

  // Smooth debounced mousewheel vertical paper switching
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const now = Date.now();
      if (now < wheelLockUntilRef.current) return;
      if (Math.abs(e.deltaY) > 42 && Math.abs(e.deltaY) > Math.abs(e.deltaX) * 1.4) {
        wheelLockUntilRef.current = now + 420;
        stepPaper(e.deltaY > 0 ? 1 : -1);
      }
    },
    [stepPaper],
  );

  // Axis-locked 2D pointer gesture: locks cleanly to X (slides) or Y (papers) after 8px
  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button, a')) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      axis: null,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.axis && Math.hypot(dx, dy) > 8) {
      d.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    }
    if (d.axis === 'x') {
      setDragOffset({ axis: 'x', px: dx });
    } else if (d.axis === 'y') {
      setDragOffset({ axis: 'y', px: dy });
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const axis = d.axis;
    dragRef.current = null;
    setDragOffset({ axis: null, px: 0 });

    if (!axis) {
      // Quick tap left/right edges flips slides
      const rect = stageRef.current?.getBoundingClientRect();
      if (rect && currentSlides.length > 1) {
        const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
        if (relX < 0.28 && activeSlide > 0) setActiveSlide(activeSlide - 1);
        else if (relX >= 0.28 && activeSlide < currentSlides.length - 1) setActiveSlide(activeSlide + 1);
      }
      return;
    }

    if (axis === 'x') {
      if (dx < -48 && activeSlide < currentSlides.length - 1) setActiveSlide(activeSlide + 1);
      else if (dx > 48 && activeSlide > 0) setActiveSlide(activeSlide - 1);
    } else if (axis === 'y') {
      if (dy < -56 && safePaperIdx < orderedItems.length - 1) stepPaper(1);
      else if (dy > 56 && safePaperIdx > 0) stepPaper(-1);
    }
  };

  if (!currentItem || !currentBriefing) {
    return (
      <div className="empty-state" style={{ margin: '48px auto' }}>
        <h3>Loading Flow…</h3>
        <p>Fetching your daily briefings.</p>
      </div>
    );
  }

  const palette = getDeckPalette(currentItem.topic, currentItem.arxivId);
  const deckStyle = getDeckStyleVars(palette) as CSSProperties;
  const savedPaper = savedPaperByArxiv.get(currentItem.arxivId.toLowerCase());
  const isSaved = Boolean(savedPaper) || savedArxivSet.has(currentItem.arxivId.toLowerCase());
  const isLiked = likedSet.has(currentItem.arxivId);
  const creator = currentItem.orgName || currentItem.authors[0] || UNKNOWN_CREATOR;
  const authorLine =
    currentItem.authors.length > 0
      ? `${currentItem.authors[0]}${currentItem.authors.length > 1 ? ' et al.' : ''}`
      : creator;
  const displayTitle = stripLatex(currentItem.title);
  const readTime = computeReadTime(currentSlides.length);

  const sourceLinks: SlideSourceLink[] = [];
  if (currentItem.url) {
    sourceLinks.push({
      label: isTechFeedItem(currentItem) ? 'Article' : 'Paper',
      displayUrl: formatCleanDisplayUrl(currentItem.url),
      href: currentItem.url,
    });
  }
  if (currentItem.githubRepo) {
    sourceLinks.push({
      label: 'Code',
      displayUrl: formatCleanDisplayUrl(currentItem.githubRepo),
      href: currentItem.githubRepo,
    });
  }

  const activeSlideObj = currentSlides[activeSlide];
  const isDeepSlide =
    !activeSlideObj ||
    activeSlideObj.kind === 'cover' ||
    activeSlideObj.kind === 'equation' ||
    activeSlideObj.kind === 'outro' ||
    (activeSlideObj.kind === 'visual' && activeSlideObj.mediaKind === 'video');

  const cardWidth = stageRef.current?.clientWidth ?? 420;
  const dragXPct = dragOffset.axis === 'x' ? (dragOffset.px / Math.max(1, cardWidth)) * 100 : 0;
  const cardDragY = dragOffset.axis === 'y' ? Math.max(-140, Math.min(140, dragOffset.px * 0.45)) : 0;

  return (
    <div
      className="flow-shell"
      style={
        {
          ...deckStyle,
          '--flow-ambient': palette.deep,
        } as CSSProperties
      }
      onWheel={handleWheel}
    >
      <div className="flow-stage-row">
        <div
          ref={stageRef}
          className={`flow-card-shell ${isDeepSlide ? 'flow-card-shell--deep' : 'flow-card-shell--paper'}`}
          style={{
            transform: cardDragY ? `translate3d(0, ${cardDragY}px, 0)` : undefined,
            transition: dragOffset.axis === 'y' ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          {currentSlides.length > 1 && (
            <div className="post-progress-bar" aria-hidden="true">
              {currentSlides.map((_, sIdx) => (
                <button
                  key={sIdx}
                  type="button"
                  className={`post-progress-seg post-progress-seg--btn ${
                    sIdx < activeSlide
                      ? 'is-done'
                      : sIdx === activeSlide
                        ? 'is-active'
                        : ''
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveSlide(sIdx);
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
                className="flow-overlay-back"
                onClick={(e) => {
                  e.stopPropagation();
                  onBackToFeed();
                }}
                aria-label="Back to Feed"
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
                <span>· {currentItem.topic} · {formatRelativeAge(currentItem.publishedDate)}</span>
              </span>
            </div>
            <span className="flow-overlay-count">
              {safePaperIdx + 1}/{orderedItems.length}
            </span>
          </header>

          {activeSlide > 0 && (
            <button
              type="button"
              className="post-carousel-arrow post-carousel-arrow--prev"
              aria-label="Previous slide"
              onClick={(e) => {
                e.stopPropagation();
                setActiveSlide(activeSlide - 1);
              }}
            >
              <ChevronLeft size={16} />
            </button>
          )}

          {activeSlide < currentSlides.length - 1 && (
            <button
              type="button"
              className="post-carousel-arrow post-carousel-arrow--next"
              aria-label="Next slide"
              onClick={(e) => {
                e.stopPropagation();
                setActiveSlide(activeSlide + 1);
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
                transform: `translate3d(${-activeSlide * 100 + dragXPct}%, 0, 0)`,
                transition:
                  dragOffset.axis === 'x'
                    ? 'none'
                    : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {currentSlides.map((sl, sIdx) => (
                <div key={sIdx} className="flow-h-slide">
                  <PaperSlide
                    slide={sl}
                    briefing={currentBriefing}
                    dormant={Math.abs(sIdx - activeSlide) > 1}
                    isActive={sIdx === activeSlide}
                    hasNext={currentSlides.length > 1}
                    arxivId={currentItem.arxivId}
                    displayTitle={displayTitle}
                    authorLine={authorLine}
                    slideIndex={sIdx}
                    slideCount={currentSlides.length}
                    readTime={readTime}
                    coverMotif={palette.motif}
                    sourceLinks={sl.kind === 'outro' ? sourceLinks : undefined}
                    onBrokenImage={markImageBroken}
                    outroActions={
                      <>
                        <a
                          href={isTechFeedItem(currentItem) ? currentItem.url : currentItem.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="post-pill post-pill--primary"
                        >
                          {isTechFeedItem(currentItem) ? (
                            <ExternalLink size={13} />
                          ) : (
                            <FileText size={13} />
                          )}
                          <span>{isTechFeedItem(currentItem) ? 'Read Article' : 'Read PDF'}</span>
                        </a>
                        {onSharePost && (
                          <button
                            type="button"
                            className="post-pill"
                            onClick={() =>
                              onSharePost(currentItem, activeSlide, currentSlides.length)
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
                className={`flow-dock-btn flow-dock-btn--vote ${isLiked ? 'active' : ''}`}
                onClick={() => onToggleLike(currentItem.arxivId)}
                aria-label="Upvote"
              >
                <ArrowUp size={16} strokeWidth={2.2} />
                <span>{currentItem.upvotes + (isLiked ? 1 : 0)}</span>
              </button>

              <button
                type="button"
                className={`flow-dock-btn ${isSaved ? 'active' : ''}`}
                onClick={() => {
                  if (savedPaper) onOpenPaper(savedPaper.id);
                  else onSaveItem(currentItem);
                }}
                aria-label={isSaved ? 'Open saved paper' : 'Save paper'}
              >
                {isSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
              </button>

              <a
                href={isTechFeedItem(currentItem) ? currentItem.url : currentItem.pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="flow-dock-btn"
                aria-label={isTechFeedItem(currentItem) ? 'Read article' : 'Open PDF'}
              >
                {isTechFeedItem(currentItem) ? <ExternalLink size={16} /> : <FileText size={16} />}
              </a>

              {currentItem.githubRepo && (
                <a
                  href={currentItem.githubRepo}
                  target="_blank"
                  rel="noreferrer"
                  className="flow-dock-btn"
                  aria-label="Open Code"
                >
                  <Code2 size={16} />
                </a>
              )}

              {onSharePost && (
                <button
                  type="button"
                  className="flow-dock-btn"
                  onClick={() => onSharePost(currentItem, activeSlide, currentSlides.length)}
                  aria-label="Share briefing"
                >
                  <Share2 size={16} />
                </button>
              )}
            </div>

            <div className="flow-dock-right">
              <button
                type="button"
                className="flow-dock-step"
                disabled={activeSlide === 0}
                onClick={() => setActiveSlide(activeSlide - 1)}
                aria-label="Previous slide"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="flow-dock-counter">
                {activeSlide + 1}/{currentSlides.length}
              </span>
              {activeSlide < currentSlides.length - 1 ? (
                <button
                  type="button"
                  className="flow-dock-step"
                  onClick={() => setActiveSlide(activeSlide + 1)}
                  aria-label="Next slide"
                >
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="flow-dock-step flow-dock-step--next-paper"
                  disabled={safePaperIdx >= orderedItems.length - 1}
                  onClick={() => stepPaper(1)}
                  aria-label="Next briefing"
                >
                  <ChevronDown size={16} />
                </button>
              )}
            </div>
          </footer>
        </div>

        {/* Desktop External Action Rail (hidden on mobile where flush dock is used) */}
        <aside className="flow-actions-rail" aria-label="Briefing actions">
          <button
            type="button"
            className="flow-rail-btn"
            disabled={safePaperIdx === 0}
            onClick={() => stepPaper(-1)}
            aria-label="Previous briefing"
            title="Previous briefing (↑)"
          >
            <ChevronUp size={18} />
          </button>

          <button
            type="button"
            className={`flow-rail-btn flow-rail-btn--count ${isLiked ? 'active' : ''}`}
            onClick={() => onToggleLike(currentItem.arxivId)}
            aria-label="Upvote"
          >
            <ArrowUp size={17} strokeWidth={2.2} />
            <span>{currentItem.upvotes + (isLiked ? 1 : 0)}</span>
          </button>

          <button
            type="button"
            className={`flow-rail-btn ${isSaved ? 'active' : ''}`}
            onClick={() => {
              if (savedPaper) onOpenPaper(savedPaper.id);
              else onSaveItem(currentItem);
            }}
            aria-label={isSaved ? 'Open saved paper' : 'Save paper'}
          >
            {isSaved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>

          <a
            href={isTechFeedItem(currentItem) ? currentItem.url : currentItem.pdfUrl}
            target="_blank"
            rel="noreferrer"
            className="flow-rail-btn"
            aria-label={isTechFeedItem(currentItem) ? 'Read article' : 'Open PDF'}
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
            disabled={safePaperIdx >= orderedItems.length - 1}
            onClick={() => stepPaper(1)}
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
