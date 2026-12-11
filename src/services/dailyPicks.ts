import type { TrendingPaper } from '../types/paper';
import { extractPaperBriefing, type PaperBriefing } from './deckBuilder';
import { parseStrictPublishedMs } from './feedPulse';
import { isTechFeedItem } from './techFeedApi';

export const DAILY_PICKS_STORAGE_KEY = 'quanta.daily_picks.v1';
export const DAILY_PICKS_ENABLED_KEY = 'quanta.daily_picks_enabled.v1';

const MAX_DAILY_PICKS = 3;
const MAX_PAPER_AGE_MS = 7 * 86_400_000;

export interface DailySelectionState {
  dateKey: string;
  pickIds: string[];
  completedIds: string[];
  dismissedDateKey?: string;
  lastVisitIds: string[];
}

export interface DailyPick {
  item: TrendingPaper;
  readTime: string;
  reason: string;
  completed: boolean;
  isNewSinceLastVisit: boolean;
}

export interface SelectDailyPicksParams {
  items: TrendingPaper[];
  briefingsById: Map<string, PaperBriefing>;
  followedTopics?: string[];
  mutedArxivIds?: string[];
  savedArxivSet?: Set<string>;
  previousState?: DailySelectionState | null;
  nowMs?: number;
}

export interface DailyPicksResult {
  dateKey: string;
  picks: DailyPick[];
  state: DailySelectionState;
  isDismissed: boolean;
}

function canonicalizePaperId(raw: string): string {
  return raw.trim().toLowerCase().replace(/^arxiv:/, '').replace(/v\d+$/, '');
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getLocalDateKey(nowMs = Date.now()): string {
  const dt = new Date(nowMs);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDailyPicksEnabled(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.location?.search === 'string') {
      const param = new URLSearchParams(window.location.search).get('dailyPicks')?.trim();
      if (param === '0' || param === 'false') return false;
      if (param === '1' || param === 'true') return true;
    }
  } catch {
    // ignore location access errors
  }

  try {
    const stored = safeStorage()?.getItem(DAILY_PICKS_ENABLED_KEY)?.trim().toLowerCase();
    if (stored === '0' || stored === 'false') return false;
    if (stored === '1' || stored === 'true') return true;
  } catch {
    // ignore storage access errors
  }

  return true;
}

export function setDailyPicksEnabled(enabled: boolean): void {
  try {
    safeStorage()?.setItem(DAILY_PICKS_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of raw) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function loadDailyPicksState(): DailySelectionState | null {
  try {
    const raw = safeStorage()?.getItem(DAILY_PICKS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.dateKey !== 'string' || !obj.dateKey.trim()) return null;

    return {
      dateKey: obj.dateKey.trim(),
      pickIds: normalizeStringArray(obj.pickIds),
      completedIds: normalizeStringArray(obj.completedIds),
      dismissedDateKey:
        typeof obj.dismissedDateKey === 'string' && obj.dismissedDateKey.trim()
          ? obj.dismissedDateKey.trim()
          : undefined,
      lastVisitIds: normalizeStringArray(obj.lastVisitIds),
    };
  } catch {
    return null;
  }
}

export function saveDailyPicksState(state: DailySelectionState): void {
  try {
    safeStorage()?.setItem(DAILY_PICKS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function markDailyPickCompleted(
  state: DailySelectionState,
  arxivId: string,
  nowMs = Date.now(),
): DailySelectionState {
  const trimmed = arxivId.trim();
  const canon = canonicalizePaperId(trimmed);
  if (!canon) return state;

  const dateKey = state.dateKey || getLocalDateKey(nowMs);
  const alreadyCompleted = state.completedIds.some((id) => canonicalizePaperId(id) === canon);
  if (alreadyCompleted && state.dateKey === dateKey) {
    return state;
  }

  return {
    ...state,
    dateKey,
    completedIds: alreadyCompleted ? state.completedIds : [...state.completedIds, trimmed],
  };
}

export function dismissDailyPicksForDay(
  state: DailySelectionState,
  dateKey: string,
): DailySelectionState {
  return {
    ...state,
    dismissedDateKey: dateKey,
  };
}

interface CandidatePick {
  item: TrendingPaper;
  canonId: string;
  readTime: string;
  isFollowed: boolean;
  isCurated: boolean;
  hasResultsTable: boolean;
  hasMetric: boolean;
  hasCode: boolean;
  hasVisuals: boolean;
  isSaved: boolean;
  publishedMs: number;
  ageDays: number;
  score: number;
}

function buildDailyPickReason(c: CandidatePick): string {
  const lead = c.isFollowed
    ? `Following ${c.item.topic}`
    : c.isCurated && c.ageDays <= 2
      ? 'Fresh curated brief'
      : c.isCurated
        ? 'Curated brief'
        : c.ageDays <= 1.5
          ? 'Fresh arXiv paper'
          : `Recent in ${c.item.topic}`;

  const evidenceParts: string[] = [];
  if (c.hasResultsTable) {
    evidenceParts.push('measured benchmarks');
  } else if (c.hasMetric) {
    evidenceParts.push('quantitative results');
  }
  if (c.hasCode) {
    evidenceParts.push(c.isFollowed ? 'open code' : 'open implementation');
  } else if (evidenceParts.length === 0 && c.hasVisuals) {
    evidenceParts.push('visual figures');
  }

  if (evidenceParts.length > 0) {
    return `${lead} · ${evidenceParts.join(' + ')}`;
  }
  if (c.item.upvotes >= 15) {
    return `${lead} · ${c.item.upvotes} HF upvotes`;
  }
  return `${lead} · ${c.readTime} read`;
}

export function selectDailyPicks({
  items,
  briefingsById,
  followedTopics = [],
  mutedArxivIds = [],
  savedArxivSet = new Set<string>(),
  previousState = null,
  nowMs = Date.now(),
}: SelectDailyPicksParams): DailyPicksResult {
  const todayKey = getLocalDateKey(nowMs);
  const sameDay = previousState?.dateKey === todayKey;
  const isDismissed = Boolean(
    previousState?.dismissedDateKey && previousState.dismissedDateKey === todayKey,
  );

  const followedSet = new Set(
    (followedTopics ?? []).map((topic) => topic.trim()).filter(Boolean),
  );
  const mutedCanonSet = new Set(
    (mutedArxivIds ?? []).map((id) => canonicalizePaperId(id)).filter(Boolean),
  );
  const savedCanonSet = new Set(
    Array.from(savedArxivSet ?? [])
      .map((id) => canonicalizePaperId(id))
      .filter(Boolean),
  );

  const eligibleByCanon = new Map<string, CandidatePick>();
  const eligible: CandidatePick[] = [];

  for (const item of items) {
    if (isTechFeedItem(item)) continue;

    const canonId = canonicalizePaperId(item.arxivId);
    if (!canonId || mutedCanonSet.has(canonId) || eligibleByCanon.has(canonId)) {
      continue;
    }

    const pubMs = parseStrictPublishedMs(item.publishedDate);
    if (pubMs === null) continue;

    const ageMs = nowMs - pubMs;
    if (ageMs < 0 || ageMs > MAX_PAPER_AGE_MS) continue;

    const briefing = briefingsById.get(item.arxivId) ?? extractPaperBriefing(item);
    const ageDays = ageMs / 86_400_000;
    const isFollowed = followedSet.has(item.topic);
    const isCurated = Boolean(briefing.isCurated ?? item.deck);
    const hasResultsTable = Boolean(
      briefing.results || item.deck?.slides.some((s) => s.type === 'results'),
    );
    const hasMetric = Boolean(briefing.metric);
    const hasCode = Boolean(item.githubRepo);
    const hasVisuals = briefing.visuals.length > 0 || item.mediaUrls.length > 0;
    const isSaved =
      savedCanonSet.has(canonId) || savedArxivSet.has(item.arxivId.toLowerCase().trim());

    const followedBoost = isFollowed ? 30 : 0;
    const evidenceScore =
      (isCurated ? 12 : 0) +
      (hasResultsTable ? 8 : hasMetric ? 4 : 0) +
      (hasCode ? 7 : 0) +
      (hasVisuals ? 3 : 0);
    const recencyScore = 16 * Math.exp(-ageDays / 2.5);
    const popularityScore = Math.min(8, Math.log1p(Math.max(0, item.upvotes)) * 1.8);
    const savedPenalty = isSaved ? -20 : 0;

    const candidate: CandidatePick = {
      item,
      canonId,
      readTime: briefing.readTime,
      isFollowed,
      isCurated,
      hasResultsTable,
      hasMetric,
      hasCode,
      hasVisuals,
      isSaved,
      publishedMs: pubMs,
      ageDays,
      score: followedBoost + evidenceScore + recencyScore + popularityScore + savedPenalty,
    };

    eligibleByCanon.set(canonId, candidate);
    eligible.push(candidate);
  }

  const completedIds = sameDay ? [...(previousState?.completedIds ?? [])] : [];
  const completedCanonSet = new Set(completedIds.map(canonicalizePaperId));
  const prevVisitCanonSet = new Set(
    (previousState?.lastVisitIds ?? []).map(canonicalizePaperId).filter(Boolean),
  );

  if (eligible.length === 0) {
    return {
      dateKey: todayKey,
      picks: [],
      isDismissed,
      state: {
        dateKey: todayKey,
        pickIds: [],
        completedIds,
        ...(isDismissed ? { dismissedDateKey: todayKey } : {}),
        lastVisitIds: sameDay ? [...(previousState?.lastVisitIds ?? [])] : [],
      },
    };
  }

  let chosen: CandidatePick[] = [];

  if (sameDay && Array.isArray(previousState?.pickIds) && previousState.pickIds.length > 0) {
    const kept: CandidatePick[] = [];
    const keptCanons = new Set<string>();
    for (const prevId of previousState.pickIds) {
      const canon = canonicalizePaperId(prevId);
      const match = eligibleByCanon.get(canon);
      if (match && !keptCanons.has(canon)) {
        keptCanons.add(canon);
        kept.push(match);
      }
    }
    if (kept.length > 0) {
      chosen = kept.slice(0, MAX_DAILY_PICKS);
    }
  }

  if (chosen.length === 0) {
    const pool = [...eligible].sort(
      (a, b) =>
        b.score - a.score ||
        b.publishedMs - a.publishedMs ||
        b.item.upvotes - a.item.upvotes ||
        a.item.arxivId.localeCompare(b.item.arxivId),
    );

    const topicCounts = new Map<string, number>();
    const remaining = [...pool];
    while (remaining.length > 0 && chosen.length < MAX_DAILY_PICKS) {
      let bestIdx = 0;
      let bestEffectiveScore = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const repeats = topicCounts.get(cand.item.topic) ?? 0;
        const effectiveScore = cand.score - repeats * 14;
        if (effectiveScore > bestEffectiveScore) {
          bestEffectiveScore = effectiveScore;
          bestIdx = i;
        }
      }
      const [picked] = remaining.splice(bestIdx, 1);
      chosen.push(picked);
      topicCounts.set(picked.item.topic, (topicCounts.get(picked.item.topic) ?? 0) + 1);
    }
  }

  const pickIds = chosen.map((c) => c.item.arxivId);
  const lastVisitIds = Array.from(
    new Set([...(sameDay ? previousState?.lastVisitIds ?? [] : []), ...pickIds]),
  );

  const picks: DailyPick[] = isDismissed
    ? []
    : chosen.map((c) => ({
        item: c.item,
        readTime: c.readTime,
        reason: buildDailyPickReason(c),
        completed: completedCanonSet.has(c.canonId),
        isNewSinceLastVisit: !prevVisitCanonSet.has(c.canonId),
      }));

  return {
    dateKey: todayKey,
    picks,
    isDismissed,
    state: {
      dateKey: todayKey,
      pickIds,
      completedIds,
      ...(isDismissed ? { dismissedDateKey: todayKey } : {}),
      lastVisitIds,
    },
  };
}
