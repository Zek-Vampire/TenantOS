import { cleanSubscription, cleanUsage, optionalPanel } from '../../billing/metrics.js';
import { useCallback } from 'react';
import Icon from '../../../components/Icon.jsx';
import UsageMetrics from '../components/UsageMetrics.jsx';
import UsageReport from '../components/UsageReport.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { formatCurrency, formatDate, formatNumber } from '../../../utils/format.js';
import { billingService } from '../services/billing.service.js';

const STATUS_BADGE = {
  active: 'badge--active',
  trialing: 'badge--pending',
  past_due: 'badge--danger',
};

function titleCase(value = '') {
  return value ? value[0].toUpperCase() + value.slice(1) : '—';
}

export default function BillingPage() {
  const { slug, usingMocks } = useTenant();

  const loader = useCallback(
    async (signal) => {
      const [subscription, usage] = await Promise.all([
        optionalPanel(billingService.getSubscription(slug, { signal })),
        optionalPanel(billingService.getUsageMetrics(slug, { signal })),
      ]);
      return { subscription: cleanSubscription(subscription), usage: cleanUsage(usage) };
    },
    [slug]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug]);

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Account</div>
          <h2 className="page__title">Billing &amp; usage</h2>
          <p className="page__subtitle">
            {usingMocks && 'Demo data · '}Subscription, renewal date and metered API usage.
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
            {(!data.subscription || !data.usage) && (
              <div role="alert" className="notice">
                {!data.subscription && 'Subscription unavailable. '}
                {!data.usage && 'Usage unavailable. '}
                <button className="btn" onClick={reload}>Retry</button>
              </div>
            )}
            {data.subscription && <section className="card subscription-card" data-scroll-reveal="up" data-spotlight-section="">
              <div className="card__head">
                <div className="card__title-group">
                  <span className="icon-plate" aria-hidden="true">
                    <Icon name="creditCard" size={18} />
                  </span>
                  <div>
                    <h3 className="card__title">Subscription</h3>
                    <p className="card__subtitle">Current plan and billing details</p>
                  </div>
                </div>
                <span className={`badge ${STATUS_BADGE[data.subscription.status] || ''}`}>
                  <span className="badge__dot" aria-hidden="true" />
                  {data.subscription.status.replace('_', ' ')}
                </span>
              </div>

              <div className="subscription-hero">
                <div>
                  <div className="eyebrow">Current plan</div>
                  <div className="plan__name">{data.subscription.planName}</div>
                  <div className="subscription-price">
                    {formatCurrency(data.subscription.priceCents, data.subscription.currency)}
                    <span> / {data.subscription.interval}</span>
                  </div>
                </div>
                <div className="subscription-renewal">
                  <span className="subscription-renewal__label">Next renewal</span>
                  <strong className="subscription-renewal__date">
                    {formatDate(data.subscription.renewsOn)}
                  </strong>
                </div>
              </div>

              <div className="info-grid">
                <div className="info-tile" data-scroll-reveal="item" style={{ '--reveal-index': 0 }}>
                  <span className="info-tile__label">Seats</span>
                  <span className="info-tile__value">
                    {formatNumber(data.subscription.seats)} included
                  </span>
                </div>
                <div className="info-tile" data-scroll-reveal="item" style={{ '--reveal-index': 1 }}>
                  <span className="info-tile__label">Billing cycle</span>
                  <span className="info-tile__value">
                    {data.subscription.interval ? titleCase(data.subscription.interval) + 'ly' : 'Unknown'}
                  </span>
                </div>
                <div className="info-tile" data-scroll-reveal="item" style={{ '--reveal-index': 2 }}>
                  <span className="info-tile__label">Payment method</span>
                  <span className="info-tile__value">
                    {data.subscription.paymentMethod
                      ? `${data.subscription.paymentMethod.brand} ending ${data.subscription.paymentMethod.last4}`
                      : '—'}
                  </span>
                </div>
              </div>
            </section>}

            {data.usage && <UsageMetrics usage={data.usage} />}
            {data.usage && <UsageReport usage={data.usage} demo={Boolean(usingMocks)} slug={slug} />}
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
