# Quanta Feed — Design System (v4)

**Aesthetic:** *Gallery Daylight & Obsidian Jewel* — an Instagram-native reading layout pairing a calm, borderless feed canvas (`#ffffff` light / `#090a0d` dark) with colorful, hook-first 4:5 editorial decks (`Source Serif 4` display + `Source Sans 3` prose + `JetBrains Mono` metrics), 3×3 colorful cover discovery (`Explore`), and a dedicated ambient full-screen reading mode (`Flow`).

## Color Tokens (`src/styles/tokens.css`)

| Role | Light (`[data-theme="light"]`) | Dark (`[data-theme="dark"]`) |
| --- | --- | --- |
| Canvas | `#ffffff` (Gallery White) | `#090a0d` (Matte Obsidian) |
| Surface | `#ffffff` | `#111318` |
| Subtle Surface / Hover | `#f5f5f3` / `#ecece8` | `#181b22` / `#222630` |
| Hairline Border | `#e8e7e2` / `#d3d1c8` | `#232731` / `#353b49` |
| Primary Ink / Secondary / Muted | `#141413` / `#3f3e39` / `#65635b` | `#f3f2ec` / `#c8c6bc` / `#939188` |
| Accent (`--accent`) | `#d64218` (Signal Vermilion) | `#ff6a3d` |
| Left Rail Width (`--nav-rail-width`) | `224px` (`72px` tablet `768–1079px`) | `224px` (`72px` tablet `768–1079px`) |

## 4:5 Editorial Slide System & Uniform Dark-Mode Color Grading (`src/styles/editorial-deck.css`)

Each paper deterministically maps to a jewel palette (`--deck-deep`, `--deck-deep-soft`, `--deck-paper`, `--deck-paper-alt`, `--deck-ink`, `--deck-mark`, `--deck-glow`) and procedural SVG cover motif (`orbit`, `grid`, `halftone`, `contour`, `strata` in `DeckCoverArt.tsx`).

- **Deep Jewel Slides (`.post-slide--deep` — `cover`, `equation`, `outro`, `video`):** Rendered on `--deck-deep` with soft radial depth from `--deck-deep-soft`, crisp `--deck-paper` serif headlines, luminous `--deck-glow` metrics and accents, and a subtle bottom watermark (`Quanta Feed` + `arXiv <id>`).
- **Interior Breakdown Slides (`.post-slide--paper` — `compare`, `steps`, `results`, `bullets`, `figure`, `catch`):**
  - **Light Mode:** Hue-matched `--deck-paper` tint with crisp `--deck-ink` typography, `--deck-mark` numerals/accents, dashed recessed `Before` cards, and solid `--deck-deep` elevated `After` / winner rows.
  - **Dark Mode (Uniform Dark Color Grading):** Interior slides stay inside the **same paper's dark hue family** (`color-mix(in srgb, var(--deck-deep) 74%, #090a0d)` ground, lifted `--deck-deep-soft` surfaces, `--deck-paper` text, `--deck-glow` accents, and softly dimmed `#ebeae5` matte figure plates) — eliminating glaring white/cream slide flashes during dark-mode reading.
- **Zero-Reflow Performance:** Removed forced synchronous `useLayoutEffect` DOM measurement loops (`applyFit`), wrapped `PaperSlide` and `DeckCoverArt` in `React.memo`, debounced workspace persistence (`1100ms` + `requestIdleCallback` + `pagehide` flush), and defaulted Feed to native vertical scroll without nested CSS `scroll-snap` contention.

## Navigation & Layout Architecture (`src/styles/shell.css`)

- **Desktop (`>= 768px`):** Fixed Left Navigation Rail (`Feed`, `Explore`, `Flow`, `Radar`, `Library`, `+ Import paper` + bottom `Settings`, `Shortcuts`, `Light/Dark mode`), centered `520px` borderless Feed stream with a single underline tab bar (`For you`, `Papers`, `Tech`, `Latest` + filter popover), and an unboxed `280px` Right Index Rail (`Today on Quanta` stats, `Top briefings` gradient swatches, `Browse by topic`, `Head-to-head compare`).
- **Explore (`#explore`):** 3×3 colorful Slide 1 cover mosaic (`container-type: inline-size`) with instant search, wrapped topic chips, unboxed right rail, and an in-place focused deck viewer modal.
- **Flow (`#flow`):** Dedicated ambient full-screen vertical mode tinted dynamically to the active deck's `--deck-deep`, centered floating 4:5 card, external action rail (desktop right / mobile horizontal row below card — zero text overlap), and 8px axis-locked pointer/wheel/keyboard navigation.
- **Mobile (`< 768px`):** Slim `46px` top header, single underline tab bar, smooth native vertical scroll, full-bleed edge-to-edge 4:5 cards with action bar and 2-line caption cleanly below the card, and a 5-tab bottom navigation bar (`Feed · Explore · Flow · Radar · Library`).

## Typography

- **Display & Slide Headlines:** `Source Serif 4 Variable` — bold cover hooks, interior slide headings, italic paper titles, and wordmark.
- **UI & Slide Body:** `Source Sans 3 Variable` — crisp body copy, navigation, captions, comparison cards, and action bars.
- **Technical Mono:** `JetBrains Mono Variable` — hero stats, slide counters (`2 / 10`), numbered steps, arXiv IDs, watermarks, and BibTeX keys.
