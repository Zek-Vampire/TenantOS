import { useCallback, useRef } from 'react';
import { isReducedMotionPreferred } from './useScrollReveal.js';

const OPEN_DURATION_MS = 320;
const CLOSE_DURATION_MS = 180;
const PORTAL_EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const CLOSE_EASE = 'cubic-bezier(0.4, 0, 1, 1)';

function canRunWaapi(node) {
  return Boolean(
    node &&
      typeof node.animate === 'function' &&
      typeof node.getBoundingClientRect === 'function' &&
      !isReducedMotionPreferred()
  );
}

/**
 * Computes translation and scale keyframes from a trigger button rect to the
 * opened dialog rect.
 */
export function calculateOriginTransform(triggerRect, dialogRect) {
  if (!triggerRect || !dialogRect || !dialogRect.width || !dialogRect.height) {
    return null;
  }
  const triggerCenterX = triggerRect.left + triggerRect.width / 2;
  const triggerCenterY = triggerRect.top + triggerRect.height / 2;
  const dialogCenterX = dialogRect.left + dialogRect.width / 2;
  const dialogCenterY = dialogRect.top + dialogRect.height / 2;

  const dx = triggerCenterX - dialogCenterX;
  const dy = triggerCenterY - dialogCenterY;
  const scaleX = Math.min(1, Math.max(0.18, triggerRect.width / dialogRect.width));
  const scaleY = Math.min(1, Math.max(0.12, triggerRect.height / dialogRect.height));

  return {
    fromTransform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`,
    toTransform: 'translate3d(0, 0, 0) scale(1, 1)',
    fromRadius: '10px',
    toRadius: '18px',
  };
}

/**
 * Coordinates origin-based portal expand/collapse animations between a trigger
 * element and a native `<dialog>` using the Web Animations API.
 * Gracefully falls back under reduced motion, JSDOM, and rapid keyboard use.
 */
export function useOriginTransition() {
  const animRef = useRef(null);

  const cancel = useCallback(() => {
    if (animRef.current) {
      try {
        animRef.current.cancel();
      } catch {
        /* ignore */
      }
      animRef.current = null;
    }
  }, []);

  const animateOpen = useCallback(
    (triggerEl, dialogEl) => {
      cancel();
      if (!canRunWaapi(dialogEl)) return false;

      const triggerRect = triggerEl?.getBoundingClientRect?.();
      const dialogRect = dialogEl.getBoundingClientRect();
      const geom = calculateOriginTransform(triggerRect, dialogRect);
      if (!geom) return false;

      try {
        dialogEl.dataset.portalMotion = 'waapi';
        const anim = dialogEl.animate(
          [
            {
              opacity: 0.25,
              transform: geom.fromTransform,
              borderRadius: geom.fromRadius,
            },
            {
              opacity: 1,
              transform: geom.toTransform,
              borderRadius: geom.toRadius,
            },
          ],
          {
            duration: OPEN_DURATION_MS,
            easing: PORTAL_EASE,
            fill: 'both',
          }
        );
        animRef.current = anim;
        anim.finished
          .then(() => {
            if (animRef.current === anim) animRef.current = null;
          })
          .catch(() => {
            if (animRef.current === anim) animRef.current = null;
          });
        return true;
      } catch {
        delete dialogEl.dataset.portalMotion;
        return false;
      }
    },
    [cancel]
  );

  const animateClose = useCallback(
    (triggerEl, dialogEl, onDone) => {
      cancel();
      if (!canRunWaapi(dialogEl) || !dialogEl.open) {
        onDone?.();
        return false;
      }

      const triggerRect = triggerEl?.getBoundingClientRect?.();
      const dialogRect = dialogEl.getBoundingClientRect();
      const geom = calculateOriginTransform(triggerRect, dialogRect);
      if (!geom) {
        onDone?.();
        return false;
      }

      try {
        dialogEl.dataset.portalMotion = 'waapi';
        const anim = dialogEl.animate(
          [
            {
              opacity: 1,
              transform: geom.toTransform,
              borderRadius: geom.toRadius,
            },
            {
              opacity: 0,
              transform: geom.fromTransform,
              borderRadius: geom.fromRadius,
            },
          ],
          {
            duration: CLOSE_DURATION_MS,
            easing: CLOSE_EASE,
            fill: 'forwards',
          }
        );
        animRef.current = anim;
        let finished = false;
        const finishOnce = () => {
          if (finished) return;
          finished = true;
          if (animRef.current === anim) animRef.current = null;
          onDone?.();
        };
        anim.finished.then(finishOnce, finishOnce);
        return true;
      } catch {
        onDone?.();
        return false;
      }
    },
    [cancel]
  );

  return { animateOpen, animateClose, cancel };
}

export default useOriginTransition;
