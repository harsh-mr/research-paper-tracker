# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vite + React + TypeScript + Vanilla CSS + Cloudflare Pages Functions (client-side persistence in IndexedDB with localStorage fallback and JSON/BibTeX export/import; `/api/arxiv` and `/api/fetch-meta` Pages Functions mirrored in Vite dev server)

## Users

Individual researchers, engineers, and technical readers tracking new literature in AI, LLMs & Agents (`cs.AI`, `cs.CL`, `cs.LG`) and Systems, Distributed Computing & Security (`cs.DC`, `cs.OS`, `cs.CR`), organizing a personal reading queue, writing technical notes, and mapping paper citations.

## Product Purpose

**Offprint** combines an automated arXiv Radar Digest with a full personal research paper library in a single zero-account static web app deployable to Cloudflare Pages. Users monitor arXiv categories, keywords, and authors for new releases, triage incoming preprints with one click or keyboard shortcut, import any paper by arXiv ID, DOI, URL, or BibTeX, manage reading progress (`To Read`, `Reading`, `Skimmed`, `Done`), capture summaries, categorized takeaways, and Markdown notes, map typed citation links, and export clean BibTeX and JSON backups.

## Positioning

Unlike bookmark-only reference managers or passive email alerts, Offprint unifies live arXiv watchlists, one-keystroke triage, URL/DOI/BibTeX metadata resolution, structured reading pipelines, Markdown synthesis, and typed citation neighborhood graphs inside a self-contained static app with full local data ownership and Cloudflare Pages Functions proxies.

## Operating Context

- Desktop and mobile web browsers; works offline over locally stored library data once populated, with live metadata & radar sync via `/api/arxiv` (Cloudflare Pages Function -> `export.arxiv.org`), `/api/fetch-meta` (Cloudflare Pages Function HTML meta extractor), Crossref (`api.crossref.org`), and DataCite (`api.datacite.org`).
- Default active Radar watches on first run track `cs.AI`, `cs.CL`, `cs.LG` (AI, LLMs & Agents) and `cs.DC`, `cs.OS`, `cs.CR` (Systems, Distributed Computing & Security), plus focused sub-watches for agentic reasoning/inference and distributed consensus/ML systems.
- Includes 5 removable seminal starter papers across all reading statuses so library filtering, Markdown notes, takeaways, BibTeX export, and citation graphs are immediately inspectable before the first custom import.

## Capabilities and Constraints

- Automated arXiv Radar monitoring configurable categories, keywords, and authors, with deduplication, recency grouping (`Last 48 Hours`, `This Week`, `Earlier`), unread/new indicators, dismiss/undo, and Markdown digest export.
- Auto-fetch metadata from arXiv ID/URL, Hugging Face papers URL, DOI/doi.org URL, or arbitrary HTTPS paper URL, plus `.bib` paste/upload batch import, JSON backup restore, and manual entry.
- Reading status pipeline (`to_read`, `reading`, `skimmed`, `done`), priorities (`high`, `medium`, `low`), 1–5 star ratings, tags with autocomplete, collections CRUD, and List/Table vs. 4-column Pipeline Board views.
- Structured paper workspace: TL;DR summary, categorized takeaways (`finding`, `method`, `limitation`, `question`), Write/Split/Preview GFM Markdown notes sanitized via DOMPurify, 1-click reading note template, typed citation links (`cites`, `extends`, `contrasts`, `related`), local neighborhood mini-graph, Crossref reference DOI matching, and full-library chronological Citation Graph.
- Single and bulk `.bib` export with editable BibTeX keys, plus formatted APA and IEEE citation copy.
- Static client storage only (no server database or user accounts); deployable directly to Cloudflare Pages.

## Brand Commitments

- Name: **Offprint**
- Ship ready-to-deploy code to `harsh-mr/research-paper-tracker` (`main`) without deploying live to Cloudflare Pages.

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
