# Offprint — Research Paper Radar & Library

**Live App:** https://papers.quantafeed.com/ (Cloudflare Pages: https://research-paper-tracker.pages.dev/)

**Offprint** is a static, Cloudflare Pages–deployed research paper radar and personal library tracker built with React, TypeScript, Vite, Vanilla CSS, and Cloudflare Pages Functions.

It combines an automated arXiv release digest (pre-configured for **AI, LLMs & Agents** and **Systems, Distributed Computing & Security**) with full-text search, reading pipeline management, structured takeaways, sanitized Markdown notes, typed citation graphs, and BibTeX/JSON portability.

## Features

- **Automated arXiv Radar Digest**
  - Monitors configurable watches by arXiv category (`cs.AI`, `cs.CL`, `cs.LG`, `cs.DC`, `cs.OS`, `cs.CR`, etc.), keywords, and authors with live arXiv API query preview.
  - Groups releases by recency (`Last 48 Hours`, `This Week`, `Earlier Releases`), marks unseen discoveries, deduplicates cross-watch matches, and supports 1-click or keyboard triage (`j`/`k` navigate, `s` save, `x` dismiss, `o`/`Enter` inspect, `p` open PDF).
  - Exports filtered digests as Markdown.
- **Zero-Friction Paper Import**
  - **Auto-Fetch** from arXiv ID/URL, Hugging Face paper link, DOI (`doi.org` or bare DOI via Crossref & DataCite), or arbitrary HTTPS paper URL (`/api/fetch-meta` Highwire/Google Scholar meta extractor).
  - **BibTeX Batch Import** via paste or `.bib` file upload with duplicate detection.
  - **Manual Entry** for arbitrary references.
- **Reading Pipeline & Library**
  - Switch between a dense **Monospace-Gutter List** and a 4-column drag-and-drop **Pipeline Board** (`To Read`, `Reading`, `Skimmed`, `Done`).
  - Filter by status, priority (`High`, `Medium`, `Low`), star rating (`1–5`), tag, collection, or notes presence, and sort by recency, publication date, priority, rating, or title.
- **Synthesis Workspace (`PaperDetailPane`)**
  - Abstract, TL;DR summary, and categorized Key Takeaways (`Finding`, `Method`, `Limitation`, `Question`).
  - Write / Split / Preview **Markdown Notes** with a 1-click structured reading template and `DOMPurify`-sanitized GFM rendering.
  - **Citations & Neighborhood Mini-Graph**: link library papers (`cites`, `extends`, `contrasts`, `related`), view Crossref detected reference DOIs, and fetch/link missing referenced DOIs in one click.
  - **BibTeX & Citations**: editable citation key, single or bulk `.bib` export, plus APA & IEEE citation copy.
- **Chronological Citation Graph**
  - Interactive SVG network plotting saved papers left-to-right by publication year, colored by reading status, with neighborhood highlighting on hover and zoom/filter controls.
- **Local Ownership & Backup**
  - Persists all state locally in **IndexedDB** (with automatic `localStorage` fallback). Export or restore full workspace JSON backups anytime, and optionally clear starter example papers in one click.

## Architecture

- Frontend: Vite + React 19 + TypeScript + Vanilla CSS (`src/`)
- Shared HTML meta parser & SSRF-safe HTTPS URL validator: `shared/metaParser.ts`
- Cloudflare Pages Functions (`functions/api/`):
  - `GET /api/arxiv` (`functions/api/arxiv.ts`) — allowlisted proxy to `https://export.arxiv.org/api/query` returning Atom XML (`Cache-Control: public, max-age=300`).
  - `GET /api/fetch-meta?url=...` (`functions/api/fetch-meta.ts`) — fetches external `https://` paper pages safely (blocks loopback/private/metadata IPs, enforces 8s timeout & 512 KB cap) and extracts Highwire `citation_*` / OpenGraph metadata.
- Local Vite Dev Mirror (`vite.config.ts`): proxies `/api/arxiv` and runs the exact same `shared/metaParser.ts` handler at `/api/fetch-meta` during `npm run dev`.

## Local Development

```bash
npm install
npm run dev
```

Run checks and production build:

```bash
npm run typecheck
npm test
npm run build
```

## Deploying to Cloudflare Pages

Connect this repository to **Cloudflare Pages** with:
- **Framework preset**: `Vite`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Functions directory**: `functions` (detected automatically by Cloudflare Pages)

Or deploy directly with Wrangler (`wrangler.toml` included):

```bash
npm run build
npx wrangler pages deploy dist
```
