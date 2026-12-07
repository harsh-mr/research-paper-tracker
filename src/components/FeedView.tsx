import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Flame,
  Heart,
  Pause,
  Play,
  RefreshCw,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  STATUS_LABELS,
  type Collection,
  type DeckSlide,
  type Paper,
  type ReadingStatus,
  type TrendingPaper,
} from '../types/paper';
import { generateBibtexKey, paperToBibtex } from '../services/bibtex';
import { buildFallbackDeck, getSlidePillLabel } from '../services/deckBuilder';
import type { AddPaperOptions } from '../state/useTrackerStore';

interface FeedViewProps {
  items: TrendingPaper[];
  loading: boolean;
  error: string;
  papers: Paper[];
  collections: Collection[];
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  searchQuery: string;
  focusedArxivId: string | null;
  isModalOpen: boolean;
  onSearchChange: (q: string) => void;
  onRefresh: () => void;
  onSaveItem: (item: TrendingPaper, options?: AddPaperOptions) => void;
  onToggleLike: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenRadar: () => void;
  onClearFocusedArxiv: () => void;
  onNotify: (message: string) => void;
}

type FeedMode = 'trending' | 'demos' | 'code' | 'latest';

const TOPICS = ['All', 'Agents', 'Video & 3D', 'LLMs', 'Vision', 'Systems', 'Robotics'];

function formatShortDate(dateStr: string): string {
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function getInitials(name: string): string {
  const parts = name.trim().split(/[\s-]+/).filter(Boolean);
  if (parts.length === 0) return 'AR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getSearchableDeckText(item: TrendingPaper): string {
  if (!item.deck) return '';
  const parts: string[] = [item.deck.gist];
  for (const s of item.deck.slides) {
    parts.push(s.heading);
    if (s.type === 'bullets') {
      for (const b of s.bullets) parts.push(`${b.lead} ${b.text}`);
    } else if (s.type === 'compare') {
      parts.push(s.before.text, s.after.text);
    } else if (s.type === 'catch') {
      parts.push(s.whyItMatters);
    }
  }
  return parts.join(' ').toLowerCase();
}

interface ReelCardProps {
  item: TrendingPaper;
  index: number;
  isActiveCard: boolean;
  isSaved: boolean;
  isLiked: boolean;
  onVisible: (arxivId: string) => void;
  onToggleLike: (arxivId: string) => void;
  onSave: (item: TrendingPaper) => void;
  onOpenDetails: (item: TrendingPaper) => void;
  onShare: (item: TrendingPaper) => void;
  onCopyBibtex: (item: TrendingPaper) => void;
  onFilterKeyword: (kw: string) => void;
  registerRef: (arxivId: string, el: HTMLElement | null) => void;
  registerSlideStepper: (arxivId: string, fn: ((delta: number) => void) | null) => void;
}

function ReelCard({
  item,
  index,
  isActiveCard,
  isSaved,
  isLiked,
  onVisible,
  onToggleLike,
  onSave,
  onOpenDetails,
  onShare,
  onCopyBibtex,
  onFilterKeyword,
  registerRef,
  registerSlideStepper,
}: ReelCardProps) {
  const deck = useMemo(() => item.deck ?? buildFallbackDeck(item), [item]);
  const slides = deck.slides;
  const [slideIdx, setSlideIdx] = useState(0);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const cardRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const safeSlideIdx = slideIdx < slides.length ? slideIdx : 0;
  const activeSlide: DeckSlide | undefined = slides[safeSlideIdx];

  const stepSlide = useCallback(
    (delta: number) => {
      if (slides.length <= 1) return;
      setSlideIdx((prev) => {
        const current = prev < slides.length ? prev : 0;
        return (current + delta + slides.length) % slides.length;
      });
    },
    [slides.length],
  );

  useEffect(() => {
    registerSlideStepper(item.arxivId, stepSlide);
    return () => registerSlideStepper(item.arxivId, null);
  }, [item.arxivId, registerSlideStepper, stepSlide]);

  // Observe card visibility for video auto-play/pause & active stepper index
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
            onVisible(item.arxivId);
            if (videoRef.current && playing) {
              void videoRef.current.play().catch(() => {});
            }
          } else if (videoRef.current && !videoRef.current.paused) {
            videoRef.current.pause();
          }
        }
      },
      { threshold: [0.2, 0.5] },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [item.arxivId, onVisible, playing, safeSlideIdx]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.muted = muted;
  }, [muted, safeSlideIdx]);

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      setPlaying(true);
      void vid.play().catch(() => {});
    } else {
      setPlaying(false);
      vid.pause();
    }
  };

  const creatorName = item.orgName || item.authors[0] || 'arXiv Preprint';
  const totalLikes = item.upvotes + (isLiked ? 1 : 0);
  const isVideoSlide = activeSlide?.type === 'visual' && activeSlide.mediaKind === 'video';

  return (
    <article
      ref={(node) => {
        cardRef.current = node;
        registerRef(item.arxivId, node);
      }}
      data-arxiv-id={item.arxivId}
      data-card-index={index}
      className={`reel-card ${isActiveCard ? 'active-card' : ''}`}
    >
      {/* 1. Creator / Lab Header */}
      <div className="reel-header">
        <div className="reel-author-lockup">
          {item.orgAvatar && !avatarFailed ? (
            <img
              src={item.orgAvatar}
              alt={creatorName}
              className="reel-avatar"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <span className="reel-avatar-fallback" aria-hidden="true">
              {getInitials(creatorName)}
            </span>
          )}
          <div className="reel-author-meta">
            <span className="reel-creator-name">{creatorName}</span>
            <span className="reel-subline tabular-nums">
              {formatShortDate(item.publishedDate)} · {deck.topic} ·{' '}
              <span className="mono">{item.arxivId}</span>
            </span>
          </div>
        </div>

        <div className="reel-header-badges">
          {slides.length > 1 && (
            <span className="deck-count-badge mono tabular-nums" title="Slides in this deck">
              {slides.length} slides
            </span>
          )}
          {item.githubRepo && (
            <a
              href={item.githubRepo}
              target="_blank"
              rel="noopener noreferrer"
              className="reel-code-pill"
              title="Open GitHub repository"
            >
              <Code2 size={13} strokeWidth={1.8} />
              <span>Code</span>
              {typeof item.githubStars === 'number' && item.githubStars > 0 && (
                <span className="mono">{formatStars(item.githubStars)}</span>
              )}
            </a>
          )}
          <a
            href={item.pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm btn-icon"
            title="Open PDF"
            aria-label={`Open PDF for ${item.title}`}
          >
            <FileText size={14} strokeWidth={1.75} />
          </a>
        </div>
      </div>

      {/* 2. Dynamic Multi-Slide Visual Deck Stage */}
      <div
        className={`deck-stage ${isVideoSlide ? 'is-video-slide' : ''}`}
        onTouchStart={(e) => {
          const touch = e.changedTouches[0];
          touchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current || slides.length <= 1) return;
          const touch = e.changedTouches[0];
          const dx = touch.clientX - touchStartRef.current.x;
          const dy = touch.clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
            stepSlide(dx < 0 ? 1 : -1);
          }
        }}
      >
        {slides.length > 1 && (
          <span className="deck-slide-counter mono tabular-nums">
            {safeSlideIdx + 1}/{slides.length}
          </span>
        )}

        <div className="deck-slide-body">
          {activeSlide?.type === 'cover' && (
            <div className="deck-cover-wrap">
              <div className="deck-slide-meta-row">
                <span className="mono-chip">{activeSlide.tag}</span>
                {activeSlide.readTime && (
                  <span className="mono deck-meta-note">{activeSlide.readTime} read</span>
                )}
              </div>

              <h2 className="deck-cover-heading">{activeSlide.heading}</h2>

              {activeSlide.metric && (
                <div className="deck-metric-band">
                  <span className="deck-metric-value mono tabular-nums">
                    {activeSlide.metric.value}
                  </span>
                  <span className="deck-metric-label">{activeSlide.metric.label}</span>
                </div>
              )}

              <button
                type="button"
                className="deck-official-title"
                onClick={() => onOpenDetails(item)}
                title="Open paper details and abstract"
              >
                {item.title}
              </button>
            </div>
          )}

          {activeSlide?.type === 'bullets' && (
            <div className="deck-bullets-wrap">
              <div className="deck-slide-meta-row">
                <span className="mono-chip">{activeSlide.tag}</span>
              </div>

              <h2 className="deck-slide-heading">{activeSlide.heading}</h2>

              <ol className="deck-bullet-list">
                {activeSlide.bullets.map((b, bIdx) => (
                  <li key={`${b.lead}-${bIdx}`} className="deck-bullet-item">
                    <span className="deck-bullet-num mono tabular-nums" aria-hidden="true">
                      {bIdx + 1}
                    </span>
                    <div className="deck-bullet-copy">
                      <strong className="deck-bullet-lead">{b.lead}:</strong>{' '}
                      <span>{b.text}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {activeSlide?.type === 'compare' && (
            <div className="deck-compare-wrap">
              <div className="deck-slide-meta-row">
                <span className="mono-chip">{activeSlide.tag}</span>
              </div>

              <h2 className="deck-slide-heading">{activeSlide.heading}</h2>

              <div className="deck-compare-grid">
                <div className="deck-compare-col is-before">
                  <span className="deck-compare-label">{activeSlide.before.label}</span>
                  <p className="deck-compare-text">{activeSlide.before.text}</p>
                </div>
                <div className="deck-compare-col is-after">
                  <span className="deck-compare-label">{activeSlide.after.label}</span>
                  <p className="deck-compare-text">{activeSlide.after.text}</p>
                </div>
              </div>

              {activeSlide.takeaway && (
                <p className="deck-punchline">{activeSlide.takeaway}</p>
              )}
            </div>
          )}

          {activeSlide?.type === 'visual' && (
            <div className="deck-visual-wrap">
              <div className="deck-slide-meta-row">
                <span className="mono-chip">{activeSlide.tag}</span>
              </div>

              <h2 className="deck-slide-heading">{activeSlide.heading}</h2>

              <div className="deck-visual-frame">
                {activeSlide.mediaKind === 'video' ? (
                  <>
                    <video
                      ref={videoRef}
                      key={activeSlide.mediaUrl}
                      src={activeSlide.mediaUrl}
                      className="reel-video"
                      playsInline
                      muted={muted}
                      loop
                      autoPlay={index === 0 && isActiveCard}
                      preload={isActiveCard || index === 0 ? 'auto' : 'none'}
                      onClick={togglePlay}
                    />
                    <span className="reel-media-badge">DEMO</span>
                    <div className="reel-video-controls">
                      <button
                        type="button"
                        className="reel-overlay-btn"
                        onClick={togglePlay}
                        aria-label={playing ? 'Pause demo video' : 'Play demo video'}
                      >
                        {playing ? <Pause size={14} strokeWidth={2} /> : <Play size={14} strokeWidth={2} />}
                      </button>
                      <button
                        type="button"
                        className="reel-overlay-btn"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? 'Unmute video' : 'Mute video'}
                      >
                        {muted ? (
                          <VolumeX size={14} strokeWidth={2} />
                        ) : (
                          <Volume2 size={14} strokeWidth={2} />
                        )}
                      </button>
                    </div>
                  </>
                ) : !brokenImages[activeSlide.mediaUrl] ? (
                  <img
                    src={activeSlide.mediaUrl}
                    alt={activeSlide.caption || activeSlide.heading}
                    className="deck-visual-img"
                    loading={index < 2 ? 'eager' : 'lazy'}
                    onError={() =>
                      setBrokenImages((prev) => ({
                        ...prev,
                        [activeSlide.mediaUrl]: true,
                      }))
                    }
                  />
                ) : (
                  <div className="deck-visual-fallback">
                    <span className="mono-chip">{deck.topic}</span>
                    <div className="deck-visual-fallback-title">{item.title}</div>
                    <span className="mono deck-meta-note">arXiv:{item.arxivId}</span>
                  </div>
                )}
              </div>

              <p className="deck-visual-caption">{activeSlide.caption}</p>
            </div>
          )}

          {activeSlide?.type === 'catch' && (
            <div className="deck-catch-wrap">
              <div className="deck-slide-meta-row">
                <span className="deck-catch-chip">
                  <AlertTriangle size={12} strokeWidth={2} />
                  <span>{activeSlide.tag}</span>
                </span>
              </div>

              <h2 className="deck-slide-heading">{activeSlide.heading}</h2>

              <ul className="deck-catch-list">
                {activeSlide.limitations.map((lim, lIdx) => (
                  <li key={`${lim.lead}-${lIdx}`} className="deck-catch-item">
                    <strong className="deck-bullet-lead">{lim.lead}:</strong>{' '}
                    <span>{lim.text}</span>
                  </li>
                ))}
              </ul>

              <div className="deck-why-box">
                <strong>Why it matters:</strong> {activeSlide.whyItMatters}
              </div>

              <div className="deck-catch-actions">
                <a
                  href={item.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm"
                >
                  <FileText size={13} strokeWidth={1.75} />
                  <span>Read PDF</span>
                </a>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onCopyBibtex(item)}
                >
                  <Copy size={13} strokeWidth={1.75} />
                  <span>Copy BibTeX</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {slides.length > 1 && (
          <div className="deck-nav">
            <button
              type="button"
              className="deck-nav-arrow"
              onClick={() => stepSlide(-1)}
              aria-label="Previous slide"
              title="Previous slide (Left arrow)"
            >
              <ChevronLeft size={16} strokeWidth={2} />
            </button>

            <div className="deck-pill-strip" role="tablist" aria-label="Paper deck slides">
              {slides.map((s, idx) => (
                <button
                  key={`${s.type}-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeSlideIdx}
                  className={`deck-pill ${idx === safeSlideIdx ? 'active' : ''}`}
                  onClick={() => setSlideIdx(idx)}
                >
                  <span className="mono tabular-nums">{idx + 1}</span>
                  <span>{getSlidePillLabel(s, idx)}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="deck-nav-arrow"
              onClick={() => stepSlide(1)}
              aria-label="Next slide"
              title="Next slide (Right arrow)"
            >
              <ChevronRight size={16} strokeWidth={2} />
            </button>
          </div>
        )}
      </div>

      {/* 3. Engagement / Action Bar */}
      <div className="reel-actions">
        <div className="reel-actions-left">
          <button
            type="button"
            className={`reel-action-btn ${isLiked ? 'liked' : ''}`}
            onClick={() => onToggleLike(item.arxivId)}
            aria-label={isLiked ? 'Remove upvote' : 'Upvote paper'}
          >
            <Heart
              size={18}
              strokeWidth={1.85}
              fill={isLiked ? 'currentColor' : 'none'}
            />
            <span className="mono tabular-nums">{totalLikes}</span>
          </button>

          <button
            type="button"
            className="reel-action-btn"
            onClick={() => onOpenDetails(item)}
            title="Read full abstract, BibTeX & notes"
          >
            <BookOpen size={17} strokeWidth={1.8} />
            <span>Details</span>
          </button>

          <button
            type="button"
            className="reel-action-btn"
            onClick={() => onShare(item)}
            title="Copy share link"
          >
            <Share2 size={16} strokeWidth={1.8} />
            <span>Share</span>
          </button>
        </div>

        <button
          type="button"
          className={`btn btn-sm ${isSaved ? 'reel-saved-btn' : 'btn-primary'}`}
          onClick={() => onSave(item)}
        >
          {isSaved ? (
            <>
              <BookmarkCheck size={15} strokeWidth={1.85} />
              <span>Saved</span>
            </>
          ) : (
            <>
              <Bookmark size={15} strokeWidth={1.85} />
              <span>Save</span>
            </>
          )}
        </button>
      </div>

      {/* 4. Compact Instagram-Style Caption & Keywords */}
      <div className="deck-caption-block">
        <p className="deck-caption-text">
          <strong>{creatorName}</strong> {deck.gist}
        </p>

        <div className="reel-footer-strip">
          <div className="reel-keyword-row">
            {item.aiKeywords.slice(0, 3).map((kw) => (
              <button
                key={kw}
                type="button"
                className="tag-chip"
                onClick={() => onFilterKeyword(kw)}
                title={`Filter feed by ${kw}`}
              >
                #{kw}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="reel-more-link"
            onClick={() => onOpenDetails(item)}
          >
            Abstract &amp; BibTeX
          </button>
        </div>
      </div>
    </article>
  );
}

export function FeedView({
  items,
  loading,
  error,
  papers,
  collections,
  savedArxivSet,
  likedSet,
  searchQuery,
  focusedArxivId,
  isModalOpen,
  onSearchChange,
  onRefresh,
  onSaveItem,
  onToggleLike,
  onOpenPaper,
  onOpenRadar,
  onClearFocusedArxiv,
  onNotify,
}: FeedViewProps) {
  const [mode, setMode] = useState<FeedMode>('trending');
  const [topic, setTopic] = useState<string>('All');
  const [activeArxivId, setActiveArxivId] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<TrendingPaper | null>(null);
  const [saveStatus, setSaveStatus] = useState<ReadingStatus>('to_read');
  const [saveCollectionId, setSaveCollectionId] = useState<string>('');

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const slideSteppersRef = useRef<Map<string, (delta: number) => void>>(new Map());

  const registerRef = useCallback((arxivId: string, el: HTMLElement | null) => {
    if (el) cardRefs.current.set(arxivId, el);
    else cardRefs.current.delete(arxivId);
  }, []);

  const registerSlideStepper = useCallback(
    (arxivId: string, fn: ((delta: number) => void) | null) => {
      if (fn) slideSteppersRef.current.set(arxivId, fn);
      else slideSteppersRef.current.delete(arxivId);
    },
    [],
  );

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    let list = items.filter((item) => {
      if (mode === 'demos') {
        const hasAuthorMedia = item.mediaUrls.length > 0;
        const hasDeckVisual = item.deck?.slides.some((s) => s.type === 'visual') ?? false;
        if (!hasAuthorMedia && !hasDeckVisual) return false;
      }
      if (mode === 'code' && !item.githubRepo) return false;
      if (topic !== 'All' && item.topic !== topic) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.abstract.toLowerCase().includes(q) ||
        item.arxivId.toLowerCase().includes(q) ||
        (item.orgName?.toLowerCase().includes(q) ?? false) ||
        item.authors.some((a) => a.toLowerCase().includes(q)) ||
        item.aiKeywords.some((k) => k.toLowerCase().includes(q)) ||
        getSearchableDeckText(item).includes(q)
      );
    });

    if (mode === 'latest') {
      list = [...list].sort((a, b) => b.publishedDate.localeCompare(a.publishedDate));
    } else {
      list = [...list].sort(
        (a, b) =>
          Number(Boolean(b.deck)) - Number(Boolean(a.deck)) || b.upvotes - a.upvotes,
      );
    }

    return list;
  }, [items, mode, topic, searchQuery]);

  // Handle #feed/<arxivId> deep link scroll/open
  useEffect(() => {
    if (!focusedArxivId || items.length === 0) return;
    const match = items.find((i) => i.arxivId === focusedArxivId);
    if (match) {
      setActiveArxivId(match.arxivId);
      setPreviewItem(match);
      const node = cardRefs.current.get(match.arxivId);
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onClearFocusedArxiv();
    }
  }, [focusedArxivId, items, onClearFocusedArxiv]);

  const activeIdx = useMemo(() => {
    if (visibleItems.length === 0) return -1;
    const found = visibleItems.findIndex((i) => i.arxivId === activeArxivId);
    return found >= 0 ? found : 0;
  }, [visibleItems, activeArxivId]);

  const stepCard = (delta: number) => {
    if (visibleItems.length === 0) return;
    const nextIdx = Math.min(Math.max(activeIdx + delta, 0), visibleItems.length - 1);
    const nextItem = visibleItems[nextIdx];
    if (!nextItem) return;
    setActiveArxivId(nextItem.arxivId);
    cardRefs.current.get(nextItem.arxivId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  };

  const handleOpenDetails = (item: TrendingPaper) => {
    const saved = papers.find((p) => p.arxivId?.toLowerCase() === item.arxivId.toLowerCase());
    if (saved) {
      setPreviewItem(null);
      onOpenPaper(saved.id);
    } else {
      setPreviewItem(item);
    }
  };

  const handleSaveOrOpen = (item: TrendingPaper) => {
    const saved = papers.find((p) => p.arxivId?.toLowerCase() === item.arxivId.toLowerCase());
    if (saved) {
      onOpenPaper(saved.id);
    } else {
      onSaveItem(item);
    }
  };

  const handleShare = async (item: TrendingPaper) => {
    const shareUrl = `${window.location.origin}/#feed/${item.arxivId}`;
    await navigator.clipboard.writeText(shareUrl);
    onNotify(`Copied share link for arXiv:${item.arxivId}`);
  };

  const copyItemBibtex = async (item: TrendingPaper) => {
    const year = Number.parseInt(item.publishedDate.slice(0, 4), 10) || new Date().getFullYear();
    const bib = paperToBibtex({
      title: item.title,
      authors: item.authors,
      year,
      venue: item.orgName ? `arXiv (${item.orgName})` : 'arXiv preprint',
      arxivId: item.arxivId,
      doi: `10.48550/arXiv.${item.arxivId}`,
      url: item.url,
      bibtexKey: generateBibtexKey(item.authors, year, item.title),
    });
    await navigator.clipboard.writeText(bib);
    onNotify(`Copied BibTeX for arXiv:${item.arxivId}`);
  };

  // Keyboard shortcuts inside Feed (j/k step cards, ArrowLeft/Right step slides, s save, l like, o open details)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (visibleItems.length === 0) return;

      if (e.key === 'j') {
        e.preventDefault();
        stepCard(1);
      } else if (e.key === 'k') {
        e.preventDefault();
        stepCard(-1);
      } else if (activeIdx >= 0 && activeIdx < visibleItems.length) {
        const current = visibleItems[activeIdx];
        if (e.key === 'ArrowRight') {
          const stepper = slideSteppersRef.current.get(current.arxivId);
          if (stepper) {
            e.preventDefault();
            stepper(1);
          }
        } else if (e.key === 'ArrowLeft') {
          const stepper = slideSteppersRef.current.get(current.arxivId);
          if (stepper) {
            e.preventDefault();
            stepper(-1);
          }
        } else if (e.key === 's') {
          e.preventDefault();
          handleSaveOrOpen(current);
        } else if (e.key === 'l') {
          e.preventDefault();
          onToggleLike(current.arxivId);
        } else if (e.key === 'o') {
          e.preventDefault();
          handleOpenDetails(current);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const previewTakeaways = useMemo(() => {
    if (!previewItem) return [];
    if (previewItem.deck) {
      const itemsList: Array<{ label: string; text: string }> = [];
      for (const slide of previewItem.deck.slides) {
        if (slide.type === 'bullets') {
          for (const b of slide.bullets) {
            itemsList.push({ label: b.lead, text: b.text });
          }
        } else if (slide.type === 'catch') {
          for (const lim of slide.limitations) {
            itemsList.push({ label: lim.lead, text: lim.text });
          }
        }
      }
      if (itemsList.length > 0) return itemsList;
    }
    return previewItem.bullets.map((b) => ({ label: b.label, text: b.text }));
  }, [previewItem]);

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0, width: '100%' }}>
      <div className="main-scroll">
        <div className="feed-shell">
          <div className="feed-controls">
            <div className="segmented" role="group" aria-label="Feed sort and filter mode">
              <button
                type="button"
                id="feed-mode-trending"
                className={`segmented-btn ${mode === 'trending' ? 'active' : ''}`}
                onClick={() => setMode('trending')}
              >
                <Flame size={13} strokeWidth={1.85} />
                <span>Trending</span>
              </button>
              <button
                type="button"
                id="feed-mode-demos"
                className={`segmented-btn ${mode === 'demos' ? 'active' : ''}`}
                onClick={() => setMode('demos')}
              >
                <Play size={13} strokeWidth={1.85} />
                <span>Figures &amp; Demos</span>
              </button>
              <button
                type="button"
                id="feed-mode-code"
                className={`segmented-btn ${mode === 'code' ? 'active' : ''}`}
                onClick={() => setMode('code')}
              >
                <Code2 size={13} strokeWidth={1.85} />
                <span>With Code</span>
              </button>
              <button
                type="button"
                id="feed-mode-latest"
                className={`segmented-btn ${mode === 'latest' ? 'active' : ''}`}
                onClick={() => setMode('latest')}
              >
                <span>Latest</span>
              </button>
            </div>

            <div className="feed-topic-strip" role="group" aria-label="Filter by topic">
              {TOPICS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`filter-pill ${topic === t ? 'active' : ''}`}
                  onClick={() => setTopic(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {error && !loading && (
            <div className="status-banner error-banner" role="alert">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertCircle size={16} strokeWidth={1.75} />
                <span>{error}</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-sm" onClick={onRefresh}>
                  Retry
                </button>
                <button type="button" className="btn btn-sm" onClick={onOpenRadar}>
                  Open arXiv Radar
                </button>
              </div>
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="reel-stream">
              {[0, 1].map((skeleton) => (
                <div key={skeleton} className="reel-card reel-skeleton" aria-hidden="true">
                  <div className="skeleton-line" style={{ width: '42%', height: 18 }} />
                  <div className="skeleton-box" />
                  <div className="skeleton-line" style={{ width: '85%', height: 20 }} />
                  <div className="skeleton-line" style={{ width: '74%', height: 14 }} />
                </div>
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="empty-state">
              <Sparkles size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
              <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
                No matching visual papers
              </h2>
              <p style={{ maxWidth: '44ch', fontSize: '0.9rem' }}>
                Try switching back to Trending or clearing your topic/search filter, or browse live arXiv watches.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setMode('trending');
                    setTopic('All');
                    onSearchChange('');
                  }}
                >
                  Show All Trending
                </button>
                <button type="button" className="btn" onClick={onRefresh}>
                  <RefreshCw size={14} strokeWidth={1.75} />
                  <span>Reload Feed</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="reel-stream">
              {visibleItems.map((item, idx) => (
                <ReelCard
                  key={item.arxivId}
                  item={item}
                  index={idx}
                  isActiveCard={idx === activeIdx}
                  isSaved={savedArxivSet.has(item.arxivId.toLowerCase())}
                  isLiked={likedSet.has(item.arxivId)}
                  onVisible={(id) => setActiveArxivId(id)}
                  onToggleLike={onToggleLike}
                  onSave={handleSaveOrOpen}
                  onOpenDetails={handleOpenDetails}
                  onShare={handleShare}
                  onCopyBibtex={copyItemBibtex}
                  onFilterKeyword={(kw) => onSearchChange(kw)}
                  registerRef={registerRef}
                  registerSlideStepper={registerSlideStepper}
                />
              ))}
            </div>
          )}
        </div>

        {visibleItems.length > 1 && !previewItem && !isModalOpen && (
          <div className="reel-stepper" aria-label="Scroll cards">
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => stepCard(-1)}
              disabled={activeIdx <= 0}
              aria-label="Previous paper card"
              title="Previous card (k)"
            >
              <ArrowUp size={15} strokeWidth={1.8} />
            </button>
            <span className="mono tabular-nums" style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
              {activeIdx + 1}/{visibleItems.length}
            </span>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => stepCard(1)}
              disabled={activeIdx >= visibleItems.length - 1}
              aria-label="Next paper card"
              title="Next card (j)"
            >
              <ArrowDown size={15} strokeWidth={1.8} />
            </button>
          </div>
        )}
      </div>

      {previewItem && (
        <aside id="feed-preview-pane" className="detail-pane" aria-label="Paper abstract and BibTeX">
          <div className="detail-header">
            <div className="detail-header-top">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <span className="mono-chip">arXiv:{previewItem.arxivId}</span>
                  <span className="mono-chip">{previewItem.topic}</span>
                  <span className="mono-chip">{previewItem.publishedDate}</span>
                </div>
                <h2 className="detail-title">{previewItem.title}</h2>
              </div>
              <button
                type="button"
                className="btn btn-icon btn-ghost"
                onClick={() => setPreviewItem(null)}
                aria-label="Close paper preview"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              {previewItem.authors.length > 0 ? previewItem.authors.join(', ') : 'Unknown authors'}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              <a
                href={previewItem.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                <FileText size={13} strokeWidth={1.75} />
                <span>Open PDF</span>
              </a>
              <a
                href={previewItem.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                <ExternalLink size={13} strokeWidth={1.75} />
                <span>arXiv</span>
              </a>
              {previewItem.githubRepo && (
                <a
                  href={previewItem.githubRepo}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm"
                >
                  <Code2 size={13} strokeWidth={1.75} />
                  <span>GitHub Code</span>
                </a>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => copyItemBibtex(previewItem)}
              >
                <span>Copy BibTeX</span>
              </button>
            </div>
          </div>

          <div className="detail-controls-grid">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
              <span>Queue as</span>
              <select
                className="select-inline"
                value={saveStatus}
                onChange={(e) => setSaveStatus(e.target.value as ReadingStatus)}
              >
                {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>

            {collections.length > 0 && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem' }}>
                <span>Collection</span>
                <select
                  className="select-inline"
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
            )}

            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ marginLeft: 'auto' }}
              onClick={() => {
                onSaveItem(previewItem, {
                  status: saveStatus,
                  collectionIds: saveCollectionId ? [saveCollectionId] : [],
                });
                setPreviewItem(null);
              }}
            >
              <Bookmark size={14} strokeWidth={1.75} />
              <span>Save &amp; Take Notes</span>
            </button>
          </div>

          <div className="detail-scroll">
            <section>
              <h3 className="detail-section-title">Key Takeaways</h3>
              <ul className="reel-bullets">
                {previewTakeaways.map((b, bIdx) => (
                  <li key={`${b.label}-${bIdx}`} className="reel-bullet-item">
                    <strong className="reel-bullet-label">{b.label}:</strong>
                    <span>{b.text}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="detail-section-title">Full Abstract</h3>
              <p className="reading-prose">{previewItem.abstract}</p>
            </section>
          </div>
        </aside>
      )}
    </div>
  );
}
