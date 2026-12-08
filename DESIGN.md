# Quanta Feed — Design System (v3)

**Aesthetic:** *Archival Stone & Signal Vermilion* — editorial 4:5 portrait paper decks with per-paper color palettes, benchmark tables, equations, and guided figures, paired with deep reproducibility specs (`Go Deeper` + `Side-by-Side SOTA Compare`).

## Color Tokens (`src/styles/tokens.css`)

| Role | Light (`[data-theme="light"]`) | Dark (`[data-theme="dark"]`) |
| --- | --- | --- |
| Canvas | `#f6f5f0` (Archival Stone) | `#0e0f11` (Matte Carbon) |
| Surface | `#ffffff` | `#15171a` |
| Subtle Surface / Hover | `#eeece4` / `#e5e2d7` | `#1d2025` / `#252930` |
| Hairline Border | `#ddd9ce` / `#bdb8a9` | `#282b31` / `#3c414b` |
| Primary Ink / Secondary / Muted | `#141413` / `#3f3e39` / `#65635b` | `#f3f2ec` / `#c8c6bc` / `#939188` |
| Accent (`--accent`) | `#d64218` (Signal Vermilion) | `#ff6a3d` |
| Dark Anchor (`--rail-bg`) | `#16171a` | `#0b0c0e` |

## 4:5 Editorial Slide System (Schema v2)

- **Portrait Container-Query Canvas (`.post-stage`):** `aspect-ratio: 4 / 5` with `container-type: inline-size`. Typography uses `cqw` `clamp()` scales so decks stay proportional across desktop (`520–560px`) and mobile without clipping or internal scrollbars.
- **Per-Paper Palettes (`getDeckPalette`):** Deterministic from topic hue + `arxivId` hash (`--deck-deep`, `--deck-paper`, `--deck-paper-alt`, `--deck-ink`, `--deck-glow`, `--deck-mark`, `--deck-hairline`). Dark anchor grounds (`cover`, `equation`, `outro`) alternate with tinted paper grounds (`compare`, `steps`, `results`, `visual`, `bullets`, `catch`).
- **Procedural Cover Art (`DeckCoverArt`):** Lightweight SVG motifs (`grid`, `orbit`, `halftone`, `contour`) faded softly behind `Source Serif 4` cover headlines and scoped `--deck-glow` hero metrics.
- **9 Slide Templates:** `cover`, `compare` (dashed before vs. dark after + italic takeaway), `steps` (vertical numbered timeline), `results` (spark-bar table with ↑/↓, highlighted winner row + badge, setup footnote), `equation` (blueprint KaTeX box + symbol glossary), `visual` (matte `#ffffff` exhibition plate + zoom + guided `lookAt` callout; videos with poster/`#t=0.1` + caption bar), `bullets`, `catch` (hollow-diamond caveats + `Best used when` callout), and `outro` (`Why it matters` + PDF/Code/arXiv/BibTeX/Compare pills).
- **Also Trending List:** Uncurated papers render below all curated decks as compact editorial rows (`title · org · arXiv:<id> · 1-line summary · PDF/Code/Go Deeper/Save`) instead of thin fallback carousels.
- **No Raw Page-1 PDF PNGs:** `cdn-thumbnails.huggingface.co` thumbnails are strictly blocked across the briefing extractor, validator, and curator scripts.

## Typography & Navigation

- **Serif Display:** `Source Serif 4 Variable` — slide headings, cover hooks, hero stats, step numerals, italic takeaways, and `Why it matters` points.
- **UI Sans:** `Source Sans 3 Variable` — feed prose, navigation, labels, tables, and action bars.
- **Technical Mono:** `JetBrains Mono Variable` — arXiv IDs, tabular result numbers, slide counters (`k / N`), indices, and BibTeX keys.
- **Feed-First Header:** Single `56px` sticky bar (`Feed` · `Radar` · `Saved`), global search (`/`), theme switcher, Data & Backup, Keyboard Shortcuts, and `+ Import`. Mobile (`<768px`) collapses primary tabs into a 3-button bottom navigation bar.
