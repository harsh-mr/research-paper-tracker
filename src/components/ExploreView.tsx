import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowUp,
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  FileText,
  Search,
  Share2,
  X,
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
import { formatRelativeAge, UNKNOWN_CREATOR } from './feedFormat';

const EXPLORE_TOPICS = [
  'Everything',
  'Papers',
  'Tech & HN',
  'LLMs',
  'Agents',
  'Systems',
  'Vision',
  'Robotics',
  'Video & 3D',
  'AI Research',
] as const;

export interface ExploreViewProps {
  items: TrendingPaper[];
  papers: Paper[];
  radarCount: number;
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
    behavior?: { silent?: boolean },
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
  onJumpToFeedTopic?: (topic: string) => void;
}

export function ExploreView({
  items,
  papers,
  radarCount,
  savedArxivSet,
  likedSet,
  searchQuery,
  onSearchChange,
  onSaveItem,
  onToggleLike,
  onOpenPaper,
  onSharePost,
  onJumpToFeedTopic,
}: ExploreViewProps) {
  const [selectedChip, setSelectedChip] = useState<string>('Everything');
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());
  const [modalItemId, setModalItemId] = useState<string | null>(null);
  const [modalSlideIdx, setModalSlideIdx] = useState<number>(0);
  const modalTrackRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const markImageBroken = useCallback((url: string) => {
    setBrokenImages((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  }, []);

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) map.set(p.arxivId.toLowerCase().trim(), p);
    }
    return map;
  }, [papers]);

  const briefingsById = useMemo(() => {
    const map = new Map<string, PaperBriefing>();
    for (const item of items) {
      map.set(item.arxivId, extractPaperBriefing(item));
    }
    return map;
  }, [items]);

  const curatedDecksCount = useMemo(
    () => items.filter((it) => Boolean(it.deck)).length,
    [items],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        const isTech = isTechFeedItem(item);
        if (selectedChip === 'Papers' && isTech) return false;
        if (selectedChip === 'Tech & HN' && !isTech) return false;
        if (
          selectedChip !== 'Everything' &&
          selectedChip !== 'Papers' &&
          selectedChip !== 'Tech & HN' &&
          item.topic !== selectedChip
        ) {
          return false;
        }
        if (!q) return true;
        const briefing = briefingsById.get(item.arxivId);
        return (
          item.title.toLowerCase().includes(q) ||
          item.topic.toLowerCase().includes(q) ||
          item.arxivId.toLowerCase().includes(q) ||
          (item.orgName ?? '').toLowerCase().includes(q) ||
          (item.sourceName ?? '').toLowerCase().includes(q) ||
          item.authors.some((a) => a.toLowerCase().includes(q)) ||
          (briefing?.hookHeadline.toLowerCase().includes(q) ?? false) ||
          (briefing?.gist.toLowerCase().includes(q) ?? false)
        );
      })
      .sort(
        (a, b) =>
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate),
      );
  }, [items, briefingsById, selectedChip, searchQuery]);

  const topItems = useMemo(() => filteredItems.slice(0, 5), [filteredItems]);

  const modalItem = useMemo(
    () => (modalItemId ? items.find((i) => i.arxivId === modalItemId) ?? null : null),
    [items, modalItemId],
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

  const openModalFor = (arxivId: string) => {
    setModalItemId(arxivId);
    setModalSlideIdx(0);
    requestAnimationFrame(() => {
      if (modalTrackRef.current) modalTrackRef.current.scrollLeft = 0;
    });
  };

  return (
    <div className="ig-page-grid">
      <div className="explore-main">
        <div className="explore-search-wrap">
          <Search size={16} className="explore-search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            className="explore-search-input"
            placeholder="Search titles, authors, topics, or arXiv IDs…"
            aria-label="Search briefings"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="explore-search-clear"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="explore-chips" role="tablist" aria-label="Filter briefings">
          {EXPLORE_TOPICS.map((chip) => (
            <button
              key={chip}
              type="button"
              role="tab"
              aria-selected={selectedChip === chip}
              className={`explore-chip ${selectedChip === chip ? 'active' : ''}`}
              onClick={() => setSelectedChip(chip)}
            >
              {chip}
            </button>
          ))}
        </div>

        {filteredItems.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 28 }}>
            <h3>No matching briefings</h3>
            <p>Try a broader query or switch back to Everything.</p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setSelectedChip('Everything');
                onSearchChange('');
              }}
            >
              Reset Topics
            </button>
          </div>
        ) : (
          <div className="topics-grid" role="list" aria-label="Briefing index">
            {filteredItems.slice(0, 60).map((item) => {
              const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
              const palette = getDeckPalette(item.topic, item.arxivId);
              const deckStyle = getDeckStyleVars(palette) as CSSProperties;
              const isTech = isTechFeedItem(item);
              const slideCount =
                item.deck?.slides.length ?? Math.max(1, buildCarouselSlides({ ...briefing, visuals: [] }).length);
              const readTime = computeReadTime(slideCount);
              const creator = item.orgName || item.authors[0] || UNKNOWN_CREATOR;
              const headline = briefing.hookHeadline || stripLatex(item.title);
              const gist = briefing.gist || item.aiSummary || item.abstract;

              return (
                <button
                  key={item.arxivId}
                  type="button"
                  role="listitem"
                  className="topic-index-card"
                  style={deckStyle}
                  onClick={() => openModalFor(item.arxivId)}
                  aria-label={`Open briefing: ${stripLatex(item.title)}`}
                >
                  <div className="topic-card-top">
                    <span className="topic-card-kind">
                      <span className="topic-card-dot" aria-hidden="true" />
                      {isTech ? 'TECH' : 'PAPER'} · {item.topic}
                    </span>
                    <span className="topic-card-slides">
                      {slideCount} slides · {readTime}
                    </span>
                  </div>

                  <h3 className="topic-card-headline">{headline}</h3>

                  {briefing.metric && (
                    <div className="topic-card-metric">
                      <strong>{briefing.metric.value}</strong>
                      {briefing.metric.label && <span>{briefing.metric.label}</span>}
                    </div>
                  )}

                  {gist && <p className="topic-card-gist">{gist}</p>}

                  <div className="topic-card-foot">
                    <span className="topic-card-creator">{creator}</span>
                    <span className="topic-card-meta">
                      ↑ {item.upvotes} · {formatRelativeAge(item.publishedDate)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Quiet Editorial Right Rail (Desktop >= 1120px) */}
      <aside className="ig-right-rail" aria-label="Today on Quanta">
        <div className="ig-rail-block">
          <h2 className="ig-rail-title">Today on Quanta</h2>
          <p className="ig-rail-copy">
            Curated AI research papers, official lab posts, and Hacker News briefings.
          </p>
          <div className="ig-stat-grid">
            <div className="ig-stat-card">
              <span className="ig-stat-label">Briefings</span>
              <strong className="ig-stat-value">{curatedDecksCount}</strong>
            </div>
            <div className="ig-stat-card">
              <span className="ig-stat-label">Indexed</span>
              <strong className="ig-stat-value">
                {(items.length + radarCount).toLocaleString()}
              </strong>
            </div>
          </div>
        </div>

        <div className="ig-rail-block">
          <h3 className="ig-rail-subhead">Today&apos;s Pulse</h3>
          <div className="ig-top-list">
            {topItems.map((item, rankIdx) => {
              const pal = getDeckPalette(item.topic, item.arxivId);
              const count = item.deck?.slides.length ?? 4;
              return (
                <button
                  key={item.arxivId}
                  type="button"
                  className="ig-top-row"
                  onClick={() => openModalFor(item.arxivId)}
                >
                  <span
                    className="qf-pulse-rank"
                    style={{ '--sig-accent': pal.mark, '--sig-glow': pal.glow } as CSSProperties}
                    aria-hidden="true"
                  >
                    {String(rankIdx + 1).padStart(2, '0')}
                  </span>
                  <span className="ig-top-meta">
                    <strong className="ig-top-title">{stripLatex(item.title)}</strong>
                    <span className="ig-top-sub">
                      {item.topic} · {count} slides
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="ig-rail-block">
          <h3 className="ig-rail-subhead">Browse by topic</h3>
          <div className="ig-topic-pills">
            {EXPLORE_TOPICS.slice(3).map((topic) => (
              <button
                key={topic}
                type="button"
                className={`ig-topic-pill ${selectedChip === topic ? 'active' : ''}`}
                onClick={() => {
                  setSelectedChip(topic);
                  onJumpToFeedTopic?.(topic);
                }}
              >
                {topic}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* In-Place Focused Deck Viewer Modal */}
      {modalItem && modalBriefing && modalSlides.length > 0 && (() => {
        const pal = getDeckPalette(modalItem.topic, modalItem.arxivId);
        const deckStyle = getDeckStyleVars(pal) as CSSProperties;
        const savedPaper = savedPaperByArxiv.get(modalItem.arxivId.toLowerCase());
        const isSaved = Boolean(savedPaper) || savedArxivSet.has(modalItem.arxivId.toLowerCase());
        const isLiked = likedSet.has(modalItem.arxivId);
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
          });
        }
        if (modalItem.githubRepo) {
          sourceLinks.push({
            label: 'Code',
            displayUrl: formatCleanDisplayUrl(modalItem.githubRepo),
            href: modalItem.githubRepo,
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
                    if (!el.clientWidth) return;
                    const idx = Math.round(el.scrollLeft / el.clientWidth);
                    if (idx !== modalSlideIdx && idx >= 0 && idx < modalSlides.length) {
                      setModalSlideIdx(idx);
                    }
                  }}
                >
                  {modalSlides.map((sl, sIdx) => (
                    <PaperSlide
                      key={sIdx}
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
                  ))}
                </div>
              </div>

              <footer className="explore-modal-actions">
                <div className="explore-modal-actions-left">
                  <button
                    type="button"
                    className={`ig-action-btn ${isLiked ? 'active' : ''}`}
                    onClick={() => onToggleLike(modalItem.arxivId)}
                    aria-label="Upvote"
                  >
                    <ArrowUp size={17} strokeWidth={2.1} />
                    <span>{modalItem.upvotes + (isLiked ? 1 : 0)}</span>
                  </button>
                  <a
                    href={isTechFeedItem(modalItem) ? modalItem.url : modalItem.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ig-action-btn"
                  >
                    {isTechFeedItem(modalItem) ? <ExternalLink size={16} /> : <FileText size={16} />}
                    <span>{isTechFeedItem(modalItem) ? 'Read' : 'PDF'}</span>
                  </a>
                  {modalItem.githubRepo && (
                    <a
                      href={modalItem.githubRepo}
                      target="_blank"
                      rel="noreferrer"
                      className="ig-action-btn"
                    >
                      <Code2 size={16} />
                      <span>Code</span>
                    </a>
                  )}
                  {onSharePost && (
                    <button
                      type="button"
                      className="ig-action-btn"
                      onClick={() => onSharePost(modalItem, modalSlideIdx, modalSlides.length)}
                      aria-label="Share briefing"
                    >
                      <Share2 size={16} />
                    </button>
                  )}
                  <span className="ig-slide-counter">
                    {modalSlideIdx + 1} / {modalSlides.length}
                  </span>
                </div>

                <button
                  type="button"
                  className={`ig-action-btn ${isSaved ? 'active' : ''}`}
                  onClick={() => {
                    if (savedPaper) onOpenPaper(savedPaper.id);
                    else onSaveItem(modalItem);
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
