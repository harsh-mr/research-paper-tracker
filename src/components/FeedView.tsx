import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpRight,
  BookmarkCheck,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  FileText,
  Flame,
  Heart,
  Layers,
  Radar,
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
  type Paper,
  type ReadingStatus,
  type TrendingPaper,
} from '../types/paper';
import type { AddPaperOptions } from '../state/useTrackerStore';
import {
  computeFeedSignalScore,
  extractPaperBriefing,
  type PaperBriefing,
} from '../services/deckBuilder';

export interface FeedViewProps {
  items: TrendingPaper[];
  loading: boolean;
  error: string;
  papers: Paper[];
  collections: Collection[];
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  unreadRadarCount?: number;
  totalPapersCount?: number;
  statusCounts?: Record<ReadingStatus, number>;
  searchQuery: string;
  focusedArxivId?: string | null;
  isModalOpen: boolean;
  onSearchChange: (value: string) => void;
  onRefresh: () => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenRadar: () => void;
  onOpenSaved?: () => void;
  onClearFocusedArxiv?: () => void;
  onNotify: (message: string) => void;
}

type FeedMode = 'trending' | 'demos' | 'code' | 'latest';
type DeeperTab = 'builder' | 'visuals' | 'source';

const TRACK_ORDER = [
  'All',
  'Agents',
  'Systems',
  'Video & 3D',
  'Robotics',
  'Vision',
  'LLMs',
  'AI Research',
] as const;

function formatCompactStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

function formatShortDate(dateStr: string): string {
  if (!dateStr) return 'Recent';
  const dt = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateStr.slice(0, 10);
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

interface GlanceVideoProps {
  src: string;
  label: string;
}

function GlanceVideo({ src, label }: GlanceVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.4) {
            el.play().catch(() => {});
          } else {
            el.pause();
          }
        }
      },
      { threshold: [0.2, 0.45] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="exhibition-plate exhibition-plate--video">
      <video
        ref={videoRef}
        src={src}
        muted={muted}
        loop
        playsInline
        preload="metadata"
        aria-label={label}
      />
      <div className="exhibition-video-bar">
        <span className="exhibition-plate-tag">{label}</span>
        <button
          type="button"
          className="exhibition-mute-btn"
          onClick={(e) => {
            e.stopPropagation();
            setMuted((m) => !m);
          }}
          aria-label={muted ? 'Unmute demo clip' : 'Mute demo clip'}
        >
          {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
        </button>
      </div>
    </div>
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
  unreadRadarCount = 0,
  totalPapersCount = papers.length,
  statusCounts,
  searchQuery,
  focusedArxivId,
  isModalOpen,
  onSearchChange,
  onRefresh,
  onSaveItem,
  onToggleLike,
  onOpenPaper,
  onOpenRadar,
  onOpenSaved,
  onClearFocusedArxiv,
  onNotify,
}: FeedViewProps) {
  const [activeTrack, setActiveTrack] = useState<string>('All');
  const [feedMode, setFeedMode] = useState<FeedMode>('trending');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);

  // Compare two papers side-by-side
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  // Go Deeper slide-over drawer
  const [deeperArxivId, setDeeperArxivId] = useState<string | null>(null);
  const [deeperTab, setDeeperTab] = useState<DeeperTab>('builder');
  const [saveStatus, setSaveStatus] = useState<ReadingStatus>('to_read');
  const [saveCollectionId, setSaveCollectionId] = useState<string>('');
  const [saveNote, setSaveNote] = useState('');

  // Figure lightbox
  const [lightboxState, setLightboxState] = useState<{
    arxivId: string;
    visualIndex: number;
  } | null>(null);

  // Broken image URLs cleanly hidden without broken icon chrome
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set());

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const keyboardScrollUntilRef = useRef<number>(0);

  const savedPaperByArxiv = useMemo(() => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.arxivId) {
        map.set(p.arxivId.toLowerCase().trim(), p);
      }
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

  const itemById = useMemo(() => {
    const map = new Map<string, TrendingPaper>();
    for (const item of items) {
      map.set(item.arxivId, item);
    }
    return map;
  }, [items]);

  // Topic counts across items (pre-filter so users see frontier breakdown)
  const trackCounts = useMemo(() => {
    const counts = new Map<string, number>();
    counts.set('All', items.length);
    for (const item of items) {
      counts.set(item.topic, (counts.get(item.topic) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const visibleTracks = useMemo(
    () =>
      TRACK_ORDER.filter(
        (t) => t === 'All' || (trackCounts.get(t) ?? 0) > 0,
      ),
    [trackCounts],
  );

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    if (focusedArxivId) {
      const target = items.filter(
        (i) => i.arxivId.toLowerCase() === focusedArxivId.toLowerCase(),
      );
      if (target.length > 0) return target;
    }

    const list = items.filter((item) => {
      if (activeTrack !== 'All' && item.topic !== activeTrack) return false;
      const briefing = briefingsById.get(item.arxivId);
      if (feedMode === 'demos' && (!briefing || briefing.visuals.length === 0)) {
        return false;
      }
      if (feedMode === 'code' && !item.githubRepo) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.arxivId.toLowerCase().includes(q) ||
        (item.orgName ?? '').toLowerCase().includes(q) ||
        item.authors.some((a) => a.toLowerCase().includes(q)) ||
        item.aiKeywords.some((k) => k.toLowerCase().includes(q)) ||
        (briefing?.shortTitle.toLowerCase().includes(q) ?? false) ||
        (briefing?.hookHeadline.toLowerCase().includes(q) ?? false) ||
        (briefing?.gist.toLowerCase().includes(q) ?? false)
      );
    });

    if (feedMode === 'latest') {
      return [...list].sort(
        (a, b) => b.publishedDate.localeCompare(a.publishedDate) || b.upvotes - a.upvotes,
      );
    }

    return [...list].sort((a, b) => {
      const aBrief = briefingsById.get(a.arxivId)!;
      const bBrief = briefingsById.get(b.arxivId)!;
      return (
        computeFeedSignalScore(b, bBrief) - computeFeedSignalScore(a, aBrief) ||
        b.upvotes - a.upvotes ||
        b.publishedDate.localeCompare(a.publishedDate)
      );
    });
  }, [items, briefingsById, activeTrack, feedMode, searchQuery, focusedArxivId]);

  useEffect(() => {
    setFocusedIndex((idx) =>
      visibleItems.length === 0 ? 0 : Math.min(idx, visibleItems.length - 1),
    );
  }, [visibleItems.length]);

  // Lightweight scroll-spy to keep depth counter and active focus ring synced with user scroll
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || visibleItems.length === 0) return;

    const indexById = new Map<string, number>();
    visibleItems.forEach((item, idx) => {
      indexById.set(item.arxivId, idx);
    });

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < keyboardScrollUntilRef.current) return;
        let bestIdx = -1;
        let bestRatio = -1;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.arxivId;
          if (!id) continue;
          const idx = indexById.get(id);
          if (idx !== undefined && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = idx;
          }
        }
        if (bestIdx >= 0) {
          setFocusedIndex(bestIdx);
        }
      },
      {
        rootMargin: '-28% 0px -48% 0px',
        threshold: 0.1,
      },
    );

    for (const item of visibleItems) {
      const el = cardRefs.current.get(item.arxivId);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [visibleItems]);

  // Curated SOTA Head-to-Head matchups sorted by combined signal score
  const smartMatchups = useMemo(() => {
    const byTopic = new Map<string, Array<{ item: TrendingPaper; score: number }>>();
    for (const item of items) {
      const brief = briefingsById.get(item.arxivId);
      const score = brief ? computeFeedSignalScore(item, brief) : item.upvotes * 2;
      const arr = byTopic.get(item.topic) ?? [];
      arr.push({ item, score });
      byTopic.set(item.topic, arr);
    }

    const candidates: Array<{ topic: string; a: TrendingPaper; b: TrendingPaper; pairScore: number }> = [];
    for (const [topic, group] of byTopic.entries()) {
      if (group.length < 2) continue;
      group.sort((x, y) => y.score - x.score || y.item.upvotes - x.item.upvotes);
      const first = group[0];
      const second = group[1];
      const signalBonus =
        (first.item.deck ? 100 : 0) +
        (second.item.deck ? 100 : 0) +
        (first.item.upvotes > 0 && second.item.upvotes > 0 ? 50 : 0);
      candidates.push({
        topic,
        a: first.item,
        b: second.item,
        pairScore: signalBonus + first.score + second.score,
      });
    }

    candidates.sort((x, y) => y.pairScore - x.pairScore);
    const pairs = candidates.slice(0, 3).map(({ topic, a, b }) => ({ topic, a, b }));

    if (pairs.length === 0 && items.length >= 2) {
      const top = [...items].sort((x, y) => {
        const xb = briefingsById.get(x.arxivId);
        const yb = briefingsById.get(y.arxivId);
        const xs = xb ? computeFeedSignalScore(x, xb) : x.upvotes;
        const ys = yb ? computeFeedSignalScore(y, yb) : y.upvotes;
        return ys - xs;
      });
      pairs.push({ topic: 'Top Ranked', a: top[0], b: top[1] });
    }
    return pairs;
  }, [items, briefingsById]);

  const deeperItem = deeperArxivId ? itemById.get(deeperArxivId) ?? null : null;
  const deeperBriefing = deeperItem ? briefingsById.get(deeperItem.arxivId) ?? null : null;
  const deeperSavedPaper = deeperItem
    ? savedPaperByArxiv.get(deeperItem.arxivId.toLowerCase()) ?? null
    : null;

  const compareItemA = compareIds[0] ? itemById.get(compareIds[0]) ?? null : null;
  const compareItemB = compareIds[1] ? itemById.get(compareIds[1]) ?? null : null;
  const compareBriefA = compareItemA ? briefingsById.get(compareItemA.arxivId) ?? null : null;
  const compareBriefB = compareItemB ? briefingsById.get(compareItemB.arxivId) ?? null : null;

  const toggleCompare = (arxivId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(arxivId)) {
        const next = prev.filter((id) => id !== arxivId);
        if (next.length < 2) setCompareModalOpen(false);
        return next;
      }
      if (prev.length >= 2) {
        const next = [prev[1], arxivId];
        setCompareModalOpen(true);
        return next;
      }
      const next = [...prev, arxivId];
      if (next.length === 2) {
        setCompareModalOpen(true);
      }
      return next;
    });
  };

  const openQuickPair = (baseId: string) => {
    const baseItem = itemById.get(baseId);
    if (!baseItem) return;
    const candidate =
      visibleItems.find((i) => i.arxivId !== baseId && i.topic === baseItem.topic) ||
      visibleItems.find((i) => i.arxivId !== baseId) ||
      items.find((i) => i.arxivId !== baseId);
    if (!candidate) {
      onNotify('Load another paper to compare side-by-side.');
      return;
    }
    setCompareIds([baseId, candidate.arxivId]);
    setCompareModalOpen(true);
  };

  const openDeeperDrawer = (arxivId: string, initialTab: DeeperTab = 'builder') => {
    setDeeperArxivId(arxivId);
    setDeeperTab(initialTab);
    setSaveNote('');
    setSaveCollectionId('');
    setSaveStatus('to_read');
  };

  const handleSharePaper = async (item: TrendingPaper) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}#feed/${encodeURIComponent(item.arxivId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      onNotify(`Copied feed link for arXiv:${item.arxivId}`);
    } catch {
      onNotify(`Share link: ${shareUrl}`);
    }
  };

  // Feed-specific keyboard navigation: j/k move, o deeper, c compare, s save, l like, Esc close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (lightboxState) {
          setLightboxState(null);
          return;
        }
        if (compareModalOpen) {
          setCompareModalOpen(false);
          return;
        }
        if (deeperArxivId) {
          setDeeperArxivId(null);
          return;
        }
      }

      if (isModalOpen || isTyping || e.metaKey || e.ctrlKey || e.altKey) return;
      if (visibleItems.length === 0) return;

      const current = visibleItems[focusedIndex] ?? visibleItems[0];

      if (e.key === 'j') {
        e.preventDefault();
        const nextIdx = Math.min(focusedIndex + 1, visibleItems.length - 1);
        keyboardScrollUntilRef.current = Date.now() + 450;
        setFocusedIndex(nextIdx);
        const nextItem = visibleItems[nextIdx];
        if (nextItem) {
          cardRefs.current
            .get(nextItem.arxivId)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (e.key === 'k') {
        e.preventDefault();
        const prevIdx = Math.max(focusedIndex - 1, 0);
        keyboardScrollUntilRef.current = Date.now() + 450;
        setFocusedIndex(prevIdx);
        const prevItem = visibleItems[prevIdx];
        if (prevItem) {
          cardRefs.current
            .get(prevItem.arxivId)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } else if (e.key === 'o' && current) {
        e.preventDefault();
        setDeeperArxivId((prev) => (prev === current.arxivId ? null : current.arxivId));
      } else if (e.key === 'c' && current) {
        e.preventDefault();
        toggleCompare(current.arxivId);
      } else if (e.key === 's' && current) {
        e.preventDefault();
        const existing = savedPaperByArxiv.get(current.arxivId.toLowerCase());
        if (existing) {
          onOpenPaper(existing.id);
        } else {
          onSaveItem(current);
        }
      } else if (e.key === 'l' && current) {
        e.preventDefault();
        onToggleLike(current.arxivId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isModalOpen,
    visibleItems,
    focusedIndex,
    lightboxState,
    compareModalOpen,
    deeperArxivId,
    savedPaperByArxiv,
    onOpenPaper,
    onSaveItem,
    onToggleLike,
  ]);

  const lightboxItem = lightboxState ? itemById.get(lightboxState.arxivId) ?? null : null;
  const lightboxBriefing = lightboxItem ? briefingsById.get(lightboxItem.arxivId) ?? null : null;
  const lightboxVisuals = lightboxBriefing
    ? lightboxBriefing.visuals.filter((v) => v.mediaKind === 'image')
    : [];
  const activeLightboxVisual =
    lightboxState && lightboxVisuals[lightboxState.visualIndex]
      ? lightboxVisuals[lightboxState.visualIndex]
      : null;

  return (
    <div className="feed-shell">
      {/* Frontier Track & Mode Strip */}
      <div className="feed-controls-bar">
        <div className="feed-controls-inner">
          <div className="frontier-tracks" role="tablist" aria-label="Frontier tracks">
            {visibleTracks.map((track) => {
              const count = trackCounts.get(track) ?? 0;
              return (
                <button
                  key={track}
                  type="button"
                  role="tab"
                  aria-selected={activeTrack === track}
                  className={`frontier-track-tab ${activeTrack === track ? 'active' : ''}`}
                  onClick={() => setActiveTrack(track)}
                >
                  <span>{track}</span>
                  <span className="frontier-track-count">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="feed-sort-bar">
            <div className="feed-mode-switch" role="group" aria-label="Feed mode">
              <button
                id="feed-mode-trending"
                type="button"
                className={`feed-mode-btn ${feedMode === 'trending' ? 'active' : ''}`}
                onClick={() => setFeedMode('trending')}
              >
                Trending
              </button>
              <button
                id="feed-mode-demos"
                type="button"
                className={`feed-mode-btn ${feedMode === 'demos' ? 'active' : ''}`}
                onClick={() => setFeedMode('demos')}
              >
                Visuals
              </button>
              <button
                id="feed-mode-code"
                type="button"
                className={`feed-mode-btn ${feedMode === 'code' ? 'active' : ''}`}
                onClick={() => setFeedMode('code')}
              >
                Code
              </button>
              <button
                id="feed-mode-latest"
                type="button"
                className={`feed-mode-btn ${feedMode === 'latest' ? 'active' : ''}`}
                onClick={() => setFeedMode('latest')}
              >
                Latest
              </button>
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-sm feed-refresh-btn"
              onClick={onRefresh}
              disabled={loading}
              title="Refresh trending papers"
            >
              <RefreshCw size={13} className={loading ? 'spin-icon' : undefined} />
              <span className="feed-refresh-label">Refresh</span>
            </button>
          </div>
        </div>
      </div>

      <div className="feed-layout">
        {/* Scrollable Primary Briefing Stream */}
        <section className="feed-stream" aria-label="Paper briefings stream">
          {focusedArxivId && (
            <div className="feed-focus-banner">
              <span>
                Focused shared paper <code>arXiv:{focusedArxivId}</code>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onClearFocusedArxiv?.()}
              >
                Show full feed
              </button>
            </div>
          )}

          {error && (
            <div className="feed-error-banner">
              <span>{error}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
                Retry
              </button>
            </div>
          )}

          {loading && items.length === 0 && (
            <div className="feed-skeleton-list" aria-busy="true">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="feed-sheet feed-sheet--skeleton">
                  <div className="skel skel-meta" />
                  <div className="skel skel-title" />
                  <div className="skel skel-plate" />
                  <div className="skel skel-line" />
                  <div className="skel skel-line" />
                </div>
              ))}
            </div>
          )}

          {!loading && visibleItems.length === 0 && (
            <div className="empty-state">
              <Flame size={28} />
              <h3>No matching briefings</h3>
              <p>
                {searchQuery.trim()
                  ? `Nothing matched "${searchQuery.trim()}" in the current track.`
                  : 'Try switching back to All tracks or Trending mode.'}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onSearchChange('')}
                  >
                    Clear search
                  </button>
                )}
                {(activeTrack !== 'All' || feedMode !== 'trending') && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setActiveTrack('All');
                      setFeedMode('trending');
                    }}
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          )}

          {visibleItems.map((item, idx) => {
            const briefing = briefingsById.get(item.arxivId)!;
            const savedPaper = savedPaperByArxiv.get(item.arxivId.toLowerCase());
            const isSaved =
              Boolean(savedPaper) || savedArxivSet.has(item.arxivId.toLowerCase());
            const isLiked = likedSet.has(item.arxivId);
            const isCompared = compareIds.includes(item.arxivId);
            const isFocused = idx === focusedIndex;

            const creator = item.orgName || item.authors[0] || 'arXiv preprint';
            const heroVisual = briefing.visuals.find(
              (v) => v.mediaKind === 'video' || !brokenImages.has(v.mediaUrl),
            );
            const extraVisualCount = Math.max(
              0,
              briefing.visuals.length - (heroVisual ? 1 : 0),
            );
            const showPaperTag =
              briefing.isCurated &&
              !briefing.hookHeadline.toLowerCase().includes(briefing.shortTitle.toLowerCase());
            const cardBulletLimit = heroVisual ? 2 : 3;

            return (
              <article
                key={item.arxivId}
                data-arxiv-id={item.arxivId}
                ref={(el) => {
                  if (el) cardRefs.current.set(item.arxivId, el);
                  else cardRefs.current.delete(item.arxivId);
                }}
                className={`feed-sheet ${isFocused ? 'focused' : ''}`}
                onClick={() => setFocusedIndex(idx)}
              >
                {/* Single-line clean editorial masthead */}
                <header className="glance-masthead">
                  <div className="glance-meta-line">
                    {showPaperTag && (
                      <>
                        <span className="glance-paper-tag">{briefing.shortTitle}</span>
                        <span className="glance-sep">·</span>
                      </>
                    )}
                    <span className="glance-topic">{item.topic}</span>
                    <span className="glance-sep">·</span>
                    <span className="glance-creator">{creator}</span>
                    <span className="glance-sep">·</span>
                    <span>{formatShortDate(item.publishedDate)}</span>
                    <span className="glance-arxiv-meta">
                      <span className="glance-sep">·</span>
                      <span className="glance-arxiv">arXiv:{item.arxivId}</span>
                    </span>
                  </div>

                  <div className="glance-top-actions">
                    {item.githubRepo && (
                      <a
                        href={item.githubRepo}
                        target="_blank"
                        rel="noreferrer"
                        className="glance-code-link"
                        onClick={(e) => e.stopPropagation()}
                        title="Open GitHub repository"
                      >
                        <Code2 size={13} />
                        <span>
                          {item.githubStars && item.githubStars > 0
                            ? `${formatCompactStars(item.githubStars)}★`
                            : 'Code'}
                        </span>
                      </a>
                    )}
                    <button
                      type="button"
                      className={`glance-compare-btn ${isCompared ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCompare(item.arxivId);
                      }}
                    >
                      <ArrowLeftRight size={12} />
                      <span className="glance-compare-label">
                        {isCompared ? 'Comparing' : 'Compare'}
                      </span>
                      <span className="glance-compare-short" aria-hidden="true">
                        {isCompared ? '✓' : 'vs'}
                      </span>
                    </button>
                  </div>
                </header>

                {/* Bold hook headline */}
                <h2 className="glance-headline">
                  <button
                    type="button"
                    className="glance-headline-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      openDeeperDrawer(item.arxivId, 'builder');
                    }}
                  >
                    {briefing.hookHeadline}
                  </button>
                </h2>

                {/* Naked benchmark / curated payoff line (no duplicate thesis paragraph on uncurated cards) */}
                {briefing.metric ? (
                  <p className="glance-metric">
                    <strong className="glance-metric-value">{briefing.metric.value}</strong>
                    <span className="glance-metric-label">{briefing.metric.label}</span>
                  </p>
                ) : briefing.isCurated ? (
                  <p className="glance-gist">{briefing.gist}</p>
                ) : null}

                {/* Compact Exhibition Hero Visual (videos auto-play in view; SVG/images sit on matte white plate) */}
                {heroVisual && (
                  <div className="glance-visual-wrap">
                    {heroVisual.mediaKind === 'video' ? (
                      <GlanceVideo src={heroVisual.mediaUrl} label={heroVisual.tag} />
                    ) : (
                      <button
                        type="button"
                        className="exhibition-plate exhibition-plate--clickable"
                        onClick={(e) => {
                          e.stopPropagation();
                          const imageIdx = briefing.visuals
                            .filter((v) => v.mediaKind === 'image')
                            .findIndex((v) => v.mediaUrl === heroVisual.mediaUrl);
                          setLightboxState({
                            arxivId: item.arxivId,
                            visualIndex: Math.max(0, imageIdx),
                          });
                        }}
                        aria-label={`Inspect figure: ${heroVisual.caption || briefing.hookHeadline}`}
                      >
                        <img
                          src={heroVisual.mediaUrl}
                          alt={heroVisual.caption || briefing.hookHeadline}
                          loading="lazy"
                          onError={() =>
                            setBrokenImages((prev) => new Set(prev).add(heroVisual.mediaUrl))
                          }
                        />
                        <span className="exhibition-zoom-hint">{heroVisual.tag}</span>
                      </button>
                    )}
                    {extraVisualCount > 0 && (
                      <button
                        type="button"
                        className="exhibition-more-pill"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeeperDrawer(item.arxivId, 'visuals');
                        }}
                        title="Open all figures and demos"
                      >
                        +{extraVisualCount} more
                      </button>
                    )}
                  </div>
                )}

                {/* Adaptive 2–3 Unboxed Hairline Bullets (2 when visual present, 3 text-only) */}
                <ul className="glance-bullets">
                  {briefing.glanceBullets.slice(0, cardBulletLimit).map((b, bIdx) => (
                    <li key={bIdx} className="glance-bullet-row">
                      <span className="glance-bullet-num">0{bIdx + 1}</span>
                      <div className="glance-bullet-copy">
                        <strong>{b.lead}</strong> <span>{b.text}</span>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* Single-line Catch & Instant Utility Cues */}
                <div className="glance-builder-line">
                  <span className="glance-builder-text" title={briefing.builder.catch}>
                    Catch: {briefing.builder.catch}
                  </span>
                  <div className="glance-builder-cues">
                    {item.githubRepo && (
                      <a
                        href={item.githubRepo}
                        target="_blank"
                        rel="noreferrer"
                        className="glance-cue-link"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Open Code
                      </a>
                    )}
                    {extraVisualCount > 0 && (
                      <button
                        type="button"
                        className="glance-more-visuals"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeeperDrawer(item.arxivId, 'visuals');
                        }}
                      >
                        Visuals ({briefing.visuals.length})
                      </button>
                    )}
                  </div>
                </div>

                {/* Bottom Action Bar */}
                <footer className="glance-actions">
                  <div className="glance-actions-left">
                    <button
                      type="button"
                      className={`glance-action-btn ${isLiked ? 'liked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLike(item.arxivId);
                      }}
                      aria-label={`Like ${item.title}`}
                    >
                      <Heart
                        size={15}
                        fill={isLiked ? 'currentColor' : 'none'}
                        strokeWidth={1.9}
                      />
                      <span>{item.upvotes + (isLiked ? 1 : 0)}</span>
                    </button>

                    <button
                      type="button"
                      className="glance-action-btn glance-deeper-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        openDeeperDrawer(item.arxivId, 'builder');
                      }}
                    >
                      <span>Go Deeper</span>
                      <ArrowUpRight size={14} />
                    </button>

                    <button
                      type="button"
                      className="glance-action-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleSharePaper(item);
                      }}
                      aria-label={`Copy share link for ${item.title}`}
                      title="Copy share link"
                    >
                      <Share2 size={14} />
                    </button>
                  </div>

                  <button
                    type="button"
                    className={`btn btn-sm ${isSaved ? 'btn-secondary saved-btn' : 'btn-primary'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (savedPaper) {
                        onOpenPaper(savedPaper.id);
                      } else {
                        onSaveItem(item);
                      }
                    }}
                  >
                    {isSaved ? <BookmarkCheck size={14} /> : <BookmarkPlus size={14} />}
                    <span>{isSaved ? 'Saved' : 'Save'}</span>
                  </button>
                </footer>
              </article>
            );
          })}
        </section>

        {/* Desktop Frontier Rail (>=1120px) */}
        <aside className="frontier-rail" aria-label="Frontier tools and reading queue">
          <div className="rail-section">
            <div className="rail-section-head">
              <ArrowLeftRight size={14} />
              <h3>SOTA Head-to-Head</h3>
            </div>
            <p className="rail-section-desc">
              Compare benchmarks, mechanisms, and failure modes across two papers in one table.
            </p>
            <div className="rail-matchup-list">
              {smartMatchups.map((pair, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="rail-matchup-btn"
                  onClick={() => {
                    setCompareIds([pair.a.arxivId, pair.b.arxivId]);
                    setCompareModalOpen(true);
                  }}
                >
                  <span className="rail-matchup-topic">{pair.topic}</span>
                  <span className="rail-matchup-titles">
                    {briefingsById.get(pair.a.arxivId)?.shortTitle ?? pair.a.title}
                    {' vs '}
                    {briefingsById.get(pair.b.arxivId)?.shortTitle ?? pair.b.title}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rail-section">
            <div className="rail-section-head">
              <Layers size={14} />
              <h3>Your Workspace</h3>
            </div>
            <div className="rail-stat-rows">
              <div className="rail-stat-row">
                <span>Saved Library</span>
                <strong>{totalPapersCount}</strong>
              </div>
              {statusCounts && (
                <div className="rail-stat-row">
                  <span>To Read Queue</span>
                  <strong>{statusCounts.to_read}</strong>
                </div>
              )}
              <div className="rail-stat-row">
                <span>Unread arXiv Radar</span>
                <strong>{unreadRadarCount}</strong>
              </div>
            </div>
            <div className="rail-jump-links">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenRadar}
              >
                <Radar size={13} />
                <span>arXiv Radar</span>
              </button>
              {onOpenSaved && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenSaved}
                >
                  <span>Open Saved</span>
                </button>
              )}
            </div>
          </div>

          <div className="rail-section rail-section--quiet">
            <div className="rail-section-head rail-section-head--split">
              <div className="rail-section-title-group">
                <Sparkles size={14} />
                <h3>Scroll Keys</h3>
              </div>
              {visibleItems.length > 0 && (
                <span className="rail-depth-count" aria-label="Feed scroll depth">
                  {focusedIndex + 1} / {visibleItems.length}
                </span>
              )}
            </div>
            <div className="rail-kbd-grid">
              <span><kbd>j</kbd> / <kbd>k</kbd> next / prev</span>
              <span><kbd>o</kbd> go deeper</span>
              <span><kbd>c</kbd> compare</span>
              <span><kbd>s</kbd> save paper</span>
              <span><kbd>l</kbd> like</span>
            </div>
          </div>
        </aside>
      </div>

      {/* Floating Compare Dock when 1 paper is staged */}
      {compareIds.length === 1 && compareItemA && !compareModalOpen && (
        <div className="compare-dock" role="region" aria-label="Compare queue">
          <div className="compare-dock-info">
            <ArrowLeftRight size={15} />
            <span>
              <strong>1/2 staged:</strong>{' '}
              {compareBriefA?.shortTitle ?? compareItemA.title}
            </span>
          </div>
          <div className="compare-dock-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => openQuickPair(compareItemA.arxivId)}
            >
              Quick Pair
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setCompareIds([])}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Side-by-Side SOTA Compare Modal */}
      {compareModalOpen && compareItemA && compareItemB && compareBriefA && compareBriefB && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="compare-modal-title"
          onClick={() => setCompareModalOpen(false)}
        >
          <div
            id="compare-modal"
            className="modal-card compare-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="compare-modal-title" className="modal-title">
                Side-by-Side Compare
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setCompareIds([compareItemB.arxivId, compareItemA.arxivId])}
                >
                  <ArrowLeftRight size={13} />
                  <span>Swap</span>
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setCompareModalOpen(false)}
                  aria-label="Close compare modal"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="compare-table-wrap">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th>Dimension</th>
                    <th>
                      <div className="compare-paper-head">
                        <span className="compare-paper-meta">
                          {compareItemA.topic} · arXiv:{compareItemA.arxivId}
                        </span>
                        <strong>{compareBriefA.hookHeadline}</strong>
                      </div>
                    </th>
                    <th>
                      <div className="compare-paper-head">
                        <span className="compare-paper-meta">
                          {compareItemB.topic} · arXiv:{compareItemB.arxivId}
                        </span>
                        <strong>{compareBriefB.hookHeadline}</strong>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>Headline Metric</th>
                    <td>
                      {compareBriefA.metric ? (
                        <>
                          <strong>{compareBriefA.metric.value}</strong> — {compareBriefA.metric.label}
                        </>
                      ) : (
                        compareBriefA.gist
                      )}
                    </td>
                    <td>
                      {compareBriefB.metric ? (
                        <>
                          <strong>{compareBriefB.metric.value}</strong> — {compareBriefB.metric.label}
                        </>
                      ) : (
                        compareBriefB.gist
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th>Core Approach</th>
                    <td>
                      {compareBriefA.compare
                        ? `${compareBriefA.compare.after.label}: ${compareBriefA.compare.after.text}`
                        : compareBriefA.approachSummary}
                    </td>
                    <td>
                      {compareBriefB.compare
                        ? `${compareBriefB.compare.after.label}: ${compareBriefB.compare.after.text}`
                        : compareBriefB.approachSummary}
                    </td>
                  </tr>
                  <tr>
                    <th>Prior Baseline</th>
                    <td>
                      {compareBriefA.compare
                        ? `${compareBriefA.compare.before.label}: ${compareBriefA.compare.before.text}`
                        : compareBriefA.baselineSummary}
                    </td>
                    <td>
                      {compareBriefB.compare
                        ? `${compareBriefB.compare.before.label}: ${compareBriefB.compare.before.text}`
                        : compareBriefB.baselineSummary}
                    </td>
                  </tr>
                  <tr>
                    <th>Code & Scope</th>
                    <td>
                      <div>{compareBriefA.builder.code}</div>
                      <div className="compare-muted">{compareBriefA.builder.scope}</div>
                    </td>
                    <td>
                      <div>{compareBriefB.builder.code}</div>
                      <div className="compare-muted">{compareBriefB.builder.scope}</div>
                    </td>
                  </tr>
                  <tr>
                    <th>Catch / Risk</th>
                    <td>{compareBriefA.builder.catch}</td>
                    <td>{compareBriefB.builder.catch}</td>
                  </tr>
                  <tr>
                    <th>Actions</th>
                    <td>
                      <div className="compare-cell-actions">
                        <a
                          href={compareItemA.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <FileText size={13} />
                          <span>PDF</span>
                        </a>
                        {compareItemA.githubRepo && (
                          <a
                            href={compareItemA.githubRepo}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            <Code2 size={13} />
                            <span>Repo</span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            const existing = savedPaperByArxiv.get(
                              compareItemA.arxivId.toLowerCase(),
                            );
                            if (existing) onOpenPaper(existing.id);
                            else onSaveItem(compareItemA);
                          }}
                        >
                          {savedPaperByArxiv.has(compareItemA.arxivId.toLowerCase())
                            ? 'Open Saved'
                            : 'Save'}
                        </button>
                      </div>
                    </td>
                    <td>
                      <div className="compare-cell-actions">
                        <a
                          href={compareItemB.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary btn-sm"
                        >
                          <FileText size={13} />
                          <span>PDF</span>
                        </a>
                        {compareItemB.githubRepo && (
                          <a
                            href={compareItemB.githubRepo}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-secondary btn-sm"
                          >
                            <Code2 size={13} />
                            <span>Repo</span>
                          </a>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            const existing = savedPaperByArxiv.get(
                              compareItemB.arxivId.toLowerCase(),
                            );
                            if (existing) onOpenPaper(existing.id);
                            else onSaveItem(compareItemB);
                          }}
                        >
                          {savedPaperByArxiv.has(compareItemB.arxivId.toLowerCase())
                            ? 'Open Saved'
                            : 'Save'}
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setCompareIds([]);
                  setCompareModalOpen(false);
                }}
              >
                Clear Pair
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setCompareModalOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Go Deeper Slide-Over Drawer */}
      {deeperItem && deeperBriefing && (
        <div
          className="deeper-backdrop"
          onClick={() => setDeeperArxivId(null)}
        >
          <aside
            id="feed-preview-pane"
            className="deeper-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Go Deeper paper details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="deeper-drawer-header">
              <div className="deeper-drawer-meta">
                <span>{deeperItem.topic}</span>
                <span>·</span>
                <span>arXiv:{deeperItem.arxivId}</span>
                <span>·</span>
                <span>{formatShortDate(deeperItem.publishedDate)}</span>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setDeeperArxivId(null)}
                aria-label="Close drawer"
              >
                <X size={17} />
              </button>
            </div>

            <div className="deeper-drawer-title-block">
              <h2>{deeperItem.title}</h2>
              {deeperBriefing.hookHeadline.trim().toLowerCase() !==
                deeperItem.title.trim().toLowerCase() && (
                <p className="deeper-drawer-hook">{deeperBriefing.hookHeadline}</p>
              )}

              <div className="deeper-quick-links">
                <a
                  href={deeperItem.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <FileText size={13} />
                  <span>PDF</span>
                </a>
                {deeperItem.githubRepo && (
                  <a
                    href={deeperItem.githubRepo}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <Code2 size={13} />
                    <span>GitHub</span>
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => toggleCompare(deeperItem.arxivId)}
                >
                  <ArrowLeftRight size={13} />
                  <span>
                    {compareIds.includes(deeperItem.arxivId) ? 'Comparing' : 'Compare'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    if (deeperSavedPaper) {
                      setDeeperArxivId(null);
                      onOpenPaper(deeperSavedPaper.id);
                    } else {
                      onSaveItem(deeperItem);
                    }
                  }}
                >
                  {deeperSavedPaper ? <BookmarkCheck size={13} /> : <BookmarkPlus size={13} />}
                  <span>{deeperSavedPaper ? 'Open in Library' : 'Save'}</span>
                </button>
              </div>
            </div>

            <div className="deeper-tabs" role="tablist" aria-label="Deep inspection tabs">
              <button
                type="button"
                role="tab"
                aria-selected={deeperTab === 'builder'}
                className={`deeper-tab ${deeperTab === 'builder' ? 'active' : ''}`}
                onClick={() => setDeeperTab('builder')}
              >
                Builder
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deeperTab === 'visuals'}
                className={`deeper-tab ${deeperTab === 'visuals' ? 'active' : ''}`}
                onClick={() => setDeeperTab('visuals')}
              >
                Visuals ({deeperBriefing.visuals.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={deeperTab === 'source'}
                className={`deeper-tab ${deeperTab === 'source' ? 'active' : ''}`}
                onClick={() => setDeeperTab('source')}
              >
                Source & Save
              </button>
            </div>

            <div className="deeper-body">
              {deeperTab === 'builder' && (
                <div className="deeper-section-stack">
                  <div className="builder-spec-grid">
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Code & Artifacts</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.code}</span>
                    </div>
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Eval Scope</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.scope}</span>
                    </div>
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Claim vs Baseline</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.baseline}</span>
                    </div>
                    <div className="builder-spec-row">
                      <span className="builder-spec-label">Primary Catch</span>
                      <span className="builder-spec-val">{deeperBriefing.builder.catch}</span>
                    </div>
                  </div>

                  {deeperBriefing.allBullets.length > 0 && (
                    <section className="deeper-block">
                      <h3>Key Takeaways</h3>
                      <ul className="glance-bullets">
                        {deeperBriefing.allBullets.map((b, i) => (
                          <li key={i} className="glance-bullet-row">
                            <span className="glance-bullet-num">0{i + 1}</span>
                            <div className="glance-bullet-copy">
                              <strong>{b.lead}</strong> <span>{b.text}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {deeperBriefing.compare && (
                    <section className="deeper-block">
                      <h3>{deeperBriefing.compare.heading}</h3>
                      <div className="builder-delta-grid">
                        <div className="builder-delta-col">
                          <span className="builder-delta-label">
                            {deeperBriefing.compare.before.label}
                          </span>
                          <p>{deeperBriefing.compare.before.text}</p>
                        </div>
                        <div className="builder-delta-col builder-delta-col--after">
                          <span className="builder-delta-label">
                            {deeperBriefing.compare.after.label}
                          </span>
                          <p>{deeperBriefing.compare.after.text}</p>
                        </div>
                      </div>
                      {deeperBriefing.compare.takeaway && (
                        <p className="deeper-takeaway">{deeperBriefing.compare.takeaway}</p>
                      )}
                    </section>
                  )}

                  {deeperBriefing.limitations.length > 0 && (
                    <section className="deeper-block">
                      <h3>Limitations & Caveats</h3>
                      <ul className="glance-bullets">
                        {deeperBriefing.limitations.map((lim, i) => (
                          <li key={i} className="glance-bullet-row">
                            <span className="glance-bullet-num">0{i + 1}</span>
                            <div className="glance-bullet-copy">
                              <strong>{lim.lead}</strong> <span>{lim.text}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {deeperBriefing.whyItMatters &&
                    deeperBriefing.whyItMatters.trim().toLowerCase() !==
                      deeperBriefing.builder.baseline.trim().toLowerCase() && (
                      <section className="deeper-block">
                        <h3>Why It Matters</h3>
                        <p className="deeper-prose">{deeperBriefing.whyItMatters}</p>
                      </section>
                    )}
                </div>
              )}

              {deeperTab === 'visuals' && (
                <div className="deeper-visuals-list">
                  {deeperBriefing.visuals.length === 0 ? (
                    <div className="empty-state">
                      <FileText size={24} />
                      <h4>No author visuals attached</h4>
                      <p>
                        This paper has no curated HTML figures or demo videos yet. Open the PDF to
                        inspect plots and tables.
                      </p>
                      <a
                        href={deeperItem.pdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-primary btn-sm"
                      >
                        Open PDF
                      </a>
                    </div>
                  ) : (
                    deeperBriefing.visuals.map((v, vIdx) => (
                      <figure key={vIdx} className="deeper-visual-figure">
                        {v.mediaKind === 'video' ? (
                          <GlanceVideo src={v.mediaUrl} label={v.tag} />
                        ) : (
                          <button
                            type="button"
                            className="exhibition-plate exhibition-plate--clickable"
                            onClick={() => {
                              const imgIdx = deeperBriefing.visuals
                                .filter((item) => item.mediaKind === 'image')
                                .findIndex((item) => item.mediaUrl === v.mediaUrl);
                              setLightboxState({
                                arxivId: deeperItem.arxivId,
                                visualIndex: Math.max(0, imgIdx),
                              });
                            }}
                          >
                            <img src={v.mediaUrl} alt={v.caption || v.heading} loading="lazy" />
                            <span className="exhibition-zoom-hint">{v.tag}</span>
                          </button>
                        )}
                        <figcaption>
                          <strong>{v.heading}</strong>
                          {v.caption && <span>{v.caption}</span>}
                        </figcaption>
                      </figure>
                    ))
                  )}
                </div>
              )}

              {deeperTab === 'source' && (
                <div className="deeper-section-stack">
                  <section className="deeper-block">
                    <h3>Authors</h3>
                    <p className="deeper-prose">
                      {deeperItem.authors.length > 0
                        ? deeperItem.authors.join(', ')
                        : 'Authors unlisted'}
                    </p>
                  </section>

                  <section className="deeper-block">
                    <h3>Abstract</h3>
                    <p className="deeper-prose">{deeperItem.abstract}</p>
                  </section>

                  <section className="deeper-block">
                    <h3>External Links</h3>
                    <div className="deeper-quick-links">
                      <a
                        href={deeperItem.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary btn-sm"
                      >
                        <ExternalLink size={13} />
                        <span>arXiv Page</span>
                      </a>
                      <a
                        href={`https://huggingface.co/papers/${deeperItem.arxivId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary btn-sm"
                      >
                        <ExternalLink size={13} />
                        <span>HF Discussion</span>
                      </a>
                    </div>
                  </section>

                  <section className="deeper-block">
                    <h3>Save to Library</h3>
                    {deeperSavedPaper ? (
                      <div className="deeper-saved-row">
                        <span>
                          Already saved under{' '}
                          <strong>{STATUS_LABELS[deeperSavedPaper.status]}</strong>.
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setDeeperArxivId(null);
                            onOpenPaper(deeperSavedPaper.id);
                          }}
                        >
                          Edit Notes & Links
                        </button>
                      </div>
                    ) : (
                      <form
                        className="deeper-save-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          onSaveItem(deeperItem, {
                            status: saveStatus,
                            collectionIds: saveCollectionId ? [saveCollectionId] : [],
                            notes: saveNote.trim(),
                          });
                        }}
                      >
                        <div className="deeper-save-row">
                          <label>
                            <span>Reading Status</span>
                            <select
                              className="select"
                              value={saveStatus}
                              onChange={(e) => setSaveStatus(e.target.value as ReadingStatus)}
                            >
                              {Object.entries(STATUS_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label>
                            <span>Collection</span>
                            <select
                              className="select"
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
                        </div>

                        <label>
                          <span>Quick Note</span>
                          <textarea
                            rows={3}
                            className="textarea"
                            placeholder="Why is this relevant to your work?"
                            value={saveNote}
                            onChange={(e) => setSaveNote(e.target.value)}
                          />
                        </label>

                        <button type="submit" className="btn btn-primary btn-sm">
                          <BookmarkPlus size={14} />
                          <span>Save with Note</span>
                        </button>
                      </form>
                    )}
                  </section>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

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

export default FeedView;
