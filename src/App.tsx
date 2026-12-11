import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Compass,
  Download,
  GitFork,
  Kanban,
  Layers,
  List,
  Newspaper,
  Pencil,
  Plus,
  Radar,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppView,
  LibraryDisplayMode,
  LibrarySortField,
  PaperDetailTab,
  Priority,
  ReadingStatus,
  TrendingPaper,
} from './types/paper';
import { useTrackerStore, type AddPaperOptions } from './state/useTrackerStore';
import { usePwa } from './state/usePwa';
import {
  extractSharedImportInput,
  hasImportActionParam,
  stripPwaLaunchParams,
  syncThemeColorMeta,
} from './services/pwa';
import { papersToBibtex } from './services/bibtex';
import {
  buildPostShareUrl,
  parseShareLocation,
  resolveSharedPostById,
  trendingItemToShareablePost,
  type ShareablePost,
} from './services/sharePost';
import { stripLatex } from './services/paperSummary';
import type { BriefsFilter } from './services/topicCatalog';
import { TopBar, type ThemeMode } from './components/TopBar';
import { FeedView } from './components/FeedView';
import { ExploreView } from './components/ExploreView';
import { FlowView, type BriefsChannel } from './components/FlowView';
import { RadarView } from './components/RadarView';
import { LibraryView } from './components/LibraryView';
import { CitationGraphView } from './components/CitationGraphView';
import { WatchesView } from './components/WatchesView';
import { PaperDetailPane } from './components/PaperDetailPane';
import { ImportModal } from './components/ImportModal';
import { InstallGuideModal } from './components/InstallGuideModal';
import { DataSettingsModal } from './components/DataSettingsModal';
import { KeyboardHelpModal } from './components/KeyboardHelpModal';
import { SharePostSheet } from './components/SharePostSheet';
import { ToastStack } from './components/Toast';
import { findSeoCollectionPage, SEO_COLLECTION_PAGES, SITE_TITLE } from '../shared/seo';

const COLLECTION_COLORS = [
  '#d64218',
  '#1b4f8a',
  '#185e3a',
  '#7d4f07',
  '#6d3b8e',
  '#3f3e39',
];

const PRIORITY_RANK: Record<Priority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Never synced';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function App() {
  const initialRoute = useMemo(
    () =>
      parseShareLocation({
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
      }),
    [],
  );
  const store = useTrackerStore({ linkedArxivId: initialRoute.focusedArxivId });
  const { workspace } = store;

  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [briefsChannel, setBriefsChannel] = useState<BriefsChannel>(
    initialRoute.initialBriefsChannel ?? 'for-you',
  );
  const [briefsFilter, setBriefsFilter] = useState<BriefsFilter | null>(null);
  const [topicRoom, setTopicRoom] = useState<BriefsFilter | null>(
    initialRoute.initialTopicRoom ?? null,
  );
  const [focusedFeedArxivId, setFocusedFeedArxivId] = useState<string | null>(
    initialRoute.focusedArxivId ?? null,
  );
  const [focusedFeedSlideIndex, setFocusedFeedSlideIndex] = useState<number | null>(
    initialRoute.focusedSlideIndex ?? null,
  );
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(
    initialRoute.selectedPaperId ?? null,
  );
  const [detailTab, setDetailTab] = useState<PaperDetailTab>('overview');
  const [resolvedSharedPost, setResolvedSharedPost] = useState<TrendingPaper | null>(null);
  const [resolvingSharedPost, setResolvingSharedPost] = useState(false);

  const [theme, setTheme] = useState<ThemeMode>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
      ? 'dark'
      : 'light',
  );

  // Library filters & mode
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ReadingStatus | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<Priority | 'all'>('all');
  const [minRatingFilter, setMinRatingFilter] = useState(0);
  const [tagFilter, setTagFilter] = useState<string | 'all'>('all');
  const [collectionFilter, setCollectionFilter] = useState<string | 'all'>('all');
  const [onlyHasNotes, setOnlyHasNotes] = useState(false);
  const [sortBy, setSortBy] = useState<LibrarySortField>('updated');
  const [libraryMode, setLibraryMode] = useState<LibraryDisplayMode>('list');

  const initialLaunch = useMemo(() => {
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const sharedInput = extractSharedImportInput(search);
    const importAction = hasImportActionParam(search);
    return {
      sharedInput: sharedInput ?? '',
      openImport: Boolean(sharedInput) || importAction,
    };
  }, []);

  // Modals
  const [importOpen, setImportOpen] = useState(initialLaunch.openImport);
  const [sharedImportInput, setSharedImportInput] = useState(initialLaunch.sharedInput);
  const [dataSettingsOpen, setDataSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareablePost | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  const applyPwaUpdateRef = useRef<() => void>(() => {});
  const pwa = usePwa({
    onUpdateReady: () => {
      store.pushToast({
        tone: 'info',
        message: 'A new version of Quanta Feed is ready.',
        actionLabel: 'Reload',
        onAction: () => applyPwaUpdateRef.current(),
        persistent: true,
      });
    },
    onBackOnline: () => {
      store.pushToast({
        tone: 'info',
        message: 'Back online.',
        actionLabel: 'Refresh',
        onAction: () => void store.refreshTrending(),
      });
    },
    onInstalled: () => {
      store.pushToast({
        tone: 'success',
        message: 'Quanta Feed installed on this device.',
      });
    },
  });
  applyPwaUpdateRef.current = pwa.applyUpdate;

  const handleInstallApp = useCallback(() => {
    if (pwa.canInstall) {
      void pwa.promptInstall().then((outcome) => {
        if (outcome === 'unavailable') {
          setInstallGuideOpen(true);
        }
      });
    } else {
      setInstallGuideOpen(true);
    }
  }, [pwa.canInstall, pwa.promptInstall]);

  // Inline collections CRUD inside Saved -> Library
  const [newColOpen, setNewColOpen] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColColor, setNewColColor] = useState(COLLECTION_COLORS[0]);
  const [renamingColId, setRenamingColId] = useState<string | null>(null);
  const [renamingColName, setRenamingColName] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Strip one-shot PWA launch params (`?share=1&...`, `?action=import`) after reading them
  useEffect(() => {
    const cleaned = stripPwaLaunchParams(window.location);
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (cleaned !== current) {
      window.history.replaceState(null, '', cleaned);
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    syncThemeColorMeta(theme);
    try {
      localStorage.setItem('offprint_theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  // Lazy-load Radar when opened & reset scroll position on top-level view switches
  useEffect(() => {
    if (activeView === 'radar') {
      void store.ensureRadarLoaded();
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeView, store.ensureRadarLoaded]);

  // Listen to browser hashchange & popstate (back/forward navigation on ?paper=... and pillar routes)
  useEffect(() => {
    const applyParsed = (parsed: ReturnType<typeof parseShareLocation>) => {
      setActiveView(parsed.view);
      setFocusedFeedArxivId(parsed.focusedArxivId ?? null);
      setFocusedFeedSlideIndex(parsed.focusedSlideIndex ?? null);
      if (parsed.initialBriefsChannel) {
        setBriefsChannel(parsed.initialBriefsChannel);
        setBriefsFilter(null);
      } else if (parsed.view === 'flow') {
        setBriefsChannel('for-you');
      }
      if (parsed.view === 'explore') {
        setTopicRoom(parsed.initialTopicRoom ?? null);
      }
      if (parsed.selectedPaperId) {
        setSelectedPaperId(parsed.selectedPaperId);
      }
    };
    const onHashChange = () => {
      applyParsed(
        parseShareLocation({
          pathname: '/',
          search: '',
          hash: window.location.hash,
        }),
      );
    };
    const onPopState = () => {
      applyParsed(
        parseShareLocation({
          pathname: window.location.pathname,
          search: window.location.search,
          hash: window.location.hash,
        }),
      );
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Resolve a focused shared post on demand when it isn't in today's live feed
  const hasFocusedInFeed = useMemo(() => {
    if (!focusedFeedArxivId) return false;
    const key = focusedFeedArxivId.toLowerCase().trim().replace(/^arxiv:/, '').replace(/v\d+$/, '');
    return store.trendingPapers.some(
      (p) => p.arxivId.toLowerCase().trim().replace(/^arxiv:/, '').replace(/v\d+$/, '') === key,
    );
  }, [focusedFeedArxivId, store.trendingPapers]);

  useEffect(() => {
    if (!focusedFeedArxivId) {
      setResolvedSharedPost(null);
      setResolvingSharedPost(false);
      return;
    }

    if (hasFocusedInFeed) {
      setResolvedSharedPost(null);
      setResolvingSharedPost(false);
      return;
    }

    // Wait for initial feed load so we don't fire duplicate network calls for items already in today's feed
    if (store.trendingLoading) {
      setResolvingSharedPost(true);
      return;
    }

    let cancelled = false;
    setResolvingSharedPost(true);
    setResolvedSharedPost(null);

    void resolveSharedPostById(focusedFeedArxivId, store.curatedDecks).then((found) => {
      if (cancelled) return;
      setResolvedSharedPost(found);
      setResolvingSharedPost(false);
    });

    return () => {
      cancelled = true;
    };
  }, [focusedFeedArxivId, hasFocusedInFeed, store.trendingLoading, store.curatedDecks]);

  // Keep browser URL cleanly synced with canonical SEO pillar/topic paths and ?paper= deep links
  useEffect(() => {
    let nextUrl = '/';
    if (activeView === 'feed' && focusedFeedArxivId) {
      const full = buildPostShareUrl(focusedFeedArxivId, {
        origin: window.location.origin,
        slideNumber:
          typeof focusedFeedSlideIndex === 'number' && focusedFeedSlideIndex > 0
            ? focusedFeedSlideIndex + 1
            : undefined,
      });
      const parsed = new URL(full);
      nextUrl = `${parsed.pathname}${parsed.search}`;
    } else if (selectedPaperId && activeView === 'library') {
      nextUrl = `/#paper/${encodeURIComponent(selectedPaperId)}`;
    } else if (activeView === 'flow') {
      if (!briefsFilter && briefsChannel === 'papers') {
        nextUrl = '/papers';
      } else if (!briefsFilter && briefsChannel === 'tech') {
        nextUrl = '/tech-news';
      } else {
        nextUrl = '/';
      }
    } else if (activeView === 'explore') {
      const matchedSeo = topicRoom
        ? SEO_COLLECTION_PAGES.find(
            (p) =>
              ((topicRoom.kind === 'topic' && p.kind === 'topic') ||
                (topicRoom.kind === 'lens' && p.kind === 'lens')) &&
              p.filterValue.toLowerCase() === topicRoom.value.toLowerCase(),
          )
        : undefined;
      nextUrl = matchedSeo ? matchedSeo.path : '/topics';
    } else {
      nextUrl = `/#${activeView}`;
    }

    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentUrl !== nextUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [
    activeView,
    briefsChannel,
    briefsFilter,
    topicRoom,
    focusedFeedArxivId,
    focusedFeedSlideIndex,
    selectedPaperId,
  ]);

  // Keep document.title aligned with the focused shared post or active SEO pillar page
  useEffect(() => {
    if (activeView === 'feed' && focusedFeedArxivId) {
      const key = focusedFeedArxivId.toLowerCase().trim();
      const matched =
        store.trendingPapers.find((p) => p.arxivId.toLowerCase().trim() === key) ??
        resolvedSharedPost;
      if (matched) {
        document.title = `${stripLatex(matched.title)} — Quanta Feed`;
        return;
      }
    }
    const seoPage = findSeoCollectionPage(window.location.pathname);
    if (seoPage) {
      document.title = seoPage.title;
      return;
    }
    document.title = SITE_TITLE;
  }, [
    activeView,
    briefsChannel,
    briefsFilter,
    topicRoom,
    focusedFeedArxivId,
    store.trendingPapers,
    resolvedSharedPost,
  ]);

  const clearLibraryFilters = useCallback(() => {
    setStatusFilter('all');
    setPriorityFilter('all');
    setMinRatingFilter(0);
    setTagFilter('all');
    setCollectionFilter('all');
    setOnlyHasNotes(false);
  }, []);

  const paperCountsByCollection = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of workspace.papers) {
      for (const cid of p.collectionIds) {
        counts[cid] = (counts[cid] ?? 0) + 1;
      }
    }
    return counts;
  }, [workspace.papers]);

  const filteredLibraryPapers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = workspace.papers.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && p.priority !== priorityFilter) return false;
      if (minRatingFilter > 0 && p.rating < minRatingFilter) return false;
      if (tagFilter !== 'all' && !p.tags.includes(tagFilter)) return false;
      if (collectionFilter !== 'all' && !p.collectionIds.includes(collectionFilter)) return false;
      if (
        onlyHasNotes &&
        p.notes.trim().length === 0 &&
        p.takeaways.length === 0 &&
        p.summary.trim().length === 0
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.authors.some((a) => a.toLowerCase().includes(q)) ||
        p.venue.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        (p.arxivId ?? '').toLowerCase().includes(q) ||
        (p.doi ?? '').toLowerCase().includes(q) ||
        p.bibtexKey.toLowerCase().includes(q) ||
        p.abstract.toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'published') {
        return (
          (b.publishedDate || '').localeCompare(a.publishedDate || '') ||
          b.year - a.year ||
          b.updatedAt.localeCompare(a.updatedAt)
        );
      }
      if (sortBy === 'rating') return b.rating - a.rating || b.updatedAt.localeCompare(a.updatedAt);
      if (sortBy === 'priority') {
        return (
          PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
          b.updatedAt.localeCompare(a.updatedAt)
        );
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    return list;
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

  const selectedPaper = useMemo(
    () => workspace.papers.find((p) => p.id === selectedPaperId) ?? null,
    [workspace.papers, selectedPaperId],
  );

  const handleOpenPaper = useCallback((paperId: string) => {
    setSelectedPaperId(paperId);
    setActiveView('library');
  }, []);

  useEffect(() => {
    if (activeView !== 'library' && activeView !== 'graph') {
      setSelectedPaperId(null);
    }
  }, [activeView]);

  const handleExportFilteredBib = useCallback(() => {
    const target = filteredLibraryPapers.length > 0 ? filteredLibraryPapers : workspace.papers;
    if (target.length === 0) {
      store.pushToast({ tone: 'info', message: 'No papers in your library to export.' });
      return;
    }
    const bib = papersToBibtex(target);
    const blob = new Blob([bib + '\n'], { type: 'application/x-bibtex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quanta-feed-library-${new Date().toISOString().slice(0, 10)}.bib`;
    a.click();
    URL.revokeObjectURL(url);
    store.pushToast({
      tone: 'success',
      message: `Exported ${target.length} paper${target.length === 1 ? '' : 's'} as BibTeX.`,
    });
  }, [filteredLibraryPapers, workspace.papers, store]);

  const isAnyModalOpen =
    importOpen || dataSettingsOpen || shortcutsOpen || installGuideOpen || Boolean(shareTarget);

  const feedItems = useMemo(() => {
    if (!resolvedSharedPost) return store.trendingPapers;
    const key = resolvedSharedPost.arxivId.toLowerCase().trim();
    if (store.trendingPapers.some((p) => p.arxivId.toLowerCase().trim() === key)) {
      return store.trendingPapers;
    }
    return [resolvedSharedPost, ...store.trendingPapers];
  }, [store.trendingPapers, resolvedSharedPost]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (shareTarget) {
          setShareTarget(null);
          return;
        }
        if (importOpen) {
          setImportOpen(false);
          setSharedImportInput('');
          return;
        }
        if (dataSettingsOpen) {
          setDataSettingsOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (installGuideOpen) {
          setInstallGuideOpen(false);
          return;
        }
        if (selectedPaperId && (activeView === 'library' || activeView === 'graph')) {
          setSelectedPaperId(null);
          return;
        }
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          searchInputRef.current.focus();
        } else {
          setActiveView('explore');
          requestAnimationFrame(() => {
            document.querySelector<HTMLInputElement>('.explore-search-input')?.focus();
          });
        }
      } else if (e.key === 'i') {
        e.preventDefault();
        setImportOpen(true);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shareTarget,
    importOpen,
    dataSettingsOpen,
    shortcutsOpen,
    installGuideOpen,
    selectedPaperId,
    activeView,
  ]);

  const isSavedSection =
    activeView === 'library' || activeView === 'graph' || activeView === 'watches';
  const enabledWatchesCount = workspace.watches.filter((w) => w.enabled).length;

  const submitNewCollection = () => {
    const trimmed = newColName.trim();
    if (!trimmed) return;
    const created = store.createCollection(trimmed, newColColor);
    if (created) {
      setCollectionFilter(created.id);
    }
    setNewColName('');
    setNewColOpen(false);
  };

  const submitRenameCollection = (id: string) => {
    const trimmed = renamingColName.trim();
    if (trimmed) {
      store.renameCollection(id, trimmed);
    }
    setRenamingColId(null);
    setRenamingColName('');
  };

  return (
    <div className={`app-shell ${activeView === 'flow' ? 'app-shell--flow' : ''}`}>
      <TopBar
        activeView={activeView}
        onNavigateView={(view) => {
          setActiveView(view);
          if (view === 'flow') {
            setBriefsFilter(null);
            setBriefsChannel('for-you');
          }
          if (view === 'explore') {
            setTopicRoom(null);
          }
          if (view === 'feed') {
            setSelectedPaperId(null);
            setFocusedFeedArxivId(null);
            setFocusedFeedSlideIndex(null);
          }
        }}
        unreadRadarCount={store.unreadRadarCount}
        totalPapersCount={workspace.papers.length}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchInputRef={searchInputRef}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenDataSettings={() => setDataSettingsOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        canInstallDesktop={pwa.canInstall}
        canInstallMobile={!pwa.isStandalone}
        onInstallApp={handleInstallApp}
      />

      <div className="workspace-body">
        {!pwa.isOnline && (
          <div className="offline-banner" role="status" aria-live="polite">
            <div className="offline-banner-inner">
              <WifiOff size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>Offline mode — Browsing cached briefings and local library</span>
            </div>
          </div>
        )}
        {activeView === 'radar' && (
          <div className="radar-subbar">
            <div className="radar-subbar-inner">
              <div className="radar-subbar-meta">
                <strong>arXiv Radar</strong>
                <span className="radar-subbar-sep radar-subbar-verbose">·</span>
                <span className="radar-subbar-verbose">
                  {enabledWatchesCount} active {enabledWatchesCount === 1 ? 'watch' : 'watches'}
                </span>
                <span className="radar-subbar-sep">·</span>
                <span>Synced {formatRelativeTime(workspace.settings.lastRadarRefreshAt)}</span>
                {store.radarProgress.running && store.radarProgress.currentWatchName && (
                  <span className="radar-subbar-progress">
                    Scanning {store.radarProgress.currentWatchName} ({store.radarProgress.completed}/
                    {store.radarProgress.total})…
                  </span>
                )}
              </div>

              <div className="radar-subbar-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveView('watches')}
                >
                  <SlidersHorizontal size={14} />
                  <span className="radar-action-label">Configure Watches</span>
                  <span className="radar-action-label-mobile">Watches</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={store.radarProgress.running}
                  onClick={() => void store.refreshRadar()}
                >
                  <RefreshCw
                    size={14}
                    className={store.radarProgress.running ? 'spin-icon' : undefined}
                  />
                  <span className="radar-action-label">
                    {store.radarProgress.running ? 'Refreshing…' : 'Refresh Radar'}
                  </span>
                  <span className="radar-action-label-mobile">
                    {store.radarProgress.running ? '…' : 'Refresh'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {isSavedSection && (
          <div className="saved-subnav">
            <div className="saved-subnav-inner">
              <nav className="saved-tabs" aria-label="Saved workspace sections">
                <button
                  id="nav-library"
                  type="button"
                  className={`saved-tab ${activeView === 'library' ? 'active' : ''}`}
                  onClick={() => setActiveView('library')}
                >
                  <Bookmark size={14} />
                  <span>Library</span>
                  <span className="saved-tab-count">{workspace.papers.length}</span>
                </button>

                <button
                  id="nav-graph"
                  type="button"
                  className={`saved-tab ${activeView === 'graph' ? 'active' : ''}`}
                  onClick={() => setActiveView('graph')}
                >
                  <GitFork size={14} />
                  <span>Citation Graph</span>
                  <span className="saved-tab-count">{workspace.links.length}</span>
                </button>

                <button
                  id="nav-watches"
                  type="button"
                  className={`saved-tab ${activeView === 'watches' ? 'active' : ''}`}
                  onClick={() => setActiveView('watches')}
                >
                  <Radar size={14} />
                  <span>Radar Watches</span>
                  <span className="saved-tab-count">{enabledWatchesCount}</span>
                </button>
              </nav>

              {activeView === 'library' && (
                <div className="saved-subnav-controls">
                  <div className="segmented" role="group" aria-label="Library view mode">
                    <button
                      type="button"
                      className={`segmented-btn ${libraryMode === 'list' ? 'active' : ''}`}
                      onClick={() => setLibraryMode('list')}
                    >
                      <List size={14} />
                      <span>List</span>
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${libraryMode === 'board' ? 'active' : ''}`}
                      onClick={() => setLibraryMode('board')}
                    >
                      <Kanban size={14} />
                      <span>Pipeline</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleExportFilteredBib}
                  >
                    <Download size={14} />
                    <span>Export .bib</span>
                  </button>
                </div>
              )}
            </div>

            {activeView === 'library' && (
              <div className="saved-collections-bar">
                <div className="saved-collections-inner">
                  <span className="saved-collections-label">Collections</span>
                  <button
                    type="button"
                    className={`collection-pill ${collectionFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setCollectionFilter('all')}
                  >
                    All ({workspace.papers.length})
                  </button>

                  {workspace.collections.map((col) => {
                    const count = paperCountsByCollection[col.id] ?? 0;
                    const isSelected = collectionFilter === col.id;
                    if (renamingColId === col.id) {
                      return (
                        <form
                          key={col.id}
                          className="collection-inline-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitRenameCollection(col.id);
                          }}
                        >
                          <input
                            type="text"
                            className="collection-inline-input"
                            value={renamingColName}
                            onChange={(e) => setRenamingColName(e.target.value)}
                            aria-label="Rename collection"
                            autoFocus
                          />
                          <button type="submit" className="btn-icon" aria-label="Save name">
                            <Check size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            aria-label="Cancel rename"
                            onClick={() => setRenamingColId(null)}
                          >
                            <X size={13} />
                          </button>
                        </form>
                      );
                    }

                    return (
                      <div
                        key={col.id}
                        className={`collection-pill-group ${isSelected ? 'active' : ''}`}
                      >
                        <button
                          type="button"
                          className="collection-pill-btn"
                          onClick={() =>
                            setCollectionFilter(isSelected ? 'all' : col.id)
                          }
                        >
                          <span
                            className="collection-dot"
                            style={{ background: col.color }}
                            aria-hidden="true"
                          />
                          <span>{col.name}</span>
                          <span className="collection-count">{count}</span>
                        </button>
                        {isSelected && (
                          <span className="collection-pill-actions">
                            <button
                              type="button"
                              className="collection-mini-btn"
                              title="Rename collection"
                              aria-label={`Rename ${col.name}`}
                              onClick={() => {
                                setRenamingColId(col.id);
                                setRenamingColName(col.name);
                              }}
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              type="button"
                              className="collection-mini-btn"
                              title="Delete collection"
                              aria-label={`Delete ${col.name}`}
                              onClick={() => {
                                store.deleteCollection(col.id);
                                if (collectionFilter === col.id) {
                                  setCollectionFilter('all');
                                }
                              }}
                            >
                              <Trash2 size={11} />
                            </button>
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {newColOpen ? (
                    <form
                      className="collection-inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitNewCollection();
                      }}
                    >
                      <div className="collection-swatch-row">
                        {COLLECTION_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`collection-swatch ${newColColor === hex ? 'active' : ''}`}
                            style={{ background: hex }}
                            aria-label={`Color ${hex}`}
                            onClick={() => setNewColColor(hex)}
                          />
                        ))}
                      </div>
                      <input
                        type="text"
                        className="collection-inline-input"
                        placeholder="Collection name…"
                        value={newColName}
                        onChange={(e) => setNewColName(e.target.value)}
                        autoFocus
                      />
                      <button type="submit" className="btn btn-primary btn-sm">
                        Create
                      </button>
                      <button
                        type="button"
                        className="btn-icon"
                        aria-label="Cancel new collection"
                        onClick={() => {
                          setNewColOpen(false);
                          setNewColName('');
                        }}
                      >
                        <X size={13} />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="collection-add-btn"
                      onClick={() => setNewColOpen(true)}
                    >
                      <Plus size={12} />
                      <span>Collection</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="workspace-split">
          <div className="workspace-main">
            {activeView === 'feed' && (
              <FeedView
                items={feedItems}
                loading={store.trendingLoading}
                error={store.trendingError}
                papers={workspace.papers}
                watches={workspace.watches}
                collections={workspace.collections}
                tasteProfile={store.tasteProfile}
                savedArxivSet={store.savedArxivSet}
                likedSet={store.likedSet}
                customArxivSet={store.customArxivSet}
                communityCounts={store.communityCounts}
                communityVotesEnabled={store.communityVotesEnabled}
                unreadRadarCount={store.unreadRadarCount}
                radarEntriesCount={workspace.radarEntries.length}
                totalPapersCount={workspace.papers.length}
                statusCounts={store.statusCounts}
                searchQuery={searchQuery}
                focusedArxivId={focusedFeedArxivId}
                focusedSlideIndex={focusedFeedSlideIndex}
                resolvingFocusedPost={resolvingSharedPost}
                isModalOpen={isAnyModalOpen}
                onSearchChange={setSearchQuery}
                onRefresh={() => void store.refreshTrending()}
                onSaveItem={(item, options?: AddPaperOptions, behavior?: { silent?: boolean }) =>
                  store.saveTrendingPaperToLibrary(item, options, handleOpenPaper, behavior)
                }
                onRemoveSavedPaper={(paperId) => store.deletePaper(paperId, { silent: true })}
                onToggleLike={(arxivId) => store.toggleLikeArxiv(arxivId)}
                onTasteSignal={store.recordTasteSignal}
                onRestoreTaste={store.restoreTasteProfile}
                onMarkFeedSeen={store.markFeedPaperSeen}
                onSetTastePreset={store.setTastePreset}
                onResetTaste={store.resetTasteProfile}
                onUnmuteArxiv={store.unmuteArxiv}
                onOpenPaper={handleOpenPaper}
                onOpenRadar={() => setActiveView('radar')}
                onOpenSaved={() => setActiveView('library')}
                onClearFocusedArxiv={() => {
                  setFocusedFeedArxivId(null);
                  setFocusedFeedSlideIndex(null);
                }}
                onSharePost={setShareTarget}
                onNotify={(message) => store.pushToast({ tone: 'info', message })}
              />
            )}

            {activeView === 'explore' && (
              <ExploreView
                items={feedItems}
                papers={workspace.papers}
                watches={workspace.watches}
                tasteProfile={store.tasteProfile}
                savedArxivSet={store.savedArxivSet}
                likedSet={store.likedSet}
                searchQuery={searchQuery}
                activeRoom={topicRoom}
                onRoomChange={setTopicRoom}
                onSearchChange={setSearchQuery}
                onSaveItem={(item, options?: AddPaperOptions, behavior?: { silent?: boolean }) =>
                  store.saveTrendingPaperToLibrary(item, options, handleOpenPaper, behavior)
                }
                onToggleLike={(arxivId) => store.toggleLikeArxiv(arxivId)}
                onToggleFollowTopic={store.toggleFollowTopic}
                onCreateRadarWatch={(watch) => {
                  store.saveWatch(watch);
                }}
                onLaunchBriefsFilter={(filter) => {
                  setBriefsFilter(filter);
                  setActiveView('flow');
                }}
                onOpenPaper={handleOpenPaper}
                onSharePost={(item, slideIdx, slideCount) =>
                  setShareTarget(trendingItemToShareablePost(item, undefined, slideIdx, slideCount))
                }
              />
            )}

            {activeView === 'flow' && (
              <FlowView
                items={feedItems}
                papers={workspace.papers}
                watches={workspace.watches}
                tasteProfile={store.tasteProfile}
                savedArxivSet={store.savedArxivSet}
                likedSet={store.likedSet}
                filter={briefsFilter}
                onClearFilter={() => setBriefsFilter(null)}
                channel={briefsChannel}
                onChannelChange={setBriefsChannel}
                onSaveItem={(item, options?: AddPaperOptions, behavior?: { silent?: boolean }) =>
                  store.saveTrendingPaperToLibrary(item, options, handleOpenPaper, behavior)
                }
                onToggleLike={(arxivId) => store.toggleLikeArxiv(arxivId)}
                onTasteSignal={store.recordTasteSignal}
                onMarkFeedSeen={store.markFeedPaperSeen}
                onOpenPaper={handleOpenPaper}
                onSharePost={(item, slideIdx, slideCount) =>
                  setShareTarget(trendingItemToShareablePost(item, undefined, slideIdx, slideCount))
                }
                onBackToFeed={() => setActiveView('feed')}
              />
            )}

            {activeView === 'radar' && (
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
                isModalOpen={isAnyModalOpen}
                onRefreshRadar={(watchId) => void store.refreshRadar(watchId)}
                onSaveEntry={(entry, options) =>
                  store.saveRadarEntryToLibrary(entry, options, handleOpenPaper)
                }
                onDismissEntry={store.dismissRadarEntry}
                onUndismissEntry={store.undismissRadarEntry}
                onOpenPaper={handleOpenPaper}
                onOpenWatches={() => setActiveView('watches')}
                onMarkDigestSeen={store.markDigestSeen}
                onSharePost={setShareTarget}
                onNotify={(message) => store.pushToast({ tone: 'info', message })}
              />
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
                onToggleOnlyHasNotes={() => setOnlyHasNotes((prev) => !prev)}
                onChangeSortBy={setSortBy}
                onClearFilters={clearLibraryFilters}
                onSelectPaper={(id) => setSelectedPaperId(id)}
                onUpdatePaper={store.updatePaper}
                onNotify={(message) => store.pushToast({ tone: 'info', message })}
                onOpenImport={() => setImportOpen(true)}
                onOpenFeed={() => setActiveView('feed')}
                onLoadSampleLibrary={store.loadStarterPapers}
                onChangeDisplayMode={setLibraryMode}
                onExportBib={handleExportFilteredBib}
              />
            )}

            {activeView === 'graph' && (
              <CitationGraphView
                papers={workspace.papers}
                links={workspace.links}
                collections={workspace.collections}
                selectedPaperId={selectedPaperId}
                onSelectPaper={(id) => setSelectedPaperId(id)}
                onAddLink={store.addCitationLink}
                onRemoveLink={store.removeCitationLink}
                onNotify={(message) => store.pushToast({ tone: 'info', message })}
                onOpenFeed={() => setActiveView('feed')}
                onOpenImport={() => setImportOpen(true)}
                onLoadSampleLibrary={store.loadStarterPapers}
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
                onScanWatch={(id) => void store.refreshRadar(id)}
                onScanAll={() => void store.refreshRadar()}
                onUpdateSettings={store.updateSettings}
              />
            )}
          </div>

          {selectedPaper && (activeView === 'library' || activeView === 'graph') && (
            <PaperDetailPane
              paper={selectedPaper}
              allPapers={workspace.papers}
              collections={workspace.collections}
              links={workspace.links}
              allTags={store.allTags}
              activeTab={detailTab}
              onChangeTab={setDetailTab}
              onClose={() => setSelectedPaperId(null)}
              onSelectPaper={(id) => setSelectedPaperId(id)}
              onUpdatePaper={store.updatePaper}
              onDeletePaper={(id) => {
                store.deletePaper(id);
                if (selectedPaperId === id) setSelectedPaperId(null);
              }}
              onAddTakeaway={store.addTakeaway}
              onDeleteTakeaway={store.deleteTakeaway}
              onAddCitationLink={store.addCitationLink}
              onRemoveCitationLink={store.removeCitationLink}
              onImportReferencedPaper={(draft) => store.addPaper(draft).paper}
              onSharePost={setShareTarget}
              onNotify={(message) => store.pushToast({ tone: 'info', message })}
            />
          )}
        </div>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button
          id="nav-mobile-flow"
          type="button"
          className={`mobile-bottom-btn ${activeView === 'flow' ? 'active' : ''}`}
          onClick={() => {
            setBriefsFilter(null);
            setBriefsChannel('for-you');
            setActiveView('flow');
          }}
        >
          <Layers size={19} strokeWidth={activeView === 'flow' ? 2.2 : 1.75} />
          <span>Briefs</span>
        </button>

        <button
          id="nav-mobile-feed"
          type="button"
          className={`mobile-bottom-btn ${activeView === 'feed' ? 'active' : ''}`}
          onClick={() => {
            setActiveView('feed');
            setSelectedPaperId(null);
            setFocusedFeedArxivId(null);
            setFocusedFeedSlideIndex(null);
          }}
        >
          <Newspaper size={19} strokeWidth={activeView === 'feed' ? 2.2 : 1.75} />
          <span>Feed</span>
        </button>

        <button
          id="nav-mobile-explore"
          type="button"
          className={`mobile-bottom-btn ${activeView === 'explore' ? 'active' : ''}`}
          onClick={() => {
            setTopicRoom(null);
            setActiveView('explore');
          }}
        >
          <Compass size={19} strokeWidth={activeView === 'explore' ? 2.2 : 1.75} />
          <span>Topics</span>
        </button>

        <button
          id="nav-mobile-radar"
          type="button"
          className={`mobile-bottom-btn ${activeView === 'radar' ? 'active' : ''}`}
          onClick={() => setActiveView('radar')}
        >
          <Radar size={19} strokeWidth={activeView === 'radar' ? 2.2 : 1.75} />
          <span>Radar</span>
          {store.unreadRadarCount > 0 && (
            <span className="mobile-bottom-badge">{store.unreadRadarCount}</span>
          )}
        </button>

        <button
          id="nav-mobile-saved"
          type="button"
          className={`mobile-bottom-btn ${isSavedSection ? 'active' : ''}`}
          onClick={() => setActiveView('library')}
        >
          <Bookmark size={19} strokeWidth={isSavedSection ? 2.2 : 1.75} />
          <span>Library</span>
        </button>
      </nav>

      {importOpen && (
        <ImportModal
          collections={workspace.collections}
          initialInput={sharedImportInput}
          autoFetch={Boolean(sharedImportInput)}
          onClose={() => {
            setImportOpen(false);
            setSharedImportInput('');
          }}
          onAddPaper={store.addPaper}
          onAddToMyFeed={(draft, options) => {
            const card = store.addCustomFeedPaper(draft);
            store.addPaper(draft, options);
            setImportOpen(false);
            setSharedImportInput('');
            setFocusedFeedArxivId(null);
            setFocusedFeedSlideIndex(null);
            setSelectedPaperId(null);
            setActiveView('feed');
            requestAnimationFrame(() => {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              const scroller = document.querySelector('.inshorts-scroller');
              if (scroller) scroller.scrollTop = 0;
            });
            store.pushToast({
              tone: 'success',
              message: `Added "${card.title.slice(0, 48)}${card.title.length > 48 ? '…' : ''}" to your feed (only visible on this device).`,
            });
          }}
          findDuplicate={store.findDuplicatePaper}
          onOpenExisting={(id) => {
            setImportOpen(false);
            setSharedImportInput('');
            handleOpenPaper(id);
          }}
          onNotify={(message) => store.pushToast({ tone: 'success', message })}
        />
      )}

      {dataSettingsOpen && (
        <DataSettingsModal
          workspace={workspace}
          pwa={pwa}
          onInstallApp={handleInstallApp}
          onClose={() => setDataSettingsOpen(false)}
          onRestoreBackup={store.restoreBackup}
          onRemoveStarterPapers={store.removeStarterPapers}
          onLoadSamplePapers={store.loadStarterPapers}
          onUpdateSettings={store.updateSettings}
        />
      )}

      {shortcutsOpen && <KeyboardHelpModal onClose={() => setShortcutsOpen(false)} />}

      {shareTarget && (
        <SharePostSheet
          target={shareTarget}
          onClose={() => setShareTarget(null)}
          onNotify={(message) => store.pushToast({ tone: 'success', message })}
        />
      )}

      {installGuideOpen && (
        <InstallGuideModal
          platform={pwa.installPlatform}
          onClose={() => setInstallGuideOpen(false)}
        />
      )}

      <ToastStack toasts={store.toasts} onDismiss={store.dismissToast} />
    </div>
  );
}

export default App;
