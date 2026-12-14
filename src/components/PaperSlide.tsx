import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play, Volume2, VolumeX, ZoomIn } from 'lucide-react';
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
  /** Whether a slide follows this one. */
  hasNext: boolean;
  /** Optional override CTA label (kept for backwards prop compatibility). */
  coverCtaLabel?: string;
  onAdvance?: () => void;
  /** When set, figure slides are zoomable buttons; otherwise plain plates. */
  onZoomFigure?: (mediaUrl: string) => void;
  onBrokenImage: (mediaUrl: string) => void;
  /** Structured Paper / Code / HN links rendered in a calm card on outro slides. */
  sourceLinks?: SlideSourceLink[];
  /** Secondary compact actions rendered at the bottom of the outro slide. */
  outroActions?: ReactNode;
  /** Kept for prop compatibility; Slide 1 stays clean without chapter pill clutter. */
  coverChapters?: Array<{ index: number; label: string }>;
  onSelectSlide?: (slideIndex: number) => void;
  /** Optional v2 editorial chrome metadata. */
  arxivId?: string;
  displayTitle?: string;
  authorLine?: string;
  /** 0-based position of this slide within the deck (for aligned "1/9" chrome). */
  slideIndex?: number;
  slideCount?: number;
  readTime?: string;
  coverMotif?: CoverMotif;
  /** Render only an empty, same-size placeholder for distant offscreen slides. */
  dormant?: boolean;
  /** Kept for compatibility; clean CSS container scaling replaces forced JS reflow loops. */
  fitToCard?: boolean;
  /** Compact thumbnail variant used inside the Explore 3x3 mosaic grid. */
  mini?: boolean;
}

function getSlideDensityClass(slide: CarouselSlide): string {
  switch (slide.kind) {
    case 'compare': {
      const len =
        slide.heading.length +
        (slide.setup?.length ?? 0) +
        slide.before.label.length +
        slide.before.text.length +
        slide.after.label.length +
        slide.after.text.length +
        (slide.takeaway?.length ?? 0);
      if (len > 700 || (Boolean(slide.setup?.trim()) && len > 620)) {
        return ' post-slide--very-dense';
      }
      if (len > 500 || slide.heading.length >= 56) return ' post-slide--dense';
      return '';
    }
    case 'steps': {
      const len =
        slide.heading.length +
        slide.steps.reduce((acc, st) => acc + st.title.length + st.text.length, 0);
      if (slide.steps.length >= 4 && len > 640) return ' post-slide--very-dense';
      if (slide.steps.length >= 4 || len > 500) return ' post-slide--dense';
      return '';
    }
    case 'bullets': {
      const len =
        slide.heading.length +
        (slide.overview?.length ?? 0) +
        slide.bullets.reduce((acc, b) => acc + b.lead.length + b.text.length, 0);
      if (slide.bullets.length >= 4 && len > 600) return ' post-slide--very-dense';
      if (slide.bullets.length >= 4 || len > 520) return ' post-slide--dense';
      if (slide.bullets.length <= 3 && len < 360) return ' post-slide--sparse';
      return '';
    }
    case 'results': {
      const subCount = slide.rows.filter((r) => Boolean(r.sublabel?.trim())).length;
      const badgeCount = slide.rows.filter((r) => Boolean(r.badge?.trim())).length;
      const hasTakeaway = Boolean(slide.takeaway?.trim());
      const footLen = (slide.takeaway?.length ?? slide.footnote?.length ?? 0) + (slide.source?.length ?? 0);
      const weight = slide.rows.length * 2 + subCount + badgeCount + (hasTakeaway ? 3 : 0);
      if (slide.rows.length >= 6 || weight >= 18 || (slide.rows.length >= 5 && footLen > 160)) {
        return ' post-slide--very-dense';
      }
      if (slide.rows.length >= 5 || weight >= 13 || footLen > 150) return ' post-slide--dense';
      return '';
    }
    case 'catch': {
      const len =
        slide.heading.length +
        slide.limitations.reduce((acc, lim) => acc + lim.lead.length + lim.text.length, 0) +
        (slide.bestUsedWhen?.length ?? slide.whyItMatters?.length ?? 0);
      if (slide.limitations.length >= 3 && len > 680) return ' post-slide--very-dense';
      if (slide.limitations.length >= 3 && len > 520) return ' post-slide--dense';
      return '';
    }
    case 'equation': {
      const len =
        slide.heading.length +
        slide.meaning.length +
        slide.symbols.reduce((acc, s) => acc + s.text.length, 0);
      if (slide.symbols.length >= 5 || len > 540) return ' post-slide--very-dense';
      if (slide.symbols.length >= 4 || len > 430) return ' post-slide--dense';
      return '';
    }
    case 'outro': {
      const ptsLen = (slide.points ?? []).reduce((acc, p) => acc + p.length, 0);
      const limLen = slide.limitations.reduce((acc, l) => acc + l.lead.length + l.text.length, 0);
      const total = (slide.heading?.length ?? 0) + Math.max(ptsLen, limLen);
      if (total > 520) return ' post-slide--very-dense';
      if (total > 410) return ' post-slide--dense';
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
  return `${slideIndex + 1}/${totalSlides}`;
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const BRIEFS_FIT_DOWN_TIERS = ['t1', 't2', 't3', 't4', 't5'] as const;
const BRIEFS_FIT_UP_TIERS = ['up1', 'up2', 'up3'] as const;

/** One slide of a paper's editorial deck, shared across Feed, Explore, Flow, and Swipe. */
export const PaperSlide = memo(function PaperSlide({
  slide,
  briefing,
  isActive,
  onZoomFigure,
  onBrokenImage,
  sourceLinks,
  outroActions,
  arxivId,
  displayTitle,
  authorLine,
  slideIndex,
  slideCount,
  readTime,
  coverMotif = 'orbit',
  dormant = false,
  mini = false,
}: PaperSlideProps) {
  const slideRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoFit =
    !dormant && !mini && slide.kind !== 'cover' && slide.kind !== 'visual';

  useIsomorphicLayoutEffect(() => {
    if (!shouldAutoFit) return;
    const el = slideRef.current;
    if (!el || !el.closest('.flow-card-shell')) return;

    let cancelled = false;
    let lastW = 0;
    let lastH = 0;

    const isOverflowing = (): boolean => {
      const body = el.querySelector<HTMLElement>('.post-slide-body');
      const resWrap = el.querySelector<HTMLElement>('.deck-results-wrap');
      if (body && body.scrollHeight - body.clientHeight > 2) return true;
      if (resWrap && resWrap.scrollHeight - resWrap.clientHeight > 2) return true;
      if (el.scrollHeight - el.clientHeight > 2) return true;
      if (el.scrollWidth - el.clientWidth > 2) return true;
      return false;
    };

    const getSparePx = (): number => {
      const body = el.querySelector<HTMLElement>('.post-slide-body');
      if (!body || body.clientHeight < 120) return 0;
      const first = body.firstElementChild as HTMLElement | null;
      const last = body.lastElementChild as HTMLElement | null;
      if (!first || !last) return 0;
      const used = last.getBoundingClientRect().bottom - first.getBoundingClientRect().top;
      return body.clientHeight - used;
    };

    const runFit = () => {
      if (cancelled) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w < 120 || h < 200) return;
      lastW = w;
      lastH = h;

      el.removeAttribute('data-briefs-fit');

      if (isOverflowing()) {
        for (const tier of BRIEFS_FIT_DOWN_TIERS) {
          el.setAttribute('data-briefs-fit', tier);
          if (!isOverflowing()) break;
        }
        return;
      }

      let applied = '';
      for (const tier of BRIEFS_FIT_UP_TIERS) {
        if (getSparePx() < 68) break;
        el.setAttribute('data-briefs-fit', tier);
        if (isOverflowing()) {
          if (applied) {
            el.setAttribute('data-briefs-fit', applied);
          } else {
            el.removeAttribute('data-briefs-fit');
          }
          break;
        }
        applied = tier;
      }
    };

    runFit();

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (Math.abs(el.clientWidth - lastW) > 2 || Math.abs(el.clientHeight - lastH) > 2) {
          runFit();
        }
      });
      observer.observe(el);
    }

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) runFit();
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [shouldAutoFit, slide]);

  if (dormant) {
    return <div className="post-slide post-slide--dormant" aria-hidden="true" />;
  }

  const titleText = displayTitle || briefing.paperTitle || briefing.shortTitle;
  const totalSlides = slideCount ?? briefing.slideCount;
  const readLabel = readTime || briefing.readTime;
  const isSyntheticId = !arxivId || /^(?:hn:|blog-|doi:|custom:)/i.test(arxivId);
  const folioLabel = isSyntheticId ? briefing.sourceTag || '' : `arXiv ${arxivId}`;
  const activeClass = isActive ? ' post-slide--active' : '';
  const miniClass = mini ? ' post-slide--mini' : '';
  const densityClass = getSlideDensityClass(slide);
  const counterLabel = formatSlideCounter(slideIndex, totalSlides);

  const renderMetaBar = (tag?: string, extra?: ReactNode, isCover = false) => {
    if (!tag && !counterLabel && !extra) return null;
    return (
      <div className="post-slide-meta-bar">
        <div className="post-slide-meta-left">
          {tag && (
            <span className={isCover ? 'post-cover-topic-pill' : 'post-slide-tag'}>
              {isCover && <span className="post-cover-topic-dot" aria-hidden="true" />}
              <span>{tag}</span>
            </span>
          )}
          {extra}
        </div>
        {counterLabel && (
          <span className="post-slide-num-counter" aria-live={isActive ? 'polite' : undefined}>
            {mini ? String(totalSlides) : counterLabel}
          </span>
        )}
      </div>
    );
  };

  const renderWatermarkFooter = () => (
    <footer className="post-slide-foot" aria-hidden="true">
      <span className="post-slide-brand">Quanta Feed</span>
      {folioLabel && <span className="post-slide-ref">{folioLabel}</span>}
    </footer>
  );

  if (slide.kind === 'cover') {
    const metricNote = slide.metric
      ? [slide.metric.label, slide.metric.baseline].filter(Boolean).join(' · ')
      : '';

    return (
      <div className={`post-slide post-slide--cover post-slide--deep${activeClass}${miniClass}`}>
        <DeckCoverArt
          motif={coverMotif}
          seedKey={`${arxivId ?? briefing.shortTitle}-cover`}
        />

        {renderMetaBar(
          slide.tag,
          !mini && slide.paperKind === 'vision' ? (
            <span className="post-cover-kind-pill">Vision</span>
          ) : null,
          true,
        )}

        <div className="post-cover-main">
          <h2 className="post-cover-headline">{slide.heading}</h2>

          {slide.metric ? (
            <div className="post-cover-metric">
              <strong className="post-cover-metric-val">{slide.metric.value}</strong>
              {metricNote && <p className="post-cover-metric-note">{metricNote}</p>}
            </div>
          ) : (
            !mini && (
              <p className="post-cover-gist">{slide.overview || briefing.gist}</p>
            )
          )}
        </div>

        <div className="post-cover-bottom">
          <div className="post-cover-paper-meta">
            <p className="post-cover-paper-title">{titleText}</p>
            <div className="post-cover-byline-row">
              <span className="post-cover-paper-byline">{authorLine || briefing.sourceTag}</span>
              <span className="post-cover-paper-read">
                {totalSlides} slides, {readLabel}
              </span>
            </div>
          </div>
          {renderWatermarkFooter()}
        </div>
      </div>
    );
  }

  if (slide.kind === 'compare') {
    return (
      <div ref={slideRef} className={`post-slide post-slide--compare post-slide--paper${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
            {slide.setup && <p className="post-compare-setup">{slide.setup}</p>}
          </div>
          <div className="post-compare-rows">
            <div className="post-compare-row post-compare-row--before">
              <span className="post-compare-label">{slide.before.label}</span>
              <p className="post-compare-text">{slide.before.text}</p>
            </div>
            <div className="post-compare-bridge" aria-hidden="true">
              <span className="post-compare-bridge-node">↓</span>
            </div>
            <div className="post-compare-row post-compare-row--after">
              <span className="post-compare-label">{slide.after.label}</span>
              <p className="post-compare-text">{slide.after.text}</p>
            </div>
          </div>
          {slide.takeaway && (
            <div className="post-compare-takeaway">
              <span className="post-compare-takeaway-label">
                {slide.takeawayLabel?.trim() || 'Mental Model'}
              </span>
              <p className="post-compare-takeaway-text">{slide.takeaway}</p>
            </div>
          )}
        </div>
        {renderWatermarkFooter()}
      </div>
    );
  }

  if (slide.kind === 'steps') {
    return (
      <div ref={slideRef} className={`post-slide post-slide--steps post-slide--paper${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <ol className="post-steps-list post-steps-list--flow">
            {slide.steps.map((st, stIdx) => {
              const isLast = stIdx === slide.steps.length - 1;
              return (
                <li key={stIdx} className="post-step-item post-step-item--flow">
                  <div className="post-step-track" aria-hidden="true">
                    <span className="post-step-num post-step-num--node">
                      {stIdx + 1}
                    </span>
                    {!isLast && <span className="post-step-line" />}
                  </div>
                  <div className="post-step-body">
                    <strong className="post-step-title">{st.title}</strong>
                    <p className="post-step-text">{st.text}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        {renderWatermarkFooter()}
      </div>
    );
  }

  if (slide.kind === 'results') {
    return (
      <div ref={slideRef} className={`post-slide post-slide--results post-slide--paper${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <DeckResultsTable
            columns={slide.columns}
            rows={slide.rows}
            footnote={slide.footnote}
            takeawayLabel={slide.takeawayLabel}
            takeaway={slide.takeaway}
            source={slide.source}
            sourceUrl={slide.sourceUrl}
            differentSetup={slide.differentSetup}
            reportedBy={slide.reportedBy}
            variant="slide"
          />
        </div>
        {renderWatermarkFooter()}
      </div>
    );
  }

  if (slide.kind === 'equation') {
    return (
      <div ref={slideRef} className={`post-slide post-slide--equation post-slide--deep${activeClass}${densityClass}`}>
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
        {renderWatermarkFooter()}
      </div>
    );
  }

  if (slide.kind === 'bullets') {
    const showTag =
      slide.tag && slide.tag.trim().toLowerCase() !== slide.heading.trim().toLowerCase()
        ? slide.tag
        : 'Key Points';
    const hasStatTiles = slide.bullets.some((b) => Boolean(b.stat?.trim()));
    return (
      <div
        ref={slideRef}
        className={`post-slide post-slide--bullets post-slide--paper${
          hasStatTiles ? ' post-slide--stat-cards' : ''
        }${activeClass}${densityClass}`}
      >
        {renderMetaBar(showTag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
            {slide.overview && <p className="post-slide-overview">{slide.overview}</p>}
          </div>
          {hasStatTiles ? (
            <ul className="post-stat-cards-list">
              {slide.bullets.map((b, bIdx) => (
                <li key={bIdx} className="post-stat-card">
                  <span className="post-stat-tile" aria-hidden={!b.stat}>
                    {b.stat?.trim() || String(slide.startIndex + bIdx + 1).padStart(2, '0')}
                  </span>
                  <div className="post-stat-card-body">
                    <strong className="post-stat-card-lead">{b.lead}</strong>
                    <p className="post-stat-card-text">{b.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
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
          )}
        </div>
        {renderWatermarkFooter()}
      </div>
    );
  }

  if (slide.kind === 'visual') {
    if (slide.mediaKind === 'video') {
      return (
        <div className="post-slide post-slide--video post-slide--deep">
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
            <ZoomIn size={14} aria-hidden="true" />
          </button>
        )}
      </>
    );

    return (
      <div className={`post-slide post-slide--figure post-slide--paper${activeClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-head">
          <h3 className="post-slide-heading post-slide-heading--sm">{slide.heading}</h3>
        </div>
        <div
          className="post-figure-plate"
          data-zoom-figure={onZoomFigure ? slide.mediaUrl : undefined}
        >
          {plateContent}
        </div>
        <div className="post-figure-notes">
          <p className="post-figure-lookat">
            {hasLookAt ? slide.lookAt : slide.caption}
          </p>
        </div>
        {renderWatermarkFooter()}
      </div>
    );
  }

  if (slide.kind === 'catch') {
    return (
      <div ref={slideRef} className={`post-slide post-slide--catch post-slide--paper${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag)}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading}</h3>
          </div>
          <ul className="post-catch-list">
            {slide.limitations.map((lim, lIdx) => (
              <li key={lIdx} className="post-catch-item">
                <span className="post-catch-badge" aria-hidden="true">
                  !
                </span>
                <div className="post-catch-body">
                  <strong className="post-catch-lead">{lim.lead}</strong>
                  <p className="post-catch-text">{lim.text}</p>
                </div>
              </li>
            ))}
          </ul>
          {slide.bestUsedWhen ? (
            <div className="post-best-used post-best-used--highlight">
              <span className="post-best-used-label">Best used when</span>
              <p className="post-best-used-text">
                {formatBestUsedText(slide.bestUsedWhen)}
              </p>
            </div>
          ) : (
            slide.whyItMatters && (
              <div className="post-best-used post-best-used--highlight">
                <span className="post-best-used-label">Why it matters</span>
                <p className="post-best-used-text">{slide.whyItMatters}</p>
              </div>
            )
          )}
        </div>
        {renderWatermarkFooter()}
      </div>
    );
  }

  // Outro slide: v2 clean "Takeaways" on deep jewel ground
  if (slide.points && slide.points.length > 0) {
    return (
      <div ref={slideRef} className={`post-slide post-slide--outro-v2 post-slide--deep${activeClass}${densityClass}`}>
        {renderMetaBar(slide.tag || 'Takeaways')}
        <div className="post-slide-body">
          <div className="post-slide-head">
            <h3 className="post-slide-heading">{slide.heading || 'Why it matters'}</h3>
          </div>
          <ol className="post-outro-points">
            {slide.points.map((pt, pIdx) => (
              <li key={pIdx} className="post-outro-point">
                <span className="post-outro-dash" aria-hidden="true">—</span>
                <span className="post-outro-point-text">{pt}</span>
              </li>
            ))}
          </ol>
        </div>
        {(sourceLinks?.length || outroActions) && (
          <div className="post-outro-footer">
            {outroActions && (
              <div className="post-outro-pills" onClick={(e) => e.stopPropagation()}>
                {outroActions}
              </div>
            )}
            {sourceLinks && sourceLinks.length > 0 && (
              <div className="post-outro-links-inline" onClick={(e) => e.stopPropagation()}>
                {sourceLinks.map((lnk) => (
                  <a
                    key={lnk.label}
                    href={lnk.href}
                    target="_blank"
                    rel="noreferrer"
                    className="post-outro-link-chip"
                    onClick={lnk.onClick}
                  >
                    <span className="post-outro-link-chip-label">{lnk.label}</span>
                    <span className="post-outro-link-chip-url">{lnk.displayUrl}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
        {renderWatermarkFooter()}
      </div>
    );
  }

  // v1 outro fallback
  return (
    <div ref={slideRef} className={`post-slide post-slide--outro-v2 post-slide--deep${activeClass}${densityClass}`}>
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
        {outroActions && (
          <div className="post-outro-pills" onClick={(e) => e.stopPropagation()}>
            {outroActions}
          </div>
        )}
      </div>

      {renderWatermarkFooter()}
    </div>
  );
});
