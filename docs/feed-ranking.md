# Feed Ranking & Pulse Policy (`balanced_v2`, Issues #14, #18, #26)

## Summary

This document covers the Feed-only ranking upgrade (`balanced_v2`), explicit topic follow integration, and strict Fresh Pulse selection in:

- [`src/services/feedRanker.ts`](../src/services/feedRanker.ts)
- [`src/services/feedPulse.ts`](../src/services/feedPulse.ts)

`rankForYouFeed` defaults `policy` to `'legacy'` so `FlowView` (Briefs) and existing callers remain unchanged. Feed consumers call `loadFeedRankingPolicy()`, which defaults to `'balanced_v2'` and honors `localStorage` (`quanta.feed_ranking_policy.v1`) and `?rank=legacy|balanced_v2` overrides.

## Key Changes

### 1. Explicit Topic Follows (Issue #14)
- `RankForYouParams` accepts `followedTopics?: string[]` (default `[]`).
- Explicit follow boost (`+14` in `balanced_v2`, `+11` in `legacy`) is applied **once** per item via `new Set(followedTopics)` independently of `tasteProfile.topicWeights`.
- Unfollowing removes only this explicit boost while keeping `tasteProfile.topicWeights` intact.
- Reason formatting prioritizes `Following <Topic>` ahead of inferred `More in <Topic>`, after `Frontier pick`, `Radar · ...`, and `Similar to Saved`.

### 2. Feed-Only `balanced_v2` Policy (Issue #26)
- **Canonical Deduplication & Mute Filtering**: Deduplicates `items` by canonical normalized ID (`arxiv:` and trailing `v<N>` stripped, keeping first occurrence) and excludes all canonicalized `mutedArxivIds`.
- **Strict Age Calculation**: Uses `parseStrictPublishedMs` (`YYYY-MM-DD` as UTC midnight, valid calendar checks, ISO timestamps; missing/invalid defaults to `5` days, future dates clamped `>= 0`).
- **Source- & Age-Normalized Popularity**: Groups items by `(sourceGroup, ageBand)` where `sourceGroup` is `'paper' | 'hackernews' | 'lab_blog'` and `ageBand` is `'0-2d' | '3-7d' | '8d+'`.
  - Buckets with `>= 4` items score popularity via `percentile_rank(0..1) * 14` (keeping `0`-upvote items at `0`).
  - Sparse buckets (`< 4` items) use conservative per-source fallback: `Math.min(12, Math.log1p(sourceGroup === 'hackernews' ? upvotes / 8 : upvotes) * 2.2)`.
- **Freshness Decay**: `18 * Math.exp(-ageDays / 3.5)` ensures fresh papers outrank stale viral Hacker News threads.
- **Evidence Quality**: `(isCurated ? 7 : 0) + (hasResultsTable ? 4 : hasMetric ? 2 : 0) + (githubRepo ? 4 : 0) + (hasVisuals ? 2 : 0)`.
- **Personalization**: Explicit follow (`+14`), Radar watch (`+11 * personalMult`), Saved Library (`+8 * personalMult`), clamped inferred taste (`clamp(rawInferred, -12, 16) * tasteMult`), builder preset boost, and frozen session seen decay.
- **Greedy Placement Diversity**: Preserves `Frontier pick` wildcards (`slot % 5 === 4`) and topic spacing (`<= 2` consecutive same topic within `18` score points), and prevents `> 2` consecutive items from the same source key (`orgName || sourceName || sourceKind || 'paper'`) when an alternative exists within `10` score points (degrading gracefully on single-source feeds).

### 3. Feed Pulse Freshness Window (Issue #18)
- `selectFeedPulse(eligibleItems, { nowMs, windowHours = 24, limit = 5 })` strictly separates `freshItems` (`0 <= ageMs <= windowHours * 3_600_000`) from `popularItems` (`ageMs > windowHours * 3_600_000`).
- Future timestamps (`pubMs > nowMs`) and missing/invalid dates are excluded from both buckets.
- `freshItems` never backfills stale items when fewer than `limit` items fall inside the window.

## Observed Verification Results

- **Unit Tests**:
  - `src/services/__tests__/feedRanker.test.ts` (`10` tests passing: legacy taste/cross-pollination/wildcards, `#14` policy persistence & explicit follow independence, `#26` stale viral HN vs fresh paper, dense percentile vs sparse `/8` fallback, canonical deduplication & muted exclusion, source diversity & single-source fallback).
  - `src/services/__tests__/feedPulse.test.ts` (`6` tests passing: frozen-clock tests for 4h fresh paper vs 10d viral HN, no backfill on quiet days, future/invalid date exclusion, exact 24h boundary).
- **Dataset Comparison (`163` items: `123` daily decks + `40` tech items, `23` HN stories median `348` pts / max `1838` pts, `17` lab blogs at `0` pts)**:
  - Under `legacy`, `20 / 20` top-20 slots went to Hacker News items (first paper at rank `22`).
  - Under `balanced_v2`, fresh curated papers with open code/benchmarks dominated top slots without stale viral HN saturation.

## Rollback Instructions

1. **Immediate URL Rollback (per session)**: Append `?rank=legacy` to any Feed URL (overrides `localStorage`).
2. **Client Storage Rollback**: Call `saveFeedRankingPolicy('legacy')` or set `localStorage.setItem('quanta.feed_ranking_policy.v1', 'legacy')`.
3. **Global Default Rollback**: Update `loadFeedRankingPolicy()` in `src/services/feedRanker.ts` to return `'legacy'` when no query/storage override is set.
