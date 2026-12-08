import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  /** Buttons and links rendered at the bottom of the outro slide. */
  outroActions?: ReactNode;
  /** Optional v2 editorial chrome metadata. */
  arxivId?: string;
  displayTitle?: string;
  authorLine?: string;
  slideCount?: number;
  readTime?: string;
  coverMotif?: CoverMotif;
  /**
   * Render only an empty, same-size placeholder. The feed sets this for cards far
   * from the one being read, so it doesn't keep every card's figures, videos,
   * equations and cover art in memory at once (that crashed mobile Chrome).
   */
  dormant?: boolean;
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
  outroActions,
  arxivId,
  displayTitle,
  authorLine,
  slideCount,
  readTime,
  coverMotif = 'orbit',
  dormant = false,
}: PaperSlideProps) {
  if (dormant) {
    return <div className="post-slide post-slide--dormant" aria-hidden="true" />;
  }

  const titleText = displayTitle || briefing.paperTitle || briefing.shortTitle;
  const totalSlides = slideCount ?? briefing.slideCount;
  const readLabel = readTime || briefing.readTime;
  const isSyntheticId = !arxivId || /^(?:hn:|blog-|doi:|custom:)/i.test(arxivId);
  const folioLabel = isSyntheticId ? briefing.sourceTag || '' : `arXiv:${arxivId}`;
  const activeClass = isActive ? ' post-slide--active' : '';

  if (slide.kind === 'cover') {
    return (
      <div className="post-slide post-slide--cover">
        <DeckCoverArt
          motif={coverMotif}
          seedKey={`${arxivId ?? briefing.shortTitle}-cover`}
        />

        <div className="post-cover-top">
          {slide.tag && <span className="post-cover-kicker">{slide.tag}</span>}
          {slide.paperKind === 'vision' && (
            <span className="post-cover-kind-pill">Position / Vision</span>
          )}
        </div>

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
        </div>

        <div className="post-cover-bottom">
          <div className="post-cover-paper-meta">
            <p className="post-cover-paper-title">{titleText}</p>
            <p className="post-cover-paper-byline">
              {authorLine ? `${authorLine} · ` : ''}
              {totalSlides} slides, {readLabel}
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
      <div className={`post-slide post-slide--compare${activeClass}`}>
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
        {slide.takeaway && <p className="post-compare-takeaway">{slide.takeaway}</p>}
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'steps') {
    return (
      <div className={`post-slide post-slide--steps${activeClass}`}>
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
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'results') {
    return (
      <div className={`post-slide post-slide--results${activeClass}`}>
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
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'equation') {
    return (
      <div className={`post-slide post-slide--equation${activeClass}`}>
        <div className="post-slide-head post-slide-head--dark">
          <span className="post-slide-kicker">{slide.tag}</span>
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
        {folioLabel && (
          <span className="post-slide-folio post-slide-folio--dark">{folioLabel}</span>
        )}
      </div>
    );
  }

  if (slide.kind === 'bullets') {
    return (
      <div className={`post-slide post-slide--bullets${activeClass}`}>
        <div className="post-slide-head">
          {slide.tag && slide.tag.trim().toLowerCase() !== slide.heading.trim().toLowerCase() && (
            <span className="post-slide-kicker">{slide.tag}</span>
          )}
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
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  if (slide.kind === 'visual') {
    if (slide.mediaKind === 'video') {
      return (
        <div className="post-slide post-slide--video">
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
          <span className="post-figure-zoom-badge" aria-hidden="true">
            <ZoomIn size={14} />
          </span>
        )}
      </>
    );

    return (
      <div className="post-slide post-slide--figure">
        <div className="post-slide-head">
          <span className="post-slide-kicker">{slide.tag}</span>
          <h3 className="post-slide-heading post-slide-heading--sm">{slide.heading}</h3>
        </div>
        {onZoomFigure ? (
          <button
            type="button"
            className="post-figure-plate"
            onClick={(e) => {
              e.stopPropagation();
              onZoomFigure(slide.mediaUrl);
            }}
            aria-label={`Zoom figure: ${slide.heading}`}
          >
            {plateContent}
          </button>
        ) : (
          <div className="post-figure-plate">{plateContent}</div>
        )}
        <p className="post-figure-lookat">{slide.lookAt || slide.caption}</p>
      </div>
    );
  }

  if (slide.kind === 'catch') {
    return (
      <div className={`post-slide post-slide--catch${activeClass}`}>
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
        {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
      </div>
    );
  }

  // Outro slide: v2 dark "Why it matters" takeaways OR v1 combined catch + whyItMatters
  if (slide.points && slide.points.length > 0) {
    return (
      <div className={`post-slide post-slide--outro-v2${activeClass}`}>
        <div className="post-slide-head post-slide-head--dark">
          <span className="post-slide-kicker">{slide.tag || 'Takeaways'}</span>
          <h3 className="post-slide-heading">{slide.heading || 'Why it matters'}</h3>
        </div>
        <ul className="post-outro-points">
          {slide.points.map((pt, pIdx) => (
            <li key={pIdx} className="post-outro-point">
              <span className="post-outro-dash" aria-hidden="true">—</span>
              <span>{pt}</span>
            </li>
          ))}
        </ul>
        {outroActions && (
          <div className="post-outro-pills" onClick={(e) => e.stopPropagation()}>
            {outroActions}
          </div>
        )}
        {folioLabel && (
          <span className="post-slide-folio post-slide-folio--dark">
            Quanta Feed · {folioLabel}
          </span>
        )}
      </div>
    );
  }

  // v1 outro fallback — always renders whyItMatters even when limitations exist
  return (
    <div className={`post-slide post-slide--catch${activeClass}`}>
      <div className="post-slide-head">
        <span className="post-slide-kicker">{slide.tag || 'The Catch'}</span>
        <h3 className="post-slide-heading">{slide.heading || 'Before you adopt it'}</h3>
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

      {outroActions && (
        <div
          className="post-outro-pills post-outro-pills--light"
          onClick={(e) => e.stopPropagation()}
        >
          {outroActions}
        </div>
      )}

      {folioLabel && <span className="post-slide-folio">{folioLabel}</span>}
    </div>
  );
}
