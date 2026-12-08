import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Flame,
  Link2,
  Loader2,
  Lock,
  Plus,
  X,
} from 'lucide-react';
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type Collection,
  type Paper,
  type Priority,
  type ReadingStatus,
} from '../types/paper';
import { parseBibtex, type ParsedBibtexEntry } from '../services/bibtex';
import {
  fetchedDraftToTrendingPaper,
  fetchPaperMetadata,
  type FetchedPaperDraft,
} from '../services/paperApis';
import {
  buildCarouselSlides,
  computeReadTime,
  extractPaperBriefing,
  getDeckPalette,
} from '../services/deckBuilder';
import { stripLatex } from '../services/paperSummary';
import type { AddPaperOptions } from '../state/useTrackerStore';
import { PaperSlide } from './PaperSlide';

interface ImportModalProps {
  collections: Collection[];
  initialInput?: string;
  autoFetch?: boolean;
  onClose: () => void;
  onAddPaper: (
    draft: Omit<FetchedPaperDraft, 'sourceLabel'> & Partial<Pick<FetchedPaperDraft, 'sourceLabel'>>,
    options?: AddPaperOptions,
  ) => { paper: Paper; duplicate: boolean };
  onAddToMyFeed?: (draft: FetchedPaperDraft, options?: AddPaperOptions) => void;
  findDuplicate: (candidate: { arxivId?: string; doi?: string; title?: string }) => Paper | undefined;
  onOpenExisting: (paperId: string) => void;
  onNotify: (msg: string) => void;
}

type ImportTab = 'fetch' | 'bibtex' | 'manual';

export function ImportModal({
  collections,
  initialInput,
  autoFetch = false,
  onClose,
  onAddPaper,
  onAddToMyFeed,
  findDuplicate,
  onOpenExisting,
  onNotify,
}: ImportModalProps) {
  const [tab, setTab] = useState<ImportTab>('fetch');

  // Auto-fetch & instant card preview state
  const [identifierInput, setIdentifierInput] = useState(() => initialInput?.trim() ?? '');
  const autoFetchedRef = useRef(false);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [draft, setDraft] = useState<FetchedPaperDraft | null>(null);
  const [draftAuthorsText, setDraftAuthorsText] = useState('');
  const [draftStatus, setDraftStatus] = useState<ReadingStatus>('to_read');
  const [draftPriority, setDraftPriority] = useState<Priority>('medium');
  const [draftTags, setDraftTags] = useState('');
  const [draftCollectionId, setDraftCollectionId] = useState('');
  const [showEditDetails, setShowEditDetails] = useState(false);
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [brokenPreviewImages, setBrokenPreviewImages] = useState<Set<string>>(() => new Set());
  const previewTrackRef = useRef<HTMLDivElement | null>(null);

  // BibTeX batch import state
  const [bibRaw, setBibRaw] = useState('');
  const [selectedBibKeys, setSelectedBibKeys] = useState<Record<number, boolean>>({});
  const [bibStatus, setBibStatus] = useState<ReadingStatus>('to_read');
  const [bibCollectionId, setBibCollectionId] = useState('');

  // Manual entry state
  const [manualTitle, setManualTitle] = useState('');
  const [manualAuthors, setManualAuthors] = useState('');
  const [manualYear, setManualYear] = useState(String(new Date().getFullYear()));
  const [manualVenue, setManualVenue] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [manualPdfUrl, setManualPdfUrl] = useState('');
  const [manualArxivId, setManualArxivId] = useState('');
  const [manualDoi, setManualDoi] = useState('');
  const [manualAbstract, setManualAbstract] = useState('');
  const [manualStatus, setManualStatus] = useState<ReadingStatus>('to_read');
  const [manualPriority, setManualPriority] = useState<Priority>('medium');
  const [manualTags, setManualTags] = useState('');

  const parsedBibEntries: ParsedBibtexEntry[] = useMemo(() => {
    if (!bibRaw.trim()) return [];
    return parseBibtex(bibRaw);
  }, [bibRaw]);

  const duplicateForDraft = useMemo(() => {
    if (!draft) return undefined;
    return findDuplicate(draft);
  }, [draft, findDuplicate]);

  const previewCard = useMemo(() => {
    if (!draft) return null;
    const authors = draftAuthorsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const item = fetchedDraftToTrendingPaper({
      ...draft,
      authors: authors.length > 0 ? authors : draft.authors,
    });
    const briefing = extractPaperBriefing(item);
    const safeVisuals = briefing.visuals.filter(
      (v) => v.mediaKind === 'video' || !brokenPreviewImages.has(v.mediaUrl),
    );
    const slides = buildCarouselSlides({ ...briefing, visuals: safeVisuals });
    const palette = getDeckPalette(item.topic, item.arxivId);
    const displayTitle = briefing.paperTitle || stripLatex(item.title);
    const authorLine =
      item.authors.length > 0
        ? `${item.authors[0]}${item.authors.length > 1 ? ' et al.' : ''}`
        : item.orgName || 'arXiv Preprint';
    return {
      item,
      briefing,
      slides,
      palette,
      displayTitle,
      authorLine,
      readTime: computeReadTime(slides.length),
    };
  }, [draft, draftAuthorsText, brokenPreviewImages]);

  const scrollPreviewTo = (idx: number) => {
    if (!previewCard) return;
    const clamped = Math.max(0, Math.min(idx, previewCard.slides.length - 1));
    setPreviewSlideIdx(clamped);
    const track = previewTrackRef.current;
    if (track) {
      track.scrollTo({ left: clamped * track.clientWidth, behavior: 'smooth' });
    }
  };

  const runFetch = async (overrideInput?: string) => {
    const query = (overrideInput ?? identifierInput).trim();
    if (!query) return;
    if (overrideInput) setIdentifierInput(overrideInput);
    setFetching(true);
    setFetchError('');
    setDraft(null);
    setPreviewSlideIdx(0);
    setShowEditDetails(false);
    setBrokenPreviewImages(new Set());
    try {
      const result = await fetchPaperMetadata(query);
      setDraft(result);
      setDraftAuthorsText(result.authors.join(', '));
      setDraftTags(result.categories.slice(0, 3).map((c) => c.toLowerCase()).join(', '));
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Unable to fetch paper metadata.');
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    const trimmed = initialInput?.trim();
    if (!autoFetch || !trimmed || autoFetchedRef.current) return;
    autoFetchedRef.current = true;
    void runFetch(trimmed);
  }, [autoFetch, initialInput]);

  const buildEditedDraftAndOptions = () => {
    if (!draft || !draft.title.trim()) return null;
    const authors = draftAuthorsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = draftTags
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return {
      editedDraft: { ...draft, authors: authors.length > 0 ? authors : draft.authors },
      options: {
        status: draftStatus,
        priority: draftPriority,
        tags,
        collectionIds: draftCollectionId ? [draftCollectionId] : [],
      } as AddPaperOptions,
    };
  };

  const handleSaveFetched = (e: React.FormEvent) => {
    e.preventDefault();
    const built = buildEditedDraftAndOptions();
    if (!built) return;
    const { paper, duplicate } = onAddPaper(built.editedDraft, built.options);

    if (duplicate) {
      onNotify('Paper is already in your Library — opening existing record.');
      onOpenExisting(paper.id);
      onClose();
      return;
    }

    onNotify(`Saved "${paper.title.slice(0, 52)}${paper.title.length > 52 ? '...' : ''}" to Library`);
    onOpenExisting(paper.id);
    onClose();
  };

  const handleAddFetchedToMyFeed = () => {
    const built = buildEditedDraftAndOptions();
    if (!built) return;
    if (onAddToMyFeed) {
      onAddToMyFeed(built.editedDraft, built.options);
      return;
    }
    const { paper } = onAddPaper(built.editedDraft, built.options);
    onNotify(`Added "${paper.title.slice(0, 52)}"`);
    onClose();
  };

  const handleBibFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setBibRaw(text);
    const entries = parseBibtex(text);
    const nextSel: Record<number, boolean> = {};
    entries.forEach((_, idx) => {
      nextSel[idx] = true;
    });
    setSelectedBibKeys(nextSel);
  };

  const handleImportBibBatch = () => {
    let added = 0;
    let skipped = 0;
    parsedBibEntries.forEach((entry, idx) => {
      const checked = selectedBibKeys[idx] ?? true;
      if (!checked) return;
      const res = onAddPaper(
        {
          title: entry.title,
          authors: entry.authors,
          abstract: entry.abstract ?? '',
          publishedDate: `${entry.year}-01-01`,
          year: entry.year,
          venue: entry.venue,
          primaryCategory: entry.primaryCategory,
          categories: entry.primaryCategory ? [entry.primaryCategory] : [],
          arxivId: entry.arxivId,
          doi: entry.doi,
          url: entry.url ?? '',
        },
        {
          status: bibStatus,
          collectionIds: bibCollectionId ? [bibCollectionId] : [],
        },
      );
      if (res.duplicate) skipped++;
      else added++;
    });

    onNotify(
      `Imported ${added} paper${added === 1 ? '' : 's'} from BibTeX${skipped ? ` (${skipped} already in library)` : ''}.`,
    );
    onClose();
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    const year = Number.parseInt(manualYear, 10) || new Date().getFullYear();
    const authors = manualAuthors
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = manualTags
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const { paper, duplicate } = onAddPaper(
      {
        title: manualTitle.trim(),
        authors,
        abstract: manualAbstract.trim(),
        publishedDate: `${year}-01-01`,
        year,
        venue: manualVenue.trim(),
        categories: [],
        arxivId: manualArxivId.trim() || undefined,
        doi: manualDoi.trim() || undefined,
        url: manualUrl.trim(),
        pdfUrl: manualPdfUrl.trim() || undefined,
      },
      {
        status: manualStatus,
        priority: manualPriority,
        tags,
      },
    );

    onNotify(duplicate ? 'Paper already existed in Library.' : `Added "${paper.title}".`);
    onOpenExisting(paper.id);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="import-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="import-modal-title" className="modal-title">
            Add Paper as Card Deck
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close import modal"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="detail-tabs">
          <button
            type="button"
            id="import-tab-fetch"
            className={`detail-tab ${tab === 'fetch' ? 'active' : ''}`}
            onClick={() => setTab('fetch')}
          >
            Instant Card (arXiv / DOI / URL)
          </button>
          <button
            type="button"
            id="import-tab-bibtex"
            className={`detail-tab ${tab === 'bibtex' ? 'active' : ''}`}
            onClick={() => setTab('bibtex')}
          >
            BibTeX Import
          </button>
          <button
            type="button"
            id="import-tab-manual"
            className={`detail-tab ${tab === 'manual' ? 'active' : ''}`}
            onClick={() => setTab('manual')}
          >
            Manual Entry
          </button>
        </div>

        <div className="modal-body">
          {tab === 'fetch' && (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runFetch();
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <label htmlFor="import-identifier-input" className="field-label" style={{ marginBottom: 0 }}>
                  Paste any arXiv ID, arXiv / alphaXiv / Hugging Face link, DOI, or paper URL
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="import-identifier-input"
                    type="text"
                    className="input"
                    placeholder="e.g. 2305.18290, 10.1038/nature14539, or https://arxiv.org/abs/..."
                    value={identifierInput}
                    onChange={(e) => setIdentifierInput(e.target.value)}
                    autoFocus
                  />
                  <button
                    type="submit"
                    id="btn-fetch-metadata"
                    className="btn btn-primary"
                    disabled={fetching || !identifierInput.trim()}
                  >
                    {fetching ? (
                      <Loader2 size={15} strokeWidth={1.75} style={{ animation: 'spin 1s linear infinite' }} />
                    ) : (
                      <Link2 size={15} strokeWidth={1.75} />
                    )}
                    <span>{fetching ? 'Building...' : 'Preview Card'}</span>
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                  <span>Try:</span>
                  {['2305.18290', '10.1038/nature14539', 'https://arxiv.org/abs/2402.17764'].map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      className="mono-chip"
                      onClick={() => void runFetch(ex)}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </form>

              {fetchError && (
                <div className="status-banner error-banner" role="alert" style={{ marginBottom: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <AlertCircle size={16} strokeWidth={1.75} />
                    <span>{fetchError}</span>
                  </div>
                </div>
              )}

              {draft && previewCard && (() => {
                const { slides, briefing, palette, displayTitle, authorLine, readTime, item } = previewCard;
                const activeIdx = Math.min(previewSlideIdx, Math.max(0, slides.length - 1));
                const activeSlideObj = slides[activeIdx];
                const isDarkSlide =
                  activeSlideObj?.kind === 'cover' ||
                  activeSlideObj?.kind === 'equation' ||
                  (activeSlideObj?.kind === 'outro' && Boolean(activeSlideObj.points?.length)) ||
                  (activeSlideObj?.kind === 'visual' && activeSlideObj.mediaKind === 'video');
                const deckStyle = {
                  '--deck-deep': palette.deep,
                  '--deck-deep-soft': palette.deepSoft,
                  '--deck-paper': palette.paper,
                  '--deck-paper-alt': palette.paperAlt,
                  '--deck-ink': palette.ink,
                  '--deck-ink-soft': palette.inkSoft,
                  '--deck-glow': palette.glow,
                  '--deck-mark': palette.mark,
                  '--deck-hairline': palette.hairline,
                } as CSSProperties;

                return (
                  <form id="fetched-draft-form" onSubmit={handleSaveFetched} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className="import-deck-preview-wrap" style={deckStyle}>
                      <div
                        className={`post-stage import-deck-stage ${
                          isDarkSlide ? 'post-stage--dark' : 'post-stage--light'
                        }`}
                        onClick={(e) => {
                          if (slides.length <= 1) return;
                          const target = e.target as HTMLElement | null;
                          if (target?.closest('button, a, video[controls], .post-carousel-arrow')) {
                            return;
                          }
                          const rect = e.currentTarget.getBoundingClientRect();
                          const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
                          if (relX < 0.28 && activeIdx > 0) {
                            scrollPreviewTo(activeIdx - 1);
                          } else if (relX >= 0.28 && activeIdx < slides.length - 1) {
                            scrollPreviewTo(activeIdx + 1);
                          }
                        }}
                      >
                        {slides.length > 1 && (
                          <div className="post-progress-bar" aria-hidden="true">
                            {slides.map((_, sIdx) => (
                              <span
                                key={sIdx}
                                className={`post-progress-seg ${
                                  sIdx < activeIdx
                                    ? 'is-done'
                                    : sIdx === activeIdx
                                      ? 'is-active'
                                      : ''
                                }`}
                              />
                            ))}
                          </div>
                        )}

                        {slides.length > 1 && (
                          <span className="post-slide-counter" aria-live="polite">
                            {activeIdx + 1} / {slides.length}
                          </span>
                        )}

                        {slides.length > 1 && activeIdx > 0 && (
                          <button
                            type="button"
                            className="post-carousel-arrow post-carousel-arrow--prev"
                            aria-label="Previous preview slide"
                            onClick={(e) => {
                              e.stopPropagation();
                              scrollPreviewTo(activeIdx - 1);
                            }}
                          >
                            <ChevronLeft size={16} />
                          </button>
                        )}

                        {slides.length > 1 && activeIdx < slides.length - 1 && (
                          <button
                            type="button"
                            className="post-carousel-arrow post-carousel-arrow--next"
                            aria-label="Next preview slide"
                            onClick={(e) => {
                              e.stopPropagation();
                              scrollPreviewTo(activeIdx + 1);
                            }}
                          >
                            <ChevronRight size={16} />
                          </button>
                        )}

                        <div
                          ref={previewTrackRef}
                          className="post-carousel-track"
                          onScroll={(e) => {
                            const track = e.currentTarget;
                            if (!track.clientWidth) return;
                            const next = Math.round(track.scrollLeft / track.clientWidth);
                            if (next !== previewSlideIdx) setPreviewSlideIdx(next);
                          }}
                        >
                          {slides.map((slide, sIdx) => (
                            <PaperSlide
                              key={sIdx}
                              slide={slide}
                              briefing={briefing}
                              isActive={activeIdx === sIdx}
                              hasNext={slides.length > 1}
                              arxivId={item.arxivId}
                              displayTitle={displayTitle}
                              authorLine={authorLine}
                              slideCount={slides.length}
                              readTime={readTime}
                              coverMotif={palette.motif}
                              onAdvance={() => scrollPreviewTo(1)}
                              onBrokenImage={(url) =>
                                setBrokenPreviewImages((prev) => new Set(prev).add(url))
                              }
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="import-privacy-note">
                      <Lock size={13} strokeWidth={1.9} />
                      <span>
                        <strong>Only in your feed</strong> — stays privately on this device (resolved via {draft.sourceLabel}
                        {draft.mediaUrls && draft.mediaUrls.length > 0
                          ? ` · ${draft.mediaUrls.length} figure${draft.mediaUrls.length === 1 ? '' : 's'} extracted`
                          : ''}
                        ).
                      </span>
                    </div>

                    {duplicateForDraft && (
                      <div className="status-banner" style={{ marginBottom: 0 }}>
                        <span>Already in your Saved Library.</span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            onOpenExisting(duplicateForDraft.id);
                            onClose();
                          }}
                        >
                          Open Saved
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      className="import-details-toggle"
                      aria-expanded={showEditDetails}
                      onClick={() => setShowEditDetails((v) => !v)}
                    >
                      <span>Edit details, status &amp; tags</span>
                      <ChevronDown
                        size={15}
                        style={{
                          transform: showEditDetails ? 'rotate(180deg)' : 'none',
                          transition: 'transform 160ms ease',
                        }}
                      />
                    </button>

                    {showEditDetails && (
                      <div className="import-details-fields">
                        <div>
                          <label className="field-label">Title</label>
                          <input
                            type="text"
                            className="input"
                            value={draft.title}
                            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                            required
                          />
                        </div>

                        <div>
                          <label className="field-label">Authors (comma-separated)</label>
                          <input
                            type="text"
                            className="input"
                            value={draftAuthorsText}
                            onChange={(e) => setDraftAuthorsText(e.target.value)}
                          />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 10 }}>
                          <div>
                            <label className="field-label">Year</label>
                            <input
                              type="number"
                              className="input"
                              value={draft.year}
                              onChange={(e) => setDraft({ ...draft, year: Number(e.target.value) || 2026 })}
                            />
                          </div>
                          <div>
                            <label className="field-label">Venue / Source</label>
                            <input
                              type="text"
                              className="input"
                              value={draft.venue}
                              onChange={(e) => setDraft({ ...draft, venue: e.target.value })}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="field-label">Abstract</label>
                          <textarea
                            className="textarea"
                            rows={3}
                            value={draft.abstract}
                            onChange={(e) => setDraft({ ...draft, abstract: e.target.value })}
                          />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                          <div>
                            <label className="field-label">Status</label>
                            <select
                              className="select"
                              value={draftStatus}
                              onChange={(e) => setDraftStatus(e.target.value as ReadingStatus)}
                            >
                              {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((s) => (
                                <option key={s} value={s}>
                                  {STATUS_LABELS[s]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="field-label">Priority</label>
                            <select
                              className="select"
                              value={draftPriority}
                              onChange={(e) => setDraftPriority(e.target.value as Priority)}
                            >
                              {(Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => (
                                <option key={p} value={p}>
                                  {PRIORITY_LABELS[p]}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="field-label">Collection</label>
                            <select
                              className="select"
                              value={draftCollectionId}
                              onChange={(e) => setDraftCollectionId(e.target.value)}
                            >
                              <option value="">None</option>
                              {collections.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="field-label">Tags (comma-separated)</label>
                          <input
                            type="text"
                            className="input"
                            placeholder="e.g. rlhf, alignment, cs.lg"
                            value={draftTags}
                            onChange={(e) => setDraftTags(e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                  </form>
                );
              })()}
            </>
          )}

          {tab === 'bibtex' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span className="field-label" style={{ marginBottom: 0 }}>
                  Paste BibTeX entries or upload a <code>.bib</code> file
                </span>
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  <FileUp size={14} strokeWidth={1.75} />
                  <span>Load .bib File</span>
                  <input
                    type="file"
                    accept=".bib,.txt"
                    onChange={handleBibFileUpload}
                    style={{ display: 'none' }}
                  />
                </label>
              </div>

              <textarea
                id="import-bibtex-textarea"
                className="textarea mono"
                rows={7}
                placeholder={`@inproceedings{vaswani2017attention,\n  title={Attention Is All You Need},\n  author={Vaswani, Ashish and Shazeer, Noam},\n  booktitle={NeurIPS},\n  year={2017}\n}`}
                value={bibRaw}
                onChange={(e) => setBibRaw(e.target.value)}
              />

              {parsedBibEntries.length > 0 && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <label className="field-label">Import Status</label>
                      <select
                        className="select"
                        value={bibStatus}
                        onChange={(e) => setBibStatus(e.target.value as ReadingStatus)}
                      >
                        {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((s) => (
                          <option key={s} value={s}>
                            {STATUS_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="field-label">Assign Collection</label>
                      <select
                        className="select"
                        value={bibCollectionId}
                        onChange={(e) => setBibCollectionId(e.target.value)}
                      >
                        <option value="">None</option>
                        {collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="takeaway-list">
                    {parsedBibEntries.map((entry, idx) => {
                      const dup = findDuplicate({
                        arxivId: entry.arxivId,
                        doi: entry.doi,
                        title: entry.title,
                      });
                      const checked = selectedBibKeys[idx] ?? true;
                      return (
                        <label key={`${entry.bibtexKey}-${idx}`} className="takeaway-row" style={{ cursor: 'pointer' }}>
                          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedBibKeys((prev) => ({
                                  ...prev,
                                  [idx]: e.target.checked,
                                }))
                              }
                            />
                            <div>
                              <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{entry.title}</div>
                              <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                                {entry.authors.slice(0, 3).join(', ')} ({entry.year}) ·{' '}
                                <code>{entry.bibtexKey}</code>
                              </div>
                            </div>
                          </div>
                          {dup && <span className="tag-chip">Already saved</span>}
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}

          {tab === 'manual' && (
            <form
              id="manual-entry-form"
              onSubmit={handleManualSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: 11 }}
            >
              <div>
                <label className="field-label">Title *</label>
                <input
                  type="text"
                  className="input"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="field-label">Authors (comma-separated)</label>
                <input
                  type="text"
                  className="input"
                  placeholder="First Last, Second Last"
                  value={manualAuthors}
                  onChange={(e) => setManualAuthors(e.target.value)}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">Year</label>
                  <input
                    type="number"
                    className="input"
                    value={manualYear}
                    onChange={(e) => setManualYear(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Venue / Journal</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="e.g. SOSP 2025"
                    value={manualVenue}
                    onChange={(e) => setManualVenue(e.target.value)}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">Paper URL</label>
                  <input
                    type="url"
                    className="input"
                    placeholder="https://..."
                    value={manualUrl}
                    onChange={(e) => setManualUrl(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">PDF URL</label>
                  <input
                    type="url"
                    className="input"
                    placeholder="https://.../paper.pdf"
                    value={manualPdfUrl}
                    onChange={(e) => setManualPdfUrl(e.target.value)}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">arXiv ID (optional)</label>
                  <input
                    type="text"
                    className="input mono"
                    placeholder="2501.01234"
                    value={manualArxivId}
                    onChange={(e) => setManualArxivId(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">DOI (optional)</label>
                  <input
                    type="text"
                    className="input mono"
                    placeholder="10.1145/..."
                    value={manualDoi}
                    onChange={(e) => setManualDoi(e.target.value)}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div>
                  <label className="field-label">Status</label>
                  <select
                    className="select"
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as ReadingStatus)}
                  >
                    {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Priority</label>
                  <select
                    className="select"
                    value={manualPriority}
                    onChange={(e) => setManualPriority(e.target.value as Priority)}
                  >
                    {(Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Tags</label>
                  <input
                    type="text"
                    className="input"
                    placeholder="systems, gpu"
                    value={manualTags}
                    onChange={(e) => setManualTags(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="field-label">Abstract</label>
                <textarea
                  className="textarea"
                  rows={3}
                  value={manualAbstract}
                  onChange={(e) => setManualAbstract(e.target.value)}
                />
              </div>
            </form>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>

          {tab === 'fetch' && draft && (
            <>
              <button
                type="submit"
                form="fetched-draft-form"
                id="btn-confirm-add-fetched"
                className="btn"
              >
                <Check size={15} strokeWidth={1.75} />
                <span>Save Only</span>
              </button>
              <button
                type="button"
                id="btn-confirm-add-to-feed"
                className="btn btn-primary"
                onClick={handleAddFetchedToMyFeed}
              >
                <Flame size={15} strokeWidth={1.85} />
                <span>Add to My Feed</span>
              </button>
            </>
          )}

          {tab === 'bibtex' && parsedBibEntries.length > 0 && (
            <button
              type="button"
              id="btn-confirm-import-bibtex"
              className="btn btn-primary"
              onClick={handleImportBibBatch}
            >
              <Plus size={15} strokeWidth={1.75} />
              <span>
                Import{' '}
                {parsedBibEntries.filter((_, i) => selectedBibKeys[i] ?? true).length} Entries
              </span>
            </button>
          )}

          {tab === 'manual' && (
            <button
              type="submit"
              form="manual-entry-form"
              id="btn-confirm-manual"
              className="btn btn-primary"
              disabled={!manualTitle.trim()}
            >
              <Plus size={15} strokeWidth={1.75} />
              <span>Save Paper</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
