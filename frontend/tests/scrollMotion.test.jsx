import { readFileSync } from 'node:fs';
import path from 'node:path';
import { useRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useScrollReveal, useScrollRevealScope, isReducedMotionPreferred } from '../src/hooks/useScrollReveal.js';
import { calculateScrollProgress } from '../src/hooks/useScrollProgress.js';
import ScrollProgress from '../src/components/ScrollProgress.jsx';

const scrollMotionCss = readFileSync(
  path.resolve(process.cwd(), 'src', 'styles', 'scroll-motion.css'),
  'utf8'
).replace(/\r\n/g, '\n');

function createMockMatchMedia(initialReduced = false) {
  let matches = initialReduced;
  const listeners = new Set();
  const mock = vi.fn().mockImplementation((query) => ({
    media: query,
    get matches() {
      return query.includes('prefers-reduced-motion: reduce') ? matches : false;
    },
    addEventListener: (_event, cb) => listeners.add(cb),
    removeEventListener: (_event, cb) => listeners.delete(cb),
    addListener: (cb) => listeners.add(cb),
    removeListener: (cb) => listeners.delete(cb),
    dispatchEvent: () => true,
  }));
  return {
    mock,
    setReduced(next) {
      matches = next;
      listeners.forEach((cb) => cb({ matches: next }));
    },
  };
}

function createMockIntersectionObserver() {
  const instances = [];
  class MockIntersectionObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.observed = new Set();
      this.disconnected = false;
      this.unobserve = vi.fn((el) => this.observed.delete(el));
      this.observe = vi.fn((el) => this.observed.add(el));
      this.disconnect = vi.fn(() => {
        this.disconnected = true;
        this.observed.clear();
      });
      instances.push(this);
    }

    trigger(el, { isIntersecting, top = 400, bottom = 600 } = {}) {
      this.callback(
        [{ target: el, isIntersecting, boundingClientRect: { top, bottom, left: 0, right: 200, width: 200, height: bottom - top } }],
        this
      );
    }
  }
  return { MockIntersectionObserver, instances };
}

function createMockResizeObserver() {
  const instances = [];
  class MockResizeObserver {
    constructor(callback) {
      this.callback = callback;
      this.observed = new Set();
      this.observe = vi.fn((el) => this.observed.add(el));
      this.unobserve = vi.fn((el) => this.observed.delete(el));
      this.disconnect = vi.fn(() => this.observed.clear());
      instances.push(this);
    }

    trigger() {
      this.callback([], this);
    }
  }
  return { MockResizeObserver, instances };
}

function mockElementRect(el, { top, bottom = top + 200, width = 400 } = {}) {
  el.getBoundingClientRect = () => ({
    top,
    bottom,
    left: 0,
    right: width,
    width,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
}

function SingleRevealHarness({ direction = 'up', index = 0 }) {
  const { revealProps, isRevealed } = useScrollReveal({ direction, index });
  return (
    <section {...revealProps} data-testid="single" data-revealed={String(isRevealed)}>
      <button type="button">Action</button>
    </section>
  );
}

function ScopeHarness({ routeKey = '/dashboard' }) {
  const ref = useRef(null);
  useScrollRevealScope(ref, { routeKey });
  return (
    <div ref={ref} data-testid="scope">
      <section data-testid="above" data-scroll-reveal="left">Above fold</section>
      <section data-testid="below" data-scroll-reveal="right">
        <button type="button" data-testid="below-btn">Hidden action</button>
      </section>
    </div>
  );
}

describe('scroll motion system', () => {
  let originalIO;
  let originalRO;
  let originalMatchMedia;
  let originalInnerHeight;
  let originalRAF;
  let originalCAF;
  let io;
  let ro;
  let media;

  beforeEach(() => {
    originalIO = globalThis.IntersectionObserver;
    originalRO = globalThis.ResizeObserver;
    originalMatchMedia = window.matchMedia;
    originalInnerHeight = window.innerHeight;
    originalRAF = globalThis.requestAnimationFrame;
    originalCAF = globalThis.cancelAnimationFrame;

    io = createMockIntersectionObserver();
    ro = createMockResizeObserver();
    media = createMockMatchMedia(false);

    globalThis.IntersectionObserver = io.MockIntersectionObserver;
    globalThis.ResizeObserver = ro.MockResizeObserver;
    window.matchMedia = media.mock;
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true, writable: true });
    globalThis.requestAnimationFrame = (cb) => {
      cb(performance.now());
      return 1;
    };
    globalThis.cancelAnimationFrame = vi.fn();

    delete document.documentElement.dataset.motion;
  });

  afterEach(() => {
    // Unmount before resetting documentElement.dataset.motion so MutationObserver
    // callbacks cannot fire setState outside act() during teardown.
    cleanup();
    globalThis.IntersectionObserver = originalIO;
    globalThis.ResizeObserver = originalRO;
    window.matchMedia = originalMatchMedia;
    Object.defineProperty(window, 'innerHeight', { value: originalInnerHeight, configurable: true, writable: true });
    globalThis.requestAnimationFrame = originalRAF;
    globalThis.cancelAnimationFrame = originalCAF;
    delete document.documentElement.dataset.motion;
    vi.restoreAllMocks();
  });

  it('calculates scroll progress accurately and hides when non-scrollable', () => {
    expect(calculateScrollProgress({ scrollTop: 0, scrollHeight: 900, clientHeight: 900 })).toEqual({
      progress: 0,
      maxScroll: 0,
      scrollable: false,
    });
    expect(calculateScrollProgress({ scrollTop: 0, scrollHeight: 1900, clientHeight: 900 })).toEqual({
      progress: 0,
      maxScroll: 1000,
      scrollable: true,
    });
    expect(calculateScrollProgress({ scrollTop: 500, scrollHeight: 1900, clientHeight: 900 }).progress).toBe(0.5);
    expect(calculateScrollProgress({ scrollTop: 1000, scrollHeight: 1900, clientHeight: 900 }).progress).toBe(1);
    // Clamps overscroll values safely to [0, 1].
    expect(calculateScrollProgress({ scrollTop: -120, scrollHeight: 1900, clientHeight: 900 }).progress).toBe(0);
    expect(calculateScrollProgress({ scrollTop: 1500, scrollHeight: 1900, clientHeight: 900 }).progress).toBe(1);
  });

  it('reveals below-the-fold elements on intersection and keeps them visible on upward scroll', () => {
    const { rerender } = render(<SingleRevealHarness direction="left" index={2} />);
    const el = screen.getByTestId('single');
    expect(el.getAttribute('data-scroll-reveal')).toBe('left');

    // Re-render won't crash; now test scope with explicit rects for above/below fold.
    rerender(<ScopeHarness routeKey="/dashboard" />);
    const above = screen.getByTestId('above');
    const below = screen.getByTestId('below');
    mockElementRect(above, { top: 120, bottom: 320 });
    mockElementRect(below, { top: 1400, bottom: 1650 });

    // Trigger a fresh scope mount so rects are evaluated cleanly.
    const view = render(<ScopeHarness routeKey="/billing" />);
    const above2 = view.getAllByTestId('above')[1];
    const below2 = view.getAllByTestId('below')[1];
    mockElementRect(above2, { top: 100, bottom: 260 });
    mockElementRect(below2, { top: 1400, bottom: 1650 });
    view.unmount();

    // Test directly via IntersectionObserver on a below-the-fold element.
    const BelowTest = () => {
      const ref = useRef(null);
      useScrollRevealScope(ref, { routeKey: '/roles' });
      return (
        <div ref={ref}>
          <section
            data-testid="target-below"
            data-scroll-reveal="right"
            ref={(node) => {
              if (node) mockElementRect(node, { top: 1300, bottom: 1500 });
            }}
          >
            Role permissions
          </section>
        </div>
      );
    };

    const targetView = render(<BelowTest />);
    const target = targetView.getByTestId('target-below');
    expect(target.getAttribute('data-reveal-state')).toBe('pending');

    const latestIO = io.instances[io.instances.length - 1];
    expect(latestIO.observe).toHaveBeenCalledWith(target);

    act(() => {
      latestIO.trigger(target, { isIntersecting: true, top: 600, bottom: 800 });
    });
    expect(target.getAttribute('data-reveal-state')).toBe('visible');
    expect(latestIO.unobserve).toHaveBeenCalledWith(target);

    // Scrolling upward/leaving viewport must never hide a revealed section.
    act(() => {
      latestIO.trigger(target, { isIntersecting: false, top: 1300, bottom: 1500 });
    });
    expect(target.getAttribute('data-reveal-state')).toBe('visible');
  });

  it('reveals immediately and disables observer arming under system reduced motion', () => {
    media.setReduced(true);
    expect(isReducedMotionPreferred()).toBe(true);

    const BelowTest = () => {
      const ref = useRef(null);
      useScrollRevealScope(ref, { routeKey: '/dashboard' });
      return (
        <div ref={ref}>
          <section
            data-testid="reduced-target"
            data-scroll-reveal="up"
            ref={(node) => {
              if (node) mockElementRect(node, { top: 1800, bottom: 2000 });
            }}
          >
            Always visible
          </section>
        </div>
      );
    };

    const view = render(<BelowTest />);
    expect(view.getByTestId('reduced-target').getAttribute('data-reveal-state')).toBe('visible');
    expect(io.instances.length).toBe(0);
  });

  it('promotes pending elements to visible when TenantOS personal motion preference turns on', async () => {
    const BelowTest = () => {
      const ref = useRef(null);
      useScrollRevealScope(ref, { routeKey: '/branding' });
      return (
        <div ref={ref}>
          <section
            data-testid="pref-target"
            data-scroll-reveal="up"
            ref={(node) => {
              if (node) mockElementRect(node, { top: 1600, bottom: 1800 });
            }}
          >
            Settings
          </section>
        </div>
      );
    };

    const view = render(<BelowTest />);
    const target = view.getByTestId('pref-target');
    expect(target.getAttribute('data-reveal-state')).toBe('pending');

    await act(async () => {
      document.documentElement.dataset.motion = 'reduce';
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(isReducedMotionPreferred()).toBe(true);
    expect(target.getAttribute('data-reveal-state')).toBe('visible');
  });

  it('immediately reveals pending elements and ancestors when keyboard focus lands inside', () => {
    const FocusTest = () => {
      const ref = useRef(null);
      useScrollRevealScope(ref, { routeKey: '/dashboard' });
      return (
        <div ref={ref}>
          <section
            data-testid="outer"
            data-scroll-reveal="right"
            ref={(node) => {
              if (node) mockElementRect(node, { top: 1500, bottom: 1900 });
            }}
          >
            <div
              data-testid="inner"
              data-scroll-reveal="item"
              ref={(node) => {
                if (node) mockElementRect(node, { top: 1560, bottom: 1640 });
              }}
            >
              <button type="button" data-testid="focus-btn">Checklist link</button>
            </div>
          </section>
        </div>
      );
    };

    const view = render(<FocusTest />);
    const outer = view.getByTestId('outer');
    const inner = view.getByTestId('inner');
    expect(outer.getAttribute('data-reveal-state')).toBe('pending');
    expect(inner.getAttribute('data-reveal-state')).toBe('pending');

    act(() => {
      fireEvent.focusIn(view.getByTestId('focus-btn'));
    });

    expect(inner.getAttribute('data-reveal-state')).toBe('visible');
    expect(inner.getAttribute('data-reveal-instant')).toBe('true');
    expect(outer.getAttribute('data-reveal-state')).toBe('visible');
    expect(outer.getAttribute('data-reveal-instant')).toBe('true');
  });

  it('discovers dynamically mounted async sections and cleans up observers on route change/unmount', async () => {
    const DynamicTest = ({ routeKey, showLate }) => {
      const ref = useRef(null);
      useScrollRevealScope(ref, { routeKey });
      return (
        <div ref={ref}>
          {showLate ? (
            <section
              data-testid="late-card"
              data-scroll-reveal="left"
              ref={(node) => {
                if (node) mockElementRect(node, { top: 1500, bottom: 1700 });
              }}
            >
              Async loaded card
            </section>
          ) : null}
        </div>
      );
    };

    const view = render(<DynamicTest routeKey="/dashboard" showLate={false} />);
    const firstIO = io.instances[0];
    expect(firstIO.disconnected).toBe(false);

    await act(async () => {
      view.rerender(<DynamicTest routeKey="/dashboard" showLate />);
      await Promise.resolve();
    });

    const late = view.getByTestId('late-card');
    expect(late.getAttribute('data-reveal-state')).toBe('pending');
    expect(firstIO.observe).toHaveBeenCalledWith(late);

    view.rerender(<DynamicTest routeKey="/users" showLate={false} />);
    expect(firstIO.disconnected).toBe(true);

    const secondIO = io.instances[1];
    view.unmount();
    expect(secondIO.disconnected).toBe(true);
  });

  it('updates scroll progress on scroll, reverse scroll, dynamic content height changes, and cleans up', () => {
    let scrollHeight = 2000;
    let scrollTop = 0;
    const container = document.createElement('div');
    Object.defineProperty(container, 'scrollHeight', { get: () => scrollHeight, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 1000, configurable: true });
    Object.defineProperty(container, 'scrollTop', { get: () => scrollTop, configurable: true });
    document.body.appendChild(container);

    const containerRef = { current: container };
    const view = render(<ScrollProgress routeKey="/dashboard" containerRef={containerRef} />);
    const track = view.container.querySelector('.scroll-progress');
    const bar = view.container.querySelector('.scroll-progress__bar');

    expect(track.getAttribute('aria-hidden')).toBe('true');
    expect(track.getAttribute('data-scrollable')).toBe('true');
    expect(bar.style.transform).toBe('scaleX(0.0000)');

    // Scroll down halfway -> 50%
    scrollTop = 500;
    fireEvent.scroll(container);
    expect(bar.style.transform).toBe('scaleX(0.5000)');

    // Scroll to bottom -> 100%
    scrollTop = 1000;
    fireEvent.scroll(container);
    expect(bar.style.transform).toBe('scaleX(1.0000)');

    // Scroll back up -> reverses naturally to 25%
    scrollTop = 250;
    fireEvent.scroll(container);
    expect(bar.style.transform).toBe('scaleX(0.2500)');

    // Dynamic content growth recalculates progress (250 / (3000 - 1000) = 0.125)
    scrollHeight = 3000;
    const progressRO = ro.instances[ro.instances.length - 1];
    act(() => progressRO.trigger());
    expect(bar.style.transform).toBe('scaleX(0.1250)');

    // Content shrinks below viewport -> hides indicator
    scrollHeight = 900;
    act(() => progressRO.trigger());
    expect(track.getAttribute('data-scrollable')).toBe('false');
    expect(bar.style.transform).toBe('scaleX(0.0000)');

    view.unmount();
    expect(progressRO.disconnect).toHaveBeenCalled();
    container.remove();
  });

  it('falls back to visible content when IntersectionObserver is unavailable', () => {
    globalThis.IntersectionObserver = undefined;
    const view = render(<SingleRevealHarness />);
    expect(view.getByTestId('single').getAttribute('data-reveal-state')).toBe('visible');
  });

  it('keeps scroll-motion.css mobile-safe, reduced-motion-safe, and free of permanent will-change', () => {
    expect(scrollMotionCss).toContain('overflow-x: clip;');
    expect(scrollMotionCss).toContain('--scroll-reveal-x: 0px;');
    expect(scrollMotionCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(scrollMotionCss).toContain(":root[data-motion='reduce'] [data-scroll-reveal]");
    expect(scrollMotionCss).toContain('.users-card .table tbody tr {\n  animation: none;\n}');
    // Only pending elements opt into temporary will-change.
    const willChangeBlocks = scrollMotionCss.match(/will-change:\s*opacity,\s*transform/g) || [];
    expect(willChangeBlocks).toHaveLength(1);
    expect(scrollMotionCss).toContain("[data-scroll-reveal][data-reveal-state='pending'] {\n  opacity: 0;\n  will-change: opacity, transform;");
  });
});
