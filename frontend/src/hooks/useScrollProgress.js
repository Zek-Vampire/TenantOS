import { useEffect } from 'react';
import { isReducedMotionPreferred, useReducedMotion } from './useScrollReveal.js';

const SCROLLABLE_THRESHOLD_PX = 2;

/**
 * Computes normalized vertical scroll progress in [0, 1] and whether the
 * container actually requires scrolling.
 */
export function calculateScrollProgress({ scrollTop = 0, scrollHeight = 0, clientHeight = 0 } = {}) {
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  const scrollable = maxScroll > SCROLLABLE_THRESHOLD_PX;
  if (!scrollable) {
    return { progress: 0, maxScroll: 0, scrollable: false };
  }
  const raw = scrollTop / maxScroll;
  const progress = Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 0));
  return { progress, maxScroll, scrollable: true };
}

function readMetrics(container) {
  if (container) {
    return {
      scrollTop: container.scrollTop || 0,
      scrollHeight: container.scrollHeight || 0,
      clientHeight: container.clientHeight || 0,
    };
  }
  const scroller = document.scrollingElement || document.documentElement;
  const scrollTop = window.scrollY || scroller?.scrollTop || document.body?.scrollTop || 0;
  const scrollHeight = Math.max(
    scroller?.scrollHeight || 0,
    document.body?.scrollHeight || 0
  );
  const clientHeight = window.innerHeight || document.documentElement?.clientHeight || 0;
  return { scrollTop, scrollHeight, clientHeight };
}

/**
 * Scroll-linked progress updater using passive listeners, ResizeObserver and
 * requestAnimationFrame. Writes directly to CSS transform/attributes on the
 * target refs to avoid React re-renders on every scroll frame.
 */
export function useScrollProgress({
  trackRef,
  barRef,
  containerRef = null,
  routeKey = '',
} = {}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    const track = trackRef?.current;
    const bar = barRef?.current;
    if (!track || !bar) return undefined;

    if (reduced || isReducedMotionPreferred()) {
      track.dataset.scrollable = 'false';
      bar.style.transform = 'scaleX(0)';
      return undefined;
    }

    const container = containerRef?.current || null;
    let rafId = null;
    let rafPending = false;

    const update = () => {
      rafPending = false;
      rafId = null;
      const { progress, scrollable } = calculateScrollProgress(readMetrics(container));
      track.dataset.scrollable = scrollable ? 'true' : 'false';
      bar.style.transform = `scaleX(${progress.toFixed(4)})`;
    };

    const schedule = () => {
      if (rafPending) return;
      if (typeof requestAnimationFrame === 'function') {
        rafPending = true;
        rafId = requestAnimationFrame(update);
      } else {
        update();
      }
    };

    // Initial calculation reflects current scroll position (including Back/Forward restore).
    update();

    const scrollTarget = container || window;
    scrollTarget.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    // Recalculate when page content grows/shrinks (async loads, accordions, filters, etc.).
    let resizeObserver = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(schedule);
      if (container) {
        resizeObserver.observe(container);
      } else {
        if (document.documentElement) resizeObserver.observe(document.documentElement);
        if (document.body) resizeObserver.observe(document.body);
        const content = document.getElementById('workspace-content');
        if (content) resizeObserver.observe(content);
      }
    }

    // Re-sync after route transitions once lazy chunks or layout settle.
    let settleObserver = null;
    if (!container && typeof MutationObserver === 'function') {
      const content = document.getElementById('workspace-content');
      if (content) {
        settleObserver = new MutationObserver(schedule);
        settleObserver.observe(content, { childList: true, subtree: true });
      }
    }

    return () => {
      if (rafPending && rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      scrollTarget.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      resizeObserver?.disconnect();
      settleObserver?.disconnect();
    };
  }, [trackRef, barRef, containerRef, routeKey, reduced]);
}

export default useScrollProgress;
