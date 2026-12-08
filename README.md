# Quanta Feed — AI Papers, Lab Blogs & Hacker News, Explained Visually

**Live app:** https://quantafeed.com/ (`papers.quantafeed.com` and `www.quantafeed.com` 301-redirect here; Cloudflare Pages: https://research-paper-tracker.pages.dev/)

**Quanta Feed is a visual feed for keeping up with AI.** It turns new research papers from arXiv and Hugging Face Daily Papers into plain-English briefings (the problem, the method, key results against named baselines, and the limitations), and mixes in official posts from the Anthropic, OpenAI, Google DeepMind, Hugging Face and Cloudflare blogs plus top Hacker News stories. It also has an arXiv radar, a local-first reading library with BibTeX export, and a citation graph. No account needed. Example briefing: [ORGWorld, explained](https://quantafeed.com/?paper=2612.04464).

**Quanta Feed** is a visual-first research paper feed, automated arXiv radar, and personal reading library built with React, TypeScript, Vite, Vanilla CSS, and Cloudflare Pages Functions.

It pairs a scannable **Dynamic Visual Paper Deck Feed** (plain-English hook covers, variable 2–4 bullet breakdowns, before/after comparisons, verified `arxiv.org/html` figures, author demo videos, and limitations) with a full personal research workflow — arXiv watchlists, auto-fetch import, reading pipeline, sanitized Markdown notes, typed citation graphs, and BibTeX/JSON portability.

## Features

- **Dynamic Paper Deck Feed (`FeedView`)**
  - Vertical centered stream combining live Hugging Face Daily Papers with curated dynamic multi-slide decks (`data/daily-decks.json`) — zero PDF Page-1 screenshots.
  - Supports variable slide types (`cover`, `bullets`, `compare`, `visual`, `catch`), swipe/pill/arrow slide navigation, auto-playing MP4 demo videos via `IntersectionObserver`, GitHub repository & star pills, local upvotes, shareable `?paper=<arxivId>` links (server-rendered per paper; `#feed/<arxivId>` still works), and 1-tap Save to Library.
  - Supports desktop `j`/`k`/`←`/`→`/`s`/`l`/`o` navigation and a 5-tab mobile bottom navigation bar.
- **AI Lab Blogs & Hacker News (`All | Papers | Tech & HN` source switch in the Feed)**
  - Official posts from the Anthropic, OpenAI, Google DeepMind, Hugging Face and Cloudflare blogs, interleaved 1:1 with Hacker News front-page stories and popular recent Show HN launches, rendered as the same visual cards (`functions/api/tech-feed.ts`, `shared/techFeedParser.ts`). These cards share their source URL.
- **Swipe Triage (`Scroll | Swipe` toggle in the Feed)**
  - The same ranked list, as a card stack in batches of 15: drag right or press `→` to save (To Read), drag left or `←` to pass, the star button or `↑` for a high-priority must-read; tap the sides of the card (or `Space`) to step through its slides, `z` to undo, `o` for details. A one-time hint on the first card explains tap vs drag.
  - Swipes are explicit taste signals (`save`, `must_read`, `swipe_pass`) on the same on-device profile that ranks **For you**. A pass lands mostly on the paper's keywords and creator (−1.5) and only lightly on its broad topic (−0.5). The rest of the stack re-ranks every 4 swipes, and papers you just triaged move to the end of the scroll feed you return to. Undo restores the taste profile as it was before that swipe. Saved and passed papers drop out of the stack (passes persist locally for 21 days); the layout choice is remembered. The stack is lazy-loaded, so Scroll-only users don't download it.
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
- **Installable Progressive Web App (PWA)**
  - Full Web App Manifest (`public/manifest.webmanifest`) with Archival Stone & Signal Vermilion standard/maskable icons, iOS `apple-touch-icon`, dynamic light/dark `theme-color`, app shortcuts (`Feed`, `Radar`, `Library`, `Import`), and Web Share Target (`/?share=1`) to import shared URLs/arXiv links directly.
  - Build-versioned Service Worker (`shared/pwaSw.ts` → `dist/sw.js`) precaches the app shell and core chunks/fonts, caches `/api/decks`, `/api/tech-feed`, `/api/trending`, and viewed paper figures for offline reading, surfaces a live offline indicator, and prompts cleanly when a new deploy is ready to reload.

## Architecture

- Frontend: Vite + React 19 + TypeScript + Vanilla CSS (`src/`)
- Shared HTML meta parser & SSRF-safe HTTPS URL validator: `shared/metaParser.ts`
- Curated multi-slide decks dataset & helper CLI scripts: `data/daily-decks.json`, `scripts/fetch-papers-for-decks.mjs`, `scripts/validate-decks.mjs`
- Cloudflare Pages Functions (`functions/api/`):
  - `GET /api/trending` (`functions/api/trending.ts`) — allowlisted proxy to `https://huggingface.co/api/daily_papers` returning visual paper metadata, demo media URLs, and AI summaries (`Cache-Control: public, max-age=300`).
  - `GET /api/decks` (`functions/api/decks.ts`) — serves cached dynamic multi-slide decks from GitHub `main` (`data/daily-decks.json`, `Cache-Control: public, max-age=300`).
  - `GET /api/tech-feed` (`functions/api/tech-feed.ts`) — aggregates the AI lab blog RSS feeds and Hacker News (Algolia API) into normalized feed cards (`Cache-Control: public, max-age=600`).
  - `GET /api/arxiv` (`functions/api/arxiv.ts`) — allowlisted proxy to `https://export.arxiv.org/api/query` returning Atom XML (`Cache-Control: public, max-age=300`).
  - `GET /api/fetch-meta?url=...` (`functions/api/fetch-meta.ts`) — fetches external `https://` paper pages safely (blocks loopback/private/metadata IPs, enforces 8s timeout & 512 KB cap) and extracts Highwire `citation_*` / OpenGraph metadata.
- Local Vite Dev Mirror (`vite.config.ts`): proxies `/api/trending` & `/api/arxiv`, serves local `data/daily-decks.json` at `/api/decks`, builds `/api/tech-feed` live, and runs `shared/metaParser.ts` at `/api/fetch-meta` and server-renders `/` and `/?paper=<arxivId>` with `shared/seo.ts` during `npm run dev`.
- Search & AI answer engines (`shared/seo.ts`, `functions/_middleware.ts`):
  - The SPA shell is rewritten per request so crawlers that don't run JavaScript still get real content. `/?paper=<arxivId>` gets the briefing's own `<title>`, meta description, self-referencing canonical on `https://quantafeed.com`, Open Graph/Twitter tags, `Article` + `ScholarlyArticle` JSON-LD, and the full briefing (gist, method steps, results table, limitations) as static HTML inside `#root`. `/` gets an intro and links to every current briefing. React's `createRoot` replaces the static markup on boot.
  - The tags that change per URL live between `<!-- seo:start -->` and `<!-- seo:end -->` in `index.html`; keep those markers and the empty `<div id="root"></div>`.
  - `GET /llms.txt` (`functions/llms.txt.ts`) lists the site and every current briefing for LLMs ([llmstxt.org](https://llmstxt.org/)). `GET /sitemap.xml` and `GET /robots.txt` are served by `functions/sitemap.xml.ts` and `functions/robots.txt.ts`.
  - Share buttons copy `?paper=<arxivId>` links, so shared papers get their own preview card and point at the indexable URL.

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

**CI/CD:** `.github/workflows/ci.yml` runs typecheck, unit tests, deck validation (`scripts/validate-decks.mjs`) and the production build on every pull request and push to `main`. Pushes to `main` then deploy `dist` to the `research-paper-tracker` Pages project with Wrangler, once the `CLOUDFLARE_API_TOKEN` repository secret and the `CLOUDFLARE_ACCOUNT_ID` repository variable are set.

Or connect this repository to **Cloudflare Pages** with:
- **Framework preset**: `Vite`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Functions directory**: `functions` (detected automatically by Cloudflare Pages)

Or deploy directly with Wrangler (`wrangler.toml` included):

```bash
npm run build
npx wrangler pages deploy dist
```
