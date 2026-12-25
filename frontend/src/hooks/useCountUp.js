import { useEffect, useRef, useState } from 'react';

/** Returns true when motion should be avoided or cannot be measured (tests/SSR). */
export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Animate a non-negative number toward `target`. Reduced-motion and test
 * environments show the final value immediately. Frames are cancelled on
 * unmount or target change.
 */
export function useCountUp(target, { duration = 560 } = {}) {
  const numeric = Number.isFinite(target) && target >= 0 ? target : 0;
  const reduce = prefersReducedMotion();
  const [value, setValue] = useState(() => (reduce ? numeric : 0));
  const current = useRef(reduce ? numeric : 0);

  useEffect(() => {
    if (reduce || current.current === numeric) {
      current.current = numeric;
      setValue(numeric);
      return undefined;
    }
    const from = current.current;
    const delta = numeric - from;
    const started = performance.now();
    let frame = null;

    const step = (now) => {
      const progress = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + delta * eased);
      current.current = next;
      setValue(next);
      if (progress < 1) frame = requestAnimationFrame(step);
      else current.current = numeric;
    };

    frame = requestAnimationFrame(step);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [numeric, duration, reduce]);

  return value;
}
