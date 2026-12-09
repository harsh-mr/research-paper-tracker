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

- **Unified Theme-Native Slide Canvas (`.post-stage` & `.inshorts-stage`):** Every slide in a deck shares one cohesive theme ground — warm archival paper (`#faf9f5`) in Light Mode and matte obsidian (`#101217`) in Dark Mode — paired with calm elevated surfaces (`--slide-card`, `--slide-card-elevated`), whisper-thin hairlines, and a single per-paper topic accent (`--deck-accent`) reserved for numbered indices (`01 02 03`), hero metrics, active progress segments, highlighted winners, and links.
- **Zero-Trap Mobile Cards View & Balanced Vertical Rhythm:** Cards view (`.inshorts-scroller`) keeps all slides strictly `overflow: hidden` with density-aware typography (`.post-slide--dense`, `.post-slide--very-dense`) and `overscroll-behavior-x: contain` on `.post-carousel-track`, eliminating inner vertical scroll traps so vertical swipes always advance to the next card and horizontal swipes smoothly step across slides. Every slide fills its height cleanly without bottom dead space — `compare`, `catch`, and `outro` pair a vertically centered `.post-slide-body` with bottom-anchored takeaways/callouts/links, `steps` and `bullets` span the canvas in hairline-ruled `flex: 1` bands, `results` and `equation` anchor their footnotes/glossaries at the bottom, and `cover` displays a 1-sentence gist beneath the hero metric.
- **Aligned Running-Head Chrome:** Every slide opens with a clean uppercase monospace tag on the left (`TAKEAWAYS`, `BEFORE & AFTER`, `HOW IT WORKS`) aligned with a zero-padded counter (`02 / 09`) on the right.
- **Procedural Cover Art (`DeckCoverArt`):** Whisper-subtle SVG motifs (`grid`, `orbit`, `halftone`, `contour`) tinted in `--deck-accent` behind bold cover headlines and tabular hero metrics.
- **9 Slide Templates:** `cover` (headline + tabular metric + concise gist + bottom paper byline), `compare` (calm recessed before vs. accent-tinted elevated after + bottom-anchored takeaway), `steps` (hairline-ruled mono numbered bands), `results` (spark-bar table with ↑/↓, elevated accent-tinted winner row + badge, bottom-anchored setup footnote), `equation` (recessed blueprint KaTeX card + bottom-anchored symbol glossary), `visual` (soft matte exhibition plate + zoom + guided `lookAt` callout; videos with poster/`#t=0.1` + theme-matched caption bar), `bullets` (hairline-ruled mono numbered bands), `catch` (mono numbered caveats + bottom-anchored elevated `Best used when` callout), and `outro` (numbered `Why it matters` takeaways + bottom-anchored structured `Paper / Code / HN` links card + quiet action pills).
- **Also Trending List:** Uncurated papers render below all curated decks as compact editorial rows (`title · org · arXiv:<id> · 1-line summary · PDF/Code/Go Deeper/Save`) instead of thin fallback carousels.
- **No Raw Page-1 PDF PNGs:** `cdn-thumbnails.huggingface.co` thumbnails are strictly blocked across the briefing extractor, validator, and curator scripts.

## Typography & Navigation

- **UI & Slide Sans:** `Source Sans 3 Variable` — crisp bold slide headings, cover hooks, numbered takeaways, feed prose, navigation, labels, tables, and action bars.
- **Editorial Serif:** `Source Serif 4 Variable` — Library, Radar, Go Deeper drawer titles, and archival headers.
- **Technical Mono:** `JetBrains Mono Variable` — arXiv IDs, hero metrics, tabular result numbers, slide counters (`02 / 09`), numbered indices (`01 02 03`), structured source URLs, and BibTeX keys.
- **Feed-First Header:** Single `56px` sticky bar (`Feed` · `Radar` · `Saved`), global search (`/`), theme switcher, Data & Backup, Keyboard Shortcuts, and `+ Import`. Mobile (`<768px`) collapses primary tabs into a 3-button bottom navigation bar.
