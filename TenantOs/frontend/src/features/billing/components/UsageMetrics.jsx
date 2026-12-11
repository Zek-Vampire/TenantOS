import { formatNumber, percent } from '../../../utils/format.js';

function Meter({ label, used, limit, unit }) {
  const pct = percent(used, limit);
  return (
    <div className="meter">
      <div className="meter__head">
        <span>{label}</span>
        <span className="muted">
          {formatNumber(used)} / {formatNumber(limit)} {unit}
        </span>
      </div>
      <div className="meter__track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div className={`meter__fill${pct >= 90 ? ' is-high' : ''}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function UsageMetrics({ usage }) {
  return (
    <section className="card">
      <h3 className="card__title">Usage this period</h3>
      <div style={{ display: 'grid', gap: 18 }}>
        <Meter label="Seats" used={usage.seats.used} limit={usage.seats.limit} unit="users" />
        <Meter label="Storage" used={usage.storage.usedGb} limit={usage.storage.limitGb} unit="GB" />
        <Meter label="API calls" used={usage.apiCalls.used} limit={usage.apiCalls.limit} unit="calls" />
      </div>
    </section>
  );
}
