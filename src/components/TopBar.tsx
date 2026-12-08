import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  Download,
  HelpCircle,
  Moon,
  MoreHorizontal,
  Plus,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { AppView } from '../types/paper';

export type ThemeMode = 'light' | 'dark';

interface TopBarProps {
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
}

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
}: TopBarProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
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

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-brand"
            onClick={() => {
              onNavigateView('feed');
              window.dispatchEvent(new CustomEvent('quanta:reveal-modes'));
            }}
            aria-label="Quanta Feed home"
          >
            <span className="topbar-brand-mark" aria-hidden="true" />
            <span className="topbar-brand-wordmark">Quanta Feed</span>
          </button>

          <nav className="topbar-nav" aria-label="Primary navigation">
            <button
              id="nav-feed"
              type="button"
              className={`topbar-nav-tab ${activeView === 'feed' ? 'active' : ''}`}
              aria-current={activeView === 'feed' ? 'page' : undefined}
              onClick={() => onNavigateView('feed')}
            >
              <span>Feed</span>
            </button>

            <button
              id="nav-radar"
              type="button"
              className={`topbar-nav-tab ${activeView === 'radar' ? 'active' : ''}`}
              aria-current={activeView === 'radar' ? 'page' : undefined}
              onClick={() => onNavigateView('radar')}
            >
              <span>Radar</span>
              {unreadRadarCount > 0 && (
                <span className="topbar-tab-badge" aria-label={`${unreadRadarCount} unread`}>
                  {unreadRadarCount}
                </span>
              )}
            </button>

            <button
              id="nav-saved"
              type="button"
              className={`topbar-nav-tab ${isSavedActive ? 'active' : ''}`}
              aria-current={isSavedActive ? 'page' : undefined}
              onClick={() => onNavigateView('library')}
            >
              <span>Saved</span>
              {totalPapersCount > 0 && (
                <span className="topbar-tab-count">{totalPapersCount}</span>
              )}
            </button>
          </nav>
        </div>

        <div className="topbar-right">
          <div className={`search-wrap topbar-search ${isSearchOpenMobile ? 'mobile-open' : ''}`}>
            <Search size={14} className="search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              id="global-search-input"
              type="search"
              className="search-input"
              placeholder="Search papers, topics, arXiv…"
              aria-label="Search papers"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
            {searchQuery ? (
              <button
                type="button"
                className="search-clear"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            ) : (
              <kbd className="search-kbd" aria-hidden="true">
                /
              </kbd>
            )}
          </div>

          <div className="topbar-actions">
            <button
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
              aria-label={isSearchOpenMobile ? 'Close search' : 'Search papers'}
              aria-expanded={isSearchOpenMobile}
              title="Search"
            >
              {isSearchOpenMobile ? <X size={16} /> : <Search size={16} />}
            </button>

            <button
              id="btn-theme-toggle"
              type="button"
              className="btn-icon topbar-icon-btn"
              onClick={onToggleTheme}
              aria-label={
                theme === 'dark' ? 'Switch to Light (Desk) mode' : 'Switch to Dark (Night) mode'
              }
              title={
                theme === 'dark' ? 'Switch to Light (Desk) mode' : 'Switch to Dark (Night) mode'
              }
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {canInstallDesktop && onInstallApp && (
              <button
                id="btn-install-pwa"
                type="button"
                className="btn-icon topbar-icon-btn topbar-hide-mobile"
                onClick={onInstallApp}
                aria-label="Install Quanta Feed app"
                title="Install Quanta Feed app"
              >
                <Download size={16} />
              </button>
            )}

            <button
              id="btn-data-settings"
              type="button"
              className="btn-icon topbar-icon-btn topbar-hide-mobile"
              onClick={onOpenDataSettings}
              aria-label="Data and Backup"
              title="Data & Backup"
            >
              <Database size={16} />
            </button>

            <button
              id="btn-shortcuts"
              type="button"
              className="btn-icon topbar-icon-btn topbar-hide-mobile"
              onClick={onOpenShortcuts}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <HelpCircle size={16} />
            </button>

            <button
              id="open-import-btn"
              type="button"
              className="btn btn-primary btn-sm topbar-import-btn topbar-hide-mobile"
              onClick={onOpenImport}
            >
              <Plus size={15} strokeWidth={2.2} />
              <span className="topbar-import-label">Import</span>
            </button>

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
                    <span>Data &amp; Backup</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

export default TopBar;
