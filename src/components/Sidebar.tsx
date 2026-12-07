import { useState } from 'react';
import {
  BookOpen,
  Check,
  Database,
  Flame,
  FolderPlus,
  GitFork,
  HelpCircle,
  Pencil,
  Radar,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  STATUS_LABELS,
  type AppView,
  type Collection,
  type ReadingStatus,
} from '../types/paper';

interface SidebarProps {
  activeView: AppView;
  statusFilter: ReadingStatus | 'all';
  collectionFilter: string | 'all';
  trendingCount: number;
  unreadRadarCount: number;
  totalPapersCount: number;
  linkCount: number;
  enabledWatchesCount: number;
  statusCounts: Record<ReadingStatus, number>;
  collections: Collection[];
  paperCountsByCollection: Record<string, number>;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigateView: (view: AppView) => void;
  onSelectStatusFilter: (status: ReadingStatus) => void;
  onSelectCollectionFilter: (collectionId: string) => void;
  onCreateCollection: (name: string, color: string) => void;
  onRenameCollection: (id: string, name: string) => void;
  onDeleteCollection: (id: string) => void;
  onOpenDataSettings: () => void;
  onOpenShortcuts: () => void;
}

const COLLECTION_COLORS = ['#0E7985', '#1E5B9E', '#8E5B08', '#1B6E44', '#A42E1D'];

const STATUS_DOT_COLORS: Record<ReadingStatus, string> = {
  to_read: '#4F94E8',
  reading: '#2EA8B8',
  skimmed: '#D69B2D',
  done: '#3AA66E',
};

export function Sidebar({
  activeView,
  statusFilter,
  collectionFilter,
  trendingCount,
  unreadRadarCount,
  totalPapersCount,
  linkCount,
  enabledWatchesCount,
  statusCounts,
  collections,
  paperCountsByCollection,
  mobileOpen,
  onCloseMobile,
  onNavigateView,
  onSelectStatusFilter,
  onSelectCollectionFilter,
  onCreateCollection,
  onRenameCollection,
  onDeleteCollection,
  onOpenDataSettings,
  onOpenShortcuts,
}: SidebarProps) {
  const [creatingCol, setCreatingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColColor, setNewColColor] = useState(COLLECTION_COLORS[0]);
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColName, setEditingColName] = useState('');

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    onCreateCollection(newColName.trim(), newColColor);
    setNewColName('');
    setCreatingCol(false);
  };

  const handleRenameSubmit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (editingColName.trim()) {
      onRenameCollection(id, editingColName.trim());
    }
    setEditingColId(null);
  };

  return (
    <>
      <div
        className={`rail-backdrop ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`} aria-label="Workspace navigation">
        <div className="sidebar-brand">
          <div className="brand-lockup">
            <img src="/favicon.svg" alt="" className="brand-mark" />
            <div>
              <div className="brand-name">Offprint</div>
              <div className="brand-sub">Visual Paper Feed</div>
            </div>
          </div>
          <button
            type="button"
            className="rail-icon-btn rail-close-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <nav className="nav-section" aria-label="Primary sections">
            <div className="nav-section-header">
              <span>Discover &amp; Save</span>
            </div>
            <button
              type="button"
              id="nav-feed"
              className={`nav-item ${activeView === 'feed' ? 'active' : ''}`}
              onClick={() => {
                onNavigateView('feed');
                onCloseMobile();
              }}
            >
              <span className="nav-item-label">
                <Flame size={16} strokeWidth={1.75} />
                <span className="nav-item-text">Paper Feed</span>
              </span>
              {trendingCount > 0 && <span className="nav-count unread">{trendingCount}</span>}
            </button>

            <button
              type="button"
              id="nav-radar"
              className={`nav-item ${activeView === 'radar' ? 'active' : ''}`}
              onClick={() => {
                onNavigateView('radar');
                onCloseMobile();
              }}
            >
              <span className="nav-item-label">
                <Radar size={16} strokeWidth={1.75} />
                <span className="nav-item-text">arXiv Radar</span>
              </span>
              <span className={`nav-count ${unreadRadarCount > 0 ? 'unread' : ''}`}>
                {unreadRadarCount}
              </span>
            </button>

            <button
              type="button"
              id="nav-library"
              className={`nav-item ${
                activeView === 'library' && statusFilter === 'all' && collectionFilter === 'all'
                  ? 'active'
                  : ''
              }`}
              onClick={() => {
                onNavigateView('library');
                onCloseMobile();
              }}
            >
              <span className="nav-item-label">
                <BookOpen size={16} strokeWidth={1.75} />
                <span className="nav-item-text">Library</span>
              </span>
              <span className="nav-count">{totalPapersCount}</span>
            </button>

            <button
              type="button"
              id="nav-graph"
              className={`nav-item ${activeView === 'graph' ? 'active' : ''}`}
              onClick={() => {
                onNavigateView('graph');
                onCloseMobile();
              }}
            >
              <span className="nav-item-label">
                <GitFork size={16} strokeWidth={1.75} />
                <span className="nav-item-text">Citation Graph</span>
              </span>
              <span className="nav-count">{linkCount}</span>
            </button>

            <button
              type="button"
              id="nav-watches"
              className={`nav-item ${activeView === 'watches' ? 'active' : ''}`}
              onClick={() => {
                onNavigateView('watches');
                onCloseMobile();
              }}
            >
              <span className="nav-item-label">
                <SlidersHorizontal size={16} strokeWidth={1.75} />
                <span className="nav-item-text">Radar Watches</span>
              </span>
              <span className="nav-count">{enabledWatchesCount}</span>
            </button>
          </nav>

          <div className="nav-section" role="group" aria-label="Reading pipeline">
            <div className="nav-section-header">
              <span>Reading Queue</span>
            </div>
            {(Object.keys(STATUS_LABELS) as ReadingStatus[]).map((status) => (
              <button
                key={status}
                type="button"
                id={`nav-status-${status}`}
                className={`nav-item ${
                  activeView === 'library' && statusFilter === status ? 'active' : ''
                }`}
                onClick={() => {
                  onSelectStatusFilter(status);
                  onCloseMobile();
                }}
              >
                <span className="nav-item-label">
                  <span
                    className="rail-dot"
                    style={{ backgroundColor: STATUS_DOT_COLORS[status] }}
                  />
                  <span className="nav-item-text">{STATUS_LABELS[status]}</span>
                </span>
                <span className="nav-count">{statusCounts[status]}</span>
              </button>
            ))}
          </div>

          <div className="nav-section" role="group" aria-label="Collections">
            <div className="nav-section-header">
              <span>Collections</span>
              <button
                type="button"
                id="btn-new-collection"
                className="rail-icon-btn"
                title="New collection"
                aria-label="New collection"
                onClick={() => setCreatingCol((v) => !v)}
              >
                <FolderPlus size={14} strokeWidth={1.75} />
              </button>
            </div>

            {collections.map((col) =>
              editingColId === col.id ? (
                <form
                  key={col.id}
                  className="inline-collection-form"
                  onSubmit={(e) => handleRenameSubmit(e, col.id)}
                >
                  <input
                    type="text"
                    className="inline-collection-input"
                    value={editingColName}
                    onChange={(e) => setEditingColName(e.target.value)}
                    autoFocus
                    aria-label="Collection name"
                  />
                  <button
                    type="submit"
                    className="rail-icon-btn"
                    aria-label="Save collection name"
                  >
                    <Check size={14} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    className="rail-icon-btn"
                    aria-label="Cancel rename"
                    onClick={() => setEditingColId(null)}
                  >
                    <X size={14} strokeWidth={1.75} />
                  </button>
                </form>
              ) : (
                <div key={col.id} className="collection-row">
                  <button
                    type="button"
                    className={`nav-item ${
                      activeView === 'library' && collectionFilter === col.id ? 'active' : ''
                    }`}
                    onClick={() => {
                      onSelectCollectionFilter(col.id);
                      onCloseMobile();
                    }}
                  >
                    <span className="nav-item-label">
                      <span className="rail-dot" style={{ backgroundColor: col.color }} />
                      <span className="nav-item-text">{col.name}</span>
                    </span>
                    <span className="nav-count">{paperCountsByCollection[col.id] ?? 0}</span>
                  </button>
                  <div className="collection-actions">
                    <button
                      type="button"
                      className="rail-icon-btn"
                      aria-label={`Rename ${col.name}`}
                      onClick={() => {
                        setEditingColId(col.id);
                        setEditingColName(col.name);
                      }}
                    >
                      <Pencil size={12} strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      className="rail-icon-btn"
                      aria-label={`Delete ${col.name}`}
                      onClick={() => onDeleteCollection(col.id)}
                    >
                      <Trash2 size={12} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              ),
            )}

            {creatingCol && (
              <form className="inline-collection-form" onSubmit={handleCreateSubmit}>
                <input
                  type="text"
                  id="new-collection-name-input"
                  className="inline-collection-input"
                  placeholder="Collection name..."
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  autoFocus
                />
                <button
                  type="button"
                  className="rail-icon-btn"
                  aria-label="Cycle collection color"
                  onClick={() => {
                    const idx = COLLECTION_COLORS.indexOf(newColColor);
                    setNewColColor(COLLECTION_COLORS[(idx + 1) % COLLECTION_COLORS.length]);
                  }}
                >
                  <span className="rail-dot" style={{ backgroundColor: newColColor }} />
                </button>
                <button type="submit" className="rail-icon-btn" aria-label="Create collection">
                  <Check size={14} strokeWidth={1.75} />
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            id="btn-data-backup"
            className="nav-item"
            onClick={() => {
              onOpenDataSettings();
              onCloseMobile();
            }}
          >
            <span className="nav-item-label">
              <Database size={16} strokeWidth={1.75} />
              <span className="nav-item-text">Data &amp; Backup</span>
            </span>
          </button>
          <button
            type="button"
            id="btn-keyboard-help"
            className="nav-item"
            onClick={() => {
              onOpenShortcuts();
              onCloseMobile();
            }}
          >
            <span className="nav-item-label">
              <HelpCircle size={16} strokeWidth={1.75} />
              <span className="nav-item-text">Shortcuts</span>
            </span>
            <span className="nav-count">?</span>
          </button>
        </div>
      </aside>
    </>
  );
}
