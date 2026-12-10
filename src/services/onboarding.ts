/**
 * First-run hints: which gestures this person has already learned.
 *
 * One versioned record replaces scattered per-hint flags. A hint counts as learned once
 * the person performs the gesture it teaches (or waves it away), and it never shows again.
 */

import { loadFeedViewMode, hasSavedFeedViewMode, loadSlideNavHintSeen } from './swipeDeck';

/** Every hint, in priority order: when two are ready at once, the earlier one shows first. */
export const HINT_IDS = ['cards-slide-swipe', 'cards-next-paper'] as const;

export type HintId = (typeof HINT_IDS)[number];

export type LearnedHints = Partial<Record<HintId, number>>;

export interface OnboardingRecord {
  /** When each hint was learned (ms since epoch). */
  learned: LearnedHints;
}

const ONBOARDING_KEY = 'quanta.onboarding.v1';

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isHintId(value: string): value is HintId {
  return (HINT_IDS as readonly string[]).includes(value);
}

function parseRecord(raw: string): OnboardingRecord | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const learnedRaw = (parsed as { learned?: unknown }).learned;
    const learned: LearnedHints = {};
    if (learnedRaw && typeof learnedRaw === 'object') {
      for (const [id, at] of Object.entries(learnedRaw as Record<string, unknown>)) {
        if (isHintId(id) && typeof at === 'number' && Number.isFinite(at)) learned[id] = at;
      }
    }
    return { learned };
  } catch {
    return null;
  }
}

/**
 * People who used the app before these hints existed already know some gestures.
 * Credit them from the older flags so they are not taught what they already do.
 */
function migrateLegacyState(now: number): OnboardingRecord {
  const learned: LearnedHints = {};
  // Set the first time someone moved past slide 1 of any card, in any view.
  if (loadSlideNavHintSeen()) learned['cards-slide-swipe'] = now;
  // A saved Cards layout means they have been flicking between full-screen cards.
  if (hasSavedFeedViewMode() && loadFeedViewMode() === 'snap') learned['cards-next-paper'] = now;
  return { learned };
}

function writeRecord(record: OnboardingRecord): void {
  try {
    safeStorage()?.setItem(ONBOARDING_KEY, JSON.stringify(record));
  } catch {
    /* storage full or blocked: hints may repeat next visit, nothing worse */
  }
}

/**
 * Read the record, creating it on the very first visit. Creation happens before any
 * first-run UI writes its own keys, so the legacy check sees only pre-existing state.
 */
export function loadOnboarding(now = Date.now()): OnboardingRecord {
  const raw = safeStorage()?.getItem(ONBOARDING_KEY);
  const existing = raw ? parseRecord(raw) : null;
  if (existing) return existing;
  const created = migrateLegacyState(now);
  writeRecord(created);
  return created;
}

export function markHintLearned(id: HintId, now = Date.now()): OnboardingRecord {
  const record = loadOnboarding(now);
  if (record.learned[id]) return record;
  const next: OnboardingRecord = { learned: { ...record.learned, [id]: now } };
  writeRecord(next);
  return next;
}

/** Forget every learned hint so all of them show again. */
export function resetOnboarding(): OnboardingRecord {
  const fresh: OnboardingRecord = { learned: {} };
  writeRecord(fresh);
  return fresh;
}
