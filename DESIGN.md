# Design System — Offprint

**Archival Observatory / Visual Monograph** (Operate mode): mineral alabaster workspace paired with a Prussian slate rail, centered visual paper cards, and tabular index discipline.

## Colors

Tokens in `src/styles/tokens.css`:
- **Rail**: `--rail-bg: #11222c`, `--rail-surface: #182f3d`, `--rail-ink: #ebf1f4`, `--rail-muted: #9eb7c5`, `--rail-accent: #45c4d4`
- **Workspace**: `--canvas: #f3f6f7`, `--surface: #ffffff`, `--surface-subtle: #edf2f4`, `--border: #d5dfe4`, `--ink: #132028`, `--ink-secondary: #3f5360`, `--ink-muted: #526673`
- **Accent**: `--accent: #0b707b`, `--accent-hover: #085962`, `--accent-soft: #e2f3f5`
- **Status**: `to_read` `#1b5391`/`#ebf3fc`, `reading` `#0a646e`/`#e2f4f6`, `skimmed` `#7d4f07`/`#fdf2dc`, `done` `#18603b`/`#e5f4ec`; like `#b03624`/`#fdece9`; `--star-gold: #c4831d`.

## Typography

Self-hosted via Fontsource (`src/main.tsx`): `Source Sans 3 Variable` (`--font-sans`, `15px`), `Source Serif 4 Variable` (`--font-serif`, titles), `JetBrains Mono Variable` (`--font-mono`, `tabular-nums` IDs/dates/BibTeX). Measure capped at `65–72ch`.

## Layout

- Fixed `248px` left rail collapsing to mobile drawer `<1024px`, plus 5-tab mobile bottom bar `<768px`.
- Dynamic Paper Deck Feed centered at `650px` (variable `cover` / `bullets` / `compare` / `visual` / `catch` slides, touch & pill navigation, desktop card stepper).
- `.main-scroll` container query (`workspace`) reflows `<820px` alongside open `540px` `PaperDetailPane`.
- **Signature Monospace Index Gutter**: `.index-gutter` (`124–132px`) aligns ID, category, and ISO date across Radar and Library rows.

## Components

- `FeedView`, `Sidebar`, `TopBar`, `RadarView`, `WatchesView`, `LibraryView`, `PaperDetailPane`, `CitationGraphView`.
- Branded `::selection`, `:focus-visible`, custom scrollbars; `lucide-react` icons; zero kickers, one-sided borders, or nested cards.
