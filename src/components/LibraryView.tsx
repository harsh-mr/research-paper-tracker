import { useEffect, useMemo, useState } from 'react';
import type React from 'react';
import {
  BookOpen,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GitFork,
  Kanban,
  Layers,
  List,
  SlidersHorizontal,
  StickyNote,
  X,
} from 'lucide-react';
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type CitationLink,
  type Collection,
  type LibraryDisplayMode,
  type LibrarySortField,
  type Paper,
  type Priority,
  type ReadingProgress,
  type ReadingStatus,
} from '../types/paper';
import { paperToBibtex } from '../services/bibtex';
import { stripLatex } from '../services/paperSummary';
import { recordReadingMetric } from '../services/readingMetrics';
import { canonicalizePaperId, parseSearchQuery } from '../services/searchQuery';
import { normalizeArxivId } from '../services/trendingApi';
import { SectionSearchBar } from './SectionSearchBar';
import { StarRating } from './StarRating';

export interface LibraryViewProps {
  papers: Paper[];
  allPapersCount: number;
  collections: Collection[];
  links: CitationLink[];
  allTags: Array<{ tag: string; count: number }>;
  displayMode: LibraryDisplayMode;
  selectedPaperId: string | null;
  statusFilter: ReadingStatus | 'all';
  priorityFilter: Priority | 'all';
  minRatingFilter: number;
  tagFilter: string | 'all';
  collectionFilter: string | 'all';
  onlyHasNotes: boolean;
  sortBy: LibrarySortField;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  desktopSearchInputRef?: React.RefObject<HTMLInputElement | null>;
  readingProgress?: ReadingProgress | null;
  onResumeReading?: (progress: ReadingProgress) => void;
  onDismissReadingProgress?: () => void;
  onOpenDataSettings?: () => void;
  onOpenImportWithInput?: (rawInput: string) => void;
  onOpenBriefing?: (postId: string) => void;
  briefingIds?: Set<string>;
  onChangeStatusFilter: (status: ReadingStatus | 'all') => void;
  onChangePriorityFilter: (priority: Priority | 'all') => void;
  onChangeMinRatingFilter: (rating: number) => void;
  onChangeTagFilter: (tag: string | 'all') => void;
  onChangeCollectionFilter: (colId: string | 'all') => void;
  onToggleOnlyHasNotes: () => void;
  onChangeSortBy: (sort: LibrarySortField) => void;
  onClearFilters: () => void;
  onSelectPaper: (paperId: string) => void;
  onUpdatePaper: (paperId: string, patch: Partial<Paper>) => void;
  onNotify: (msg: string) => void;
  onOpenImport: () => void;
  onOpenFeed?: () => void;
  onLoadSampleLibrary?: () => void;
  onChangeDisplayMode?: (mode: LibraryDisplayMode) => void;
  onExportBib?: () => void;
}

const ALL_STATUSES: ReadingStatus[] = ['to_read', 'reading', 'skimmed', 'done'];

function formatAuthorsShort(authors: string[], fallback?: string): string {
  if (authors.length === 0) return fallback?.trim() || 'Unknown authors';
  if (authors.length === 1) return authors[0];
  if (authors.length === 2) return `${authors[0]} & ${authors[1]}`;
  return `${authors[0]} et al.`;
}

function hasBriefingMatch(arxivId: string | undefined, briefingIds?: Set<string>): boolean {
  if (!arxivId || !briefingIds || briefingIds.size === 0) return false;
  const trimmed = arxivId.trim();
  if (!trimmed || /^custom:/i.test(trimmed)) return false;
  return (
    briefingIds.has(trimmed) ||
    briefingIds.has(trimmed.toLowerCase()) ||
    briefingIds.has(canonicalizePaperId(trimmed)) ||
    briefingIds.has(normalizeArxivId(trimmed))
  );
}

export function LibraryView({
  papers,
  allPapersCount,
  collections,
  links,
  allTags,
  displayMode,
  selectedPaperId,
  statusFilter,
  priorityFilter,
  minRatingFilter,
  tagFilter,
  collectionFilter,
  onlyHasNotes,
  sortBy,
  searchQuery,
  onSearchChange,
  desktopSearchInputRef,
  readingProgress,
  onResumeReading,
  onDismissReadingProgress,
  onOpenDataSettings,
  onOpenImportWithInput,
  onOpenBriefing,
  briefingIds,
  onChangeStatusFilter,
  onChangePriorityFilter,
  onChangeMinRatingFilter,
  onChangeTagFilter,
  onChangeCollectionFilter,
  onToggleOnlyHasNotes,
  onChangeSortBy,
  onClearFilters,
  onSelectPaper,
  onUpdatePaper,
  onNotify,
  onOpenImport,
  onOpenFeed,
  onLoadSampleLibrary,
  onChangeDisplayMode,
  onExportBib,
}: LibraryViewProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<ReadingStatus | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    recordReadingMetric({ event: 'discovery_entry', surface: 'library' });
  }, []);

  const collectionMap = new Map(collections.map((c) => [c.id, c]));

  const secondaryFilterCount =
    (priorityFilter !== 'all' ? 1 : 0) +
    (minRatingFilter > 0 ? 1 : 0) +
    (tagFilter !== 'all' ? 1 : 0) +
    (collectionFilter !== 'all' ? 1 : 0) +
    (onlyHasNotes ? 1 : 0);

  const hasActiveFilters = statusFilter !== 'all' || secondaryFilterCount > 0;
  const rawSearchQuery = searchQuery ?? '';
  const trimmedSearch = rawSearchQuery.trim();
  const hasSearchQuery = trimmedSearch.length > 0;
  const parsedSearch = useMemo(() => parseSearchQuery(trimmedSearch), [trimmedSearch]);
  const arxivRecoveryId = parsedSearch.arxivId;
  const arxivRecoveryUrl = arxivRecoveryId
    ? `https://arxiv.org/abs/${arxivRecoveryId}`
    : undefined;

  const resumeInfo = useMemo(() => {
    if (!readingProgress) return null;
    const rawSlideNum = Math.max(1, Math.floor(readingProgress.slideIndex) + 1);
    const hasSlideCount =
      typeof readingProgress.slideCount === 'number' &&
      Number.isFinite(readingProgress.slideCount) &&
      readingProgress.slideCount > 0;
    const clampedSlideNum = hasSlideCount
      ? Math.min(rawSlideNum, readingProgress.slideCount!)
      : rawSlideNum;
    const slideLabel = hasSlideCount
      ? `Slide ${clampedSlideNum} of ${readingProgress.slideCount}`
      : `Slide ${clampedSlideNum}`;
    const progressToResume =
      readingProgress.slideIndex === clampedSlideNum - 1
        ? readingProgress
        : { ...readingProgress, slideIndex: clampedSlideNum - 1 };
    const title = stripLatex(readingProgress.title) || readingProgress.postId;
    return { title, slideLabel, progressToResume };
  }, [readingProgress]);

  const linkCountForPaper = (paperId: string) =>
    links.filter((l) => l.fromPaperId === paperId || l.toPaperId === paperId).length;

  const copyBibtex = async (paper: Paper, e: React.MouseEvent) => {
    e.stopPropagation();
    await navigator.clipboard.writeText(paperToBibtex(paper));
    onNotify(`Copied BibTeX (${paper.bibtexKey})`);
  };

  return (
    <div className="main-scroll">
      <SectionSearchBar
        id="library-search-input"
        sectionLabel="Library"
        placeholder="Search saved papers, authors, notes, tags, or arXiv link…"
        ariaLabel="Search saved Library"
        value={rawSearchQuery}
        resultCount={papers.length}
        totalCount={allPapersCount}
        inputRef={desktopSearchInputRef}
        onChange={(v) => onSearchChange?.(v)}
        onClear={() => onSearchChange?.('')}
      />

      {resumeInfo && (
        <div className="library-resume-row" role="region" aria-label="Continue reading">
          <div
            style={{
              minWidth: 0,
              flex: '1 1 220px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'baseline',
              gap: '4px 10px',
            }}
          >
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--accent)',
                flexShrink: 0,
              }}
            >
              Continue reading
            </span>
            <span
              style={{
                fontWeight: 600,
                fontSize: '0.9rem',
                color: 'var(--ink)',
                minWidth: 0,
                overflowWrap: 'anywhere',
              }}
            >
              {resumeInfo.title}
            </span>
            <span
              className="mono"
              style={{ fontSize: '0.77rem', color: 'var(--ink-muted)', flexShrink: 0 }}
            >
              {resumeInfo.slideLabel}
            </span>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onResumeReading?.(resumeInfo.progressToResume)}
            >
              Resume
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onDismissReadingProgress?.()}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {(allPapersCount > 0 || hasActiveFilters) && (
      <div className="filter-strip">
        <div className="filter-strip-primary">
          <div className="filter-pills" role="group" aria-label="Filter by reading status">
            <button
              type="button"
              className={`filter-pill ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => onChangeStatusFilter('all')}
          >
            <span>All ({allPapersCount})</span>
          </button>
            {ALL_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                className={`filter-pill ${statusFilter === st ? 'active' : ''}`}
                onClick={() => onChangeStatusFilter(st)}
              >
                <span>{STATUS_LABELS[st]}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`mobile-filter-toggle ${
              mobileFiltersOpen || secondaryFilterCount > 0 ? 'active' : ''
            }`}
            aria-expanded={mobileFiltersOpen}
            onClick={() => setMobileFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal size={14} />
            <span>Filters</span>
            {secondaryFilterCount > 0 && (
              <span className="mobile-filter-count">{secondaryFilterCount}</span>
            )}
          </button>
        </div>

        <div className={`filter-controls ${mobileFiltersOpen ? 'mobile-open' : ''}`}>
          {(onChangeDisplayMode || onExportBib) && (
            <div className="mobile-library-tools">
              {onChangeDisplayMode && (
                <div className="segmented" role="group" aria-label="Library view mode">
                  <button
                    type="button"
                    className={`segmented-btn ${displayMode === 'list' ? 'active' : ''}`}
                    onClick={() => onChangeDisplayMode('list')}
                  >
                    <List size={14} />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${displayMode === 'board' ? 'active' : ''}`}
                    onClick={() => onChangeDisplayMode('board')}
                  >
                    <Kanban size={14} />
                    <span>Pipeline</span>
                  </button>
                </div>
              )}
              {onExportBib && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onExportBib}
                >
                  <Download size={14} />
                  <span>Export .bib</span>
                </button>
              )}
            </div>
          )}

          <select
            className="select-inline"
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => onChangePriorityFilter(e.target.value as Priority | 'all')}
          >
            <option value="all">All Priorities</option>
            <option value="high">High Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="low">Low Priority</option>
          </select>

          <select
            className="select-inline"
            aria-label="Filter by minimum rating"
            value={minRatingFilter}
            onChange={(e) => onChangeMinRatingFilter(Number(e.target.value))}
          >
            <option value={0}>Any Rating</option>
            <option value={4}>4+ Stars</option>
            <option value={5}>5 Stars</option>
          </select>

          {allTags.length > 0 && (
            <select
              className="select-inline"
              aria-label="Filter by tag"
              value={tagFilter}
              onChange={(e) => onChangeTagFilter(e.target.value)}
            >
              <option value="all">All Tags</option>
              {allTags.map((t) => (
                <option key={t.tag} value={t.tag}>
                  #{t.tag} ({t.count})
                </option>
              ))}
            </select>
          )}

          {collections.length > 0 && (
            <select
              className="select-inline"
              aria-label="Filter by collection"
              value={collectionFilter}
              onChange={(e) => onChangeCollectionFilter(e.target.value)}
            >
              <option value="all">All Collections</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            className={`filter-pill ${onlyHasNotes ? 'active' : ''}`}
            onClick={onToggleOnlyHasNotes}
          >
            <span>Has Notes</span>
          </button>

          <select
            className="select-inline"
            aria-label="Sort papers"
            value={sortBy}
            onChange={(e) => onChangeSortBy(e.target.value as LibrarySortField)}
          >
            <option value="updated">Sort: Recently Updated</option>
            <option value="published">Sort: Newest Published</option>
            <option value="priority">Sort: Priority</option>
            <option value="rating">Sort: Highest Rating</option>
            <option value="title">Sort: Title A–Z</option>
          </select>

          {hasActiveFilters && (
            <button type="button" className="btn btn-sm" onClick={onClearFilters}>
              <X size={13} strokeWidth={1.75} />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>
      )}

      {papers.length === 0 ? (
        <div className="empty-state">
          <BookOpen size={28} strokeWidth={1.6} style={{ color: 'var(--accent)' }} />
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.12rem' }}>
            {hasSearchQuery && hasActiveFilters
              ? 'No papers match your search and filters'
              : hasSearchQuery
                ? allPapersCount === 0
                  ? 'Your saved library is empty'
                  : 'No saved papers match this search'
                : allPapersCount === 0
                  ? 'Your saved library is empty'
                  : 'No papers match these filters'}
          </h2>
          <p style={{ maxWidth: '46ch', fontSize: '0.9rem' }}>
            {hasSearchQuery && hasActiveFilters
              ? arxivRecoveryId
                ? `No saved papers match arXiv:${arxivRecoveryId} with your active filters. Clear search and filters, or import it directly.`
                : `No saved papers match “${trimmedSearch}” with your active filters.`
              : hasSearchQuery
                ? arxivRecoveryId
                  ? `arXiv:${arxivRecoveryId} isn't in your saved Library yet. Import it to your library or open it directly on arXiv.`
                  : allPapersCount === 0
                    ? `Your library has no saved papers yet to match “${trimmedSearch}”. Clear your search, browse the Feed, or import a paper.`
                    : `No saved papers match “${trimmedSearch}”. Clear your search or import a paper by ID, DOI, or URL.`
                : allPapersCount === 0
                  ? 'Bookmark papers from the Feed, triage discoveries in Radar, import any paper by arXiv ID, DOI, URL, or BibTeX, or restore a backup.'
                  : 'Clear a filter to view your saved papers.'}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
            {hasSearchQuery && hasActiveFilters ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    onSearchChange?.('');
                    onClearFilters();
                  }}
                >
                  Clear search &amp; filters
                </button>
                {arxivRecoveryId && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        onOpenImportWithInput
                          ? onOpenImportWithInput(trimmedSearch)
                          : onOpenImport()
                      }
                    >
                      Import arXiv:{arxivRecoveryId}
                    </button>
                    <a
                      href={arxivRecoveryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary"
                      onClick={() =>
                        recordReadingMetric({ event: 'source_open', surface: 'library' })
                      }
                    >
                      <ExternalLink size={14} strokeWidth={1.75} />
                      <span>Open on arXiv</span>
                    </a>
                  </>
                )}
              </>
            ) : hasSearchQuery ? (
              <>
                {arxivRecoveryId ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        onOpenImportWithInput
                          ? onOpenImportWithInput(trimmedSearch)
                          : onOpenImport()
                      }
                    >
                      Import arXiv:{arxivRecoveryId}
                    </button>
                    <a
                      href={arxivRecoveryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary"
                      onClick={() =>
                        recordReadingMetric({ event: 'source_open', surface: 'library' })
                      }
                    >
                      <ExternalLink size={14} strokeWidth={1.75} />
                      <span>Open on arXiv</span>
                    </a>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => onSearchChange?.('')}
                    >
                      Clear search
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onSearchChange?.('')}
                    >
                      Clear search
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() =>
                        onOpenImportWithInput
                          ? onOpenImportWithInput(trimmedSearch)
                          : onOpenImport()
                      }
                    >
                      Import Paper
                    </button>
                  </>
                )}
                {allPapersCount === 0 && onOpenFeed && (
                  <button type="button" className="btn btn-secondary" onClick={onOpenFeed}>
                    Browse Feed
                  </button>
                )}
                {allPapersCount === 0 && onOpenDataSettings && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={onOpenDataSettings}
                  >
                    Restore Backup
                  </button>
                )}
              </>
            ) : hasActiveFilters ? (
              <button type="button" className="btn btn-primary" onClick={onClearFilters}>
                Reset Filters
              </button>
            ) : (
              <>
                {onOpenFeed && (
                  <button type="button" className="btn btn-primary" onClick={onOpenFeed}>
                    Browse Feed
                  </button>
                )}
                <button
                  type="button"
                  className={`btn ${onOpenFeed ? 'btn-secondary' : 'btn-primary'}`}
                  onClick={onOpenImport}
                >
                  Import Paper
                </button>
                {onOpenDataSettings && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={onOpenDataSettings}
                  >
                    Restore Backup
                  </button>
                )}
                {onLoadSampleLibrary && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={onLoadSampleLibrary}
                  >
                    Load sample library
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ) : displayMode === 'list' ? (
        <div className="register-list">
          <div className="library-header-row">
            <span>Identifier</span>
            <span>Paper</span>
            <span>Status</span>
            <span>Priority</span>
            <span>Rating</span>
            <span style={{ textAlign: 'right' }}>Actions</span>
          </div>
          {papers.map((paper) => {
            const linkCount = linkCountForPaper(paper.id);
            const hasNotes = Boolean(paper.notes.trim() || paper.summary.trim() || paper.takeaways.length > 0);
            const canOpenBriefing = Boolean(
              onOpenBriefing && hasBriefingMatch(paper.arxivId, briefingIds),
            );
            return (
              <div
                key={paper.id}
                className={`library-row ${selectedPaperId === paper.id ? 'selected' : ''}`}
                onClick={() => onSelectPaper(paper.id)}
                style={{ cursor: 'pointer' }}
              >
                <div className="index-gutter">
                  <span className="gutter-id">
                    {paper.arxivId ? paper.arxivId : paper.doi ? `DOI ${paper.year}` : paper.bibtexKey}
                  </span>
                  <span className="gutter-cat">
                    {paper.primaryCategory ?? (paper.venue || 'Paper')}
                  </span>
                  <span className="gutter-date">{paper.publishedDate.slice(0, 10)}</span>
                </div>

                <div className="row-main">
                  <button
                    type="button"
                    className="row-title-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPaper(paper.id);
                    }}
                  >
                    {paper.title}
                  </button>
                  <div className="row-authors">
                    {paper.authors.length > 0 ? (
                      <>
                        {formatAuthorsShort(paper.authors)}
                        {paper.venue ? ` · ${paper.venue}` : ''}
                      </>
                    ) : (
                      paper.venue || 'Unknown authors'
                    )}
                  </div>
                  <div className="row-meta-strip">
                    {paper.collectionIds.map((cid) => {
                      const col = collectionMap.get(cid);
                      if (!col) return null;
                      return (
                        <span key={cid} className="watch-pill">
                          <span className="watch-dot" style={{ backgroundColor: col.color }} />
                          <span>{col.name}</span>
                        </span>
                      );
                    })}
                    {paper.tags.slice(0, 4).map((tag) => (
                      <span key={tag} className="tag-chip">
                        #{tag}
                      </span>
                    ))}
                    {hasNotes && (
                      <span className="tag-chip" title="Contains summary, takeaways, or notes">
                        <StickyNote size={11} strokeWidth={1.75} />
                        <span>Notes</span>
                      </span>
                    )}
                    {linkCount > 0 && (
                      <span className="tag-chip tabular-nums" title="Linked citations">
                        <GitFork size={11} strokeWidth={1.75} />
                        <span>{linkCount}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="library-row-controls">
                  <div onClick={(e) => e.stopPropagation()}>
                    <select
                      className={`select-inline status-badge status-${paper.status}`}
                      style={{ border: '1px solid transparent', fontWeight: 600 }}
                      aria-label={`Status for ${paper.title}`}
                      value={paper.status}
                      onChange={(e) =>
                        onUpdatePaper(paper.id, { status: e.target.value as ReadingStatus })
                      }
                    >
                      {ALL_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className={`priority-badge priority-${paper.priority}`}>
                      {PRIORITY_LABELS[paper.priority]}
                    </span>
                  </div>

                  <div onClick={(e) => e.stopPropagation()}>
                    <StarRating
                      value={paper.rating}
                      onChange={(rating) => onUpdatePaper(paper.id, { rating })}
                    />
                  </div>

                  <div
                    className="row-action-bar"
                    style={{ justifyContent: 'flex-end' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {canOpenBriefing && paper.arxivId && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        title={`Open visual briefing for ${paper.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenBriefing?.(paper.arxivId!);
                        }}
                      >
                        <Layers size={13} strokeWidth={1.75} />
                        <span>Open briefing</span>
                      </button>
                    )}
                    {paper.pdfUrl && (
                      <a
                        href={paper.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-sm btn-icon"
                        title="Open PDF"
                        aria-label={`Open PDF for ${paper.title}`}
                        onClick={() =>
                          recordReadingMetric({ event: 'source_open', surface: 'library' })
                        }
                      >
                        <FileText size={14} strokeWidth={1.75} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      onClick={(e) => copyBibtex(paper, e)}
                      title="Copy BibTeX"
                      aria-label={`Copy BibTeX for ${paper.title}`}
                    >
                      <Copy size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="pipeline-board">
          {ALL_STATUSES.map((colStatus) => {
            const colPapers = papers.filter((p) => p.status === colStatus);
            return (
              <div
                key={colStatus}
                className={`pipeline-col ${dragOverCol === colStatus ? 'drag-over' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(colStatus);
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedId = e.dataTransfer.getData('text/plain') || draggedId;
                  if (droppedId) {
                    onUpdatePaper(droppedId, { status: colStatus });
                  }
                  setDraggedId(null);
                  setDragOverCol(null);
                }}
              >
                <div className="pipeline-col-head">
                  <span className={`status-badge status-${colStatus}`}>
                    {STATUS_LABELS[colStatus]}
                  </span>
                  <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                    {colPapers.length}
                  </span>
                </div>

                {colPapers.map((paper) => (
                  <div
                    key={paper.id}
                    draggable
                    onDragStart={(e) => {
                      setDraggedId(paper.id);
                      e.dataTransfer.setData('text/plain', paper.id);
                    }}
                    onDragEnd={() => {
                      setDraggedId(null);
                      setDragOverCol(null);
                    }}
                    className={`pipeline-item ${selectedPaperId === paper.id ? 'selected' : ''}`}
                    onClick={() => onSelectPaper(paper.id)}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                        {paper.arxivId ?? paper.year}
                      </span>
                      <span className={`priority-badge priority-${paper.priority}`}>
                        {PRIORITY_LABELS[paper.priority]}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="pipeline-item-title"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectPaper(paper.id);
                      }}
                    >
                      {paper.title}
                    </button>

                    <div style={{ fontSize: '0.79rem', color: 'var(--ink-secondary)' }}>
                      {formatAuthorsShort(paper.authors, paper.venue)}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        marginTop: 2,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <StarRating
                        value={paper.rating}
                        onChange={(rating) => onUpdatePaper(paper.id, { rating })}
                        size={12}
                      />
                      <select
                        className="select-inline"
                        style={{ fontSize: '0.74rem', padding: '2px 5px' }}
                        aria-label={`Move ${paper.title} to status`}
                        value={paper.status}
                        onChange={(e) =>
                          onUpdatePaper(paper.id, { status: e.target.value as ReadingStatus })
                        }
                      >
                        {ALL_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {STATUS_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      <aside className="library-local-notice" aria-label="Browser storage notice">
        <span style={{ minWidth: 0, flex: '1 1 240px' }}>
          Saved papers, notes, and collections stay locally in this browser (no account required). Export a backup to move to another device.
        </span>
        <button
          type="button"
          className="btn btn-sm btn-secondary"
          style={{ flexShrink: 0 }}
          onClick={() => onOpenDataSettings?.()}
        >
          Backup &amp; Restore
        </button>
      </aside>
    </div>
  );
}
