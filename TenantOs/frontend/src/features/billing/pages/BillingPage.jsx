import { useCallback } from 'react';
import UsageMetrics from '../components/UsageMetrics.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { formatCurrency, formatDate } from '../../../utils/format.js';
import { billingService } from '../services/billing.service.js';

export default function BillingPage() {
  const { slug } = useTenant();

  const loader = useCallback(async () => {
    const [usage, invoices] = await Promise.all([billingService.usage(slug), billingService.invoices(slug)]);
    return { usage, invoices };
  }, [slug]);

  const { data, status, error, reload } = useApiResource(loader, [slug]);

  return (
    <div className="page">
      <div>
        <h2 className="page__title">Billing & usage</h2>
        <p className="page__subtitle">Your plan, current usage and past invoices.</p>
      </div>

      <StateFeedback status={data ? 'ready' : status} error={error} onRetry={reload} loadingLabel="Loading billing…">
        {data ? (
          <>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', alignItems: 'start' }}>
          <section className="card">
            <h3 className="card__title">Plan</h3>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{data.usage.planName}</div>
            <p className="muted" style={{ marginTop: 4 }}>
              {formatCurrency(data.usage.monthlySpendCents, data.usage.currency)} per month · renews{' '}
              {formatDate(data.usage.renewsOn)}
            </p>
            <p style={{ marginTop: 'var(--space-4)' }} className="muted">
              Contact support to change your plan. Seat changes apply at the next renewal.
            </p>
          </section>

          <UsageMetrics usage={data.usage} />
        </div>

        <section className="card" style={{ overflowX: 'auto' }}>
          <h3 className="card__title">Invoices</h3>
          {data.invoices.items.length === 0 ? (
            <p className="muted">No invoices yet.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Period</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.invoices.items.map((invoice) => (
                  <tr key={invoice.id}>
                    <td>{invoice.number}</td>
                    <td>{invoice.period}</td>
                    <td>{formatCurrency(invoice.amountCents, invoice.currency)}</td>
                    <td>
                      <span className={`badge${invoice.status === 'paid' ? ' badge--active' : ' badge--pending'}`}>
                        {invoice.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
