import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Flame, GitFork, Radar, SlidersHorizontal } from 'lucide-react';
import {
  type AppView,
  type LibraryDisplayMode,
  type LibrarySortField,
  type PaperDetailTab,
  type Priority,
  type ReadingStatus,
} from './types/paper';
import { papersToBibtex } from './services/bibtex';
import { useTrackerStore } from './state/useTrackerStore';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { FeedView } from './components/FeedView';
import { RadarView } from './components/RadarView';
import { LibraryView } from './components/LibraryView';
import { CitationGraphView } from './components/CitationGraphView';
import { WatchesView } from './components/WatchesView';
import { PaperDetailPane } from './components/PaperDetailPane';
import { ImportModal } from './components/ImportModal';
import { DataSettingsModal } from './components/DataSettingsModal';
import { KeyboardHelpModal } from './components/KeyboardHelpModal';
import { ToastStack } from './components/Toast';

const PRIORITY_RANK: Record<Priority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function parseHashRoute(): { view?: AppView; paperId?: string; feedArxivId?: string } {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return {};
  if (
    hash === 'feed' ||
    hash === 'radar' ||
    hash === 'library' ||
    hash === 'graph' ||
    hash === 'watches'
  ) {
    return { view: hash };
  }
  if (hash.startsWith('feed/')) {
    return { view: 'feed', feedArxivId: hash.slice('feed/'.length) };
  }
  if (hash.startsWith('paper/')) {
    return { paperId: hash.slice('paper/'.length) };
  }
  return {};
}

export function App() {
  const store = useTrackerStore();
  const { workspace } = store;

  const initialRoute = useMemo(() => parseHashRoute(), []);
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view ?? 'feed');
  const [focusedFeedArxivId, setFocusedFeedArxivId] = useState<string | null>(
    initialRoute.feedArxivId ?? null,
  );
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(initialRoute.paperId ?? null);
  const [detailTab, setDetailTab] = useState<PaperDetailTab>('overview');

  const [searchQuery, setSearchQuery] = useState('');
  const [libraryMode, setLibraryMode] = useState<LibraryDisplayMode>('list');
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [minRatingFilter, setMinRatingFilter] = useState<number>(0);
  const [tagFilter, setTagFilter] = useState<string | 'all'>('all');
  const [collectionFilter, setCollectionFilter] = useState<string | 'all'>('all');
  const [onlyHasNotes, setOnlyHasNotes] = useState(false);
  const [sortBy, setSortBy] = useState<LibrarySortField>('updated');

  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [dataSettingsOpen, setDataSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPaper = useMemo(
    () => workspace.papers.find((p) => p.id === selectedPaperId) ?? null,
    [workspace.papers, selectedPaperId],
  );

  // Lazy-load arXiv Radar only when user visits Radar view
  useEffect(() => {
    if (activeView === 'radar') {
      store.ensureRadarLoaded();
    }
  }, [activeView, store]);

  // Clear selection if paper no longer exists
  useEffect(() => {
    if (selectedPaperId && !selectedPaper) {
      setSelectedPaperId(null);
    }
  }, [selectedPaperId, selectedPaper]);

  // Sync URL hash
  useEffect(() => {
    const nextHash = selectedPaperId ? `#paper/${selectedPaperId}` : `#${activeView}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }, [activeView, selectedPaperId]);

  // Listen to browser back/forward hash changes
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      if (parsed.view) {
        setActiveView(parsed.view);
        setSelectedPaperId(null);
        setFocusedFeedArxivId(parsed.feedArxivId ?? null);
      } else if (parsed.paperId) {
        setSelectedPaperId(parsed.paperId);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const isAnyModalOpen = importOpen || dataSettingsOpen || shortcutsOpen;

  // Global keyboard shortcuts (/, i, ?, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (importOpen) setImportOpen(false);
        else if (dataSettingsOpen) setDataSettingsOpen(false);
        else if (shortcutsOpen) setShortcutsOpen(false);
        else if (selectedPaperId) setSelectedPaperId(null);
        return;
      }

      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (inInput || isAnyModalOpen) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'i') {
        e.preventDefault();
        setImportOpen(true);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importOpen, dataSettingsOpen, shortcutsOpen, selectedPaperId, isAnyModalOpen]);

  const openPaperDetail = useCallback((paperId: string) => {
    setSelectedPaperId(paperId);
  }, []);

  const filteredLibraryPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = workspace.papers.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && p.priority !== priorityFilter) return false;
      if (minRatingFilter > 0 && p.rating < minRatingFilter) return false;
      if (tagFilter !== 'all' && !p.tags.includes(tagFilter)) return false;
      if (collectionFilter !== 'all' && !p.collectionIds.includes(collectionFilter)) return false;
      if (onlyHasNotes && !p.notes.trim() && !p.summary.trim() && p.takeaways.length === 0) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.abstract.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q) ||
        p.venue.toLowerCase().includes(q) ||
        (p.arxivId?.toLowerCase().includes(q) ?? false) ||
        (p.doi?.toLowerCase().includes(q) ?? false) ||
        p.bibtexKey.toLowerCase().includes(q) ||
        p.authors.some((a) => a.toLowerCase().includes(q)) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    return list.sort((a, b) => {
      if (sortBy === 'published') return b.publishedDate.localeCompare(a.publishedDate);
      if (sortBy === 'priority') return PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
      if (sortBy === 'rating') return b.rating - a.rating || b.updatedAt.localeCompare(a.updatedAt);
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [
    workspace.papers,
    searchQuery,
    statusFilter,
    priorityFilter,
    minRatingFilter,
    tagFilter,
    collectionFilter,
    onlyHasNotes,
    sortBy,
  ]);

  const paperCountsByCollection = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of workspace.papers) {
      for (const cid of p.collectionIds) {
        counts[cid] = (counts[cid] ?? 0) + 1;
      }
    }
    return counts;
  }, [workspace.papers]);

  const clearLibraryFilters = () => {
    setStatusFilter('all');
    setPriorityFilter('all');
    setMinRatingFilter(0);
    setTagFilter('all');
    setCollectionFilter('all');
    setOnlyHasNotes(false);
  };

  const handleExportFilteredBib = () => {
    const bib = papersToBibtex(filteredLibraryPapers);
    const blob = new Blob([bib + '\n'], { type: 'application/x-bibtex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `offprint-export-${new Date().toISOString().slice(0, 10)}.bib`;
    a.click();
    URL.revokeObjectURL(url);
    store.pushToast({
      tone: 'success',
      message: `Exported ${filteredLibraryPapers.length} BibTeX entries.`,
    });
  };

  return (
    <div className="app-shell">
      <Sidebar
        activeView={activeView}
        statusFilter={statusFilter}
        collectionFilter={collectionFilter}
        trendingCount={store.trendingPapers.length}
        unreadRadarCount={store.unreadRadarCount}
        totalPapersCount={workspace.papers.length}
        linkCount={workspace.links.length}
        enabledWatchesCount={workspace.watches.filter((w) => w.enabled).length}
        statusCounts={store.statusCounts}
        collections={workspace.collections}
        paperCountsByCollection={paperCountsByCollection}
        mobileOpen={mobileRailOpen}
        onCloseMobile={() => setMobileRailOpen(false)}
        onNavigateView={(view) => {
          setActiveView(view);
          if (view === 'library') {
            clearLibraryFilters();
          }
        }}
        onSelectStatusFilter={(status) => {
          setActiveView('library');
          setStatusFilter(status);
          setCollectionFilter('all');
        }}
        onSelectCollectionFilter={(colId) => {
          setActiveView('library');
          setCollectionFilter(colId);
          setStatusFilter('all');
        }}
        onCreateCollection={(name, color) => store.createCollection(name, color)}
        onRenameCollection={(id, name) => store.renameCollection(id, name)}
        onDeleteCollection={(id) => {
          store.deleteCollection(id);
          if (collectionFilter === id) setCollectionFilter('all');
        }}
        onOpenDataSettings={() => setDataSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div className="workspace-column">
        <TopBar
          activeView={activeView}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchInputRef={searchInputRef}
          libraryMode={libraryMode}
          onChangeLibraryMode={setLibraryMode}
          trendingLoading={store.trendingLoading}
          onRefreshTrending={() => void store.refreshTrending()}
          radarProgress={store.radarProgress}
          lastRefreshIso={workspace.settings.lastRadarRefreshAt}
          onRefreshRadar={() => void store.refreshRadar()}
          onExportBibtex={handleExportFilteredBib}
          onOpenImport={() => setImportOpen(true)}
          onOpenMobileMenu={() => setMobileRailOpen(true)}
        />

        <main className="workspace-body">
          {activeView === 'feed' && (
            <FeedView
              items={store.trendingPapers}
              loading={store.trendingLoading}
              error={store.trendingError}
              papers={workspace.papers}
              collections={workspace.collections}
              savedArxivSet={store.savedArxivSet}
              likedSet={store.likedSet}
              searchQuery={searchQuery}
              focusedArxivId={focusedFeedArxivId}
              isModalOpen={isAnyModalOpen || Boolean(selectedPaper)}
              onSearchChange={setSearchQuery}
              onRefresh={() => void store.refreshTrending()}
              onSaveItem={(item, opts) =>
                store.saveTrendingPaperToLibrary(item, opts, openPaperDetail)
              }
              onToggleLike={store.toggleLikeArxiv}
              onOpenPaper={openPaperDetail}
              onOpenRadar={() => setActiveView('radar')}
              onClearFocusedArxiv={() => setFocusedFeedArxivId(null)}
              onNotify={(message) => store.pushToast({ tone: 'success', message })}
            />
          )}

          {activeView === 'radar' && (
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100%' }}>
              <RadarView
                entries={workspace.radarEntries}
                watches={workspace.watches}
                collections={workspace.collections}
                papers={workspace.papers}
                savedArxivSet={store.savedArxivSet}
                dismissedSet={store.dismissedSet}
                searchQuery={searchQuery}
                lastDigestSeenAt={workspace.settings.lastDigestSeenAt}
                radarProgress={store.radarProgress}
                isModalOpen={isAnyModalOpen || Boolean(selectedPaper)}
                onRefreshRadar={(watchId) => void store.refreshRadar(watchId)}
                onSaveEntry={(entry, opts) =>
                  store.saveRadarEntryToLibrary(entry, opts, openPaperDetail)
                }
                onDismissEntry={store.dismissRadarEntry}
                onUndismissEntry={store.undismissRadarEntry}
                onOpenPaper={openPaperDetail}
                onOpenWatches={() => setActiveView('watches')}
                onMarkDigestSeen={store.markDigestSeen}
                onNotify={(message) => store.pushToast({ tone: 'success', message })}
              />
            </div>
          )}

          {activeView === 'library' && (
            <LibraryView
              papers={filteredLibraryPapers}
              allPapersCount={workspace.papers.length}
              collections={workspace.collections}
              links={workspace.links}
              allTags={store.allTags}
              displayMode={libraryMode}
              selectedPaperId={selectedPaperId}
              statusFilter={statusFilter}
              priorityFilter={priorityFilter}
              minRatingFilter={minRatingFilter}
              tagFilter={tagFilter}
              collectionFilter={collectionFilter}
              onlyHasNotes={onlyHasNotes}
              sortBy={sortBy}
              onChangeStatusFilter={setStatusFilter}
              onChangePriorityFilter={setPriorityFilter}
              onChangeMinRatingFilter={setMinRatingFilter}
              onChangeTagFilter={setTagFilter}
              onChangeCollectionFilter={setCollectionFilter}
              onToggleOnlyHasNotes={() => setOnlyHasNotes((v) => !v)}
              onChangeSortBy={setSortBy}
              onClearFilters={clearLibraryFilters}
              onSelectPaper={openPaperDetail}
              onUpdatePaper={store.updatePaper}
              onNotify={(message) => store.pushToast({ tone: 'success', message })}
              onOpenImport={() => setImportOpen(true)}
            />
          )}

          {activeView === 'graph' && (
            <CitationGraphView
              papers={workspace.papers}
              links={workspace.links}
              collections={workspace.collections}
              selectedPaperId={selectedPaperId}
              onSelectPaper={openPaperDetail}
            />
          )}

          {activeView === 'watches' && (
            <WatchesView
              watches={workspace.watches}
              settings={workspace.settings}
              scanning={store.radarProgress.running}
              onToggleWatch={store.toggleWatch}
              onSaveWatch={store.saveWatch}
              onDeleteWatch={store.deleteWatch}
              onScanWatch={(id) => {
                void store.refreshRadar(id);
                setActiveView('radar');
              }}
              onScanAll={() => {
                void store.refreshRadar();
                setActiveView('radar');
              }}
              onUpdateSettings={store.updateSettings}
            />
          )}

          {selectedPaper && (
            <PaperDetailPane
              key={selectedPaper.id}
              paper={selectedPaper}
              allPapers={workspace.papers}
              collections={workspace.collections}
              links={workspace.links}
              allTags={store.allTags}
              activeTab={detailTab}
              onChangeTab={setDetailTab}
              onClose={() => setSelectedPaperId(null)}
              onSelectPaper={openPaperDetail}
              onUpdatePaper={store.updatePaper}
              onDeletePaper={store.deletePaper}
              onAddTakeaway={store.addTakeaway}
              onDeleteTakeaway={store.deleteTakeaway}
              onAddCitationLink={store.addCitationLink}
              onRemoveCitationLink={store.removeCitationLink}
              onImportReferencedPaper={(draft) => store.addPaper(draft).paper}
              onNotify={(message) => store.pushToast({ tone: 'info', message })}
            />
          )}
        </main>

        <nav className="mobile-bottom-nav" aria-label="Mobile view switcher">
          <button
            type="button"
            className={`mobile-bottom-btn ${activeView === 'feed' ? 'active' : ''}`}
            onClick={() => setActiveView('feed')}
          >
            <Flame size={18} strokeWidth={1.85} />
            <span>Feed</span>
          </button>
          <button
            type="button"
            className={`mobile-bottom-btn ${activeView === 'radar' ? 'active' : ''}`}
            onClick={() => setActiveView('radar')}
          >
            <Radar size={18} strokeWidth={1.85} />
            <span>Radar</span>
          </button>
          <button
            type="button"
            className={`mobile-bottom-btn ${activeView === 'library' ? 'active' : ''}`}
            onClick={() => setActiveView('library')}
          >
            <BookOpen size={18} strokeWidth={1.85} />
            <span>Library</span>
          </button>
          <button
            type="button"
            className={`mobile-bottom-btn ${activeView === 'graph' ? 'active' : ''}`}
            onClick={() => setActiveView('graph')}
          >
            <GitFork size={18} strokeWidth={1.85} />
            <span>Graph</span>
          </button>
          <button
            type="button"
            className={`mobile-bottom-btn ${activeView === 'watches' ? 'active' : ''}`}
            onClick={() => setActiveView('watches')}
          >
            <SlidersHorizontal size={18} strokeWidth={1.85} />
            <span>Watches</span>
          </button>
        </nav>
      </div>

      {importOpen && (
        <ImportModal
          collections={workspace.collections}
          onClose={() => setImportOpen(false)}
          onAddPaper={store.addPaper}
          findDuplicate={store.findDuplicatePaper}
          onOpenExisting={(id) => {
            setSelectedPaperId(id);
            setActiveView('library');
          }}
          onNotify={(message) => store.pushToast({ tone: 'success', message })}
        />
      )}

      {dataSettingsOpen && (
        <DataSettingsModal
          workspace={workspace}
          onClose={() => setDataSettingsOpen(false)}
          onRestoreBackup={store.restoreBackup}
          onRemoveStarterPapers={store.removeStarterPapers}
          onUpdateSettings={store.updateSettings}
        />
      )}

      {shortcutsOpen && <KeyboardHelpModal onClose={() => setShortcutsOpen(false)} />}

      <ToastStack toasts={store.toasts} onDismiss={store.dismissToast} />
    </div>
  );
}

export default App;
