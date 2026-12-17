import { formatDate, formatNumber, percent } from '../../../utils/format.js';

const WIDTH = 600;
const HEIGHT = 190;
const PAD_X = 10;
const PAD_Y = 16;

/** Line chart of daily API requests. It only draws data returned by /billing/usage. */
export default function UsageTrend({ usage }) {
  const days = (usage.daily || []).filter((day) => typeof day.requests === 'number');
  if (!days.length) {
    return (
      <div className="card__head">
        <div>
          <h3 className="card__title">API requests</h3>
          <p className="card__subtitle">No daily usage has been recorded yet.</p>
        </div>
      </div>
    );
  }

  const max = Math.max(...days.map((day) => day.requests), 1);
  const step = (WIDTH - PAD_X * 2) / Math.max(days.length - 1, 1);
  const points = days.map((day, index) => [
    PAD_X + index * step,
    HEIGHT - PAD_Y - (day.requests / max) * (HEIGHT - PAD_Y * 2),
  ]);
  const linePath = points
    .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
  const lastPoint = points[points.length - 1];
  const firstPoint = points[0];
  const areaPath = `${linePath} L ${lastPoint[0].toFixed(1)} ${HEIGHT - PAD_Y} L ${firstPoint[0].toFixed(1)} ${HEIGHT - PAD_Y} Z`;
  const total = days.reduce((sum, day) => sum + day.requests, 0);
  const peak = days.reduce((best, day) => (day.requests > best.requests ? day : best), days[0]);
  const quotaPct = percent(usage.usedRequests, usage.includedRequests);

  return (
    <>
      <div className="card__head">
        <div>
          <h3 className="card__title">API requests</h3>
          <p className="card__subtitle">
            Last {days.length} days · {formatNumber(total)} requests
          </p>
        </div>
        <span className="badge badge--brand">{quotaPct}% of quota</span>
      </div>

      <div className="chart-wrap">
        <svg
          className="chart"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label={`Daily API requests for the last ${days.length} days. Peak ${formatNumber(peak.requests)} requests on ${formatDate(peak.date)}.`}
        >
          <title>Daily API requests</title>
          {[0.25, 0.5, 0.75, 1].map((fraction) => {
            const y = HEIGHT - PAD_Y - fraction * (HEIGHT - PAD_Y * 2);
            return (
              <line
                key={fraction}
                x1={PAD_X}
                x2={WIDTH - PAD_X}
                y1={y}
                y2={y}
                className="chart__grid"
              />
            );
          })}
          <line
            x1={PAD_X}
            x2={WIDTH - PAD_X}
            y1={HEIGHT - PAD_Y}
            y2={HEIGHT - PAD_Y}
            className="chart__grid"
          />
          <path d={areaPath} className="chart__area" />
          <path d={linePath} className="chart__line" />
          {points.map(([x, y], index) => (
            <circle
              key={days[index].date}
              cx={x}
              cy={y}
              r={index === points.length - 1 ? 4 : 2.5}
              className={index === points.length - 1 ? 'chart__dot is-last' : 'chart__dot'}
            />
          ))}
        </svg>
      </div>

      <div className="chart-axis">
        <span>{formatDate(days[0].date)}</span>
        <span className="chart-axis__peak">
          Peak: {formatNumber(peak.requests)} on {formatDate(peak.date, { month: 'short', day: 'numeric' })}
        </span>
        <span>{formatDate(days[days.length - 1].date)}</span>
      </div>
    </>
  );
}
