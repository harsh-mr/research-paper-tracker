# Quanta Feed — AI Research Feed, Engineering Triage & Citation Workspace

Quanta Feed (`https://papers.quantafeed.com`) turns daily AI research drops into fast, 2-second scannable briefings while preserving deep reproducibility specs, side-by-side SOTA comparisons, and a local-first research library.

## Core Capabilities (v2)

1. **Glanceable Frontier Feed (`#feed`)**
   - Vertical scroll stream built for rapid attention (`GlanceCard`): clean 1-line masthead (`creator · topic · date · arXiv:<id>` + GitHub stars), plain-English hook headline, naked headline metric, auto-playing author demo video or zoomable matte-white figure plate, 2–3 hairline bullets, and a 1-line **Builder Reality** takeaway (`Code · Catch`).
   - Filter by frontier track (`All`, `Agents`, `Systems`, `Video & 3D`, `Robotics`, `Vision`, `LLMs`), mode (`Trending`, `Visuals`, `Code`, `Latest`), or global search (`/`).
   - **Go Deeper Drawer (`o` / `#feed-preview-pane`):** Instant 3-tab inspection (`Builder` reality specs + before/after delta + honest limitations, `Visuals` gallery, and `Source & Save` form).
   - **Side-by-Side SOTA Compare (`c` / `#compare-modal`):** Stage any two papers or launch curated head-to-head matchups from the desktop rail to compare headline metrics, mechanisms, baselines replaced, code availability, and primary caveats row-for-row.
   - **Swipe Triage (`Scroll | Swipe`):** The same ranked list as a card stack. Batches of 15. Drag right saves to To Read, drag left passes, the star button (or `↑`) saves as a high-priority must-read, tapping the card's sides steps through slides. Every swipe trains the on-device taste profile, re-ranking the rest of the stack (every 4 swipes) and the For you scroll feed; Undo takes the signal back too.
   - Zero runtime LLM API keys: daily curated briefings live in [`data/daily-decks.json`](data/daily-decks.json) via Cloudflare Pages `/api/decks` (`scripts/fetch-papers-for-decks.mjs`, `scripts/validate-decks.mjs`, `update-paper-decks` skill).

2. **arXiv Radar (`#radar`)**
   - Multi-watch automated scanning across user-configured arXiv categories, keywords, and authors (`/api/arxiv`) with unread triage, instant dismiss/restore, and one-click save to Reading Queue.

3. **Saved Workspace (`#library`, `#graph`, `#watches`)**
   - **Library List & 4-Column Pipeline Board:** Status queue (`To Read`, `Reading`, `Skimmed`, `Done`), priority, star rating, inline Collections CRUD, Markdown notes with reusable reading templates, structured takeaways, and one-click `.bib` export.
   - **Citation Graph (`#graph`):** Interactive SVG network visualization linking papers via `cites`, `extends`, `contrasts`, and `related` edges across publication years.
   - **Radar Watches (`#watches`):** Category selector, keyword/author query preview, per-watch scan trigger, and auto-refresh interval settings.
   - **Local-First Import & Backup:** Auto-import by arXiv URL/ID, DOI (Crossref/Semantic Scholar), BibTeX, or manual entry; full JSON workspace export/merge/replace backup.
