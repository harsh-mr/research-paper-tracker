import { useMemo, useState } from 'react';
import { AlertCircle, Check, FileUp, Link2, Loader2, Plus, X } from 'lucide-react';
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  type Collection,
  type Paper,
  type Priority,
  type ReadingStatus,
} from '../types/paper';
import { parseBibtex, type ParsedBibtexEntry } from '../services/bibtex';
import { fetchPaperMetadata, type FetchedPaperDraft } from '../services/paperApis';
import type { AddPaperOptions } from '../state/useTrackerStore';

interface ImportModalProps {
  collections: Collection[];
  onClose: () => void;
  onAddPaper: (
    draft: Omit<FetchedPaperDraft, 'sourceLabel'> & Partial<Pick<FetchedPaperDraft, 'sourceLabel'>>,
    options?: AddPaperOptions,
  ) => { paper: Paper; duplicate: boolean };
  findDuplicate: (candidate: { arxivId?: string; doi?: string; title?: string }) => Paper | undefined;
  onOpenExisting: (paperId: string) => void;
  onNotify: (msg: string) => void;
}

type ImportTab = 'fetch' | 'bibtex' | 'manual';

export function ImportModal({
  collections,
  onClose,
  onAddPaper,
  findDuplicate,
  onOpenExisting,
  onNotify,
}: ImportModalProps) {
  const [tab, setTab] = useState<ImportTab>('fetch');

  // Auto-fetch state
  const [identifierInput, setIdentifierInput] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [draft, setDraft] = useState<FetchedPaperDraft | null>(null);
  const [draftAuthorsText, setDraftAuthorsText] = useState('');
  const [draftStatus, setDraftStatus] = useState<ReadingStatus>('to_read');
  const [draftPriority, setDraftPriority] = useState<Priority>('medium');
  const [draftTags, setDraftTags] = useState('');
  const [draftCollectionId, setDraftCollectionId] = useState('');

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

  const runFetch = async (overrideInput?: string) => {
    const query = (overrideInput ?? identifierInput).trim();
    if (!query) return;
    if (overrideInput) setIdentifierInput(overrideInput);
    setFetching(true);
    setFetchError('');
    setDraft(null);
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

  const handleSaveFetched = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || !draft.title.trim()) return;
    const authors = draftAuthorsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = draftTags
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const { paper, duplicate } = onAddPaper(
      { ...draft, authors },
      {
        status: draftStatus,
        priority: draftPriority,
        tags,
        collectionIds: draftCollectionId ? [draftCollectionId] : [],
      },
    );

    if (duplicate) {
      onNotify('Paper is already in your Library — opening existing record.');
      onOpenExisting(paper.id);
      onClose();
      return;
    }

    onNotify(`Imported "${paper.title.slice(0, 52)}${paper.title.length > 52 ? '...' : ''}"`);
    onOpenExisting(paper.id);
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
            Import Research Paper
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
            Auto-Fetch (arXiv / DOI / URL)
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
                  Paste an arXiv ID, DOI, Hugging Face paper link, or HTTPS paper URL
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
                    <span>{fetching ? 'Fetching...' : 'Fetch'}</span>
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

              {draft && (
                <form id="fetched-draft-form" onSubmit={handleSaveFetched} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--surface-subtle)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                      Resolved via {draft.sourceLabel}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {draft.arxivId && <span className="mono-chip">arXiv:{draft.arxivId}</span>}
                      {draft.doi && <span className="mono-chip">DOI:{draft.doi}</span>}
                    </div>
                  </div>

                  {duplicateForDraft && (
                    <div className="status-banner" style={{ marginBottom: 0 }}>
                      <span>This paper is already in your Library.</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onOpenExisting(duplicateForDraft.id);
                          onClose();
                        }}
                      >
                        Open Existing
                      </button>
                    </div>
                  )}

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
                </form>
              )}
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
            <button
              type="submit"
              form="fetched-draft-form"
              id="btn-confirm-add-fetched"
              className="btn btn-primary"
            >
              <Check size={15} strokeWidth={1.75} />
              <span>Add to Library</span>
            </button>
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
