---
name: update-paper-decks
description: Fetches today's uncached trending AI research papers from Hugging Face Daily Papers + full arXiv HTML (sections, result tables, equations, figures), authors rich 8-12 slide v2 editorial decks (cover, before/after compare, guided figures, numbered steps, equations, benchmark tables with baselines, limitations + best-used-when, why-it-matters outro), validates strictly and merges into data/daily-decks.json, and pushes to main so papers.quantafeed.com refreshes automatically.
---
# Update Daily Paper Decks (`papers.quantafeed.com`)

Automatically author and publish rich **Schema v2** editorial briefing decks (8–12 slides) served on **Quanta Feed** (`https://papers.quantafeed.com/api/decks`) directly inside `/home/antigravity/harsh-mr/research-paper-tracker` — with zero external API keys.

## Workflow

1. **Sync `main` branch**
   In `/home/antigravity/harsh-mr/research-paper-tracker`:
   ```bash
   git checkout main && git pull --ff-only origin main
   ```

2. **Fetch uncached trending AI papers + tables, equations, sections & verified figures**
   ```bash
   node scripts/fetch-papers-for-decks.mjs --limit 20 --out /tmp/pending-papers.json
   ```
   - The script skips pure non-AI categories (e.g. `math.*`, `q-bio.*`, `physics.*` unless cross-listed with `cs.*` / `stat.ML` / `eess.*`) and reports `skipped`.
   - Use `--ids 2612.04464,...` when refreshing specific existing decks.
   - If `pendingCount === 0`, remove `/tmp/pending-papers.json` and stop — report that all current trending AI papers are already cached.

3. **Read `/tmp/pending-papers.json` carefully**
   Inspect each paper's `arxivId`, `paperTitle` (exact current arXiv title), `categories`, `sections` (`abstract`, `introContributions`, `method`, `results`, `limitations`, `conclusion`), `tables` (parsed result tables with captions/headers/rows), `equations` (LaTeX), `authorMediaUrls`, and `verifiedFigures` (HTTP 200 verified URLs + captions).

4. **Author bespoke Schema v2 `PaperDeck` entries (`/tmp/new-decks.json`)**
   Write a JSON array of `PaperDeck` objects to `/tmp/new-decks.json`. Every deck renders on a **4:5 portrait editorial canvas** — aim for **8–11 slides** (7–12 allowed; ≥ 6 for `vision`/`survey`/`theory` papers). Never pad slides; only include slides backed by real paper content.

   ### Deck-Level Fields
   - `arxivId`: exact arXiv ID from `pending-papers.json`
   - `generatedAt`: current ISO-8601 UTC timestamp
   - `topic`: strictly `"Agents" | "Video & 3D" | "LLMs" | "Vision" | "Systems" | "Robotics" | "AI Research"`
   - `paperTitle`: **exact current arXiv title** (verbatim from `pending-papers.json`)
   - `kind`: `"empirical" | "benchmark" | "system" | "vision" | "survey" | "theory"`
   - `gist`: 1 plain-English summary sentence (`<= 280` chars) naming the method by its paper name
   - `builder` *(required)*: `{ "code": "Open on GitHub (owner/repo)" | "Code announced (not yet released)" | "Paper only (no repo linked)" | "Link in paper (...)", "scope": "Eval suite, dataset scale & regime", "baseline": "Named prior baseline + delta", "catch": "Crisp primary constraint (<= 70 chars)" }`

   ### Recommended Slide Grammar (adapt to each paper)
   1. `cover`: `{ "type": "cover", "tag": "Short Label", "heading": "Plain-English hook question or insight (<= 90 chars)", "metric"?: { "value": "86.0%", "label": "Outcome metric & scope", "baseline": "vs 79.7% for GENMO" } }`
      - **Required for `empirical`/`benchmark`/`system`**: `metric` must be an **outcome** (accuracy, success rate, speedup, FID) with an explicit `baseline` — not model size or dataset hours unless no outcome exists.
      - For `vision`/`survey`/`theory` papers with no quantitative evaluation, omit `metric` and label `tag` honestly (e.g. `"Vision Paper"`).
   2. `compare`: `{ "type": "compare", "tag": "Before & After", "heading": "...", "before": { "label": "...", "text": "..." }, "after": { "label": "...", "text": "..." }, "takeaway": "One crisp italic sentence" }`
   3. `visual` (overview figure or author demo video): `{ "type": "visual", "tag": "Figure 1" | "Author Demo", "heading": "...", "mediaUrl": "https://...", "mediaKind": "image" | "video", "caption": "...", "lookAt": "Guided-gaze sentence telling the reader where to look (e.g. 'Follow the bottom branch: ...')" }`
   4. `steps`: `{ "type": "steps", "tag": "How It Works", "heading": "...", "steps": [{ "title": "Verb-first title", "text": "<= 150 chars" }] }` (2–4 numbered steps; if the paper names its stages, list those exact stages in order)
   5. `equation` *(optional, only when one equation is central)*: `{ "type": "equation", "tag": "The Equation", "heading": "...", "latex": "KaTeX-valid display LaTeX", "meaning": "1-sentence plain-English meaning", "symbols": [{ "symbol": "LaTeX", "text": "Plain-English meaning" }] }` (2–5 symbols)
   6. `results` *(required for `empirical`/`benchmark`/`system`)*: `{ "type": "results", "tag": "Results", "heading": "...", "columns": [{ "label": "Success ↑", "better": "higher" }], "rows": [{ "method": "Named baseline", "values": ["79.7%"] }, { "method": "This paper", "values": ["86.0%"], "highlight": true, "badge": "+6.3 pts" }], "footnote": "Dataset, model, setup", "source": "Table 2" }`
      - 2–6 rows, 1–3 value columns, **at least 1 highlighted row and 1 named baseline row**. Numbers copied verbatim from the paper's tables/text.
      - For benchmark papers, **name the actual top evaluated models** (e.g. `Claude Fable 5.2`, `Gemini 4 Carbon`).
   7. `visual` *(optional results plot / second figure)* with `lookAt`
   8. `bullets` *(optional, 2–4 extra findings/ablations)*: `{ "type": "bullets", "tag": "...", "heading": "...", "bullets": [{ "lead": "2-4 words", "text": "<= 140 chars" }] }`
   9. `catch`: `{ "type": "catch", "tag": "The Catch", "heading": "...", "limitations": [{ "lead": "...", "text": "..." }], "bestUsedWhen": "Best used when ..." }` (1–3 grounded limitations drawn from the paper's Limitations/Conclusion; never list an advertised feature as a limitation)
   10. `outro`: `{ "type": "outro", "tag": "Takeaways", "heading": "Why it matters", "points": ["...", "...", "..."] }` (2–3 sober, concrete points situating the paper in the field)

   ### Hard Accuracy & Quality Rules
   - **Never invent** numbers, baselines, repos, or limitations. Every number must come verbatim from `pending-papers.json` (tables/sections/abstract).
   - **Preserve hedges & exact units:** `"can correspond"` ≠ `"reliably forecasts"`; `"sparse-attention kernel TFLOP/s"` ≠ `"end-to-end decode speedup"`; always state what a speedup or memory cut is measured against.
   - **No overclaim words:** avoid `proves`, `proof`, `guarantees`, `solves`, `revolutionary`, `breakthrough`, `game-changing`, `reliably`, `always`, `never`.
   - **Expand non-standard acronyms** on first use (`"JEPA (Joint-Embedding Predictive Architecture)"`).
   - **Match heading counts to items:** if a heading says `"3-Stage Recipe"`, the slide must have 3 items corresponding to those 3 stages.
   - **Verified visuals only:** `mediaUrl` MUST come verbatim from `verifiedFigures[].url` or `authorMediaUrls[]`. Never use `cdn-thumbnails.huggingface.co`.
   - **Zero raw LaTeX outside `equation` slides:** use Unicode (`×`, `→`, `≤`, `↑`, `↓`).

5. **Validate strictly, merge, and clean temporary files**
   ```bash
   node scripts/validate-decks.mjs --check /tmp/new-decks.json --strict --verify-media
   node scripts/validate-decks.mjs --merge /tmp/new-decks.json && rm -f /tmp/pending-papers.json /tmp/new-decks.json && node scripts/validate-decks.mjs
   ```
   Fix all validation errors and warnings before merging.

6. **Commit & push `data/daily-decks.json` to `origin main`**
   ```bash
   git add data/daily-decks.json && git commit -m "chore: update daily paper decks ($(date -u +%Y-%m-%d))" && git push origin main
   ```
   > `/api/decks` on `https://papers.quantafeed.com` fetches `data/daily-decks.json` straight from GitHub `main` (5-minute edge cache), so `papers.quantafeed.com` updates automatically without needing a Cloudflare Pages rebuild.

7. **Report concisely**
   List the count of added/updated decks and each paper's `paperTitle`, `arxivId`, topic, kind, and slide count.