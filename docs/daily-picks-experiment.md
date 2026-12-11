# Daily Picks Experiment (Issue #30)

## Summary

Daily Picks (`src/services/dailyPicks.ts`) selects `1–3` high-signal, non-muted research papers published within the last 7 days so returning and cold-start readers get a focused daily reading slate without filler or mid-day churn.

## Eligibility & Selection Rules

- **Strict Paper Eligibility**:
  - Excludes tech/news items (`!isTechFeedItem(item)`).
  - Excludes canonicalized `mutedArxivIds` and deduplicates by canonical arXiv ID.
  - Requires valid, non-future `publishedDate` within `7` days of `nowMs`.
  - **No Quiet-Day Filler**: Returns `[]` when `0` papers qualify and `[pick]` when `1` paper qualifies.
- **Same-Day Stability & Offline Persistence**:
  - State persists in `localStorage` under `quanta.daily_picks.v1` (`DailySelectionState`: `dateKey`, `pickIds`, `completedIds`, `dismissedDateKey`, `lastVisitIds`).
  - Uses local calendar date (`getLocalDateKey(nowMs)` as `YYYY-MM-DD`).
  - If `previousState.dateKey === todayKey` and at least one of `previousState.pickIds` remains eligible, those `pickIds` stay pinned in order across Feed reranks, topic-follow toggles, and offline reloads, while preserving `completedIds`.
- **Fresh Selection Scoring (Cold Start & Rollover)**:
  - Explicit `followedTopics` match (`+30`)
  - Evidence quality: curated deck (`+12`), measured results table (`+8`) or metric (`+4`), open code (`+7`), visuals (`+3`)
  - Recency (`16 * Math.exp(-ageDays / 2.5)`) and conservative popularity (`min(8, log1p(upvotes) * 1.8)`)
  - Already-saved deprioritization (`-20`) so recommendations prefer unread items unless no other qualifying papers exist
  - Greedy topic-diversity penalty (`-14` per repeat topic) to surface distinct topics when available
- **Reason Copy**: Generates a single concise line per pick (e.g., `"Following Agents · measured benchmarks + open code"` or `"Fresh curated brief · measured benchmarks + open implementation"`).
- **Rollover**: When local `dateKey` advances past midnight, new picks are chosen, `completedIds` and `dismissedDateKey` reset for the new day, and `isNewSinceLastVisit` marks newly surfaced IDs relative to `lastVisitIds`.

## Observed Verification Results

- **Unit Tests (`src/services/__tests__/dailyPicks.test.ts`, `6` tests passing)**:
  - Enable/disable storage persistence and `?dailyPicks=0` kill switch
  - Cold-start 3-topic diversity and clean general reasons
  - Followed-topic prioritization (`Following Agents · measured benchmarks + open code`)
  - Quiet-day behavior (`1` qualifying -> `1` pick; `0` qualifying -> `[]`)
  - Same-day `pickIds` & `completedIds` stability across reranks and offline `localStorage` reload
  - Local midnight rollover clearing prior completions and dismissals
- **Dataset Evaluation (`123` papers + `40` tech items)**:
  - Cold start picked 3 distinct topics (`Video & 3D`, `Robotics`, `Vision`), each with `3 min` read time and curated benchmark/code rationale.
  - Following `Agents` promoted two `Agents` papers to slots `1` and `2` while keeping topic diversity (`Video & 3D`) in slot `3`.

## Experiment Controls & Rollback Instructions

1. **Instant URL Kill Switch**: Append `?dailyPicks=0` to the URL so `isDailyPicksEnabled()` returns `false` without clearing user state.
2. **Client Toggle**: Call `setDailyPicksEnabled(false)` (writes `'0'` to `localStorage` key `quanta.daily_picks_enabled.v1`).
3. **User Day-Level Dismissal**: Calling `dismissDailyPicksForDay(state, dateKey)` hides picks for that local calendar day and automatically restores on the next day's rollover.
4. **Full Feature Rollback**: Change the default fallback in `isDailyPicksEnabled()` in `src/services/dailyPicks.ts` from `true` to `false`.
