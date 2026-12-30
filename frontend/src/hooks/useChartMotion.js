import { useEffect } from 'react';
import { isReducedMotionPreferred, useReducedMotion } from './useScrollReveal.js';

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes scroll progress [0, 1] for a chart section as it travels across
 * the viewport reading window. Reverses cleanly on upward scrolling.
 */
export function calculateChartScrollProgress(rect, viewportHeight) {
  if (!rect || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;
  const start = viewportHeight * 0.88;
  const end = viewportHeight * 0.18 - rect.height * 0.35;
  const span = start - end;
  if (span <= 1) return 0;
  return clamp((start - rect.top) / span, 0, 1);
}

/**
 * Safely samples a point along an SVGPathElement at normalized progress [0, 1].
 * Returns null if geometry APIs are missing (e.g. JSDOM) or the path is empty.
 */
export function sampleCurvePoint(pathEl, progress) {
  if (
    !pathEl ||
    typeof pathEl.getTotalLength !== 'function' ||
    typeof pathEl.getPointAtLength !== 'function'
  ) {
    return null;
  }
  try {
    const totalLength = pathEl.getTotalLength();
    if (!Number.isFinite(totalLength) || totalLength <= 0) return null;
    const clamped = clamp(progress, 0, 1);
    const point = pathEl.getPointAtLength(totalLength * clamped);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    return {
      x: point.x,
      y: point.y,
      length: totalLength,
      progress: clamped,
    };
  } catch {
    return null;
  }
}

/**
 * Drives a decorative glowing comet along an existing SVG path based on
 * scroll position. Runs only while the chart is intersecting the viewport,
 * uses passive listeners + rAF, and never mutates chart data or triggers
 * React re-renders.
 */
export function useChartMotion({
  containerRef,
  pathRef,
  cometGroupRef,
  coreRef,
  ringRef,
  glowRef,
  guideRef,
  trailRef,
  baselineY = 182,
  trailFraction = 0.18,
  pathKey = '',
  enabled = true,
} = {}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    const container = containerRef?.current;
    const pathEl = pathRef?.current;
    const groupEl = cometGroupRef?.current;
    if (!enabled || !container || !pathEl || !groupEl) return undefined;

    const hideComet = () => {
      groupEl.setAttribute('data-comet-visible', 'false');
      groupEl.style.opacity = '0';
    };

    if (
      reduced ||
      isReducedMotionPreferred() ||
      typeof pathEl.getTotalLength !== 'function' ||
      typeof pathEl.getPointAtLength !== 'function'
    ) {
      hideComet();
      return undefined;
    }

    let inView = true;
    let rafId = null;
    let rafPending = false;
    let trailLength = 0;

    const syncTrailMetrics = () => {
      try {
        const total = pathEl.getTotalLength();
        trailLength = Number.isFinite(total) && total > 0 ? total : 0;
        if (trailRef?.current && trailLength > 0) {
          const segment = trailLength * trailFraction;
          trailRef.current.style.strokeDasharray = `${segment.toFixed(2)} ${(trailLength * 2).toFixed(2)}`;
        }
      } catch {
        trailLength = 0;
      }
    };

    const update = () => {
      rafPending = false;
      rafId = null;

      if (!container.isConnected || !pathEl.isConnected) return;
      if (document.visibilityState === 'hidden') return;
      if (!inView) return;

      const rect = container.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
      const progress = calculateChartScrollProgress(rect, viewportHeight);
      const sampled = sampleCurvePoint(pathEl, progress);
      if (!sampled) {
        hideComet();
        return;
      }

      const x = sampled.x.toFixed(2);
      const y = sampled.y.toFixed(2);
      const isActive = progress > 0.01 && progress < 0.995;

      groupEl.setAttribute('data-comet-visible', isActive ? 'true' : 'idle');
      groupEl.dataset.cometProgress = progress.toFixed(4);
      groupEl.style.opacity = isActive ? '1' : '0.45';

      const setOrbPos = (el, r) => {
        if (!el) return;
        const px = (sampled.x - r).toFixed(2);
        const py = (sampled.y - r).toFixed(2);
        el.setAttribute('x', px);
        el.setAttribute('y', py);
      };

      setOrbPos(coreRef?.current, 3);
      setOrbPos(ringRef?.current, 6.5);
      setOrbPos(glowRef?.current, 12);
      if (guideRef?.current) {
        guideRef.current.setAttribute('x1', x);
        guideRef.current.setAttribute('x2', x);
        guideRef.current.setAttribute('y1', y);
        guideRef.current.setAttribute('y2', String(baselineY));
      }
      if (trailRef?.current && trailLength > 0) {
        const segment = trailLength * trailFraction;
        const headOffset = trailLength * progress;
        const dashOffset = Math.max(0, segment - headOffset);
        trailRef.current.style.strokeDasharray = `${Math.min(segment, headOffset).toFixed(2)} ${(trailLength * 2).toFixed(2)}`;
        trailRef.current.style.strokeDashoffset = `${(-(headOffset - Math.min(segment, headOffset))).toFixed(2)}`;
        trailRef.current.dataset.offset = dashOffset.toFixed(1);
      }
    };

    const schedule = () => {
      if (rafPending || !inView) return;
      if (typeof requestAnimationFrame === 'function') {
        rafPending = true;
        rafId = requestAnimationFrame(update);
      } else {
        update();
      }
    };

    syncTrailMetrics();
    update();

    let observer = null;
    if (typeof IntersectionObserver === 'function') {
      try {
        observer = new IntersectionObserver(
          (entries) => {
            const entry = entries[0];
            inView = Boolean(entry?.isIntersecting);
            if (inView) schedule();
          },
          { rootMargin: '120px 0px 120px 0px', threshold: [0, 0.05] }
        );
        observer.observe(container);
      } catch {
        inView = true;
      }
    }

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    document.addEventListener('visibilitychange', schedule);

    return () => {
      if (rafPending && rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      observer?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [
    containerRef,
    pathRef,
    cometGroupRef,
    coreRef,
    ringRef,
    glowRef,
    guideRef,
    trailRef,
    baselineY,
    trailFraction,
    pathKey,
    enabled,
    reduced,
  ]);
}

export default useChartMotion;
