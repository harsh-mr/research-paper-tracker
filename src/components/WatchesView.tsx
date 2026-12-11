import { useMemo, useState } from 'react';
import { Pencil, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { ARXIV_CATEGORIES, ARXIV_CATEGORY_GROUPS } from '../data/arxivCategories';
import { buildArxivQuery } from '../services/arxivParser';
import type { AppSettings, RadarWatch } from '../types/paper';

interface WatchesViewProps {
  watches: RadarWatch[];
  settings: AppSettings;
  scanning: boolean;
  onToggleWatch: (id: string) => void;
  onSaveWatch: (watch: Omit<RadarWatch, 'id'> & { id?: string }) => RadarWatch;
  onDeleteWatch: (id: string) => void;
  onScanWatch: (id: string) => void;
  onScanAll: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

const WATCH_COLORS = ['#0E7985', '#1E5B9E', '#1B6E44', '#8E5B08', '#A42E1D'];

export function WatchesView({
  watches,
  settings,
  scanning,
  onToggleWatch,
  onSaveWatch,
  onDeleteWatch,
  onScanWatch,
  onScanAll,
  onUpdateSettings,
}: WatchesViewProps) {
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [categories, setCategories] = useState<string[]>(['cs.AI', 'cs.CL']);
  const [keywords, setKeywords] = useState('');
  const [authors, setAuthors] = useState<string[]>([]);
  const [authorDraft, setAuthorDraft] = useState('');
  const [customCatDraft, setCustomCatDraft] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [maxResults, setMaxResults] = useState(20);
  const [color, setColor] = useState(WATCH_COLORS[0]);
  const [enabled, setEnabled] = useState(true);

  const resetForm = () => {
    setEditingId(undefined);
    setName('');
    setCategories(['cs.AI', 'cs.CL']);
    setKeywords('');
    setAuthors([]);
    setAuthorDraft('');
    setMaxResults(20);
    setColor(WATCH_COLORS[watches.length % WATCH_COLORS.length]);
    setEnabled(true);
  };

  const loadWatchIntoEditor = (watch: RadarWatch) => {
    setEditingId(watch.id);
    setName(watch.name);
    setCategories([...watch.categories]);
    setKeywords(watch.keywords);
    setAuthors([...watch.authors]);
    setMaxResults(watch.maxResults);
    setColor(watch.color);
    setEnabled(watch.enabled);
  };

  const toggleCategory = (code: string) => {
    setCategories((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const addAuthor = () => {
    const clean = authorDraft.trim();
    if (!clean) return;
    if (!authors.includes(clean)) {
      setAuthors((prev) => [...prev, clean]);
    }
    setAuthorDraft('');
  };

  const addCustomCategory = () => {
    const clean = customCatDraft.trim();
    if (!clean) return;
    if (!categories.includes(clean)) {
      setCategories((prev) => [...prev, clean]);
    }
    setCustomCatDraft('');
  };

  const liveQuery = useMemo(
    () => buildArxivQuery({ categories, keywords, authors }),
    [categories, keywords, authors],
  );

  const handleSubmit = (scanAfter: boolean) => {
    if (!liveQuery) return;
    const saved = onSaveWatch({
      id: editingId,
      name: name.trim() || categories.slice(0, 2).join(' + ') || 'Custom Watch',
      categories,
      keywords,
      authors,
      maxResults,
      color,
      enabled,
    });
    if (scanAfter) {
      onScanWatch(saved.id);
    }
    resetForm();
  };

  const filteredCategories = useMemo(() => {
    const q = catFilter.trim().toLowerCase();
    if (!q) return ARXIV_CATEGORIES;
    return ARXIV_CATEGORIES.filter(
      (c) => c.code.toLowerCase().includes(q) || c.label.toLowerCase().includes(q),
    );
  }, [catFilter]);

  return (
    <div className="main-scroll">
      <div className="filter-strip">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
            <span style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>Auto-sync cadence:</span>
            <select
              id="select-auto-refresh"
              className="select-inline"
              value={settings.autoRefreshHours}
              onChange={(e) =>
                onUpdateSettings({ autoRefreshHours: Number(e.target.value) as 0 | 6 | 12 | 24 })
              }
            >
              <option value={0}>Manual only</option>
              <option value={6}>Every 6 hours</option>
              <option value={12}>Every 12 hours</option>
              <option value={24}>Every 24 hours</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={onScanAll}
          disabled={scanning}
        >
          <RefreshCw
            size={15}
            strokeWidth={1.75}
            style={scanning ? { animation: 'spin 1s linear infinite' } : undefined}
          />
          <span>{scanning ? 'Scanning...' : 'Scan All Active Watches'}</span>
        </button>
      </div>

      <aside
        className="watches-helper-note"
        aria-label="How Radar Watches work"
        style={{
          marginBottom: 14,
          padding: '12px 14px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          background: 'var(--surface-subtle)',
          color: 'var(--ink-secondary)',
          fontSize: '0.84rem',
          lineHeight: 1.5,
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <p style={{ margin: 0 }}>
          <strong>Watch arXiv</strong> polls the arXiv API for new preprints matching your
          categories, keywords, and authors — separate from <strong>Follow</strong> in Topics
          (which only tunes For You rankings).
        </p>
        <p style={{ margin: 0 }}>
          The first scan of any newly added watch establishes a readable <strong>baseline</strong> so
          existing backlog papers don&apos;t flood your unread Radar badge; subsequent scans surface
          truly new releases as unread.
        </p>
      </aside>

      <div className="watches-layout">
        <section className="register-list" aria-label="Configured Radar Watches">
          {watches.length === 0 ? (
            <div className="empty-state" style={{ border: 0 }}>
              <p>No Radar Watches configured yet. Create one using the editor.</p>
            </div>
          ) : (
            watches.map((watch) => (
              <div key={watch.id} className="watch-item">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                    <span className="watch-dot" style={{ backgroundColor: watch.color }} />
                    <strong style={{ fontSize: '0.98rem' }}>{watch.name}</strong>
                    <span
                      className={`status-badge ${
                        watch.enabled ? 'status-done' : 'priority-low'
                      }`}
                    >
                      {watch.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onToggleWatch(watch.id)}
                    >
                      {watch.enabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onScanWatch(watch.id)}
                      disabled={scanning}
                      title="Scan this watch now"
                    >
                      <Play size={12} strokeWidth={1.75} />
                      <span>Scan</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      onClick={() => loadWatchIntoEditor(watch)}
                      aria-label={`Edit ${watch.name}`}
                    >
                      <Pencil size={13} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      onClick={() => onDeleteWatch(watch.id)}
                      aria-label={`Delete ${watch.name}`}
                    >
                      <Trash2 size={13} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {watch.categories.map((cat) => (
                    <span key={cat} className="mono-chip">
                      {cat}
                    </span>
                  ))}
                  {watch.keywords && (
                    <span className="tag-chip">keywords: {watch.keywords}</span>
                  )}
                  {watch.authors.map((a) => (
                    <span key={a} className="tag-chip">
                      author: {a}
                    </span>
                  ))}
                </div>

                <div
                  className="tabular-nums"
                  style={{ fontSize: '0.79rem', color: 'var(--ink-muted)' }}
                >
                  Max {watch.maxResults} results ·{' '}
                  {watch.lastCheckedAt
                    ? `Last scanned ${new Date(watch.lastCheckedAt).toLocaleString()} (${watch.lastCount ?? 0} found)`
                    : 'Not scanned yet'}
                </div>
              </div>
            ))
          )}
        </section>

        <section className="watch-panel" aria-label="Watch editor">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.08rem' }}>
              {editingId ? 'Edit Radar Watch' : 'Create Radar Watch'}
            </h2>
            {editingId && (
              <button type="button" className="btn btn-sm" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>

          <div>
            <label htmlFor="watch-name-input" className="field-label">
              Watch Name
            </label>
            <input
              id="watch-name-input"
              type="text"
              className="input"
              placeholder="e.g. LLM Reasoning & Tool Use"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="field-label" style={{ marginBottom: 0 }}>
                arXiv Categories ({categories.length} selected)
              </span>
              <input
                type="text"
                className="select-inline"
                placeholder="Filter categories..."
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                style={{ width: 145 }}
                aria-label="Filter arXiv categories"
              />
            </div>

            <div
              style={{
                maxHeight: 210,
                overflowY: 'auto',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              {ARXIV_CATEGORY_GROUPS.map((group) => {
                const items = filteredCategories.filter((c) => c.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group}>
                    <div
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 650,
                        color: 'var(--ink-muted)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        marginBottom: 5,
                      }}
                    >
                      {group}
                    </div>
                    <div className="category-grid">
                      {items.map((cat) => {
                        const active = categories.includes(cat.code);
                        return (
                          <button
                            key={cat.code}
                            type="button"
                            className={`cat-toggle ${active ? 'active' : ''}`}
                            onClick={() => toggleCategory(cat.code)}
                            title={cat.label}
                          >
                            <span className="mono">{cat.code}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <input
                type="text"
                className="input"
                placeholder="Add custom code (e.g. cs.SY)"
                value={customCatDraft}
                onChange={(e) => setCustomCatDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomCategory();
                  }
                }}
              />
              <button type="button" className="btn btn-sm" onClick={addCustomCategory}>
                Add
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="watch-keywords-input" className="field-label">
              Topics / Keywords (comma or OR separated)
            </label>
            <input
              id="watch-keywords-input"
              type="text"
              className="input"
              placeholder="e.g. multi-agent, speculative decoding, consensus"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="watch-author-input" className="field-label">
              Followed Authors
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                id="watch-author-input"
                type="text"
                className="input"
                placeholder="e.g. Ion Stoica"
                value={authorDraft}
                onChange={(e) => setAuthorDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addAuthor();
                  }
                }}
              />
              <button type="button" className="btn btn-sm" onClick={addAuthor}>
                <Plus size={14} strokeWidth={1.75} />
                <span>Add</span>
              </button>
            </div>
            {authors.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {authors.map((author) => (
                  <span key={author} className="tag-chip">
                    <span>{author}</span>
                    <button
                      type="button"
                      style={{ border: 0, background: 'transparent', padding: 0, display: 'inline-flex' }}
                      onClick={() => setAuthors((prev) => prev.filter((a) => a !== author))}
                      aria-label={`Remove author ${author}`}
                    >
                      <X size={12} strokeWidth={1.75} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem' }}>
              <span>Max papers</span>
              <select
                className="select-inline"
                value={maxResults}
                onChange={(e) => setMaxResults(Number(e.target.value))}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
                <option value={50}>50</option>
              </select>
            </label>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>Badge color</span>
              {WATCH_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={`Select color ${c}`}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '999px',
                    backgroundColor: c,
                    border: color === c ? '2px solid var(--ink)' : '2px solid transparent',
                  }}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="field-label">Generated arXiv API Query</span>
            <pre
              className="bibtex-block"
              style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.75rem' }}
            >
              {liveQuery || 'Select at least one category, keyword, or author.'}
            </pre>
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn"
              disabled={!liveQuery}
              onClick={() => handleSubmit(false)}
            >
              {editingId ? 'Save Changes' : 'Save Watch'}
            </button>
            <button
              type="button"
              id="btn-save-and-scan-watch"
              className="btn btn-primary"
              disabled={!liveQuery || scanning}
              onClick={() => handleSubmit(true)}
            >
              <Play size={14} strokeWidth={1.75} />
              <span>{editingId ? 'Save & Scan' : 'Create & Scan'}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
