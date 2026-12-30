import { useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';
import { isReducedMotionPreferred } from './useScrollReveal.js';

const THEME_TRANSITION_DURATION_MS = 780;
const THEME_TRANSITION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const VT_CLASS = 'vt-theme-transition';

/**
 * Computes the radius from an origin point (x, y) to the furthest viewport corner.
 */
export function calculateRevealRadius(originX, originY, viewportWidth, viewportHeight) {
  const w = Math.max(0, Number.isFinite(viewportWidth) ? viewportWidth : 0);
  const h = Math.max(0, Number.isFinite(viewportHeight) ? viewportHeight : 0);
  const x = Math.min(w, Math.max(0, Number.isFinite(originX) ? originX : w / 2));
  const y = Math.min(h, Math.max(0, Number.isFinite(originY) ? originY : h / 2));
  return Math.ceil(Math.hypot(Math.max(x, w - x), Math.max(y, h - y)));
}

/**
 * Resolves circular reveal origin coordinates from a DOM Event, an Element, or
 * explicit `{ x, y }` coordinates. Falls back to top-right near the theme toggle.
 */
export function resolveToggleOrigin(source) {
  const width = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
  const height = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;

  if (source && typeof source.x === 'number' && typeof source.y === 'number') {
    return { x: source.x, y: source.y, width, height };
  }

  const element =
    source?.currentTarget instanceof Element
      ? source.currentTarget
      : source instanceof Element
        ? source
        : null;

  if (element && typeof element.getBoundingClientRect === 'function') {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        width,
        height,
      };
    }
  }

  if (source && typeof source.clientX === 'number' && typeof source.clientY === 'number' && (source.clientX > 0 || source.clientY > 0)) {
    return { x: source.clientX, y: source.clientY, width, height };
  }

  return { x: Math.max(0, width - 84), y: 32, width, height };
}

/**
 * Coordinates instant contrast-safe theme switching with the native View
 * Transition API circular ripple reveal expanding from the toggle button.
 *
 * Guarantees:
 * - Never interpolates individual text/background colours.
 * - Immediately falls back when unsupported, hidden, or under reduced motion.
 * - Rapid consecutive toggles safely cancel the prior transition without stale snapshots.
 * - Never delays or blocks theme updates if animation fails.
 */
export function useThemeTransition() {
  const activeTransitionRef = useRef(null);
  const sequenceRef = useRef(0);

  const runThemeTransition = useCallback((applyUpdate, originSource) => {
    if (typeof applyUpdate !== 'function') return false;

    const root = typeof document !== 'undefined' ? document.documentElement : null;
    const canAnimate =
      Boolean(root) &&
      typeof document.startViewTransition === 'function' &&
      !isReducedMotionPreferred() &&
      document.visibilityState !== 'hidden';

    // Always cancel any overlapping transition so rapid toggles never stall.
    const previous = activeTransitionRef.current;
    if (previous) {
      activeTransitionRef.current = null;
      try {
        previous.skipTransition?.();
      } catch {
        /* ignore aborted transition */
      }
    }

    if (!canAnimate) {
      if (root) root.classList.remove(VT_CLASS);
      applyUpdate();
      return false;
    }

    const seq = ++sequenceRef.current;
    const { x, y, width, height } = resolveToggleOrigin(originSource);
    const radius = calculateRevealRadius(x, y, width, height);

    root.style.setProperty('--vt-x', `${x.toFixed(1)}px`);
    root.style.setProperty('--vt-y', `${y.toFixed(1)}px`);
    root.style.setProperty('--vt-r', `${radius}px`);
    root.classList.add(VT_CLASS);

    let transition;
    try {
      transition = document.startViewTransition(() => {
        // Snap colours synchronously inside the update callback so the new
        // snapshot has final contrast-safe colours with zero rAF waits.
        root.classList.add('theme-switching');
        flushSync(() => {
          applyUpdate();
        });
        void root.offsetWidth;
        root.classList.remove('theme-switching');
      });
    } catch {
      root.classList.remove(VT_CLASS);
      root.classList.remove('theme-switching');
      applyUpdate();
      return false;
    }

    activeTransitionRef.current = transition;

    const cleanup = () => {
      if (sequenceRef.current !== seq) return;
      activeTransitionRef.current = null;
      root.classList.remove(VT_CLASS);
      root.style.removeProperty('--vt-x');
      root.style.removeProperty('--vt-y');
      root.style.removeProperty('--vt-r');
    };

    transition.ready
      .then(() => {
        if (sequenceRef.current !== seq) return;
        if (typeof root.animate !== 'function') return;
        try {
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
                `circle(${radius}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
              ],
            },
            {
              duration: THEME_TRANSITION_DURATION_MS,
              easing: THEME_TRANSITION_EASING,
              pseudoElement: '::view-transition-new(root)',
            }
          );
        } catch {
          /* pseudo-element animation unsupported; snapshot swap still succeeds */
        }
      })
      .catch(() => {
        /* aborted or skipped transition */
      });

    transition.finished.then(cleanup, cleanup);
    return true;
  }, []);

  return { runThemeTransition };
}

export default useThemeTransition;
