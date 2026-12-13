---
name: update-tech-decks
description: Fetches today's uncached high-signal Hacker News & Official AI Lab / Engineering Blog posts with full article text, verified images, tables, and HN comments; ruthlessly filters out ops notices, key rotations, incident bulletins, and PR; authors plain-English "Understand First, Proof Second" v2 learning decks with flexible slide counts (4-8 slides based on what each story needs) into data/tech-decks.json; validates strictly and pushes to main so quantafeed.com refreshes automatically.
---
# Update Daily Tech & HN Decks (`quantafeed.com`)

Automatically curate, author, validate, and publish clear, plain-English **Schema v2** editorial learning decks for **Hacker News** and **Official AI Lab & Engineering Blogs** (Anthropic, OpenAI, Google DeepMind, Hugging Face, Cloudflare) served on **Quanta Feed** (`https://quantafeed.com/api/tech-feed`) directly inside `/home/antigravity/harsh-mr/research-paper-tracker`.

## Editorial Philosophy: Understand First, Proof Second

- **Assume zero background knowledge.** Write for a smart, curious reader who may never have touched Rust, Lean, kernels, or distributed storage before. Explain concepts from scratch in plain everyday English.
- **Simple explanation first, proof and stats second — not vice versa.** First make the reader genuinely grasp **(1) what the problem is, (2) how the solution works, and (3) what happened** with a concrete example; *then* show screenshots/diagrams, benchmark tables, deeper technical caveats, and links.
- **Flexible slide count (4–8 slides; never pad).** Let each story use only as many slides as it naturally needs. A tight engineering insight may be **4–5 slides**; a deep benchmarked systems launch with a clean screenshot might be **6–8 slides**.
- **Concrete examples over insider jargon.** Avoid dumping niche acronyms (`TCB`, `MIR`, `FFI`, `RSS`) onto Slide 1 or stacking them in bullets. Use plain words wherever possible and show what changes in real life.

## Workflow

1. **Sync `main` branch**
   In `/home/antigravity/harsh-mr/research-paper-tracker`:
   ```bash
   git checkout main && git pull --ff-only origin main
   ```

2. **Fetch uncached candidate stories with full article text, tables & verified images**
   ```bash
   node scripts/fetch-tech-for-decks.mjs --limit 24 --out /tmp/pending-tech.json
   ```
   - If `pendingCount === 0`, remove `/tmp/pending-tech.json` and stop — report that no new candidates were found.

3. **Apply strict editorial selection (Learning Value Filter)**
   Read `/tmp/pending-tech.json` carefully and **select only 3–6 genuinely educational technical stories** where a reader will walk away smarter.
   - **INCLUDE:**
     - Deep systems/security/kernel vulnerabilities & postmortems that explain the *exact root cause, mechanism, and patch*
     - New open-weight models, architectures, or multimodal/agent releases with concrete architectural details or benchmarks
     - High-impact Show HN / open-source compilers, databases, runtimes, or developer tools with real technical substance
     - Substantive engineering/research posts from Anthropic, OpenAI, Google DeepMind, Hugging Face, and Cloudflare
   - **REJECT ruthlessly:**
     - Ops & maintenance notices (e.g., SSH host key rotations, scheduled downtime, status alerts)
     - Incident status bulletins without technical root cause or postmortem details (e.g., `"Security Update Regarding X CI Systems"`)
     - Corporate PR, enterprise customer deals, hiring threads, politics, legal settlements, or novelty/trivia stories (`$3 shirt`)
     - Articles whose `articleText` could not be fetched (< 600 chars) unless the primary post itself is a concise technical announcement with verifiable specs

4. **Author bespoke Schema v2 Tech Deck entries (`/tmp/new-tech-decks.json`)**
   Write a JSON array of tech deck entries to `/tmp/new-tech-decks.json`. Each entry has:
   - Metadata: `id`, `sourceKind` (`"hackernews" | "lab_blog"`), `sourceName`, `title`, `url`, `discussionUrl` (required for `"hackernews"`), `articleDomain`, `authors`, `publishedDate`, `points`, `numComments`, `tags`, `githubRepo` (optional)
   - Embedded v2 `deck` (`arxivId` MUST equal `id`, `generatedAt`, `topic` in `"Agents" | "Video & 3D" | "LLMs" | "Vision" | "Systems" | "Robotics" | "AI Research"`, `paperTitle`, `kind`, `gist`, `builder`, and **4–8 `slides`** tailored to the story):

   ### Slide Grammar — Understand First, Proof Second
   **Phase 1: Plain-English Understanding (zero assumed knowledge)**
   1. `cover` *(required)*: Intriguing plain-English hook question or insight + human-readable `metric` (or crisp `overview` when non-quantitative). Never use an unexplained insider acronym as the hero stat.
   2. `compare` *(recommended Slide 2)*: Plain-English `The Problem` / `Before & After` contrast with a concrete everyday example and crisp 1-sentence `takeaway`.
   3. `steps` *(How It Works)*: 2–4 short, plain-English steps explaining *how it actually works* (mechanism, architecture, bug, or fix) without acronym soup.
   4. `bullets` *(optional — "What Happened" / "Key Outcomes")*: Plain-English summary of key outcomes, real-world impact, or notable community takeaways — placed **before** dense tables/screenshots when helpful, or omitted on tight 4–5 slide stories.

   **Phase 2: Evidence, Stats & Caveats**
   5. `visual` *(optional — ONLY verified non-logo, non-avatar `verifiedImages[]` URLs)* placed **after** the plain-English explanation, with a simple `lookAt` guide.
   6. `results` *(when real benchmarks/tables exist — omit arrows from `col.label` when `better` is set)* with plain-English heading, headers, and footnote.
   7. `catch` *(required)*: 1–3 grounded limitations/trade-offs in plain English + required `bestUsedWhen`.
   8. `outro` *(required)*: dark takeaway slide with **2–3 crisp, plain-English `points`** (the UI automatically attaches `Read Article`, `HN (N)`, and `Code` buttons).

   ### Hard Accuracy Rules
   - **Never invent** numbers, benchmarks, CVE IDs, kernel versions, or mechanisms. Every claim must come verbatim from `/tmp/pending-tech.json`.
   - **Avoid overclaim words:** `proves`, `proved`, `proof`, `guarantees`, `guaranteed`, `solves`, `solved`, `revolutionary`, `breakthrough`, `game-changing`, `reliably`, `always`, `never`.
   - **Zero raw LaTeX** outside `equation` slides (use Unicode `×`, `→`, `≤`, `−`).
   - **Never paste random HN comments** as the article summary.

5. **Validate strictly, merge, and clean temporary files**
   ```bash
   node scripts/validate-tech-decks.mjs --check /tmp/new-tech-decks.json --strict --verify-media
   node scripts/validate-tech-decks.mjs --merge /tmp/new-tech-decks.json && rm -f /tmp/pending-tech.json /tmp/new-tech-decks.json && node scripts/validate-tech-decks.mjs --strict
   ```
   Fix all errors and warnings before merging.

6. **Commit & push `data/tech-decks.json` to `origin main`**
   ```bash
   git add data/tech-decks.json && git commit -m "chore: update curated tech decks ($(date -u +%Y-%m-%d))" && git push origin main
   ```
   > `/api/tech-feed` on `https://quantafeed.com` fetches `data/tech-decks.json` straight from GitHub `main` (5-minute edge cache), so `quantafeed.com` updates automatically without needing a Cloudflare Pages rebuild.
