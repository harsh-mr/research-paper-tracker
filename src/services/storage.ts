import type {
  Paper,
  RadarWatch,
  ReadingProgress,
  TastePreset,
  TasteProfile,
  WorkspaceBackup,
  WorkspaceState,
} from '../types/paper';
import { createDefaultTasteProfile, createInitialWorkspaceState } from '../data/seedData';

const DB_NAME = 'offprint-tracker-v1';
const STORE_NAME = 'workspace';
const RECORD_KEY = 'state';
const LS_FALLBACK_KEY = 'offprint-tracker-workspace-v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function normalizeNumberMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = v;
    }
  }
  return out;
}

function normalizeSeenMap(raw: unknown): Record<string, { count: number; lastSeenAt: string }> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, { count: number; lastSeenAt: string }> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const rec = v as Record<string, unknown>;
      if (
        typeof rec.count === 'number' &&
        Number.isFinite(rec.count) &&
        typeof rec.lastSeenAt === 'string'
      ) {
        out[k] = { count: Math.max(1, Math.round(rec.count)), lastSeenAt: rec.lastSeenAt };
      }
    }
  }
  return out;
}

function normalizeTasteProfile(raw: unknown): TasteProfile {
  const def = createDefaultTasteProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return def;
  }
  const cand = raw as Record<string, unknown>;
  const preset: TastePreset =
    cand.preset === 'builder' || cand.preset === 'radar' || cand.preset === 'balanced'
      ? cand.preset
      : 'balanced';

  return {
    preset,
    topicWeights: normalizeNumberMap(cand.topicWeights),
    keywordWeights: normalizeNumberMap(cand.keywordWeights),
    creatorWeights: normalizeNumberMap(cand.creatorWeights),
    codePreference:
      typeof cand.codePreference === 'number' && Number.isFinite(cand.codePreference)
        ? Math.max(-10, Math.min(15, cand.codePreference))
        : 0,
    demoPreference:
      typeof cand.demoPreference === 'number' && Number.isFinite(cand.demoPreference)
        ? Math.max(-10, Math.min(15, cand.demoPreference))
        : 0,
    seenArxivIds: normalizeSeenMap(cand.seenArxivIds),
    mutedArxivIds: Array.isArray(cand.mutedArxivIds)
      ? cand.mutedArxivIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : [],
    interactionCount:
      typeof cand.interactionCount === 'number' && Number.isFinite(cand.interactionCount)
        ? Math.max(0, Math.floor(cand.interactionCount))
        : 0,
    updatedAt: typeof cand.updatedAt === 'string' ? cand.updatedAt : undefined,
  };
}

/**
 * Earlier builds saved curated decks with a literal "Why it matters: undefined"
 * takeaway (v2 decks dropped that field). Drop those lines when loading.
 */
const BROKEN_TAKEAWAY_RE = /^why it matters:\s*(undefined|null)?\s*$/i;

function stripBrokenTakeaways(paper: Paper): Paper {
  if (!paper || !Array.isArray(paper.takeaways)) return paper;
  const kept = paper.takeaways.filter(
    (t) => !(t && typeof t.text === 'string' && BROKEN_TAKEAWAY_RE.test(t.text.trim())),
  );
  return kept.length === paper.takeaways.length ? paper : { ...paper, takeaways: kept };
}

function normalizeFollowedTopics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function normalizeReadingProgress(raw: unknown): ReadingProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.postId !== 'string' || rec.postId.trim().length === 0) return null;
  if (typeof rec.title !== 'string') return null;
  if (
    typeof rec.slideIndex !== 'number' ||
    !Number.isFinite(rec.slideIndex) ||
    !Number.isInteger(rec.slideIndex) ||
    rec.slideIndex < 0
  ) {
    return null;
  }
  if (rec.source !== 'feed' && rec.source !== 'shared_link') return null;
  if (typeof rec.updatedAt !== 'string') return null;

  const progress: ReadingProgress = {
    postId: rec.postId.trim(),
    title: rec.title,
    slideIndex: rec.slideIndex,
    source: rec.source,
    updatedAt: rec.updatedAt,
  };

  if (typeof rec.topic === 'string' && rec.topic.trim().length > 0) {
    progress.topic = rec.topic.trim();
  }
  if (
    typeof rec.slideCount === 'number' &&
    Number.isFinite(rec.slideCount) &&
    Number.isInteger(rec.slideCount) &&
    rec.slideCount >= 0
  ) {
    progress.slideCount = rec.slideCount;
  }

  return progress;
}

export function normalizeWorkspaceState(
  candidate: Partial<WorkspaceState> | null | undefined,
): WorkspaceState {
  const defaults = createInitialWorkspaceState();
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return defaults;
  }

  const rawSettings =
    candidate.settings && typeof candidate.settings === 'object' && !Array.isArray(candidate.settings)
      ? candidate.settings
      : undefined;
  const rawWatches = Array.isArray(candidate.watches)
    ? candidate.watches.filter(
        (w): w is RadarWatch => Boolean(w && typeof w === 'object' && !Array.isArray(w)),
      )
    : [];
  const rawRadarEntries = Array.isArray(candidate.radarEntries) ? candidate.radarEntries : [];
  const hasLegacyRadarRefresh = Boolean(rawSettings?.lastRadarRefreshAt);
  const isLegacyRadarWorkspace =
    rawWatches.length > 0 || rawRadarEntries.length > 0 || hasLegacyRadarRefresh;

  const watchesSource = isLegacyRadarWorkspace
    ? Array.isArray(candidate.watches)
      ? rawWatches
      : defaults.watches
    : [];

  const watches = watchesSource.map((w) =>
    w.lastCheckedAt || hasLegacyRadarRefresh
      ? { ...w, baselineEstablished: w.baselineEstablished ?? true }
      : w,
  );

  const radarSetupCompleted =
    typeof rawSettings?.radarSetupCompleted === 'boolean'
      ? rawSettings.radarSetupCompleted
      : isLegacyRadarWorkspace;

  return {
    papers: Array.isArray(candidate.papers)
      ? candidate.papers.map(stripBrokenTakeaways)
      : defaults.papers,
    watches,
    radarEntries: rawRadarEntries,
    dismissedArxivIds: Array.isArray(candidate.dismissedArxivIds)
      ? candidate.dismissedArxivIds
      : [],
    likedArxivIds: Array.isArray(candidate.likedArxivIds) ? candidate.likedArxivIds : [],
    followedTopics: normalizeFollowedTopics(candidate.followedTopics),
    readingProgress: normalizeReadingProgress(candidate.readingProgress),
    tasteProfile: normalizeTasteProfile(candidate.tasteProfile),
    collections: Array.isArray(candidate.collections) ? candidate.collections : defaults.collections,
    links: Array.isArray(candidate.links) ? candidate.links : defaults.links,
    settings: {
      ...defaults.settings,
      ...(rawSettings ?? {}),
      radarSetupCompleted,
    },
  };
}

export async function loadWorkspace(): Promise<WorkspaceState> {
  try {
    const db = await openDatabase();
    const record = await new Promise<Partial<WorkspaceState> | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result as Partial<WorkspaceState> | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) {
      return normalizeWorkspaceState(record);
    }
  } catch {
    // Fall back to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      return normalizeWorkspaceState(JSON.parse(raw) as Partial<WorkspaceState>);
    }
  } catch {
    // ignore corrupted localStorage
  }

  return createInitialWorkspaceState();
}

export interface SaveWorkspaceResult {
  ok: boolean;
  error?: string;
}

export async function saveWorkspace(state: WorkspaceState): Promise<SaveWorkspaceResult> {
  let localStorageSaved = false;
  let localStorageError: string | undefined;
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(state));
    localStorageSaved = true;
  } catch (err) {
    localStorageError = err instanceof Error ? err.message : String(err);
  }

  let idbSaved = false;
  let idbError: string | undefined;
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(state, RECORD_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to write IndexedDB'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      });
      idbSaved = true;
    } finally {
      db.close();
    }
  } catch (err) {
    idbError = err instanceof Error ? err.message : String(err);
  }

  if (localStorageSaved || idbSaved) {
    return { ok: true };
  }

  const details = [
    localStorageError ? `localStorage: ${localStorageError}` : null,
    idbError ? `IndexedDB: ${idbError}` : null,
  ]
    .filter(Boolean)
    .join('; ');

  return {
    ok: false,
    error: details || 'Failed to persist workspace to localStorage or IndexedDB.',
  };
}

export function createBackupPayload(state: WorkspaceState): WorkspaceBackup {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    ...state,
  };
}

export function validateBackupJson(raw: unknown): WorkspaceBackup {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Backup file must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.papers) || !Array.isArray(obj.watches) || !Array.isArray(obj.collections)) {
    throw new Error('Backup file is missing required papers, watches, or collections arrays.');
  }

  for (const paper of obj.papers) {
    if (!paper || typeof paper !== 'object' || typeof (paper as { title?: unknown }).title !== 'string') {
      throw new Error('Backup contains an invalid paper entry without a title.');
    }
  }

  const normalized = normalizeWorkspaceState(obj as Partial<WorkspaceState>);
  return {
    version: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    ...normalized,
  };
}
