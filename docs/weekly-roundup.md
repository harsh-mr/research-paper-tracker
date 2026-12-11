# Weekly AI Research Roundup & Topic RSS Feeds

Quanta Feed generates weekly roundup editions (`/weekly` and `/weekly/YYYY-MM-DD`) and RSS 2.0 feeds (`/weekly/rss.xml` and `/topics/<slug>/rss.xml`) purely from published, validated entries in `data/daily-decks.json` and `data/tech-decks.json`. Personal watches, reading history, notes, emails, and private library state are never read or emitted.

## Routes & Architecture

| Endpoint | Source | Format / Behavior |
| --- | --- | --- |
| `/weekly` | `functions/_middleware.ts` + `shared/roundup.ts` | SSR HTML (or Markdown with `Accept: text/markdown`) for the latest 7-day window; canonical points to `/weekly/<latest-date>`. |
| `/weekly/<YYYY-MM-DD>` | `functions/_middleware.ts` + `shared/roundup.ts` | SSR HTML / Markdown for the 7-day inclusive window `[endDate - 6d, endDate]`. Non-date or impossible calendar dates (e.g. `/weekly/foo`, `/weekly/2026-02-30`) return HTTP `404`. |
| `/weekly/rss.xml` | `functions/weekly/rss.xml.ts` | RSS 2.0 XML (`application/rss+xml; charset=utf-8`) for the latest weekly roundup. |
| `/topics/<slug>/rss.xml` | `functions/topics/[slug]/rss.xml.ts` | Per-topic RSS 2.0 XML (`agents`, `video-3d`, `llms`, `systems`, `robotics`, `vision`, `ai-research`, `tech-labs`). Unknown slugs return HTTP `404`. |
| `/sitemap.xml` | `functions/sitemap.xml.ts` | Includes `/weekly`, recent canonical `/weekly/<YYYY-MM-DD>` editions, collection hubs, and version-deduplicated paper/post URLs. |

Query-parameter variants (for example `/topics/agents?sort=latest` or `/weekly?ref=x`) receive `X-Robots-Tag: noindex, follow` so duplicate query URLs are never indexed.

## Previewing `/weekly` Locally

The Vite dev server mirrors the Cloudflare Pages middleware and RSS endpoints (`vite.config.ts`) using local `data/daily-decks.json` and `data/tech-decks.json`:

```bash
npm run dev
```

In another terminal, inspect SSR HTML, Markdown-for-Agents, RSS feeds, and 404 responses directly (because JS-enabled browsers hide `.qf-static` on hydration):

```bash
# Latest weekly edition HTML & canonical tag
curl -sS http://localhost:5173/weekly | grep -E '<title>|canonical|rss\+xml|qf-static'

# Specific 7-day edition window
curl -sS http://localhost:5173/weekly/2026-12-11 | head -n 40

# Markdown-for-Agents representation
curl -sS -H 'Accept: text/markdown' http://localhost:5173/weekly

# Invalid edition / unknown topic -> HTTP 404
curl -i -sS http://localhost:5173/weekly/foo | head -n 10
curl -i -sS http://localhost:5173/topics/unknown | head -n 10
```

## Validating RSS Feeds

Fetch the weekly or topic RSS feeds from the local dev server (or production):

```bash
curl -sS http://localhost:5173/weekly/rss.xml | xmllint --noout -
curl -sS http://localhost:5173/topics/agents/rss.xml | xmllint --noout -
curl -sS http://localhost:5173/topics/video-3d/rss.xml | xmllint --noout -
```

You can also run the automated test suite, which validates strict XML well-formedness (`DOMParser` in `text/xml` mode), `<guid isPermaLink="true">` canonical stability, arXiv version deduplication (`v1`/`v2` -> canonical ID), XML entity escaping (`& < > " '`), stale-data archive labeling (`> 7` days old), and zero private data leakage:

```bash
npm run typecheck && npm test
```

## Correcting or Rebuilding an Edition

Weekly editions and RSS feeds are derived deterministically on demand from `data/daily-decks.json` (`shared/roundup.ts`), with no separate generated edition file to keep in sync:

1. **Fix or remove a deck in `data/daily-decks.json`:**
   - Edit the entry (`gist`, `paperTitle`, `builder.code`, `builder.catch`, `slides`, or `generatedAt`) or remove an erroneous/draft deck.
   - If multiple arXiv versions (`2612.17181v1`, `2612.17181v2`) appear, `buildWeeklyRoundup` automatically collapses them to the canonical ID (`2612.17181`) keeping the newest/richest deck.
2. **Validate the deck dataset:**
   ```bash
   node scripts/validate-decks.mjs --strict
   ```
3. **Verify the rebuilt edition & tests:**
   ```bash
   npm run typecheck && npm test
   ```
4. **Deploy / refresh production:**
   - Commit and push changes to `main`; Cloudflare Pages serves updated `/weekly`, `/weekly/YYYY-MM-DD`, `/weekly/rss.xml`, and `/topics/<slug>/rss.xml` automatically after edge cache TTL (5 minutes for `daily-decks.json` / up to 30 minutes for RSS/sitemap).
