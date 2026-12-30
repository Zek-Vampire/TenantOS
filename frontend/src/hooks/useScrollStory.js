import { useCallback, useEffect } from 'react';
import { isReducedMotionPreferred, useReducedMotion } from './useScrollReveal.js';

const DEFAULT_PIN_OFFSET = 84;
const STEP_SPAN_PX = 185;

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes normalized progress in [0, 1] and active step index for a pinned
 * scroll-story container given its viewport rect top and total scroll span.
 */
export function calculateStoryProgress({
  containerTop = 0,
  containerHeight = 0,
  stageHeight = 0,
  pinOffset = DEFAULT_PIN_OFFSET,
  count = 0,
} = {}) {
  const safeCount = Math.max(0, Math.floor(count));
  const maxTravel = Math.max(0, containerHeight - stageHeight);
  if (safeCount <= 1 || maxTravel <= 1) {
    return {
      progress: 0,
      stepFloat: 0,
      activeIndex: 0,
      maxTravel: 0,
    };
  }
  const travelled = pinOffset - containerTop;
  const progress = clamp(travelled / maxTravel, 0, 1);
  const stepFloat = progress * (safeCount - 1);
  const activeIndex = clamp(Math.round(stepFloat), 0, safeCount - 1);
  return { progress, stepFloat, activeIndex, maxTravel };
}

/**
 * Computes deterministic 3D deck transform and opacity for one card relative
 * to the continuous scroll position `stepFloat`.
 *
 * - Active card (`offset === 0`): prominent foreground.
 * - Outgoing card (`offset < 0`): peels sideways with controlled 16° rotation.
 * - Upcoming cards (`offset > 0`): tucked behind with perspective depth and scale.
 */
export function computeDeckCardFrame(index, stepFloat, count) {
  const safeCount = Math.max(1, count);
  const offset = index - stepFloat;

  if (offset < 0) {
    // Outgoing card peels sideways and rotates between 12–22° (16° peak).
    const peel = clamp(-offset, 0, 1);
    const dir = index % 2 === 0 ? -1 : 1;
    const xPct = dir * peel * 112;
    const yPx = peel * 6;
    const rotate = dir * peel * 16;
    const scale = 1 - peel * 0.05;
    // Stay opaque and readable as the card starts peeling; fade out near the edge.
    const opacity = clamp(1 - Math.max(0, peel - 0.38) * 1.65, 0, 1);
    return {
      transform: `translate3d(${xPct.toFixed(2)}%, ${yPx.toFixed(1)}px, ${(peel * 24).toFixed(1)}px) rotate(${rotate.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
      opacity: opacity.toFixed(3),
      zIndex: safeCount + 2,
      active: peel < 0.5,
      peel,
    };
  }

  // Active & upcoming stacked cards behind foreground. Keep cards opaque so
  // underlying card text never bleeds through the active or next card.
  const depth = clamp(offset, 0, 3.6);
  const dir = index % 2 === 0 ? 1 : -1;
  const yPx = depth * 12;
  const zPx = -depth * 42;
  const rotate = Math.min(depth * 1.5, 4.2) * dir;
  const scale = clamp(1 - depth * 0.042, 0.86, 1);
  const opacity = offset <= 2.4 ? 1 : clamp(1 - (offset - 2.4) * 1.1, 0, 1);
  return {
    transform: `translate3d(0, ${yPx.toFixed(1)}px, ${zPx.toFixed(1)}px) rotate(${rotate.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
    opacity: opacity.toFixed(3),
    zIndex: Math.max(1, safeCount - Math.floor(offset)),
    active: offset < 0.5,
    peel: 0,
  };
}

/**
 * Returns the recommended track height (px) for the pinned deck so each card
 * transition feels responsive without leaving excessive blank space.
 */
export function calculateStoryTrackHeight(count, stageHeight = 360) {
  const safeCount = Math.max(1, Math.floor(count));
  const safeStage = Math.max(260, stageHeight);
  if (safeCount <= 1) return safeStage;
  return safeStage + (safeCount - 1) * STEP_SPAN_PX;
}

/**
 * Scroll-driven stacked card deck controller.
 * Uses passive scroll listeners + requestAnimationFrame and writes directly to
 * DOM refs so scrolling causes zero React re-renders.
 */
export function useScrollStory({
  trackRef,
  stageRef,
  cardRefs,
  barRef,
  counterRef,
  prevBtnRef,
  nextBtnRef,
  count = 0,
  enabled = false,
  pinOffset = DEFAULT_PIN_OFFSET,
} = {}) {
  const reduced = useReducedMotion();

  useEffect(() => {
    const track = trackRef?.current;
    const stage = stageRef?.current;
    if (!enabled || reduced || isReducedMotionPreferred() || !track || !stage || count <= 1) {
      if (track) track.style.minHeight = '';
      return undefined;
    }

    let rafId = null;
    let rafPending = false;
    let lastActiveIndex = -1;

    const readStageHeight = () => {
      const measured = Math.round(stage.getBoundingClientRect().height || 0);
      return measured > 120 ? measured : 340;
    };

    const syncTrackHeight = () => {
      const stageHeight = readStageHeight();
      const targetHeight = calculateStoryTrackHeight(count, stageHeight);
      track.style.minHeight = `${targetHeight}px`;
      return stageHeight;
    };

    const update = () => {
      rafPending = false;
      rafId = null;

      if (!track.isConnected || !stage.isConnected) return;
      if (document.visibilityState === 'hidden') return;

      const stageHeight = syncTrackHeight();
      const trackRect = track.getBoundingClientRect();
      const { progress, stepFloat, activeIndex } = calculateStoryProgress({
        containerTop: trackRect.top,
        containerHeight: trackRect.height,
        stageHeight,
        pinOffset,
        count,
      });

      const cards = cardRefs?.current || [];
      for (let i = 0; i < count; i += 1) {
        const el = cards[i];
        if (!el) continue;
        const frame = computeDeckCardFrame(i, stepFloat, count);
        el.style.transform = frame.transform;
        el.style.opacity = frame.opacity;
        el.style.zIndex = String(frame.zIndex);
        const isCurrent = i === activeIndex;
        el.dataset.deckActive = isCurrent ? 'true' : 'false';
        el.setAttribute('aria-hidden', isCurrent ? 'false' : 'true');
        if ('inert' in el) {
          el.inert = !isCurrent;
        }
      }

      if (barRef?.current) {
        barRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }

      if (activeIndex !== lastActiveIndex) {
        lastActiveIndex = activeIndex;
        if (counterRef?.current) {
          counterRef.current.textContent = `Insight ${activeIndex + 1} of ${count}`;
        }
        if (prevBtnRef?.current) prevBtnRef.current.disabled = activeIndex <= 0;
        if (nextBtnRef?.current) nextBtnRef.current.disabled = activeIndex >= count - 1;
        track.dataset.activeIndex = String(activeIndex);
      }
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

    update();

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    document.addEventListener('visibilitychange', schedule);

    let resizeObserver = null;
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(schedule);
      resizeObserver.observe(stage);
    }

    return () => {
      if (rafPending && rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('visibilitychange', schedule);
      resizeObserver?.disconnect();
      track.style.minHeight = '';
      delete track.dataset.activeIndex;
    };
  }, [trackRef, stageRef, cardRefs, barRef, counterRef, prevBtnRef, nextBtnRef, count, enabled, reduced, pinOffset]);

  const scrollToIndex = useCallback(
    (targetIndex) => {
      const track = trackRef?.current;
      const stage = stageRef?.current;
      if (!track || !stage || count <= 1) return;
      const clamped = clamp(Math.round(targetIndex), 0, count - 1);
      const stageHeight = Math.round(stage.getBoundingClientRect().height || 340);
      const trackHeight = calculateStoryTrackHeight(count, stageHeight);
      const maxTravel = Math.max(0, trackHeight - stageHeight);
      const trackDocTop = track.getBoundingClientRect().top + (window.scrollY || 0);
      const targetY = Math.max(0, trackDocTop - pinOffset + (clamped / (count - 1)) * maxTravel);
      window.scrollTo({
        top: targetY,
        behavior: isReducedMotionPreferred() ? 'auto' : 'smooth',
      });
    },
    [trackRef, stageRef, count, pinOffset]
  );

  return { scrollToIndex, reduced };
}

export default useScrollStory;
