import UsageData, { measured } from '../../../components/UsageData.jsx';
import Icon from '../../../components/Icon.jsx';
import { formatDate, formatNumber, percent, safeSum } from '../../../utils/format.js';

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
  const safeItems = Array.isArray(items) ? items : [];
  if (!safeItems.length) return null;
  const measuredValues = safeItems.map((item) => (Number.isSafeInteger(item.requests) && item.requests >= 0 ? item.requests : 0));
  const top = max || Math.max(...measuredValues, 1);
  return (
    <div className="bar-list">
      <div className="bar-list__title">{title}</div>
      {safeItems.map((item, index) => {
        const isMeasured = Number.isSafeInteger(item.requests) && item.requests >= 0;
        const pct = isMeasured ? Math.max(0, Math.round((item.requests / top) * 100)) : 0;
        return (
          <div className="bar" key={labelFor(item)}>
            <span className="bar__label" title={labelFor(item)}>
              {labelFor(item)}
            </span>
            <span className="bar__track">
              <span
                className="bar__fill"
                style={{ width: `${pct}%`, '--bar-index': index }}
              />
            </span>
            <span className="bar__value">{isMeasured ? formatNumber(item.requests) : 'Unavailable'}</span>
          </div>
        );
      })}
    </div>
  );
}

function DailyBars({ days }) {
  if (!days?.length) return null;
  const measuredDays = days.filter(measured);
  const max = Math.max(...measuredDays.map((day) => day.requests), 1);
  const total = measuredDays.length ? safeSum(measuredDays.map((day) => day.requests)) : null;
  const first = formatDate(days[0].date, { month: 'short', day: 'numeric' });
  const last = formatDate(days[days.length - 1].date, { month: 'short', day: 'numeric' });

  return (
    <div className="daily-chart">
      <div className="daily-chart__head">
        <div className="bar-list__title">Returned daily records ({days.length})</div>
        <span className="daily-chart__total">
          {total === null ? 'Total unavailable' : `${formatNumber(total)} requests`}
        </span>
      </div>
      <div
        className="usage-bars"
        role="img"
        aria-label={`Daily API requests from ${first} to ${last}, ${total === null ? 'total unavailable' : `${formatNumber(total)} requests`} across ${measuredDays.length} measured of ${days.length} returned days.`}
      >
        {days.map((day, index) => {
          const isMeasured = measured(day);
          return (
            <div
              className="usage-bars__col"
              key={day.date}
              title={`${formatDate(day.date)}: ${isMeasured ? `${formatNumber(day.requests)} requests` : 'Unavailable'}`}
            >
              <div className="usage-bars__track">
                <div
                  className="usage-bars__fill"
                  style={{
                    height: isMeasured ? `${Math.max(0, Math.round((day.requests / max) * 100))}%` : '0%',
                    '--bar-index': index,
                  }}
                />
              </div>
              <span className="usage-bars__label" aria-hidden="true">
                {formatDate(day.date, { day: 'numeric' })}
              </span>
            </div>
          );
        })}
      </div>
      <div className="daily-chart__axis">
        <span>{first}</span>
        <span>{last}</span>
      </div>
      <UsageData records={days} />
    </div>
  );
}

const SYNC_BADGE_META = Object.freeze({
  pending: {
    label: 'Pending sync',
    badge: 'badge--pending',
    detail: 'Usage is waiting for backend synchronization.',
  },
  syncing: {
    label: 'Syncing',
    badge: 'badge--pending',
    detail: 'Synchronization is in progress.',
  },
  retrying: {
    label: 'Retrying sync',
    badge: 'badge--pending',
    detail: 'A previous synchronization attempt did not complete and the backend reports retrying.',
  },
  failed: {
    label: 'Sync failed',
    badge: 'badge--danger',
    detail: 'Backend reports synchronization failure. Returned usage records remain visible.',
  },
  error: {
    label: 'Sync failed',
    badge: 'badge--danger',
    detail: 'Backend reports synchronization failure. Returned usage records remain visible.',
  },
  synced: {
    label: 'Synced',
    badge: 'badge--active',
    detail: 'Backend reports synchronization completed.',
  },
  unknown: {
    label: 'Sync unknown',
    badge: 'badge--pending',
    detail: 'No supported synchronization status was returned.',
  },
});

export default function UsageMetrics({
  usage,
  demo = false,
  fetchedAt = null,
  refreshing = false,
  staleError = null,
  onRetry,
}) {
  const hasUsed = Number.isSafeInteger(usage.usedRequests) && usage.usedRequests >= 0;
  const hasLimit = Number.isSafeInteger(usage.includedRequests) && usage.includedRequests > 0;
  const overage = hasUsed && hasLimit ? usage.usedRequests - usage.includedRequests : null;
  const seatsPct = percent(usage.seatsUsed, usage.seatsIncluded);
  const quotaPct = usage.includedRequests === Infinity ? null : percent(usage.usedRequests, usage.includedRequests);

  const syncMs = usage.lastSyncedAt ? Date.parse(usage.lastSyncedAt) : NaN;
  const syncKnown = Number.isFinite(syncMs);
  const syncAgeMs = syncKnown ? Date.now() - syncMs : NaN;
  const syncInFuture = syncKnown && syncAgeMs < -5 * 60 * 1000;
  const syncStale = syncKnown && !syncInFuture && syncAgeMs > 24 * 60 * 60 * 1000;
  const syncMeta = SYNC_BADGE_META[usage.syncStatus] || SYNC_BADGE_META.unknown;
  const quality = usage.dataQuality || {};
  const hasQualityIssues = Boolean(
    quality.duplicateDailyDates?.length ||
    quality.duplicateEndpoints?.length ||
    quality.reversedPeriod ||
    quality.dailyTruncated ||
    quality.endpointsTruncated ||
    quality.dailyOverflow ||
    quality.invalidSyncStatus ||
    quality.invalidMetric
  );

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

  const isUtcPeriod = Boolean(
    (usage.periodStart && usage.periodStart.endsWith('Z')) ||
    (usage.periodEnd && usage.periodEnd.endsWith('Z'))
  );
  const periodLabel = usage.periodStart && usage.periodEnd
    ? `${formatDate(usage.periodStart)} – ${formatDate(usage.periodEnd)}${isUtcPeriod ? ' (UTC boundaries)' : ''}`
    : quality.reversedPeriod
      ? 'Period invalid (reversed dates)'
      : 'Period unavailable';

  const syncLabel = syncKnown
    ? `${demo ? 'demo fixture sync' : 'backend sync'} ${formatDate(usage.lastSyncedAt, { dateStyle: 'medium', timeStyle: 'short' })}`
    : 'sync time unavailable';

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
              {periodLabel} · {syncLabel}
              {fetchedAt ? ` · fetched ${formatDate(fetchedAt, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
            </p>
          </div>
        </div>
        <div className="row" style={{ alignItems: 'center', gap: 'var(--space-2)' }}>
          {refreshing ? <span className="muted" role="status">Refreshing…</span> : null}
          {onRetry ? (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry} disabled={refreshing}>
              Refresh
            </button>
          ) : null}
          <span className={`badge ${syncMeta.badge}`}>
            <span className="badge__dot" aria-hidden="true" />
            {syncMeta.label}
          </span>
        </div>
      </div>

      {staleError ? (
        <div role="alert" className="notice" style={{ marginBottom: 'var(--space-3)' }}>
          Refresh failed — showing last returned data. {staleError.message || 'Unable to refresh usage.'}{' '}
          {onRetry ? (
            <button type="button" className="btn btn--sm" onClick={onRetry} disabled={refreshing}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {hasQualityIssues ? (
        <div role="status" className="notice" style={{ marginBottom: 'var(--space-3)' }}>
          Data quality notice:
          {quality.duplicateDailyDates?.length ? ` Duplicate dates (${quality.duplicateDailyDates.join(', ')}) are marked Unavailable and not summed.` : ''}
          {quality.duplicateEndpoints?.length ? ` Duplicate routes (${quality.duplicateEndpoints.join(', ')}) are marked Unavailable.` : ''}
          {quality.reversedPeriod ? ' Returned billing period start is after end.' : ''}
          {quality.dailyTruncated || quality.endpointsTruncated ? ' Record list exceeded display cap and was truncated.' : ''}
          {quality.dailyOverflow ? ' Returned daily total exceeded safe integer precision.' : ''}
          {quality.invalidSyncStatus ? ' Unrecognized sync status normalized to unknown.' : ''}
          {quality.invalidMetric ? ' Unrecognized usage metric was ignored.' : ''}
        </div>
      ) : null}

      {usage.syncStatus === 'failed' || usage.syncStatus === 'retrying' || usage.syncStatus === 'pending' || usage.syncStatus === 'error' ? (
        <p className="muted" role="status" style={{ marginBottom: 'var(--space-3)' }}>
          {syncMeta.detail}
        </p>
      ) : null}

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
              {demo
                ? 'Invited members count toward seats in the demo fixture.'
                : 'Seat counting follows your workspace plan policy.'}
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
          {syncInFuture ? ' Sync timestamp is in the future; freshness cannot be verified.' : ''}
          {syncStale ? ' Sync timestamp is older than 24 hours (local display heuristic).' : ''}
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
