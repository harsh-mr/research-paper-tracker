import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  FileText,
  Info,
  Rows3,
  Share2,
  Star,
  Undo2,
  X,
} from 'lucide-react';
import type { TrendingPaper } from '../types/paper';
import { isTechFeedItem } from '../services/techFeedApi';
import {
  computeReadTime,
  formatCleanDisplayUrl,
  getDeckPalette,
  getDeckStyleVars,
  getTopicSlug,
  type CarouselSlide,
  type PaperBriefing,
} from '../services/deckBuilder';
import {
  SWIPE_IGNORE_TARGET_SELECTOR,
  resolveSwipeIntent,
  swipeIntentStrength,
  type SwipeDecisionKind,
} from '../services/swipeDeck';
import { PaperSlide, type SlideSourceLink } from './PaperSlide';
import { formatRelativeAge, getMonogram, UNKNOWN_CREATOR } from './feedFormat';

export interface SwipeSessionStats {
  save: number;
  must_read: number;
  pass: number;
}

export interface SwipeDeckProps {
  /** Cards left in this batch, best first. deck[0] is the card on top. */
  deck: TrendingPaper[];
  /** Cards waiting beyond this batch. */
  moreAvailable: number;
  batchSize: number;
  /** First-run hint on the top card: tap to flip, drag to decide. */
  showHint: boolean;
  briefingsById: Map<string, PaperBriefing>;
  slidesById: Map<string, CarouselSlide[]>;
  reasonById: Map<string, string>;
  brokenImages: Set<string>;
  learnedInterests: Array<{ label: string }>;
  stats: SwipeSessionStats;
  passedCount: number;
  canUndo: boolean;
  /** A card brought back by Undo, so it can fly in from the side it left. */
  restored: { id: string; kind: SwipeDecisionKind } | null;
  /** Bumps whenever the remaining stack is re-ranked from new swipes. */
  rerankedAt: number;
  loading: boolean;
  keyboardEnabled: boolean;
  onDecide: (item: TrendingPaper, kind: SwipeDecisionKind) => void;
  onUndo: () => void;
  onOpenDetails: (arxivId: string) => void;
  onShare?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
  onSlideChange: (item: TrendingPaper, slideIdx: number, slides: CarouselSlide[]) => void;
  onOpenLink: (item: TrendingPaper, kind: 'open_pdf' | 'open_code') => void;
  onBrokenImage: (url: string) => void;
  onSwitchToScroll: () => void;
  onReviewPassed: () => void;
  onContinue: () => void;
  onDismissHint: () => void;
  onOpenSaved?: () => void;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  /** Pointer went down on the poster area (taps there flip slides). */
  onStage: boolean;
  samples: Array<{ x: number; y: number; t: number }>;
}

const EXIT_MS = 230;
/** Touches this close to a screen edge belong to the OS back / forward gesture. */
const EDGE_GUARD_PX = 24;


function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function setDragVars(el: HTMLElement | null, dx: number, dy: number, width: number) {
  if (!el) return;
  const rot = Math.max(-16, Math.min(16, dx * 0.06));
  const strength = swipeIntentStrength(dx, dy, width);
  el.style.setProperty('--swipe-x', `${dx}px`);
  el.style.setProperty('--swipe-y', `${dy}px`);
  el.style.setProperty('--swipe-rot', `${rot}deg`);
  el.style.setProperty('--stamp-save', strength.save.toFixed(3));
  el.style.setProperty('--stamp-pass', strength.pass.toFixed(3));
  el.style.setProperty('--stamp-must', strength.must_read.toFixed(3));
}

function setIntentVars(el: HTMLElement | null, dx: number, dy: number, width: number) {
  if (!el) return;
  const strength = swipeIntentStrength(dx, dy, width);
  el.style.setProperty('--intent-save', strength.save.toFixed(3));
  el.style.setProperty('--intent-pass', strength.pass.toFixed(3));
  el.style.setProperty('--intent-must', strength.must_read.toFixed(3));
}

export function SwipeDeck({
  deck,
  moreAvailable,
  batchSize,
  showHint,
  briefingsById,
  slidesById,
  reasonById,
  brokenImages,
  learnedInterests,
  stats,
  passedCount,
  canUndo,
  restored,
  rerankedAt,
  loading,
  keyboardEnabled,
  onDecide,
  onUndo,
  onOpenDetails,
  onShare,
  onSlideChange,
  onOpenLink,
  onBrokenImage,
  onSwitchToScroll,
  onReviewPassed,
  onContinue,
  onDismissHint,
  onOpenSaved,
}: SwipeDeckProps) {
  const top = deck[0] ?? null;
  const topId = top?.arxivId ?? null;
  const topSlides = topId ? slidesById.get(topId) ?? [] : [];

  // Slide position is keyed to the card so a new top card always opens on its cover.
  const [slideState, setSlideState] = useState<{ id: string | null; idx: number }>({
    id: null,
    idx: 0,
  });
  const activeSlide =
    slideState.id === topId ? Math.min(slideState.idx, Math.max(0, topSlides.length - 1)) : 0;

  const [exiting, setExiting] = useState<{ id: string; kind: SwipeDecisionKind } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showRerank, setShowRerank] = useState(false);

  const deckRootRef = useRef<HTMLDivElement | null>(null);
  const topCardRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!rerankedAt) return;
    setShowRerank(true);
    const timer = window.setTimeout(() => setShowRerank(false), 2600);
    return () => window.clearTimeout(timer);
  }, [rerankedAt]);

  const goToSlide = useCallback(
    (nextIdx: number) => {
      if (!top || topSlides.length === 0) return;
      const clamped = Math.max(0, Math.min(topSlides.length - 1, nextIdx));
      if (clamped === activeSlide) return;
      setSlideState({ id: top.arxivId, idx: clamped });
      onSlideChange(top, clamped, topSlides);
    },
    [top, topSlides, activeSlide, onSlideChange],
  );

  const commit = useCallback(
    (kind: SwipeDecisionKind, fromDx = 0, fromDy = 0) => {
      if (!top || exiting) return;
      const el = topCardRef.current;
      const width = el?.offsetWidth ?? 360;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

      const exitX =
        kind === 'save' ? vw * 0.9 + width : kind === 'pass' ? -(vw * 0.9 + width) : fromDx * 0.4;
      const exitY = kind === 'must_read' ? -(vh + 120) : fromDy + 60;
      if (el) {
        setDragVars(el, exitX, exitY, width);
        el.style.setProperty('--swipe-rot', kind === 'save' ? '20deg' : kind === 'pass' ? '-20deg' : '0deg');
        el.style.setProperty(`--stamp-${kind === 'must_read' ? 'must' : kind}`, '1');
      }
      setIntentVars(deckRootRef.current, 0, 0, width);
      dragRef.current = null;
      setDragging(false);
      setExiting({ id: top.arxivId, kind });

      const item = top;
      exitTimerRef.current = window.setTimeout(
        () => {
          exitTimerRef.current = null;
          setExiting(null);
          onDecide(item, kind);
        },
        prefersReducedMotion() ? 0 : EXIT_MS,
      );
    },
    [top, exiting, onDecide],
  );

  const resetDrag = useCallback(() => {
    const el = topCardRef.current;
    setDragVars(el, 0, 0, el?.offsetWidth ?? 360);
    setIntentVars(deckRootRef.current, 0, 0, 360);
    setDragging(false);
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!top || exiting) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest(SWIPE_IGNORE_TARGET_SELECTOR)) return;
    // Leave screen-edge touches to the browser (iOS Safari's swipe-back).
    if (
      e.pointerType === 'touch' &&
      (e.clientX < EDGE_GUARD_PX || e.clientX > window.innerWidth - EDGE_GUARD_PX)
    ) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released: the drag still works without capture */
    }
    const t = performance.now();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      onStage: Boolean(target.closest('.swipe-card-stage')),
      samples: [{ x: e.clientX, y: e.clientY, t }],
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 7) return;
      d.moved = true;
      setDragging(true);
    }
    const t = performance.now();
    d.samples.push({ x: e.clientX, y: e.clientY, t });
    while (d.samples.length > 2 && t - d.samples[0].t > 110) d.samples.shift();
    const width = topCardRef.current?.offsetWidth ?? 360;
    setDragVars(topCardRef.current, dx, dy, width);
    setIntentVars(deckRootRef.current, dx, dy, width);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    const el = topCardRef.current;

    if (!d.moved) {
      // A tap on the poster flips slides, story-style: left third goes back.
      // (With pointer capture, e.target here is the card, so use where the press began.)
      if (!el || !d.onStage) return;
      const rect = el.getBoundingClientRect();
      const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
      goToSlide(rel < 0.33 ? activeSlide - 1 : activeSlide + 1);
      return;
    }

    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const first = d.samples[0];
    const last = d.samples[d.samples.length - 1];
    const dt = Math.max(1, last.t - first.t);
    const kind = resolveSwipeIntent({
      dx,
      dy,
      vx: (last.x - first.x) / dt,
      vy: (last.y - first.y) / dt,
      width: el?.offsetWidth ?? 360,
    });
    if (kind) commit(kind, dx, dy);
    else resetDrag();
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    resetDrag();
  };

  // Swipe keys: ← pass, → save, ↑ must read, Space next slide, Z undo, O details
  useEffect(() => {
    if (!keyboardEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if ((e.key === 'z' || e.key === 'Backspace') && canUndo && !exiting) {
        e.preventDefault();
        onUndo();
        return;
      }
      if (!top) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        commit('pass');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        commit('save');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        commit('must_read');
      } else if (e.key === ' ') {
        e.preventDefault();
        goToSlide(e.shiftKey ? activeSlide - 1 : activeSlide + 1);
      } else if (e.key === 'o' || e.key === 'Enter') {
        e.preventDefault();
        onOpenDetails(top.arxivId);
      } else if (e.key === 'S' && e.shiftKey && onShare) {
        e.preventDefault();
        onShare(top, activeSlide, topSlides.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardEnabled, top, topSlides.length, exiting, canUndo, activeSlide, commit, goToSlide, onUndo, onOpenDetails, onShare]);

  const decidedCount = stats.save + stats.must_read + stats.pass;
  const keptCount = stats.save + stats.must_read;
  const visibleCards = deck.slice(0, exiting ? 4 : 3);
  const nextBatch = Math.min(batchSize, moreAvailable);

  if (loading && deck.length === 0) {
    return (
      <div className="swipe-deck" aria-busy="true">
        <div className="swipe-stack">
          <div className="swipe-card swipe-card--skeleton">
            <div className="skel skel-meta" />
            <div className="skel skel-plate" />
            <div className="skel skel-title" />
          </div>
        </div>
      </div>
    );
  }

  if (!top) {
    const batchDone = decidedCount > 0 && moreAvailable > 0;
    return (
      <div className="swipe-deck">
        <div className="swipe-done">
          <h3>
            {batchDone ? 'Batch done' : decidedCount > 0 ? 'Stack cleared' : 'Nothing left to triage here'}
          </h3>
          <p>
            {decidedCount > 0
              ? `${decidedCount} triaged: ${keptCount} kept${
                  stats.must_read > 0 ? ` (${stats.must_read} must-read)` : ''
                }, ${stats.pass} passed. For you is re-ranked around them.`
              : 'Everything here is already saved or passed. Try another topic, or scroll the full feed.'}
          </p>
          {learnedInterests.length > 0 && decidedCount > 0 && (
            <div className="swipe-done-interests">
              {learnedInterests.map((tag) => (
                <span key={tag.label} className="tune-interest-chip">
                  {tag.label}
                </span>
              ))}
            </div>
          )}
          <div className="swipe-done-actions">
            {moreAvailable > 0 && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onContinue}>
                <span>
                  {decidedCount > 0 ? `Continue with ${nextBatch} more` : `Start with ${nextBatch}`}
                </span>
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${moreAvailable > 0 ? 'btn-secondary' : 'btn-primary'}`}
              onClick={onSwitchToScroll}
            >
              <Rows3 size={14} />
              <span>{decidedCount > 0 ? 'Scroll the re-ranked feed' : 'Scroll the feed'}</span>
            </button>
            {keptCount > 0 && onOpenSaved && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSaved}>
                <Bookmark size={13} />
                <span>Open Saved</span>
              </button>
            )}
          </div>
          {(canUndo || passedCount > 0) && (
            <div className="swipe-done-links">
              {canUndo && (
                <button type="button" className="tune-link-btn" onClick={onUndo}>
                  Undo last swipe
                </button>
              )}
              {passedCount > 0 && (
                <button type="button" className="tune-link-btn" onClick={onReviewPassed}>
                  Bring back {passedCount} passed
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="swipe-deck" ref={deckRootRef}>
      <div className="swipe-stack">
        {visibleCards
          .map((item, idx) => {
            const isTop = idx === 0;
            const isExiting = isTop && exiting?.id === item.arxivId;
            const depth = Math.max(0, idx - (exiting ? 1 : 0));
            const briefing = briefingsById.get(item.arxivId);
            const slides = slidesById.get(item.arxivId) ?? [];
            if (!briefing || slides.length === 0) return null;
            const slideIdx = isTop ? activeSlide : 0;
            const slide = slides[slideIdx] ?? slides[0];
            const topicSlug = getTopicSlug(item.topic);
            const palette = getDeckPalette(item.topic, item.arxivId);
            const computedReadTime = computeReadTime(slides.length);
            const slideKindAttr =
              slide.kind === 'visual'
                ? slide.mediaKind
                : slide.kind === 'outro' && slide.points && slide.points.length > 0
                  ? 'outro-v2'
                  : slide.kind;
            const creator = item.orgName || item.authors[0] || UNKNOWN_CREATOR;
            const showAvatar = Boolean(
              item.orgAvatar &&
                !item.orgAvatar.includes('gravatar.com') &&
                !brokenImages.has(item.orgAvatar),
            );
            const reason = reasonById.get(item.arxivId);
            const returning =
              isTop && restored && restored.id === item.arxivId ? restored.kind : null;

            const className = [
              'swipe-card',
              isTop ? 'is-top' : 'is-behind',
              isTop && dragging ? 'is-dragging' : '',
              isExiting ? 'is-exiting' : '',
              returning ? `is-returning is-returning--${returning}` : '',
            ]
              .filter(Boolean)
              .join(' ');

            const sourceLinks: SlideSourceLink[] = [];
            if (isTechFeedItem(item)) {
              if (item.url) {
                sourceLinks.push({
                  label: 'Article',
                  displayUrl: formatCleanDisplayUrl(item.url),
                  href: item.url,
                  onClick: () => onOpenLink(item, 'open_pdf'),
                });
              }
            } else if (item.url) {
              sourceLinks.push({
                label: 'Paper',
                displayUrl: formatCleanDisplayUrl(item.url),
                href: item.url,
                onClick: () => onOpenLink(item, 'open_pdf'),
              });
            }
            if (item.githubRepo) {
              sourceLinks.push({
                label: 'Code',
                displayUrl: formatCleanDisplayUrl(item.githubRepo),
                href: item.githubRepo,
                onClick: () => onOpenLink(item, 'open_code'),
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
              });
            }

            return (
              <article
                key={item.arxivId}
                ref={isTop ? (el) => void (topCardRef.current = el) : undefined}
                className={className}
                data-topic={topicSlug}
                style={
                  {
                    ...getDeckStyleVars(palette),
                    '--depth': depth,
                    zIndex: 10 - idx,
                  } as CSSProperties
                }
                aria-hidden={isTop ? undefined : true}
                aria-roledescription={isTop ? 'swipe card' : undefined}
                aria-label={
                  isTop
                    ? `${item.title}. Drag right to save, left to pass. Tap the sides to change slides.`
                    : undefined
                }
                onPointerDown={isTop ? handlePointerDown : undefined}
                onPointerMove={isTop ? handlePointerMove : undefined}
                onPointerUp={isTop ? handlePointerUp : undefined}
                onPointerCancel={isTop ? handlePointerCancel : undefined}
              >
                <div className="swipe-card-stage" data-slide-kind={slideKindAttr}>
                  <PaperSlide
                    key={`${item.arxivId}-${slideIdx}`}
                    slide={slide}
                    briefing={briefing}
                    isActive={isTop}
                    hasNext={false}
                    arxivId={item.arxivId}
                    displayTitle={item.title}
                    slideIndex={slideIdx}
                    slideCount={slides.length}
                    readTime={computedReadTime}
                    coverMotif={palette.motif}
                    sourceLinks={isTop && slide.kind === 'outro' ? sourceLinks : undefined}
                    onBrokenImage={onBrokenImage}
                    outroActions={
                      isTop ? (
                        <>
                          {!isTechFeedItem(item) && (
                            <a
                              href={item.pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="post-pill post-pill--primary"
                              onClick={() => onOpenLink(item, 'open_pdf')}
                            >
                              <FileText size={13} />
                              <span>Read PDF</span>
                            </a>
                          )}
                          {onShare && (
                            <button
                              type="button"
                              className="post-pill"
                              onClick={() => onShare(item, slideIdx, slides.length)}
                            >
                              <Share2 size={13} />
                              <span>Share</span>
                            </button>
                          )}
                        </>
                      ) : undefined
                    }
                  />

                  {isTop && slides.length > 1 && (
                    <div className="swipe-progress" aria-hidden="true">
                      {slides.map((_, sIdx) => (
                        <span
                          key={sIdx}
                          className={`swipe-progress-seg ${sIdx <= slideIdx ? 'filled' : ''}`}
                        />
                      ))}
                    </div>
                  )}

                  {isTop && slides.length > 1 && !exiting && slideIdx > 0 && (
                    <button
                      type="button"
                      className="swipe-slide-arrow swipe-slide-arrow--prev"
                      data-no-drag
                      aria-label="Previous slide"
                      onClick={(e) => {
                        e.stopPropagation();
                        goToSlide(slideIdx - 1);
                      }}
                    >
                      <ChevronLeft size={16} />
                    </button>
                  )}

                  {isTop && slides.length > 1 && !exiting && slideIdx < slides.length - 1 && (
                    <button
                      type="button"
                      className="swipe-slide-arrow swipe-slide-arrow--next"
                      data-no-drag
                      aria-label="Next slide"
                      onClick={(e) => {
                        e.stopPropagation();
                        goToSlide(slideIdx + 1);
                      }}
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}

                  {isTop && slides.length > 1 && (
                    <span className="sr-only" aria-live="polite" aria-atomic="true">
                      Slide {slideIdx + 1} of {slides.length}
                    </span>
                  )}

                  <span
                    className={`swipe-pill ${isTop && showRerank ? 'swipe-pill--flash' : ''}`}
                    aria-live={isTop ? 'polite' : undefined}
                  >
                    {isTop && showRerank ? 'Re-ranked from your swipes' : reason ?? item.topic}
                  </span>

                  {slideIdx === 0 && (
                    <div className="swipe-caption">
                      <span className="swipe-caption-by">
                        {showAvatar && item.orgAvatar ? (
                          <img
                            src={item.orgAvatar}
                            alt=""
                            className="swipe-caption-avatar"
                            loading="lazy"
                            draggable={false}
                            onError={() => onBrokenImage(item.orgAvatar!)}
                          />
                        ) : (
                          <span className="swipe-caption-avatar" aria-hidden="true">
                            {getMonogram(creator)}
                          </span>
                        )}
                        <span>
                          {creator} · {formatRelativeAge(item.publishedDate)}
                        </span>
                      </span>
                      {isTop && (
                        <button
                          type="button"
                          className="swipe-caption-info"
                          onClick={() => onOpenDetails(item.arxivId)}
                          aria-label={`Details: ${item.title}`}
                          title="Details (O)"
                        >
                          <Info size={16} />
                        </button>
                      )}
                    </div>
                  )}

                  {isTop && (
                    <>
                      <span className="swipe-stamp swipe-stamp--save" aria-hidden="true">
                        Save
                      </span>
                      <span className="swipe-stamp swipe-stamp--pass" aria-hidden="true">
                        Pass
                      </span>
                      <span className="swipe-stamp swipe-stamp--must" aria-hidden="true">
                        Must read
                      </span>
                    </>
                  )}
                </div>
              </article>
            );
          })
          .reverse()}
      </div>

      <div className="swipe-actions" role="group" aria-label="Triage this paper">
        <button
          type="button"
          className="swipe-action swipe-action--ghost"
          onClick={onUndo}
          disabled={!canUndo || Boolean(exiting)}
          aria-label="Undo last swipe"
          title="Undo (Z)"
        >
          <Undo2 size={15} />
        </button>
        <button
          type="button"
          className="swipe-action swipe-action--pass"
          onClick={() => commit('pass')}
          aria-label="Pass on this paper"
          title="Pass (←)"
        >
          <X size={19} strokeWidth={2.3} />
        </button>
        <button
          type="button"
          className="swipe-action swipe-action--must"
          onClick={() => commit('must_read')}
          aria-label="Save as must read"
          title="Must read (↑)"
        >
          <Star size={16} strokeWidth={2.2} fill="currentColor" />
        </button>
        <button
          type="button"
          className="swipe-action swipe-action--save"
          onClick={() => commit('save')}
          aria-label="Save to library"
          title="Save (→)"
        >
          <Bookmark size={17} strokeWidth={2.2} fill="currentColor" />
        </button>
        {onShare && top ? (
          <button
            type="button"
            className="swipe-action swipe-action--ghost"
            onClick={() => onShare(top, activeSlide, topSlides.length)}
            disabled={Boolean(exiting)}
            aria-label={`Share ${top.title}`}
            title="Share post (Shift+S)"
          >
            <Share2 size={15} />
          </button>
        ) : (
          <span className="swipe-action swipe-action--spacer" aria-hidden="true" />
        )}
      </div>

      {showHint && (
        <div className="swipe-hint" role="note">
          <span>Tap the sides for slides · Drag left to pass, right to save</span>
          <button
            type="button"
            className="swipe-hint-close"
            onClick={onDismissHint}
            aria-label="Dismiss hint"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
