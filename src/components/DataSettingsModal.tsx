import { useState } from 'react';
import { AlertCircle, Check, Download, RefreshCw, Smartphone, Trash2, Upload, X } from 'lucide-react';
import type { AppSettings, WorkspaceBackup, WorkspaceState } from '../types/paper';
import { papersToBibtex } from '../services/bibtex';
import { isReadingMetricsEnabled, setReadingMetricsEnabled } from '../services/readingMetrics';
import { createBackupPayload, validateBackupJson } from '../services/storage';
import type { PwaState } from '../state/usePwa';

export interface DataSettingsModalProps {
  workspace: WorkspaceState;
  pwa?: PwaState;
  onInstallApp?: () => void;
  onClose: () => void;
  onRestoreBackup: (backup: WorkspaceBackup, mode: 'merge' | 'replace') => void;
  onRemoveStarterPapers: () => void;
  onLoadSamplePapers?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function DataSettingsModal({
  workspace,
  pwa,
  onInstallApp,
  onClose,
  onRestoreBackup,
  onRemoveStarterPapers,
  onLoadSamplePapers,
  onUpdateSettings,
}: DataSettingsModalProps) {
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [error, setError] = useState('');
  const [updateCheckNote, setUpdateCheckNote] = useState('');
  const [metricsEnabled, setMetricsEnabled] = useState<boolean>(() => isReadingMetricsEnabled());

  const starterCount = workspace.papers.filter((p) => p.isStarter).length;

  const downloadJsonBackup = () => {
    const payload = createBackupPayload(workspace);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quanta-feed-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadAllBibtex = () => {
    const bib = papersToBibtex(workspace.papers);
    const blob = new Blob([bib + '\n'], { type: 'application/x-bibtex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quanta-feed-library-${new Date().toISOString().slice(0, 10)}.bib`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const validated = validateBackupJson(parsed);
      onRestoreBackup(validated, restoreMode);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleCheckUpdate = async () => {
    if (!pwa) return;
    setUpdateCheckNote('');
    const result = await pwa.checkForUpdate();
    if (result === 'updated') {
      setUpdateCheckNote('Update ready — click Reload to update.');
    } else if (result === 'up_to_date') {
      setUpdateCheckNote('You are on the latest version.');
    } else {
      setUpdateCheckNote('Could not check right now.');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="data-modal-title">
      <div className="modal-card" style={{ maxWidth: 540 }}>
        <div className="modal-header">
          <h2 id="data-modal-title" className="modal-title">
            Data, Export &amp; Backup
          </h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label="Close settings modal"
          >
            <X size={17} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            All library papers, Markdown notes, collections, watches, and citation links are stored locally in your browser (IndexedDB with localStorage fallback). Export JSON snapshots anytime for portability.
          </p>

          <div
            style={{
              padding: 12,
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: '0.9rem' }}>Export Workspace</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-primary" onClick={downloadJsonBackup}>
                <Download size={15} strokeWidth={1.75} />
                <span>Download JSON Backup ({workspace.papers.length} papers)</span>
              </button>
              <button
                type="button"
                className="btn"
                onClick={downloadAllBibtex}
                disabled={workspace.papers.length === 0}
              >
                <Download size={15} strokeWidth={1.75} />
                <span>Export All BibTeX (.bib)</span>
              </button>
            </div>
          </div>

          <div
            style={{
              padding: 12,
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: '0.9rem' }}>Restore from JSON Backup</strong>
            <div className="segmented" role="group" aria-label="Restore mode">
              <button
                type="button"
                className={`segmented-btn ${restoreMode === 'merge' ? 'active' : ''}`}
                onClick={() => setRestoreMode('merge')}
              >
                Merge with existing
              </button>
              <button
                type="button"
                className={`segmented-btn ${restoreMode === 'replace' ? 'active' : ''}`}
                onClick={() => setRestoreMode('replace')}
              >
                Replace workspace
              </button>
            </div>

            <label className="btn" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
              <Upload size={15} strokeWidth={1.75} />
              <span>Choose Backup JSON...</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleUploadJson}
                style={{ display: 'none' }}
              />
            </label>

            {error && (
              <div className="status-banner error-banner" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertCircle size={15} strokeWidth={1.75} />
                  <span>{error}</span>
                </div>
              </div>
            )}
          </div>

          <div
            style={{
              padding: 12,
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div>
              <strong style={{ fontSize: '0.9rem', display: 'block' }}>Radar Auto-Sync</strong>
              <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                Automatically refresh active watches on load when stale
              </span>
            </div>
            <select
              className="select-inline"
              value={workspace.settings.autoRefreshHours}
              onChange={(e) =>
                onUpdateSettings({ autoRefreshHours: Number(e.target.value) as 0 | 6 | 12 | 24 })
              }
            >
              <option value={0}>Manual only</option>
              <option value={6}>Every 6 hours</option>
              <option value={12}>Every 12 hours</option>
              <option value={24}>Every 24 hours</option>
            </select>
          </div>

          {pwa && (
            <div
              style={{
                padding: 12,
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <strong style={{ fontSize: '0.9rem', display: 'block' }}>
                    App &amp; Offline Access (PWA)
                  </strong>
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    {pwa.isStandalone
                      ? 'Running as an installed app · Library & cached briefings available offline.'
                      : !pwa.isOnline
                        ? 'Currently offline · Serving cached briefings & local library.'
                        : pwa.swRegistered
                          ? 'Offline cache active · Install for a full-screen app window & Share Target.'
                          : 'Install from your browser menu for a standalone reading window.'}
                  </span>
                </div>

                {pwa.isStandalone ? (
                  <span
                    className="badge"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      color: 'var(--status-done-ink)',
                      background: 'var(--status-done-bg)',
                    }}
                  >
                    <Check size={12} strokeWidth={2.2} />
                    Installed
                  </span>
                ) : (
                  onInstallApp && (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={pwa.installPrompting}
                      onClick={() => {
                        onClose();
                        onInstallApp();
                      }}
                    >
                      <Smartphone size={14} strokeWidth={1.85} />
                      <span>{pwa.installPrompting ? 'Installing…' : 'Install App'}</span>
                    </button>
                  )
                )}
              </div>

              {(pwa.updateReady || pwa.swRegistered) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {pwa.updateReady ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={pwa.applyUpdate}
                    >
                      <RefreshCw size={13} strokeWidth={1.85} />
                      <span>Reload to update</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={pwa.checkingUpdate || !pwa.isOnline}
                      onClick={() => void handleCheckUpdate()}
                    >
                      <RefreshCw
                        size={13}
                        strokeWidth={1.85}
                        className={pwa.checkingUpdate ? 'spin-icon' : undefined}
                      />
                      <span>{pwa.checkingUpdate ? 'Checking…' : 'Check for updates'}</span>
                    </button>
                  )}
                  {updateCheckNote && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                      {updateCheckNote}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              padding: 12,
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <label
                htmlFor="toggle-reading-metrics"
                style={{ fontSize: '0.9rem', fontWeight: 700, display: 'block', cursor: 'pointer' }}
              >
                Privacy &amp; Usage Metrics
              </label>
              <span
                id="reading-metrics-description"
                style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}
              >
                Optional anonymous action counts (no queries, URLs, notes, paper titles, or persistent IDs; disabled by default).
              </span>
            </div>
            <input
              id="toggle-reading-metrics"
              type="checkbox"
              checked={metricsEnabled}
              aria-describedby="reading-metrics-description"
              onChange={(e) => {
                const next = e.target.checked;
                setReadingMetricsEnabled(next);
                setMetricsEnabled(next);
              }}
              style={{
                width: 18,
                height: 18,
                accentColor: 'var(--accent)',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            />
          </div>

          {starterCount > 0 ? (
            <div
              style={{
                padding: 12,
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <strong style={{ fontSize: '0.9rem', display: 'block' }}>
                  Starter Examples ({starterCount})
                </strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  Remove the preloaded foundational papers whenever you want a clean slate.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={onRemoveStarterPapers}
              >
                <Trash2 size={13} strokeWidth={1.75} />
                <span>Remove Starters</span>
              </button>
            </div>
          ) : (
            onLoadSamplePapers && (
              <div
                style={{
                  padding: 12,
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <strong style={{ fontSize: '0.9rem', display: 'block' }}>
                    Sample Library
                  </strong>
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    Load 5 foundational papers and citation links to preview Pipeline &amp; Graph views.
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={onLoadSamplePapers}
                >
                  <span>Load 5 Samples</span>
                </button>
              </div>
            )
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
