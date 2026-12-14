---
name: update-paper-decks
description: Fetches today's uncached trending AI research papers from Hugging Face Daily Papers + full arXiv HTML (sections, result tables, equations, figures), authors true zero-background plain-English "Understand First, Proof Second" v2 editorial decks with flexible slide counts (5-14 slides based on what each paper needs), validates strictly and merges into data/daily-decks.json, and pushes to main so papers.quantafeed.com refreshes automatically.
---
# Update Daily Paper Decks (`papers.quantafeed.com`)

Automatically author and publish clear, **zero-background plain-English Schema v2** editorial briefing decks served on **Quanta Feed** (`https://papers.quantafeed.com/api/decks`) directly inside `/home/antigravity/harsh-mr/research-paper-tracker` — with zero external API keys.

## Editorial Philosophy: Complete Picture for a General Tech Reader — Understand First, Proof Second

- **Write for a smart general tech reader who has ZERO background in this specific AI/ML subfield.** They understand general software, APIs, GPUs, models, and prompts—so **never dumb down or gut the real technical mechanism**. Instead, give them the **complete picture** without opaque subfield acronyms (`GRPO`, `SFT`, `FP8`, `KV cache`, `VLA`, `WAM`, `EEF`, `RCR`, `TCB`, `MIR`, `gradient projection`, `backward pass`, `speculative decoding`) or disguised vague metaphors (*"sculpt noise"*, *"internal number map"*).
- **Target a complete, self-contained understanding by Slide 4.** Before showing figures, demo videos, or benchmark tables, anyone unfamiliar with the subfield must clearly grasp:
  1. **Context from scratch** (1–2 crisp sentences explaining what kind of model/task this is and what problem teams hit today).
  2. **Why old approaches break** (the exact bottleneck—e.g. black-box judges blocking gradients, global averaging blurring styles, or memory stalls).
  3. **The complete end-to-end mechanism** (concrete steps with zero hand-waving—how candidates are created, scored, compared, and updated).
  4. **Real evidence with context** (scannable headline metrics paired with the models, test scale, and baselines behind them).
- **Understand first, paper proof second — never vice versa.** Explain the context, mechanism, and headline outcomes *first*; then present the Author Demo video, clean figures, exact benchmark table, honest engineering trade-offs, and source links. (Both `validate-decks.mjs` and CI enforce this ordering and block Phase-1 jargon leaks.)
- **Flexible slide count (5–14 slides; never pad, never cramp).** Use exactly as many slides as the paper genuinely needs:
  - A straightforward paper may only need **5–6 slides**.
  - A typical empirical paper with a demo video/figure + table shines at **7–9 slides**.
  - A dense, unfamiliar concept can take an extra plain-English setup slide (**9–12+ slides**) rather than stripping out important details.

### Strict Zero-Jargon Translation Rule (Phase 1 & Caveats)
In **Slide 1 (`cover`)**, **Phase 1 (`compare`, `steps`, Phase-1 `bullets`)**, **`catch`**, and **`outro`**, NEVER leave niche ML/systems acronyms untranslated (and avoid vague pseudo-plain metaphors like *"sculpt noise"* or *"internal number map"*):
- `SFT` → *"supervised fine-tuning on curated examples"*
- `RL` / `GRPO` / `PPO` / `DPO` → *"reinforcement learning (trial-and-error practice scored by a reward/simulator)"*
- `gradient projection` / `backward pass` → *"steering training updates away from conflicting directions"* / *"end-to-end backpropagation through every step"*
- `latent space` / `feature space` → name what actually compares items (*"pretrained image encoder features"*, *"3D route coordinates"*)
- `speculative decoding` / `multi-token draft head` → *"drafting several words ahead at once and verifying them in one pass"*
- `FP8` / `BF16` / `quantization` → *"compact 8-bit math"*
- `VLA` / `WAM` / `EEF` / `RCR` / `KV cache` → describe what it actually does (*"vision-language robot policy"*, *"short-term attention memory"*)
- **Keep exact model/benchmark names (`FLUX.1-dev`, `Wan2.2`, `RoboTwin 2.0`, `Qwen3-4B`) with plain context** (e.g., *"on the Wan2.2 video generator"*, *"2,212 test prompts on FLUX.1-dev"*) so readers get both accessibility AND full technical precision!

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
   Write a JSON array of `PaperDeck` objects to `/tmp/new-decks.json`. Every deck renders on a **portrait editorial canvas** — choose **5–14 slides** naturally based on what the paper genuinely needs.

   ### Deck-Level Fields
   - `arxivId`: exact arXiv ID from `pending-papers.json`
   - `generatedAt`: current ISO-8601 UTC timestamp
   - `topic`: strictly `"Agents" | "Video & 3D" | "LLMs" | "Vision" | "Systems" | "Robotics" | "AI Research"`
   - `paperTitle`: **exact current arXiv title** (verbatim from `pending-papers.json`)
   - `kind`: `"empirical" | "benchmark" | "system" | "vision" | "survey" | "theory"`
   - `gist`: 1 clear summary sentence (`<= 280` chars) understandable to a general tech reader, naming the method by its paper name
   - `builder` *(required)*: `{ "code": "Open on GitHub (owner/repo)" | "Code announced (not yet released)" | "Paper only (no repo linked)" | "Link in paper (...)", "scope": "Eval suite, dataset scale & regime", "baseline": "Named prior baseline + delta", "catch": "Crisp primary constraint (<= 70 chars)" }`

   ### Slide Grammar — Complete Picture First, Proof Second

   **Phase 1: Complete Technical Story (General Tech Reader)**
   1. `cover` *(required)*: `{ "type": "cover", "tag": "Short Label", "heading": "Sharp hook (<= 90 chars)", "metric"?: { "value": "57.1%", "label": "Clear outcome (what was tested, zero mystery acronyms)", "baseline": "vs 15.0% for prior best Dream-1 (3.8× higher)" } }`
      - Keep Slide 1 sharp and curiosity-driven so readers swipe.
      - **Required for `empirical`/`benchmark`/`system`**: `metric` must state a clear outcome with a named comparison baseline.
      - For `vision`/`survey`/`theory` papers without quantitative evaluation, omit `metric` and label `tag` honestly.
   2. `compare` *(recommended Slide 2 — Context & Problem; UI renders a directional `↓` bridge and framed Mental Model box)*:
      - `{ "type": "compare", "tag": "Context & Problem", "heading": "Clear technical contrast", "setup"?: "1-2 sentence start-from-zero setup explaining the model family and task before the contrast", "before": { "label": "Today · ...", "text": "Exact technical bottleneck of current approaches (<= 240 chars)" }, "after": { "label": "<Method> · ...", "text": "Complete core idea without opaque subfield acronyms (<= 240 chars)" }, "takeawayLabel"?: "Mental Model", "takeaway": "One concrete analogy or takeaway" }`
      - **Critical Slide 2 rule:** Use `setup` whenever the domain needs 1–2 sentences of context from scratch, so an unfamiliar tech reader understands *what* is being solved before *why* the old way fails.
   3. `steps` *(How It Works — UI renders a connected vertical `1 → 2 → 3 → 4` timeline)*: `{ "type": "steps", "tag": "How It Works", "heading": "Complete end-to-end loop heading", "steps": [{ "title": "Concrete action title", "text": "Complete 1-2 sentence explanation of what happens and why, zero hand-waving (<= 210 chars)" }] }`
      - 2–4 numbered steps explaining the **full mechanism** (inputs, scoring/comparison, update trick) so a software engineer can mentally trace how it works.
   4. `bullets` *(optional — "What Happened"; UI renders high-contrast **Stat-Callout Cards** when `stat` is provided!)*: `{ "type": "bullets", "tag": "What Happened", "heading": "Headline summary of real outcomes", "bullets": [{ "stat"?: "2.4×", "lead": "Clear headline with model/domain context", "text": "Complete factual evidence: numbers, baseline, test scale, and plain description of what was measured (<= 200 chars)" }] }`
      - Whenever bullets report concrete quantitative gains (`2.4×`, `+45%`, `−33%`, `95.2%`), ALWAYS include a short `stat` (`<= 10` chars) so the card scans in 1 second while keeping complete evidence right beside it!

   **Phase 2: Paper Evidence & Proof (videos, readable figures, benchmark table, caveats)**
   5. `visual` *(optional — Author Demo video or clean Figure)*: `{ "type": "visual", "tag": "Author Demo" | "Figure 1", "heading": "Clear takeaway of what you're seeing", "mediaUrl": "https://...", "mediaKind": "image" | "video", "caption": "...", "lookAt": "1-sentence guide telling the reader exactly where to look" }`
      - Place **after** `compare`/`steps` so the reader already understands the mechanism.
      - Prefer author demo videos and clean, readable charts/diagrams; skip overcrowded wall-of-text figures.
   6. `results` *(required for `empirical`/`benchmark`/`system`)*: `{ "type": "results", "tag": "The Numbers" | "Results", "heading": "Clear headline explaining what was tested and the key win", "columns": [{ "label": "Score", "better": "higher" }, { "label": "GPU", "better": "lower" }], "rows": [{ "method": "FLUX.1-dev", "sublabel"?: "Untuned 12B base", "values": ["2.80", "—"] }, { "method": "+ FlowRDM (ours)", "values": ["3.20", "205h"], "highlight": true, "badge": "Best · −32% GPU" }], "takeawayLabel"?: "Why it's not reward hacking", "takeaway"?: "Clear 1-2 sentence explanation of setup + what the held-out check proves", "footnote"?: "...", "source": "Table 2" }`
      - Use **clear column headers** with explicit units (`205h`, `57.1%`, `2.75 km`), **1 single value per cell** (no `±` noise clutter or packed `a / b` cells — `DeckResultsTable` scales bars cleanly across single-value columns), optional `sublabel` roles (`Fastest baseline`, `Prior best quality`), and prefer a framed `takeawayLabel` + `takeaway` card explaining *why* the setup/held-out proof matters!
      - Omit arrows (`↑`/`↓`) from `col.label` when `better` is set. 2–6 rows, 1–3 columns, ≥1 highlighted row and ≥1 named baseline.
   7. `equation` *(rare, strictly optional)*: Include **only** when one compact equation genuinely *is* the paper's core insight. Skip ceremonial math.
   8. `catch` *(required — UI renders distinct amber `!` caveat badges and a highlighted dark `Best used when` box)*: `{ "type": "catch", "tag": "The Catch", "heading": "Honest engineering trade-offs", "limitations": [{ "lead": "Clear trade-off headline", "text": "Complete grounded engineering constraint without opaque acronyms" }], "bestUsedWhen": "Best used when ..." }`
   9. `outro` *(required)*: `{ "type": "outro", "tag": "Takeaways", "heading": "Why it matters", "points": ["...", "..."] }` (2–3 crisp, concrete takeaways)

   ### Hard Accuracy & Quality Rules
   - **Plain English never means guessing:** **Never invent** numbers, baselines, repos, examples, or limitations. Every number and factual claim must come verbatim from `pending-papers.json`.
   - **Preserve hedges & exact units:** `"can correspond"` ≠ `"reliably forecasts"`; always state what a speedup or memory cut is measured against.
   - **No overclaim words:** avoid `proves`, `proved`, `proof`, `guarantees`, `guaranteed`, `solves`, `solved`, `revolutionary`, `breakthrough`, `game-changing`, `reliably`, `always`, `never`.
   - **Expand any remaining non-standard acronym** on first use (`"JEPA (Joint-Embedding Predictive Architecture)"`) — and better yet, replace it with plain words!
   - **Match heading counts to items:** if a heading says `"3-Step Method"`, the slide must have 3 items.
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