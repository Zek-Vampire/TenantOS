import React, { useId, useRef, useState } from 'react';
import UsageData, { measured } from '../../../components/UsageData.jsx';
import { formatDate, formatNumber, percent } from '../../../utils/format.js';

const WIDTH = 600;
const HEIGHT = 200;
const PAD_LEFT = 46;
const PAD_RIGHT = 12;
const PAD_Y = 18;

/** Line chart of daily API requests. It only draws data returned by /billing/usage. */
export default function UsageTrend({ usage }) {
  const [range, setRange] = useState('all');
  const [hoverIndex, setHoverIndex] = useState(null);
  const svgRef = useRef(null);
  const chartId = useId().replace(/:/g, '');
  const lineGradient = `usage-line-${chartId}`;
  const areaGradient = `usage-area-${chartId}`;
  const available = (Array.isArray(usage.daily) ? usage.daily : []).filter(day =>
    day?.date && formatDate(day.date) !== '—');
  const records = range === 'all' ? available : available.slice(-7);
  const days = records.filter(measured);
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
    return <div className="card__head">
      <p>No readings in this window.</p>
      <button type="button" className="btn" onClick={() => setRange('all')}>Show all dates</button>
    </div>;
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
  const activeIndex = hoverIndex ?? null;
  const activeDay = activeIndex !== null ? days[activeIndex] : null;
  const activePoint = activeIndex !== null ? points[activeIndex] : null;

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
            {days.length} recorded days · {formatNumber(total)} requests
          </p>
        </div>
        {available.length > 7 && (
          <label className="usage-window">
            Show
            <select aria-label="Usage window" value={range} onChange={event => {
              setHoverIndex(null);
              setRange(event.target.value);
            }}>
              <option value="all">All dates</option>
              <option value="week">Last 7 dates</option>
            </select>
          </label>
        )}
        <span className="badge badge--brand" title="Full billing period">{quotaPct === null ? 'Quota unavailable' : quotaPct + '% of quota'}</span>
      </div>

      <div className="chart-wrap"
        tabIndex={0}
        role="group"
        aria-label="Daily usage. Use left and right arrows to inspect dates."
        onBlur={() => setHoverIndex(null)}
        onKeyDown={event => {
          if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
          event.preventDefault();
          const next = (hoverIndex ?? -1) + (event.key === 'ArrowRight' ? 1 : -1);
          setHoverIndex(Math.max(0, Math.min(days.length - 1, next)));
        }}>
        <svg
          key={`${range}-${days[0].date}-${days.length}`}
          ref={svgRef}
          className="chart chart--animated"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`Daily API requests for ${days.length} recorded days. Peak ${formatNumber(peak.requests)} requests on ${formatDate(peak.date)}.`}
          style={{ '--chart-line': `url(#${lineGradient})`, '--chart-area': `url(#${areaGradient})` }}
          onPointerDown={event => {
            if (event.pointerType === 'touch') event.currentTarget.parentElement.focus({ preventScroll: true });
            handlePointerMove(event);
          }}
          onPointerMove={handlePointerMove}
          onPointerLeave={event => {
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
          <path d={linePath} pathLength="1" className="chart__line" />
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
                  : index === points.length - 1
                    ? 4
                    : 2.5
              }
              className={
                index === activeIndex || index === points.length - 1
                  ? 'chart__dot is-last'
                  : 'chart__dot'
              }
            />
          ))}
        </svg>
        <span className="sr-only" aria-live="polite">
          {activeDay && formatDate(activeDay.date) + ': ' + formatNumber(activeDay.requests) + ' requests'}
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
      <UsageData records={records} />
    </>
  );
}
