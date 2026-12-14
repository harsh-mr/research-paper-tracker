import type { RadarEntry, RadarRefreshProgress, TrendingPaper } from '../types/paper';
import { normalizeArxivId } from './trendingApi';

export type CatalogRadarState = 'scanning' | 'error' | 'never_scanned' | 'empty' | 'ready';

export interface ComputeCatalogCountsInput {
  items: readonly TrendingPaper[];
  visibleFeedCount?: number;
  radarEntries: readonly RadarEntry[];
  dismissedArxivIds: readonly string[] | ReadonlySet<string>;
  savedArxivSet: ReadonlySet<string> | readonly string[];
  radarProgress: RadarRefreshProgress;
  lastRadarRefreshAt?: string;
  isOnline?: boolean;
}

export interface CatalogCounts {
  totalFeedItems: number;
  visibleFeedCount: number;
  fullDeckCount: number;
  otherStoriesCount: number;
  radarMatchesCount: number;
  radarUnreadCount: number;
  radarUniqueOnlyCount: number;
  combinedUniqueCount: number;
  radarState: CatalogRadarState;
}

function toNormalizedIdSet(source: readonly string[] | ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const raw of source) {
    const normalized = normalizeArxivId(raw);
    if (normalized) out.add(normalized);
  }
  return out;
}

function hasValidRefreshTimestamp(iso?: string): boolean {
  if (typeof iso !== 'string' || !iso.trim()) return false;
  return Number.isFinite(Date.parse(iso));
}

export function computeCatalogCounts({
  items,
  visibleFeedCount,
  radarEntries,
  dismissedArxivIds,
  savedArxivSet,
  radarProgress,
  lastRadarRefreshAt,
}: ComputeCatalogCountsInput): CatalogCounts {
  const totalFeedItems = items.length;
  const fullDeckCount = items.filter(
    (item) => Boolean(item.deck) || (item.catalogMeta?.slideCount ?? 0) > 0,
  ).length;
  const otherStoriesCount = totalFeedItems - fullDeckCount;
  const normalizedVisibleCount =
    typeof visibleFeedCount === 'number' && Number.isFinite(visibleFeedCount)
      ? Math.max(0, Math.floor(visibleFeedCount))
      : totalFeedItems;

  const itemCanonicalIds = new Set<string>();
  for (const item of items) {
    const canonicalId = normalizeArxivId(item.arxivId);
    if (canonicalId) itemCanonicalIds.add(canonicalId);
  }

  const dismissedSet = toNormalizedIdSet(dismissedArxivIds);
  const savedSet = toNormalizedIdSet(savedArxivSet);

  const dedupedRadar = new Map<string, RadarEntry>();
  for (const entry of radarEntries) {
    const canonicalId = normalizeArxivId(entry.arxivId);
    if (!canonicalId || dismissedSet.has(canonicalId)) continue;
    const existing = dedupedRadar.get(canonicalId);
    if (!existing || (existing.isBaseline && !entry.isBaseline)) {
      dedupedRadar.set(canonicalId, entry);
    }
  }

  const radarMatchesCount = dedupedRadar.size;

  let radarUnreadCount = 0;
  let radarUniqueOnlyCount = 0;
  for (const [canonicalId, entry] of dedupedRadar.entries()) {
    if (!savedSet.has(canonicalId) && !entry.isBaseline) {
      radarUnreadCount++;
    }
    if (!itemCanonicalIds.has(canonicalId)) {
      radarUniqueOnlyCount++;
    }
  }

  const combinedIds = new Set<string>(itemCanonicalIds);
  for (const canonicalId of dedupedRadar.keys()) {
    combinedIds.add(canonicalId);
  }
  const combinedUniqueCount = combinedIds.size;

  let radarState: CatalogRadarState;
  if (radarProgress.running) {
    radarState = 'scanning';
  } else if (radarMatchesCount > 0) {
    radarState = 'ready';
  } else if (radarProgress.errors.length > 0) {
    radarState = 'error';
  } else if (!hasValidRefreshTimestamp(lastRadarRefreshAt)) {
    radarState = 'never_scanned';
  } else {
    radarState = 'empty';
  }

  return {
    totalFeedItems,
    visibleFeedCount: normalizedVisibleCount,
    fullDeckCount,
    otherStoriesCount,
    radarMatchesCount,
    radarUnreadCount,
    radarUniqueOnlyCount,
    combinedUniqueCount,
    radarState,
  };
}
