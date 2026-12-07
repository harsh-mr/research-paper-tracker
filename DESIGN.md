# Offprint — Design System (v2)

**Aesthetic:** *Archival Stone & Signal Vermilion* — paper-first editorial typography engineered for rapid 2-second vertical scanning (`GlanceCard`) paired with engineering depth (`Go Deeper` + `Side-by-Side SOTA Compare`).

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

- **Exhibition Plates (`.exhibition-plate`):** Always rendered on matte `#ffffff` regardless of theme so black-line arXiv architecture diagrams and plots stay legible in Dark Mode.
- **No Raw Page-1 PDF PNGs:** `cdn-thumbnails.huggingface.co` thumbnails are strictly blocked across both the briefing extractor (`src/services/deckBuilder.ts`) and curator scripts.

## Typography & Navigation

- **Serif Display:** `Source Serif 4 Variable` — publication titles and 2-second hook headlines.
- **UI Sans:** `Source Sans 3 Variable` — feed prose, navigation, forms, and action bars.
- **Technical Mono:** `JetBrains Mono Variable` — arXiv IDs, metrics, indices (`01`..`03`), code stars, BibTeX keys.
- **Feed-First Header:** Single `56px` sticky bar (`Feed` · `Radar` · `Saved`), global search (`/`), theme switcher, Data & Backup, Keyboard Shortcuts, and `+ Import`. Mobile (`<768px`) collapses primary tabs into a 3-button bottom navigation bar (`Feed`, `Radar`, `Saved`).
- **Editorial Discipline:** Zero stacked eyebrow kickers above titles, zero nested rounded boxes inside feed cards, zero one-sided `border-left` accent stripes. Hairlines (`1px solid var(--border)`) create hierarchy cleanly.
