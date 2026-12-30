import React, { useId, useMemo, useRef, useState } from 'react';
import UsageData, { measured } from '../../../components/UsageData.jsx';
import {
  comparePeriods,
  filterByDateRange,
  summarizeUsage,
  validDaily,
} from '../analytics.js';
import { formatDate, formatNumber, percent } from '../../../utils/format.js';
import { useChartMotion } from '../../../hooks/useChartMotion.js';

const WIDTH = 600;
const HEIGHT = 200;
const PAD_LEFT = 46;
const PAD_RIGHT = 12;
const PAD_Y = 18;

function rangeLabel(range, count) {
  if (range === 'week') return `Last ${count} recorded dates`;
  if (range === 'custom') return `Custom range · ${count} dates`;
  return `All dates · ${count}`;
}

/** Line chart of daily API requests. It only draws data returned by /billing/usage. */
export default function UsageTrend({ usage }) {
  const [range, setRange] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [hoverIndex, setHoverIndex] = useState(null);
  const [selectedIndex, setSelectedIndex] = useState(null);
  const svgRef = useRef(null);
  const chartWrapRef = useRef(null);
  const linePathRef = useRef(null);
  const cometGroupRef = useRef(null);
  const cometCoreRef = useRef(null);
  const cometRingRef = useRef(null);
  const cometGlowRef = useRef(null);
  const cometGuideRef = useRef(null);
  const cometTrailRef = useRef(null);
  const chartId = useId().replace(/:/g, '');
  const lineGradient = `usage-line-${chartId}`;
  const areaGradient = `usage-area-${chartId}`;
  const available = useMemo(() => validDaily(usage?.daily), [usage?.daily]);
  const records = useMemo(() => {
    if (range === 'week') return available.slice(-7);
    if (range === 'custom') {
      if (customFrom && customTo && customFrom > customTo) return [];
      return filterByDateRange(available, { from: customFrom, to: customTo });
    }
    return available;
  }, [available, range, customFrom, customTo]);
  const days = records.filter(measured);
  const summary = useMemo(() => summarizeUsage(usage), [usage]);
  const comparison = useMemo(() => comparePeriods(available, days.length), [available, days.length]);
  const pathKey = days.length ? `${range}-${days[0].date}-${days.length}` : 'empty';

  useChartMotion({
    containerRef: chartWrapRef,
    pathRef: linePathRef,
    cometGroupRef,
    coreRef: cometCoreRef,
    ringRef: cometRingRef,
    glowRef: cometGlowRef,
    guideRef: cometGuideRef,
    trailRef: cometTrailRef,
    baselineY: HEIGHT - PAD_Y,
    pathKey,
    enabled: days.length > 1,
  });

  if (!available.some(measured)) {
    return (
      <div className="card__head">
        <div>
          <h3 className="card__title">API requests</h3>
          <p className="card__subtitle">No daily usage has been recorded yet.</p>
        </div>
      </div>
    );
  }

  if (!days.length) {
    return (
      <div className="card__head">
        <p>No readings in this window.</p>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setRange('all');
            setCustomFrom('');
            setCustomTo('');
            setSelectedIndex(null);
          }}
        >
          Show all dates
        </button>
      </div>
    );
  }

  const max = Math.max(...days.map((day) => day.requests), 1);
  const step = (WIDTH - PAD_LEFT - PAD_RIGHT) / Math.max(days.length - 1, 1);
  const points = days.map((day, index) => [
    PAD_LEFT + index * step,
    HEIGHT - PAD_Y - (day.requests / max) * (HEIGHT - PAD_Y * 2),
  ]);
  const linePath = points
    .map(([x, y], index) => {
      if (index === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const before = points[index - 2] || points[index - 1];
      const from = points[index - 1];
      const after = points[index + 1] || [x, y];
      const tension = 1 / 6;
      const control1X = from[0] + (x - before[0]) * tension;
      const control1Y = from[1] + (y - before[1]) * tension;
      const control2X = x - (after[0] - from[0]) * tension;
      const control2Y = y - (after[1] - from[1]) * tension;
      return `C${control1X.toFixed(1)} ${control1Y.toFixed(1)} ${control2X.toFixed(1)} ${control2Y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const lastPoint = points[points.length - 1];
  const firstPoint = points[0];
  const areaPath = `${linePath} L ${lastPoint[0].toFixed(1)} ${HEIGHT - PAD_Y} L ${firstPoint[0].toFixed(1)} ${HEIGHT - PAD_Y} Z`;
  const total = days.reduce((sum, day) => sum + day.requests, 0);
  const peak = days.reduce((best, day) => (day.requests > best.requests ? day : best), days[0]);
  const quotaPct = percent(usage.usedRequests, usage.includedRequests);
  const activeIndex = hoverIndex ?? selectedIndex;
  const activeDay = activeIndex !== null && activeIndex < days.length ? days[activeIndex] : null;
  const activePoint = activeIndex !== null && activeIndex < points.length ? points[activeIndex] : null;

  function resetSelection() {
    setHoverIndex(null);
    setSelectedIndex(null);
  }

  function handlePointerMove(event) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const index = Math.round((x - PAD_LEFT) / step);
    setHoverIndex(Math.min(days.length - 1, Math.max(0, index)));
  }

  return (
    <>
      <div className="card__head">
        <div>
          <h3 className="card__title">API requests</h3>
          <p className="card__subtitle">
            {rangeLabel(range, days.length)} · {formatNumber(total)} requests
          </p>
        </div>
        <div className="usage-controls">
          {available.length > 7 && (
            <label className="usage-window">
              Show
              <select
                aria-label="Usage window"
                value={range}
                onChange={(event) => {
                  resetSelection();
                  setRange(event.target.value);
                }}
              >
                <option value="all">All dates · {available.length}</option>
                <option value="week">Last 7 recorded dates</option>
                <option value="custom">Custom range</option>
              </select>
            </label>
          )}
          <span className="badge badge--brand" title="Full billing period">
            {quotaPct === null ? 'Quota unavailable' : `${quotaPct}% of quota`}
          </span>
        </div>
      </div>

      {range === 'custom' && (
        <div className="chart-range">
          <label className="usage-window">
            From
            <input
              type="date"
              aria-label="Chart start date"
              value={customFrom}
              min={available[0].date}
              max={available[available.length - 1].date}
              onChange={(event) => {
                resetSelection();
                setCustomFrom(event.target.value);
              }}
            />
          </label>
          <label className="usage-window">
            To
            <input
              type="date"
              aria-label="Chart end date"
              value={customTo}
              min={available[0].date}
              max={available[available.length - 1].date}
              onChange={(event) => {
                resetSelection();
                setCustomTo(event.target.value);
              }}
            />
          </label>
          <span className="muted chart-range__note">
            {customFrom && customTo && customFrom > customTo
              ? 'The start date is after the end date, so no dates are shown. '
              : ''}
            Available records: {formatDate(available[0].date)} – {formatDate(available[available.length - 1].date)}.
          </span>
        </div>
      )}

      <div
        ref={chartWrapRef}
        className="chart-wrap"
        tabIndex={0}
        role="group"
        aria-label="Daily usage chart. Use left and right arrows to inspect dates. Press Enter to keep a date selected."
        onBlur={() => setHoverIndex(null)}
        onKeyDown={(event) => {
          const current = activeIndex ?? -1;
          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            event.preventDefault();
            const next = current + (event.key === 'ArrowRight' ? 1 : -1);
            setHoverIndex(Math.max(0, Math.min(days.length - 1, next)));
          } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            setHoverIndex(event.key === 'Home' ? 0 : days.length - 1);
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (activeIndex !== null && activeIndex < days.length) {
              setSelectedIndex(selectedIndex === activeIndex ? null : activeIndex);
            }
          } else if (event.key === 'Escape') {
            resetSelection();
          }
        }}
      >
        <svg
          key={`${range}-${days[0].date}-${days.length}`}
          ref={svgRef}
          className="chart chart--animated"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`Daily API requests for ${days.length} recorded days. Peak ${formatNumber(peak.requests)} requests on ${formatDate(peak.date)}.`}
          style={{ '--chart-line': `url(#${lineGradient})`, '--chart-area': `url(#${areaGradient})` }}
          onPointerDown={(event) => {
            if (event.pointerType === 'touch') event.currentTarget.parentElement.focus({ preventScroll: true });
            handlePointerMove(event);
          }}
          onPointerMove={handlePointerMove}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch') setHoverIndex(null);
          }}
        >
          <title>Daily API requests</title>
          <defs>
            <linearGradient id={lineGradient} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--tenant-primary)" />
              <stop offset="100%" stopColor="var(--tenant-secondary)" />
            </linearGradient>
            <linearGradient id={areaGradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--tenant-primary)" stopOpacity="0.26" />
              <stop offset="100%" stopColor="var(--tenant-primary)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 0.5, 1].map((fraction) => {
            const y = HEIGHT - PAD_Y - fraction * (HEIGHT - PAD_Y * 2);
            return (
              <g key={fraction}>
                <line
                  x1={PAD_LEFT}
                  x2={WIDTH - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  className="chart__grid"
                />
                <text x={0} y={y + 3.5} className="chart__label">
                  {formatNumber(Math.round(max * fraction))}
                </text>
              </g>
            );
          })}
          <path d={areaPath} className="chart__area" />
          <path ref={linePathRef} d={linePath} pathLength="1" className="chart__line" />
          {days.length > 1 ? (
            <g
              ref={cometGroupRef}
              className="chart-comet"
              aria-hidden="true"
              data-comet-visible="false"
              style={{ opacity: 0 }}
            >
              <path ref={cometTrailRef} d={linePath} className="chart-comet__trail" />
              <line
                ref={cometGuideRef}
                x1={firstPoint[0]}
                x2={firstPoint[0]}
                y1={firstPoint[1]}
                y2={HEIGHT - PAD_Y}
                className="chart-comet__guide"
              />
              <rect
                ref={cometGlowRef}
                x={firstPoint[0] - 12}
                y={firstPoint[1] - 12}
                width={24}
                height={24}
                rx={12}
                className="chart-comet__glow"
              />
              <rect
                ref={cometRingRef}
                x={firstPoint[0] - 6.5}
                y={firstPoint[1] - 6.5}
                width={13}
                height={13}
                rx={6.5}
                className="chart-comet__ring"
              />
              <rect
                ref={cometCoreRef}
                x={firstPoint[0] - 3}
                y={firstPoint[1] - 3}
                width={6}
                height={6}
                rx={3}
                className="chart-comet__core"
              />
            </g>
          ) : null}
          {activePoint ? (
            <line
              x1={activePoint[0]}
              x2={activePoint[0]}
              y1={PAD_Y}
              y2={HEIGHT - PAD_Y}
              className="chart__guide"
            />
          ) : null}
          {points.map(([x, y], index) => (
            <circle
              key={days[index].date}
              cx={x}
              cy={y}
              r={
                index === activeIndex
                  ? 5
                  : index === selectedIndex
                    ? 5
                    : index === points.length - 1
                      ? 4
                      : 2.5
              }
              className={
                index === activeIndex || index === selectedIndex || index === points.length - 1
                  ? 'chart__dot is-last'
                  : 'chart__dot'
              }
            />
          ))}
        </svg>
        <span className="sr-only" aria-live="polite">
          {activeDay
            ? `${formatDate(activeDay.date)}: ${formatNumber(activeDay.requests)} requests${selectedIndex === activeIndex ? ', selected' : ''}`
            : ''}
        </span>
        {activeDay && activePoint ? (
          <div
            className="chart-tooltip"
            aria-hidden="true"
            style={{
              left: `clamp(68px, ${(activePoint[0] / WIDTH) * 100}%, 100% - 68px)`,
              top: `${(activePoint[1] / HEIGHT) * 100}%`,
            }}
          >
            <span className="chart-tooltip__date">
              {formatDate(activeDay.date, { month: 'short', day: 'numeric' })}
            </span>
            <span className="chart-tooltip__value">
              {formatNumber(activeDay.requests)} requests
            </span>
          </div>
        ) : null}
      </div>

      <div className="chart-axis">
        <span>{formatDate(days[0].date)}</span>
        <span className="chart-axis__peak">
          Peak: {formatNumber(peak.requests)} on {formatDate(peak.date, { month: 'short', day: 'numeric' })}
        </span>
        <span>{formatDate(days[days.length - 1].date)}</span>
      </div>

      <p className="chart-compare">
        {comparison.available
          ? `Compared with the previous ${comparison.size} recorded ${comparison.size === 1 ? 'day' : 'days'} (${formatNumber(comparison.previousTotal)} requests): ${
              comparison.deltaPct > 0 ? '+' : ''
            }${comparison.deltaPct}% ${comparison.direction === 'flat' ? '(unchanged)' : comparison.direction}.`
          : `Comparison unavailable: ${comparison.reason}`}
      </p>

      <UsageData records={records} />
      <p className="sr-only">
        Summary: {summary.dayCount} measured {summary.dayCount === 1 ? 'day' : 'days'}, {formatNumber(total)} requests in the selected window.
      </p>
    </>
  );
}
