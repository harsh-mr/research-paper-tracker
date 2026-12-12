import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  CitationLink,
  CitationRelation,
  Collection,
  Paper,
  PaperDeck,
  Priority,
  RadarEntry,
  RadarRefreshProgress,
  RadarWatch,
  ReadingProgress,
  ReadingStatus,
  Takeaway,
  TakeawayCategory,
  TastePreset,
  TasteProfile,
  TasteSignalKind,
  TrendingPaper,
  WorkspaceBackup,
  WorkspaceState,
} from '../types/paper';
import {
  createDefaultTasteProfile,
  createInitialWorkspaceState,
  DEFAULT_COLLECTIONS,
  STARTER_LINKS,
  STARTER_PAPERS,
} from '../data/seedData';
import { generateBibtexKey } from '../services/bibtex';
import {
  fetchArxivById,
  fetchedDraftToTrendingPaper,
  fetchWatchEntries,
  type FetchedPaperDraft,
} from '../services/paperApis';
import { parseIdentifier } from '../services/identifierParser';
import { applyTasteSignal, recordPapersSeen } from '../services/feedRanker';
import {
  buildFallbackTrendingFromDecks,
  fetchCuratedDecksByIds,
  fetchCuratedDecksPage,
  fetchTrendingPapers,
  mergeCuratedDecks,
  normalizeArxivId,
  readCachedTrendingPapers,
  writeCachedTrendingPapers,
} from '../services/trendingApi';
import {
  fetchCommunityCounts,
  normalizeCanonicalArxivId,
  postCommunityAction,
  type PaperCommunityCounts,
} from '../services/votesApi';
import {
  fetchTechFeedByIds,
  fetchTechFeedPage,
  isTechFeedItem,
  normalizeTechFeedItems,
  readCachedTechFeedItems,
} from '../services/techFeedApi';
import { fetchCatalogIndex } from '../services/catalogApi';
import {
  normalizeLookupId,
  type CatalogIndexEntry,
} from '../../shared/feedPagination';
import type { RawTechFeedItem } from '../../shared/techFeedParser';
import { loadWorkspace, normalizeWorkspaceState, saveWorkspace } from '../services/storage';

function mergeWeightMap(
  primary: Record<string, number>,
  secondary: Record<string, number>,
): Record<string, number> {
  const merged: Record<string, number> = { ...primary };
  for (const [key, val] of Object.entries(secondary)) {
    if (!(key in merged) || Math.abs(val) > Math.abs(merged[key])) {
      merged[key] = val;
    }
  }
  return merged;
}

function isDefaultTasteProfile(profile: TasteProfile | undefined): boolean {
  if (!profile) return true;
  return (
    profile.preset === 'balanced' &&
    profile.interactionCount === 0 &&
    profile.codePreference === 0 &&
    profile.demoPreference === 0 &&
    profile.mutedArxivIds.length === 0 &&
    Object.keys(profile.topicWeights).length === 0 &&
    Object.keys(profile.keywordWeights).length === 0 &&
    Object.keys(profile.creatorWeights).length === 0 &&
    Object.keys(profile.seenArxivIds).length === 0
  );
}

function mergeTasteProfiles(
  prevProfile: TasteProfile | undefined,
  backupProfile: TasteProfile | undefined,
): TasteProfile {
  if (!backupProfile || isDefaultTasteProfile(backupProfile)) {
    return prevProfile ?? createDefaultTasteProfile();
  }
  if (!prevProfile || isDefaultTasteProfile(prevProfile)) {
    return backupProfile;
  }

  const seenArxivIds: Record<string, { count: number; lastSeenAt: string }> = {
    ...prevProfile.seenArxivIds,
  };
  for (const [id, rec] of Object.entries(backupProfile.seenArxivIds)) {
    const existing = seenArxivIds[id];
    if (!existing) {
      seenArxivIds[id] = rec;
    } else {
      seenArxivIds[id] = {
        count: Math.max(existing.count, rec.count),
        lastSeenAt: existing.lastSeenAt >= rec.lastSeenAt ? existing.lastSeenAt : rec.lastSeenAt,
      };
    }
  }

  const updatedAt = [prevProfile.updatedAt, backupProfile.updatedAt]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .sort()
    .pop();

  return {
    preset:
      prevProfile.interactionCount > 0 || prevProfile.preset !== 'balanced'
        ? prevProfile.preset
        : backupProfile.preset,
    topicWeights: mergeWeightMap(prevProfile.topicWeights, backupProfile.topicWeights),
    keywordWeights: mergeWeightMap(prevProfile.keywordWeights, backupProfile.keywordWeights),
    creatorWeights: mergeWeightMap(prevProfile.creatorWeights, backupProfile.creatorWeights),
    codePreference:
      Math.abs(backupProfile.codePreference) > Math.abs(prevProfile.codePreference)
        ? backupProfile.codePreference
        : prevProfile.codePreference,
    demoPreference:
      Math.abs(backupProfile.demoPreference) > Math.abs(prevProfile.demoPreference)
        ? backupProfile.demoPreference
        : prevProfile.demoPreference,
    seenArxivIds,
    mutedArxivIds: Array.from(
      new Set([...prevProfile.mutedArxivIds, ...backupProfile.mutedArxivIds]),
    ),
    interactionCount: Math.max(prevProfile.interactionCount, backupProfile.interactionCount),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function mergeReadingProgress(
  prevProgress: ReadingProgress | null | undefined,
  backupProgress: ReadingProgress | null | undefined,
): ReadingProgress | null {
  if (!prevProgress) return backupProgress ?? null;
  if (!backupProgress) return prevProgress;
  const prevMs = Date.parse(prevProgress.updatedAt);
  const backupMs = Date.parse(backupProgress.updatedAt);
  if (Number.isFinite(prevMs) && Number.isFinite(backupMs)) {
    return backupMs > prevMs ? backupProgress : prevProgress;
  }
  return backupProgress.updatedAt > prevProgress.updatedAt ? backupProgress : prevProgress;
}

interface SsrBootstrapData {
  items: TrendingPaper[];
  decks: Record<string, PaperDeck>;
}

function readSsrBootstrap(): SsrBootstrapData {
  try {
    if (typeof document === 'undefined') return { items: [], decks: {} };
    const raw = document.getElementById('__qf-bootstrap')?.textContent;
    if (!raw) return { items: [], decks: {} };
    const parsed = JSON.parse(raw) as { deck?: PaperDeck; techItem?: RawTechFeedItem } | null;
    if (!parsed || typeof parsed !== 'object') return { items: [], decks: {} };
    const items: TrendingPaper[] = [];
    const decks: Record<string, PaperDeck> = {};
    if (parsed.deck && typeof parsed.deck.arxivId === 'string') {
      const id = parsed.deck.arxivId.trim();
      if (id) {
        decks[id] = parsed.deck;
        const built = buildFallbackTrendingFromDecks({ [id]: parsed.deck });
        items.push(...built);
      }
    }
    if (parsed.techItem && typeof parsed.techItem.id === 'string') {
      const normalized = normalizeTechFeedItems([parsed.techItem]);
      items.push(...normalized);
    }
    return { items, decks };
  } catch {
    return { items: [], decks: {} };
  }
}

export interface ToastMessage {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  persistent?: boolean;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Library tags are kebab-case like the seed tags: "Latent Reasoning" -> "latent-reasoning". */
function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

function ensureUniqueBibtexKey(baseKey: string, existingPapers: Paper[], excludeId?: string): string {
  const taken = new Set(
    existingPapers.filter((p) => p.id !== excludeId).map((p) => p.bibtexKey.toLowerCase()),
  );
  if (!taken.has(baseKey.toLowerCase())) return baseKey;

  const suffixes = 'bcdefghijklmnopqrstuvwxyz';
  for (const ch of suffixes) {
    const candidate = `${baseKey}${ch}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  let n = 2;
  while (taken.has(`${baseKey}${n}`.toLowerCase())) n++;
  return `${baseKey}${n}`;
}

export interface AddPaperOptions {
  status?: ReadingStatus;
  priority?: Priority;
  tags?: string[];
  collectionIds?: string[];
  sourceWatchIds?: string[];
  summary?: string;
  takeaways?: Takeaway[];
  notes?: string;
}

const CUSTOM_FEED_KEY = 'quanta.custom_feed_papers.v1';
const CUSTOM_FEED_LIMIT = 30;
const INITIAL_PAPER_DECK_PAGE_SIZE = 24;
const ARCHIVE_PAPER_DECK_PAGE_SIZE = 24;
const INITIAL_TECH_PAGE_SIZE = 20;
const ARCHIVE_TECH_PAGE_SIZE = 20;
const TECH_ID_RE = /^(?:hn:\d+|blog-[a-z0-9-]+[:\-])/i;

function readCustomFeedPapers(): TrendingPaper[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(CUSTOM_FEED_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrendingPaper[]) : [];
  } catch {
    return [];
  }
}

function writeCustomFeedPapers(items: TrendingPaper[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(CUSTOM_FEED_KEY, JSON.stringify(items.slice(0, CUSTOM_FEED_LIMIT)));
  } catch {
    // ignore storage quota errors
  }
}

export interface TrackerStoreOptions {
  /** Paper the reader arrived on via `/?paper=<id>` or `#feed/<id>`; its curated deck is always loaded. */
  linkedArxivId?: string | null;
}

export function useTrackerStore({ linkedArxivId }: TrackerStoreOptions = {}) {
  const pinnedArxivIdsRef = useRef<string[]>(linkedArxivId ? [linkedArxivId] : []);
  const ssrBootstrapRef = useRef<SsrBootstrapData | null>(null);
  if (ssrBootstrapRef.current === null) {
    ssrBootstrapRef.current = readSsrBootstrap();
  }
  const ssrBootstrap = ssrBootstrapRef.current;

  const [workspace, setWorkspace] = useState<WorkspaceState>(() => createInitialWorkspaceState());
  const [hydrated, setHydrated] = useState(false);
  const [trendingPapers, setTrendingPapers] = useState<TrendingPaper[]>(() => {
    const cached = [...readCachedTrendingPapers(), ...readCachedTechFeedItems()];
    const merged: TrendingPaper[] = [];
    const seen = new Set<string>();
    for (const item of [...ssrBootstrap.items, ...cached]) {
      const key = normalizeArxivId(item.arxivId);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    if (merged.length === 0) return [];
    if (linkedArxivId) {
      const target = normalizeArxivId(linkedArxivId);
      const hasLinked = merged.some((item) => normalizeArxivId(item.arxivId) === target);
      if (!hasLinked) return [];
    }
    return merged;
  });
  const [curatedDecks, setCuratedDecks] = useState<Record<string, PaperDeck>>(
    () => ssrBootstrap.decks,
  );
  const [catalogEntries, setCatalogEntries] = useState<CatalogIndexEntry[]>([]);
  const [feedGeneration, setFeedGeneration] = useState(0);
  const [hasMoreArchive, setHasMoreArchive] = useState(false);
  const [loadingMoreArchive, setLoadingMoreArchive] = useState(false);
  const [customFeedPapers, setCustomFeedPapers] = useState<TrendingPaper[]>(() =>
    readCustomFeedPapers(),
  );
  const [trendingLoading, setTrendingLoading] = useState(() => ssrBootstrap.items.length === 0);
  const [trendingError, setTrendingError] = useState('');
  const [radarProgress, setRadarProgress] = useState<RadarRefreshProgress>({
    running: false,
    currentWatchName: '',
    completed: 0,
    total: 0,
    errors: [],
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [communityCounts, setCommunityCounts] = useState<Record<string, PaperCommunityCounts>>({});
  const [communityVotesEnabled, setCommunityVotesEnabled] = useState(false);

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const communityVotesEnabledRef = useRef(communityVotesEnabled);
  communityVotesEnabledRef.current = communityVotesEnabled;
  const communityCountsRef = useRef(communityCounts);
  communityCountsRef.current = communityCounts;
  const curatedDecksRef = useRef(curatedDecks);
  curatedDecksRef.current = curatedDecks;
  const trendingPapersRef = useRef(trendingPapers);
  trendingPapersRef.current = trendingPapers;

  const autoRefreshRanRef = useRef(false);
  const refreshLockRef = useRef(false);
  const trendingLoadRanRef = useRef(false);
  const enrichingPaperIdsRef = useRef<Set<string>>(new Set());
  const radarErrorsRef = useRef<RadarRefreshProgress['errors']>([]);
  const lastStorageWarnAtRef = useRef<number>(-Infinity);
  const isMountedRef = useRef(true);
  const paperDeckOffsetRef = useRef(0);
  const paperDeckHasMoreRef = useRef(false);
  const techOffsetRef = useRef(0);
  const techHasMoreRef = useRef(false);
  const unshownInitialDecksRef = useRef<PaperDeck[]>([]);
  const loadingMoreArchiveRef = useRef(false);
  const inFlightHydrationsRef = useRef<Map<string, Promise<void>>>(new Map());
  const fetchedVoteIdsRef = useRef<Set<string>>(new Set());
  const voteFlightRef = useRef<
    Map<string, { inFlightCount: number; confirmedActive: boolean; seq: number }>
  >(new Map());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = makeId('toast');
      setToasts((prev) => {
        const persistent = prev.filter((t) => t.persistent).slice(-1);
        const ephemeral = prev.filter((t) => !t.persistent).slice(-1);
        return [...persistent, ...ephemeral, { ...toast, id }];
      });
      if (!toast.persistent) {
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 4500);
      }
    },
    [],
  );

  // Hydrate from IndexedDB/localStorage once
  useEffect(() => {
    let active = true;
    loadWorkspace().then((loaded) => {
      if (!active) return;
      workspaceRef.current = loaded;
      setWorkspace(loaded);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Debounce workspace persistence so scroll/dwell/swipe updates never block animation frames.
  const latestWorkspaceRef = useRef<WorkspaceState>(workspace);
  latestWorkspaceRef.current = workspace;
  const dirtyWorkspaceRef = useRef<boolean>(false);

  const persistWorkspace = useCallback(
    (state: WorkspaceState) => {
      void saveWorkspace(state).then((res) => {
        if (!res.ok && isMountedRef.current) {
          const now = Date.now();
          if (now - lastStorageWarnAtRef.current >= 60_000) {
            lastStorageWarnAtRef.current = now;
            pushToast({
              tone: 'error',
              message:
                'Could not save changes to browser storage. Export a JSON backup from Settings.',
            });
          }
        }
      });
    },
    [pushToast],
  );

  useEffect(() => {
    if (!hydrated) return;
    dirtyWorkspaceRef.current = true;
    const flush = () => {
      if (!dirtyWorkspaceRef.current) return;
      dirtyWorkspaceRef.current = false;
      persistWorkspace(latestWorkspaceRef.current);
    };
    const timer = window.setTimeout(() => {
      const ric = (
        window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        }
      ).requestIdleCallback;
      if (typeof ric === 'function') {
        ric(flush, { timeout: 1000 });
      } else {
        flush();
      }
    }, 1100);
    return () => {
      window.clearTimeout(timer);
    };
  }, [workspace, hydrated, persistWorkspace]);

  useEffect(() => {
    if (!hydrated) return;
    const flushNow = () => {
      if (!dirtyWorkspaceRef.current) return;
      dirtyWorkspaceRef.current = false;
      persistWorkspace(latestWorkspaceRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
      flushNow();
    };
  }, [hydrated, persistWorkspace]);

  const syncCommunityAction = useCallback(
    (
      arxivId: string,
      action: 'upvote' | 'save',
      active: boolean,
      rawLikedId: string = arxivId,
    ) => {
      const canonicalId = normalizeCanonicalArxivId(arxivId);
      if (!canonicalId) return;

      const wasEnabled = communityVotesEnabledRef.current;
      const flightKey = `${canonicalId}:${action}`;
      const prevFlight = voteFlightRef.current.get(flightKey);
      const seq = (prevFlight?.seq ?? 0) + 1;
      const initialConfirmedActive =
        prevFlight && prevFlight.inFlightCount > 0 ? prevFlight.confirmedActive : !active;
      voteFlightRef.current.set(flightKey, {
        inFlightCount: (prevFlight?.inFlightCount ?? 0) + 1,
        confirmedActive: initialConfirmedActive,
        seq,
      });

      let appliedDelta = 0;
      if (wasEnabled) {
        const cur = communityCountsRef.current[canonicalId] ?? { upvotes: 0, saves: 0 };
        const curVal = action === 'upvote' ? cur.upvotes : cur.saves;
        const nextVal = Math.max(0, curVal + (active ? 1 : -1));
        appliedDelta = nextVal - curVal;

        communityCountsRef.current = {
          ...communityCountsRef.current,
          [canonicalId]: {
            upvotes: action === 'upvote' ? nextVal : cur.upvotes,
            saves: action === 'save' ? nextVal : cur.saves,
          },
        };

        setCommunityCounts((prev) => {
          const existing = prev[canonicalId] ?? { upvotes: 0, saves: 0 };
          return {
            ...prev,
            [canonicalId]: {
              upvotes:
                action === 'upvote'
                  ? Math.max(0, existing.upvotes + appliedDelta)
                  : existing.upvotes,
              saves:
                action === 'save'
                  ? Math.max(0, existing.saves + appliedDelta)
                  : existing.saves,
            },
          };
        });
      }

      void postCommunityAction(canonicalId, action, active).then((res) => {
        const curFlight = voteFlightRef.current.get(flightKey);
        if (curFlight) {
          curFlight.inFlightCount = Math.max(0, curFlight.inFlightCount - 1);
        }

        if (res === null) {
          if (wasEnabled) {
            if (appliedDelta !== 0) {
              const curRef = communityCountsRef.current[canonicalId] ?? {
                upvotes: 0,
                saves: 0,
              };
              communityCountsRef.current = {
                ...communityCountsRef.current,
                [canonicalId]: {
                  upvotes:
                    action === 'upvote'
                      ? Math.max(0, curRef.upvotes - appliedDelta)
                      : curRef.upvotes,
                  saves:
                    action === 'save'
                      ? Math.max(0, curRef.saves - appliedDelta)
                      : curRef.saves,
                },
              };
              setCommunityCounts((prev) => {
                const existing = prev[canonicalId] ?? { upvotes: 0, saves: 0 };
                return {
                  ...prev,
                  [canonicalId]: {
                    upvotes:
                      action === 'upvote'
                        ? Math.max(0, existing.upvotes - appliedDelta)
                        : existing.upvotes,
                    saves:
                      action === 'save'
                        ? Math.max(0, existing.saves - appliedDelta)
                        : existing.saves,
                  },
                };
              });
            }

            const isLatestOrAllSettled =
              !curFlight || curFlight.seq === seq || curFlight.inFlightCount === 0;

            if (action === 'upvote' && isLatestOrAllSettled) {
              const revertToLiked = curFlight ? curFlight.confirmedActive : !active;
              const applyLikedRevert = (ids: string[]): string[] => {
                const without = ids.filter(
                  (id) =>
                    id !== rawLikedId &&
                    normalizeCanonicalArxivId(id) !== canonicalId,
                );
                return revertToLiked ? [...without, rawLikedId] : without;
              };
              workspaceRef.current = {
                ...workspaceRef.current,
                likedArxivIds: applyLikedRevert(workspaceRef.current.likedArxivIds ?? []),
              };
              setWorkspace((prev) => ({
                ...prev,
                likedArxivIds: applyLikedRevert(prev.likedArxivIds ?? []),
              }));
            }

            if (isLatestOrAllSettled) {
              pushToast({
                tone: 'error',
                message: "Couldn't sync vote — please try again.",
              });
            }
          }
          if (curFlight && curFlight.inFlightCount === 0) {
            voteFlightRef.current.delete(flightKey);
          }
          return;
        }

        if (!res.enabled) {
          if (curFlight && curFlight.inFlightCount === 0) {
            voteFlightRef.current.delete(flightKey);
          }
          return;
        }

        if (curFlight) {
          curFlight.confirmedActive = active;
        }
        communityVotesEnabledRef.current = true;
        setCommunityVotesEnabled(true);
        if (!curFlight || curFlight.seq === seq || curFlight.inFlightCount === 0) {
          communityCountsRef.current = {
            ...communityCountsRef.current,
            [res.arxivId]: {
              upvotes: res.upvotes,
              saves: res.saves,
            },
          };
          setCommunityCounts((prev) => ({
            ...prev,
            [res.arxivId]: {
              upvotes: res.upvotes,
              saves: res.saves,
            },
          }));
        }
        if (curFlight && curFlight.inFlightCount === 0) {
          voteFlightRef.current.delete(flightKey);
        }
      });
    },
    [pushToast],
  );

  const refreshTrending = useCallback(async () => {
    const boot = ssrBootstrapRef.current ?? { items: [], decks: {} };
    if (boot.items.length === 0) {
      setTrendingLoading(true);
    }
    setTrendingError('');
    fetchedVoteIdsRef.current.clear();
    paperDeckOffsetRef.current = 0;
    paperDeckHasMoreRef.current = false;
    techOffsetRef.current = 0;
    techHasMoreRef.current = false;
    unshownInitialDecksRef.current = [];

    const withBootItems = (list: TrendingPaper[]): TrendingPaper[] => {
      if (boot.items.length === 0) return list;
      const seen = new Set(list.map((i) => normalizeArxivId(i.arxivId)));
      const missing = boot.items.filter((b) => !seen.has(normalizeArxivId(b.arxivId)));
      return missing.length > 0 ? [...missing, ...list] : list;
    };

    try {
      const [trendingRes, decksPageRes, techPageRes, catalogRes] = await Promise.allSettled([
        fetchTrendingPapers(60),
        fetchCuratedDecksPage({ limit: INITIAL_PAPER_DECK_PAGE_SIZE, offset: 0 }),
        fetchTechFeedPage({ limit: INITIAL_TECH_PAGE_SIZE, offset: 0 }),
        fetchCatalogIndex(),
      ]);

      const catalog = catalogRes.status === 'fulfilled' ? catalogRes.value : null;
      const catalogPaperIds = new Set<string>();
      if (catalog && Array.isArray(catalog.items)) {
        if (isMountedRef.current) {
          setCatalogEntries(catalog.items);
        }
        for (const entry of catalog.items) {
          if (entry.kind === 'paper') {
            const norm = normalizeLookupId(entry.id);
            if (norm) catalogPaperIds.add(norm);
          }
        }
      }

      const decksPage =
        decksPageRes.status === 'fulfilled'
          ? decksPageRes.value
          : { decks: {}, order: [], total: 0, offset: 0, limit: INITIAL_PAPER_DECK_PAGE_SIZE, hasMore: false };
      paperDeckOffsetRef.current = decksPage.offset + decksPage.order.length;
      paperDeckHasMoreRef.current = decksPage.hasMore;

      const techPage =
        techPageRes.status === 'fulfilled'
          ? techPageRes.value
          : { items: [], total: 0, offset: 0, limit: INITIAL_TECH_PAGE_SIZE, hasMore: false };
      techOffsetRef.current = techPage.offset + techPage.items.length;
      techHasMoreRef.current = techPage.hasMore;

      const decks: Record<string, PaperDeck> = { ...boot.decks, ...decksPage.decks };
      let techItems = techPage.items;

      // Batch-fetch curated decks for today's live trending papers or pinned deep links
      // that fall beyond page 0 so today's feed never drops a curated deck.
      if (paperDeckHasMoreRef.current) {
        const loadedNorms = new Set(
          Object.entries(decks).map(([k, d]) => normalizeLookupId(d.arxivId || k)),
        );
        const candidatePaperIds: string[] = [];
        const basePapers =
          trendingRes.status === 'fulfilled'
            ? trendingRes.value
            : readCachedTrendingPapers();
        for (const paper of basePapers) {
          const norm = normalizeLookupId(paper.arxivId);
          if (!norm || loadedNorms.has(norm)) continue;
          if (catalogPaperIds.size === 0 || catalogPaperIds.has(norm)) {
            candidatePaperIds.push(paper.arxivId);
          }
        }
        for (const pinnedId of pinnedArxivIdsRef.current) {
          if (TECH_ID_RE.test(pinnedId)) continue;
          const norm = normalizeLookupId(pinnedId);
          if (norm && !loadedNorms.has(norm)) {
            candidatePaperIds.push(pinnedId);
          }
        }
        if (candidatePaperIds.length > 0) {
          const extraDecks = await fetchCuratedDecksByIds(candidatePaperIds);
          Object.assign(decks, extraDecks);
        }
      }

      if (techHasMoreRef.current && pinnedArxivIdsRef.current.length > 0) {
        const loadedTechNorms = new Set(techItems.map((it) => normalizeLookupId(it.arxivId)));
        const missingPinnedTech = pinnedArxivIdsRef.current.filter(
          (id) => TECH_ID_RE.test(id) && !loadedTechNorms.has(normalizeLookupId(id)),
        );
        if (missingPinnedTech.length > 0) {
          const extraTech = await fetchTechFeedByIds(missingPinnedTech);
          if (extraTech.length > 0) {
            techItems = [...extraTech, ...techItems];
          }
        }
      }

      if (Object.keys(decks).length > 0 && isMountedRef.current) {
        setCuratedDecks(decks);
      }

      const finalizeItems = (list: TrendingPaper[]) => {
        const visibleNorms = new Set(list.map((it) => normalizeLookupId(it.arxivId)));
        const unshownPage0: PaperDeck[] = [];
        for (const key of decksPage.order) {
          const deck = decksPage.decks[key];
          if (!deck) continue;
          const norm = normalizeLookupId(deck.arxivId || key);
          if (norm && !visibleNorms.has(norm)) {
            unshownPage0.push(deck);
          }
        }
        unshownInitialDecksRef.current = unshownPage0;
        if (isMountedRef.current) {
          setTrendingPapers(list);
          setFeedGeneration((g) => g + 1);
          setHasMoreArchive(
            unshownPage0.length > 0 || paperDeckHasMoreRef.current || techHasMoreRef.current,
          );
        }
      };

      if (trendingRes.status === 'fulfilled') {
        const mergedPapers = mergeCuratedDecks(trendingRes.value, decks, pinnedArxivIdsRef.current);
        writeCachedTrendingPapers(mergedPapers);
        finalizeItems(withBootItems([...mergedPapers, ...techItems]));
        return;
      }

      const cached = readCachedTrendingPapers();
      if (cached.length > 0) {
        finalizeItems(
          withBootItems([
            ...mergeCuratedDecks(cached, decks, pinnedArxivIdsRef.current),
            ...techItems,
          ]),
        );
        return;
      }

      const deckFallback = buildFallbackTrendingFromDecks(decks);
      if (deckFallback.length > 0 || techItems.length > 0 || boot.items.length > 0) {
        finalizeItems(withBootItems([...deckFallback, ...techItems]));
        return;
      }

      throw trendingRes.reason;
    } catch (err) {
      if (boot.items.length === 0 && isMountedRef.current) {
        setTrendingError(err instanceof Error ? err.message : 'Unable to fetch visual feed.');
      }
    } finally {
      if (isMountedRef.current) {
        setTrendingLoading(false);
      }
    }
  }, []);

  const loadMoreArchive = useCallback(async (): Promise<number> => {
    if (loadingMoreArchiveRef.current) return 0;
    if (
      unshownInitialDecksRef.current.length === 0 &&
      !paperDeckHasMoreRef.current &&
      !techHasMoreRef.current
    ) {
      if (isMountedRef.current) setHasMoreArchive(false);
      return 0;
    }

    loadingMoreArchiveRef.current = true;
    if (isMountedRef.current) setLoadingMoreArchive(true);

    try {
      const existingIds = new Set(
        trendingPapersRef.current.map((p) => normalizeLookupId(p.arxivId)),
      );
      const newlyAppended: TrendingPaper[] = [];
      const newlyFetchedDecks: Record<string, PaperDeck> = {};

      if (unshownInitialDecksRef.current.length > 0) {
        const batch: Record<string, PaperDeck> = {};
        const remaining: PaperDeck[] = [];
        for (const deck of unshownInitialDecksRef.current) {
          const norm = normalizeLookupId(deck.arxivId);
          if (!norm || existingIds.has(norm)) continue;
          if (Object.keys(batch).length < ARCHIVE_PAPER_DECK_PAGE_SIZE) {
            existingIds.add(norm);
            batch[deck.arxivId] = deck;
          } else {
            remaining.push(deck);
          }
        }
        unshownInitialDecksRef.current = remaining;
        newlyAppended.push(...buildFallbackTrendingFromDecks(batch));
      }

      let attempts = 0;
      while (
        newlyAppended.length < 8 &&
        attempts < 4 &&
        (paperDeckHasMoreRef.current || techHasMoreRef.current)
      ) {
        attempts++;
        const [nextPaperPage, nextTechPage] = await Promise.all([
          paperDeckHasMoreRef.current
            ? fetchCuratedDecksPage({
                limit: ARCHIVE_PAPER_DECK_PAGE_SIZE,
                offset: paperDeckOffsetRef.current,
              })
            : Promise.resolve(null),
          techHasMoreRef.current
            ? fetchTechFeedPage({
                limit: ARCHIVE_TECH_PAGE_SIZE,
                offset: techOffsetRef.current,
              })
            : Promise.resolve(null),
        ]);

        if (nextPaperPage) {
          const step = nextPaperPage.order.length;
          paperDeckOffsetRef.current += step;
          paperDeckHasMoreRef.current = step > 0 && nextPaperPage.hasMore;
          const freshDecks: Record<string, PaperDeck> = {};
          for (const key of nextPaperPage.order) {
            const deck = nextPaperPage.decks[key];
            if (!deck) continue;
            const id = deck.arxivId?.trim() || key;
            newlyFetchedDecks[id] = deck;
            const norm = normalizeLookupId(id);
            if (!norm || existingIds.has(norm)) continue;
            existingIds.add(norm);
            freshDecks[id] = deck;
          }
          newlyAppended.push(...buildFallbackTrendingFromDecks(freshDecks));
        }

        if (nextTechPage) {
          const step = nextTechPage.items.length;
          techOffsetRef.current += step;
          techHasMoreRef.current = step > 0 && nextTechPage.hasMore;
          for (const item of nextTechPage.items) {
            const norm = normalizeLookupId(item.arxivId);
            if (!norm || existingIds.has(norm)) continue;
            existingIds.add(norm);
            newlyAppended.push(item);
          }
        }
      }

      if (Object.keys(newlyFetchedDecks).length > 0 && isMountedRef.current) {
        setCuratedDecks((prev) => ({ ...prev, ...newlyFetchedDecks }));
      }

      if (newlyAppended.length > 0 && isMountedRef.current) {
        setTrendingPapers((prev) => {
          const seen = new Set(prev.map((p) => normalizeLookupId(p.arxivId)));
          const uniqueNew = newlyAppended.filter((item) => {
            const norm = normalizeLookupId(item.arxivId);
            if (!norm || seen.has(norm)) return false;
            seen.add(norm);
            return true;
          });
          return uniqueNew.length > 0 ? [...prev, ...uniqueNew] : prev;
        });
      }

      if (isMountedRef.current) {
        setHasMoreArchive(
          unshownInitialDecksRef.current.length > 0 ||
            paperDeckHasMoreRef.current ||
            techHasMoreRef.current,
        );
      }

      return newlyAppended.length;
    } finally {
      loadingMoreArchiveRef.current = false;
      if (isMountedRef.current) setLoadingMoreArchive(false);
    }
  }, []);

  const ensurePostsLoaded = useCallback(async (ids: readonly string[]): Promise<TrendingPaper[]> => {
    const requested = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
    if (requested.length === 0) return [];

    const byNormExisting = new Map<string, TrendingPaper>();
    for (const item of trendingPapersRef.current) {
      const norm = normalizeLookupId(item.arxivId);
      if (norm) byNormExisting.set(norm, item);
    }
    const decksByNorm = new Map<string, PaperDeck>();
    for (const [key, deck] of Object.entries(curatedDecksRef.current)) {
      const norm = normalizeLookupId(deck.arxivId || key);
      if (norm) decksByNorm.set(norm, deck);
    }

    const hydratedItems: TrendingPaper[] = [];
    const localBuilt: TrendingPaper[] = [];
    const missingPaperIds: string[] = [];
    const missingTechIds: string[] = [];
    const waitPromises: Promise<void>[] = [];
    const awaitedNorms: string[] = [];

    for (const id of requested) {
      const norm = normalizeLookupId(id);
      if (!norm) continue;
      const existing = byNormExisting.get(norm);
      if (existing?.deck) {
        hydratedItems.push(existing);
        continue;
      }
      const localDeck = decksByNorm.get(norm);
      if (localDeck) {
        const built = buildFallbackTrendingFromDecks({ [localDeck.arxivId || id]: localDeck })[0];
        if (built) {
          localBuilt.push(built);
          hydratedItems.push(built);
          continue;
        }
      }
      const existingFlight = inFlightHydrationsRef.current.get(norm);
      if (existingFlight) {
        waitPromises.push(existingFlight);
        awaitedNorms.push(norm);
        continue;
      }
      if (TECH_ID_RE.test(id)) {
        missingTechIds.push(id);
      } else {
        missingPaperIds.push(id);
      }
    }

    const batchNorms = [...missingPaperIds, ...missingTechIds]
      .map((id) => normalizeLookupId(id))
      .filter(Boolean);

    const runFetchBatch = async (): Promise<void> => {
      try {
        const [fetchedDecks, fetchedTech] = await Promise.all([
          missingPaperIds.length > 0 ? fetchCuratedDecksByIds(missingPaperIds) : Promise.resolve({}),
          missingTechIds.length > 0 ? fetchTechFeedByIds(missingTechIds) : Promise.resolve([]),
        ]);

        const fetchedPaperItems = buildFallbackTrendingFromDecks(fetchedDecks);
        const allIncoming = [...localBuilt, ...fetchedPaperItems, ...fetchedTech];
        hydratedItems.push(...fetchedPaperItems, ...fetchedTech);

        if (Object.keys(fetchedDecks).length > 0) {
          const nextDecks = { ...curatedDecksRef.current, ...fetchedDecks };
          curatedDecksRef.current = nextDecks;
          if (isMountedRef.current) {
            setCuratedDecks(nextDecks);
          }
        }

        if (allIncoming.length > 0) {
          const incomingByNorm = new Map<string, TrendingPaper>();
          for (const item of allIncoming) {
            const norm = normalizeLookupId(item.arxivId);
            if (norm) incomingByNorm.set(norm, item);
          }
          unshownInitialDecksRef.current = unshownInitialDecksRef.current.filter(
            (deck) => !incomingByNorm.has(normalizeLookupId(deck.arxivId)),
          );
          const mergeIncoming = (prev: TrendingPaper[]): TrendingPaper[] => {
            const seen = new Set<string>();
            const updated = prev.map((existing) => {
              const norm = normalizeLookupId(existing.arxivId);
              if (!norm) return existing;
              seen.add(norm);
              const incoming = incomingByNorm.get(norm);
              if (!incoming?.deck || existing.deck) return existing;
              return {
                ...existing,
                authors: existing.authors.length > 0 ? existing.authors : incoming.authors,
                orgName: existing.orgName || incoming.orgName,
                topic: incoming.topic || existing.topic,
                deck: incoming.deck,
              };
            });
            const appended: TrendingPaper[] = [];
            for (const [norm, incoming] of incomingByNorm.entries()) {
              if (!seen.has(norm)) {
                seen.add(norm);
                appended.push(incoming);
              }
            }
            return appended.length > 0 ? [...updated, ...appended] : updated;
          };
          trendingPapersRef.current = mergeIncoming(trendingPapersRef.current);
          if (isMountedRef.current) {
            setTrendingPapers(mergeIncoming);
          }
        }
      } finally {
        for (const norm of batchNorms) {
          inFlightHydrationsRef.current.delete(norm);
        }
      }
    };

    const ownPromise =
      batchNorms.length > 0 || localBuilt.length > 0 ? runFetchBatch() : Promise.resolve();
    for (const norm of batchNorms) {
      inFlightHydrationsRef.current.set(norm, ownPromise);
    }

    await Promise.all([ownPromise, ...waitPromises]);

    if (awaitedNorms.length > 0) {
      const latestByNorm = new Map<string, TrendingPaper>();
      for (const item of trendingPapersRef.current) {
        const norm = normalizeLookupId(item.arxivId);
        if (norm) latestByNorm.set(norm, item);
      }
      const alreadyReturned = new Set(hydratedItems.map((it) => normalizeLookupId(it.arxivId)));
      for (const norm of awaitedNorms) {
        if (alreadyReturned.has(norm)) continue;
        const resolved = latestByNorm.get(norm);
        if (resolved) {
          alreadyReturned.add(norm);
          hydratedItems.push(resolved);
        }
      }
    }

    return hydratedItems;
  }, []);

  useEffect(() => {
    if (trendingLoadRanRef.current) return;
    trendingLoadRanRef.current = true;
    void refreshTrending();
  }, [refreshTrending]);

  useEffect(() => {
    if (trendingPapers.length === 0) return;
    const missingCanonicalIds: string[] = [];
    for (const paper of trendingPapers) {
      const canonical = normalizeCanonicalArxivId(paper.arxivId);
      if (canonical && !fetchedVoteIdsRef.current.has(canonical)) {
        missingCanonicalIds.push(canonical);
      }
    }
    if (missingCanonicalIds.length === 0) return;

    let active = true;
    const isFirstBatch = fetchedVoteIdsRef.current.size === 0;
    void fetchCommunityCounts(missingCanonicalIds).then((res) => {
      if (!active) return;
      for (const id of missingCanonicalIds) {
        fetchedVoteIdsRef.current.add(id);
      }
      const nextEnabled = isFirstBatch
        ? res.enabled
        : communityVotesEnabledRef.current || res.enabled;
      communityVotesEnabledRef.current = nextEnabled;
      setCommunityVotesEnabled(nextEnabled);
      if (res.enabled) {
        const merged = isFirstBatch
          ? res.counts
          : { ...communityCountsRef.current, ...res.counts };
        communityCountsRef.current = merged;
        setCommunityCounts(merged);
      }
    });
    return () => {
      active = false;
    };
  }, [trendingPapers]);

  const refreshRadar = useCallback(
    async (watchIds?: string | string[], silent = false) => {
      if (refreshLockRef.current) return;
      const snapshot = workspaceRef.current;
      const requestedIds = Array.isArray(watchIds)
        ? watchIds
        : typeof watchIds === 'string' && watchIds.length > 0
          ? [watchIds]
          : null;
      const requestedSet = requestedIds ? new Set(requestedIds) : null;
      const targets = requestedSet
        ? snapshot.watches.filter((w) => requestedSet.has(w.id))
        : snapshot.watches.filter((w) => w.enabled);

      if (targets.length === 0) {
        if (requestedSet !== null) {
          const currentWatchIds = new Set(snapshot.watches.map((w) => w.id));
          const pruned = radarErrorsRef.current.filter((e) => currentWatchIds.has(e.watchId));
          if (pruned.length !== radarErrorsRef.current.length) {
            radarErrorsRef.current = pruned;
            setRadarProgress((prev) => ({ ...prev, errors: pruned }));
          }
        }
        if (!silent) {
          pushToast({
            tone: 'info',
            message: 'No active Radar watches to scan. Enable or add a watch first.',
          });
        }
        return;
      }

      refreshLockRef.current = true;
      const currentWatchIds = new Set(snapshot.watches.map((w) => w.id));
      const targetIdSet = new Set(targets.map((w) => w.id));
      const preservedErrors =
        requestedSet !== null
          ? radarErrorsRef.current.filter(
              (e) => currentWatchIds.has(e.watchId) && !targetIdSet.has(e.watchId),
            )
          : [];

      const runErrors: RadarRefreshProgress['errors'] = [];
      const fetchedByWatch = new Map<string, RadarEntry[]>();

      radarErrorsRef.current = [...preservedErrors];
      setRadarProgress({
        running: true,
        currentWatchName: targets[0].name,
        completed: 0,
        total: targets.length,
        errors: [...preservedErrors],
      });

      try {
        for (let i = 0; i < targets.length; i++) {
          const watch = targets[i];
          setRadarProgress({
            running: true,
            currentWatchName: watch.name,
            completed: i,
            total: targets.length,
            errors: [...preservedErrors, ...runErrors],
          });

          const startedAt = Date.now();
          try {
            const entries = await fetchWatchEntries(watch);
            fetchedByWatch.set(watch.id, entries);
          } catch (err) {
            runErrors.push({
              watchId: watch.id,
              watchName: watch.name,
              message: err instanceof Error ? err.message : 'Scan failed',
            });
          }

          if (i < targets.length - 1) {
            const elapsed = Date.now() - startedAt;
            await sleep(elapsed > 250 ? 650 : 150);
          }
        }

        const nowIso = new Date().toISOString();

        if (fetchedByWatch.size > 0) {
          setWorkspace((prev) => {
            const entryMap = new Map<string, RadarEntry>();
            const previouslyPresentKeys = new Set<string>();
            const succeededWatchIds = new Set(fetchedByWatch.keys());
            const prevWatchById = new Map(prev.watches.map((w) => [w.id, w]));
            const establishingWatchIds = new Set<string>();
            for (const watchId of succeededWatchIds) {
              const prevWatch = prevWatchById.get(watchId);
              const establishingBaseline = !prevWatch?.baselineEstablished;
              if (establishingBaseline) {
                establishingWatchIds.add(watchId);
              }
            }

            // Seed map with existing entries keyed by canonical arXiv ID, only clearing
            // watch IDs that actually refreshed so failed watch scans never wipe existing entries.
            for (const existing of prev.radarEntries) {
              const key =
                normalizeArxivId(existing.arxivId) || existing.arxivId.trim().toLowerCase();
              if (!key) continue;
              previouslyPresentKeys.add(key);
              const remainingWatchIds = existing.matchedWatchIds.filter(
                (id) => !succeededWatchIds.has(id),
              );
              const prevSeeded = entryMap.get(key);
              if (prevSeeded) {
                const mergedBaseline =
                  prevSeeded.isBaseline === false || existing.isBaseline === false
                    ? false
                    : prevSeeded.isBaseline === true && existing.isBaseline === true
                      ? true
                      : undefined;
                entryMap.set(key, {
                  ...prevSeeded,
                  matchedWatchIds: Array.from(
                    new Set([...prevSeeded.matchedWatchIds, ...remainingWatchIds]),
                  ),
                  firstSeenAt:
                    prevSeeded.firstSeenAt <= existing.firstSeenAt
                      ? prevSeeded.firstSeenAt
                      : existing.firstSeenAt,
                  ...(mergedBaseline !== undefined ? { isBaseline: mergedBaseline } : {}),
                });
              } else {
                entryMap.set(key, {
                  ...existing,
                  matchedWatchIds: remainingWatchIds,
                });
              }
            }

            // Merge fresh entries with canonical deduplication and baseline tracking
            for (const [watchId, entries] of fetchedByWatch.entries()) {
              const watchEstablishingBaseline = establishingWatchIds.has(watchId);
              for (const entry of entries) {
                const key = normalizeArxivId(entry.arxivId) || entry.arxivId.trim().toLowerCase();
                if (!key) continue;
                const prevEntry = entryMap.get(key);
                if (prevEntry) {
                  const unionWatches = Array.from(
                    new Set([...prevEntry.matchedWatchIds, watchId]),
                  );
                  const nextIsBaseline = previouslyPresentKeys.has(key)
                    ? prevEntry.isBaseline
                    : Boolean(prevEntry.isBaseline) && watchEstablishingBaseline;
                  entryMap.set(key, {
                    ...entry,
                    matchedWatchIds: unionWatches,
                    firstSeenAt: prevEntry.firstSeenAt,
                    ...(nextIsBaseline !== undefined ? { isBaseline: nextIsBaseline } : {}),
                  });
                } else {
                  entryMap.set(key, {
                    ...entry,
                    matchedWatchIds: [watchId],
                    isBaseline: watchEstablishingBaseline,
                  });
                }
              }
            }

            // Drop stale entries with no matched watch left
            const mergedEntries = Array.from(entryMap.values())
              .filter((e) => e.matchedWatchIds.length > 0)
              .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate))
              .slice(0, 180);

            const updatedWatches = prev.watches.map((w) => {
              const scanned = fetchedByWatch.get(w.id);
              if (!scanned) return w;
              return {
                ...w,
                baselineEstablished: true,
                lastCheckedAt: nowIso,
                lastCount: scanned.length,
              };
            });

            return {
              ...prev,
              watches: updatedWatches,
              radarEntries: mergedEntries,
              settings: {
                ...prev.settings,
                lastRadarRefreshAt: nowIso,
              },
            };
          });
        }

        const totalFound = Array.from(fetchedByWatch.values()).reduce(
          (acc, list) => acc + list.length,
          0,
        );
        if (!silent) {
          if (runErrors.length === 0) {
            pushToast({
              tone: 'success',
              message: `Radar synced ${targets.length} watch${targets.length === 1 ? '' : 'es'} (${totalFound} matching entries).`,
            });
          } else {
            pushToast({
              tone: 'error',
              message: `Radar finished with ${runErrors.length} watch error${runErrors.length === 1 ? '' : 's'}.`,
            });
          }
        }
      } finally {
        refreshLockRef.current = false;
        const latestWatchIds = new Set(workspaceRef.current.watches.map((w) => w.id));
        const finalErrors = [...preservedErrors, ...runErrors].filter((e) =>
          latestWatchIds.has(e.watchId),
        );
        radarErrorsRef.current = finalErrors;
        setRadarProgress({
          running: false,
          currentWatchName: '',
          completed: targets.length,
          total: targets.length,
          errors: finalErrors,
        });
      }
    },
    [pushToast],
  );

  // Deferred auto-refresh invoked when Radar tab is opened
  const ensureRadarLoaded = useCallback(() => {
    if (!hydrated || autoRefreshRanRef.current) return;
    const { settings, watches, radarEntries } = workspaceRef.current;
    if (!settings.radarSetupCompleted || watches.length === 0) return;

    autoRefreshRanRef.current = true;

    const { autoRefreshHours, lastRadarRefreshAt } = settings;
    if (autoRefreshHours <= 0) return;

    const needsInitialScan = radarEntries.length === 0;
    const isStale =
      !lastRadarRefreshAt ||
      Date.now() - new Date(lastRadarRefreshAt).getTime() > autoRefreshHours * 3600_000;

    if (needsInitialScan || isStale) {
      void refreshRadar(undefined, true);
    }
  }, [hydrated, refreshRadar]);

  const completeRadarSetup = useCallback(
    (
      selectedWatches: Array<Omit<RadarWatch, 'id'> & { id?: string }>,
      options?: { scanNow?: boolean },
    ) => {
      const createdWatches: RadarWatch[] = selectedWatches.map((watchInput) => ({
        ...watchInput,
        id: watchInput.id ?? makeId('watch'),
        name: watchInput.name.trim() || 'Untitled Watch',
        categories: Array.from(new Set(watchInput.categories)),
        authors: Array.from(new Set(watchInput.authors.map((a) => a.trim()).filter(Boolean))),
        baselineEstablished: false,
      }));
      const createdIds = createdWatches.map((w) => w.id);

      const mergeSelectedWatches = (existing: RadarWatch[]): RadarWatch[] => {
        const byId = new Map(existing.map((w) => [w.id, w]));
        for (const watch of createdWatches) {
          byId.set(watch.id, watch);
        }
        return Array.from(byId.values());
      };

      workspaceRef.current = {
        ...workspaceRef.current,
        watches: mergeSelectedWatches(workspaceRef.current.watches),
        settings: {
          ...workspaceRef.current.settings,
          radarSetupCompleted: true,
        },
      };

      setWorkspace((prev) => ({
        ...prev,
        watches: mergeSelectedWatches(prev.watches),
        settings: {
          ...prev.settings,
          radarSetupCompleted: true,
        },
      }));

      if (options?.scanNow && createdIds.length > 0) {
        void refreshRadar(createdIds);
      }
      return createdWatches;
    },
    [refreshRadar],
  );

  const skipRadarSetup = useCallback(() => {
    workspaceRef.current = {
      ...workspaceRef.current,
      settings: {
        ...workspaceRef.current.settings,
        radarSetupCompleted: true,
      },
    };
    setWorkspace((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        radarSetupCompleted: true,
      },
    }));
  }, []);

  const retryFailedWatches = useCallback(() => {
    const failedIds = radarErrorsRef.current.map((e) => e.watchId);
    if (failedIds.length === 0) return;
    void refreshRadar(failedIds);
  }, [refreshRadar]);

  const findDuplicatePaper = useCallback(
    (candidate: { arxivId?: string; doi?: string; title?: string }): Paper | undefined => {
      const arxivClean = candidate.arxivId?.toLowerCase().trim();
      const doiClean = candidate.doi?.toLowerCase().trim();
      const titleClean = candidate.title?.toLowerCase().replace(/\s+/g, ' ').trim();

      return workspaceRef.current.papers.find((p) => {
        if (arxivClean && p.arxivId?.toLowerCase().trim() === arxivClean) return true;
        if (doiClean && p.doi?.toLowerCase().trim() === doiClean) return true;
        if (titleClean && p.title.toLowerCase().replace(/\s+/g, ' ').trim() === titleClean) {
          return true;
        }
        return false;
      });
    },
    [],
  );

  const addPaper = useCallback(
    (
      draft: Omit<FetchedPaperDraft, 'sourceLabel'> & Partial<Pick<FetchedPaperDraft, 'sourceLabel'>>,
      options: AddPaperOptions = {},
    ): { paper: Paper; duplicate: boolean } => {
      const existing = findDuplicatePaper(draft);
      if (existing) {
        return { paper: existing, duplicate: true };
      }

      const nowIso = new Date().toISOString();
      const baseKey = generateBibtexKey(draft.authors, draft.year, draft.title);
      const uniqueKey = ensureUniqueBibtexKey(baseKey, workspaceRef.current.papers);

      const createdPaper: Paper = {
        id: makeId('paper'),
        title: draft.title.trim(),
        authors: draft.authors.filter(Boolean),
        abstract: draft.abstract.trim(),
        publishedDate: draft.publishedDate || `${draft.year}-01-01`,
        year: draft.year || new Date().getFullYear(),
        venue: draft.venue.trim(),
        primaryCategory: draft.primaryCategory,
        categories: draft.categories ?? [],
        arxivId: draft.arxivId?.trim() || undefined,
        doi: draft.doi?.trim() || undefined,
        url: draft.url.trim(),
        pdfUrl: draft.pdfUrl?.trim() || undefined,
        status: options.status ?? 'to_read',
        priority: options.priority ?? 'medium',
        rating: 0,
        tags: Array.from(
          new Set((options.tags ?? []).map(normalizeTag).filter(Boolean)),
        ),
        collectionIds: options.collectionIds ?? [],
        summary: options.summary ?? '',
        takeaways: options.takeaways ?? [],
        notes: options.notes ?? '',
        bibtexKey: uniqueKey,
        referenceDois: draft.referenceDois,
        sourceWatchIds: options.sourceWatchIds,
        addedAt: nowIso,
        updatedAt: nowIso,
      };

      workspaceRef.current = {
        ...workspaceRef.current,
        papers: [createdPaper, ...workspaceRef.current.papers],
      };

      setWorkspace((prev) => {
        if (prev.papers.some((p) => p.id === createdPaper.id)) return prev;
        return {
          ...prev,
          papers: [createdPaper, ...prev.papers],
        };
      });

      return { paper: createdPaper, duplicate: false };
    },
    [findDuplicatePaper],
  );

  const saveRadarEntryToLibrary = useCallback(
    (
      entry: RadarEntry,
      options: AddPaperOptions = {},
      onOpenPaper?: (paperId: string) => void,
    ): { paper: Paper; duplicate: boolean } => {
      const year = Number.parseInt(entry.publishedDate.slice(0, 4), 10) || new Date().getFullYear();
      const autoTags = [
        entry.primaryCategory.toLowerCase(),
        ...(options.tags ?? []),
      ];

      const result = addPaper(
        {
          title: entry.title,
          authors: entry.authors,
          abstract: entry.abstract,
          publishedDate: entry.publishedDate,
          year,
          venue: `arXiv (${entry.primaryCategory})`,
          primaryCategory: entry.primaryCategory,
          categories: entry.categories,
          arxivId: entry.arxivId,
          doi: entry.doi,
          url: entry.url,
          pdfUrl: entry.pdfUrl,
        },
        {
          ...options,
          tags: autoTags,
          sourceWatchIds: entry.matchedWatchIds,
        },
      );

      // Ensure dismissed flag is cleared if saving from dismissed view
      setWorkspace((prev) => ({
        ...prev,
        dismissedArxivIds: prev.dismissedArxivIds.filter((id) => id !== entry.arxivId),
      }));

      if (!result.duplicate) {
        syncCommunityAction(entry.arxivId, 'save', true);
      }

      pushToast({
        tone: result.duplicate ? 'info' : 'success',
        message: result.duplicate
          ? 'Already in your Library.'
          : `Saved "${entry.title.slice(0, 56)}${entry.title.length > 56 ? '...' : ''}" to Library.`,
        actionLabel: onOpenPaper ? 'Open' : undefined,
        onAction: onOpenPaper ? () => onOpenPaper(result.paper.id) : undefined,
      });

      return result;
    },
    [addPaper, pushToast, syncCommunityAction],
  );

  const enrichSavedPaperAuthors = useCallback((paperId: string, rawArxivId: string) => {
    const parsed = parseIdentifier(rawArxivId);
    if (parsed.kind !== 'arxiv') return;
    if (enrichingPaperIdsRef.current.has(paperId)) return;
    enrichingPaperIdsRef.current.add(paperId);

    void fetchArxivById(parsed.id)
      .then((draft) => {
        if (draft.authors.length === 0) return;
        setWorkspace((prev) => {
          const target = prev.papers.find((p) => p.id === paperId);
          if (!target || target.authors.length > 0) return prev;
          const nextBibtexKey = /^paper\d+/i.test(target.bibtexKey)
            ? ensureUniqueBibtexKey(
                generateBibtexKey(draft.authors, target.year, target.title),
                prev.papers,
                paperId,
              )
            : target.bibtexKey;
          return {
            ...prev,
            papers: prev.papers.map((p) =>
              p.id === paperId
                ? {
                    ...p,
                    authors: draft.authors,
                    primaryCategory: p.primaryCategory ?? draft.primaryCategory,
                    categories: p.categories.length > 0 ? p.categories : draft.categories,
                    bibtexKey: nextBibtexKey,
                    updatedAt: new Date().toISOString(),
                  }
                : p,
            ),
          };
        });
      })
      .catch(() => {
        // Non-fatal: keep paper with venue fallback if arXiv & DataCite are both unavailable
      });
  }, []);

  // Self-heal already-saved papers that were persisted with empty authors (e.g. rotated decks)
  useEffect(() => {
    if (!hydrated) return;
    const missing = workspaceRef.current.papers.filter(
      (p) => p.authors.length === 0 && Boolean(p.arxivId),
    );
    if (missing.length === 0) return;

    const localAuthorsById = new Map<string, string[]>();
    for (const item of trendingPapers) {
      if (item.authors.length > 0 && item.arxivId) {
        localAuthorsById.set(normalizeArxivId(item.arxivId), item.authors);
      }
    }
    for (const [key, deck] of Object.entries(curatedDecks)) {
      if (deck.authors && deck.authors.length > 0) {
        localAuthorsById.set(normalizeArxivId(deck.arxivId || key), deck.authors);
      }
    }

    const syncPatches = new Map<string, string[]>();
    const remoteQueue: Array<{ paperId: string; arxivId: string }> = [];

    for (const p of missing) {
      const arxivId = p.arxivId?.trim();
      if (!arxivId) continue;
      const localAuthors = localAuthorsById.get(normalizeArxivId(arxivId));
      if (localAuthors && localAuthors.length > 0) {
        syncPatches.set(p.id, localAuthors);
      } else if (parseIdentifier(arxivId).kind === 'arxiv' && remoteQueue.length < 5) {
        remoteQueue.push({ paperId: p.id, arxivId });
      }
    }

    if (syncPatches.size > 0) {
      setWorkspace((prev) => ({
        ...prev,
        papers: prev.papers.map((p) => {
          const patched = syncPatches.get(p.id);
          if (!patched || p.authors.length > 0) return p;
          const nextBibtexKey = /^paper\d+/i.test(p.bibtexKey)
            ? ensureUniqueBibtexKey(
                generateBibtexKey(patched, p.year, p.title),
                prev.papers,
                p.id,
              )
            : p.bibtexKey;
          return {
            ...p,
            authors: patched,
            bibtexKey: nextBibtexKey,
            updatedAt: new Date().toISOString(),
          };
        }),
      }));
    }

    for (const { paperId, arxivId } of remoteQueue) {
      enrichSavedPaperAuthors(paperId, arxivId);
    }
  }, [hydrated, trendingPapers, curatedDecks, enrichSavedPaperAuthors]);

  const saveTrendingPaperToLibrary = useCallback(
    (
      item: TrendingPaper,
      options: AddPaperOptions = {},
      onOpenPaper?: (paperId: string) => void,
      behavior: { silent?: boolean } = {},
    ): { paper: Paper; duplicate: boolean } => {
      const year = Number.parseInt(item.publishedDate.slice(0, 4), 10) || new Date().getFullYear();
      const autoTags = [
        item.topic.toLowerCase(),
        ...item.aiKeywords.slice(0, 3).map((k) => k.toLowerCase()),
        ...(options.tags ?? []),
      ];

      let takeaways: Takeaway[];
      if (item.deck) {
        const extracted: Takeaway[] = [];
        for (const slide of item.deck.slides) {
          if (slide.type === 'bullets') {
            for (const b of slide.bullets) {
              extracted.push({
                id: makeId('tk'),
                category: 'finding',
                text: `${b.lead}: ${b.text}`,
              });
            }
          } else if (slide.type === 'compare') {
            extracted.push({
              id: makeId('tk'),
              category: 'method',
              text: `${slide.after.label}: ${slide.after.text}`,
            });
          } else if (slide.type === 'catch') {
            for (const lim of slide.limitations) {
              extracted.push({
                id: makeId('tk'),
                category: 'limitation',
                text: `${lim.lead}: ${lim.text}`,
              });
            }
            const bestUsed = slide.bestUsedWhen?.trim();
            const why = slide.whyItMatters?.trim();
            if (bestUsed) {
              extracted.push({
                id: makeId('tk'),
                category: 'method',
                text: /^best used when\b/i.test(bestUsed) ? bestUsed : `Best used when: ${bestUsed}`,
              });
            } else if (why) {
              extracted.push({
                id: makeId('tk'),
                category: 'finding',
                text: `Why it matters: ${why}`,
              });
            }
          } else if (slide.type === 'outro') {
            for (const point of slide.points ?? []) {
              const text = point?.trim();
              if (text) {
                extracted.push({ id: makeId('tk'), category: 'finding', text });
              }
            }
          }
        }
        takeaways = extracted.length > 0
          ? extracted
          : item.bullets.map((b) => ({
              id: makeId('tk'),
              category: b.kind === 'what' ? 'method' : 'finding',
              text: `${b.label}: ${b.text}`,
            }));
      } else {
        takeaways = item.bullets.map((b) => ({
          id: makeId('tk'),
          category: b.kind === 'what' ? 'method' : 'finding',
          text: `${b.label}: ${b.text}`,
        }));
      }

      const isTech = isTechFeedItem(item);
      const resourceLines: string[] = [];
      if (item.githubRepo) {
        const codeLabel = /^https:\/\/github\.com\//i.test(item.githubRepo)
          ? 'GitHub repository'
          : 'Code / project page';
        resourceLines.push(`- ${codeLabel}: ${item.githubRepo}`);
      }
      if (isTech) {
        resourceLines.push(`- Article: ${item.url}`);
        if (item.discussionUrl) resourceLines.push(`- Discussion: ${item.discussionUrl}`);
      } else if (item.githubRepo) {
        resourceLines.push(`- arXiv PDF: ${item.pdfUrl}`);
      }
      const notes =
        resourceLines.length > 0
          ? `## Links & Resources\n\n${resourceLines.join('\n')}\n`
          : '';

      const resolvedAuthors =
        item.authors.length > 0
          ? item.authors
          : item.deck?.authors && item.deck.authors.length > 0
            ? item.deck.authors
            : isTech
              ? [item.sourceName || item.orgName || ''].filter(Boolean)
              : [];

      const result = addPaper(
        {
          title: item.title,
          authors: resolvedAuthors,
          abstract: item.abstract,
          publishedDate: item.publishedDate,
          year,
          venue: isTech
            ? item.sourceName || item.orgName || 'Tech'
            : item.orgName
              ? `arXiv · ${item.orgName}`
              : 'arXiv preprint',
          categories: item.aiKeywords.slice(0, 3),
          arxivId: item.arxivId,
          doi: isTech ? undefined : `10.48550/arXiv.${item.arxivId}`,
          url: item.url,
          pdfUrl: isTech ? undefined : item.pdfUrl,
        },
        {
          ...options,
          tags: autoTags,
          summary: options.summary ?? item.deck?.gist ?? item.aiSummary ?? item.bullets[0]?.text ?? '',
          takeaways: options.takeaways ?? takeaways,
          notes: options.notes ?? notes,
        },
      );

      if (!isTech && result.paper.authors.length === 0 && item.arxivId) {
        enrichSavedPaperAuthors(result.paper.id, item.arxivId);
      }

      if (!result.duplicate) {
        syncCommunityAction(item.arxivId, 'save', true);
      }
      if (behavior.silent) return result;

      pushToast({
        tone: result.duplicate ? 'info' : 'success',
        message: result.duplicate
          ? 'Already in your Library.'
          : `Saved "${item.title.slice(0, 54)}${item.title.length > 54 ? '...' : ''}" to Library.`,
        actionLabel: onOpenPaper ? 'Open' : undefined,
        onAction: onOpenPaper ? () => onOpenPaper(result.paper.id) : undefined,
      });

      return result;
    },
    [addPaper, enrichSavedPaperAuthors, pushToast, syncCommunityAction],
  );

  const toggleLikeArxiv = useCallback(
    (arxivId: string) => {
      const current = workspaceRef.current.likedArxivIds ?? [];
      const exists = current.includes(arxivId);
      const nextActive = !exists;
      const nextLiked = exists
        ? current.filter((id) => id !== arxivId)
        : [...current, arxivId];
      workspaceRef.current = {
        ...workspaceRef.current,
        likedArxivIds: nextLiked,
      };
      setWorkspace((prev) => {
        const prevLiked = prev.likedArxivIds ?? [];
        const currentlyExists = prevLiked.includes(arxivId);
        if (currentlyExists === nextActive) return prev;
        return {
          ...prev,
          likedArxivIds: nextActive
            ? Array.from(new Set([...prevLiked, arxivId]))
            : prevLiked.filter((id) => id !== arxivId),
        };
      });
      syncCommunityAction(arxivId, 'upvote', nextActive, arxivId);
    },
    [syncCommunityAction],
  );

  const unmuteArxiv = useCallback((arxivId: string) => {
    setWorkspace((prev) => {
      const current = prev.tasteProfile ?? createDefaultTasteProfile();
      return {
        ...prev,
        tasteProfile: {
          ...current,
          mutedArxivIds: current.mutedArxivIds.filter((id) => id !== arxivId),
        },
      };
    });
  }, []);

  /** Puts back an earlier taste profile, e.g. when a swipe is undone. */
  const restoreTasteProfile = useCallback((profile: TasteProfile) => {
    setWorkspace((prev) => ({ ...prev, tasteProfile: profile }));
  }, []);

  const recordTasteSignal = useCallback(
    (item: TrendingPaper, signal: TasteSignalKind) => {
      setWorkspace((prev) => {
        const current = prev.tasteProfile ?? createDefaultTasteProfile();
        return {
          ...prev,
          tasteProfile: applyTasteSignal(current, item, signal),
        };
      });

      if (signal === 'mute') {
        pushToast({
          tone: 'info',
          message: `Hidden "${item.title.slice(0, 44)}${item.title.length > 44 ? '…' : ''}" from For you.`,
          actionLabel: 'Undo',
          onAction: () => unmuteArxiv(item.arxivId),
        });
      }
    },
    [pushToast, unmuteArxiv],
  );

  const markFeedPaperSeen = useCallback((arxivId: string) => {
    setWorkspace((prev) => {
      const current = prev.tasteProfile ?? createDefaultTasteProfile();
      return {
        ...prev,
        tasteProfile: recordPapersSeen(current, [arxivId]),
      };
    });
  }, []);

  const setTastePreset = useCallback((preset: TastePreset) => {
    setWorkspace((prev) => {
      const current = prev.tasteProfile ?? createDefaultTasteProfile();
      return {
        ...prev,
        tasteProfile: {
          ...current,
          preset,
        },
      };
    });
  }, []);

  const toggleFollowTopic = useCallback(
    (topic: string) => {
      const cleanTopic = topic.trim();
      if (!cleanTopic) return;
      const prevFollowed = workspaceRef.current.followedTopics ?? [];
      const wasFollowing = prevFollowed.includes(cleanTopic);
      const nowFollowing = !wasFollowing;
      const nextFollowed = nowFollowing
        ? Array.from(new Set([...prevFollowed, cleanTopic]))
        : prevFollowed.filter((t) => t !== cleanTopic);

      workspaceRef.current = {
        ...workspaceRef.current,
        followedTopics: nextFollowed,
      };
      setWorkspace((prev) => {
        const current = prev.followedTopics ?? [];
        return {
          ...prev,
          followedTopics: nowFollowing
            ? Array.from(new Set([...current, cleanTopic]))
            : current.filter((t) => t !== cleanTopic),
        };
      });
      pushToast({
        tone: 'info',
        message: nowFollowing
          ? `Following ${cleanTopic} — boosted in For You.`
          : `Unfollowed ${cleanTopic}.`,
      });
    },
    [pushToast],
  );

  const updateReadingProgress = useCallback((progress: ReadingProgress) => {
    const postId = progress.postId.trim();
    if (!postId) return;
    const slideIndex = Number.isFinite(progress.slideIndex)
      ? Math.max(0, Math.floor(progress.slideIndex))
      : 0;
    const slideCount =
      typeof progress.slideCount === 'number' && Number.isFinite(progress.slideCount)
        ? Math.max(0, Math.floor(progress.slideCount))
        : undefined;
    const topic =
      typeof progress.topic === 'string' && progress.topic.trim().length > 0
        ? progress.topic.trim()
        : undefined;
    const nextProgress: ReadingProgress = {
      postId,
      title: progress.title,
      slideIndex,
      source: progress.source,
      updatedAt: progress.updatedAt || new Date().toISOString(),
      ...(topic ? { topic } : {}),
      ...(slideCount !== undefined ? { slideCount } : {}),
    };
    workspaceRef.current = {
      ...workspaceRef.current,
      readingProgress: nextProgress,
    };
    setWorkspace((prev) => ({
      ...prev,
      readingProgress: nextProgress,
    }));
  }, []);

  const clearReadingProgress = useCallback(() => {
    workspaceRef.current = {
      ...workspaceRef.current,
      readingProgress: null,
    };
    setWorkspace((prev) =>
      prev.readingProgress === null ? prev : { ...prev, readingProgress: null },
    );
  }, []);

  const resetTasteProfile = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      tasteProfile: createDefaultTasteProfile(),
    }));
    pushToast({ tone: 'info', message: 'Reset learned feed taste to default.' });
  }, [pushToast]);

  const dismissRadarEntry = useCallback(
    (arxivId: string) => {
      setWorkspace((prev) => ({
        ...prev,
        dismissedArxivIds: Array.from(new Set([...prev.dismissedArxivIds, arxivId])),
      }));
      pushToast({
        tone: 'info',
        message: `Dismissed arXiv:${arxivId} from digest.`,
        actionLabel: 'Undo',
        onAction: () => {
          setWorkspace((prev) => ({
            ...prev,
            dismissedArxivIds: prev.dismissedArxivIds.filter((id) => id !== arxivId),
          }));
        },
      });
    },
    [pushToast],
  );

  const undismissRadarEntry = useCallback((arxivId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      dismissedArxivIds: prev.dismissedArxivIds.filter((id) => id !== arxivId),
    }));
  }, []);

  const updatePaper = useCallback((paperId: string, patch: Partial<Paper>) => {
    setWorkspace((prev) => ({
      ...prev,
      papers: prev.papers.map((p) =>
        p.id === paperId
          ? {
              ...p,
              ...patch,
              updatedAt: new Date().toISOString(),
            }
          : p,
      ),
    }));
  }, []);

  const deletePaper = useCallback(
    (paperId: string, behavior: { silent?: boolean } = {}) => {
      const removed = workspaceRef.current.papers.find((p) => p.id === paperId);
      const removedLinks = workspaceRef.current.links.filter(
        (l) => l.fromPaperId === paperId || l.toPaperId === paperId,
      );
      if (!removed) return;

      setWorkspace((prev) => ({
        ...prev,
        papers: prev.papers.filter((p) => p.id !== paperId),
        links: prev.links.filter((l) => l.fromPaperId !== paperId && l.toPaperId !== paperId),
      }));

      if (removed.arxivId && !removed.isStarter) {
        syncCommunityAction(removed.arxivId, 'save', false);
      }
      if (behavior.silent) return;

      pushToast({
        tone: 'info',
        message: `Removed "${removed.title.slice(0, 48)}${removed.title.length > 48 ? '...' : ''}".`,
        actionLabel: 'Undo',
        onAction: () => {
          setWorkspace((prev) => ({
            ...prev,
            papers: [removed, ...prev.papers],
            links: [...prev.links, ...removedLinks],
          }));
          if (removed.arxivId && !removed.isStarter) {
            syncCommunityAction(removed.arxivId, 'save', true);
          }
        },
      });
    },
    [pushToast, syncCommunityAction],
  );

  const addTakeaway = useCallback(
    (paperId: string, text: string, category: TakeawayCategory) => {
      const clean = text.trim();
      if (!clean) return;
      const item: Takeaway = { id: makeId('tk'), text: clean, category };
      setWorkspace((prev) => ({
        ...prev,
        papers: prev.papers.map((p) =>
          p.id === paperId
            ? { ...p, takeaways: [...p.takeaways, item], updatedAt: new Date().toISOString() }
            : p,
        ),
      }));
    },
    [],
  );

  const updateTakeaway = useCallback(
    (paperId: string, takeawayId: string, patch: Partial<Takeaway>) => {
      setWorkspace((prev) => ({
        ...prev,
        papers: prev.papers.map((p) =>
          p.id === paperId
            ? {
                ...p,
                takeaways: p.takeaways.map((t) => (t.id === takeawayId ? { ...t, ...patch } : t)),
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      }));
    },
    [],
  );

  const deleteTakeaway = useCallback((paperId: string, takeawayId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      papers: prev.papers.map((p) =>
        p.id === paperId
          ? {
              ...p,
              takeaways: p.takeaways.filter((t) => t.id !== takeawayId),
              updatedAt: new Date().toISOString(),
            }
          : p,
      ),
    }));
  }, []);

  const createCollection = useCallback(
    (name: string, color = '#0E7985'): Collection | null => {
      const clean = name.trim();
      if (!clean) return null;
      const collection: Collection = {
        id: makeId('col'),
        name: clean,
        color,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({
        ...prev,
        collections: [...prev.collections, collection],
      }));
      pushToast({ tone: 'success', message: `Collection "${clean}" created.` });
      return collection;
    },
    [pushToast],
  );

  const renameCollection = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setWorkspace((prev) => ({
      ...prev,
      collections: prev.collections.map((c) => (c.id === id ? { ...c, name: clean } : c)),
    }));
  }, []);

  const deleteCollection = useCallback((id: string) => {
    setWorkspace((prev) => ({
      ...prev,
      collections: prev.collections.filter((c) => c.id !== id),
      papers: prev.papers.map((p) => ({
        ...p,
        collectionIds: p.collectionIds.filter((cid) => cid !== id),
      })),
    }));
  }, []);

  const addCitationLink = useCallback(
    (fromPaperId: string, toPaperId: string, relation: CitationRelation, note?: string): boolean => {
      if (!fromPaperId || !toPaperId || fromPaperId === toPaperId) return false;
      const duplicate = workspaceRef.current.links.some(
        (l) => l.fromPaperId === fromPaperId && l.toPaperId === toPaperId && l.relation === relation,
      );
      if (duplicate) {
        pushToast({ tone: 'info', message: 'That citation link already exists.' });
        return false;
      }
      const link: CitationLink = {
        id: makeId('link'),
        fromPaperId,
        toPaperId,
        relation,
        note: note?.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      setWorkspace((prev) => ({
        ...prev,
        links: [...prev.links, link],
      }));
      return true;
    },
    [pushToast],
  );

  const removeCitationLink = useCallback((linkId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      links: prev.links.filter((l) => l.id !== linkId),
    }));
  }, []);

  const saveWatch = useCallback(
    (watchInput: Omit<RadarWatch, 'id'> & { id?: string }): RadarWatch => {
      const existingWatch = watchInput.id
        ? workspaceRef.current.watches.find((w) => w.id === watchInput.id)
        : undefined;
      const watch: RadarWatch = {
        ...(existingWatch ?? {}),
        ...watchInput,
        id: watchInput.id ?? makeId('watch'),
        name: watchInput.name.trim() || 'Untitled Watch',
        categories: Array.from(new Set(watchInput.categories)),
        authors: Array.from(new Set(watchInput.authors.map((a) => a.trim()).filter(Boolean))),
        baselineEstablished:
          watchInput.baselineEstablished ?? existingWatch?.baselineEstablished ?? false,
      };

      const existsInRef = workspaceRef.current.watches.some((w) => w.id === watch.id);
      workspaceRef.current = {
        ...workspaceRef.current,
        watches: existsInRef
          ? workspaceRef.current.watches.map((w) => (w.id === watch.id ? watch : w))
          : [...workspaceRef.current.watches, watch],
      };

      setWorkspace((prev) => {
        const exists = prev.watches.some((w) => w.id === watch.id);
        return {
          ...prev,
          watches: exists
            ? prev.watches.map((w) => (w.id === watch.id ? watch : w))
            : [...prev.watches, watch],
        };
      });

      pushToast({ tone: 'success', message: `Saved watch "${watch.name}".` });
      return watch;
    },
    [pushToast],
  );

  const deleteWatch = useCallback((watchId: string) => {
    workspaceRef.current = {
      ...workspaceRef.current,
      watches: workspaceRef.current.watches.filter((w) => w.id !== watchId),
      radarEntries: workspaceRef.current.radarEntries
        .map((e) => ({
          ...e,
          matchedWatchIds: e.matchedWatchIds.filter((id) => id !== watchId),
        }))
        .filter((e) => e.matchedWatchIds.length > 0),
    };
    setWorkspace((prev) => ({
      ...prev,
      watches: prev.watches.filter((w) => w.id !== watchId),
      radarEntries: prev.radarEntries
        .map((e) => ({
          ...e,
          matchedWatchIds: e.matchedWatchIds.filter((id) => id !== watchId),
        }))
        .filter((e) => e.matchedWatchIds.length > 0),
    }));
    if (radarErrorsRef.current.some((e) => e.watchId === watchId)) {
      const nextErrors = radarErrorsRef.current.filter((e) => e.watchId !== watchId);
      radarErrorsRef.current = nextErrors;
      setRadarProgress((prev) => ({ ...prev, errors: nextErrors }));
    }
  }, []);

  const toggleWatch = useCallback((watchId: string) => {
    workspaceRef.current = {
      ...workspaceRef.current,
      watches: workspaceRef.current.watches.map((w) =>
        w.id === watchId ? { ...w, enabled: !w.enabled } : w,
      ),
    };
    setWorkspace((prev) => ({
      ...prev,
      watches: prev.watches.map((w) => (w.id === watchId ? { ...w, enabled: !w.enabled } : w)),
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setWorkspace((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const markDigestSeen = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        lastDigestSeenAt: new Date().toISOString(),
      },
    }));
  }, []);

  const removeStarterPapers = useCallback(() => {
    setWorkspace((prev) => {
      const starterIds = new Set(prev.papers.filter((p) => p.isStarter).map((p) => p.id));
      return {
        ...prev,
        papers: prev.papers.filter((p) => !p.isStarter),
        links: prev.links.filter(
          (l) => !starterIds.has(l.fromPaperId) && !starterIds.has(l.toPaperId),
        ),
      };
    });
    pushToast({ tone: 'info', message: 'Starter example papers removed.' });
  }, [pushToast]);

  const loadStarterPapers = useCallback(() => {
    const curPapers = workspaceRef.current.papers;
    const curIds = new Set(curPapers.map((p) => p.id));
    const curArxivs = new Set(
      curPapers.map((p) => p.arxivId?.toLowerCase().trim()).filter(Boolean),
    );
    const expectedNew = STARTER_PAPERS.filter(
      (p) => !curIds.has(p.id) && !(p.arxivId && curArxivs.has(p.arxivId.toLowerCase())),
    ).length;

    setWorkspace((prev) => {
      const existingIds = new Set(prev.papers.map((p) => p.id));
      const existingArxivs = new Set(
        prev.papers.map((p) => p.arxivId?.toLowerCase().trim()).filter(Boolean),
      );
      const samplesToAdd = STARTER_PAPERS.filter(
        (p) => !existingIds.has(p.id) && !(p.arxivId && existingArxivs.has(p.arxivId.toLowerCase())),
      ).map((p) => ({
        ...p,
        authors: [...p.authors],
        categories: [...p.categories],
        tags: [...p.tags],
        collectionIds: [...p.collectionIds],
        takeaways: p.takeaways.map((t) => ({ ...t })),
      }));

      const existingColIds = new Set(prev.collections.map((c) => c.id));
      const missingCols = DEFAULT_COLLECTIONS.filter((c) => !existingColIds.has(c.id)).map((c) => ({
        ...c,
      }));

      const nextPapers = [...prev.papers, ...samplesToAdd];
      const nextPaperIds = new Set(nextPapers.map((p) => p.id));
      const existingLinkIds = new Set(prev.links.map((l) => l.id));
      const linksToAdd = STARTER_LINKS.filter(
        (l) =>
          !existingLinkIds.has(l.id) &&
          nextPaperIds.has(l.fromPaperId) &&
          nextPaperIds.has(l.toPaperId),
      ).map((l) => ({ ...l }));

      return {
        ...prev,
        papers: nextPapers,
        collections: [...prev.collections, ...missingCols],
        links: [...prev.links, ...linksToAdd],
      };
    });

    pushToast({
      tone: expectedNew > 0 ? 'success' : 'info',
      message:
        expectedNew > 0
          ? `Loaded ${expectedNew} sample papers and citation links.`
          : 'Sample papers are already in your Library.',
    });
  }, [pushToast]);

  const restoreBackup = useCallback(
    (backup: WorkspaceBackup, mode: 'merge' | 'replace') => {
      const normalizedBackup = normalizeWorkspaceState(backup);
      if (mode === 'replace') {
        workspaceRef.current = normalizedBackup;
        setWorkspace(normalizedBackup);
        pushToast({
          tone: 'success',
          message: `Restored backup (${normalizedBackup.papers.length} papers, ${normalizedBackup.watches.length} watches).`,
        });
        return;
      }

      setWorkspace((prev) => {
        const paperIds = new Set(prev.papers.map((p) => p.id));
        const arxivIds = new Set(prev.papers.map((p) => p.arxivId).filter(Boolean));
        const newPapers = normalizedBackup.papers.filter(
          (p) => !paperIds.has(p.id) && !(p.arxivId && arxivIds.has(p.arxivId)),
        );

        const colIds = new Set(prev.collections.map((c) => c.id));
        const newCols = normalizedBackup.collections.filter((c) => !colIds.has(c.id));

        const watchIds = new Set(prev.watches.map((w) => w.id));
        const newWatches = normalizedBackup.watches.filter((w) => !watchIds.has(w.id));

        const linkIds = new Set(prev.links.map((l) => l.id));
        const newLinks = normalizedBackup.links.filter((l) => !linkIds.has(l.id));

        const mergedFollowedTopics = Array.from(
          new Set([
            ...(prev.followedTopics ?? []),
            ...(normalizedBackup.followedTopics ?? []),
          ]),
        );
        const mergedTasteProfile = mergeTasteProfiles(
          prev.tasteProfile,
          normalizedBackup.tasteProfile,
        );
        const mergedReadingProgress = mergeReadingProgress(
          prev.readingProgress ?? null,
          normalizedBackup.readingProgress ?? null,
        );

        const mergedSettings =
          !prev.settings.radarSetupCompleted &&
          (normalizedBackup.settings.radarSetupCompleted || newWatches.length > 0)
            ? { ...prev.settings, radarSetupCompleted: true }
            : prev.settings;

        return {
          ...prev,
          papers: [...newPapers, ...prev.papers],
          collections: [...prev.collections, ...newCols],
          watches: [...prev.watches, ...newWatches],
          links: [...prev.links, ...newLinks],
          dismissedArxivIds: Array.from(
            new Set([...prev.dismissedArxivIds, ...normalizedBackup.dismissedArxivIds]),
          ),
          likedArxivIds: Array.from(
            new Set([
              ...(prev.likedArxivIds ?? []),
              ...(normalizedBackup.likedArxivIds ?? []),
            ]),
          ),
          followedTopics: mergedFollowedTopics,
          tasteProfile: mergedTasteProfile,
          readingProgress: mergedReadingProgress,
          settings: mergedSettings,
        };
      });

      pushToast({ tone: 'success', message: 'Merged backup data into your current workspace.' });
    },
    [pushToast],
  );

  // Derived indexes
  const savedArxivSet = useMemo(
    () =>
      new Set(
        workspace.papers
          .map((p) => p.arxivId?.toLowerCase().trim())
          .filter((v): v is string => Boolean(v)),
      ),
    [workspace.papers],
  );

  const dismissedSet = useMemo(
    () => new Set(workspace.dismissedArxivIds),
    [workspace.dismissedArxivIds],
  );

  const likedSet = useMemo(
    () => new Set(workspace.likedArxivIds ?? []),
    [workspace.likedArxivIds],
  );

  const followedTopics = useMemo(
    () => workspace.followedTopics ?? [],
    [workspace.followedTopics],
  );

  const followedTopicsSet = useMemo(
    () => new Set(followedTopics),
    [followedTopics],
  );

  const unreadRadarCount = useMemo(() => {
    const dismissedCanon = new Set(
      workspace.dismissedArxivIds.map((id) => normalizeArxivId(id)).filter(Boolean),
    );
    const savedCanon = new Set(
      workspace.papers
        .map((p) => (p.arxivId ? normalizeArxivId(p.arxivId) : ''))
        .filter(Boolean),
    );
    const seenUnread = new Set<string>();
    for (const e of workspace.radarEntries) {
      const canon = normalizeArxivId(e.arxivId) || e.arxivId.trim().toLowerCase();
      if (!canon) continue;
      if (
        dismissedSet.has(e.arxivId) ||
        dismissedCanon.has(canon) ||
        savedArxivSet.has(e.arxivId.toLowerCase()) ||
        savedCanon.has(canon) ||
        e.isBaseline
      ) {
        continue;
      }
      seenUnread.add(canon);
    }
    return seenUnread.size;
  }, [
    workspace.radarEntries,
    workspace.dismissedArxivIds,
    workspace.papers,
    dismissedSet,
    savedArxivSet,
  ]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of workspace.papers) {
      for (const tag of p.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({ tag, count }));
  }, [workspace.papers]);

  const statusCounts = useMemo(() => {
    const counts: Record<ReadingStatus, number> = {
      to_read: 0,
      reading: 0,
      skimmed: 0,
      done: 0,
    };
    for (const p of workspace.papers) {
      counts[p.status]++;
    }
    return counts;
  }, [workspace.papers]);

  const addCustomFeedPaper = useCallback((draft: FetchedPaperDraft): TrendingPaper => {
    const card = fetchedDraftToTrendingPaper(draft);
    const key = card.arxivId.toLowerCase().trim();
    setCustomFeedPapers((prev) => {
      const next = [card, ...prev.filter((p) => p.arxivId.toLowerCase().trim() !== key)].slice(
        0,
        CUSTOM_FEED_LIMIT,
      );
      writeCustomFeedPapers(next);
      return next;
    });
    return card;
  }, []);

  const removeCustomFeedPaper = useCallback((arxivId: string) => {
    const key = arxivId.toLowerCase().trim();
    setCustomFeedPapers((prev) => {
      const next = prev.filter((p) => p.arxivId.toLowerCase().trim() !== key);
      writeCustomFeedPapers(next);
      return next;
    });
  }, []);

  const customArxivSet = useMemo(
    () => new Set(customFeedPapers.map((p) => p.arxivId.toLowerCase().trim())),
    [customFeedPapers],
  );

  const combinedTrendingPapers = useMemo(() => {
    if (customFeedPapers.length === 0) return trendingPapers;
    const trendingByKey = new Map(
      trendingPapers.map((p) => [p.arxivId.toLowerCase().trim(), p] as const),
    );
    const pinned: TrendingPaper[] = [];
    const pinnedKeys = new Set<string>();
    for (const custom of customFeedPapers) {
      const key = custom.arxivId.toLowerCase().trim();
      if (pinnedKeys.has(key)) continue;
      pinnedKeys.add(key);
      // If today's global feed already has an authored v2 deck for this paper, reuse that richer deck!
      const existing = trendingByKey.get(key);
      pinned.push(existing?.deck ? existing : custom);
    }
    const rest = trendingPapers.filter(
      (p) => !pinnedKeys.has(p.arxivId.toLowerCase().trim()),
    );
    return [...pinned, ...rest];
  }, [customFeedPapers, trendingPapers]);

  const tasteProfile = workspace.tasteProfile ?? createDefaultTasteProfile();

  return {
    workspace,
    tasteProfile,
    hydrated,
    trendingPapers: combinedTrendingPapers,
    curatedDecks,
    catalogEntries,
    feedGeneration,
    hasMoreArchive,
    loadingMoreArchive,
    loadMoreArchive,
    ensurePostsLoaded,
    customArxivSet,
    addCustomFeedPaper,
    removeCustomFeedPaper,
    trendingLoading,
    trendingError,
    refreshTrending,
    ensureRadarLoaded,
    completeRadarSetup,
    skipRadarSetup,
    retryFailedWatches,
    radarProgress,
    toasts,
    dismissToast,
    pushToast,
    refreshRadar,
    addPaper,
    saveRadarEntryToLibrary,
    saveTrendingPaperToLibrary,
    toggleLikeArxiv,
    recordTasteSignal,
    restoreTasteProfile,
    markFeedPaperSeen,
    setTastePreset,
    followedTopics,
    followedTopicsSet,
    toggleFollowTopic,
    readingProgress: workspace.readingProgress ?? null,
    updateReadingProgress,
    clearReadingProgress,
    resetTasteProfile,
    unmuteArxiv,
    dismissRadarEntry,
    undismissRadarEntry,
    updatePaper,
    deletePaper,
    addTakeaway,
    updateTakeaway,
    deleteTakeaway,
    createCollection,
    renameCollection,
    deleteCollection,
    addCitationLink,
    removeCitationLink,
    saveWatch,
    deleteWatch,
    toggleWatch,
    updateSettings,
    markDigestSeen,
    removeStarterPapers,
    loadStarterPapers,
    restoreBackup,
    findDuplicatePaper,
    savedArxivSet,
    dismissedSet,
    likedSet,
    communityCounts,
    communityVotesEnabled,
    unreadRadarCount,
    allTags,
    statusCounts,
  };
}

export type TrackerStore = ReturnType<typeof useTrackerStore>;
