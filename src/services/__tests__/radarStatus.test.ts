import { describe, expect, it } from 'vitest';
import type { RadarEntry, RadarRefreshProgress, RadarWatch } from '../../types/paper';
import { deriveRadarStatus } from '../radarStatus';

function makeWatch(overrides: Partial<RadarWatch> = {}): RadarWatch {
  return {
    id: 'w1',
    name: 'Agents',
    categories: ['cs.AI'],
    keywords: 'agent',
    authors: [],
    maxResults: 20,
    enabled: true,
    color: '#0E7985',
    ...overrides,
  };
}

function makeEntry(arxivId = '2612.00001'): RadarEntry {
  return {
    arxivId,
    title: 'Agent Paper',
    authors: ['Author'],
    abstract: 'Abstract',
    publishedDate: '2026-12-11',
    updatedDate: '2026-12-11',
    primaryCategory: 'cs.AI',
    categories: ['cs.AI'],
    url: `https://arxiv.org/abs/${arxivId}`,
    pdfUrl: `https://arxiv.org/pdf/${arxivId}`,
    matchedWatchIds: ['w1'],
    firstSeenAt: '2026-12-11T10:00:00Z',
  };
}

const IDLE_PROGRESS: RadarRefreshProgress = {
  running: false,
  currentWatchName: '',
  completed: 0,
  total: 0,
  errors: [],
};

const NOW_MS = Date.parse('2026-12-11T12:00:00Z');

describe('deriveRadarStatus (Issue #23)', () => {
  it('gives scanning precedence over empty, setup, and never_scanned states', () => {
    const status = deriveRadarStatus({
      watches: [],
      entries: [],
      radarProgress: {
        running: true,
        currentWatchName: 'LLMs & Reasoning',
        completed: 1,
        total: 3,
        errors: [],
      },
      lastRadarRefreshAt: undefined,
      radarSetupCompleted: false,
      isOnline: true,
      nowMs: NOW_MS,
    });

    expect(status.phase).toBe('scanning');
    expect(status.headerStatusText).toBe('Scanning LLMs & Reasoning (1/3)…');
    expect(status.canRetryFailed).toBe(false);
    expect(status.headerStatusText).not.toContain('Never synced');
  });

  it('derives setup and no_watches phases cleanly', () => {
    const setup = deriveRadarStatus({
      watches: [],
      entries: [],
      radarProgress: IDLE_PROGRESS,
      radarSetupCompleted: false,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(setup.phase).toBe('setup');
    expect(setup.headerStatusText).toBe('Not scanned yet');

    const noWatchesEmpty = deriveRadarStatus({
      watches: [],
      entries: [],
      radarProgress: IDLE_PROGRESS,
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(noWatchesEmpty.phase).toBe('no_watches');

    const allPaused = deriveRadarStatus({
      watches: [makeWatch({ enabled: false })],
      entries: [],
      radarProgress: IDLE_PROGRESS,
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(allPaused.phase).toBe('no_watches');
    expect(allPaused.enabledWatchCount).toBe(0);
    expect(allPaused.totalWatchCount).toBe(1);
  });

  it('derives offline_empty, never_scanned, failed_empty, and empty_success phases without "Synced Never synced"', () => {
    const offlineEmpty = deriveRadarStatus({
      watches: [makeWatch()],
      entries: [],
      radarProgress: IDLE_PROGRESS,
      radarSetupCompleted: true,
      isOnline: false,
      nowMs: NOW_MS,
    });
    expect(offlineEmpty.phase).toBe('offline_empty');
    expect(offlineEmpty.headerStatusText).toBe('Offline · not synced');

    const neverScanned = deriveRadarStatus({
      watches: [makeWatch()],
      entries: [],
      radarProgress: IDLE_PROGRESS,
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(neverScanned.phase).toBe('never_scanned');
    expect(neverScanned.headerStatusText).toBe('Not scanned yet');
    expect(neverScanned.headerStatusText).not.toContain('Synced');

    const failedNoPriorSync = deriveRadarStatus({
      watches: [makeWatch()],
      entries: [],
      radarProgress: {
        ...IDLE_PROGRESS,
        errors: [{ watchId: 'w1', watchName: 'Agents', message: 'HTTP 503' }],
      },
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(failedNoPriorSync.phase).toBe('failed_empty');
    expect(failedNoPriorSync.headerStatusText).toBe('Scan failed · not synced');
    expect(failedNoPriorSync.canRetryFailed).toBe(true);
    expect(failedNoPriorSync.failedWatches).toHaveLength(1);

    const emptySuccess = deriveRadarStatus({
      watches: [makeWatch()],
      entries: [],
      radarProgress: IDLE_PROGRESS,
      lastRadarRefreshAt: '2026-12-11T11:45:00Z',
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(emptySuccess.phase).toBe('empty_success');
    expect(emptySuccess.headerStatusText).toBe('Synced 15m ago');
  });

  it('derives populated phase with relative sync timestamps and partial watch failure retry support', () => {
    const populatedClean = deriveRadarStatus({
      watches: [makeWatch()],
      entries: [makeEntry()],
      radarProgress: IDLE_PROGRESS,
      lastRadarRefreshAt: '2026-12-11T11:59:30Z',
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(populatedClean.phase).toBe('populated');
    expect(populatedClean.headerStatusText).toBe('Synced just now');
    expect(populatedClean.canRetryFailed).toBe(false);

    const populatedPartialError = deriveRadarStatus({
      watches: [makeWatch(), makeWatch({ id: 'w2', name: 'Systems' })],
      entries: [makeEntry()],
      radarProgress: {
        ...IDLE_PROGRESS,
        errors: [
          { watchId: 'w2', watchName: 'Systems', message: 'Network error' },
          { watchId: 'w3', watchName: 'Vision', message: 'Rate limited' },
        ],
      },
      lastRadarRefreshAt: '2026-12-11T09:00:00Z',
      radarSetupCompleted: true,
      isOnline: true,
      nowMs: NOW_MS,
    });
    expect(populatedPartialError.phase).toBe('populated');
    expect(populatedPartialError.headerStatusText).toBe('Synced 3h ago · 2 failed');
    expect(populatedPartialError.canRetryFailed).toBe(true);
    expect(populatedPartialError.liveAnnouncement).toContain('2 watch scans failed');
  });
});
