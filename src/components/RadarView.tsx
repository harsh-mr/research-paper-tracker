import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Copy,
  EyeOff,
  ExternalLink,
  FileText,
  Radar,
  RefreshCw,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import {
  STATUS_LABELS,
  type Collection,
  type Paper,
  type RadarEntry,
  type RadarRefreshProgress,
  type RadarWatch,
  type ReadingStatus,
} from '../types/paper';
import { SUGGESTED_RADAR_WATCHES } from '../data/seedData';
import { exportDigestMarkdown, generateBibtexKey, paperToBibtex } from '../services/bibtex';
import { deriveRadarStatus } from '../services/radarStatus';
import { recordReadingMetric } from '../services/readingMetrics';
import { matchesParsedSearchQuery, parseSearchQuery } from '../services/searchQuery';
import { radarEntryToShareablePost, type ShareablePost } from '../services/sharePost';
import { normalizeArxivId } from '../services/trendingApi';
import type { AddPaperOptions } from '../state/useTrackerStore';
import { SectionSearchBar } from './SectionSearchBar';

export interface RadarViewProps {
  entries: RadarEntry[];
  watches: RadarWatch[];
  collections: Collection[];
  papers: Paper[];
  savedArxivSet: Set<string>;
  dismissedSet: Set<string>;
  searchQuery: string;
  lastDigestSeenAt?: string;
  radarProgress: RadarRefreshProgress;
  isModalOpen: boolean;
  onRefreshRadar: (watchId?: string) => void;
  onSaveEntry: (entry: RadarEntry, options?: AddPaperOptions) => void;
  onDismissEntry: (arxivId: string) => void;
  onUndismissEntry: (arxivId: string) => void;
  onOpenPaper: (paperId: string) => void;
  onOpenWatches: () => void;
  onMarkDigestSeen: () => void;
  onSharePost?: (target: ShareablePost) => void;
  onNotify: (message: string) => void;
  onSearchChange?: (value: string) => void;
  desktopSearchInputRef?: React.RefObject<HTMLInputElement | null>;
  lastRadarRefreshAt?: string;
  radarSetupCompleted?: boolean;
  isOnline?: boolean;
  onRetryFailedWatches?: () => void;
  onCompleteRadarSetup?: (
    watches: Array<Omit<RadarWatch, 'id'> & { id?: string }>,
    options?: { scanNow?: boolean },
  ) => void;
  onSkipRadarSetup?: () => void;
  onOpenImportWithInput?: (rawInput: string) => void;
}

function canonicalEntryKey(arxivId: string): string {
  return normalizeArxivId(arxivId) || arxivId.trim().toLowerCase();
}

function daysSince(dateStr: string): number {
  const ts = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(ts)) return 999;
  return Math.floor((Date.now() - ts) / 86_400_000);
}

function formatAuthors(authors: string[]): string {
  if (authors.length === 0) return 'Unknown authors';
  if (authors.length <= 4) return authors.join(', ');
  return `${authors.slice(0, 4).join(', ')} +${authors.length - 4}`;
}

export function RadarView({
  entries,
  watches,
  collections,
  papers,
  savedArxivSet,
  dismissedSet,
  searchQuery = '',
  lastDigestSeenAt,
  radarProgress,
  isModalOpen,
  onRefreshRadar,
  onSaveEntry,
  onDismissEntry,
  onUndismissEntry,
  onOpenPaper,
  onOpenWatches,
  onMarkDigestSeen,
  onSharePost,
  onNotify,
  onSearchChange,
  desktopSearchInputRef,
  lastRadarRefreshAt,
  radarSetupCompleted = true,
  isOnline = true,
  onRetryFailedWatches,
  onCompleteRadarSetup,
  onSkipRadarSetup,
  onOpenImportWithInput,
}: RadarViewProps) {
  const [selectedWatchId, setSelectedWatchId] = useState<string>('all');
  const [onlyNew, setOnlyNew] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [previewEntry, setPreviewEntry] = useState<RadarEntry | null>(null);
  const [saveStatus, setSaveStatus] = useState<ReadingStatus>('to_read');
  const [saveCollectionId, setSaveCollectionId] = useState<string>('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [selectedSetupIds, setSelectedSetupIds] = useState<Record<string, boolean>>(() => {
    const firstId = SUGGESTED_RADAR_WATCHES[0]?.id;
    return firstId ? { [firstId]: true } : {};
  });
  const [setupKeywords, setSetupKeywords] = useState<Record<string, string>>(() =>
    Object.fromEntries(SUGGESTED_RADAR_WATCHES.map((w) => [w.id, w.keywords])),
  );

  const previewPaneRef = useRef<HTMLElement | null>(null);
  const lastNoResultsKeyRef = useRef<string>('');

  useEffect(() => {
    recordReadingMetric({ event: 'discovery_entry', surface: 'radar' });
  }, []);

  useEffect(() => {
    if (previewPaneRef.current) {
      previewPaneRef.current.scrollTop = 0;
    }
  }, [previewEntry?.arxivId]);

  // Deduplicate incoming entries by canonical arXiv ID so counts and lists stay consistent.
  const dedupedEntries = useMemo(() => {
    const map = new Map<string, RadarEntry>();
    for (const entry of entries) {
      const key = canonicalEntryKey(entry.arxivId);
      if (!key) continue;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          ...entry,
          matchedWatchIds: Array.from(new Set(entry.matchedWatchIds)),
        });
        continue;
      }
      const mergedWatchIds = Array.from(
        new Set([...existing.matchedWatchIds, ...entry.matchedWatchIds]),
      );
      const earliestFirstSeen =
        existing.firstSeenAt && entry.firstSeenAt
          ? existing.firstSeenAt <= entry.firstSeenAt
            ? existing.firstSeenAt
            : entry.firstSeenAt
          : existing.firstSeenAt || entry.firstSeenAt;
      const mergedIsBaseline =
        existing.isBaseline === false || entry.isBaseline === false
          ? false
          : existing.isBaseline === true && entry.isBaseline === true
            ? true
            : existing.isBaseline ?? entry.isBaseline;
      const preferIncoming = Boolean(
        entry.updatedDate && existing.updatedDate && entry.updatedDate > existing.updatedDate,
      );
      map.set(key, {
        ...(preferIncoming ? entry : existing),
        matchedWatchIds: mergedWatchIds,
        firstSeenAt: earliestFirstSeen,
        ...(mergedIsBaseline !== undefined ? { isBaseline: mergedIsBaseline } : {}),
      });
    }
    return Array.from(map.values());
  }, [entries]);

  const savedCanonSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of savedArxivSet) {
      const canon = canonicalEntryKey(id);
      if (canon) set.add(canon);
    }
    for (const p of papers) {
      if (p.arxivId) {
        const canon = canonicalEntryKey(p.arxivId);
        if (canon) set.add(canon);
      }
    }
    return set;
  }, [savedArxivSet, papers]);

  const dismissedCanonMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const id of dismissedSet) {
      const canon = canonicalEntryKey(id);
      if (canon && !map.has(canon)) {
        map.set(canon, id);
      }
    }
    return map;
  }, [dismissedSet]);

  const isEntrySaved = (entry: RadarEntry): boolean =>
    savedArxivSet.has(entry.arxivId.toLowerCase()) ||
    savedCanonSet.has(canonicalEntryKey(entry.arxivId));

  const isEntryDismissed = (entry: RadarEntry): boolean =>
    dismissedSet.has(entry.arxivId) || dismissedCanonMap.has(canonicalEntryKey(entry.arxivId));

  const resolveDismissedId = (entry: RadarEntry): string =>
    dismissedSet.has(entry.arxivId)
      ? entry.arxivId
      : dismissedCanonMap.get(canonicalEntryKey(entry.arxivId)) ?? entry.arxivId;

  const findSavedPaper = (entry: RadarEntry): Paper | undefined => {
    const targetLower = entry.arxivId.toLowerCase();
    const targetCanon = canonicalEntryKey(entry.arxivId);
    return papers.find((p) => {
      if (!p.arxivId) return false;
      return (
        p.arxivId.toLowerCase() === targetLower ||
        canonicalEntryKey(p.arxivId) === targetCanon
      );
    });
  };

  const watchMap = useMemo(() => new Map(watches.map((w) => [w.id, w])), [watches]);
  const effectiveWatchId =
    selectedWatchId !== 'all' && watchMap.has(selectedWatchId) ? selectedWatchId : 'all';

  const radarSecondaryFilterCount = (onlyNew ? 1 : 0) + (showDismissed ? 1 : 0);
  const hasActiveRadarFilters =
    effectiveWatchId !== 'all' || onlyNew || showDismissed;

  const isEntryNew = (entry: RadarEntry): boolean => {
    if (entry.isBaseline) return false;
    if (
      savedArxivSet.has(entry.arxivId.toLowerCase()) ||
      savedCanonSet.has(canonicalEntryKey(entry.arxivId))
    ) {
      return false;
    }
    if (!lastDigestSeenAt) return true;
    return entry.firstSeenAt > lastDigestSeenAt;
  };

  const parsedQuery = useMemo(() => parseSearchQuery(searchQuery), [searchQuery]);

  const radarStatus = useMemo(
    () =>
      deriveRadarStatus({
        watches,
        entries: dedupedEntries,
        radarProgress,
        lastRadarRefreshAt,
        radarSetupCompleted,
        isOnline,
      }),
    [watches, dedupedEntries, radarProgress, lastRadarRefreshAt, radarSetupCompleted, isOnline],
  );

  const watchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of dedupedEntries) {
      const dismissed =
        dismissedSet.has(e.arxivId) || dismissedCanonMap.has(canonicalEntryKey(e.arxivId));
      if (showDismissed ? !dismissed : dismissed) continue;
      for (const wid of e.matchedWatchIds) {
        map.set(wid, (map.get(wid) ?? 0) + 1);
      }
    }
    return map;
  }, [dedupedEntries, dismissedSet, dismissedCanonMap, showDismissed]);

  const activeNonDismissedCount = useMemo(
    () =>
      dedupedEntries.filter(
        (e) =>
          !dismissedSet.has(e.arxivId) &&
          !dismissedCanonMap.has(canonicalEntryKey(e.arxivId)),
      ).length,
    [dedupedEntries, dismissedSet, dismissedCanonMap],
  );

  const matchesEntrySearch = (e: RadarEntry): boolean =>
    matchesParsedSearchQuery(
      {
        arxivId: e.arxivId,
        doi: e.doi,
        fields: [
          e.title,
          e.abstract,
          e.arxivId,
          e.doi,
          e.primaryCategory,
          e.url,
          e.pdfUrl,
          ...e.categories,
          ...e.authors,
          ...e.matchedWatchIds.map((wid) => watchMap.get(wid)?.name),
        ],
      },
      parsedQuery,
    );

  const filteredEntries = useMemo(() => {
    return dedupedEntries.filter((e) => {
      const isDismissed =
        dismissedSet.has(e.arxivId) || dismissedCanonMap.has(canonicalEntryKey(e.arxivId));
      if (showDismissed ? !isDismissed : isDismissed) return false;
      if (effectiveWatchId !== 'all' && !e.matchedWatchIds.includes(effectiveWatchId)) return false;
      if (onlyNew && !isEntryNew(e)) return false;
      return matchesEntrySearch(e);
    });
  }, [
    dedupedEntries,
    dismissedSet,
    dismissedCanonMap,
    showDismissed,
    effectiveWatchId,
    onlyNew,
    parsedQuery,
    lastDigestSeenAt,
    savedArxivSet,
    savedCanonSet,
    watchMap,
  ]);

  const matchingAnyFilterEntries = useMemo(() => {
    if (!parsedQuery.trimmed) return [];
    return dedupedEntries.filter((e) => matchesEntrySearch(e));
  }, [dedupedEntries, parsedQuery, watchMap]);

  useEffect(() => {
    if (parsedQuery.inputKind === 'empty' || filteredEntries.length > 0) {
      lastNoResultsKeyRef.current = '';
      return;
    }
    const key = `${parsedQuery.inputKind}:${parsedQuery.lower}:${effectiveWatchId}:${onlyNew}:${showDismissed}`;
    if (lastNoResultsKeyRef.current === key) return;
    lastNoResultsKeyRef.current = key;
    recordReadingMetric({
      event: 'no_results',
      surface: 'radar',
      inputType: parsedQuery.inputKind,
    });
  }, [parsedQuery, filteredEntries.length, effectiveWatchId, onlyNew, showDismissed]);

  const groupedEntries = useMemo(() => {
    const recent: RadarEntry[] = [];
    const week: RadarEntry[] = [];
    const earlier: RadarEntry[] = [];

    for (const entry of filteredEntries) {
      const age = daysSince(entry.publishedDate);
      if (age <= 2) recent.push(entry);
      else if (age <= 7) week.push(entry);
      else earlier.push(entry);
    }

    return [
      { key: 'recent', label: 'Last 48 Hours', items: recent },
      { key: 'week', label: 'This Week', items: week },
      { key: 'earlier', label: 'Earlier Releases', items: earlier },
    ].filter((g) => g.items.length > 0);
  }, [filteredEntries]);

  const flatVisible = useMemo(
    () => groupedEntries.flatMap((g) => g.items),
    [groupedEntries],
  );

  const handleSaveEntry = (entry: RadarEntry, options?: AddPaperOptions) => {
    const alreadySaved = isEntrySaved(entry);
    onSaveEntry(entry, options);
    if (!alreadySaved) {
      recordReadingMetric(
        { event: 'save_success', surface: 'radar' },
        { dedupeKey: canonicalEntryKey(entry.arxivId) },
      );
    }
  };

  // Keyboard triage shortcuts (j/k/s/x/o/p)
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

      if (flatVisible.length === 0) return;

      if (e.key === 'j') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(prev + 1, flatVisible.length - 1));
      } else if (e.key === 'k') {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(prev - 1, 0));
      } else if (focusedIndex >= 0 && focusedIndex < flatVisible.length) {
        const entry = flatVisible[focusedIndex];
        if (e.key === 's') {
          e.preventDefault();
          handleSaveEntry(entry);
        } else if (e.key === 'x') {
          e.preventDefault();
          if (isEntryDismissed(entry)) {
            onUndismissEntry(resolveDismissedId(entry));
          } else {
            onDismissEntry(entry.arxivId);
          }
        } else if (e.key === 'o' || e.key === 'Enter') {
          e.preventDefault();
          const existing = findSavedPaper(entry);
          if (existing) onOpenPaper(existing.id);
          else setPreviewEntry(entry);
        } else if (e.key === 'p' && entry.pdfUrl) {
          e.preventDefault();
          recordReadingMetric({ event: 'source_open', surface: 'radar' });
          window.open(entry.pdfUrl, '_blank', 'noopener,noreferrer');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    flatVisible,
    focusedIndex,
    isModalOpen,
    dismissedSet,
    dismissedCanonMap,
    savedArxivSet,
    savedCanonSet,
    papers,
    onSaveEntry,
    onDismissEntry,
    onUndismissEntry,
    onOpenPaper,
  ]);

  const copyEntryBibtex = async (entry: RadarEntry) => {
    const year = Number.parseInt(entry.publishedDate.slice(0, 4), 10) || new Date().getFullYear();
    const bib = paperToBibtex({
      title: entry.title,
      authors: entry.authors,
      year,
      venue: `arXiv (${entry.primaryCategory})`,
      arxivId: entry.arxivId,
      doi: entry.doi,
      url: entry.url,
      primaryCategory: entry.primaryCategory,
      bibtexKey: generateBibtexKey(entry.authors, year, entry.title),
    });
    await navigator.clipboard.writeText(bib);
    onNotify(`Copied BibTeX for arXiv:${entry.arxivId}`);
  };

  const handleCopyDigest = async () => {
    const md = exportDigestMarkdown(filteredEntries, watches);
    await navigator.clipboard.writeText(md);
    onNotify(`Copied Markdown digest (${filteredEntries.length} papers).`);
  };

  const openEntryOrPaper = (entry: RadarEntry) => {
    const saved = findSavedPaper(entry);
    if (saved) {
      setPreviewEntry(null);
      onOpenPaper(saved.id);
    } else {
      setPreviewEntry(entry);
    }
  };

  const resetRadarFilters = () => {
    setSelectedWatchId('all');
    setOnlyNew(false);
    setShowDismissed(false);
  };

  const clearSearchAndFilters = () => {
    onSearchChange?.('');
    resetRadarFilters();
  };

  const handleRetryFailed = () => {
    if (onRetryFailedWatches) {
      onRetryFailedWatches();
    } else {
      onRefreshRadar();
    }
  };

  const selectedSetupWatches = useMemo(
    () =>
      SUGGESTED_RADAR_WATCHES.filter((w) => Boolean(selectedSetupIds[w.id])).map((w) => ({
        id: w.id,
        name: w.name,
        categories: [...w.categories],
        keywords: (setupKeywords[w.id] ?? w.keywords).trim(),
        authors: [...w.authors],
        maxResults: w.maxResults,
        enabled: true,
        color: w.color,
        baselineEstablished: false,
      })),
    [selectedSetupIds, setupKeywords],
  );

  const handleCompleteSetup = () => {
    if (selectedSetupWatches.length === 0) return;
    onCompleteRadarSetup?.(selectedSetupWatches, { scanNow: true });
  };

  const unseenCount = filteredEntries.filter(isEntryNew).length;
  const hasSearchQuery = parsedQuery.trimmed.length > 0;
  const showSetupOnboarding = radarStatus.phase === 'setup' && !hasSearchQuery;
  const inlineScanningEmpty =
    radarStatus.phase === 'scanning' && dedupedEntries.length === 0 && !hasSearchQuery;
  const showTopStatusBanner =
    !inlineScanningEmpty &&
    (radarProgress.running || (!radarProgress.running && radarProgress.errors.length > 0));

  const renderEmptyState = () => {
    if (hasSearchQuery) {
      if (matchingAnyFilterEntries.length > 0) {
        const firstMatch = matchingAnyFilterEntries[0];
        const hiddenBecauseDismissed = !showDismissed && isEntryDismissed(firstMatch);
        const hiddenBecauseActiveOnly = showDismissed && !isEntryDismissed(firstMatch);
        const hiddenBecauseOnlyNew = onlyNew && !isEntryNew(firstMatch);
        const hiddenReason = hiddenBecauseDismissed
          ? 'This match is currently in your Dismissed list.'
          : hiddenBecauseActiveOnly
            ? 'This match is in your active digest (Dismissed view is currently active).'
            : hiddenBecauseOnlyNew
              ? 'Only Unseen is enabled, which hides seen or Baseline matches.'
              : 'This match belongs to another Radar watch.';

        return (
          <div className="empty-state">
            <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
              {parsedQuery.arxivId
                ? `arXiv:${parsedQuery.arxivId} is hidden by your Radar filters`
                : 'Match hidden by current Radar filters'}
            </h2>
            <p style={{ maxWidth: '50ch', fontSize: '0.9rem' }}>{hiddenReason}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
              <button type="button" className="btn btn-primary" onClick={resetRadarFilters}>
                <span>Reset Radar filters</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onSearchChange?.('')}
              >
                <span>Clear search</span>
              </button>
            </div>
          </div>
        );
      }

      if (parsedQuery.canonicalPaperId) {
        const importLabel = parsedQuery.arxivId
          ? `Import arXiv:${parsedQuery.arxivId}`
          : 'Import paper';
        const arxivHref = parsedQuery.arxivId
          ? `https://arxiv.org/abs/${encodeURIComponent(parsedQuery.arxivId)}`
          : null;

        return (
          <div className="empty-state">
            <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
              {parsedQuery.arxivId
                ? `arXiv:${parsedQuery.arxivId} is not in your Radar matches`
                : 'Paper is not in your Radar matches'}
            </h2>
            <p style={{ maxWidth: '52ch', fontSize: '0.9rem' }}>
              Radar tracks recent releases matching your configured watches. Import this paper directly
              to preview or save it, or open it on arXiv.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onOpenImportWithInput?.(searchQuery.trim())}
              >
                <BookmarkPlus size={15} strokeWidth={1.75} />
                <span>{importLabel}</span>
              </button>
              {arxivHref && (
                <a
                  href={arxivHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn"
                  onClick={() => recordReadingMetric({ event: 'source_open', surface: 'radar' })}
                >
                  <ExternalLink size={14} strokeWidth={1.75} />
                  <span>Open on arXiv</span>
                </a>
              )}
              <button type="button" className="btn" onClick={() => onSearchChange?.('')}>
                <span>Clear search</span>
              </button>
              {hasActiveRadarFilters && (
                <button type="button" className="btn btn-ghost" onClick={clearSearchAndFilters}>
                  <span>Reset Radar filters</span>
                </button>
              )}
            </div>
          </div>
        );
      }

      return (
        <div className="empty-state">
          <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            No Radar matches for &ldquo;{parsedQuery.trimmed}&rdquo;
          </h2>
          <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
            Try another keyword, paste an arXiv link or ID, or adjust your active Radar filters.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn btn-primary" onClick={() => onSearchChange?.('')}>
              <span>Clear search</span>
            </button>
            {hasActiveRadarFilters && (
              <button type="button" className="btn" onClick={clearSearchAndFilters}>
                <span>Clear search &amp; filters</span>
              </button>
            )}
            <button type="button" className="btn" onClick={onOpenWatches}>
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>Configure Watches</span>
            </button>
          </div>
        </div>
      );
    }

    if (inlineScanningEmpty) {
      return (
        <div className="empty-state" role="status" aria-live="polite">
          <RefreshCw
            size={28}
            strokeWidth={1.75}
            className="spin-icon"
            style={{ color: 'var(--accent)' }}
            aria-hidden="true"
          />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            Scanning <strong>{radarProgress.currentWatchName || 'arXiv'}</strong> (
            {radarProgress.completed} of {radarProgress.total} watches)…
          </h2>
          <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
            Pulling recent matching preprints from arXiv. Matches will appear here as each watch
            finishes.
          </p>
        </div>
      );
    }

    if (radarStatus.phase === 'failed_empty') {
      return (
        <div className="empty-state">
          <AlertCircle size={28} strokeWidth={1.6} style={{ color: 'var(--danger-ink)' }} aria-hidden="true" />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            Unable to load arXiv Radar matches
          </h2>
          <p style={{ maxWidth: '50ch', fontSize: '0.9rem' }}>
            Every active watch scan failed on the last attempt. Retry the failed watches above or
            review your watch queries.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn" onClick={onOpenWatches}>
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>Configure Watches</span>
            </button>
          </div>
        </div>
      );
    }

    if (radarStatus.phase === 'offline_empty') {
      return (
        <div className="empty-state">
          <WifiOff size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            You are offline
          </h2>
          <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
            Reconnect to the internet to scan arXiv across your configured Radar watches.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn" onClick={onOpenWatches}>
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>Configure Watches</span>
            </button>
          </div>
        </div>
      );
    }

    if (radarStatus.phase === 'no_watches') {
      const hasPausedWatches = watches.length > 0;
      return (
        <div className="empty-state">
          <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            {hasPausedWatches ? 'All Radar watches are paused' : 'No Radar watches configured'}
          </h2>
          <p style={{ maxWidth: '50ch', fontSize: '0.9rem' }}>
            {hasPausedWatches
              ? 'Enable at least one watch in Radar Watches to scan arXiv for new preprints.'
              : 'Create an arXiv Radar watch with your preferred categories, keywords, or authors to start scanning.'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn btn-primary" onClick={onOpenWatches}>
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>Configure Watches</span>
            </button>
          </div>
        </div>
      );
    }

    if (radarStatus.phase === 'never_scanned') {
      return (
        <div className="empty-state">
          <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            Your Radar Digest is ready to scan
          </h2>
          <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
            Pull the latest arXiv releases across your active Radar watches. Your first scan builds a
            readable baseline without flooding your unread count.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onRefreshRadar()}
              disabled={radarProgress.running}
            >
              <RefreshCw size={15} strokeWidth={1.75} />
              <span>Scan arXiv Now</span>
            </button>
            <button type="button" className="btn" onClick={onOpenWatches}>
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>Configure Watches</span>
            </button>
          </div>
        </div>
      );
    }

    if (radarStatus.phase === 'empty_success') {
      return (
        <div className="empty-state">
          <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            No matching preprints found yet
          </h2>
          <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
            Your latest scan completed with no matching arXiv releases. Broaden your watch keywords
            or categories, or scan again later.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onRefreshRadar()}
              disabled={radarProgress.running}
            >
              <RefreshCw size={15} strokeWidth={1.75} />
              <span>Scan arXiv Now</span>
            </button>
            <button type="button" className="btn" onClick={onOpenWatches}>
              <SlidersHorizontal size={15} strokeWidth={1.75} />
              <span>Configure Watches</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="empty-state">
        <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} aria-hidden="true" />
        <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
          {showDismissed ? 'No dismissed papers' : 'No matching papers in this filter'}
        </h2>
        <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
          {showDismissed
            ? 'Papers you dismiss from Radar appear here so you can restore them anytime.'
            : 'Try switching watches, turning off Only Unseen, or adjusting your Radar Watch queries.'}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 }}>
          {hasActiveRadarFilters && (
            <button type="button" className="btn btn-primary" onClick={resetRadarFilters}>
              <span>Reset Radar filters</span>
            </button>
          )}
          <button type="button" className="btn" onClick={onOpenWatches}>
            <SlidersHorizontal size={15} strokeWidth={1.75} />
            <span>Configure Watches</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      <div className="main-scroll">
        <SectionSearchBar
          id="radar-search-input"
          sectionLabel="Radar"
          placeholder="Search Radar matches or paste arXiv link…"
          ariaLabel="Search Radar matches"
          value={searchQuery}
          resultCount={filteredEntries.length}
          totalCount={dedupedEntries.length}
          inputRef={desktopSearchInputRef}
          onChange={(v) => onSearchChange?.(v)}
          onClear={() => onSearchChange?.('')}
        />

        {!showSetupOnboarding && (
          <div className="filter-strip">
            <div className="filter-strip-primary">
              <div className="filter-pills" role="group" aria-label="Filter by Radar Watch">
                <button
                  type="button"
                  className={`filter-pill ${effectiveWatchId === 'all' ? 'active' : ''}`}
                  onClick={() => setSelectedWatchId('all')}
                >
                  <span>All Watches</span>
                  <span className="mono">{activeNonDismissedCount}</span>
                </button>
                {watches.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className={`filter-pill ${effectiveWatchId === w.id ? 'active' : ''}`}
                    onClick={() => setSelectedWatchId(w.id)}
                  >
                    <span className="watch-dot" style={{ backgroundColor: w.color }} />
                    <span>{w.name}</span>
                    <span className="mono">{watchCounts.get(w.id) ?? 0}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`mobile-filter-toggle ${
                  mobileFiltersOpen || radarSecondaryFilterCount > 0 ? 'active' : ''
                }`}
                aria-expanded={mobileFiltersOpen}
                onClick={() => setMobileFiltersOpen((v) => !v)}
              >
                <SlidersHorizontal size={14} />
                <span>Filters</span>
                {radarSecondaryFilterCount > 0 && (
                  <span className="mobile-filter-count">{radarSecondaryFilterCount}</span>
                )}
              </button>
            </div>

            <div className={`filter-controls ${mobileFiltersOpen ? 'mobile-open' : ''}`}>
              <button
                type="button"
                className={`filter-pill ${onlyNew ? 'active' : ''}`}
                onClick={() => setOnlyNew((v) => !v)}
              >
                <span>Only Unseen</span>
              </button>
              <button
                type="button"
                className={`filter-pill ${showDismissed ? 'active' : ''}`}
                onClick={() => setShowDismissed((v) => !v)}
              >
                <span>Dismissed ({dismissedCanonMap.size || dismissedSet.size})</span>
              </button>
              {unseenCount > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onMarkDigestSeen}
                  title="Mark current radar entries as seen"
                >
                  <Check size={14} strokeWidth={1.75} />
                  <span>Catch Up</span>
                </button>
              )}
              {filteredEntries.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleCopyDigest}
                  title="Copy visible digest as Markdown"
                >
                  <Copy size={14} strokeWidth={1.75} />
                  <span>Copy Digest</span>
                </button>
              )}
            </div>
          </div>
        )}

        {showTopStatusBanner && (
          <div
            className={`status-banner ${
              !radarProgress.running && radarProgress.errors.length > 0 ? 'error-banner' : ''
            }`}
            role="status"
            aria-live="polite"
            style={{ flexWrap: 'wrap' }}
          >
            {radarProgress.running ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <RefreshCw
                  size={15}
                  strokeWidth={1.75}
                  className="spin-icon"
                  style={{ color: 'var(--accent)' }}
                  aria-hidden="true"
                />
                <span>
                  Scanning <strong>{radarProgress.currentWatchName || 'arXiv'}</strong> (
                  {radarProgress.completed} of {radarProgress.total} watches)…
                  {radarProgress.errors.length > 0
                    ? ` · ${radarProgress.errors.length} failed`
                    : ''}
                </span>
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    minWidth: 0,
                    flex: 1,
                  }}
                >
                  <AlertCircle
                    size={16}
                    strokeWidth={1.75}
                    style={{ flexShrink: 0, marginTop: 2 }}
                    aria-hidden="true"
                  />
                  <div style={{ minWidth: 0 }}>
                    <div>
                      <strong>
                        {radarProgress.errors.length} watch scan
                        {radarProgress.errors.length === 1 ? '' : 's'} failed
                      </strong>
                      {dedupedEntries.length > 0
                        ? ' — previously fetched papers remain visible below.'
                        : '.'}
                    </div>
                    <ul
                      className="radar-failed-list"
                      style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: '0.82rem' }}
                    >
                      {radarProgress.errors.map((err) => (
                        <li key={err.watchId}>
                          {err.watchName}: {err.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={handleRetryFailed}
                  >
                    <RefreshCw size={13} strokeWidth={1.75} />
                    <span>Retry failed watches</span>
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => onRefreshRadar()}>
                    <span>Scan all</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {showSetupOnboarding ? (
          <section
            className="radar-setup-card"
            aria-label="Set up arXiv Radar"
            style={{
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)',
              padding: '20px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <Radar
                size={24}
                strokeWidth={1.7}
                style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 2 }}
                aria-hidden="true"
              />
              <div>
                <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.18rem', margin: 0 }}>
                  Set up your arXiv Radar
                </h2>
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: '0.9rem',
                    color: 'var(--ink-secondary)',
                    lineHeight: 1.5,
                  }}
                >
                  Choose one or more starter watches to track fresh arXiv preprints automatically.
                </p>
              </div>
            </div>

            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
                background: 'var(--surface-subtle)',
                fontSize: '0.83rem',
                lineHeight: 1.5,
                color: 'var(--ink-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <p style={{ margin: 0 }}>
                <strong>Watch arXiv vs Follow:</strong> <strong>Watch arXiv</strong> fetches live
                arXiv preprints into Radar, whereas <strong>Follow</strong> in Topics only boosts a
                topic in your Feed and Briefs.
              </p>
              <p style={{ margin: 0 }}>
                <strong>Baseline &amp; auto-sync cadence:</strong> Your first scan builds a readable{' '}
                <strong>Baseline</strong> without flooding your unread count — only newer releases
                afterward count as unread. Enabled watches auto-sync on your configured cadence
                (default every 12 hours, adjustable in Radar Watches).
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {SUGGESTED_RADAR_WATCHES.map((watch) => {
                const checked = Boolean(selectedSetupIds[watch.id]);
                const kwValue = setupKeywords[watch.id] ?? '';
                return (
                  <div
                    key={watch.id}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      border: checked ? '1px solid var(--accent-border)' : '1px solid var(--border)',
                      background: checked ? 'var(--accent-soft)' : 'var(--surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 9,
                        cursor: 'pointer',
                        fontWeight: 620,
                        fontSize: '0.94rem',
                        color: 'var(--ink)',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedSetupIds((prev) => ({
                            ...prev,
                            [watch.id]: e.target.checked,
                          }))
                        }
                      />
                      <span
                        className="watch-dot"
                        style={{ backgroundColor: watch.color }}
                        aria-hidden="true"
                      />
                      <span>{watch.name}</span>
                    </label>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, paddingLeft: 24 }}>
                      {watch.categories.map((cat) => (
                        <span key={cat} className="mono-chip">
                          {cat}
                        </span>
                      ))}
                    </div>

                    <div style={{ paddingLeft: 24 }}>
                      <label
                        htmlFor={`radar-setup-kw-${watch.id}`}
                        style={{
                          display: 'block',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          color: 'var(--ink-muted)',
                          marginBottom: 4,
                        }}
                      >
                        Keywords (optional, comma-separated)
                      </label>
                      <input
                        id={`radar-setup-kw-${watch.id}`}
                        type="text"
                        className="input"
                        value={kwValue}
                        placeholder="e.g. agent, reasoning, speculative decoding"
                        onChange={(e) =>
                          setSetupKeywords((prev) => ({
                            ...prev,
                            [watch.id]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedSetupWatches.length === 0}
                onClick={handleCompleteSetup}
              >
                <Radar size={15} strokeWidth={1.75} />
                <span>Start watching selected</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onSkipRadarSetup?.()}
              >
                <span>Skip for now</span>
              </button>
              <button type="button" className="btn btn-ghost" onClick={onOpenWatches}>
                <SlidersHorizontal size={14} strokeWidth={1.75} />
                <span>Custom Watch</span>
              </button>
            </div>
          </section>
        ) : groupedEntries.length === 0 ? (
          renderEmptyState()
        ) : (
          groupedEntries.map((group) => (
            <section key={group.key} className="digest-group">
              <div className="digest-group-header">
                <h2 className="digest-group-title">{group.label}</h2>
                <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  {group.items.length} release{group.items.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="register-list" style={{ marginTop: 8 }}>
                {group.items.map((entry) => {
                  const savedPaper = findSavedPaper(entry);
                  const isSaved = Boolean(savedPaper);
                  const isDismissed = isEntryDismissed(entry);
                  const entryKey = canonicalEntryKey(entry.arxivId);
                  const isExpanded = Boolean(expandedIds[entry.arxivId] || expandedIds[entryKey]);
                  const flatIdx = flatVisible.indexOf(entry);
                  const isKbFocused = flatIdx === focusedIndex;

                  return (
                    <article
                      key={entryKey}
                      className={`register-row ${
                        previewEntry && canonicalEntryKey(previewEntry.arxivId) === entryKey
                          ? 'selected'
                          : ''
                      } ${isKbFocused ? 'keyboard-focus' : ''}`}
                      onClick={() => setFocusedIndex(flatIdx)}
                    >
                      <div className="index-gutter">
                        <span className="gutter-id">{entry.arxivId}</span>
                        <span className="gutter-cat">{entry.primaryCategory}</span>
                        <span className="gutter-date">{entry.publishedDate}</span>
                      </div>

                      <div className="row-main">
                        <div className="row-title-line">
                          <button
                            type="button"
                            className="row-title-btn"
                            onClick={() => openEntryOrPaper(entry)}
                          >
                            {entry.title}
                          </button>
                          {entry.isBaseline ? (
                            <span className="baseline-badge">Baseline</span>
                          ) : (
                            isEntryNew(entry) && <span className="new-badge">NEW</span>
                          )}
                        </div>

                        <div className="row-authors">{formatAuthors(entry.authors)}</div>

                        <p className={`row-abstract ${isExpanded ? 'expanded' : ''}`}>
                          {entry.abstract}
                        </p>

                        <div className="row-meta-strip">
                          {entry.matchedWatchIds.map((wid) => {
                            const w = watchMap.get(wid);
                            if (!w) return null;
                            return (
                              <span key={wid} className="watch-pill">
                                <span className="watch-dot" style={{ backgroundColor: w.color }} />
                                <span>{w.name}</span>
                              </span>
                            );
                          })}
                          <button
                            type="button"
                            className="btn-ghost"
                            style={{
                              border: 0,
                              background: 'transparent',
                              padding: '2px 5px',
                              fontSize: '0.78rem',
                              color: 'var(--accent)',
                            }}
                            onClick={() =>
                              setExpandedIds((prev) => ({
                                ...prev,
                                [entry.arxivId]: !isExpanded,
                                [entryKey]: !isExpanded,
                              }))
                            }
                          >
                            {isExpanded ? 'Collapse abstract' : 'Read abstract'}
                          </button>
                        </div>
                      </div>

                      <div className="row-actions">
                        <div className="row-action-bar">
                          {isSaved && savedPaper ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{
                                background: 'var(--status-done-bg)',
                                borderColor: 'transparent',
                                color: 'var(--status-done-ink)',
                              }}
                              onClick={() => onOpenPaper(savedPaper.id)}
                            >
                              <BookmarkCheck size={14} strokeWidth={1.75} />
                              <span>In Library</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => handleSaveEntry(entry)}
                            >
                              <BookmarkPlus size={14} strokeWidth={1.75} />
                              <span>Save</span>
                            </button>
                          )}

                          {isDismissed ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => onUndismissEntry(resolveDismissedId(entry))}
                              title="Restore to digest"
                            >
                              <RotateCcw size={13} strokeWidth={1.75} />
                              <span>Restore</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-icon"
                              onClick={() => onDismissEntry(entry.arxivId)}
                              title="Dismiss from digest (x)"
                              aria-label={`Dismiss ${entry.title}`}
                            >
                              <EyeOff size={14} strokeWidth={1.75} />
                            </button>
                          )}
                        </div>

                        <div className="row-action-bar">
                          {entry.pdfUrl && (
                            <a
                              href={entry.pdfUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                              title="Open PDF on arXiv"
                              onClick={() =>
                                recordReadingMetric({ event: 'source_open', surface: 'radar' })
                              }
                            >
                              <FileText size={13} strokeWidth={1.75} />
                              <span>PDF</span>
                            </a>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm btn-icon"
                            onClick={() => copyEntryBibtex(entry)}
                            title="Copy BibTeX"
                            aria-label={`Copy BibTeX for ${entry.title}`}
                          >
                            <Copy size={13} strokeWidth={1.75} />
                          </button>
                          {onSharePost && (
                            <button
                              type="button"
                              className="btn btn-sm btn-icon"
                              onClick={() => onSharePost(radarEntryToShareablePost(entry))}
                              title="Share briefing link"
                              aria-label={`Share ${entry.title}`}
                            >
                              <Share2 size={13} strokeWidth={1.75} />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {previewEntry && (
        <aside ref={previewPaneRef} className="detail-pane" aria-label="Radar paper preview">
          <div className="detail-topbar">
            <div className="detail-topbar-meta">
              <span className="mono-chip">arXiv:{previewEntry.arxivId}</span>
              <span className="mono-chip">{previewEntry.publishedDate}</span>
              {previewEntry.isBaseline && <span className="baseline-badge">Baseline</span>}
            </div>
            <button
              type="button"
              className="btn btn-icon btn-ghost detail-close-btn"
              onClick={() => setPreviewEntry(null)}
              aria-label="Close preview"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          </div>

          <div className="detail-header">
            <div className="detail-meta-chips">
              <span className="mono-chip">{previewEntry.primaryCategory}</span>
            </div>
            <h2 className="detail-title">{previewEntry.title}</h2>
            <div className="detail-authors">
              {previewEntry.authors.join(', ')}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <a
                href={previewEntry.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                onClick={() => recordReadingMetric({ event: 'source_open', surface: 'radar' })}
              >
                <ExternalLink size={13} strokeWidth={1.75} />
                <span>arXiv Abstract</span>
              </a>
              <a
                href={previewEntry.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
                onClick={() => recordReadingMetric({ event: 'source_open', surface: 'radar' })}
              >
                <FileText size={13} strokeWidth={1.75} />
                <span>Open PDF</span>
              </a>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => copyEntryBibtex(previewEntry)}
              >
                <Copy size={13} strokeWidth={1.75} />
                <span>Copy BibTeX</span>
              </button>
              {onSharePost && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onSharePost(radarEntryToShareablePost(previewEntry))}
                >
                  <Share2 size={13} strokeWidth={1.75} />
                  <span>Share</span>
                </button>
              )}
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
                handleSaveEntry(previewEntry, {
                  status: saveStatus,
                  collectionIds: saveCollectionId ? [saveCollectionId] : [],
                });
                setPreviewEntry(null);
              }}
            >
              <BookmarkPlus size={14} strokeWidth={1.75} />
              <span>Save to Library</span>
            </button>
          </div>

          <div className="detail-scroll">
            <section>
              <h3 className="detail-section-title">Abstract</h3>
              <p className="reading-prose">{previewEntry.abstract}</p>
            </section>

            <section>
              <h3 className="detail-section-title">Categories</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {previewEntry.categories.map((cat) => (
                  <span key={cat} className="mono-chip">
                    {cat}
                  </span>
                ))}
              </div>
            </section>
          </div>
        </aside>
      )}
    </div>
  );
}
