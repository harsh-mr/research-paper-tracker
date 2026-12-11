# Reading Metrics Specification & Privacy Plan (Issue #29)

## 1. Current Deployment Analytics Inventory

Verified from [`index.html`](../index.html), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), and [`functions/api/votes.ts`](../functions/api/votes.ts):

- **`index.html`**: Contains **no** embedded analytics or third-party tracking `<script>` tags (no Google Analytics, Plausible, Umami, or inline beacon scripts). Client storage in `index.html` is limited to reading `localStorage.getItem('offprint_theme')` for light/dark theme initialization.
- **`.github/workflows/ci.yml`**: Builds `dist/` (`npm run build`), validates `data/daily-decks.json`, deploys static assets and Pages Functions to Cloudflare Pages (`wrangler@4 pages deploy dist --project-name=research-paper-tracker`), and notifies IndexNow (`scripts/ping-indexnow.mjs`). No analytics tokens or build-time tracking scripts are injected by CI.
- **Cloudflare Pages Edge (Cloudflare Web Analytics / RUM)**: When enabled on the Cloudflare Pages project for `quantafeed.com`, Cloudflare RUM collects aggregate pageviews, visits, referer host (`refererHost`), country (`countryName`), device type, browser/OS, request path, and Core Web Vitals (`FCP`, `LCP`, `CLS`, `INP`, `pageLoadTime`). It does **not** record in-app SPA reading outcomes (e.g., opening a paper source/repo, saving to Library, following a topic, or zero-result searches).
- **Community Votes (`functions/api/votes.ts`)**: D1 stores aggregate `upvotes` and `saves` counters in `paper_engagement` plus hashed per-action deduplication in `paper_actions` (`offprint-v1:` / voter token hashes), completely separate from reading metrics.

---

## 2. Strict Allowlisted Event Schema (`src/services/readingMetrics.ts`)

All reading metrics pass through `sanitizeReadingMetric()` before entering the ephemeral in-memory session log or any optional transport. **Any field outside the allowlist is stripped.**

### Allowed Fields

| Field | Type / Allowed Values | Notes |
| --- | --- | --- |
| `event` | `'discovery_entry' \| 'source_open' \| 'code_open' \| 'save_success' \| 'explicit_follow' \| 'no_results' \| 'share_initiated'` | Required event name |
| `surface` | `'feed' \| 'topics' \| 'radar' \| 'library' \| 'shared_link'` | Required UI surface (`'briefs'` is intentionally excluded) |
| `device` | `'mobile' \| 'desktop'` | Coarse viewport bucket only (no user-agent string) |
| `inputType` | `'text' \| 'arxiv_id' \| 'arxiv_url' \| 'hf_url' \| 'quanta_url' \| 'doi' \| 'url'` | Optional classification for search / import / no-results |
| `timestampMs` | non-negative finite `number` | Session timing for `timeToFirstUsefulActionMs` |

### Forbidden Data (Never Recorded or Emitted)

- **No persistent user identifiers**: no `clientId`, `userId`, cookies, fingerprints, or `localStorage`/`IndexedDB` event logs.
- **No free-text or user content**: no search query strings, personal notes, Radar watch keywords/terms, paper titles, arXiv IDs, library item IDs, or raw URLs.
- **Session log is ephemeral in-memory only**: `sessionEvents` is cleared on page reload/unload and never written to browser storage.
- **Default disabled (`local-disabled`)**: `isReadingMetricsEnabled()` reads `localStorage.getItem('quanta.metrics_enabled') === 'true'` and defaults to `false`. Even when enabled, nothing leaves the browser unless an explicit `ReadingMetricTransport` is registered.

---

## 3. Metric Definitions & Denominators

`computeSessionMetricsSummary(events)` computes session-level outcomes from sanitized events:

- **Useful actions**: `source_open`, `code_open`, `save_success`, `explicit_follow`, `share_initiated`.
- **Entry / empty outcomes**: `discovery_entry` (deduplicated once per `surface` per session), `no_results`.

| Metric | Numerator | Denominator | Notes |
| --- | --- | --- | --- |
| **Useful-Action Session Rate** | Sessions with `hasUsefulAction === true` | Sessions with `>= 1` `discovery_entry` | Measures whether a session reaches a concrete reading or curation action |
| **Time to First Useful Action (`timeToFirstUsefulActionMs`)** | `firstUseful.timestampMs - baseline.timestampMs` | Sessions with `hasUsefulAction === true` | `baseline` is the earliest preceding `discovery_entry` (or earliest session event); clamped `>= 0` |
| **Source-Open Rate** | `countsByEvent.source_open` | Sessions with `discovery_entry` (or by `surface`) | Tracks transitions from briefing cards to primary paper/article URLs |
| **Code-Open Rate** | `countsByEvent.code_open` | Sessions with `discovery_entry` | Tracks repository/artifact link clicks |
| **Save Rate** | `countsByEvent.save_success` (deduplicated per item key) | Sessions with `discovery_entry` | Duplicate saves for the same item within a session are ignored |
| **Explicit Follow Rate** | `countsByEvent.explicit_follow` | Sessions with `discovery_entry` | Tracks topic follows and Radar watch additions |
| **Zero-Results Rate** | `countsByEvent.no_results` (grouped by `surface` + `inputType`) | Search/discovery sessions on that `surface` | Surfaces broken ID/URL parsers without storing raw queries |

---

## 4. 7-Day Retention & Rollback Plan

- **Retention (when an aggregate transport is later deployed)**:
  - Keep raw per-event counters only long enough to aggregate into daily `(utc_day, surface, event, device, inputType)` summary buckets, and **expire/purge raw records after 7 days**.
  - Never join reading metrics with `paper_actions`, IP logs, or Cloudflare RUM identifiers.
- **Rollback**:
  1. **Immediate client kill-switch**: Call `setReadingMetricsEnabled(false)` (or ensure `localStorage['quanta.metrics_enabled']` is unset / `'false'`). Recording and external transport calls stop immediately.
  2. **Transport detach**: Call `setReadingMetricsTransport(null)` or revert the transport wiring commit; `recordReadingMetric()` never throws and never blocks navigation.
