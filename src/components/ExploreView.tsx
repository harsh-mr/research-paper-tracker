import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  BarChart3,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Cpu,
  ExternalLink,
  FileText,
  Layers,
  Plus,
  Radar,
  Search,
  Share2,
  X,
} from 'lucide-react';
import type { Paper, RadarWatch, TasteProfile, TrendingPaper } from '../types/paper';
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
import {
  buildActiveLabs,
  buildFrontierHubs,
  hasMeasuredBenchmark,
  matchesBriefsFilter,
  matchesSmartLens,
  SMART_LENSES,
  TOPIC_CATALOG,
  type BriefsFilter,
  type SmartLensId,
} from '../services/topicCatalog';
import { stripLatex } from '../services/paperSummary';
import { DeckCoverArt } from './DeckCoverArt';
import { PaperSlide, type SlideSourceLink } from './PaperSlide';
import { formatCompactStars, formatRelativeAge, UNKNOWN_CREATOR } from './feedFormat';

export interface ExploreViewProps {
  items: TrendingPaper[];
  papers: Paper[];
  watches: RadarWatch[];
  tasteProfile: TasteProfile;
  savedArxivSet: Set<string>;
  likedSet: Set<string>;
  searchQuery: string;
  activeRoom?: BriefsFilter | null;
  onRoomChange?: (room: BriefsFilter | null) => void;
  onSearchChange: (value: string) => void;
  onSaveItem: (
    item: TrendingPaper,
    options?: AddPaperOptions,
    behavior?: { silent?: boolean },
  ) => { paper: Paper; duplicate: boolean };
  onToggleLike: (arxivId: string) => void;
  onToggleFollowTopic: (topic: string) => void;
  onCreateRadarWatch: (watch: Omit<RadarWatch, 'id'>) => void;
  onLaunchBriefsFilter: (filter: BriefsFilter) => void;
  onOpenPaper: (paperId: string) => void;
  onSharePost?: (item: TrendingPaper, slideIndex: number, slideCount: number) => void;
}

type RoomSubFilter = 'all' | 'code' | 'benchmarks';

function LensIcon({ id }: { id: SmartLensId }) {
  switch (id) {
    case 'open-code':
      return <Code2 size={17} strokeWidth={2} />;
    case 'benchmarks':
      return <BarChart3 size={17} strokeWidth={2} />;
    case 'systems-infra':
      return <Cpu size={17} strokeWidth={2} />;
    case 'surveys':
      return <BookOpen size={17} strokeWidth={2} />;
  }
}

/**
 * Quanta Topics — Visual Frontier Map, Smart Lenses, Active Labs, and Topic Rooms.
 * Designed as a distinct discovery & personalization workspace (not a duplicate Feed list)
 * that connects directly into 120fps filtered Briefs, For You ranking, and arXiv Radar.
 */
export function ExploreView({
  items,
  papers,
  watches,
  tasteProfile,
  savedArxivSet,
  likedSet,
  searchQuery,
  activeRoom: controlledRoom,
  onRoomChange,
  onSearchChange,
  onSaveItem,
  onToggleLike,
  onToggleFollowTopic,
  onCreateRadarWatch,
  onLaunchBriefsFilter,
  onOpenPaper,
  onSharePost,
}: ExploreViewProps) {
  const [internalRoom, setInternalRoom] = useState<BriefsFilter | null>(controlledRoom ?? null);
  const activeRoom = controlledRoom !== undefined ? controlledRoom : internalRoom;
  const [roomSubFilter, setRoomSubFilter] = useState<RoomSubFilter>('all');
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

  const frontierHubs = useMemo(
    () => buildFrontierHubs(items, briefingsById),
    [items, briefingsById],
  );

  const lensCounts = useMemo(() => {
    const counts: Record<SmartLensId, number> = {
      'open-code': 0,
      benchmarks: 0,
      'systems-infra': 0,
      surveys: 0,
    };
    for (const item of items) {
      const b = briefingsById.get(item.arxivId);
      for (const lens of SMART_LENSES) {
        if (matchesSmartLens(item, lens.id, b)) counts[lens.id] += 1;
      }
    }
    return counts;
  }, [items, briefingsById]);

  const activeLabs = useMemo(() => buildActiveLabs(items, 14), [items]);

  const followedTopicsCount = useMemo(
    () =>
      TOPIC_CATALOG.filter(
        (t) => t.id !== 'Tech & Labs' && (tasteProfile.topicWeights[t.id] ?? 0) >= 6,
      ).length,
    [tasteProfile.topicWeights],
  );

  const trimmedQuery = searchQuery.trim();
  const effectiveFilter: BriefsFilter | null = trimmedQuery
    ? { kind: 'search', value: trimmedQuery, label: `“${trimmedQuery}”` }
    : activeRoom;

  const roomBaseItems = useMemo(() => {
    if (!effectiveFilter) return [];
    return items
      .filter((item) => matchesBriefsFilter(item, briefingsById.get(item.arxivId), effectiveFilter))
      .sort((a, b) => {
        if (effectiveFilter.kind === 'lens' && effectiveFilter.value === 'open-code') {
          return (
            (b.githubStars ?? 0) - (a.githubStars ?? 0) ||
            b.upvotes - a.upvotes ||
            b.publishedDate.localeCompare(a.publishedDate)
          );
        }
        return (
          (b.deck ? 1 : 0) - (a.deck ? 1 : 0) ||
          b.upvotes - a.upvotes ||
          b.publishedDate.localeCompare(a.publishedDate)
        );
      });
  }, [effectiveFilter, items, briefingsById]);

  const roomItems = useMemo(() => {
    if (roomSubFilter === 'all') return roomBaseItems;
    if (roomSubFilter === 'code') return roomBaseItems.filter((it) => Boolean(it.githubRepo));
    return roomBaseItems.filter((it) =>
      hasMeasuredBenchmark(it, briefingsById.get(it.arxivId)),
    );
  }, [roomBaseItems, roomSubFilter, briefingsById]);

  const roomCodeCount = useMemo(
    () => roomBaseItems.filter((it) => Boolean(it.githubRepo)).length,
    [roomBaseItems],
  );
  const roomBenchCount = useMemo(
    () => roomBaseItems.filter((it) => hasMeasuredBenchmark(it, briefingsById.get(it.arxivId))).length,
    [roomBaseItems, briefingsById],
  );

  // Modal state & keyboard navigation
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

  const openRoom = (room: BriefsFilter) => {
    setInternalRoom(room);
    onRoomChange?.(room);
    setRoomSubFilter('all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeRoom = () => {
    setInternalRoom(null);
    onRoomChange?.(null);
    setRoomSubFilter('all');
    if (searchQuery) onSearchChange('');
  };

  // Room banner metadata (palette, subtitle, follow & radar watch status)
  const roomTopicMeta =
    effectiveFilter?.kind === 'topic'
      ? TOPIC_CATALOG.find((t) => t.id === effectiveFilter.value)
      : undefined;
  const roomLensMeta =
    effectiveFilter?.kind === 'lens'
      ? SMART_LENSES.find((l) => l.id === effectiveFilter.value)
      : undefined;

  const roomPalette = effectiveFilter
    ? getDeckPalette(
        roomTopicMeta?.paletteTopic ?? roomLensMeta?.paletteTopic ?? 'AI Research',
        `${effectiveFilter.kind}-${effectiveFilter.value}`,
      )
    : getDeckPalette('AI Research', 'topics');
  const roomDeckStyle = getDeckStyleVars(roomPalette) as CSSProperties;

  const canFollowRoom = Boolean(
    effectiveFilter?.kind === 'topic' && effectiveFilter.value !== 'Tech & Labs',
  );
  const isFollowingRoom = Boolean(
    canFollowRoom && effectiveFilter && (tasteProfile.topicWeights[effectiveFilter.value] ?? 0) >= 6,
  );

  const canWatchRoom = Boolean(
    effectiveFilter && (effectiveFilter.kind === 'topic' || effectiveFilter.kind === 'org'),
  );
  const isWatchingRoom = useMemo(() => {
    if (!effectiveFilter || !canWatchRoom) return false;
    const needle = effectiveFilter.value.toLowerCase();
    return watches.some(
      (w) =>
        w.enabled &&
        (w.name.toLowerCase().includes(needle) ||
          w.keywords.toLowerCase().includes(needle) ||
          w.authors.some((a) => a.toLowerCase() === needle)),
    );
  }, [effectiveFilter, canWatchRoom, watches]);

  const handleWatchRoom = () => {
    if (!effectiveFilter || isWatchingRoom) return;
    if (effectiveFilter.kind === 'topic' && roomTopicMeta) {
      onCreateRadarWatch({
        name: `${roomTopicMeta.label} Frontier`,
        enabled: true,
        categories: roomTopicMeta.radarCategories,
        keywords: roomTopicMeta.radarKeywords,
        authors: [],
        maxResults: 20,
        color: roomPalette.mark,
      });
    } else if (effectiveFilter.kind === 'org') {
      onCreateRadarWatch({
        name: effectiveFilter.label,
        enabled: true,
        categories: ['cs.AI', 'cs.LG', 'cs.CL', 'cs.CV'],
        keywords: effectiveFilter.label.toLowerCase(),
        authors: [],
        maxResults: 15,
        color: roomPalette.mark,
      });
    }
  };

  return (
    <div className="topics-workspace">
      {/* Compact Search & Telemetry Header */}
      <header className="topics-header">
        <div className="topics-header-top">
          <div>
            <h1 className="topics-title">Topics</h1>
            <p className="topics-subtitle">
              {frontierHubs.length} frontiers · {items.length} briefings
              {followedTopicsCount > 0
                ? ` · ${followedTopicsCount} boosted in For You`
                : ' · Follow any topic to tune For You'}
            </p>
          </div>
        </div>

        <div className="explore-search-wrap">
          <Search size={16} className="explore-search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            className="explore-search-input"
            placeholder="Search papers, benchmarks, labs, authors, or arXiv IDs…"
            aria-label="Search topics and briefings"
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
      </header>

      {/* STATE 1: Visual Frontier Map + Smart Lenses + Active Labs */}
      {!effectiveFilter ? (
        <div className="topics-hub-body">
          {/* Section 1: Visual Jewel Frontier Hubs */}
          <section className="topics-section" aria-labelledby="topics-frontiers-heading">
            <div className="topics-section-head">
              <h2 id="topics-frontiers-heading" className="topics-section-title">
                Research &amp; Tech Frontiers
              </h2>
              <span className="topics-section-hint">Tap to open · Follow tunes For You</span>
            </div>

            <div className="frontier-grid" role="list">
              {frontierHubs.map((hub) => {
                const pal = getDeckPalette(hub.meta.paletteTopic, `hub-${hub.meta.id}`);
                const hubStyle = getDeckStyleVars(pal) as CSSProperties;
                const followable = hub.meta.id !== 'Tech & Labs';
                const isFollowed =
                  followable && (tasteProfile.topicWeights[hub.meta.id] ?? 0) >= 6;
                const filterObj: BriefsFilter = {
                  kind: 'topic',
                  value: hub.meta.id,
                  label: hub.meta.label,
                };

                return (
                  <article
                    key={hub.meta.id}
                    role="listitem"
                    className="frontier-card"
                    style={hubStyle}
                    onClick={() => openRoom(filterObj)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openRoom(filterObj);
                      }
                    }}
                    tabIndex={0}
                    aria-label={`${hub.meta.label}: ${hub.items.length} briefings`}
                  >
                    <DeckCoverArt motif={pal.motif} seedKey={`hub-${hub.meta.id}`} />

                    <div className="frontier-card-inner">
                      <div className="frontier-card-top">
                        <div className="frontier-title-group">
                          <h3 className="frontier-card-name">{hub.meta.label}</h3>
                          <span className="frontier-card-count">{hub.items.length}</span>
                        </div>

                        {followable && (
                          <button
                            type="button"
                            className={`frontier-follow-btn ${isFollowed ? 'active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFollowTopic(hub.meta.id);
                            }}
                            aria-pressed={isFollowed}
                            title={
                              isFollowed
                                ? `Following ${hub.meta.label} in For You`
                                : `Boost ${hub.meta.label} in For You`
                            }
                          >
                            {isFollowed ? <Check size={12} strokeWidth={2.5} /> : <Plus size={12} strokeWidth={2.4} />}
                            <span>{isFollowed ? 'Following' : 'Follow'}</span>
                          </button>
                        )}
                      </div>

                      <div className="frontier-lead">
                        {hub.leadMetric && (
                          <span className="frontier-lead-metric">{hub.leadMetric.value}</span>
                        )}
                        <p className="frontier-lead-title">{hub.leadHeadline}</p>
                      </div>

                      <div className="frontier-card-foot">
                        <span className="frontier-card-stats">
                          {hub.codeCount > 0 ? `${hub.codeCount} code` : `${hub.items.length} briefs`}
                          {hub.benchmarkCount > 0 && (
                            <span className="frontier-stat-extra">
                              {' '}
                              · {hub.benchmarkCount} benchmarks
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          className="frontier-swipe-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            onLaunchBriefsFilter(filterObj);
                          }}
                          aria-label={`Swipe ${hub.meta.label} in Briefs`}
                        >
                          <Layers size={12} />
                          <span>Swipe</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Section 2: Smart Lenses (Unique Slices Feed/Briefs Don't Offer) */}
          <section className="topics-section" aria-labelledby="topics-lenses-heading">
            <div className="topics-section-head">
              <h2 id="topics-lenses-heading" className="topics-section-title">
                Smart Lenses
              </h2>
              <span className="topics-section-hint">High-signal cuts across all feeds</span>
            </div>

            <div className="lenses-grid">
              {SMART_LENSES.map((lens) => {
                const count = lensCounts[lens.id];
                const pal = getDeckPalette(lens.paletteTopic, lens.paletteSeed);
                const lensStyle = getDeckStyleVars(pal) as CSSProperties;
                return (
                  <button
                    key={lens.id}
                    type="button"
                    className="lens-card"
                    style={lensStyle}
                    disabled={count === 0}
                    onClick={() =>
                      openRoom({ kind: 'lens', value: lens.id, label: lens.label })
                    }
                  >
                    <div className="lens-card-top">
                      <span className="lens-icon-box" aria-hidden="true">
                        <LensIcon id={lens.id} />
                      </span>
                      <span className="lens-count">{count}</span>
                    </div>
                    <strong className="lens-label">{lens.label}</strong>
                    <span className="lens-sub">{lens.subtitle}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 3: Active Labs & Sources */}
          {activeLabs.length > 0 && (
            <section className="topics-section" aria-labelledby="topics-labs-heading">
              <div className="topics-section-head">
                <h2 id="topics-labs-heading" className="topics-section-title">
                  Active Labs &amp; Sources
                </h2>
                <span className="topics-section-hint">Filter by publisher or research lab</span>
              </div>

              <div className="labs-cloud">
                {activeLabs.map((lab) => (
                  <button
                    key={lab.name}
                    type="button"
                    className="lab-chip"
                    onClick={() =>
                      openRoom({ kind: 'org', value: lab.name, label: lab.name })
                    }
                  >
                    <span
                      className={`lab-chip-dot ${lab.isTechSource ? 'is-tech' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="lab-chip-name">{lab.name}</span>
                    <span className="lab-chip-count">{lab.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* STATE 2 & 3: Focused Topic / Lens / Lab Room or Instant Search Results */
        <div className="topic-room">
          <section className="topic-room-banner" style={roomDeckStyle}>
            <DeckCoverArt
              motif={roomPalette.motif}
              seedKey={`room-${effectiveFilter.kind}-${effectiveFilter.value}`}
            />
            <div className="topic-room-banner-inner">
              <div className="topic-room-banner-top">
                <button
                  type="button"
                  className="topic-room-back"
                  onClick={closeRoom}
                >
                  <ArrowLeft size={14} />
                  <span>All Topics</span>
                </button>
                <span className="topic-room-meta-pill">
                  {roomBaseItems.length} {roomBaseItems.length === 1 ? 'brief' : 'briefs'}
                  {roomCodeCount > 0 ? ` · ${roomCodeCount} with code` : ''}
                </span>
              </div>

              <div className="topic-room-heading-block">
                <h2 className="topic-room-title">
                  {effectiveFilter.kind === 'search'
                    ? `Results for ${effectiveFilter.label}`
                    : effectiveFilter.label}
                </h2>
                <p className="topic-room-sub">
                  {roomTopicMeta?.subtitle ??
                    roomLensMeta?.subtitle ??
                    (effectiveFilter.kind === 'org'
                      ? `Latest briefings from ${effectiveFilter.label}`
                      : 'Matching titles, metrics, labs, and arXiv IDs')}
                </p>
              </div>

              <div className="topic-room-actions">
                {roomBaseItems.length > 0 && (
                  <button
                    type="button"
                    className="topic-room-cta topic-room-cta--primary"
                    onClick={() => onLaunchBriefsFilter(effectiveFilter)}
                  >
                    <Layers size={14} />
                    <span>Swipe {roomBaseItems.length} in Briefs</span>
                  </button>
                )}

                {canFollowRoom && (
                  <button
                    type="button"
                    className={`topic-room-cta ${isFollowingRoom ? 'is-active' : ''}`}
                    onClick={() => onToggleFollowTopic(effectiveFilter.value)}
                  >
                    {isFollowingRoom ? <Check size={14} /> : <Plus size={14} />}
                    <span>{isFollowingRoom ? 'Following in For You' : 'Follow in For You'}</span>
                  </button>
                )}

                {canWatchRoom && (
                  <button
                    type="button"
                    className={`topic-room-cta ${isWatchingRoom ? 'is-active' : ''}`}
                    disabled={isWatchingRoom}
                    onClick={handleWatchRoom}
                  >
                    <Radar size={14} />
                    <span>{isWatchingRoom ? 'Watched in Radar' : 'Watch in Radar'}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Compact Sub-Filter Bar inside Room */}
          {roomBaseItems.length > 2 &&
            effectiveFilter.kind !== 'lens' &&
            (roomCodeCount > 0 || roomBenchCount > 0) && (
              <div className="room-subfilters" role="tablist" aria-label="Refine topic">
                <button
                  type="button"
                  role="tab"
                  aria-selected={roomSubFilter === 'all'}
                  className={`explore-chip ${roomSubFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setRoomSubFilter('all')}
                >
                  All ({roomBaseItems.length})
                </button>
                {roomCodeCount > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomSubFilter === 'code'}
                    className={`explore-chip ${roomSubFilter === 'code' ? 'active' : ''}`}
                    onClick={() => setRoomSubFilter('code')}
                  >
                    Open Code ({roomCodeCount})
                  </button>
                )}
                {roomBenchCount > 0 && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomSubFilter === 'benchmarks'}
                    className={`explore-chip ${roomSubFilter === 'benchmarks' ? 'active' : ''}`}
                    onClick={() => setRoomSubFilter('benchmarks')}
                  >
                    Benchmarks ({roomBenchCount})
                  </button>
                )}
              </div>
            )}

          {roomItems.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 20 }}>
              <h3>No matching briefings</h3>
              <p>Try a broader query or return to all frontiers.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={closeRoom}>
                Back to Topics
              </button>
            </div>
          ) : (
            <div className="room-list" role="list" aria-label="Topic briefings">
              {roomItems.map((item) => {
                const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
                const pal = getDeckPalette(item.topic, item.arxivId);
                const rowStyle = getDeckStyleVars(pal) as CSSProperties;
                const isTech = isTechFeedItem(item);
                const slideCount =
                  item.deck?.slides.length ??
                  Math.max(1, buildCarouselSlides({ ...briefing, visuals: [] }).length);
                const creator = item.orgName || item.sourceName || item.authors[0] || UNKNOWN_CREATOR;
                const headline = briefing.hookHeadline || stripLatex(item.title);
                const gist = briefing.gist || item.aiSummary || item.abstract;

                return (
                  <button
                    key={item.arxivId}
                    type="button"
                    role="listitem"
                    className="room-row"
                    style={rowStyle}
                    onClick={() => openModalFor(item.arxivId)}
                  >
                    <div className="room-row-main">
                      <div className="room-row-meta-top">
                        <span className="room-row-kind">
                          <span className="topic-card-dot" aria-hidden="true" />
                          {isTech ? 'TECH' : 'PAPER'} · {item.topic}
                        </span>
                        <span className="room-row-right-meta">
                          {slideCount} slides · ↑ {item.upvotes} · {formatRelativeAge(item.publishedDate)}
                        </span>
                      </div>

                      <h3 className="room-row-title">{headline}</h3>

                      {gist && <p className="room-row-gist">{gist}</p>}

                      <div className="room-row-tags">
                        <span className="room-row-creator">{creator}</span>
                        {briefing.metric && (
                          <span className="room-row-metric">{briefing.metric.value}</span>
                        )}
                        {item.githubRepo && (
                          <span className="room-row-code">
                            <Code2 size={11} />
                            {item.githubStars && item.githubStars > 0
                              ? formatCompactStars(item.githubStars)
                              : 'Code'}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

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
                    if (el.clientWidth > 0) {
                      const next = Math.round(el.scrollLeft / el.clientWidth);
                      if (next !== modalSlideIdx) setModalSlideIdx(next);
                    }
                  }}
                >
                  {modalSlides.map((sl, sIdx) => (
                    <div key={sIdx} className="post-carousel-slide">
                      <PaperSlide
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
                    </div>
                  ))}
                </div>
              </div>

              <footer className="explore-modal-actions">
                <div className="explore-modal-actions-left">
                  <button
                    type="button"
                    className={`post-action-btn ${isLiked ? 'active' : ''}`}
                    onClick={() => onToggleLike(modalItem.arxivId)}
                    aria-label="Upvote"
                  >
                    <ArrowUp size={17} strokeWidth={2} />
                    <span>{modalItem.upvotes + (isLiked ? 1 : 0)}</span>
                  </button>

                  <a
                    href={isTechFeedItem(modalItem) ? modalItem.url : modalItem.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="post-action-btn"
                    title={isTechFeedItem(modalItem) ? 'Read article' : 'Open PDF'}
                  >
                    {isTechFeedItem(modalItem) ? (
                      <ExternalLink size={16} />
                    ) : (
                      <FileText size={16} />
                    )}
                  </a>

                  {modalItem.githubRepo && (
                    <a
                      href={modalItem.githubRepo}
                      target="_blank"
                      rel="noreferrer"
                      className="post-action-btn"
                      title="Open Code"
                    >
                      <Code2 size={16} />
                    </a>
                  )}

                  {onSharePost && (
                    <button
                      type="button"
                      className="post-action-btn"
                      onClick={() => onSharePost(modalItem, modalSlideIdx, modalSlides.length)}
                      aria-label="Share briefing"
                    >
                      <Share2 size={16} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={`post-action-btn ${isSaved ? 'active' : ''}`}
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
