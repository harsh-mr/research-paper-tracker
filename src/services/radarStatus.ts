import type { RadarEntry, RadarRefreshProgress, RadarWatch } from '../types/paper';

export type RadarPhase =
  | 'setup'
  | 'no_watches'
  | 'scanning'
  | 'offline_empty'
  | 'never_scanned'
  | 'failed_empty'
  | 'empty_success'
  | 'populated';

export interface DeriveRadarStatusInput {
  watches: readonly RadarWatch[];
  entries: readonly RadarEntry[];
  radarProgress: RadarRefreshProgress;
  lastRadarRefreshAt?: string;
  radarSetupCompleted?: boolean;
  isOnline: boolean;
  nowMs?: number;
}

export interface RadarViewStatus {
  phase: RadarPhase;
  headerStatusText: string;
  liveAnnouncement: string;
  failedWatches: RadarRefreshProgress['errors'];
  canRetryFailed: boolean;
  enabledWatchCount: number;
  totalWatchCount: number;
  entryCount: number;
  isOnline: boolean;
}

function formatRelativeSyncTime(parsedRefreshMs: number, nowMs: number): string {
  const diffMs = nowMs - parsedRefreshMs;
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return 'just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function deriveRadarStatus({
  watches,
  entries,
  radarProgress,
  lastRadarRefreshAt,
  radarSetupCompleted,
  isOnline,
  nowMs = Date.now(),
}: DeriveRadarStatusInput): RadarViewStatus {
  const enabledWatches = watches.filter((w) => w.enabled);
  const errors = Array.isArray(radarProgress.errors) ? [...radarProgress.errors] : [];
  const parsedRefreshMs =
    typeof lastRadarRefreshAt === 'string' && lastRadarRefreshAt.trim().length > 0
      ? Date.parse(lastRadarRefreshAt)
      : Number.NaN;
  const hasLastRefresh = Number.isFinite(parsedRefreshMs);

  let phase: RadarPhase;
  if (radarProgress.running) {
    phase = 'scanning';
  } else if (!radarSetupCompleted && watches.length === 0 && entries.length === 0) {
    phase = 'setup';
  } else if (enabledWatches.length === 0 && entries.length === 0) {
    phase = 'no_watches';
  } else if (entries.length > 0) {
    phase = 'populated';
  } else if (errors.length > 0) {
    phase = 'failed_empty';
  } else if (!isOnline && !hasLastRefresh) {
    phase = 'offline_empty';
  } else if (!hasLastRefresh) {
    phase = 'never_scanned';
  } else {
    phase = 'empty_success';
  }

  let headerStatusText: string;
  if (radarProgress.running) {
    headerStatusText = `Scanning ${radarProgress.currentWatchName || 'arXiv'} (${radarProgress.completed}/${radarProgress.total})…`;
  } else if (!hasLastRefresh) {
    if (errors.length > 0) {
      headerStatusText = 'Scan failed · not synced';
    } else if (!isOnline) {
      headerStatusText = 'Offline · not synced';
    } else {
      headerStatusText = 'Not scanned yet';
    }
  } else {
    const rel = formatRelativeSyncTime(parsedRefreshMs, nowMs);
    headerStatusText = errors.length > 0 ? `Synced ${rel} · ${errors.length} failed` : `Synced ${rel}`;
  }

  let liveAnnouncement: string;
  switch (phase) {
    case 'scanning':
      liveAnnouncement = `Scanning ${radarProgress.currentWatchName || 'arXiv'}, ${radarProgress.completed} of ${radarProgress.total} watches completed.`;
      break;
    case 'setup':
      liveAnnouncement = 'arXiv Radar setup required. Select starter topics or add a custom watch.';
      break;
    case 'no_watches':
      liveAnnouncement = 'No active Radar watches enabled. Enable or create a watch to scan arXiv.';
      break;
    case 'populated':
      liveAnnouncement =
        errors.length > 0
          ? `${entries.length} Radar ${entries.length === 1 ? 'paper' : 'papers'} loaded; ${errors.length} watch ${errors.length === 1 ? 'scan' : 'scans'} failed.`
          : `${entries.length} Radar ${entries.length === 1 ? 'paper' : 'papers'} loaded.`;
      break;
    case 'failed_empty':
      liveAnnouncement = `Radar scan failed across ${errors.length} ${errors.length === 1 ? 'watch' : 'watches'}. Retry scan.`;
      break;
    case 'offline_empty':
      liveAnnouncement = 'Offline. Connect to the internet to run an arXiv Radar scan.';
      break;
    case 'never_scanned':
      liveAnnouncement = 'Radar watches configured. Ready for initial scan.';
      break;
    case 'empty_success':
      liveAnnouncement = 'Radar scan completed with no matching arXiv releases.';
      break;
  }

  return {
    phase,
    headerStatusText,
    liveAnnouncement,
    failedWatches: errors,
    canRetryFailed: !radarProgress.running && errors.length > 0,
    enabledWatchCount: enabledWatches.length,
    totalWatchCount: watches.length,
    entryCount: entries.length,
    isOnline,
  };
}
