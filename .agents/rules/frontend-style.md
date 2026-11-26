# Frontend Style Rules (Google TypeScript Style Guide + Accessibility)

- **TypeScript:** Strict mode enabled (`"strict": true`). Never use `any`; define interfaces in `frontend/src/types/`.
- **Conventions:** Use `const` by default (`let` only when reassigned), `===` strict equality, and **named exports** over default exports (except Vite entry/lazy boundaries).
- **Documentation:** Add concise JSDoc comments to exported components, hooks, and API helpers.
- **UI & Accessibility (Mobile-First):**
  - Design for 375px mobile viewports first, scaling cleanly to desktop.
  - Use semantic HTML5 (`<main>`, `<section>`, `<header>`, `<button>`), explicit `<label>` elements, `aria-live="polite"` for async plan updates, and visible focus rings.
  - Never rely on color alone for AQI severity; always pair color with the text band name and numeric score.
