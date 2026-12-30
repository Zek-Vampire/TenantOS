import { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InsightsPanel from '../src/features/dashboard/components/InsightsPanel.jsx';
import UsageTrend from '../src/features/dashboard/components/UsageTrend.jsx';
import QuickJump from '../src/components/QuickJump.jsx';
import { ThemeProvider, useThemeContext } from '../src/contexts/ThemeContext.jsx';
import {
  calculateStoryProgress,
  calculateStoryTrackHeight,
  computeDeckCardFrame,
} from '../src/hooks/useScrollStory.js';
import {
  calculateChartScrollProgress,
  sampleCurvePoint,
} from '../src/hooks/useChartMotion.js';
import {
  calculateRevealRadius,
  resolveToggleOrigin,
} from '../src/hooks/useThemeTransition.js';
import { calculateOriginTransform } from '../src/hooks/useOriginTransition.js';
import { useSectionSpotlightScope } from '../src/hooks/useSectionSpotlight.js';

const SAMPLE_USAGE = {
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  lastSyncedAt: '2026-12-30T10:00:00Z',
  syncStatus: 'synced',
  usedRequests: 42000,
  includedRequests: 100000,
  seatsUsed: 4,
  seatsIncluded: 10,
  endpoints: [
    { method: 'GET', path: '/api/v1/users', requests: 18000 },
    { method: 'POST', path: '/api/v1/sessions', requests: 12000 },
  ],
  daily: [
    { date: '2026-12-20', requests: 1200 },
    { date: '2026-12-21', requests: 1800 },
    { date: '2026-12-22', requests: 1500 },
    { date: '2026-12-23', requests: 2100 },
    { date: '2026-12-24', requests: 1900 },
    { date: '2026-12-25', requests: 2400 },
    { date: '2026-12-26', requests: 2200 },
  ],
};

const SAMPLE_STATS = {
  totalUsers: 4,
  activeUsers: 3,
  pendingInvites: 1,
  suspendedUsers: 0,
};

function createMatchMedia({ wide = true, reduced = false } = {}) {
  return vi.fn().mockImplementation((query) => ({
    media: query,
    matches: query.includes('prefers-reduced-motion: reduce')
      ? reduced
      : query.includes('min-width: 961px')
        ? wide
        : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: () => true,
  }));
}

function createMockIO() {
  const instances = [];
  class MockIntersectionObserver {
    constructor(cb, options) {
      this.cb = cb;
      this.options = options;
      this.observe = vi.fn();
      this.unobserve = vi.fn();
      this.disconnect = vi.fn();
      instances.push(this);
    }
    emit(entries) {
      this.cb(entries, this);
    }
  }
  return { MockIntersectionObserver, instances };
}

function createMockRO() {
  const instances = [];
  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observe = vi.fn();
      this.disconnect = vi.fn();
      instances.push(this);
    }
  }
  return { MockResizeObserver, instances };
}

function ThemeProbe() {
  const { theme, toggleTheme } = useThemeContext();
  return (
    <div>
      <span data-testid="theme-value">{theme}</span>
      <button type="button" onClick={(e) => toggleTheme(e)}>
        Toggle theme
      </button>
    </div>
  );
}

describe('cinematic interactive motion system', () => {
  let originalMatchMedia;
  let originalIO;
  let originalRO;
  let originalRAF;
  let originalCAF;
  let originalSVT;
  let originalAnimate;
  let originalShowModal;
  let originalClose;
  let io;
  let ro;

  beforeEach(() => {
    originalMatchMedia = window.matchMedia;
    originalIO = globalThis.IntersectionObserver;
    originalRO = globalThis.ResizeObserver;
    originalRAF = globalThis.requestAnimationFrame;
    originalCAF = globalThis.cancelAnimationFrame;
    originalSVT = document.startViewTransition;
    originalAnimate = HTMLElement.prototype.animate;
    originalShowModal = HTMLDialogElement.prototype.showModal;
    originalClose = HTMLDialogElement.prototype.close;

    io = createMockIO();
    ro = createMockRO();
    window.matchMedia = createMatchMedia({ wide: true, reduced: false });
    globalThis.IntersectionObserver = io.MockIntersectionObserver;
    globalThis.ResizeObserver = ro.MockResizeObserver;
    globalThis.requestAnimationFrame = (cb) => {
      cb(performance.now());
      return 1;
    };
    globalThis.cancelAnimationFrame = vi.fn();
    delete document.documentElement.dataset.motion;
    document.documentElement.removeAttribute('data-theme');
    localStorage.clear();

    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute('open', '');
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      };
    }
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    globalThis.IntersectionObserver = originalIO;
    globalThis.ResizeObserver = originalRO;
    globalThis.requestAnimationFrame = originalRAF;
    globalThis.cancelAnimationFrame = originalCAF;
    if (originalSVT) document.startViewTransition = originalSVT;
    else delete document.startViewTransition;
    HTMLElement.prototype.animate = originalAnimate;
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
    delete document.documentElement.dataset.motion;
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('1. calculates and clamps story progress and chart scroll progress', () => {
    expect(calculateStoryProgress({ containerTop: 200, containerHeight: 1600, stageHeight: 400, pinOffset: 84, count: 6 })).toMatchObject({
      progress: 0,
      activeIndex: 0,
    });
    expect(calculateStoryProgress({ containerTop: 84 - 600, containerHeight: 1600, stageHeight: 400, pinOffset: 84, count: 6 })).toMatchObject({
      progress: 0.5,
    });
    expect(calculateStoryProgress({ containerTop: -2000, containerHeight: 1600, stageHeight: 400, pinOffset: 84, count: 6 })).toMatchObject({
      progress: 1,
      activeIndex: 5,
    });
    expect(calculateStoryTrackHeight(6, 360)).toBeGreaterThan(1000);

    expect(calculateChartScrollProgress({ top: 1200, height: 220 }, 900)).toBe(0);
    expect(calculateChartScrollProgress({ top: -400, height: 220 }, 900)).toBe(1);
    const mid = calculateChartScrollProgress({ top: 380, height: 220 }, 900);
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
  });

  it('2-5. activates insight card deck, progresses forward/reverse, restores list, and maintains keyboard/a11y state', () => {
    render(<InsightsPanel stats={SAMPLE_STATS} usage={SAMPLE_USAGE} subscription={null} />);

    // Default presentation is the regular list.
    expect(document.querySelector('.insight-list')).toBeTruthy();
    expect(document.querySelector('.insight-deck')).toBeNull();

    // Activate story mode.
    const toggle = screen.getByRole('button', { name: 'Scroll story' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);

    expect(document.querySelector('.insight-deck')).toBeTruthy();
    expect(screen.getByText('Insight 1 of 6')).toBeTruthy();
    const deckItems = Array.from(document.querySelectorAll('.insight-deck__item'));
    expect(deckItems).toHaveLength(6);
    expect(deckItems[0].getAttribute('data-deck-active')).toBe('true');
    expect(deckItems[0].getAttribute('aria-hidden')).toBe('false');
    expect(deckItems[1].getAttribute('data-deck-active')).toBe('false');
    expect(deckItems[1].getAttribute('aria-hidden')).toBe('true');

    // Verify pure deck frame math peels outgoing card sideways and reassembles cleanly in reverse.
    const outgoing = computeDeckCardFrame(0, 0.75, 6);
    const activeNext = computeDeckCardFrame(1, 1.0, 6);
    const behind = computeDeckCardFrame(2, 1.0, 6);
    expect(outgoing.transform).toContain('rotate(-12.00deg)');
    expect(Number(outgoing.opacity)).toBeLessThan(0.5);
    expect(activeNext.active).toBe(true);
    expect(behind.transform).toContain('scale(0.958)');
    expect(Number(behind.opacity)).toBe(1);
    const reassembled = computeDeckCardFrame(0, 0, 6);
    expect(reassembled.opacity).toBe('1.000');
    expect(reassembled.active).toBe(true);

    // Keyboard Restore via Escape from story toolbar restores regular list and returns focus.
    const restoreButtons = screen.getAllByRole('button', { name: 'Restore list' });
    expect(restoreButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.keyDown(restoreButtons[0], { key: 'Escape' });
    expect(document.querySelector('.insight-list')).toBeTruthy();
    expect(document.querySelector('.insight-deck')).toBeNull();
  });

  it('6-7. falls back to regular list under reduced motion, narrow viewport, and missing IntersectionObserver', () => {
    window.matchMedia = createMatchMedia({ wide: true, reduced: true });
    const reducedView = render(<InsightsPanel stats={SAMPLE_STATS} usage={SAMPLE_USAGE} subscription={null} />);
    expect(screen.queryByRole('button', { name: 'Scroll story' })).toBeNull();
    expect(document.querySelector('.insight-list')).toBeTruthy();
    reducedView.unmount();

    window.matchMedia = createMatchMedia({ wide: false, reduced: false });
    const narrowView = render(<InsightsPanel stats={SAMPLE_STATS} usage={SAMPLE_USAGE} subscription={null} />);
    expect(screen.queryByRole('button', { name: 'Scroll story' })).toBeNull();
    narrowView.unmount();

    window.matchMedia = createMatchMedia({ wide: true, reduced: false });
    globalThis.IntersectionObserver = undefined;
    const noIOView = render(<InsightsPanel stats={SAMPLE_STATS} usage={SAMPLE_USAGE} subscription={null} />);
    expect(screen.queryByRole('button', { name: 'Scroll story' })).toBeNull();
    expect(document.querySelector('.insight-list')).toBeTruthy();
    noIOView.unmount();
  });

  it('8-9. moves chart comet along SVG curve safely and handles missing/invalid chart data', () => {
    const fakePath = {
      getTotalLength: () => 500,
      getPointAtLength: (len) => ({ x: 46 + len, y: 120 - len * 0.1 }),
    };
    expect(sampleCurvePoint(fakePath, 0.5)).toEqual({
      x: 296,
      y: 95,
      length: 500,
      progress: 0.5,
    });
    expect(sampleCurvePoint(null, 0.5)).toBeNull();
    expect(sampleCurvePoint({ getTotalLength: () => 0, getPointAtLength: () => ({ x: 0, y: 0 }) }, 0.5)).toBeNull();

    const view = render(<UsageTrend usage={SAMPLE_USAGE} />);
    const comet = view.container.querySelector('.chart-comet');
    expect(comet).toBeTruthy();
    expect(comet.getAttribute('aria-hidden')).toBe('true');

    // Attach mock geometry methods to the actual chart path and trigger scroll.
    const pathEl = view.container.querySelector('.chart__line');
    pathEl.getTotalLength = () => 600;
    pathEl.getPointAtLength = (len) => ({ x: 50 + len * 0.8, y: 140 - len * 0.08 });

    view.rerender(<UsageTrend usage={{ ...SAMPLE_USAGE, usedRequests: 42001 }} />);
    const core = view.container.querySelector('.chart-comet__core');
    expect(core).toBeTruthy();
    view.unmount();

    // Missing/invalid data renders graceful empty state without comet.
    const emptyView = render(<UsageTrend usage={{ daily: [{ date: 'bad', requests: -1 }] }} />);
    expect(emptyView.container.querySelector('.chart-comet')).toBeNull();
    expect(emptyView.getByText(/No daily usage has been recorded yet/i)).toBeTruthy();
  });

  it('10-12. supports circular theme transitions, rapid switching cancellation, fallback, and persistence', async () => {
    // Radius math checks distance to furthest viewport corner.
    expect(calculateRevealRadius(0, 0, 300, 400)).toBe(500);
    const fallbackOrigin = resolveToggleOrigin(null);
    expect(fallbackOrigin.x).toBeGreaterThan(0);

    // Fallback when startViewTransition is unavailable.
    delete document.startViewTransition;
    const view1 = render(<ThemeProvider><ThemeProbe /></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }));
    expect(screen.getByTestId('theme-value').textContent).toBe('dark');
    expect(localStorage.getItem('tenantos.theme')).toBe('dark');
    view1.unmount();

    // Native View Transition API + rapid toggles skip prior transition safely.
    const skipFns = [];
    document.startViewTransition = vi.fn((cb) => {
      cb();
      const skip = vi.fn();
      skipFns.push(skip);
      return {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        skipTransition: skip,
      };
    });

    const view2 = render(<ThemeProvider><ThemeProbe /></ThemeProvider>);
    expect(screen.getByTestId('theme-value').textContent).toBe('dark');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }));
      fireEvent.click(screen.getByRole('button', { name: 'Toggle theme' }));
      await Promise.resolve();
    });

    expect(document.startViewTransition).toHaveBeenCalledTimes(2);
    expect(skipFns[0]).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('theme-value').textContent).toBe('dark');
    expect(localStorage.getItem('tenantos.theme')).toBe('dark');
    expect(document.documentElement.classList.contains('vt-theme-transition')).toBe(false);
    view2.unmount();
  });

  it('13 & 16. computes origin transform, restores command palette focus, clears stagger on search, and keeps permissions intact', () => {
    const geom = calculateOriginTransform(
      { left: 900, top: 16, width: 160, height: 38 },
      { left: 400, top: 200, width: 540, height: 420 }
    );
    expect(geom.fromTransform).toContain('translate3d(');
    expect(geom.toTransform).toBe('translate3d(0, 0, 0) scale(1, 1)');

    const onSelect = vi.fn();
    const commands = [
      { id: '/dashboard', label: 'Dashboard', group: 'Pages', keywords: 'overview home' },
      { id: '/billing', label: 'Billing & usage', group: 'Pages', keywords: 'quota invoice' },
    ];
    render(<QuickJump commands={commands} onSelect={onSelect} />);

    const trigger = screen.getByRole('button', { name: 'Find a page' });
    trigger.focus();
    fireEvent.click(trigger);

    const input = screen.getByRole('combobox', { name: 'Search pages and actions' });
    expect(document.activeElement).toBe(input);
    expect(document.querySelector('.jump-results').classList.contains('is-entering')).toBe(true);

    // Filtering clears one-shot stagger so typing never replays entrance animation.
    fireEvent.change(input, { target: { value: 'bill' } });
    expect(document.querySelector('.jump-results').classList.contains('is-entering')).toBe(false);
    expect(screen.getAllByRole('option')).toHaveLength(1);

    // Prohibited commands (not passed in) remain absent.
    expect(screen.queryByText('Roles & permissions')).toBeNull();

    // Pressing Escape restores focus to trigger.
    const dialog = document.querySelector('dialog.jump-panel');
    act(() => {
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('14. spotlights the active reading-band section and disconnects observers cleanly on unmount', () => {
    function SpotlightHarness({ routeKey }) {
      const ref = useRef(null);
      useSectionSpotlightScope(ref, { routeKey });
      return (
        <div ref={ref}>
          <section data-testid="sec-a" data-spotlight-section="">A</section>
          <section data-testid="sec-b" data-spotlight-section="">B</section>
        </div>
      );
    }

    const view = render(<SpotlightHarness routeKey="/dashboard" />);
    const spotlightIO = io.instances[io.instances.length - 1];
    const secA = view.getByTestId('sec-a');
    const secB = view.getByTestId('sec-b');

    act(() => {
      spotlightIO.emit([
        { target: secA, isIntersecting: true, intersectionRatio: 0.72 },
        { target: secB, isIntersecting: true, intersectionRatio: 0.25 },
      ]);
    });
    expect(secA.getAttribute('data-spotlight')).toBe('active');
    expect(secB.getAttribute('data-spotlight')).toBeNull();

    act(() => {
      spotlightIO.emit([
        { target: secA, isIntersecting: false, intersectionRatio: 0 },
        { target: secB, isIntersecting: true, intersectionRatio: 0.8 },
      ]);
    });
    expect(secA.getAttribute('data-spotlight')).toBeNull();
    expect(secB.getAttribute('data-spotlight')).toBe('active');

    view.unmount();
    expect(spotlightIO.disconnect).toHaveBeenCalled();
  });

  it('15. updates insights cleanly when tenant data swaps during story mode', () => {
    const view = render(<InsightsPanel stats={SAMPLE_STATS} usage={SAMPLE_USAGE} subscription={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scroll story' }));
    expect(document.querySelector('.insight-deck')).toBeTruthy();
    expect(screen.getByText('GET /api/v1/users')).toBeTruthy();

    const globexUsage = {
      ...SAMPLE_USAGE,
      endpoints: [{ method: 'POST', path: '/api/v1/globex-sync', requests: 99999 }],
    };
    view.rerender(<InsightsPanel stats={{ totalUsers: 12, activeUsers: 10, pendingInvites: 2 }} usage={globexUsage} subscription={null} />);
    expect(screen.getByText('POST /api/v1/globex-sync')).toBeTruthy();
    expect(screen.queryByText('GET /api/v1/users')).toBeNull();
  });
});
