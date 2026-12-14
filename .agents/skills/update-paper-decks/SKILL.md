---
name: update-paper-decks
description: Fetches today's uncached trending AI research papers from Hugging Face Daily Papers + full arXiv HTML (sections, result tables, equations, figures), authors true zero-background plain-English "Understand First, Proof Second" v2 editorial decks with flexible slide counts (5-14 slides based on what each paper needs), validates strictly and merges into data/daily-decks.json, and pushes to main so papers.quantafeed.com refreshes automatically.
---
# Update Daily Paper Decks (`papers.quantafeed.com`)

Automatically author and publish clear, **zero-background plain-English Schema v2** editorial briefing decks served on **Quanta Feed** (`https://papers.quantafeed.com/api/decks`) directly inside `/home/antigravity/harsh-mr/research-paper-tracker` — with zero external API keys.

## Editorial Philosophy: Zero Background Assumed — Understand First, Proof Second

- **Write for a smart reader who has ZERO background in AI/ML.** Imagine explaining the paper to a curious friend who has never trained a neural network, never read an arXiv paper, and has no idea what `GRPO`, `SFT`, `FP8`, `latent space`, `gradient projection`, `backward pass`, `speculative decoding`, `VLA`, `WAM`, `EEF`, `KV cache`, `perplexity`, or `ablation` mean.
- **Target 40–60% genuine understanding by Slide 4.** Before showing figures, demo videos, or raw benchmark tables, any reader must easily understand:
  1. **What this topic even is** (defined from scratch in 1 simple sentence — never jump straight into `"Questioner/Solver"` or `"flow matching"` without explaining what it is!).
  2. **What problem is broken today** (grounded in a concrete everyday example or analogy).
  3. **How the new idea works** (simple everyday steps — zero ML jargon!).
  4. **What happened** (plain-English human-scale outcome).
- **Simple language first, paper proof second — never vice versa.** Explain the concept, problem, steps, and real-world outcome *first*; then present the paper's Author Demo video, clean figures, exact benchmark table, honest caveats, and source links.
- **Flexible slide count (5–14 slides; never pad, never cramp).** Use exactly as many slides as the paper genuinely needs:
  - A straightforward paper may only need **5–6 slides**.
  - A typical empirical paper with a demo video/figure + table shines at **7–9 slides**.
  - A dense, unfamiliar concept can take an extra plain-English setup slide (**9–12+ slides**) rather than cramming jargon into one card.

### Strict Zero-Jargon Translation Rule (Phase 1 & Caveats)
In **Slide 1 (`cover`)**, **Phase 1 (`compare`, `steps`, plain-English `bullets`)**, **`catch`**, and **`outro`**, NEVER leave ML/systems insider terms untranslated. Translate them into everyday English:
- `SFT` / `fine-tune` → *"teach the AI using ~2,000 good examples"*
- `RL` / `GRPO` / `PPO` / `DPO` → *"let the AI practice by trial and error, rewarded when it succeeds"*
- `gradient update` / `gradient projection` / `backward pass` → *"a training adjustment"* / *"steer the training update in a safer direction"* / *"training math"*
- `latent space` / `feature space` / `embeddings` → *"the AI's internal number map of images/text"*
- `speculative decoding` / `multi-token draft head` → *"guessing several words ahead at once to run faster"*
- `FP8` / `BF16` / `quantization` → *"shrinking the AI's numbers to run faster on smaller hardware"*
- `zero-shot` → *"on brand-new tasks it never practiced"*
- `ablation` → *"removing one piece to test if it really helped"*
- `autoregressive` / `tokens` → *"writing one word/piece at a time"* / *"words"*
- `VLA` / `WAM` / `EEF` / `RCR` / `MMD` / `KV cache` → describe what it actually does in plain words (*"vision-language robot models"*, *"robot hand position"*, *"short inline notes"*, *"short-term memory cache"*).
- **Keep exact benchmark/model names (`API-Bank`, `ZebraLogic`, `RoboTwin 2.0`, `Qwen3-4B`, `FLUX.1-dev`) in the `results` rows/footnote and `builder` metadata** so researchers retain 100% precision without blocking newcomers in Slides 1–4!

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
   Write a JSON array of `PaperDeck` objects to `/tmp/new-decks.json`. Every deck renders on a **4:5 portrait editorial canvas** — choose **5–14 slides** naturally based on what the paper genuinely needs.

   ### Deck-Level Fields
   - `arxivId`: exact arXiv ID from `pending-papers.json`
   - `generatedAt`: current ISO-8601 UTC timestamp
   - `topic`: strictly `"Agents" | "Video & 3D" | "LLMs" | "Vision" | "Systems" | "Robotics" | "AI Research"`
   - `paperTitle`: **exact current arXiv title** (verbatim from `pending-papers.json`)
   - `kind`: `"empirical" | "benchmark" | "system" | "vision" | "survey" | "theory"`
   - `gist`: 1 plain-English summary sentence (`<= 280` chars) understandable with zero AI background, naming the method by its paper name
   - `builder` *(required)*: `{ "code": "Open on GitHub (owner/repo)" | "Code announced (not yet released)" | "Paper only (no repo linked)" | "Link in paper (...)", "scope": "Eval suite, dataset scale & regime", "baseline": "Named prior baseline + delta", "catch": "Crisp plain-English primary constraint (<= 70 chars)" }`

   ### Slide Grammar — Start From Zero, Understand First, Proof Second

   **Phase 1: Zero-Background Plain-English Understanding**
   1. `cover` *(required)*: `{ "type": "cover", "tag": "Short Plain Label", "heading": "Intriguing everyday-English hook (<= 90 chars)", "metric"?: { "value": "57.1%", "label": "Plain-English outcome (what was tested, zero mystery acronyms)", "baseline": "vs 15.0% for prior best Dream-1 (3.8× higher)" } }`
      - Keep Slide 1 sharp and curiosity-driven so readers swipe!
      - **Required for `empirical`/`benchmark`/`system`**: `metric` must be a **human-readable outcome** (success rate, speedup, accuracy, cost cut) that makes sense immediately without knowing niche benchmark names.
      - For `vision`/`survey`/`theory` papers without quantitative evaluation, omit `metric` and label `tag` honestly.
   2. `compare` *(recommended Slide 2 — Start From Zero + The Problem)*:
      - `{ "type": "compare", "tag": "The Problem", "heading": "Simple everyday contrast", "before": { "label": "Old Way ...", "text": "Briefly define the basic setup from scratch + concrete problem (<= 180 chars)" }, "after": { "label": "New Way ...", "text": "Plain-English core idea with zero ML jargon (<= 180 chars)" }, "takeaway": "One simple everyday takeaway or analogy" }`
      - **Critical Slide 2 rule:** Never assume the reader already knows what the topic is! If the paper is about self-play, flow models, 3D Gaussian splats, or robot policies, open `before.text` with a 6-word plain explanation of how it works today before stating what goes wrong.
   3. `steps` *(How It Works)*: `{ "type": "steps", "tag": "How It Works", "heading": "Plain-English heading", "steps": [{ "title": "Short everyday title", "text": "1 simple sentence in everyday English, zero ML jargon (<= 145 chars)" }] }`
      - 2–4 numbered steps explaining *how they actually did it* so a non-specialist genuinely gets the mechanism.
   4. `bullets` *(optional — "What Happened")*: `{ "type": "bullets", "tag": "What Happened", "heading": "Plain-English outcome summary", "bullets": [{ "lead": "2-4 plain words", "text": "Clear real-world result without insider terms (<= 140 chars)" }] }`
      - Bridge the reader into the numbers with 2–3 clear outcomes before showing figures/tables. Omit on compact 5–6 slide decks where the visual + results table immediately tell the story.

   **Phase 2: Paper Evidence & Proof (videos, readable figures, stats, caveats)**
   5. `visual` *(optional — Author Demo video or clean Figure)*: `{ "type": "visual", "tag": "Author Demo" | "Figure 1", "heading": "Plain-English takeaway of what you're seeing", "mediaUrl": "https://...", "mediaKind": "image" | "video", "caption": "...", "lookAt": "Simple 1-sentence guide telling the reader where to look" }`
      - Place **after** the plain-English explanation so the reader already knows what they're looking at.
      - Prefer author demo videos and clean, readable charts/diagrams; skip overcrowded wall-of-text figures.
   6. `results` *(required for `empirical`/`benchmark`/`system`)*: `{ "type": "results", "tag": "The Numbers" | "Results", "heading": "Plain-English headline explaining what was tested", "columns": [{ "label": "Tool Use (%)", "better": "higher" }], "rows": [{ "method": "Named baseline", "values": ["56.6%"] }, { "method": "This paper", "values": ["61.2%"], "highlight": true, "badge": "+4.6 pts" }], "footnote": "Exact benchmark names (e.g., API-Bank, ZebraLogic), setup & table source", "source": "Table 2" }`
      - Use **plain-English column headers** (`Tool Use (%)`, `Logic Puzzles (%)`, `Success (%)`) instead of cryptic benchmark codes, and keep cell values clean (avoid noisy `±` intervals in tight cells — note sampling variance and exact benchmark names in `footnote`).
      - Omit arrows (`↑`/`↓`) from `col.label` when `better` is set. 2–6 rows, 1–3 columns, ≥1 highlighted row and ≥1 named baseline. Numbers copied accurately from the paper.
   7. `equation` *(rare, strictly optional)*: Include **only** when one compact equation genuinely *is* the paper's core insight. Skip ceremonial math.
   8. `catch` *(required)*: `{ "type": "catch", "tag": "The Catch", "heading": "Honest limits in plain English", "limitations": [{ "lead": "2-4 plain words", "text": "Grounded limitation in everyday English" }], "bestUsedWhen": "Best used when ..." }`
   9. `outro` *(required)*: `{ "type": "outro", "tag": "Takeaways", "heading": "Why it matters", "points": ["...", "..."] }` (2–3 crisp, plain-English points anyone can repeat back)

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