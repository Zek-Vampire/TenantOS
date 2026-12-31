import { cleanSubscription, cleanUsage } from '../../billing/metrics.js';
import {
  formatBillingInterval,
  getSubscriptionStatusMeta,
  normalizeInvoicePageEnvelope,
} from '../billingContract.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import UsageMetrics from '../components/UsageMetrics.jsx';
import UsageReport from '../components/UsageReport.jsx';
import BillingHistory from '../components/BillingHistory.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { tokenStore } from '../../../services/tokenStore.js';
import { formatCurrency, formatDate, formatNumber } from '../../../utils/format.js';
import { billingService } from '../services/billing.service.js';

function titleCase(value = '') {
  return value ? value[0].toUpperCase() + value.slice(1) : '—';
}

function isAuthFailure(error) {
  return Boolean(error && [401, 403].includes(error.status));
}

export default function BillingPage() {
  const { slug, usingMocks } = useTenant();
  const auth = useAuthContext();
  const userId = auth?.user?.id || 'session';
  const modeKey = Boolean(usingMocks);
  const sessionGeneration = auth?.sessionGeneration ?? tokenStore.getGeneration(slug);
  const scopeKey = `${slug}|${userId}|${modeKey}|${sessionGeneration}`;
  const canUpdateBilling = usePermission('billing.update');
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;

  const [fetchedTimes, setFetchedTimes] = useState(() => ({ scopeKey, subscription: null, usage: null, invoices: null }));

  useEffect(() => {
    setFetchedTimes({ scopeKey, subscription: null, usage: null, invoices: null });
  }, [scopeKey]);

  const recordFetch = useCallback((resource, activeScope) => {
    if (scopeRef.current !== activeScope) return;
    const timestamp = new Date().toISOString();
    setFetchedTimes((previous) =>
      previous.scopeKey === activeScope
        ? { ...previous, [resource]: timestamp }
        : { scopeKey: activeScope, subscription: null, usage: null, invoices: null, [resource]: timestamp }
    );
  }, []);

  const loadSubscription = useCallback(
    async (signal) => {
      const requestScope = scopeKey;
      const raw = await billingService.getSubscription(slug, { signal });
      if (scopeRef.current !== requestScope) return null;
      const cleaned = cleanSubscription(raw);
      recordFetch('subscription', requestScope);
      return cleaned;
    },
    [slug, scopeKey, recordFetch]
  );

  const loadUsage = useCallback(
    async (signal) => {
      const requestScope = scopeKey;
      const raw = await billingService.getUsageMetrics(slug, { signal });
      if (scopeRef.current !== requestScope) return null;
      const cleaned = cleanUsage(raw);
      recordFetch('usage', requestScope);
      return cleaned;
    },
    [slug, scopeKey, recordFetch]
  );

  const loadInvoices = useCallback(
    async (signal) => {
      const requestScope = scopeKey;
      if (typeof billingService.getInvoices !== 'function') return null;
      const envelope = await billingService.getInvoices(slug, { signal });
      if (scopeRef.current !== requestScope) return null;
      if (envelope === null || envelope === undefined) return null;
      const page = normalizeInvoicePageEnvelope(envelope);
      recordFetch('invoices', requestScope);
      return page;
    },
    [slug, scopeKey, recordFetch]
  );

  const subscriptionRes = useApiResource(loadSubscription, [slug, userId, modeKey, sessionGeneration]);
  const usageRes = useApiResource(loadUsage, [slug, userId, modeKey, sessionGeneration]);
  const invoicesRes = useApiResource(loadInvoices, [slug, userId, modeKey, sessionGeneration]);

  // Clear and hide every panel immediately when any request reports 401 or 403.
  const authError = [subscriptionRes.error, usageRes.error, invoicesRes.error].find(isAuthFailure) || null;

  const sub = authError ? null : subscriptionRes.data;
  const usage = authError ? null : usageRes.data;
  const invoicePage = authError ? null : invoicesRes.data;
  const invoices = invoicePage ? invoicePage.invoices : null;
  const invoicesHasMore = Boolean(invoicePage?.hasMore);
  const subStatus = sub ? getSubscriptionStatusMeta(sub.status) : null;
  const hasPrice = sub && Number.isSafeInteger(sub.priceCents) && Boolean(sub.currency);
  const renewalOrEnd = sub?.renewsOn || sub?.periodEnd || null;
  const activeFetched = fetchedTimes.scopeKey === scopeKey ? fetchedTimes : { subscription: null, usage: null, invoices: null };

  const initialLoading =
    !authError &&
    subscriptionRes.status === 'loading' &&
    usageRes.status === 'loading' &&
    invoicesRes.status === 'loading' &&
    !sub &&
    !usage &&
    invoices === null;

  const retryAll = useCallback(() => {
    subscriptionRes.reload();
    usageRes.reload();
    invoicesRes.reload();
  }, [subscriptionRes, usageRes, invoicesRes]);

  const retrySubscription = useCallback(() => {
    if (subscriptionRes.status !== 'loading') subscriptionRes.reload();
  }, [subscriptionRes]);

  const retryUsage = useCallback(() => {
    if (usageRes.status !== 'loading') usageRes.reload();
  }, [usageRes]);

  const retryInvoices = useCallback(() => {
    if (invoicesRes.status !== 'loading') invoicesRes.reload();
  }, [invoicesRes]);

  const subIsEmpty = !authError && subscriptionRes.status === 'ready' && !subscriptionRes.error && sub === null;
  const subUnavailable = !authError && subscriptionRes.status === 'error' && !sub;
  const usageUnavailable = !authError && usageRes.status !== 'loading' && !usage;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Account</div>
          <h2 className="page__title">Billing &amp; usage</h2>
          <p className="page__subtitle">
            {modeKey && 'Demo data · '}Subscription, renewal date, billing history and metered API usage.
          </p>
        </div>
      </div>

      <StateFeedback
        status={authError ? 'error' : initialLoading ? 'loading' : 'ready'}
        error={authError}
        onRetry={authError ? retryAll : undefined}
        skeleton
        loadingLabel="Loading billing…"
      >
        {!authError ? (
          <>
            {(subUnavailable || usageUnavailable) && (
              <div role="alert" className="notice">
                {subUnavailable && 'Subscription unavailable. '}
                {usageUnavailable && 'Usage unavailable. '}
                <button
                  type="button"
                  className="btn"
                  onClick={subUnavailable && !usageUnavailable ? retrySubscription : usageUnavailable && !subUnavailable ? retryUsage : retryAll}
                >
                  Retry
                </button>
              </div>
            )}

            {subIsEmpty && (
              <section className="card" aria-label="Subscription">
                <div className="card__head">
                  <div>
                    <h3 className="card__title">Subscription</h3>
                    <p className="card__subtitle">No active subscription is recorded for this workspace.</p>
                  </div>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={retrySubscription}>
                    Refresh
                  </button>
                </div>
              </section>
            )}

            {sub && (
              <section className="card subscription-card" data-scroll-reveal="up" data-spotlight-section="">
                <div className="card__head">
                  <div className="card__title-group">
                    <span className="icon-plate" aria-hidden="true">
                      <Icon name="creditCard" size={18} />
                    </span>
                    <div>
                      <h3 className="card__title">Subscription</h3>
                      <p className="card__subtitle">
                        {modeKey ? 'Demo plan fixture · not a live Stripe subscription' : 'Current plan and billing details'}
                        {activeFetched.subscription
                          ? ` · fetched ${formatDate(activeFetched.subscription, { dateStyle: 'medium', timeStyle: 'short' })}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <div className="row" style={{ alignItems: 'center', gap: 'var(--space-2)' }}>
                    {subscriptionRes.status === 'loading' ? <span className="muted" role="status">Refreshing…</span> : null}
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={retrySubscription}
                      disabled={subscriptionRes.status === 'loading'}
                    >
                      Refresh
                    </button>
                    {sub.cancelAtPeriodEnd ? (
                      <span className="badge badge--pending">Scheduled cancellation</span>
                    ) : null}
                    <span className={`badge ${subStatus.badge}`.trim()}>
                      <span className="badge__dot" aria-hidden="true" />
                      {subStatus.label}
                    </span>
                  </div>
                </div>

                {subscriptionRes.error ? (
                  <div role="alert" className="notice" style={{ marginBottom: 'var(--space-3)' }}>
                    Refresh failed — showing last returned subscription. {subscriptionRes.error.message || ''}{' '}
                    <button type="button" className="btn btn--sm" onClick={retrySubscription}>Retry</button>
                  </div>
                ) : null}

                {sub.cancelAtPeriodEnd ? (
                  <p className="muted" role="status" style={{ marginBottom: 'var(--space-3)' }}>
                    This subscription remains {subStatus.label.toLowerCase()} until the end of the current period
                    {sub.periodEnd ? ` (${formatDate(sub.periodEnd)})` : ''}, when cancellation is scheduled.
                  </p>
                ) : null}

                <div className="subscription-hero">
                  <div>
                    <div className="eyebrow">{sub.metered ? 'Metered plan' : 'Current plan'}</div>
                    <div className="plan__name">{sub.planName}</div>
                    <div className="subscription-price">
                      {hasPrice ? (
                        <>
                          {formatCurrency(sub.priceCents, sub.currency)}
                          {sub.interval ? <span> {sub.metered ? `per unit · ${formatBillingInterval(sub.interval, sub.intervalCount)}` : `/ ${sub.intervalCount > 1 ? `${sub.intervalCount} ${sub.interval}s` : sub.interval}`}</span> : null}
                        </>
                      ) : (
                        <span className="muted">Price unavailable</span>
                      )}
                    </div>
                  </div>
                  <div className="subscription-renewal">
                    <span className="subscription-renewal__label">
                      {subStatus.key === 'canceled'
                        ? 'Canceled on'
                        : sub.cancelAtPeriodEnd
                          ? 'Cancels at period end'
                          : sub.renewsOn
                            ? 'Next renewal'
                            : sub.periodEnd
                              ? 'Period ends'
                              : 'Renewal'}
                    </span>
                    <strong className="subscription-renewal__date">
                      {subStatus.key === 'canceled' && sub.canceledAt
                        ? formatDate(sub.canceledAt)
                        : sub.cancelAtPeriodEnd && sub.periodEnd
                          ? formatDate(sub.periodEnd)
                          : renewalOrEnd
                            ? formatDate(renewalOrEnd)
                            : 'Unavailable'}
                    </strong>
                  </div>
                </div>

                <div className="info-grid">
                  <div className="info-tile" data-scroll-reveal="item" style={{ '--reveal-index': 0 }}>
                    <span className="info-tile__label">Seats</span>
                    <span className="info-tile__value">
                      {Number.isSafeInteger(sub.seats) ? `${formatNumber(sub.seats)} included` : 'Unavailable'}
                    </span>
                  </div>
                  <div className="info-tile" data-scroll-reveal="item" style={{ '--reveal-index': 1 }}>
                    <span className="info-tile__label">Billing cycle</span>
                    <span className="info-tile__value">
                      {formatBillingInterval(sub.interval, sub.intervalCount)}
                    </span>
                  </div>
                  <div className="info-tile" data-scroll-reveal="item" style={{ '--reveal-index': 2 }}>
                    <span className="info-tile__label">Payment method</span>
                    <span className="info-tile__value">
                      {sub.paymentMethod
                        ? `${sub.paymentMethod.brand} ending ${sub.paymentMethod.last4}`
                        : 'Unavailable'}
                    </span>
                  </div>
                </div>
              </section>
            )}

            <section className="card" aria-labelledby="billing-actions-title" data-scroll-reveal="up">
              <div className="card__head">
                <div className="card__title-group">
                  <span className="icon-plate icon-plate--muted" aria-hidden="true">
                    <Icon name="lock" size={17} />
                  </span>
                  <div>
                    <h3 id="billing-actions-title" className="card__title">Subscription management</h3>
                    <p className="card__subtitle">
                      Stripe checkout, cancellation and customer portal are awaiting approved backend contracts.
                    </p>
                  </div>
                </div>
                <span className="badge badge--pending">Integration pending</span>
              </div>
              <p className="muted" style={{ marginBottom: 'var(--space-3)' }}>
                {canUpdateBilling
                  ? 'Live payment actions stay disabled until plan price IDs, redirect allowlists, webhook persistence and tenant-aware billing services are finalized. No payment details are collected here.'
                  : 'Subscription changes require the billing.update permission and approved Stripe backend integration.'}
              </p>
              <div className="row" role="group" aria-label="Unavailable billing actions">
                <button type="button" className="btn btn--sm" disabled>
                  Manage plan (unavailable)
                </button>
                <button type="button" className="btn btn--sm" disabled>
                  Customer portal (unavailable)
                </button>
                <button type="button" className="btn btn--ghost btn--sm" disabled>
                  Cancel subscription (unavailable)
                </button>
              </div>
            </section>

            {usage && (
              <UsageMetrics
                usage={usage}
                demo={modeKey}
                fetchedAt={activeFetched.usage}
                refreshing={usageRes.status === 'loading'}
                staleError={usageRes.error}
                onRetry={retryUsage}
              />
            )}

            <BillingHistory
              invoices={invoices}
              hasMore={invoicesHasMore}
              status={invoicesRes.status === 'error' ? 'error' : invoicesRes.status === 'loading' ? 'loading' : 'ready'}
              error={invoicesRes.error}
              demo={modeKey}
              fetchedAt={activeFetched.invoices}
              refreshing={invoicesRes.status === 'loading' && invoices !== null}
              onRetry={retryInvoices}
            />

            {usage && <UsageReport usage={usage} demo={modeKey} slug={slug} />}
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
