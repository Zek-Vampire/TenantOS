# TenantOS — Cinematic Interactive Motion Plan

Date: 2026-12-30  
Owner: Member 3 — Nitesh  
Branch: `Nitesh` (`origin/Nitesh`)

## 1. Objective

Enhance TenantOS's existing frontend motion system into a cohesive, tactile, progressive-enhancement interactive experience without redesigning layouts, modifying backend/database code, or adding npm dependencies.

## 2. Existing Motion Audit (Phase A)

- **Existing system reviewed:**
  - `src/hooks/useScrollReveal.js` (`isReducedMotionPreferred`, `useReducedMotion`, `useScrollReveal`, `useScrollRevealScope`)
  - `src/hooks/useScrollProgress.js` (`calculateScrollProgress`, `useScrollProgress`)
  - `src/components/ScrollProgress.jsx` (2px tenant-accent topbar progress bar)
  - `src/styles/scroll-motion.css` (isolated motion layer preserving theme/contrast tokens)
  - `src/contexts/ThemeContext.jsx` (synchronous `.theme-switching` snapshot swap)
  - `src/styles/premium.css` & `src/components/quickJump.css`
- **Overlapping animations identified:**
  - `.jump-panel[open]` carried **two competing entrance animations**: `jump-enter` (260ms in `quickJump.css`) and `overlay-enter` (220ms in `premium.css`). Resolved by setting `animation: none` when WAAPI owns `[data-portal-motion='waapi'][open]`.
  - `.dashboard-grid > .stack` runs load-time `phase-rise` while descendants carry `[data-scroll-reveal]`; existing `scroll-motion.css` already suppresses competing keyframe animations on `[data-scroll-reveal][data-reveal-state]`.
  - `.setup-checklist::before` already renders a top accent stripe with `overflow: hidden`. Section spotlight lighting therefore uses `::after` exclusively with `opacity` transitions.
- **Verified baseline before edits:**
  - Tests: `37` test files, `396` passed, `0` failed (`npm test`)
  - Build: `133` modules, `610,728 B` listed assets (`index-*.js`: `309,642 B` / `97,351 B` gzip; `index-*.css`: `151,473 B` / `25,648 B` gzip)
  - Note: `tests/scrollMotion.test.jsx` enforces `will-change: opacity, transform` count `=== 1` in `scroll-motion.css`; all new cinematic CSS therefore lives in `src/styles/cinematic-motion.css` imported right after `scroll-motion.css`.

## 3. Architecture & Technical Choices

| Phase | Enhancement | New Module(s) | Primary Browser APIs |
|---|---|---|---|
| B | Scroll-controlled insight card deck | `useScrollStory.js`, `ScrollStoryDeck.jsx` | Passive `scroll`, `requestAnimationFrame`, `ResizeObserver`, CSS 3D `perspective` |
| C | Scroll-linked data comet | `useChartMotion.js` | `SVGPathElement.getTotalLength()` / `getPointAtLength()`, `IntersectionObserver`, passive `scroll`, `rAF` |
| D | Circular theme transition | `useThemeTransition.js` | Native View Transition API (`document.startViewTransition`) + WAAPI `clip-path` on `::view-transition-new(root)` |
| E | Command palette portal animation | `useOriginTransition.js` | Web Animations API (`element.animate`), CSS `::backdrop` fade, one-shot result stagger |
| F | Scroll-responsive section lighting | `useSectionSpotlight.js` | `IntersectionObserver` reading band + CSS `::after` tenant-accent radial wash |
| G | Unified stylesheet | `src/styles/cinematic-motion.css` | CSS custom properties, `@media (prefers-reduced-motion: reduce)`, `:root[data-motion='reduce']`, `@media (forced-colors: active)` |

## 4. Safety, Security & Accessibility Strategy

- Zero new npm packages; zero backend/database/API changes.
- Zero React state updates per scroll frame (all scroll-driven styles write directly to DOM refs).
- Regular insight list remains default; Story mode disables automatically under reduced motion, narrow viewports (`max-width: 960px`), missing `IntersectionObserver`, or `< 2` insights.
- Decorative comet uses `<rect>` rounded orbs inside `<g aria-hidden="true">` — visually circular while preserving exact `.chart circle` count for measured data points and tests.
- View Transition API keeps `.theme-switching` synchronous inside `flushSync` update callback so individual foreground/background colors never interpolate through low-contrast midpoints.
- Existing `tenantos.theme` persistence, RBAC command filtering, live/demo boundaries, and tenant isolation remain untouched.
