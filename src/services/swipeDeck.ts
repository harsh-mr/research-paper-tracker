/**
 * Swipe triage helpers: the Tinder-style half of the Feed.
 *
 * Swipe decisions are strong, explicit taste signals. They are applied to the same
 * on-device taste profile that ranks the scroll feed, so triaging a stack re-ranks
 * "For you" without any server round trip.
 */

import type { TasteProfile } from '../types/paper';

export type SwipeDecisionKind = 'save' | 'must_read' | 'pass';

export interface SwipeDecision {
  arxivId: string;
  kind: SwipeDecisionKind;
  /** Library paper created by this decision (only when it was not already saved). */
  createdPaperId?: string;
  /** Taste profile just before this decision, so Undo can take the signal back too. */
  tasteBefore?: TasteProfile;
  at: number;
}

export type FeedViewMode = 'scroll' | 'swipe' | 'snap';

const VIEW_MODE_KEY = 'quanta.feed.view.v2';
const PASSED_KEY = 'offprint.swipe.passed.v1';
const PASSED_MAX_ENTRIES = 600;
const PASSED_TTL_MS = 21 * 86_400_000;
const HINT_KEY = 'offprint.swipe.hint.v1';
const SLIDE_NAV_HINT_KEY = 'quanta.slide.nav.hint.v1';

/** How many cards stay pinned at the top of the stack when the ranking refreshes. */
export const SWIPE_PINNED_HEAD = 2;

/** Re-rank the remaining stack after this many swipe decisions in For you mode. */
export const SWIPE_RERANK_EVERY = 4;

/** Cards per batch: short enough to reach "Stack cleared" in a couple of minutes. */
export const SWIPE_BATCH_SIZE = 15;

/** Skip the "Re-ranked" note when this few cards are left: there is little to reorder. */
export const SWIPE_RERANK_NOTICE_MIN_LEFT = 3;

/**
 * Interactive descendants inside a swipe card that own their own clicks/taps.
 * Inline demo `<video>` slides have no native controls (mute is a separate `<button>`),
 * so only `<video controls>` opts out — tapping/dragging a demo clip still flips slides or swipes.
 */
export const SWIPE_IGNORE_TARGET_SELECTOR =
  'button, a, input, textarea, select, video[controls], [data-no-drag]';

/**
 * The part of the deck that belongs to the current batch.
 * `batchEnd` is the decision count at which the batch ends (15, 30, ...).
 */
export function sliceSwipeBatch<T>(deck: T[], decidedCount: number, batchEnd: number): T[] {
  return deck.slice(0, Math.max(0, batchEnd - decidedCount));
}

export interface BuildSwipeDeckInput {
  /** Feed order, already filtered by mode / topic / search / mutes. */
  orderedIds: string[];
  /** Ids that must not appear (saved, passed, decided this session). */
  excluded: Set<string>;
  /** The previous deck head, kept in place so visible cards never jump. */
  pinnedHead?: string[];
  /** An id brought back by Undo: it goes straight to the top. */
  restoredId?: string | null;
}

export function buildSwipeDeck({
  orderedIds,
  excluded,
  pinnedHead = [],
  restoredId = null,
}: BuildSwipeDeckInput): string[] {
  const available = new Set(orderedIds.filter((id) => !excluded.has(id)));
  const deck: string[] = [];
  const push = (id: string) => {
    if (available.has(id) && !deck.includes(id)) deck.push(id);
  };

  if (restoredId) push(restoredId);
  for (const id of pinnedHead.slice(0, SWIPE_PINNED_HEAD)) push(id);
  for (const id of orderedIds) push(id);
  return deck;
}

export interface SwipeGesture {
  dx: number;
  dy: number;
  /** Release velocity in px/ms (positive = right / down). */
  vx: number;
  vy: number;
  /** Card width, used to scale the distance threshold on small screens. */
  width: number;
}

/**
 * Map a released drag to a decision, or null to spring the card back.
 * Only horizontal drags decide: vertical movement belongs to page scroll, and
 * Must read is a button (or the up arrow key), never a gesture.
 */
export function resolveSwipeIntent({
  dx,
  dy,
  vx,
  width,
}: SwipeGesture): SwipeDecisionKind | null {
  const threshold = Math.min(130, Math.max(70, width * 0.28));
  const flick = 0.55;

  if (Math.abs(dy) > Math.abs(dx) * 1.15) return null;

  if (dx > threshold || (vx > flick && dx > 48)) return 'save';
  if (dx < -threshold || (vx < -flick && dx < -48)) return 'pass';
  return null;
}

/** 0..1 strength of each intent while dragging, for the stamp overlays. */
export function swipeIntentStrength(
  dx: number,
  dy: number,
  width: number,
): Record<SwipeDecisionKind, number> {
  const threshold = Math.min(130, Math.max(70, width * 0.28));
  const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
  const vertical = Math.abs(dy) > Math.abs(dx) * 1.15;
  return {
    save: vertical ? 0 : clamp01(dx / threshold),
    pass: vertical ? 0 : clamp01(-dx / threshold),
    must_read: 0,
  };
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function hasSavedFeedViewMode(): boolean {
  const raw = safeStorage()?.getItem(VIEW_MODE_KEY);
  return raw === 'swipe' || raw === 'snap' || raw === 'scroll';
}

export function loadFeedViewMode(defaultMode: FeedViewMode = 'scroll'): FeedViewMode {
  const raw = safeStorage()?.getItem(VIEW_MODE_KEY);
  if (raw === 'swipe' || raw === 'snap' || raw === 'scroll') return raw;
  return defaultMode;
}

export function saveFeedViewMode(mode: FeedViewMode): void {
  try {
    safeStorage()?.setItem(VIEW_MODE_KEY, mode);
  } catch {
    /* storage full or blocked: the choice just won't persist */
  }
}

/** Passed ids with the time they were passed, minus expired entries. */
export function loadPassedIds(now = Date.now()): Record<string, number> {
  const raw = safeStorage()?.getItem(PASSED_KEY);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof at === 'number' && Number.isFinite(at) && now - at < PASSED_TTL_MS) {
        out[id] = at;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function prunePassedIds(passed: Record<string, number>): Record<string, number> {
  const entries = Object.entries(passed);
  if (entries.length <= PASSED_MAX_ENTRIES) return passed;
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, PASSED_MAX_ENTRIES));
}

export function savePassedIds(passed: Record<string, number>): void {
  try {
    safeStorage()?.setItem(PASSED_KEY, JSON.stringify(prunePassedIds(passed)));
  } catch {
    /* ignore */
  }
}

export function loadSwipeHintSeen(): boolean {
  return safeStorage()?.getItem(HINT_KEY) === '1';
}

export function saveSwipeHintSeen(): void {
  try {
    safeStorage()?.setItem(HINT_KEY, '1');
  } catch {
    /* ignore */
  }
}

export function loadSlideNavHintSeen(): boolean {
  return safeStorage()?.getItem(SLIDE_NAV_HINT_KEY) === '1';
}

export function saveSlideNavHintSeen(): void {
  try {
    safeStorage()?.setItem(SLIDE_NAV_HINT_KEY, '1');
  } catch {
    /* ignore */
  }
}
