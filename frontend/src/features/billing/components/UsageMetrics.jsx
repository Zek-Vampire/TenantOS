import { formatDate, formatNumber, percent } from '../../../utils/format.js';

function Meter({ label, used, limit }) {
  const pct = percent(used, limit);
  return (
    <div className="meter">
      <div className="meter__head">
        <span>{label}</span>
        <span className="muted">
          {formatNumber(used)} / {formatNumber(limit)} requests
        </span>
      </div>
      <div
        className="meter__track"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div className={`meter__fill${pct >= 90 ? ' is-high' : ''}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="muted meter__foot">{pct}% of the included quota used</div>
    </div>
  );
}

function BarList({ title, items, labelFor, max }) {
  const top = max || Math.max(...items.map((item) => item.requests), 1);
  return (
    <div className="bar-list">
      <div className="bar-list__title">{title}</div>
      {items.map((item) => (
        <div className="bar" key={labelFor(item)}>
          <span className="bar__label" title={labelFor(item)}>
            {labelFor(item)}
          </span>
          <span className="bar__track">
            <span
              className="bar__fill"
              style={{ width: `${Math.max(2, Math.round((item.requests / top) * 100))}%` }}
            />
          </span>
          <span className="bar__value">{formatNumber(item.requests)}</span>
        </div>
      ))}
    </div>
  );
}

export default function UsageMetrics({ usage }) {
  const overage = usage.usedRequests - usage.includedRequests;
  return (
    <section className="card">
      <div className="card__head">
        <h3 className="card__title">Metered usage</h3>
        <span className={`badge ${usage.syncStatus === 'synced' ? 'badge--active' : 'badge--pending'}`}>
          {usage.syncStatus === 'synced' ? 'Synced' : 'Syncing'}
        </span>
      </div>

      <p className="muted" style={{ marginBottom: 'var(--space-4)' }}>
        {formatDate(usage.periodStart)} – {formatDate(usage.periodEnd)} · last sync{' '}
        {formatDate(usage.lastSyncedAt, { dateStyle: 'medium', timeStyle: 'short' })}
      </p>

      <Meter label="API requests this period" used={usage.usedRequests} limit={usage.includedRequests} />

      {overage > 0 ? (
        <p className="muted" style={{ marginTop: 'var(--space-2)' }}>
          {formatNumber(overage)} requests over the quota. Stripe adds them to the next invoice.
        </p>
      ) : null}

      <div className="bars">
        <BarList title="Last 14 days" items={usage.daily} labelFor={(item) => formatDate(item.date)} />
        <BarList
          title="Top routes"
          items={usage.endpoints}
          labelFor={(item) => (item.method === 'OTHER' ? item.path : `${item.method} ${item.path}`)}
        />
      </div>
    </section>
  );
}
