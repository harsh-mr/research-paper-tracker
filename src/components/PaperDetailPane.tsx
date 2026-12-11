import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GitFork,
  Layers,
  Pencil,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CITATION_RELATION_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TAKEAWAY_CATEGORY_LABELS,
  type CitationLink,
  type CitationRelation,
  type Collection,
  type Paper,
  type PaperDetailTab,
  type Priority,
  type ReadingStatus,
  type TakeawayCategory,
} from '../types/paper';
import { formatCitation, paperToBibtex } from '../services/bibtex';
import { READING_NOTE_TEMPLATE, renderSafeMarkdown } from '../services/markdown';
import { fetchDoiMetadata, type FetchedPaperDraft } from '../services/paperApis';
import { recordReadingMetric } from '../services/readingMetrics';
import { paperToShareablePost, type ShareablePost } from '../services/sharePost';
import { StarRating } from './StarRating';

export interface PaperDetailPaneProps {
  paper: Paper;
  allPapers: Paper[];
  collections: Collection[];
  links: CitationLink[];
  allTags: Array<{ tag: string; count: number }>;
  activeTab: PaperDetailTab;
  hasBriefing?: boolean;
  onChangeTab: (tab: PaperDetailTab) => void;
  onClose: () => void;
  onSelectPaper: (paperId: string) => void;
  onUpdatePaper: (paperId: string, patch: Partial<Paper>) => void;
  onDeletePaper: (paperId: string) => void;
  onAddTakeaway: (paperId: string, text: string, category: TakeawayCategory) => void;
  onDeleteTakeaway: (paperId: string, takeawayId: string) => void;
  onAddCitationLink: (
    fromPaperId: string,
    toPaperId: string,
    relation: CitationRelation,
    note?: string,
  ) => boolean;
  onRemoveCitationLink: (linkId: string) => void;
  onImportReferencedPaper: (draft: FetchedPaperDraft) => Paper;
  onSharePost?: (target: ShareablePost) => void;
  onOpenBriefing?: (postId: string) => void;
  onNotify: (message: string) => void;
}

export function PaperDetailPane({
  paper,
  allPapers,
  collections,
  links,
  allTags,
  activeTab,
  hasBriefing = false,
  onChangeTab,
  onClose,
  onSelectPaper,
  onUpdatePaper,
  onDeletePaper,
  onAddTakeaway,
  onDeleteTakeaway,
  onAddCitationLink,
  onRemoveCitationLink,
  onImportReferencedPaper,
  onSharePost,
  onOpenBriefing,
  onNotify,
}: PaperDetailPaneProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(paper.title);
  const [showAllAuthors, setShowAllAuthors] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [takeawayText, setTakeawayText] = useState('');
  const [takeawayCategory, setTakeawayCategory] = useState<TakeawayCategory>('finding');
  const [notesMode, setNotesMode] = useState<'write' | 'split' | 'preview'>('split');

  // Citations state
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkRelation, setLinkRelation] = useState<CitationRelation>('cites');
  const [linkNote, setLinkNote] = useState('');
  const [importingDoi, setImportingDoi] = useState<string | null>(null);

  const paneRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEditingTitle(false);
    setTitleDraft(paper.title);
    setShowAllAuthors(false);
    if (paneRef.current) {
      paneRef.current.scrollTop = 0;
    }
  }, [paper.id]);

  const handleTabSelect = (tab: PaperDetailTab) => {
    onChangeTab(tab);
    const pane = paneRef.current;
    if (!pane) return;
    const stickyOffset =
      (headerRef.current?.offsetHeight ?? 0) + (controlsRef.current?.offsetHeight ?? 0);
    if (pane.scrollTop > stickyOffset) {
      pane.scrollTop = stickyOffset;
    }
  };

  const hasArxivChip = Boolean(
    paper.arxivId && !/^(hn:|blog-|doi:|custom:)/i.test(paper.arxivId),
  );
  const hasManyAuthors = paper.authors.length > 8;
  const displayedAuthors =
    hasManyAuthors && !showAllAuthors ? paper.authors.slice(0, 6) : paper.authors;

  const paperMap = useMemo(() => new Map(allPapers.map((p) => [p.id, p])), [allPapers]);

  const outgoingLinks = useMemo(
    () => links.filter((l) => l.fromPaperId === paper.id),
    [links, paper.id],
  );
  const incomingLinks = useMemo(
    () => links.filter((l) => l.toPaperId === paper.id),
    [links, paper.id],
  );

  const linkableCandidates = useMemo(
    () => allPapers.filter((p) => p.id !== paper.id),
    [allPapers, paper.id],
  );

  const bibtexText = useMemo(() => paperToBibtex(paper), [paper]);
  const renderedNotesHtml = useMemo(() => renderSafeMarkdown(paper.notes), [paper.notes]);

  const wordCount = useMemo(() => {
    const clean = paper.notes.trim();
    return clean ? clean.split(/\s+/).length : 0;
  }, [paper.notes]);

  // Crossref detected references matched against library or remaining DOIs
  const detectedReferences = useMemo(() => {
    const dois = paper.referenceDois ?? [];
    const doiToPaper = new Map<string, Paper>();
    for (const p of allPapers) {
      if (p.doi) doiToPaper.set(p.doi.toLowerCase(), p);
    }

    const inLibrary: Array<{ doi: string; target: Paper; alreadyLinked: boolean }> = [];
    const external: string[] = [];

    for (const doi of dois.slice(0, 20)) {
      const match = doiToPaper.get(doi.toLowerCase());
      if (match && match.id !== paper.id) {
        const alreadyLinked = outgoingLinks.some((l) => l.toPaperId === match.id);
        inLibrary.push({ doi, target: match, alreadyLinked });
      } else {
        external.push(doi);
      }
    }
    return { inLibrary, external: external.slice(0, 8), totalCount: dois.length };
  }, [paper.referenceDois, paper.id, allPapers, outgoingLinks]);

  const toggleCollection = (colId: string) => {
    const has = paper.collectionIds.includes(colId);
    const next = has
      ? paper.collectionIds.filter((id) => id !== colId)
      : [...paper.collectionIds, colId];
    onUpdatePaper(paper.id, { collectionIds: next });
  };

  const handleAddTag = () => {
    const clean = tagDraft.trim().toLowerCase().replace(/^#/, '');
    if (!clean) return;
    if (!paper.tags.includes(clean)) {
      onUpdatePaper(paper.id, { tags: [...paper.tags, clean] });
    }
    setTagDraft('');
  };

  const handleAddTakeaway = (e: React.FormEvent) => {
    e.preventDefault();
    if (!takeawayText.trim()) return;
    onAddTakeaway(paper.id, takeawayText, takeawayCategory);
    setTakeawayText('');
  };

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    const target = linkTargetId || linkableCandidates[0]?.id;
    if (!target) return;
    const ok = onAddCitationLink(paper.id, target, linkRelation, linkNote);
    if (ok) {
      setLinkNote('');
    }
  };

  const handleImportRefDoi = async (doi: string) => {
    setImportingDoi(doi);
    try {
      const draft = await fetchDoiMetadata(doi);
      const imported = onImportReferencedPaper(draft);
      onAddCitationLink(paper.id, imported.id, 'cites', 'Imported from Crossref references');
      onNotify(`Imported and linked "${imported.title.slice(0, 44)}..."`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed to fetch DOI ${doi}`);
    } finally {
      setImportingDoi(null);
    }
  };

  const downloadSingleBib = () => {
    const blob = new Blob([bibtexText + '\n'], { type: 'application/x-bibtex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${paper.bibtexKey || 'paper'}.bib`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    onNotify(`Copied ${label}`);
  };

  return (
    <aside
      ref={paneRef}
      id="paper-detail-pane"
      className="detail-pane"
      aria-label="Paper details"
    >
      <div className="detail-topbar">
        <div className="detail-topbar-meta">
          {hasArxivChip ? (
            <span className="mono-chip">arXiv:{paper.arxivId}</span>
          ) : paper.venue ? (
            <span className="tag-chip">{paper.venue}</span>
          ) : null}
          <span className="mono-chip">{paper.publishedDate.slice(0, 10)}</span>
        </div>

        <button
          type="button"
          id="btn-close-detail"
          className="btn btn-icon btn-ghost detail-close-btn"
          onClick={onClose}
          aria-label="Close detail pane"
          title="Close (Esc)"
        >
          <X size={17} strokeWidth={1.75} />
        </button>
      </div>

      <div ref={headerRef} className="detail-header">
        {(paper.doi || (hasArxivChip && paper.venue)) && (
          <div className="detail-meta-chips">
            {paper.doi && <span className="mono-chip">DOI:{paper.doi}</span>}
            {hasArxivChip && paper.venue && <span className="tag-chip">{paper.venue}</span>}
          </div>
        )}

        {editingTitle ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (titleDraft.trim()) {
                onUpdatePaper(paper.id, { title: titleDraft.trim() });
              }
              setEditingTitle(false);
            }}
            style={{ display: 'flex', gap: 6, alignItems: 'center' }}
          >
            <input
              type="text"
              className="detail-title-input"
              aria-label="Paper title"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setTitleDraft(paper.title);
                  setEditingTitle(false);
                }
              }}
              autoFocus
            />
            <button type="submit" className="btn btn-sm btn-primary" aria-label="Save title">
              <Check size={14} strokeWidth={1.75} />
            </button>
          </form>
        ) : (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
            <h2 className="detail-title">{paper.title}</h2>
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-icon"
              onClick={() => {
                setTitleDraft(paper.title);
                setEditingTitle(true);
              }}
              aria-label="Edit title"
              title="Edit title"
            >
              <Pencil size={13} strokeWidth={1.75} />
            </button>
          </div>
        )}

        <div className="detail-authors">
          {paper.authors.length > 0
            ? displayedAuthors.join(', ')
            : paper.venue || 'Unknown authors'}
          {hasManyAuthors && (
            <button
              type="button"
              className="detail-authors-toggle"
              onClick={() => setShowAllAuthors((prev) => !prev)}
            >
              {showAllAuthors ? 'Show less' : `+${paper.authors.length - 6} more`}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
          {hasBriefing &&
            paper.arxivId &&
            !/^custom:/i.test(paper.arxivId.trim()) &&
            onOpenBriefing && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onOpenBriefing(paper.arxivId!)}
              >
                <Layers size={13} strokeWidth={1.75} />
                <span>Open visual briefing</span>
              </button>
            )}
          {paper.pdfUrl && (
            <a
              href={paper.pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
              onClick={() =>
                recordReadingMetric({ event: 'source_open', surface: 'library' })
              }
            >
              <FileText size={13} strokeWidth={1.75} />
              <span>Open PDF</span>
            </a>
          )}
          {paper.url && (
            <a
              href={paper.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm"
              onClick={() =>
                recordReadingMetric({ event: 'source_open', surface: 'library' })
              }
            >
              <ExternalLink size={13} strokeWidth={1.75} />
              <span>Source</span>
            </a>
          )}
          {onSharePost && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                onSharePost({ ...paperToShareablePost(paper), surface: 'library' })
              }
            >
              <Share2 size={13} strokeWidth={1.75} />
              <span>Share</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-danger"
            style={{ marginLeft: 'auto' }}
            onClick={() => {
              onDeletePaper(paper.id);
              onClose();
            }}
          >
            <Trash2 size={13} strokeWidth={1.75} />
            <span>Remove</span>
          </button>
        </div>
      </div>

      <div ref={controlsRef} className="detail-controls-grid">
        <select
          id="detail-status-select"
          className="select-inline"
          aria-label="Reading status"
          value={paper.status}
          onChange={(e) => onUpdatePaper(paper.id, { status: e.target.value as ReadingStatus })}
        >
          {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((s) => (
            <option key={s} value={s}>
              Status: {STATUS_LABELS[s]}
            </option>
          ))}
        </select>

        <select
          id="detail-priority-select"
          className="select-inline"
          aria-label="Priority"
          value={paper.priority}
          onChange={(e) => onUpdatePaper(paper.id, { priority: e.target.value as Priority })}
        >
          {(Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => (
            <option key={p} value={p}>
              Priority: {PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>

        <StarRating
          value={paper.rating}
          onChange={(rating) => onUpdatePaper(paper.id, { rating })}
          size={15}
        />

        {collections.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, width: '100%', marginTop: 2 }}>
            {collections.map((col) => {
              const active = paper.collectionIds.includes(col.id);
              return (
                <button
                  key={col.id}
                  type="button"
                  className={`filter-pill ${active ? 'active' : ''}`}
                  style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                  onClick={() => toggleCollection(col.id)}
                >
                  <span className="watch-dot" style={{ backgroundColor: col.color }} />
                  <span>{col.name}</span>
                </button>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, width: '100%' }}>
          {paper.tags.map((tag) => (
            <span key={tag} className="tag-chip">
              <span>#{tag}</span>
              <button
                type="button"
                style={{ border: 0, background: 'transparent', padding: 0, display: 'inline-flex' }}
                onClick={() =>
                  onUpdatePaper(paper.id, { tags: paper.tags.filter((t) => t !== tag) })
                }
                aria-label={`Remove tag ${tag}`}
              >
                <X size={11} strokeWidth={1.75} />
              </button>
            </span>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddTag();
            }}
            style={{ display: 'inline-flex', gap: 4 }}
          >
            <input
              type="text"
              list="library-tags-datalist"
              className="select-inline"
              style={{ width: 120, padding: '2px 7px', fontSize: '0.77rem' }}
              placeholder="+ tag"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
            />
            <datalist id="library-tags-datalist">
              {allTags.map((t) => (
                <option key={t.tag} value={t.tag} />
              ))}
            </datalist>
          </form>
        </div>
      </div>

      <div className="detail-tabs" role="tablist">
        <button
          type="button"
          id="tab-overview"
          role="tab"
          aria-selected={activeTab === 'overview'}
          className={`detail-tab ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => handleTabSelect('overview')}
        >
          Overview
        </button>
        <button
          type="button"
          id="tab-notes"
          role="tab"
          aria-selected={activeTab === 'notes'}
          className={`detail-tab ${activeTab === 'notes' ? 'active' : ''}`}
          onClick={() => handleTabSelect('notes')}
        >
          Notes
        </button>
        <button
          type="button"
          id="tab-citations"
          role="tab"
          aria-selected={activeTab === 'citations'}
          className={`detail-tab ${activeTab === 'citations' ? 'active' : ''}`}
          onClick={() => handleTabSelect('citations')}
        >
          Citations ({outgoingLinks.length + incomingLinks.length})
        </button>
        <button
          type="button"
          id="tab-bibtex"
          role="tab"
          aria-selected={activeTab === 'bibtex'}
          className={`detail-tab ${activeTab === 'bibtex' ? 'active' : ''}`}
          onClick={() => handleTabSelect('bibtex')}
        >
          BibTeX
        </button>
      </div>

      <div className="detail-scroll">
        {activeTab === 'overview' && (
          <>
            <section>
              <h3 className="detail-section-title">Abstract</h3>
              <p className="reading-prose">
                {paper.abstract || 'No abstract captured yet.'}
              </p>
            </section>

            <section>
              <label htmlFor="detail-summary-input" className="detail-section-title" style={{ display: 'block' }}>
                TL;DR Summary
              </label>
              <textarea
                id="detail-summary-input"
                className="textarea"
                rows={3}
                placeholder="One-paragraph synthesis of the core idea and why it matters..."
                value={paper.summary}
                onChange={(e) => onUpdatePaper(paper.id, { summary: e.target.value })}
              />
            </section>

            <section>
              <h3 className="detail-section-title">
                Key Takeaways ({paper.takeaways.length})
              </h3>

              <div className="takeaway-list">
                {paper.takeaways.map((tk) => (
                  <div key={tk.id} className="takeaway-row">
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minWidth: 0 }}>
                      <span className={`takeaway-cat takeaway-${tk.category}`}>
                        {TAKEAWAY_CATEGORY_LABELS[tk.category]}
                      </span>
                      <span style={{ fontSize: '0.88rem', lineHeight: 1.45 }}>{tk.text}</span>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ border: 0, background: 'transparent', padding: 2 }}
                      onClick={() => onDeleteTakeaway(paper.id, tk.id)}
                      aria-label="Delete takeaway"
                    >
                      <X size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddTakeaway} style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <select
                  className="select-inline"
                  value={takeawayCategory}
                  onChange={(e) => setTakeawayCategory(e.target.value as TakeawayCategory)}
                  aria-label="Takeaway category"
                >
                  {(Object.keys(TAKEAWAY_CATEGORY_LABELS) as TakeawayCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {TAKEAWAY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
                <input
                  id="input-new-takeaway"
                  type="text"
                  className="input"
                  placeholder="Add key finding, method, limitation, or question..."
                  value={takeawayText}
                  onChange={(e) => setTakeawayText(e.target.value)}
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  <Plus size={14} strokeWidth={1.75} />
                  <span>Add</span>
                </button>
              </form>
            </section>
          </>
        )}

        {activeTab === 'notes' && (
          <>
            <div className="notes-toolbar">
              <div className="segmented" role="group" aria-label="Notes view mode">
                <button
                  type="button"
                  className={`segmented-btn ${notesMode === 'write' ? 'active' : ''}`}
                  onClick={() => setNotesMode('write')}
                >
                  Write
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${notesMode === 'split' ? 'active' : ''}`}
                  onClick={() => setNotesMode('split')}
                >
                  Split
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${notesMode === 'preview' ? 'active' : ''}`}
                  onClick={() => setNotesMode('preview')}
                >
                  Preview
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                  {wordCount} words
                </span>
                <button
                  type="button"
                  id="btn-insert-note-template"
                  className="btn btn-sm"
                  onClick={() => {
                    const next = paper.notes.trim()
                      ? `${paper.notes.trim()}\n\n${READING_NOTE_TEMPLATE}`
                      : READING_NOTE_TEMPLATE;
                    onUpdatePaper(paper.id, { notes: next });
                  }}
                >
                  <Sparkles size={13} strokeWidth={1.75} />
                  <span>Reading Template</span>
                </button>
              </div>
            </div>

            <div className={notesMode === 'split' ? 'notes-split' : undefined}>
              {(notesMode === 'write' || notesMode === 'split') && (
                <textarea
                  id="detail-notes-editor"
                  className="textarea notes-editor"
                  placeholder="Write Markdown notes, equations summary, experimental critiques..."
                  value={paper.notes}
                  onChange={(e) => onUpdatePaper(paper.id, { notes: e.target.value })}
                />
              )}

              {(notesMode === 'preview' || notesMode === 'split') && (
                <div
                  id="detail-notes-preview"
                  className="markdown-preview"
                  dangerouslySetInnerHTML={{
                    __html:
                      renderedNotesHtml ||
                      '<p style="color: var(--ink-muted);">Markdown preview appears here.</p>',
                  }}
                />
              )}
            </div>
          </>
        )}

        {activeTab === 'citations' && (
          <>
            {(outgoingLinks.length > 0 || incomingLinks.length > 0) && (
              <section>
                <h3 className="detail-section-title">Neighborhood Map</h3>
                <div
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--surface-subtle)',
                    overflow: 'hidden',
                  }}
                >
                  <svg viewBox="0 0 460 190" style={{ width: '100%', height: 190, display: 'block' }}>
                    <defs>
                      <marker
                        id="mini-arrow"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3.5"
                        orient="auto"
                      >
                        <path d="M0,0 L7,3.5 L0,7 Z" fill="var(--accent)" />
                      </marker>
                    </defs>

                    {incomingLinks.slice(0, 4).map((l, idx) => {
                      const src = paperMap.get(l.fromPaperId);
                      if (!src) return null;
                      const y = 32 + idx * 40;
                      return (
                        <g key={l.id} style={{ cursor: 'pointer' }} onClick={() => onSelectPaper(src.id)}>
                          <path
                            d={`M 122 ${y} C 155 ${y}, 160 95, 185 95`}
                            fill="none"
                            stroke="var(--ink-muted)"
                            strokeWidth="1.5"
                            markerEnd="url(#mini-arrow)"
                          />
                          <rect x="10" y={y - 13} width="112" height="26" rx="4" fill="var(--surface)" stroke="var(--border-strong)" />
                          <text x="16" y={y + 4} fontSize="10.5" fill="var(--ink)" fontFamily="var(--font-mono)">
                            {src.bibtexKey.slice(0, 14)}
                          </text>
                        </g>
                      );
                    })}

                    {outgoingLinks.slice(0, 4).map((l, idx) => {
                      const dst = paperMap.get(l.toPaperId);
                      if (!dst) return null;
                      const y = 32 + idx * 40;
                      return (
                        <g key={l.id} style={{ cursor: 'pointer' }} onClick={() => onSelectPaper(dst.id)}>
                          <path
                            d={`M 275 95 C 300 95, 305 ${y}, 338 ${y}`}
                            fill="none"
                            stroke="var(--accent)"
                            strokeWidth="1.5"
                            markerEnd="url(#mini-arrow)"
                          />
                          <rect x="338" y={y - 13} width="112" height="26" rx="4" fill="var(--surface)" stroke="var(--border-strong)" />
                          <text x="344" y={y + 4} fontSize="10.5" fill="var(--ink)" fontFamily="var(--font-mono)">
                            {dst.bibtexKey.slice(0, 14)}
                          </text>
                        </g>
                      );
                    })}

                    <rect x="185" y="76" width="90" height="38" rx="5" fill="var(--rail-bg)" stroke="var(--rail-border)" />
                    <text
                      x="230"
                      y="99"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="var(--rail-ink)"
                      fontFamily="var(--font-mono)"
                    >
                      {paper.bibtexKey.slice(0, 12)}
                    </text>
                  </svg>
                </div>
              </section>
            )}

            <section>
              <h3 className="detail-section-title">Link to Library Paper</h3>
              {linkableCandidates.length === 0 ? (
                <p style={{ fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
                  Add at least one more paper to your library to create citation links.
                </p>
              ) : (
                <form
                  onSubmit={handleAddLink}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <div style={{ display: 'flex', gap: 6 }}>
                    <select
                      className="select"
                      style={{ width: 140, flexShrink: 0 }}
                      value={linkRelation}
                      onChange={(e) => setLinkRelation(e.target.value as CitationRelation)}
                      aria-label="Citation relation"
                    >
                      {(Object.keys(CITATION_RELATION_LABELS) as CitationRelation[]).map((rel) => (
                        <option key={rel} value={rel}>
                          {CITATION_RELATION_LABELS[rel]}
                        </option>
                      ))}
                    </select>
                    <select
                      className="select"
                      value={linkTargetId || linkableCandidates[0]?.id || ''}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      aria-label="Target library paper"
                    >
                      {linkableCandidates.map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.year} — {cand.title.slice(0, 58)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Optional note (e.g. replaces recurrent encoder)..."
                      value={linkNote}
                      onChange={(e) => setLinkNote(e.target.value)}
                    />
                    <button type="submit" className="btn btn-sm btn-primary">
                      <GitFork size={13} strokeWidth={1.75} />
                      <span>Link</span>
                    </button>
                  </div>
                </form>
              )}
            </section>

            {outgoingLinks.length > 0 && (
              <section>
                <h3 className="detail-section-title">Outgoing Links ({outgoingLinks.length})</h3>
                <div className="takeaway-list">
                  {outgoingLinks.map((l) => {
                    const target = paperMap.get(l.toPaperId);
                    if (!target) return null;
                    return (
                      <div key={l.id} className="takeaway-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="mono-chip">{CITATION_RELATION_LABELS[l.relation]}</span>
                            <button
                              type="button"
                              className="row-title-btn"
                              style={{ fontSize: '0.9rem' }}
                              onClick={() => onSelectPaper(target.id)}
                            >
                              {target.title}
                            </button>
                          </div>
                          {l.note && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', marginTop: 3 }}>
                              {l.note}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ border: 0, background: 'transparent', padding: 2 }}
                          onClick={() => onRemoveCitationLink(l.id)}
                          aria-label="Remove link"
                        >
                          <X size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {incomingLinks.length > 0 && (
              <section>
                <h3 className="detail-section-title">Referenced By ({incomingLinks.length})</h3>
                <div className="takeaway-list">
                  {incomingLinks.map((l) => {
                    const src = paperMap.get(l.fromPaperId);
                    if (!src) return null;
                    return (
                      <div key={l.id} className="takeaway-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="row-title-btn"
                              style={{ fontSize: '0.9rem' }}
                              onClick={() => onSelectPaper(src.id)}
                            >
                              {src.title}
                            </button>
                            <span className="mono-chip">{CITATION_RELATION_LABELS[l.relation]}</span>
                          </div>
                          {l.note && (
                            <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', marginTop: 3 }}>
                              {l.note}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ border: 0, background: 'transparent', padding: 2 }}
                          onClick={() => onRemoveCitationLink(l.id)}
                          aria-label="Remove link"
                        >
                          <X size={14} strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {detectedReferences.totalCount > 0 && (
              <section>
                <h3 className="detail-section-title">
                  Crossref Reference DOIs ({detectedReferences.totalCount})
                </h3>
                <div className="takeaway-list">
                  {detectedReferences.inLibrary.map((ref) => (
                    <div key={ref.doi} className="takeaway-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.87rem', fontWeight: 600 }}>{ref.target.title}</div>
                        <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                          {ref.doi}
                        </div>
                      </div>
                      {ref.alreadyLinked ? (
                        <span className="status-badge status-done">Linked</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => onAddCitationLink(paper.id, ref.target.id, 'cites')}
                        >
                          Link
                        </button>
                      )}
                    </div>
                  ))}
                  {detectedReferences.external.map((doi) => (
                    <div key={doi} className="takeaway-row">
                      <span className="mono" style={{ fontSize: '0.77rem', wordBreak: 'break-all' }}>
                        {doi}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={importingDoi === doi}
                        onClick={() => handleImportRefDoi(doi)}
                      >
                        {importingDoi === doi ? 'Fetching...' : 'Fetch & Link'}
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {activeTab === 'bibtex' && (
          <>
            <div>
              <label htmlFor="detail-bibtex-key" className="field-label">
                Citation Key
              </label>
              <input
                id="detail-bibtex-key"
                type="text"
                className="input mono"
                value={paper.bibtexKey}
                onChange={(e) => onUpdatePaper(paper.id, { bibtexKey: e.target.value })}
              />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="detail-section-title" style={{ marginBottom: 0 }}>
                  BibTeX Entry
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => copyText(bibtexText, 'BibTeX entry')}
                  >
                    <Copy size={13} strokeWidth={1.75} />
                    <span>Copy BibTeX</span>
                  </button>
                  <button type="button" className="btn btn-sm" onClick={downloadSingleBib}>
                    <Download size={13} strokeWidth={1.75} />
                    <span>.bib</span>
                  </button>
                </div>
              </div>
              <pre className="bibtex-block">{bibtexText}</pre>
            </div>

            <div>
              <span className="detail-section-title" style={{ display: 'block' }}>
                Formatted Citations
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="takeaway-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>APA</strong>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => copyText(formatCitation(paper, 'apa'), 'APA citation')}
                    >
                      <Copy size={12} strokeWidth={1.75} />
                      <span>Copy</span>
                    </button>
                  </div>
                  <p style={{ fontSize: '0.84rem', color: 'var(--ink)' }}>
                    {formatCitation(paper, 'apa')}
                  </p>
                </div>

                <div className="takeaway-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>IEEE</strong>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => copyText(formatCitation(paper, 'ieee'), 'IEEE citation')}
                    >
                      <Copy size={12} strokeWidth={1.75} />
                      <span>Copy</span>
                    </button>
                  </div>
                  <p style={{ fontSize: '0.84rem', color: 'var(--ink)' }}>
                    {formatCitation(paper, 'ieee')}
                  </p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
