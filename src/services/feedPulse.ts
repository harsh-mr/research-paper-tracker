import type { TrendingPaper } from '../types/paper';

export interface FeedPulseEntry {
  item: TrendingPaper;
  publishedMs: number;
  ageHours: number;
}

export interface FeedPulseOptions {
  nowMs?: number;
  windowHours?: number;
  limit?: number;
}

export interface FeedPulseResult {
  freshItems: FeedPulseEntry[];
  popularItems: FeedPulseEntry[];
  windowHours: number;
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i;

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

/**
 * Strictly parse `publishedDate` into UTC epoch milliseconds:
 * - Date-only `YYYY-MM-DD` -> UTC midnight (`${str}T00:00:00Z`)
 * - Full ISO timestamp -> `Date.parse(str)`
 * - Missing, empty, or invalid calendar/timestamp strings -> `null`
 */
export function parseStrictPublishedMs(publishedDate?: string | null): number | null {
  if (typeof publishedDate !== 'string') return null;
  const trimmed = publishedDate.trim();
  if (!trimmed) return null;

  const dateOnly = DATE_ONLY_RE.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  }

  const iso = ISO_TIMESTAMP_RE.exec(trimmed);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }

  return null;
}

export function selectFeedPulse(
  eligibleItems: TrendingPaper[],
  options: FeedPulseOptions = {},
): FeedPulseResult {
  const nowMs = options.nowMs ?? Date.now();
  const windowHours =
    typeof options.windowHours === 'number' && Number.isFinite(options.windowHours) && options.windowHours > 0
      ? options.windowHours
      : 24;
  const limit =
    typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.max(0, Math.floor(options.limit))
      : 5;

  const windowMs = windowHours * 3_600_000;
  const freshCandidates: FeedPulseEntry[] = [];
  const popularCandidates: FeedPulseEntry[] = [];

  for (const item of eligibleItems) {
    const publishedMs = parseStrictPublishedMs(item.publishedDate);
    if (publishedMs === null) continue;

    const ageMs = nowMs - publishedMs;
    if (ageMs < 0) continue; // Future timestamps excluded from both fresh and popular

    const entry: FeedPulseEntry = {
      item,
      publishedMs,
      ageHours: ageMs / 3_600_000,
    };

    if (ageMs <= windowMs) {
      freshCandidates.push(entry);
    } else {
      popularCandidates.push(entry);
    }
  }

  const byVotesThenRecency = (a: FeedPulseEntry, b: FeedPulseEntry): number =>
    b.item.upvotes - a.item.upvotes ||
    b.publishedMs - a.publishedMs ||
    a.item.arxivId.localeCompare(b.item.arxivId);

  freshCandidates.sort(byVotesThenRecency);
  popularCandidates.sort(byVotesThenRecency);

  return {
    freshItems: freshCandidates.slice(0, limit),
    popularItems: popularCandidates.slice(0, limit),
    windowHours,
  };
}
