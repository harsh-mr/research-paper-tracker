import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Compass,
  Database,
  Download,
  Keyboard,
  Layers,
  Moon,
  MoreHorizontal,
  Newspaper,
  Plus,
  Radar,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { AppView } from '../types/paper';

export type ThemeMode = 'light' | 'dark';

export interface TopBarProps {
  activeView: AppView;
  onNavigateView: (view: AppView) => void;
  unreadRadarCount: number;
  totalPapersCount: number;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenDataSettings: () => void;
  onOpenShortcuts: () => void;
  onOpenImport: () => void;
  canInstallDesktop?: boolean;
  canInstallMobile?: boolean;
  onInstallApp?: () => void;
  showMobileSearch?: boolean;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
  mobileSearchOpen?: boolean;
  onMobileSearchOpenChange?: (open: boolean) => void;
  mobileSearchToggleRef?: React.RefObject<HTMLButtonElement | null>;
}

function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#16171A" />
      <path
        d="M35.53 13.36 Q35.53 11.69 37.01 12.49 L46.78 17.78 Q48.25 18.58 48.25 20.25 L48.25 50.64 Q48.25 52.31 46.78 51.51 L37.01 46.22 Q35.53 45.42 35.53 43.75 Z"
        fill="#F6F5F0"
      />
      <path
        d="M35.53 17.87 Q35.53 17.16 36.15 17.50 L42.51 20.94 Q43.13 21.28 43.13 21.98 L43.13 48.83 Q43.13 49.54 42.51 49.20 L36.15 45.76 Q35.53 45.42 35.53 44.72 Z"
        fill="#8D8A82"
      />
      <path
        d="M25.64 13.36 Q25.64 11.69 27.12 12.49 L36.88 17.78 Q38.36 18.58 38.36 20.25 L38.36 50.64 Q38.36 52.31 36.88 51.51 L27.12 46.22 Q25.64 45.42 25.64 43.75 Z"
        fill="#F6F5F0"
      />
      <path
        d="M25.64 17.87 Q25.64 17.16 26.26 17.50 L32.62 20.94 Q33.24 21.28 33.24 21.98 L33.24 48.83 Q33.24 49.54 32.62 49.20 L26.26 45.76 Q25.64 45.42 25.64 44.72 Z"
        fill="#8D8A82"
      />
      <path
        d="M15.75 13.36 Q15.75 11.69 17.22 12.49 L26.99 17.78 Q28.47 18.58 28.47 20.25 L28.47 50.64 Q28.47 52.31 26.99 51.51 L17.22 46.22 Q15.75 45.42 15.75 43.75 Z"
        fill="#F6F5F0"
      />
      <rect x="36.50" y="9.39" width="2.21" height="45.22" rx="0.4" fill="#D64218" />
      <circle cx="37.61" cy="32.00" r="2.78" fill="#D64218" />
    </svg>
  );
}

/**
 * Responsive navigation chrome:
 * - Desktop (>=768px): clean Instagram-style fixed Left Rail (Feed, Explore, Flow, Radar, Saved + bottom utilities)
 * - Mobile (<768px): slim 46px sticky header (Brand + Theme, Search, More menu)
 */
export function TopBar({
  activeView,
  onNavigateView,
  unreadRadarCount,
  totalPapersCount,
  searchQuery,
  onSearchChange,
  searchInputRef,
  theme,
  onToggleTheme,
  onOpenDataSettings,
  onOpenShortcuts,
  onOpenImport,
  canInstallDesktop = false,
  canInstallMobile = false,
  onInstallApp,
  showMobileSearch = true,
  searchPlaceholder = 'Search papers, topics, arXiv…',
  searchAriaLabel = 'Search papers',
  mobileSearchOpen: controlledMobileSearchOpen,
  onMobileSearchOpenChange,
  mobileSearchToggleRef,
}: TopBarProps) {
  const [internalMobileSearchOpen, setInternalMobileSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const btnMobileSearchRef = useRef<HTMLButtonElement | null>(null);

  const mobileSearchOpen = controlledMobileSearchOpen ?? internalMobileSearchOpen;
  const setMobileSearchOpen = (open: boolean) => {
    onMobileSearchOpenChange?.(open);
    if (controlledMobileSearchOpen === undefined) {
      setInternalMobileSearchOpen(open);
    }
  };

  const isSearchOpenMobile = mobileSearchOpen || searchQuery.length > 0;
  const isSavedActive =
    activeView === 'library' || activeView === 'graph' || activeView === 'watches';

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const handleGoHome = () => {
    onNavigateView('flow');
  };

  const handleOpenFeed = () => {
    onNavigateView('feed');
    window.dispatchEvent(new CustomEvent('quanta:reveal-modes'));
  };

  return (
    <>
      {/* Desktop Left Navigation Rail (>=768px) */}
      <aside className="nav-rail" aria-label="Primary navigation">
        <div className="nav-rail-top">
          <a
            href="/"
            className="nav-rail-brand"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                handleGoHome();
              }
            }}
            aria-label="Quanta Feed home"
          >
            <BrandMark className="topbar-brand-mark" />
            <span className="topbar-brand-wordmark">Quanta Feed</span>
          </a>

          <nav className="nav-rail-links" aria-label="Main sections">
            <a
              id="nav-flow"
              href="/"
              className={`nav-rail-item ${activeView === 'flow' ? 'active' : ''}`}
              aria-current={activeView === 'flow' ? 'page' : undefined}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  handleGoHome();
                }
              }}
              title="Briefs"
            >
              <Layers size={19} strokeWidth={activeView === 'flow' ? 2.2 : 1.75} />
              <span className="nav-rail-label">Briefs</span>
            </a>

            <button
              id="nav-feed"
              type="button"
              className={`nav-rail-item ${activeView === 'feed' ? 'active' : ''}`}
              aria-current={activeView === 'feed' ? 'page' : undefined}
              onClick={handleOpenFeed}
              title="Feed"
            >
              <Newspaper size={19} strokeWidth={activeView === 'feed' ? 2.2 : 1.75} />
              <span className="nav-rail-label">Feed</span>
            </button>

            <a
              id="nav-explore"
              href="/topics"
              className={`nav-rail-item ${activeView === 'explore' ? 'active' : ''}`}
              aria-current={activeView === 'explore' ? 'page' : undefined}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  onNavigateView('explore');
                }
              }}
              title="Topics"
            >
              <Compass size={19} strokeWidth={activeView === 'explore' ? 2.2 : 1.75} />
              <span className="nav-rail-label">Topics</span>
            </a>

            <button
              id="nav-radar"
              type="button"
              className={`nav-rail-item ${activeView === 'radar' ? 'active' : ''}`}
              aria-current={activeView === 'radar' ? 'page' : undefined}
              onClick={() => onNavigateView('radar')}
              title="arXiv Radar"
            >
              <Radar size={19} strokeWidth={activeView === 'radar' ? 2.2 : 1.75} />
              <span className="nav-rail-label">Radar</span>
              {unreadRadarCount > 0 && (
                <span className="topbar-tab-badge" aria-label={`${unreadRadarCount} unread`}>
                  {unreadRadarCount}
                </span>
              )}
            </button>

            <button
              id="nav-saved"
              type="button"
              className={`nav-rail-item ${isSavedActive ? 'active' : ''}`}
              aria-current={isSavedActive ? 'page' : undefined}
              onClick={() => onNavigateView('library')}
              title="Saved Library"
            >
              <Bookmark size={19} strokeWidth={isSavedActive ? 2.2 : 1.75} />
              <span className="nav-rail-label">Library</span>
              {totalPapersCount > 0 && (
                <span className="nav-rail-count">{totalPapersCount}</span>
              )}
            </button>
          </nav>

          <button
            id="open-import-btn"
            type="button"
            className="nav-rail-import"
            onClick={onOpenImport}
            title="Import paper (i)"
          >
            <Plus size={16} strokeWidth={2.2} />
            <span className="nav-rail-label">Import paper</span>
          </button>
        </div>

        <div className="nav-rail-bottom">
          {canInstallDesktop && onInstallApp && (
            <button
              id="btn-install-pwa"
              type="button"
              className="nav-rail-util"
              onClick={onInstallApp}
              title="Install Quanta Feed app"
            >
              <Download size={17} strokeWidth={1.75} />
              <span className="nav-rail-label">Install app</span>
            </button>
          )}

          <button
            id="btn-data-settings"
            type="button"
            className="nav-rail-util"
            onClick={onOpenDataSettings}
            title="Data & Backup"
          >
            <Database size={17} strokeWidth={1.75} />
            <span className="nav-rail-label">Settings</span>
          </button>

          <button
            id="btn-shortcuts"
            type="button"
            className="nav-rail-util"
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts (?)"
          >
            <Keyboard size={17} strokeWidth={1.75} />
            <span className="nav-rail-label">Shortcuts</span>
          </button>

          <button
            id="btn-theme-toggle"
            type="button"
            className="nav-rail-util"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
            title={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
          >
            {theme === 'dark' ? (
              <Sun size={17} strokeWidth={1.75} />
            ) : (
              <Moon size={17} strokeWidth={1.75} />
            )}
            <span className="nav-rail-label">
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </span>
          </button>
        </div>
      </aside>

      {/* Mobile Slim Top Header (<768px) */}
      <header className="topbar topbar--mobile">
        <div className="topbar-inner">
          <button
            type="button"
            className="topbar-brand"
            onClick={handleGoHome}
            aria-label="Quanta Feed home"
          >
            <BrandMark className="topbar-brand-mark" />
            <span className="topbar-brand-wordmark">Quanta Feed</span>
          </button>

          <div className="topbar-right">
            {showMobileSearch && (
              <div className={`search-wrap topbar-search ${isSearchOpenMobile ? 'mobile-open' : ''}`}>
                <Search size={14} className="search-icon" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  id="global-search-input"
                  type="search"
                  className="search-input"
                  placeholder={searchPlaceholder}
                  aria-label={searchAriaLabel}
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (searchQuery) {
                      onSearchChange('');
                    } else {
                      setMobileSearchOpen(false);
                      (mobileSearchToggleRef?.current ?? btnMobileSearchRef.current)?.focus();
                    }
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={() => {
                      onSearchChange('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            <div className="topbar-actions">
              <button
                id="btn-theme-toggle-mobile"
                type="button"
                className="btn-icon topbar-icon-btn"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
              >
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </button>

              {showMobileSearch && (
                <button
                  ref={(node) => {
                    btnMobileSearchRef.current = node;
                    if (mobileSearchToggleRef) {
                      mobileSearchToggleRef.current = node;
                    }
                  }}
                  id="btn-mobile-search"
                  type="button"
                  className={`btn-icon topbar-icon-btn topbar-mobile-search-toggle ${
                    isSearchOpenMobile ? 'active' : ''
                  }`}
                  onClick={() => {
                    if (isSearchOpenMobile) {
                      setMobileSearchOpen(false);
                      if (searchQuery) onSearchChange('');
                    } else {
                      setMobileSearchOpen(true);
                      requestAnimationFrame(() => searchInputRef.current?.focus());
                    }
                  }}
                  aria-label={isSearchOpenMobile ? 'Close search' : searchAriaLabel}
                  aria-expanded={isSearchOpenMobile}
                >
                  {isSearchOpenMobile ? <X size={17} /> : <Search size={17} />}
                </button>
              )}

              <div className="topbar-more-anchor" ref={mobileMenuRef}>
                <button
                  id="btn-mobile-more"
                  type="button"
                  className={`btn-icon topbar-icon-btn topbar-mobile-more-btn ${
                    mobileMenuOpen ? 'active' : ''
                  }`}
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  aria-label="More options"
                  aria-expanded={mobileMenuOpen}
                  aria-haspopup="menu"
                >
                  <MoreHorizontal size={18} />
                </button>

                {mobileMenuOpen && (
                  <div className="topbar-more-menu" role="menu" aria-label="Workspace actions">
                    <button
                      type="button"
                      role="menuitem"
                      className="topbar-more-item"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenImport();
                      }}
                    >
                      <Plus size={16} strokeWidth={2} />
                      <span>Import paper</span>
                    </button>
                    {canInstallMobile && onInstallApp && (
                      <button
                        type="button"
                        role="menuitem"
                        className="topbar-more-item"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onInstallApp();
                        }}
                      >
                        <Download size={15} strokeWidth={1.85} />
                        <span>Install app</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="topbar-more-item"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenDataSettings();
                      }}
                    >
                      <Database size={15} strokeWidth={1.8} />
                      <span>Settings &amp; Backup</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}

export default TopBar;
