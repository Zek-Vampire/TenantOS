import { useRef } from 'react';
import { useScrollProgress } from '../hooks/useScrollProgress.js';

/**
 * Minimal 2px tenant-accent scroll progress bar positioned along the bottom
 * edge of the sticky topbar. Automatically hides on non-scrollable views and
 * under reduced motion.
 */
export default function ScrollProgress({ routeKey = '', containerRef = null }) {
  const trackRef = useRef(null);
  const barRef = useRef(null);

  useScrollProgress({ trackRef, barRef, containerRef, routeKey });

  return (
    <div
      ref={trackRef}
      className="scroll-progress"
      data-scrollable="false"
      aria-hidden="true"
    >
      <div ref={barRef} className="scroll-progress__bar" />
    </div>
  );
}
