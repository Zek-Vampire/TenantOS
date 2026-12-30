import { cleanSubscription, cleanUsage, optionalPanel } from '../../billing/metrics.js';
import { getSubscriptionStatusMeta, normalizeInvoiceListEnvelope } from '../billingContract.js';
import { useCallback, useRef } from 'react';
import Icon from '../../../components/Icon.jsx';
import UsageMetrics from '../components/UsageMetrics.jsx';
import UsageReport from '../components/UsageReport.jsx';
import BillingHistory from '../components/BillingHistory.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { formatCurrency, formatDate, formatNumber } from '../../../utils/format.js';
import { billingService } from '../services/billing.service.js';

function titleCase(value = '') {
  return value ? value[0].toUpperCase() + value.slice(1) : '—';
}

export default function BillingPage() {
  const { slug, usingMocks } = useTenant();
  const canUpdateBilling = usePermission('billing.update');
  const slugRef = useRef(slug);
  slugRef.current = slug;

  const loader = useCallback(
    async (signal) => {
      const requestSlug = slug;
      const [subscription, usage, invoiceEnvelope] = await Promise.all([
        optionalPanel(billingService.getSubscription(requestSlug, { signal })),
        optionalPanel(billingService.getUsageMetrics(requestSlug, { signal })),
        typeof billingService.getInvoices === 'function'
          ? optionalPanel(billingService.getInvoices(requestSlug, { signal }))
          : Promise.resolve(null),
      ]);
      // Discard stale responses if tenant switched while requests were in flight.
      if (slugRef.current !== requestSlug) return null;
      let invoices = null;
      if (invoiceEnvelope !== null && invoiceEnvelope !== undefined) {
        try {
          invoices = normalizeInvoiceListEnvelope(invoiceEnvelope);
        } catch {
          invoices = null;
        }
      }
      return {
        subscription: cleanSubscription(subscription),
        usage: cleanUsage(usage),
        invoices,
      };
    },
    [slug]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug]);
  const sub = data?.subscription || null;
  const subStatus = sub ? getSubscriptionStatusMeta(sub.status) : null;
  const hasPrice = sub && Number.isSafeInteger(sub.priceCents) && Boolean(sub.currency);
  const renewalOrEnd = sub?.renewsOn || sub?.periodEnd || null;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Account</div>
          <h2 className="page__title">Billing &amp; usage</h2>
          <p className="page__subtitle">
            {usingMocks && 'Demo data · '}Subscription, renewal date, billing history and metered API usage.
          </p>
        </div>
      </div>

      <StateFeedback
        status={status}
        error={error}
        onRetry={reload}
        skeleton
        loadingLabel="Loading billing…"
      >
        {data ? (
          <>
            {(!sub || !data.usage) && (
              <div role="alert" className="notice">
                {!sub && 'Subscription unavailable. '}
                {!data.usage && 'Usage unavailable. '}
                <button className="btn" onClick={reload}>Retry</button>
              </div>
            )}
            {sub && <section className="card subscription-card" data-scroll-reveal="up" data-spotlight-section="">
              <div className="card__head">
                <div className="card__title-group">
                  <span className="icon-plate" aria-hidden="true">
                    <Icon name="creditCard" size={18} />
                  </span>
                  <div>
                    <h3 className="card__title">Subscription</h3>
                    <p className="card__subtitle">
                      {usingMocks ? 'Demo plan fixture · not a live Stripe subscription' : 'Current plan and billing details'}
                    </p>
                  </div>
                </div>
                <span className={`badge ${subStatus.badge}`.trim()}>
                  <span className="badge__dot" aria-hidden="true" />
                  {subStatus.label}
                </span>
              </div>

              <div className="subscription-hero">
                <div>
                  <div className="eyebrow">Current plan</div>
                  <div className="plan__name">{sub.planName}</div>
                  <div className="subscription-price">
                    {hasPrice ? (
                      <>
                        {formatCurrency(sub.priceCents, sub.currency)}
                        {sub.interval ? <span> / {sub.interval}</span> : null}
                      </>
                    ) : (
                      <span className="muted">Price unavailable</span>
                    )}
                  </div>
                </div>
                <div className="subscription-renewal">
                  <span className="subscription-renewal__label">
                    {subStatus.key === 'canceled' ? 'Canceled on' : sub.renewsOn ? 'Next renewal' : sub.periodEnd ? 'Period ends' : 'Renewal'}
                  </span>
                  <strong className="subscription-renewal__date">
                    {subStatus.key === 'canceled' && sub.canceledAt
                      ? formatDate(sub.canceledAt)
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
                    {sub.interval ? `${titleCase(sub.interval)}ly` : 'Unknown'}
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
            </section>}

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

            {data.usage && <UsageMetrics usage={data.usage} />}
            <BillingHistory
              invoices={data.invoices}
              status={status}
              demo={Boolean(usingMocks)}
              onRetry={reload}
            />
            {data.usage && <UsageReport usage={data.usage} demo={Boolean(usingMocks)} slug={slug} />}
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
