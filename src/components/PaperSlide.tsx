import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Pause, Play, Volume2, VolumeX, ZoomIn } from 'lucide-react';
import type { CarouselSlide, CoverMotif, PaperBriefing } from '../services/deckBuilder';
import { DeckCoverArt } from './DeckCoverArt';
import { DeckResultsTable } from './DeckResultsTable';
import { EquationMath } from './EquationMath';

interface CarouselVideoProps {
  src: string;
  label: string;
  posterUrl?: string;
  isActiveSlide?: boolean;
  variant?: 'slide' | 'drawer';
}

export function CarouselVideo({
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

  const isDrawer = variant === 'drawer';
  const shouldMountVideo = isDrawer || isActiveSlide;

  useEffect(() => {
    if (!shouldMountVideo) {
      setInView(false);
      setPlaying(false);
      return;
    }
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
  }, [shouldMountVideo]);

  useEffect(() => {
    if (!shouldMountVideo) return;
    const el = videoRef.current;
    if (!el) return;
    if (inView && isActiveSlide) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [shouldMountVideo, inView, isActiveSlide]);

  // Explicitly release AVPlayer / CoreMedia buffers when the video unmounts on iOS WebKit.
  useEffect(() => {
    if (!shouldMountVideo) return;
    const el = videoRef.current;
    return () => {
      if (!el) return;
      el.pause();
      el.removeAttribute('src');
      el.load();
    };
  }, [shouldMountVideo, src]);

  const togglePlayback = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const effectiveSrc = !posterUrl && !src.includes('#') ? `${src}#t=0.1` : src;

  if (!shouldMountVideo) {
    return (
      <div className="post-video-stage">
        {posterUrl && (
          <img
            src={posterUrl}
            alt={label}
            loading="lazy"
            decoding="async"
            style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          />
        )}
        <span className="post-video-play-indicator" aria-hidden="true">
          <Play size={18} fill="currentColor" />
        </span>
        <span className="post-video-badge">{label}</span>
      </div>
    );
  }

  return (
    <div
      className={
        isDrawer
          ? 'exhibition-plate exhibition-plate--video'
          : 'post-video-stage'
      }
      onClick={
        isDrawer
          ? (e) => {
              e.stopPropagation();
              togglePlayback();
            }
          : undefined
      }
    >
      <video
        ref={videoRef}
        src={effectiveSrc}
        poster={posterUrl}
        muted={muted}
        loop
        playsInline
        preload="metadata"
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      {isDrawer && !playing && (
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
      {!isDrawer && (
        <button
          type="button"
          className="post-video-play-btn"
          onClick={(e) => {
            e.stopPropagation();
            togglePlayback();
          }}
          aria-label={playing ? 'Pause demo clip' : 'Play demo clip'}
        >
          {playing ? <Pause size={13} /> : <Play size={13} fill="currentColor" />}
        </button>
      )}
      <span className="post-video-badge">{label}</span>
    </div>
  );
}

export interface SlideSourceLink {
  label: string;
  displayUrl: string;
  href: string;
  onClick?: () => void;
}

export interface PaperSlideProps {
  slide: CarouselSlide;
  briefing: PaperBriefing;
  isActive: boolean;
  /** Whether a slide follows this one (shows the cover call to action). */
  hasNext: boolean;
  /** Label for the cover call to action; defaults to the slide's own swipe CTA. */
  coverCtaLabel?: string;
  onAdvance?: () => void;
  /** When set, figure slides are zoomable buttons; otherwise plain plates. */
  onZoomFigure?: (mediaUrl: string) => void;
  onBrokenImage: (mediaUrl: string) => void;
  /** Structured Paper / Code / HN links rendered in a calm card on outro slides. */
  sourceLinks?: SlideSourceLink[];
  /** Secondary compact actions rendered at the bottom of the outro slide. */
  outroActions?: ReactNode;
  /** Interactive deck outline pills rendered on the cover slide so readers see what's inside and can jump directly. */
  coverChapters?: Array<{ index: number; label: string }>;
  /** Jump directly to a slide index from cover chapter pills. */
  onSelectSlide?: (slideIndex: number) => void;
  /** Optional v2 editorial chrome metadata. */
  arxivId?: string;
  displayTitle?: string;
  authorLine?: string;
  /** 0-based position of this slide within the deck (for aligned "02 / 09" chrome). */
  slideIndex?: number;
  slideCount?: number;
  readTime?: string;
  coverMotif?: CoverMotif;
  /**
   * Render only an empty, same-size placeholder. The feed sets this for cards far
   * from the one being read, so it doesn't keep every card's figures, videos,
   * equations and cover art in memory at once (that crashed mobile Chrome).
   */
  dormant?: boolean;
  /**
   * In Cards (snap) mode, step down density (`data-fit="compact|tight|micro"`) if
   * the slide or its `.post-slide-body` still overflows, preventing clipping and
   * footer overlap without introducing inner vertical scrolling.
   */
  fitToCard?: boolean;
}

const CARD_FIT_LEVELS = ['', 'compact', 'tight', 'micro'] as const;

function getSlideDensityClass(slide: CarouselSlide): string {
  switch (slide.kind) {
    case 'compare': {
      const len =
        slide.heading.length +
        slide.before.label.length +
        slide.before.text.length +
        slide.after.label.length +
        slide.after.text.length +
        (slide.takeaway?.length ?? 0);
      if (len > 600) return ' post-slide--very-dense';
      if (len > 490) return ' post-slide--dense';
      return '';
    }
    case 'steps': {
      const len =
        slide.heading.length +
        slide.steps.reduce((acc, st) => acc + st.title.length + st.text.length, 0);
      if (slide.steps.length >= 4 && len > 600) return ' post-slide--very-dense';
      if (slide.steps.length >= 4 || len > 500) return ' post-slide--dense';
      return '';
    }
    case 'bullets': {
      const len =
        slide.heading.length +
        (slide.overview?.length ?? 0) +
        slide.bullets.reduce((acc, b) => acc + b.lead.length + b.text.length, 0);
      if (slide.bullets.length >= 4 && len > 580) return ' post-slide--very-dense';
      if (slide.bullets.length >= 4 || len > 480) return ' post-slide--dense';
      // Few short bullets: rows stretched to fill a tall card leave big empty bands.
      if (slide.bullets.length <= 3 && len < 360) return ' post-slide--sparse';
      return '';
    }
    case 'results': {
      const footLen = (slide.footnote?.length ?? 0) + (slide.source?.length ?? 0);
      if (slide.rows.length >= 6 || (slide.rows.length >= 5 && footLen > 160)) {
        return ' post-slide--very-dense';
      }
      if (slide.rows.length >= 5 || footLen > 150) return ' post-slide--dense';
      return '';
    }
    case 'catch': {
      const len =
        slide.heading.length +
        slide.limitations.reduce((acc, lim) => acc + lim.lead.length + lim.text.length, 0) +
        (slide.bestUsedWhen?.length ?? slide.whyItMatters?.length ?? 0);
      if (slide.limitations.length >= 3 && len > 600) return ' post-slide--very-dense';
      if (slide.limitations.length >= 3 && len > 480) return ' post-slide--dense';
      return '';
    }
    case 'equation': {
      const len =
        slide.heading.length +
        slide.meaning.length +
        slide.symbols.reduce((acc, s) => acc + s.text.length, 0);
      if (slide.symbols.length >= 5 || len > 580) return ' post-slide--very-dense';
      if (slide.symbols.length >= 4 || len > 460) return ' post-slide--dense';
      return '';
    }
    case 'outro': {
      const ptsLen = (slide.points ?? []).reduce((acc, p) => acc + p.length, 0);
      const limLen = slide.limitations.reduce((acc, l) => acc + l.lead.length + l.text.length, 0);
      const total = (slide.heading?.length ?? 0) + Math.max(ptsLen, limLen);
      if (total > 560) return ' post-slide--very-dense';
      if (total > 440) return ' post-slide--dense';
      return '';
    }
    default:
      return '';
  }
}

function formatBestUsedText(raw: string): string {
  const stripped = raw.replace(/^Best used when\s*/i, '').trim();
  if (!stripped) return raw.trim();
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

function formatSlideCounter(slideIndex?: number, totalSlides?: number): string {
  if (typeof slideIndex !== 'number' || !totalSlides || totalSlides <= 1) return '';
  const cur = String(slideIndex + 1).padStart(2, '0');
  const tot = String(totalSlides).padStart(2, '0');
  return `${cur} / ${tot}`;
}

/** One slide of a paper's editorial deck, shared by the scroll feed and the swipe stack. */
export function PaperSlide({
  slide,
  briefing,
  isActive,
  hasNext,
  coverCtaLabel,
  onAdvance,
  onZoomFigure,
  onBrokenImage,
  sourceLinks,
  outroActions,
  coverChapters,
  onSelectSlide,
  arxivId,
  displayTitle,
  authorLine,
  slideIndex,
  slideCount,
  readTime,
  coverMotif = 'orbit',
  dormant = false,
  fitToCard = false,
}: PaperSlideProps) {
  const slideRef = useRef<HTMLDivElement | null>(null);
  const sourceLinkCount = sourceLinks?.length ?? 0;
  const coverChapterCount = coverChapters?.length ?? 0;
  const hasSelectSlide = Boolean(onSelectSlide);
  const builderCode = briefing.builder.code;
  const builderCatch = briefing.builder.catch;

  useLayoutEffect(() => {
    const el = slideRef.current;
    if (!el) return;
    const isVideoSlide = slide.kind === 'visual' && slide.mediaKind === 'video';
    if (!fitToCard || dormant || isVideoSlide) {
      delete el.dataset.fit;
      return;
    }

    let cancelled = false;
    /** Pixels of content that don't fit in the slide (or its body / cover column). */
    const overflowPx = () => {
      if (el.clientHeight <= 0) return 0;
      let over = el.scrollHeight - el.clientHeight;
      const body = el.querySelector<HTMLElement>('.post-slide-body, .post-cover-main');
      if (body && body.clientHeight > 0) {
        over = Math.max(over, body.scrollHeight - body.clientHeight);
      }
      return over;
    };

    const setLevel = (level: (typeof CARD_FIT_LEVELS)[number]) => {
      if (level) el.dataset.fit = level;
      else delete el.dataset.fit;
    };

    const applyFit = () => {
      if (cancelled) return;
      delete el.dataset.fit;
      if (el.clientHeight <= 0) return;
      let over = overflowPx();
      for (let i = 1; i < CARD_FIT_LEVELS.length && over > 2; i++) {
        setLevel(CARD_FIT_LEVELS[i]);
        const next = overflowPx();
        if (next >= over - 1) {
          // Shrinking didn't help, so the overflow isn't text needing room (e.g. a few
          // px of KaTeX strut depth). Keep the larger size instead of sliding to micro.
          setLevel(CARD_FIT_LEVELS[i - 1]);
          break;
        }
        over = next;
      }
    };

    applyFit();

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(applyFit);
    }

    const figureImg =
      slide.kind === 'visual' && slide.mediaKind === 'image'
        ? el.querySelector<HTMLImageElement>('.post-figure-plate img')
        : null;
    if (figureImg && !figureImg.complete) {
      figureImg.addEventListener('load', applyFit);
    }

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true;
        if (figureImg) figureImg.removeEventListener('load', applyFit);
        delete el.dataset.fit;
      };
    }

    let lastH = el.clientHeight;
    let lastW = el.clientWidth;
    const ro = new ResizeObserver(() => {
      const h = el.clientHeight;
      const w = el.clientWidth;
      if (Math.abs(h - lastH) > 2 || Math.abs(w - lastW) > 2) {
        lastH = h;
        lastW = w;
        applyFit();
      }
    });
    ro.observe(el);
    return () => {
      cancelled = true;
      if (figureImg) figureImg.removeEventListener('load', applyFit);
      ro.disconnect();
      delete el.dataset.fit;
    };
  }, [
    fitToCard,
    dormant,
    slide,
    sourceLinkCount,
    coverChapterCount,
    hasSelectSlide,
    builderCode,
    builderCatch,
  ]);

  if (dormant) {
    return <div className="post-slide post-slide--dormant" aria-hidden="true" />;
  }

  const titleText = displayTitle || briefing.paperTitle || briefing.shortTitle;
  const totalSlides = slideCount ?? briefing.slideCount;
  const readLabel = readTime || briefing.readTime;
  const isSyntheticId = !arxivId || /^(?:hn:|blog-|doi:|custom:)/i.test(arxivId);
  const folioLabel = isSyntheticId ? briefing.sourceTag || '' : `arXiv:${arxivId}`;
  const activeClass = isActive ? ' post-slide--active' : '';
  const densityClass = getSlideDensityClass(slide);
  const counterLabel = formatSlideCounter(slideIndex, totalSlides);
  const fitRef = slideRef;

  const renderMetaBar = (tag?: string, extra?: ReactNode) => {
    if (!tag && !counterLabel && !extra) return null;
    return (
      <div className="post-slide-meta-bar">
        <div className="post-slide-meta-left">
          {tag && <span className="post-slide-tag">{tag}</span>}
          {extra}
        </div>
        {counterLabel && (
          <span className="post-slide-num-counter" aria-live={isActive ? 'polite' : undefined}>
            {counterLabel}
          </span>
        )}
      </div>
    );
  };

  if (slide.kind === 'cover') {
    const contextRows: Array<{ label: string; value: string }> = [];
    if (fitToCard) {
      const codeVal = briefing.builder.code?.trim();
      if (codeVal && !/^article\s*\/\s*blog$/i.test(codeVal)) {
        const isRepoLink = /^open on github/i.test(codeVal);
        if (!briefing.isTech || isRepoLink) {
          contextRows.push({ label: 'Code', value: codeVal });
        } else if (!/^external announcement$/i.test(codeVal)) {
          contextRows.push({ label: 'Source', value: codeVal });
        }
      }
      const catchVal = briefing.builder.catch?.trim();
      if (
        catchVal &&
        !/^(?:check paper|see paper|none noted)/i.test(catchVal) &&
        catchVal.toLowerCase() !== (slide.overview ?? '').trim().toLowerCase()
      ) {
        contextRows.push({ label: 'Catch', value: catchVal });
      }
      if (contextRows.length === 0 && briefing.glanceBullets.length > 0) {
        const first = briefing.glanceBullets[0];
        contextRows.push({
          label: 'Key',
          value: first.lead ? `${first.lead}: ${first.text}` : first.text,
        });
      }
    }
    const maxChapters = 5;
    const visibleChapters = coverChapters ? coverChapters.slice(0, maxChapters) : [];
    const extraChaptersCount = coverChapters ? Math.max(0, coverChapters.length - maxChapters) : 0;
    const nextExtraChapter =
      coverChapters && extraChaptersCount > 0 ? coverChapters[maxChapters] : undefined;

    return (
      <div ref={fitRef} className={`post-slide post-slide--cover${activeClass}`}>
        <DeckCoverArt
          motif={coverMotif}
          seedKey={`${arxivId ?? briefing.shortTitle}-cover`}
        />

        {renderMetaBar(
          slide.tag,
          slide.paperKind === 'vision' ? (
            <span className="post-cover-kind-pill">Position / Vision</span>
          ) : null,
        )}

        <div className="post-cover-main">
          <h2 className="post-cover-headline">{slide.heading}</h2>

          {slide.metric ? (
            <>
              <div className="post-cover-metric">
                <strong className="post-cover-metric-val">{slide.metric.value}</strong>
                <div className="post-cover-metric-meta">
                  <span className="post-cover-metric-label">{slide.metric.label}</span>
                  {slide.metric.baseline && (
                    <span className="post-cover-metric-baseline">
                      {slide.metric.baseline}
                    </span>
                  )}
                </div>
              </div>
              {slide.overview && (
                <p className="post-cover-subgist">{slide.overview}</p>
              )}
            </>
          ) : (
            <p className="post-cover-gist">{slide.overview || briefing.gist}</p>
          )}

          {contextRows.length > 0 && (
            <div className="post-cover-context">
              {contextRows.map((row) => (
                <div key={row.label} className="post-cover-context-row">
                  <span className="post-cover-context-label">{row.label}</span>
                  <span className="post-cover-context-val">{row.value}</span>
                </div>
              ))}
            </div>
          )}

          {visibleChapters.length > 0 && onSelectSlide && (
            <div
              className="post-cover-chapters"
              data-no-drag
              onClick={(e) => e.stopPropagation()}
            >
              <span className="post-cover-chapters-label">
                Inside this deck · tap a slide
              </span>
              <div className="post-cover-chapters-list">
                {visibleChapters.map((ch) => (
                  <button
                    key={ch.index}
                    type="button"
                    className="post-cover-chapter-chip"
                    aria-label={`Jump to slide ${ch.index + 1}: ${ch.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSlide(ch.index);
                    }}
                  >
                    <span className="post-cover-chapter-num" aria-hidden="true">
                      {String(ch.index + 1).padStart(2, '0')}
                    </span>
                    <span>{ch.label}</span>
                  </button>
                ))}
                {nextExtraChapter && (
                  <button
                    type="button"
                    className="post-cover-chapter-chip post-cover-chapter-chip--more"
                    aria-label={`Jump to slide ${nextExtraChapter.index + 1}: ${nextExtraChapter.label} (${extraChaptersCount} more slides)`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSlide(nextExtraChapter.index);
                    }}
                  >
                    +{extraChaptersCount} more
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="post-cover-bottom">
          <div className="post-cover-paper-meta">
            <p className="post-cover-paper-title">{titleText}</p>
            <p className="post-cover-paper-byline">
              {authorLine ? `${authorLine} · ` : ''}
              {totalSlides} slides · {readLabel}
            </p>
          </div>
          <div className="post-cover-folio">
            <span>{folioLabel ? `Quanta Feed · ${folioLabel}` : 'Quanta Feed'}</span>
            {hasNext && onAdvance && (
              <button
                type="button"
                className="post-cover-cta"
                onClick={(e) => {
                  e.stopPropagation();
                  onAdvance();
                }}
              >
                <span>{coverCtaLabel ?? slide.swipeCta}</span>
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
      <div ref={fitRef} className={`post-slide post-slide--compare${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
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
        </div>
        {slide.takeaway && (
          <div className="post-compare-takeaway">
            <span className="post-compare-takeaway-label">Takeaway</span>
            <p className="post-compare-takeaway-text">{slide.takeaway}</p>
          </div>
        )}
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'steps') {
    return (
      <div ref={fitRef} className={`post-slide post-slide--steps${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <ol className="post-steps-list">
            {slide.steps.map((st, stIdx) => (
              <li key={stIdx} className="post-step-item">
                <span className="post-step-num" aria-hidden="true">
                  {String(stIdx + 1).padStart(2, '0')}
                </span>
                <div className="post-step-body">
                  <strong className="post-step-title">{st.title}</strong>
                  <p className="post-step-text">{st.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'results') {
    return (
      <div ref={fitRef} className={`post-slide post-slide--results${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <DeckResultsTable
            columns={slide.columns}
            rows={slide.rows}
            footnote={slide.footnote}
            source={slide.source}
            variant="slide"
          />
        </div>
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'equation') {
    return (
      <div ref={fitRef} className={`post-slide post-slide--equation${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <div className="post-eq-box">
            <EquationMath latex={slide.latex} displayMode className="post-eq-formula" />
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
        </div>
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'bullets') {
    const showTag =
      slide.tag && slide.tag.trim().toLowerCase() !== slide.heading.trim().toLowerCase()
        ? slide.tag
        : 'Key Points';
    return (
      <div ref={fitRef} className={`post-slide post-slide--bullets${activeClass}${densityClass}`}>
        {renderMetaBar(showTag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
            {slide.overview && <p className="post-slide-overview">{slide.overview}</p>}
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
        </div>
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'visual') {
    if (slide.mediaKind === 'video') {
      return (
        <div className="post-slide post-slide--video">
          {counterLabel && (
            <span className="post-video-counter" aria-live={isActive ? 'polite' : undefined}>
              {counterLabel}
            </span>
          )}
          <div className="post-video-media-wrap">
            <CarouselVideo
              src={slide.mediaUrl}
              posterUrl={slide.posterUrl}
              label={slide.tag}
              isActiveSlide={isActive}
              variant="slide"
            />
          </div>
          <div className="post-video-caption-bar">
            <strong className="post-video-heading">{slide.heading}</strong>
            <p className="post-video-caption">{slide.lookAt || slide.caption}</p>
          </div>
        </div>
      );
    }

    const hasLookAt = Boolean(slide.lookAt?.trim());
    const hasDistinctCaption = Boolean(
      slide.caption?.trim() &&
        slide.caption.trim().toLowerCase() !== (slide.lookAt ?? '').trim().toLowerCase(),
    );

    const plateContent = (
      <>
        <img
          src={slide.mediaUrl}
          alt={slide.caption || slide.heading}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => onBrokenImage(slide.mediaUrl)}
        />
        {onZoomFigure && (
          <button
            type="button"
            className="post-figure-zoom-badge"
            onClick={(e) => {
              e.stopPropagation();
              onZoomFigure(slide.mediaUrl);
            }}
            aria-label={`Zoom figure: ${slide.heading}`}
          >
            <ZoomIn size={13} aria-hidden="true" />
            <span aria-hidden="true">Zoom</span>
          </button>
        )}
      </>
    );

    return (
      <div ref={fitRef} className={`post-slide post-slide--figure${activeClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-head">
          <h3 className="post-slide-heading post-slide-heading--sm">{slide.heading}</h3>
        </div>
        {/* Taps on the plate go through the card's tap zones (left = back, rest = zoom),
            so the figure no longer swallows "previous slide" taps. */}
        <div
          className="post-figure-plate"
          data-zoom-figure={onZoomFigure ? slide.mediaUrl : undefined}
        >
          {plateContent}
        </div>
        <div className="post-figure-notes">
          {hasLookAt ? (
            <div className="post-figure-callout">
              <span className="post-figure-callout-label">What to look for</span>
              <p className="post-figure-lookat">{slide.lookAt}</p>
            </div>
          ) : (
            slide.caption && <p className="post-figure-lookat">{slide.caption}</p>
          )}
          {hasLookAt && hasDistinctCaption && (
            <p className="post-figure-caption">{slide.caption}</p>
          )}
        </div>
      </div>
    );
  }

  if (slide.kind === 'catch') {
    return (
      <div ref={fitRef} className={`post-slide post-slide--catch${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <ul className="post-catch-list">
            {slide.limitations.map((lim, lIdx) => (
              <li key={lIdx} className="post-catch-item">
                <span className="post-catch-num" aria-hidden="true">
                  {String(lIdx + 1).padStart(2, '0')}
                </span>
                <div className="post-catch-body">
                  <strong className="post-catch-lead">{lim.lead}</strong>
                  <p className="post-catch-text">{lim.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        {slide.bestUsedWhen ? (
          <div className="post-best-used">
            <span className="post-best-used-label">Best used when</span>
            <p className="post-best-used-text">
              {formatBestUsedText(slide.bestUsedWhen)}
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
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  // Outro slide: v2 clean "Takeaways" (numbered points + structured links card) OR v1 fallback
  if (slide.points && slide.points.length > 0) {
    return (
      <div ref={fitRef} className={`post-slide post-slide--outro-v2${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag || 'Takeaways')}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading || 'Why it matters'}</h3>
          </div>
          <ol className="post-outro-points">
            {slide.points.map((pt, pIdx) => (
              <li key={pIdx} className="post-outro-point">
                <span className="post-outro-num" aria-hidden="true">
                  {String(pIdx + 1).padStart(2, '0')}
                </span>
                <span className="post-outro-point-text">{pt}</span>
              </li>
            ))}
          </ol>
        </div>
        {(sourceLinks?.length || outroActions) && (
          <div className="post-outro-footer">
            {sourceLinks && sourceLinks.length > 0 && (
              <div className="post-outro-links-card" onClick={(e) => e.stopPropagation()}>
                {sourceLinks.map((lnk) => (
                  <div key={lnk.label} className="post-outro-link-row">
                    <span className="post-outro-link-label">{lnk.label}</span>
                    <a
                      href={lnk.href}
                      target="_blank"
                      rel="noreferrer"
                      className="post-outro-link-url"
                      onClick={lnk.onClick}
                    >
                      {lnk.displayUrl}
                    </a>
                  </div>
                ))}
              </div>
            )}
            {outroActions && (
              <div className="post-outro-pills" onClick={(e) => e.stopPropagation()}>
                {outroActions}
              </div>
            )}
          </div>
        )}
        {folioLabel && (
          <span className="post-slide-folio">
            Quanta Feed · {folioLabel}
          </span>
        )}
      </div>
    );
  }

  // v1 outro fallback — always renders whyItMatters even when limitations exist
  return (
    <div ref={fitRef} className={`post-slide post-slide--catch${activeClass}${densityClass}`}>
      {renderMetaBar(slide.tag || 'The Catch')}
      <div className="post-slide-body">
        <div className="post-slide-head">
          <h3 className="post-slide-heading">{slide.heading || 'Before you adopt it'}</h3>
        </div>

        <ul className="post-catch-list">
          {slide.limitations.length > 0 ? (
            slide.limitations.slice(0, 3).map((lim, lIdx) => (
              <li key={lIdx} className="post-catch-item">
                <span className="post-catch-num" aria-hidden="true">
                  {String(lIdx + 1).padStart(2, '0')}
                </span>
                <div className="post-catch-body">
                  <strong className="post-catch-lead">{lim.lead}</strong>
                  <p className="post-catch-text">{lim.text}</p>
                </div>
              </li>
            ))
          ) : (
            <li className="post-catch-item">
              <span className="post-catch-num" aria-hidden="true">01</span>
              <div className="post-catch-body">
                <strong className="post-catch-lead">Primary catch</strong>
                <p className="post-catch-text">{slide.catchText}</p>
              </div>
            </li>
          )}
        </ul>
      </div>

      <div className="post-outro-footer">
        {slide.whyItMatters && (
          <div className="post-best-used">
            <span className="post-best-used-label">Why it matters</span>
            <p className="post-best-used-text">{slide.whyItMatters}</p>
          </div>
        )}

        {sourceLinks && sourceLinks.length > 0 && (
          <div className="post-outro-links-card" onClick={(e) => e.stopPropagation()}>
            {sourceLinks.map((lnk) => (
              <div key={lnk.label} className="post-outro-link-row">
                <span className="post-outro-link-label">{lnk.label}</span>
                <a
                  href={lnk.href}
                  target="_blank"
                  rel="noreferrer"
                  className="post-outro-link-url"
                  onClick={lnk.onClick}
                >
                  {lnk.displayUrl}
                </a>
              </div>
            ))}
          </div>
        )}

        {outroActions && (
          <div
            className="post-outro-pills"
            onClick={(e) => e.stopPropagation()}
          >
            {outroActions}
          </div>
        )}
      </div>

      {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
    </div>
  );
}
