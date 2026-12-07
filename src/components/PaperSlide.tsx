import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Volume2, VolumeX } from 'lucide-react';
import type { CarouselSlide, PaperBriefing } from '../services/deckBuilder';

interface CarouselVideoProps {
  src: string;
  label: string;
  isActiveSlide?: boolean;
  variant?: 'slide' | 'drawer';
}

export function CarouselVideo({
  src,
  label,
  isActiveSlide = true,
  variant = 'slide',
}: CarouselVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);
  const [inView, setInView] = useState(false);
  const [hasActivated, setHasActivated] = useState(isActiveSlide);

  useEffect(() => {
    if (isActiveSlide) {
      setHasActivated(true);
    }
  }, [isActiveSlide]);

  useEffect(() => {
    if (!hasActivated) return;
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

  return (
    <div
      className={
        variant === 'drawer'
          ? 'exhibition-plate exhibition-plate--video'
          : 'post-video-stage'
      }
    >
      {hasActivated && (
        <video
          ref={videoRef}
          src={src}
          muted={muted}
          loop
          playsInline
          preload="auto"
          aria-label={label}
        />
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
      <span className="post-video-badge">Demo</span>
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
}

/** One slide of a paper's poster deck, shared by the scroll feed and the swipe stack. */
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
}: PaperSlideProps) {
  if (slide.kind === 'cover') {
    return (
      <div className="post-slide post-slide--cover">
        <div className="post-cover-main">
          <h2 className="post-cover-headline">{slide.heading}</h2>
          {slide.metric ? (
            <div className="post-cover-metric">
              <strong className="post-cover-metric-val">{slide.metric.value}</strong>
              <span className="post-cover-metric-label">{slide.metric.label}</span>
            </div>
          ) : (
            <p className="post-cover-gist">{slide.overview || briefing.gist}</p>
          )}
          {slide.metric && slide.overview && (
            <p className="post-cover-overview">{slide.overview}</p>
          )}
        </div>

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
            <ChevronRight size={15} />
          </button>
        )}
      </div>
    );
  }

  if (slide.kind === 'compare') {
    return (
      <div className="post-slide post-slide--compare">
        <div className="post-slide-head">
          <span className="post-slide-kicker">{slide.tag}</span>
          <h3 className="post-bullets-heading">{slide.heading}</h3>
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
        {slide.takeaway && <p className="post-bullets-takeaway">{slide.takeaway}</p>}
      </div>
    );
  }

  if (slide.kind === 'bullets') {
    return (
      <div className="post-slide post-slide--bullets">
        <div className="post-slide-head">
          {slide.tag && slide.tag.trim().toLowerCase() !== slide.heading.trim().toLowerCase() && (
            <span className="post-slide-kicker">{slide.tag}</span>
          )}
          <h3 className="post-bullets-heading">{slide.heading}</h3>
          {slide.overview && <p className="post-slide-overview">{slide.overview}</p>}
        </div>
        <ul className="glance-bullets">
          {slide.bullets.map((b, bIdx) => (
            <li key={bIdx} className="glance-bullet-row">
              <span className="glance-bullet-num">
                {String(slide.startIndex + bIdx + 1).padStart(2, '0')}
              </span>
              <div className="glance-bullet-copy">
                <strong>{b.lead}</strong> <span>{b.text}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (slide.kind === 'visual') {
    if (slide.mediaKind === 'video') {
      return (
        <div className="post-slide post-slide--video">
          <CarouselVideo
            src={slide.mediaUrl}
            label={slide.tag}
            isActiveSlide={isActive}
            variant="slide"
          />
        </div>
      );
    }

    const figureBody = (
      <>
        <div className="post-figure-img-wrap">
          <img
            src={slide.mediaUrl}
            alt={slide.caption || slide.heading}
            loading="lazy"
            draggable={false}
            onError={() => onBrokenImage(slide.mediaUrl)}
          />
        </div>
        <span className="post-figure-caption">
          <strong>{slide.tag}:</strong> {slide.heading}
        </span>
      </>
    );

    if (!onZoomFigure) {
      return <div className="post-slide post-slide--figure post-slide--static">{figureBody}</div>;
    }

    return (
      <button
        type="button"
        className="post-slide post-slide--figure"
        onClick={(e) => {
          e.stopPropagation();
          onZoomFigure(slide.mediaUrl);
        }}
        aria-label={`Zoom figure: ${slide.heading}`}
      >
        {figureBody}
      </button>
    );
  }

  return (
    <div className="post-slide post-slide--outro">
      <div className="post-slide-head">
        <span className="post-slide-kicker">Catch &amp; Links</span>
        <h3 className="post-bullets-heading">Before you adopt it</h3>
      </div>

      <p className="post-outro-catch">
        <strong>Primary catch:</strong> {slide.catchText}
      </p>

      {slide.limitations.length > 0 && (
        <ul className="post-outro-limits">
          {slide.limitations.slice(0, 2).map((lim, lIdx) => (
            <li key={lIdx}>
              <strong>{lim.lead}:</strong> {lim.text}
            </li>
          ))}
        </ul>
      )}

      <div className="post-outro-meta">
        <span>
          <strong>Code:</strong> {slide.code}
        </span>
        <span>
          <strong>Scope:</strong> {slide.scope}
        </span>
      </div>

      {slide.whyItMatters && slide.limitations.length === 0 && (
        <p className="post-outro-why">{slide.whyItMatters}</p>
      )}

      {outroActions && (
        <div className="post-outro-actions" onClick={(e) => e.stopPropagation()}>
          {outroActions}
        </div>
      )}
    </div>
  );
}
