# Design System — Offprint

## Visual Direction

**Archival Observatory / Technical Journal Monograph** in Impeccable **Operate** mode: high-clarity workspace surfaces paired with a deep Prussian slate navigation rail and tabular index discipline. Designed for extended research scanning, triage, and Markdown note synthesis without visual noise or decorative chrome.

## Palette Tokens (`src/styles/tokens.css`)

### Prussian Left Rail
- `--rail-bg: #11222c` — primary navigation backdrop
- `--rail-surface: #182f3d` — active navigation item surface
- `--rail-hover: #1e394a` — hover state surface
- `--rail-border: rgba(210, 228, 238, 0.12)` — structural dividers
- `--rail-ink: #ebf1f4` — primary rail text
- `--rail-muted: #9eb7c5` — section headers and counts
- `--rail-accent: #45c4d4` — unread radar count and active indicators

### Workspace Surfaces & Ink
- `--canvas: #f3f6f7` — mineral alabaster page canvas
- `--surface: #ffffff` — register panels, editors, and modals
- `--surface-subtle: #edf2f4` — toolbars, filter strips, and table headers
- `--surface-hover: #e4ecf0` — hover elevation
- `--border: #d5dfe4` · `--border-strong: #b4c4cd` — crisp hairline dividers
- `--ink: #132028` — primary body & heading graphite ink
- `--ink-secondary: #3f5360` — authors, abstracts, and metadata labels
- `--ink-muted: #526673` — timestamps, placeholders, and counts (all ≥ 4.5:1 AA contrast)
- `--accent: #0b707b` · `--accent-hover: #085962` · `--accent-soft: #e2f3f5` — primary mineral teal action color

### Semantic Status & Priority Tokens
- `to_read`: `#1b5391` on `#ebf3fc`
- `reading`: `#0a646e` on `#e2f4f6`
- `skimmed`: `#7d4f07` on `#fdf2dc`
- `done`: `#18603b` on `#e5f4ec`
- Priority `high`: `#a42e1d` on `#fdece9` · `medium`: `#7d4f07` on `#fdf2dc` · `low`: `#4b5e6b` on `#edf2f4`
- Star rating gold: `#c4831d`

## Typography

Self-hosted via Fontsource (`src/main.tsx`):
- **Body & UI (`--font-sans`)**: `Source Sans 3 Variable` (`15px`, line-height `1.5`)
- **Paper Titles & Monograph Headings (`--font-serif`)**: `Source Serif 4 Variable`
- **Identifiers, Categories, Dates & BibTeX (`--font-mono`)**: `JetBrains Mono Variable` with `font-variant-numeric: tabular-nums`

Readable measure (`65–72ch`) is enforced in paper abstracts (`.row-abstract`, `.reading-prose`) and rendered Markdown notes (`.markdown-preview`).

## Signature Pattern: Monospace Index Gutter

In both **Radar Digest** (`.register-row`) and **Library** (`.library-row`), every row opens with a `124px–132px` right-bordered `.index-gutter` column aligning:
1. Canonical identifier (`arXiv ID`, `DOI Year`, or `bibtexKey`)
2. Primary arXiv category or venue
3. Tabular ISO publication date (`YYYY-MM-DD`)

When the workspace narrows below `820px` (either on smaller viewports or via `@container workspace (max-width: 820px)` when the split `PaperDetailPane` is open), the gutter shifts cleanly to a horizontal header strip and `.library-row-controls` wraps controls beneath the paper summary with zero overlap.

## Browser Surfaces & Craft Standards

- Custom themed `::selection`, `caret-color`, slim scrollbars (`scrollbar-color`), `:focus-visible` outlines (`2px solid var(--accent)`), and `text-underline-offset: 3px`.
- Icons exclusively via `lucide-react` at uniform `1.75` stroke weight.
- Zero kickers/eyebrows above headings, zero single-sided border stripes, zero nested card stacks.
- All Markdown note previews pass through `marked` + `DOMPurify` sanitization.
