import UsageData from '../../../components/UsageData.jsx';
import Icon from '../../../components/Icon.jsx';
import { formatDate, formatNumber, percent } from '../../../utils/format.js';

function Meter({ label, used, limit, unit = 'requests', footLabel }) {
  const pct = percent(used, limit);
  if (limit === Infinity) {
    return <p>{label}: {formatNumber(used)} {unit}. No limit is set for this resource.</p>;
  }
  if (pct === null) return <p>{label}: {formatNumber(used)} {unit}. Quota unavailable.</p>;
  return (
    <div className="meter">
      <div className="meter__head">
        <span className="meter__label">{label}</span>
        <span className="muted meter__value">
          {formatNumber(used)} / {formatNumber(limit)} {unit}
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
        <div className={`meter__fill${pct >= 90 ? ' is-high' : ''}`} style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
      <div className="muted meter__foot">{footLabel || `${pct}% of the included quota used`}</div>
    </div>
  );
}

function BarList({ title, items, labelFor, max }) {
  const top = max || Math.max(...items.map((item) => item.requests), 1);
  return (
    <div className="bar-list">
      <div className="bar-list__title">{title}</div>
      {items.map((item, index) => (
        <div className="bar" key={labelFor(item)}>
          <span className="bar__label" title={labelFor(item)}>
            {labelFor(item)}
          </span>
          <span className="bar__track">
            <span
              className="bar__fill"
              style={{ width: `${Math.max(0, Math.round((item.requests / top) * 100))}%`, '--bar-index': index }}
            />
          </span>
          <span className="bar__value">{formatNumber(item.requests)}</span>
        </div>
      ))}
    </div>
  );
}

function DailyBars({ days }) {
  if (!days?.length) return null;
  const max = Math.max(...days.map((day) => day.requests), 1);
  const total = days.reduce((sum, day) => sum + day.requests, 0);
  const first = formatDate(days[0].date, { month: 'short', day: 'numeric' });
  const last = formatDate(days[days.length - 1].date, { month: 'short', day: 'numeric' });

  return (
    <div className="daily-chart">
      <div className="daily-chart__head">
        <div className="bar-list__title">Last {days.length} days</div>
        <span className="daily-chart__total">{formatNumber(total)} requests</span>
      </div>
      <div
        className="usage-bars"
        role="img"
        aria-label={`Daily API requests from ${first} to ${last}, ${formatNumber(total)} requests in total.`}
      >
        {days.map((day, index) => (
          <div
            className="usage-bars__col"
            key={day.date}
            title={`${formatDate(day.date)}: ${formatNumber(day.requests)} requests`}
          >
            <div className="usage-bars__track">
              <div
                className="usage-bars__fill"
                style={{ height: `${Math.max(0, Math.round((day.requests / max) * 100))}%`, '--bar-index': index }}
              />
            </div>
            <span className="usage-bars__label" aria-hidden="true">
              {formatDate(day.date, { day: 'numeric' })}
            </span>
          </div>
        ))}
      </div>
      <div className="daily-chart__axis">
        <span>{first}</span>
        <span>{last}</span>
      </div>
      <UsageData records={days} />
    </div>
  );
}

export default function UsageMetrics({ usage }) {
  const hasUsed = Number.isSafeInteger(usage.usedRequests) && usage.usedRequests >= 0;
  const hasLimit = Number.isSafeInteger(usage.includedRequests) && usage.includedRequests > 0;
  const overage = hasUsed && hasLimit ? usage.usedRequests - usage.includedRequests : null;
  const seatsPct = percent(usage.seatsUsed, usage.seatsIncluded);
  const quotaPct = usage.includedRequests === Infinity ? null : percent(usage.usedRequests, usage.includedRequests);
  const syncAgeMs = usage.lastSyncedAt ? Date.now() - Date.parse(usage.lastSyncedAt) : NaN;
  const syncStale = Number.isFinite(syncAgeMs) && syncAgeMs > 24 * 60 * 60 * 1000;

  // Resource indicators use text labels as well as colour.
  const usageStatus = usage.includedRequests === Infinity
    ? 'Unlimited quota'
    : quotaPct === null
      ? 'Quota unknown'
      : overage > 0
        ? 'Over quota'
        : quotaPct >= 90
          ? 'Near quota'
          : 'Within quota';

  return (
    <section className="card usage-card" data-scroll-reveal="up" data-spotlight-section="">
      <div className="card__head">
        <div className="card__title-group">
          <span className="icon-plate" aria-hidden="true">
            <Icon name="activity" size={18} />
          </span>
          <div>
            <h3 className="card__title">Metered usage</h3>
            <p className="card__subtitle">
              {formatDate(usage.periodStart)} – {formatDate(usage.periodEnd)} · last sync{' '}
              {formatDate(usage.lastSyncedAt, { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          </div>
        </div>
        <span className={`badge ${usage.syncStatus === 'synced' ? 'badge--active' : 'badge--pending'}`}>
          <span className="badge__dot" aria-hidden="true" />
          {usage.syncStatus === 'synced' ? 'Synced' : usage.syncStatus === 'syncing' ? 'Syncing' : 'Sync unknown'}
        </span>
      </div>

      <div className="meter-grid">
        <div className="meter-panel" data-scroll-reveal="item" style={{ '--reveal-index': 0 }}>
          <Meter
            label="API requests this period"
            used={usage.usedRequests}
            limit={usage.includedRequests}
          />
          {percent(usage.usedRequests, usage.includedRequests) === null ? null : overage > 0 ? (
            <p className="meter-panel__note">
              {formatNumber(overage)} requests over the quota.
            </p>
          ) : (
            <p className="meter-panel__note">
              {formatNumber(usage.includedRequests - usage.usedRequests)} requests remain in this
              period.
            </p>
          )}
        </div>

        {typeof usage.seatsIncluded === 'number' && usage.seatsIncluded > 0 ? (
          <div className="meter-panel" data-scroll-reveal="item" style={{ '--reveal-index': 1 }}>
            <Meter
              label="Team seats"
              used={usage.seatsUsed}
              limit={usage.seatsIncluded}
              unit="seats"
              footLabel={`${percent(usage.seatsUsed, usage.seatsIncluded)}% of seats assigned`}
            />
            <p className="meter-panel__note">
              Invited members count toward the seats in your plan.
            </p>
          </div>
        ) : null}
      </div>

      <div className="usage-status-row">
        <span className={`badge ${usageStatus === 'Over quota' ? 'badge--danger' : usageStatus === 'Near quota' ? 'badge--pending' : usageStatus === 'Within quota' ? 'badge--active' : ''}`}>
          <span className="badge__dot" aria-hidden="true" />
          {usageStatus}
        </span>
        {typeof usage.seatsIncluded === 'number' && seatsPct !== null ? (
          <span className={`badge ${seatsPct >= 100 ? 'badge--danger' : seatsPct >= 80 ? 'badge--pending' : 'badge--active'}`}>
            <span className="badge__dot" aria-hidden="true" />
            Seats: {seatsPct >= 100 ? 'Full' : seatsPct >= 80 ? 'Near full' : 'Available'}
          </span>
        ) : null}
        <span className="muted usage-status-row__note">
          Status labels use local display thresholds. They are not billing actions.
          {syncStale ? ' Sync timestamp is older than 24 hours.' : ''}
        </span>
      </div>

      <div className="usage-charts" data-scroll-reveal="up">
        <DailyBars days={usage.daily} />
        <BarList
          title="Top routes"
          items={usage.endpoints}
          labelFor={(item) => (item.method === 'OTHER' ? item.path : `${item.method} ${item.path}`)}
        />
      </div>
    </section>
  );
}
