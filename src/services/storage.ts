import type { WorkspaceBackup, WorkspaceState } from '../types/paper';
import { createInitialWorkspaceState } from '../data/seedData';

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

function normalizeWorkspaceState(candidate: Partial<WorkspaceState> | null | undefined): WorkspaceState {
  const defaults = createInitialWorkspaceState();
  if (!candidate || typeof candidate !== 'object') {
    return defaults;
  }
  return {
    papers: Array.isArray(candidate.papers) ? candidate.papers : defaults.papers,
    watches: Array.isArray(candidate.watches) ? candidate.watches : defaults.watches,
    radarEntries: Array.isArray(candidate.radarEntries) ? candidate.radarEntries : [],
    dismissedArxivIds: Array.isArray(candidate.dismissedArxivIds)
      ? candidate.dismissedArxivIds
      : [],
    likedArxivIds: Array.isArray(candidate.likedArxivIds) ? candidate.likedArxivIds : [],
    collections: Array.isArray(candidate.collections) ? candidate.collections : defaults.collections,
    links: Array.isArray(candidate.links) ? candidate.links : defaults.links,
    settings:
      candidate.settings && typeof candidate.settings === 'object'
        ? { ...defaults.settings, ...candidate.settings }
        : defaults.settings,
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

export async function saveWorkspace(state: WorkspaceState): Promise<void> {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors in fallback mirror
  }

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(state, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // localStorage fallback already persisted
  }
}

export function createBackupPayload(state: WorkspaceState): WorkspaceBackup {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    ...state,
  };
}

export function validateBackupJson(raw: unknown): WorkspaceBackup {
  if (!raw || typeof raw !== 'object') {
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
