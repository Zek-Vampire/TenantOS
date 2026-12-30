import { isValidCalendarDay, percent, safeSum } from '../../utils/format.js';

/** True when a value is a non-negative safe integer count. */
export function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

/** Parse a strict date-only string in local time, rejecting impossible calendar dates. */
function parseDay(value) {
  if (!isValidCalendarDay(value)) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Inspect and sort daily records deterministically.
 * Duplicate date buckets are NEVER silently summed: they are collapsed into
 * one record with `requests: null` and `ambiguous: true` so React keys stay
 * unique and totals never double-count.
 */
export function analyzeDailyRecords(days) {
  const list = Array.isArray(days) ? days : [];
  const byDate = new Map();
  const duplicateDates = new Set();
  let invalidCount = 0;

  for (const entry of list) {
    const date = entry?.date;
    if (!parseDay(date)) {
      invalidCount += 1;
      continue;
    }
    const existing = byDate.get(date);
    if (existing) {
      duplicateDates.add(date);
      existing.requests = null;
      existing.ambiguous = true;
      existing.duplicateCount = (existing.duplicateCount || 1) + 1;
    } else {
      byDate.set(date, {
        date,
        requests: isCount(entry.requests) ? entry.requests : null,
      });
    }
  }

  const records = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return {
    records,
    duplicateDates: [...duplicateDates].sort(),
    invalidCount,
  };
}

/** Keep only records with a valid date label. Duplicate dates are marked ambiguous (requests: null). */
export function validDaily(days) {
  return analyzeDailyRecords(days).records;
}

/** Records that also carry a measured, non-negative request count. */
export function measuredDaily(days) {
  return validDaily(days).filter((day) => isCount(day.requests));
}

/** Filter valid daily records to an inclusive date range. Empty bounds mean open. */
export function filterByDateRange(days, { from = '', to = '' } = {}) {
  const start = parseDay(from) ? from : '';
  const end = parseDay(to) ? to : '';
  const low = start && end && start > end ? end : start;
  const high = start && end && start > end ? start : end;
  return validDaily(days).filter((day) => {
    if (low && day.date < low) return false;
    if (high && day.date > high) return false;
    return true;
  });
}

/**
 * Summarize metered API usage. Missing or invalid values stay null; they never
 * become zero.
 */
export function summarizeUsage(usage) {
  const records = validDaily(usage?.daily);
  const days = records.filter((day) => isCount(day.requests));
  const used = isCount(usage?.usedRequests) ? usage.usedRequests : null;
  const included = isCount(usage?.includedRequests) ? usage.includedRequests : null;
  const quotaPct = percent(used, included);
  const total = days.length ? safeSum(days.map((day) => day.requests)) : null;
  const peak = days.length
    ? days.reduce((best, day) => (day.requests > best.requests ? day : best), days[0])
    : null;
  const remaining = used !== null && included !== null ? included - used : null;
  const overage = remaining !== null && remaining < 0 ? -remaining : 0;
  return {
    days,
    dayCount: days.length,
    dateCount: records.length,
    firstDate: records[0]?.date || null,
    lastDate: records[records.length - 1]?.date || null,
    total,
    average: days.length && total !== null ? Math.round(total / days.length) : null,
    peak,
    used,
    included,
    quotaPct,
    remaining,
    overage: remaining === null ? null : overage,
  };
}

/**
 * Compare the last `size` measured days with the equal-length window before it.
 * Returns unavailable when the previous window is incomplete or totals zero.
 */
export function comparePeriods(days, size) {
  const measured = measuredDaily(days);
  if (!Number.isSafeInteger(size) || size < 1) {
    return { available: false, reason: 'Choose a positive period length.' };
  }
  if (measured.length < size * 2) {
    return { available: false, reason: 'Not enough recorded days for a previous period of the same length.' };
  }
  const current = measured.slice(-size);
  const previous = measured.slice(-size * 2, -size);
  const currentTotal = safeSum(current.map((day) => day.requests));
  const previousTotal = safeSum(previous.map((day) => day.requests));
  if (currentTotal === null || previousTotal === null) {
    return { available: false, reason: 'Request totals exceed safe integer precision.' };
  }
  if (previousTotal === 0) {
    return { available: false, reason: 'The previous period total is zero, so a change cannot be calculated.' };
  }
  const rawDelta = ((currentTotal - previousTotal) / previousTotal) * 100;
  const deltaPct = Math.round(rawDelta * 10) / 10;
  const direction = deltaPct > 0 ? 'up' : deltaPct < 0 ? 'down' : 'flat';
  return {
    available: true,
    size,
    currentTotal,
    previousTotal,
    deltaPct,
    direction,
    from: previous[0].date,
    to: current[current.length - 1].date,
  };
}

/**
 * Seat/seat-quota presentation. Thresholds are local display rules, not backend
 * enforcement or contract terms.
 */
export function seatUtilization(used, included) {
  if (included === Infinity) {
    return { status: 'unlimited', pct: null, remaining: null, overage: null, label: 'Unlimited seats' };
  }
  if (!isCount(included)) {
    return { status: 'unavailable', pct: null, remaining: null, overage: null, label: 'Seat limit unavailable' };
  }
  if (!isCount(used)) {
    return { status: 'unavailable', pct: null, remaining: null, overage: null, label: 'Seat usage unavailable' };
  }
  if (included === 0) {
    return {
      status: used > 0 ? 'over' : 'zero',
      pct: null,
      remaining: used > 0 ? -used : 0,
      overage: used > 0 ? used : 0,
      label: used > 0 ? `${used} over a zero seat limit` : 'No seats included',
    };
  }
  const pct = Math.round((used / included) * 100);
  const remaining = included - used;
  const status = remaining < 0 ? 'over' : pct >= 100 ? 'full' : pct >= 80 ? 'attention' : 'ok';
  const overage = remaining < 0 ? -remaining : 0;
  return { status, pct, remaining, overage, label: `${Math.min(pct, 100)}% of included seats used` };
}

/** Highest number of recorded days available as a single comparison window. */
export function availableWindowSize(days) {
  const count = measuredDaily(days).length;
  return Math.floor(count / 2);
}

const SOURCE_DEMO = 'DEMO';
const SOURCE_DERIVED = 'DERIVED';

/**
 * Separate workspace status categories. There is deliberately no single health
 * score and no claim about infrastructure availability.
 */
export function workspaceHealth({ tenant, workspaceHost, slug, stats = {}, usage, subscription, source = SOURCE_DEMO }) {
  const categories = [];
  const active = tenant?.status === 'active';

  categories.push({
    id: 'workspace',
    title: 'Workspace record',
    status: active ? 'info' : tenant?.status ? 'attention' : 'unavailable',
    statusLabel: active ? 'Active tenant record' : tenant?.status ? `Status: ${tenant.status}` : 'Tenant status unavailable',
    detail: workspaceHost || slug || 'Workspace host unavailable',
    note: 'A tenant record does not prove that every service is available.',
    source: 'LIVE',
  });

  const totalUsers = isCount(stats.totalUsers) ? stats.totalUsers : null;
  const activeUsers = isCount(stats.activeUsers) ? stats.activeUsers : null;
  const pendingInvites = isCount(stats.pendingInvites) ? stats.pendingInvites : null;
  const suspendedUsers = isCount(stats.suspendedUsers)
    ? stats.suspendedUsers
    : totalUsers !== null && activeUsers !== null && pendingInvites !== null
      ? Math.max(0, totalUsers - activeUsers - pendingInvites)
      : null;
  if (totalUsers === null && activeUsers === null && pendingInvites === null) {
    categories.push({
      id: 'members',
      title: 'Membership',
      status: 'unavailable',
      statusLabel: 'Membership counts unavailable',
      detail: 'The workspace did not return membership statistics.',
      source,
    });
  } else {
    const parts = [];
    if (activeUsers !== null) parts.push(`${activeUsers} active`);
    if (pendingInvites !== null) parts.push(`${pendingInvites} invited`);
    if (suspendedUsers !== null) parts.push(`${suspendedUsers} suspended`);
    const status = suspendedUsers > 0 ? 'attention' : 'ok';
    categories.push({
      id: 'members',
      title: 'Membership',
      status,
      statusLabel: suspendedUsers > 0 ? 'Suspended members need review' : 'No suspended members recorded',
      detail: `${parts.join(' · ')}${totalUsers !== null ? ` · ${totalUsers} total` : ''}`,
      source: suspendedUsers !== null && !isCount(stats.suspendedUsers) ? SOURCE_DERIVED : source,
      note: suspendedUsers !== null && !isCount(stats.suspendedUsers)
        ? 'Suspended count is total members minus active and invited members.'
        : undefined,
    });
  }

  const seatSource = usage && isCount(usage.seatsUsed) && isCount(usage.seatsIncluded) ? source : null;
  if (!seatSource) {
    categories.push({
      id: 'seats',
      title: 'Seat use',
      status: 'unavailable',
      statusLabel: 'Seat usage unavailable',
      detail: 'Seat counts were not returned for this workspace.',
      source,
    });
  } else {
    const seats = seatUtilization(usage.seatsUsed, usage.seatsIncluded);
    categories.push({
      id: 'seats',
      title: 'Seat use',
      status: seats.status === 'over' || seats.status === 'zero' ? 'attention' : seats.status === 'unavailable' ? 'unavailable' : 'ok',
      statusLabel: seats.label,
      detail: `${usage.seatsUsed} used of ${usage.seatsIncluded} included${seats.remaining > 0 ? ` · ${seats.remaining} remaining` : seats.overage > 0 ? ` · ${seats.overage} over` : ''}`,
      note: 'The 80% and 100% markers are display thresholds. They are not billing actions.',
      source: SOURCE_DERIVED,
    });
  }

  const quotaPct = usage ? percent(usage.usedRequests, usage.includedRequests) : null;
  if (quotaPct === null) {
    categories.push({
      id: 'requests',
      title: 'API requests',
      status: 'unavailable',
      statusLabel: 'API quota unavailable',
      detail: 'Usage or included request limit was not returned.',
      source,
    });
  } else {
    const over = usage.usedRequests > usage.includedRequests;
    categories.push({
      id: 'requests',
      title: 'API requests',
      status: over ? 'attention' : quotaPct >= 90 ? 'attention' : 'ok',
      statusLabel: over ? 'Over the included request quota' : quotaPct >= 90 ? 'Near the included request quota' : 'Within the included request quota',
      detail: `${usage.usedRequests.toLocaleString('en-US')} used of ${usage.includedRequests.toLocaleString('en-US')} included`,
      note: 'The 90% marker is a display threshold, not a backend limit.',
      source: SOURCE_DERIVED,
    });
  }

  categories.push(
    subscription
      ? {
          id: 'subscription',
          title: 'Subscription record',
          status: subscription.status === 'active' || subscription.status === 'trialing' ? 'info' : 'attention',
          statusLabel: subscription.status ? `Status: ${subscription.status.replace('_', ' ')}` : 'Status unknown',
          detail: `${subscription.planName || 'Plan unknown'}${subscription.seats ? ` · ${subscription.seats} seats` : ''}`,
          source,
        }
      : {
          id: 'subscription',
          title: 'Subscription record',
          status: 'unavailable',
          statusLabel: 'Subscription unavailable',
          detail: 'Plan details were not returned for this workspace.',
          source,
        }
  );

  return categories;
}

/**
 * Deterministic, explainable insights from existing data only. No predictions
 * and no model calls. Each insight names its source and calculation.
 */
export function deriveInsights({ stats = {}, usage, subscription } = {}) {
  const insights = [];
  const source = SOURCE_DEMO;
  const summary = summarizeUsage(usage);
  const quotaPct = summary.quotaPct;

  if (usage && Array.isArray(usage.endpoints) && usage.endpoints.length) {
    const valid = usage.endpoints.filter((item) => isCount(item?.requests) && typeof item?.path === 'string' && item.path);
    if (valid.length) {
      const top = valid.reduce((best, item) => (item.requests > best.requests ? item : best), valid[0]);
      const label = top.method === 'OTHER' || !top.method ? top.path : `${top.method} ${top.path}`;
      insights.push({
        id: 'top-route',
        title: 'Most used API route',
        value: label,
        detail: `${top.requests.toLocaleString('en-US')} recorded requests across ${valid.length} listed routes.`,
        period: 'Current billing period',
        source,
        calculation: 'Route with the highest recorded request count in the returned usage list.',
      });
    }
  }

  if (quotaPct !== null) {
    insights.push({
      id: 'quota',
      title: 'API quota used',
      value: `${quotaPct}%`,
      detail: summary.remaining !== null && summary.remaining >= 0
        ? `${summary.remaining.toLocaleString('en-US')} requests remain in the included quota.`
        : `${summary.overage.toLocaleString('en-US')} requests are over the included quota.`,
      period: 'Current billing period',
      source: SOURCE_DERIVED,
      calculation: 'Used requests divided by included requests, capped at 100% for display.',
    });
  }

  if (usage && isCount(usage.seatsUsed) && isCount(usage.seatsIncluded)) {
    const seats = seatUtilization(usage.seatsUsed, usage.seatsIncluded);
    insights.push({
      id: 'seats',
      title: 'Remaining seats',
      value: seats.remaining !== null && seats.remaining >= 0 ? String(seats.remaining) : seats.overage ? `${seats.overage} over` : 'Unavailable',
      detail: `${usage.seatsUsed} used of ${usage.seatsIncluded} included seats.`,
      period: 'Current subscription',
      source: SOURCE_DERIVED,
      calculation: 'Included seats minus used seats.',
    });
  }

  if (isCount(stats.totalUsers)) {
    const active = isCount(stats.activeUsers) ? stats.activeUsers : null;
    const invited = isCount(stats.pendingInvites) ? stats.pendingInvites : null;
    const parts = [];
    if (active !== null) parts.push(`${active} active`);
    if (invited !== null) parts.push(`${invited} invited`);
    insights.push({
      id: 'members',
      title: 'Membership status',
      value: `${stats.totalUsers} total`,
      detail: parts.length ? parts.join(' · ') : 'Only the total member count is available.',
      period: 'Current workspace',
      source: active !== null || invited !== null ? SOURCE_DERIVED : source,
      calculation: 'Counts from the workspace member statistics.',
    });
  }

  if (summary.peak) {
    insights.push({
      id: 'peak-day',
      title: 'Highest usage day',
      value: summary.peak.requests.toLocaleString('en-US'),
      detail: `${summary.peak.date} recorded the highest daily request count across ${summary.dayCount} recorded days.`,
      period: `${summary.firstDate} to ${summary.lastDate}`,
      source: SOURCE_DERIVED,
      calculation: 'Largest measured daily request count in the returned history.',
    });
  }

  const size = Math.min(7, availableWindowSize(usage?.daily));
  if (size >= 1) {
    const comparison = comparePeriods(usage?.daily, size);
    insights.push(
      comparison.available
        ? {
            id: 'recent-change',
            title: 'Recent usage change',
            value: `${comparison.deltaPct > 0 ? '+' : ''}${comparison.deltaPct}%`,
            detail: `Last ${size} recorded days (${comparison.currentTotal.toLocaleString('en-US')}) compared with the previous ${size} (${comparison.previousTotal.toLocaleString('en-US')}).`,
            period: `${comparison.from} to ${comparison.to}`,
            source: SOURCE_DERIVED,
            calculation: '(current period total minus previous period total) divided by previous period total.',
          }
        : {
            id: 'recent-change',
            title: 'Recent usage change',
            value: 'Unavailable',
            detail: comparison.reason,
            period: 'No equal comparison period available',
            source: SOURCE_DERIVED,
            calculation: 'Not calculated. No estimate or prediction is shown.',
          }
    );
  }

  return insights;
}
