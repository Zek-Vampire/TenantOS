import { useEffect } from 'react';
import { isReducedMotionPreferred, useReducedMotion } from './useScrollReveal.js';

/**
 * Highlights the single `[data-spotlight-section]` card currently occupying
 * the primary reading band using IntersectionObserver. Writes directly to
 * `data-spotlight="active"` attributes with zero React state updates per scroll.
 */
export function useSectionSpotlightScope(
  containerRef,
  {
    selector = '[data-spotlight-section]',
    routeKey = '',
    disabled = false,
  } = {}
) {
  const reduced = useReducedMotion();

  useEffect(() => {
    const container = containerRef?.current;
    if (!container) return undefined;

    const clearAll = () => {
      container.querySelectorAll('[data-spotlight="active"]').forEach((el) => {
        el.removeAttribute('data-spotlight');
      });
    };

    if (disabled || reduced || isReducedMotionPreferred() || typeof IntersectionObserver !== 'function') {
      clearAll();
      return undefined;
    }

    const ratios = new Map();
    const observed = new Set();
    let currentActive = null;

    const pickActive = () => {
      let best = null;
      let bestRatio = 0.08;
      for (const [el, ratio] of ratios.entries()) {
        if (!el.isConnected) {
          ratios.delete(el);
          observed.delete(el);
          continue;
        }
        if (ratio > bestRatio) {
          bestRatio = ratio;
          best = el;
        }
      }
      if (best === currentActive) return;
      if (currentActive) {
        currentActive.removeAttribute('data-spotlight');
      }
      currentActive = best;
      if (currentActive) {
        currentActive.setAttribute('data-spotlight', 'active');
      }
    };

    let observer = null;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
          }
          pickActive();
        },
        {
          rootMargin: '-18% 0px -36% 0px',
          threshold: [0, 0.15, 0.35, 0.55, 0.75, 1],
        }
      );
    } catch {
      return undefined;
    }

    const scan = (root = container) => {
      if (!root || root.nodeType !== 1) return;
      const nodes = [];
      if (root.matches?.(selector)) nodes.push(root);
      root.querySelectorAll?.(selector).forEach((el) => nodes.push(el));
      for (const el of nodes) {
        if (observed.has(el)) continue;
        observed.add(el);
        ratios.set(el, 0);
        try {
          observer.observe(el);
        } catch {
          observed.delete(el);
          ratios.delete(el);
        }
      }
    };

    scan(container);

    let mutationObserver = null;
    if (typeof MutationObserver === 'function') {
      mutationObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const added of mutation.addedNodes) {
            if (added.nodeType === 1) scan(added);
          }
        }
      });
      mutationObserver.observe(container, { childList: true, subtree: true });
    }

    return () => {
      observer?.disconnect();
      mutationObserver?.disconnect();
      ratios.clear();
      observed.clear();
      clearAll();
    };
  }, [containerRef, selector, routeKey, disabled, reduced]);
}

export default useSectionSpotlightScope;
