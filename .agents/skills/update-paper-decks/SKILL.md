---
name: update-paper-decks
description: Fetches today's uncached trending AI research papers from Hugging Face Daily Papers + full arXiv HTML (sections, result tables, equations, figures), authors plain-English "Understand First, Proof Second" v2 editorial decks with flexible slide counts (5-11 slides based on what each paper needs), validates strictly and merges into data/daily-decks.json, and pushes to main so papers.quantafeed.com refreshes automatically.
---
# Update Daily Paper Decks (`papers.quantafeed.com`)

Automatically author and publish clear, plain-English **Schema v2** editorial briefing decks served on **Quanta Feed** (`https://papers.quantafeed.com/api/decks`) directly inside `/home/antigravity/harsh-mr/research-paper-tracker` — with zero external API keys.

## Editorial Philosophy: Understand First, Proof Second

- **Assume zero background knowledge.** Write as if explaining the paper over coffee to a smart, curious reader who has *never* heard of this subfield before. Never write like a compressed arXiv abstract.
- **Target at least 40–60% genuine understanding by the middle of the deck.** After reading the first few slides (before seeing raw tables, videos, or formulas), any reader should easily be able to explain: **(1) what problem the paper tackles, (2) how the idea works, and (3) what happened.**
- **Simple language first, paper proof second — not vice versa.** Explain the idea, steps, and human-level outcome *first*; then show the paper's demo video, figures, benchmark statistics, caveats, and source links.
- **Flexible slide count (5–11 slides; never pad).** Give each paper only the slides it genuinely needs. A focused survey or straightforward idea may only need **5–6 slides**; a paper with a great demo video, readable figure, and rich benchmarks might need **7–10 slides**. Never invent filler slides to hit a target count.
- **Concrete examples beat insider jargon.** Replace niche acronyms with plain everyday words (*"robot arm move"* instead of `EEF`, *"vision-language robot models"* instead of `VLAs`). Keep domain acronyms to a minimum (0–3 per deck), define any essential term in plain English, and ground abstract ideas in a concrete everyday example from the paper.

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
   Write a JSON array of `PaperDeck` objects to `/tmp/new-decks.json`. Every deck renders on a **4:5 portrait editorial canvas** — choose **5–11 slides** naturally based on what the paper needs (5–12 allowed by the validator). Never pad slides; only include slides backed by real paper content.

   ### Deck-Level Fields
   - `arxivId`: exact arXiv ID from `pending-papers.json`
   - `generatedAt`: current ISO-8601 UTC timestamp
   - `topic`: strictly `"Agents" | "Video & 3D" | "LLMs" | "Vision" | "Systems" | "Robotics" | "AI Research"`
   - `paperTitle`: **exact current arXiv title** (verbatim from `pending-papers.json`)
   - `kind`: `"empirical" | "benchmark" | "system" | "vision" | "survey" | "theory"`
   - `gist`: 1 plain-English summary sentence (`<= 280` chars) naming the method by its paper name, understandable without domain jargon
   - `builder` *(required)*: `{ "code": "Open on GitHub (owner/repo)" | "Code announced (not yet released)" | "Paper only (no repo linked)" | "Link in paper (...)", "scope": "Eval suite, dataset scale & regime", "baseline": "Named prior baseline + delta", "catch": "Crisp plain-English primary constraint (<= 70 chars)" }`

   ### Slide Grammar — Understand First, Proof Second (adapt slide count to each paper)

   **Phase 1: Plain-English Understanding (zero assumed knowledge)**
   1. `cover` *(required)*: `{ "type": "cover", "tag": "Short Label", "heading": "Intriguing plain-English hook question or insight (<= 90 chars)", "metric"?: { "value": "57.1%", "label": "Human-readable outcome & what it tests", "baseline": "vs 15.0% for Dream-1 (3.8× higher)" } }`
      - Keep Slide 1 sharp and curiosity-driven so readers want to swipe!
      - **Required for `empirical`/`benchmark`/`system`**: `metric` must be a **human-understandable outcome** (success rate, speedup, accuracy, cost cut) with a clear comparison — never a cryptic raw score with no scale or insider-only acronyms.
      - For `vision`/`survey`/`theory` papers with no quantitative evaluation, omit `metric` and label `tag` honestly (e.g. `"Survey Paper"` or `"Vision Paper"`).
   2. `compare` *(recommended Slide 2)*: `{ "type": "compare", "tag": "The Problem" | "Before & After", "heading": "Simple plain-English contrast", "before": { "label": "Old Way ...", "text": "Plain-English problem with a concrete everyday example (<= 175 chars)" }, "after": { "label": "New Way ...", "text": "Plain-English idea with a concrete example (<= 175 chars)" }, "takeaway": "One simple sentence summarizing the core shift" }`
   3. `steps` *(How It Works)*: `{ "type": "steps", "tag": "How It Works", "heading": "Simple plain-English heading", "steps": [{ "title": "Short plain-English title", "text": "1 crisp sentence in everyday words (<= 145 chars)" }] }`
      - 2–4 numbered steps explaining *how they actually did it* in everyday English. Avoid packing 3 technical sub-clauses or acronym chains into one step.
   4. `bullets` *(optional — "What Happened" / "The Outcome")*: `{ "type": "bullets", "tag": "What Happened", "heading": "Plain-English outcome summary", "bullets": [{ "lead": "2-4 plain words", "text": "Simple human-scale result (<= 140 chars)" }] }`
      - Summarize the main real-world outcome in simple terms **before** showing raw benchmark tables or figures. Omit on short 5–6 slide decks where the results table or visual immediately tells the story clearly.

   **Phase 2: Paper Evidence & Proof (videos, readable figures, stats, caveats)**
   5. `visual` *(optional — Author Demo video or clean Figure)*: `{ "type": "visual", "tag": "Author Demo" | "Figure 1", "heading": "Plain-English takeaway of what you're seeing", "mediaUrl": "https://...", "mediaKind": "image" | "video", "caption": "...", "lookAt": "Simple 1-sentence guide telling the reader where to look" }`
      - Place **after** the plain-English explanation so the reader already understands the concept!
      - Prefer author demo videos and clean, readable charts/diagrams. Skip overcrowded multi-panel figures with microscopic text unless they are genuinely legible or clearly explained.
   6. `results` *(required for `empirical`/`benchmark`/`system`)*: `{ "type": "results", "tag": "The Numbers" | "Results", "heading": "Plain-English headline naming what was tested", "columns": [{ "label": "Success (%)", "better": "higher" }], "rows": [{ "method": "Named baseline", "values": ["15.0%"] }, { "method": "This paper", "values": ["57.1%"], "highlight": true, "badge": "3.8× higher" }], "footnote": "Plain-English setup & dataset context", "source": "Table 5" }`
      - 2–6 rows, 1–3 value columns, **at least 1 highlighted row and 1 named baseline row**. Numbers copied verbatim from the paper's tables/text.
      - Spell out acronyms in the heading/footnote so the table makes sense on its own. Omit arrows (`↑`/`↓`) from `col.label` when `better` is set (the UI renders them).
      - For benchmark papers, **name the actual top evaluated models**.
   7. `equation` *(rare, strictly optional)*: `{ "type": "equation", "tag": "The Formula", "heading": "...", "latex": "KaTeX-valid display LaTeX", "meaning": "1-sentence plain-English meaning", "symbols": [{ "symbol": "LaTeX", "text": "Plain-English meaning" }] }` (2–5 symbols)
      - Include **only** when one compact equation genuinely *is* the paper's core insight. Never add ceremonial equations that merely restate prose in math notation.
   8. `catch` *(required)*: `{ "type": "catch", "tag": "The Catch", "heading": "Plain-English caveats", "limitations": [{ "lead": "2-4 plain words", "text": "Grounded limitation in everyday English" }], "bestUsedWhen": "Best used when ..." }`
      - 1–3 grounded limitations drawn from the paper's Limitations/Conclusion; never list an advertised feature as a limitation.
   9. `outro` *(required)*: `{ "type": "outro", "tag": "Takeaways", "heading": "Why it matters", "points": ["...", "..."] }` (2–3 crisp, plain-English points situating why the paper matters)

   ### Hard Accuracy & Quality Rules
   - **Plain English never means guessing:** **Never invent** numbers, baselines, repos, examples, or limitations. Every number and factual claim must come verbatim from `pending-papers.json` (tables/sections/abstract).
   - **Preserve hedges & exact units:** `"can correspond"` ≠ `"reliably forecasts"`; `"sparse-attention kernel TFLOP/s"` ≠ `"end-to-end decode speedup"`; always state what a speedup or memory cut is measured against.
   - **No overclaim words:** avoid `proves`, `proved`, `proof`, `guarantees`, `guaranteed`, `solves`, `solved`, `revolutionary`, `breakthrough`, `game-changing`, `reliably`, `always`, `never`.
   - **Avoid acronym overload:** Prefer plain words over acronyms. Whenever a non-standard acronym must appear, expand it on first use (`"JEPA (Joint-Embedding Predictive Architecture)"`).
   - **Match heading counts to items:** if a heading says `"3-Step Method"`, the slide must have 3 items corresponding to those 3 steps.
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