import { useEffect, useRef, useState } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Returns true when either the OS reduced-motion setting or the TenantOS
 * personal motion preference (`:root[data-motion="reduce"]`) is active.
 */
export function isReducedMotionPreferred() {
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.motion === 'reduce') {
    return true;
  }
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
  } catch {
    return false;
  }
}

/**
 * Tracks effective reduced-motion status across both system media queries and
 * the TenantOS `data-motion` attribute updated by PreferencesContext.
 */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => isReducedMotionPreferred());

  useEffect(() => {
    const sync = () => setReduced(isReducedMotionPreferred());
    sync();

    let media = null;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        media = window.matchMedia(REDUCED_MOTION_QUERY);
        if (typeof media.addEventListener === 'function') {
          media.addEventListener('change', sync);
        } else if (typeof media.addListener === 'function') {
          media.addListener(sync);
        }
      } catch {
        media = null;
      }
    }

    let attrObserver = null;
    if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.documentElement) {
      attrObserver = new MutationObserver(sync);
      attrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-motion'],
      });
    }

    return () => {
      if (media) {
        if (typeof media.removeEventListener === 'function') {
          media.removeEventListener('change', sync);
        } else if (typeof media.removeListener === 'function') {
          media.removeListener(sync);
        }
      }
      attrObserver?.disconnect();
    };
  }, []);

  return reduced;
}

function getViewportHeight(root) {
  if (root && typeof root.getBoundingClientRect === 'function') {
    return root.getBoundingClientRect().height || root.clientHeight || 0;
  }
  return typeof window !== 'undefined' ? window.innerHeight || 0 : 0;
}

function isInOrAboveViewport(element, root, thresholdRatio = 0.96) {
  if (!element || typeof element.getBoundingClientRect !== 'function') return true;
  const rect = element.getBoundingClientRect();
  const viewportHeight = getViewportHeight(root);
  if (!viewportHeight) return true;

  // JSDOM and detached nodes report all-zero boxes; never leave them hidden.
  if (rect.width === 0 && rect.height === 0 && rect.top === 0 && rect.bottom === 0) {
    return true;
  }

  const rootTop = root && typeof root.getBoundingClientRect === 'function'
    ? root.getBoundingClientRect().top
    : 0;
  const relativeTop = rect.top - rootTop;

  // Elements already in the viewport or scrolled past (e.g., Back/Forward restore)
  // must stay immediately visible.
  return relativeTop < viewportHeight * thresholdRatio;
}

function revealElement(element, staggerOrder, { instant = false } = {}) {
  if (!element || element.dataset.revealState === 'visible') return;
  if (instant) {
    element.dataset.revealInstant = 'true';
    element.style.setProperty('--reveal-batch', '0');
  } else if (Number.isFinite(staggerOrder) && staggerOrder >= 0) {
    element.style.setProperty('--reveal-batch', String(Math.min(staggerOrder, 6)));
  }
  element.dataset.revealState = 'visible';
}

function revealWithAncestors(element) {
  let node = element;
  while (node && node.nodeType === 1) {
    if (node.hasAttribute?.('data-scroll-reveal') && node.dataset.revealState !== 'visible') {
      revealElement(node, 0, { instant: true });
    }
    node = node.parentElement;
  }
}

/**
 * Single-element scroll reveal hook backed by IntersectionObserver.
 * Safe under reduced motion, missing IntersectionObserver, SSR, and reverse scrolling.
 */
export function useScrollReveal({
  threshold = 0.08,
  rootMargin = '0px 0px -36px 0px',
  root = null,
  once = true,
  disabled = false,
  immediate = false,
  direction = 'up',
  index = 0,
} = {}) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const [isRevealed, setIsRevealed] = useState(
    () => disabled || immediate || isReducedMotionPreferred() || typeof IntersectionObserver !== 'function'
  );

  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;

    if (disabled || immediate || reduced || typeof IntersectionObserver !== 'function') {
      setIsRevealed(true);
      revealElement(element);
      return undefined;
    }

    if (isRevealed && once) {
      revealElement(element);
      return undefined;
    }

    if (isInOrAboveViewport(element, root)) {
      setIsRevealed(true);
      revealElement(element);
      return undefined;
    }

    element.dataset.revealState = 'pending';

    let observer;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const passedAbove = entry.boundingClientRect.top < getViewportHeight(root);
            if (entry.isIntersecting || passedAbove) {
              setIsRevealed(true);
              revealElement(element);
              if (once) observer.unobserve(element);
            }
          }
        },
        { threshold, rootMargin, root }
      );
      observer.observe(element);
    } catch {
      setIsRevealed(true);
      revealElement(element);
      return undefined;
    }

    const onFocusIn = () => {
      setIsRevealed(true);
      revealElement(element, 0, { instant: true });
      if (once) observer.unobserve(element);
    };
    element.addEventListener('focusin', onFocusIn);

    return () => {
      element.removeEventListener('focusin', onFocusIn);
      observer.disconnect();
    };
  }, [disabled, immediate, reduced, isRevealed, once, threshold, rootMargin, root]);

  const style = index > 0 ? { '--reveal-index': Math.min(index, 6) } : undefined;
  const revealProps = {
    ref,
    'data-scroll-reveal': direction,
    'data-reveal-state': isRevealed ? 'visible' : 'pending',
    style,
  };

  return { ref, isRevealed, revealProps };
}

/**
 * Container-scoped scroll reveal coordinator.
 * Arms `[data-scroll-reveal]` descendants without changing DOM hierarchy or
 * breaking grid selectors. Dynamically discovers async-loaded content via a
 * scoped MutationObserver, ensures keyboard-focused elements are never hidden,
 * and reveals each element at most once per mount/route key.
 */
export function useScrollRevealScope(
  containerRef,
  {
    selector = '[data-scroll-reveal]',
    routeKey = '',
    threshold = 0.06,
    rootMargin = '0px 0px -32px 0px',
    root = null,
    disabled = false,
  } = {}
) {
  const reduced = useReducedMotion();

  useEffect(() => {
    const container = containerRef?.current;
    if (!container) return undefined;

    const getTargets = () => Array.from(container.querySelectorAll(selector));

    // Reduced motion or no IntersectionObserver: show everything immediately.
    if (disabled || reduced || typeof IntersectionObserver !== 'function') {
      getTargets().forEach((el) => revealElement(el));
      return undefined;
    }

    let observer = null;
    const observed = new Set();

    const armNode = (node) => {
      if (!node || node.nodeType !== 1) return;
      if (node.dataset.revealState === 'visible') return;
      if (observed.has(node)) return;

      if (isInOrAboveViewport(node, root)) {
        revealElement(node);
        return;
      }

      node.dataset.revealState = 'pending';
      observed.add(node);
      try {
        observer.observe(node);
      } catch {
        observed.delete(node);
        revealElement(node);
      }
    };

    try {
      observer = new IntersectionObserver(
        (entries) => {
          const viewportHeight = getViewportHeight(root);
          let batch = 0;
          for (const entry of entries) {
            const target = entry.target;
            const passedAbove = viewportHeight > 0 && entry.boundingClientRect.top < viewportHeight;
            if (entry.isIntersecting || passedAbove) {
              revealElement(target, batch);
              batch += 1;
              observer.unobserve(target);
              observed.delete(target);
            }
          }
        },
        { threshold, rootMargin, root }
      );
    } catch {
      getTargets().forEach((el) => revealElement(el));
      return undefined;
    }

    const scan = (scopeRoot = container) => {
      if (!scopeRoot || scopeRoot.nodeType !== 1) return;
      if (scopeRoot.matches?.(selector)) armNode(scopeRoot);
      scopeRoot.querySelectorAll?.(selector).forEach(armNode);
    };

    scan(container);

    // Watch for async data loads, tab/role switches, and layout editor updates.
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

    // Never leave a keyboard-focused control invisible.
    const onFocusIn = (event) => {
      const target = event.target;
      if (target && target.nodeType === 1) {
        revealWithAncestors(target);
      }
    };
    container.addEventListener('focusin', onFocusIn, true);

    // Also sweep on scroll in case a fast jump or History restore skips an IO band.
    let rafId = null;
    let rafPending = false;
    const sweepPassed = () => {
      rafPending = false;
      rafId = null;
      let batch = 0;
      for (const el of Array.from(observed)) {
        if (!el.isConnected) {
          observed.delete(el);
          continue;
        }
        if (isInOrAboveViewport(el, root, 0.98)) {
          revealElement(el, batch);
          batch += 1;
          observer.unobserve(el);
          observed.delete(el);
        }
      }
    };
    const onScroll = () => {
      if (rafPending) return;
      if (typeof requestAnimationFrame === 'function') {
        rafPending = true;
        rafId = requestAnimationFrame(sweepPassed);
      } else {
        sweepPassed();
      }
    };
    const scrollTarget = root || window;
    scrollTarget.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    return () => {
      if (rafPending && rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      container.removeEventListener('focusin', onFocusIn, true);
      scrollTarget.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      mutationObserver?.disconnect();
      observer?.disconnect();
      observed.clear();
    };
  }, [containerRef, selector, routeKey, threshold, rootMargin, root, disabled, reduced]);
}

export default useScrollReveal;
