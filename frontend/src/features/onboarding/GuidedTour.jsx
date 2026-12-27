import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';

function isVisible(element) {
  if (!element) return false;
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Lightweight guided tour card. It does not add a full-screen scrim, so
 * essential notices and controls stay reachable and users are never trapped.
 */
export default function GuidedTour({ steps = [], onFinish, onStep }) {
  const [index, setIndex] = useState(0);
  const cardRef = useRef(null);
  const headingRef = useRef(null);
  const previousFocus = useRef(null);
  const [position, setPosition] = useState({ mode: 'sheet' });
  const step = steps[index];
  const isEmpty = !steps.length;

  useEffect(() => {
    previousFocus.current = document.activeElement;
    return () => {
      if (previousFocus.current instanceof HTMLElement && previousFocus.current.isConnected) {
        previousFocus.current.focus();
      }
      document.querySelectorAll('.tour-target').forEach((node) => node.classList.remove('tour-target'));
    };
  }, []);

  useEffect(() => {
    if (isEmpty) {
      headingRef.current?.focus();
    }
  }, [isEmpty]);

  // Skip a step safely when its target is missing or hidden.
  useEffect(() => {
    if (isEmpty || !step) return;
    if (!isVisible(document.querySelector(step.target))) {
      if (index < steps.length - 1) setIndex((current) => current + 1);
      else onFinish('dismissed');
    }
  }, [index, step, steps, isEmpty, onFinish]);

  const updatePosition = useCallback(() => {
    if (!step || typeof window === 'undefined') return;
    if (window.innerWidth <= 640) {
      setPosition({ mode: 'sheet' });
      return;
    }
    const target = document.querySelector(step.target);
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const card = cardRef.current;
    const width = Math.min(360, window.innerWidth - 32);
    const height = card?.offsetHeight || 230;
    const left = Math.min(Math.max(rect.left, 16), Math.max(16, window.innerWidth - width - 16));
    let top = rect.bottom + 12;
    if (top + height > window.innerHeight - 16) {
      top = Math.max(16, rect.top - height - 12);
    }
    setPosition({ mode: 'floating', left, top, width });
  }, [step]);

  useEffect(() => {
    if (isEmpty || !step) return undefined;
    const target = document.querySelector(step.target);
    if (!target || !isVisible(target)) return undefined;
    target.classList.add('tour-target');
    target.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    headingRef.current?.focus();
    onStep?.(index);
    let frame = requestAnimationFrame(updatePosition);
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updatePosition);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      target.classList.remove('tour-target');
    };
  }, [index, step, isEmpty, onStep, updatePosition]);

  function skip() {
    onFinish('dismissed');
  }

  function previous() {
    setIndex((current) => Math.max(0, current - 1));
  }

  function next() {
    if (index >= steps.length - 1) onFinish('completed');
    else setIndex((current) => current + 1);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      skip();
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      next();
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      previous();
    }
  }

  if (isEmpty) {
    return (
      <div className="tour-layer">
        <div
          className="tour-card tour-card--sheet"
          role="dialog"
          aria-modal="false"
          aria-labelledby="tour-title"
          ref={cardRef}
          onKeyDown={handleKeyDown}
        >
          <div className="tour-card__head">
            <span className="icon-plate" aria-hidden="true">
              <Icon name="play" size={15} />
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={skip}
              aria-label="Close guided tour"
            >
              <Icon name="x" size={15} />
            </button>
          </div>
          <h2 id="tour-title" className="tour-card__title" ref={headingRef} tabIndex={-1}>
            Guided tour unavailable
          </h2>
          <p className="tour-card__body">
            No tour targets are visible for your role on this page. Open the dashboard and try again.
          </p>
          <div className="tour-card__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={skip}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  const last = index === steps.length - 1;
  const style =
    position.mode === 'floating'
      ? { left: position.left, top: position.top, width: position.width }
      : undefined;

  return (
    <div className="tour-layer">
      <div
        className={`tour-card${position.mode === 'sheet' ? ' tour-card--sheet' : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        ref={cardRef}
        style={style}
        onKeyDown={handleKeyDown}
      >
        <div className="tour-card__head">
          <span className="tour-card__progress" aria-live="polite">
            Step {index + 1} of {steps.length}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={skip}
            aria-label="Close guided tour"
          >
            <Icon name="x" size={15} />
          </button>
        </div>
        <h2 id="tour-title" className="tour-card__title" ref={headingRef} tabIndex={-1}>
          {step.title}
        </h2>
        <p className="tour-card__body">{step.body}</p>
        <div className="tour-card__actions">
          <button type="button" className="btn btn--ghost btn--sm" onClick={skip}>
            Skip
          </button>
          <div className="tour-card__nav">
            <button
              type="button"
              className="btn btn--sm"
              onClick={previous}
              disabled={index === 0}
            >
              Previous
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={next}>
              {last ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
        <p className="tour-card__note">
          Tutorial progress stays in this browser. It does not confirm server configuration.
        </p>
      </div>
    </div>
  );
}
