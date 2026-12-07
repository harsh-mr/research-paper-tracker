import {
  Download,
  Kanban,
  List,
  Menu,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { AppView, LibraryDisplayMode, RadarRefreshProgress } from '../types/paper';

interface TopBarProps {
  activeView: AppView;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  libraryMode: LibraryDisplayMode;
  onChangeLibraryMode: (mode: LibraryDisplayMode) => void;
  trendingLoading: boolean;
  onRefreshTrending: () => void;
  radarProgress: RadarRefreshProgress;
  lastRefreshIso?: string;
  onRefreshRadar: () => void;
  onExportBibtex: () => void;
  onOpenImport: () => void;
  onOpenMobileMenu: () => void;
}

const VIEW_TITLES: Record<AppView, string> = {
  feed: 'Paper Feed',
  radar: 'arXiv Radar',
  library: 'Library',
  graph: 'Citation Graph',
  watches: 'Radar Watches',
};

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Not synced yet';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Synced just now';
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Synced ${hrs}h ago`;
  return `Synced ${new Date(iso).toISOString().slice(0, 10)}`;
}

export function TopBar({
  activeView,
  searchQuery,
  onSearchChange,
  searchInputRef,
  libraryMode,
  onChangeLibraryMode,
  trendingLoading,
  onRefreshTrending,
  radarProgress,
  lastRefreshIso,
  onRefreshRadar,
  onExportBibtex,
  onOpenImport,
  onOpenMobileMenu,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-icon mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={17} strokeWidth={1.75} />
        </button>
        <h1 className="topbar-title">{VIEW_TITLES[activeView]}</h1>
        {activeView === 'feed' && (
          <span className="topbar-meta">Visual demos, figures &amp; 3-line takeaways</span>
        )}
        {activeView === 'radar' && (
          <span className="topbar-meta tabular-nums">
            {radarProgress.running
              ? `Scanning ${radarProgress.currentWatchName} (${radarProgress.completed}/${radarProgress.total})`
              : formatRelativeTime(lastRefreshIso)}
          </span>
        )}
      </div>

      <div className="topbar-right">
        <div className="search-box">
          <Search size={15} strokeWidth={1.75} className="search-box-icon" />
          <input
            ref={searchInputRef}
            id="global-search-input"
            type="search"
            className="search-input"
            placeholder={
              activeView === 'feed'
                ? 'Filter papers, labs, topics...'
                : 'Search title, author, tag, arXiv ID...'
            }
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search papers"
          />
          <span className="search-shortcut">
            {searchQuery ? (
              <button
                type="button"
                className="btn-ghost"
                style={{ border: 0, background: 'transparent', padding: 2, display: 'inline-flex' }}
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
              >
                <X size={13} strokeWidth={1.75} />
              </button>
            ) : (
              <kbd className="kbd-hint">/</kbd>
            )}
          </span>
        </div>

        {activeView === 'feed' && (
          <button
            type="button"
            id="btn-refresh-feed"
            className="btn"
            onClick={onRefreshTrending}
            disabled={trendingLoading}
            title="Refresh visual paper feed"
          >
            <RefreshCw
              size={15}
              strokeWidth={1.75}
              style={trendingLoading ? { animation: 'spin 1s linear infinite' } : undefined}
            />
            <span className="topbar-actions-label">
              {trendingLoading ? 'Loading...' : 'Refresh'}
            </span>
          </button>
        )}

        {activeView === 'radar' && (
          <button
            type="button"
            id="btn-refresh-radar"
            className="btn"
            onClick={onRefreshRadar}
            disabled={radarProgress.running}
          >
            <RefreshCw
              size={15}
              strokeWidth={1.75}
              style={
                radarProgress.running
                  ? { animation: 'spin 1s linear infinite' }
                  : undefined
              }
            />
            <span className="topbar-actions-label">
              {radarProgress.running ? 'Scanning...' : 'Refresh Radar'}
            </span>
          </button>
        )}

        {activeView === 'library' && (
          <>
            <div className="segmented" role="group" aria-label="Library view mode">
              <button
                type="button"
                id="btn-mode-list"
                className={`segmented-btn ${libraryMode === 'list' ? 'active' : ''}`}
                onClick={() => onChangeLibraryMode('list')}
              >
                <List size={14} strokeWidth={1.75} />
                <span>List</span>
              </button>
              <button
                type="button"
                id="btn-mode-board"
                className={`segmented-btn ${libraryMode === 'board' ? 'active' : ''}`}
                onClick={() => onChangeLibraryMode('board')}
              >
                <Kanban size={14} strokeWidth={1.75} />
                <span>Pipeline</span>
              </button>
            </div>
            <button
              type="button"
              id="btn-export-filtered-bib"
              className="btn"
              onClick={onExportBibtex}
              title="Export filtered library as .bib"
            >
              <Download size={15} strokeWidth={1.75} />
              <span className="topbar-actions-label">Export .bib</span>
            </button>
          </>
        )}

        <button
          type="button"
          id="open-import-btn"
          className="btn btn-primary"
          onClick={onOpenImport}
        >
          <Plus size={16} strokeWidth={2} />
          <span className="topbar-actions-label">Import Paper</span>
        </button>
      </div>
    </header>
  );
}
