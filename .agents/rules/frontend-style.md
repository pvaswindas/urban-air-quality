# Frontend Style Rules (Google TypeScript Style Guide + Accessibility)

- **TypeScript:** Strict mode enabled (`"strict": true`). Never use `any`; define interfaces in `frontend/src/types/`.
- **Conventions:** Use `const` by default (`let` only when reassigned), `===` strict equality, and **named exports** over default exports (except Vite entry/lazy boundaries).
- **Documentation:** Add concise JSDoc comments to exported components, hooks, and API helpers.
- **UI & Accessibility (Mobile-First):**
  - Design for 375px mobile viewports first, scaling cleanly to desktop.
  - Use semantic HTML5 (`<main>`, `<section>`, `<header>`, `<button>`), explicit `<label>` elements, `aria-live="polite"` for async plan updates, and visible focus rings.
  - Never rely on color alone for AQI severity; always pair color with the text band name and numeric score.

## Semantic 3-Theme Token Contract

All new and refactored components must use the semantic theme tokens defined in `frontend/src/index.css` and mapped in `frontend/tailwind.config.js` instead of hardcoded dark hexes or `bg-slate-950` / `text-white` classes.

| Semantic Token | Tailwind Classes | Dark (`#0d1320`, default) | Black (AMOLED) | Light (Daylight) | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--bg-surface` | `bg-surface` | `#0d1320` | `#000000` | `#f4f6fa` | Root viewport canvas |
| `--bg-card` | `bg-card` | `#141c2e` | `#0a0a0c` | `#ffffff` | Primary cards, sheets, drawers |
| `--bg-elevated` | `bg-elevated` | `#1c263d` | `#141418` | `#e9eef6` | Nested wells, inputs, segmented tracks |
| `--text-ink` | `text-ink` | `#f1f5f9` | `#f8fafc` | `#0f172a` | Primary headings and body text |
| `--text-muted` | `text-ink-muted` | `#94a3b8` | `#a1a1aa` | `#475569` | Secondary labels and metadata |
| `--border-line` | `border-line` | `rgba(255,255,255,0.10)` | `rgba(255,255,255,0.12)` | `rgba(15,23,42,0.12)` | Hairline borders and dividers |
| `--accent-bg` | `bg-accent` | `#ffc700` | `#ffc700` | `#ffc700` | Primary CTAs, active pills, FAB |
| `--accent-ink` | `text-accent-ink` | `#0d1320` | `#0d1320` | `#0d1320` | Foreground ink on `bg-accent` |
| `--accent-text` | `text-accent-text` | `#ffc700` | `#ffc700` | `#b45309` | WCAG AA accessible accent text/links on `surface`/`card` |

- **Typography:** Use `font-display` (`Plus Jakarta Sans`) for headings/metrics (`h1`–`h4`) and `font-sans` (`Inter`) for body copy and labels.
- **Theme State:** Always read and update theme preferences via `useTheme()` from `frontend/src/lib/theme.tsx` (`"dark" | "black" | "light" | "system"` stored in `localStorage` under `vayusaathi-theme`).
