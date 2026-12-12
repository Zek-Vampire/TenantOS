import { useCallback } from 'react';
import UsageMetrics from '../components/UsageMetrics.jsx';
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

export default function BillingPage() {
  const { slug } = useTenant();

  const loader = useCallback(async () => {
    const [subscription, usage] = await Promise.all([
      billingService.getSubscription(slug),
      billingService.getUsageMetrics(slug),
    ]);
    return { subscription, usage };
  }, [slug]);

  const { data, status, error, reload } = useApiResource(loader, [slug]);

  return (
    <div className="page">
      <div>
        <h2 className="page__title">Billing &amp; usage</h2>
        <p className="page__subtitle">Your Stripe subscription, renewal date and metered API usage.</p>
      </div>

      <StateFeedback
        status={data ? 'ready' : status}
        error={error}
        onRetry={reload}
        skeleton
        loadingLabel="Loading billing…"
      >
        {data ? (
          <>
            <section className="card">
              <div className="card__head">
                <h3 className="card__title">Subscription</h3>
                <span className={`badge ${STATUS_BADGE[data.subscription.status] || ''}`}>
                  {data.subscription.status.replace('_', ' ')}
                </span>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div>
                  <div className="plan__name">{data.subscription.planName}</div>
                  <div className="muted">
                    {formatCurrency(data.subscription.priceCents, data.subscription.currency)} per{' '}
                    {data.subscription.interval} · {formatNumber(data.subscription.seats)} seats
                  </div>
                </div>
                <div className="muted">
                  Renews {formatDate(data.subscription.renewsOn)}
                  {data.subscription.paymentMethod
                    ? ` · ${data.subscription.paymentMethod.brand} ending ${data.subscription.paymentMethod.last4}`
                    : ''}
                </div>
              </div>
            </section>

            <UsageMetrics usage={data.usage} />
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
