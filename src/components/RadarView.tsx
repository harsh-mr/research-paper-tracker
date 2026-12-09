import { useEffect, useMemo, useRef, useState } from 'react';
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
import { exportDigestMarkdown, generateBibtexKey, paperToBibtex } from '../services/bibtex';
import { radarEntryToShareablePost, type ShareablePost } from '../services/sharePost';
import type { AddPaperOptions } from '../state/useTrackerStore';

interface RadarViewProps {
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
  searchQuery,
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
  const previewPaneRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (previewPaneRef.current) {
      previewPaneRef.current.scrollTop = 0;
    }
  }, [previewEntry?.arxivId]);

  const radarSecondaryFilterCount = (onlyNew ? 1 : 0) + (showDismissed ? 1 : 0);

  const watchMap = useMemo(() => new Map(watches.map((w) => [w.id, w])), [watches]);

  const isEntryNew = (entry: RadarEntry): boolean => {
    if (savedArxivSet.has(entry.arxivId.toLowerCase())) return false;
    if (!lastDigestSeenAt) return true;
    return entry.firstSeenAt > lastDigestSeenAt;
  };

  const watchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      if (!showDismissed && dismissedSet.has(e.arxivId)) continue;
      for (const wid of e.matchedWatchIds) {
        map.set(wid, (map.get(wid) ?? 0) + 1);
      }
    }
    return map;
  }, [entries, dismissedSet, showDismissed]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      const isDismissed = dismissedSet.has(e.arxivId);
      if (showDismissed ? !isDismissed : isDismissed) return false;
      if (selectedWatchId !== 'all' && !e.matchedWatchIds.includes(selectedWatchId)) return false;
      if (onlyNew && !isEntryNew(e)) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.abstract.toLowerCase().includes(q) ||
        e.arxivId.toLowerCase().includes(q) ||
        e.primaryCategory.toLowerCase().includes(q) ||
        e.authors.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [entries, dismissedSet, showDismissed, selectedWatchId, onlyNew, searchQuery, lastDigestSeenAt, savedArxivSet]);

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
          onSaveEntry(entry);
        } else if (e.key === 'x') {
          e.preventDefault();
          if (dismissedSet.has(entry.arxivId)) {
            onUndismissEntry(entry.arxivId);
          } else {
            onDismissEntry(entry.arxivId);
          }
        } else if (e.key === 'o' || e.key === 'Enter') {
          e.preventDefault();
          const existing = papers.find(
            (p) => p.arxivId?.toLowerCase() === entry.arxivId.toLowerCase(),
          );
          if (existing) onOpenPaper(existing.id);
          else setPreviewEntry(entry);
        } else if (e.key === 'p' && entry.pdfUrl) {
          e.preventDefault();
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
    const saved = papers.find((p) => p.arxivId?.toLowerCase() === entry.arxivId.toLowerCase());
    if (saved) {
      setPreviewEntry(null);
      onOpenPaper(saved.id);
    } else {
      setPreviewEntry(entry);
    }
  };

  const unseenCount = filteredEntries.filter(isEntryNew).length;

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0 }}>
      <div className="main-scroll">
        <div className="filter-strip">
          <div className="filter-strip-primary">
            <div className="filter-pills" role="group" aria-label="Filter by Radar Watch">
              <button
                type="button"
                className={`filter-pill ${selectedWatchId === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedWatchId('all')}
              >
                <span>All Watches</span>
                <span className="mono">{entries.filter((e) => !dismissedSet.has(e.arxivId)).length}</span>
              </button>
              {watches.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`filter-pill ${selectedWatchId === w.id ? 'active' : ''}`}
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
              <span>Dismissed ({dismissedSet.size})</span>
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

        {radarProgress.running && (
          <div className="status-banner" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <RefreshCw
                size={15}
                strokeWidth={1.75}
                style={{ animation: 'spin 1s linear infinite', color: 'var(--accent)' }}
              />
              <span>
                Scanning <strong>{radarProgress.currentWatchName}</strong> ({radarProgress.completed}{' '}
                of {radarProgress.total} watches)…
              </span>
            </div>
          </div>
        )}

        {radarProgress.errors.length > 0 && !radarProgress.running && (
          <div className="status-banner error-banner" role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertCircle size={16} strokeWidth={1.75} />
              <span>
                {radarProgress.errors.length} watch scan failed:{' '}
                {radarProgress.errors.map((err) => err.watchName).join(', ')}
              </span>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onRefreshRadar()}>
              Retry Scan
            </button>
          </div>
        )}

        {groupedEntries.length === 0 ? (
          <div className="empty-state">
            <Radar size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
              {entries.length === 0
                ? 'Your Radar Digest is ready to scan'
                : showDismissed
                  ? 'No dismissed papers'
                  : 'No matching papers in this filter'}
            </h2>
            <p style={{ maxWidth: '48ch', fontSize: '0.9rem' }}>
              {entries.length === 0
                ? 'Pull the latest arXiv releases across your AI/LLMs and Systems/Security watches.'
                : 'Try switching watches, clearing your search, or adjusting your Radar Watch queries.'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onRefreshRadar()}
                disabled={radarProgress.running}
              >
                <RefreshCw size={15} strokeWidth={1.75} />
                <span>{radarProgress.running ? 'Scanning arXiv...' : 'Scan arXiv Now'}</span>
              </button>
              <button type="button" className="btn" onClick={onOpenWatches}>
                <SlidersHorizontal size={15} strokeWidth={1.75} />
                <span>Configure Watches</span>
              </button>
            </div>
          </div>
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
                  const savedPaper = papers.find(
                    (p) => p.arxivId?.toLowerCase() === entry.arxivId.toLowerCase(),
                  );
                  const isSaved = Boolean(savedPaper);
                  const isDismissed = dismissedSet.has(entry.arxivId);
                  const isExpanded = Boolean(expandedIds[entry.arxivId]);
                  const flatIdx = flatVisible.indexOf(entry);
                  const isKbFocused = flatIdx === focusedIndex;

                  return (
                    <article
                      key={entry.arxivId}
                      className={`register-row ${
                        previewEntry?.arxivId === entry.arxivId ? 'selected' : ''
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
                          {isEntryNew(entry) && <span className="new-badge">NEW</span>}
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
                                [entry.arxivId]: !prev[entry.arxivId],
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
                              onClick={() => onSaveEntry(entry)}
                            >
                              <BookmarkPlus size={14} strokeWidth={1.75} />
                              <span>Save</span>
                            </button>
                          )}

                          {isDismissed ? (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => onUndismissEntry(entry.arxivId)}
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
              >
                <ExternalLink size={13} strokeWidth={1.75} />
                <span>arXiv Abstract</span>
              </a>
              <a
                href={previewEntry.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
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
                onSaveEntry(previewEntry, {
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
