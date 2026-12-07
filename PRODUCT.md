# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript + Vanilla CSS + Cloudflare Pages Functions (client-side persistence in IndexedDB with localStorage fallback and JSON/BibTeX export/import; `/api/trending`, `/api/arxiv`, and `/api/fetch-meta` Pages Functions mirrored in Vite dev server)

## Users

AI/systems engineers, technical practitioners, students, and researchers discovering trending papers visually at a glance (demo videos, paper figures, and 3-bullet plain-English takeaways) while maintaining an automated arXiv Radar and full personal research library.

## Product Purpose

**Offprint** (`https://papers.quantafeed.com/`) greets visitors with an Instagram/Reels-style Visual Paper Feed backed by live Hugging Face Daily Papers (MP4 demo videos, figures, thumbnails, lab handles, upvotes, GitHub code badges, and distilled 3-bullet summaries), paired with an automated arXiv Radar, reading pipeline (`To Read`, `Reading`, `Skimmed`, `Done`), Markdown synthesis notes, typed citation graphs, and BibTeX/JSON exports.

## Positioning

Unlike dense academic portals or bookmark-only tools, Offprint pairs a zero-friction visual-first vertical paper feed (demos + 3-line takeaways understandable in seconds) with full research tooling — live arXiv watchlists, URL/DOI/BibTeX import, Markdown notes, and citation graphs — all with local browser ownership and Cloudflare Pages Functions.

## Operating Context

- Desktop and mobile web browsers (with bottom navigation on mobile `<768px`); live trending visual stream via `/api/trending` (Cloudflare Pages Function -> `huggingface.co/api/daily_papers`), live arXiv sync via `/api/arxiv`, HTML meta extraction via `/api/fetch-meta`, Crossref (`api.crossref.org`), and DataCite (`api.datacite.org`).
- Default active Radar watches track `cs.AI`, `cs.CL`, `cs.LG` (AI, LLMs & Agents) and `cs.DC`, `cs.OS`, `cs.CR` (Systems, Distributed Computing & Security), scanned lazily when opening the `arXiv Radar` view.
- Includes 5 removable seminal starter papers across all reading statuses so library filtering, Markdown notes, takeaways, BibTeX export, and citation graphs are immediately inspectable before the first custom import.

## Capabilities and Constraints

- Visual vertical Paper Feed with `Trending`, `Demos`, `With Code`, and `Latest` modes, topic filters, auto-playing/pausing MP4 demos (`IntersectionObserver`), multi-slide carousels, 3-bullet plain-English summaries, local likes, shareable `#feed/<arxivId>` links, and 1-tap Save to Library.
- Automated arXiv Radar monitoring configurable categories, keywords, and authors, with deduplication, recency grouping (`Last 48 Hours`, `This Week`, `Earlier`), unread/new indicators, dismiss/undo, and Markdown digest export.
- Auto-fetch metadata from arXiv ID/URL, Hugging Face papers URL, DOI/doi.org URL, or arbitrary HTTPS paper URL, plus `.bib` paste/upload batch import, JSON backup restore, and manual entry.
- Reading status pipeline (`to_read`, `reading`, `skimmed`, `done`), priorities (`high`, `medium`, `low`), 1–5 star ratings, tags with autocomplete, collections CRUD, and List/Table vs. 4-column Pipeline Board views.
- Structured paper workspace: TL;DR summary, categorized takeaways (`finding`, `method`, `limitation`, `question`), Write/Split/Preview GFM Markdown notes sanitized via DOMPurify, 1-click reading note template, typed citation links (`cites`, `extends`, `contrasts`, `related`), local neighborhood mini-graph, Crossref reference DOI matching, and full-library chronological Citation Graph.
- Single and bulk `.bib` export with editable BibTeX keys, plus formatted APA and IEEE citation copy.
- Static client storage only (no server database or user accounts); deployed on Cloudflare Pages at `https://papers.quantafeed.com/`.

## Brand Commitments

- Name: **Offprint**
- Custom domain: `https://papers.quantafeed.com/` (`research-paper-tracker` on Cloudflare Pages, synced to `harsh-mr/research-paper-tracker` `main`).

## Evidence on Hand

- Live API compatibility verified against `export.arxiv.org`, `api.crossref.org`, and `api.datacite.org`.
- Starter corpus uses 5 verified seminal papers (`Attention Is All You Need`, `ReAct`, `PagedAttention`, `Raft`, `MapReduce`) clearly flagged as starter entries (`isStarter: true`) and removable in one click.

## Product Principles

1. Triage without friction: scanning new arXiv releases and saving or dismissing them takes a single click or keystroke.
2. Honest metadata provenance: auto-fetched identifiers, DOIs, and Crossref references stay intact and editable without fabricated claims.
3. Local ownership first: every paper, note, takeaway, collection, watch, and citation link persists locally and exports cleanly to BibTeX, Markdown, and JSON.
4. Reading and synthesis at readable depth: abstracts, notes, and citation relationships stay legible without clutter.

## Accessibility & Inclusion

- Semantic landmarks, single `<h1>` per view, keyboard navigation and triage shortcuts (`j`/`k`, `s`, `x`, `o`, `p`, `/`, `i`, `?`, `Esc`), visible focus rings (`:focus-visible`), and AA+ text contrast across light workspace and dark Prussian rail surfaces.
