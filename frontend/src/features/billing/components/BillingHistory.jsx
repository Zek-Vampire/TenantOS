import { useMemo, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import { formatCurrency, formatDate, formatMinorUnits } from '../../../utils/format.js';
import { getInvoiceStatusMeta } from '../billingContract.js';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'paid', label: 'Paid' },
  { value: 'open', label: 'Open' },
  { value: 'draft', label: 'Draft' },
  { value: 'void', label: 'Void' },
  { value: 'uncollectible', label: 'Uncollectible' },
];

/**
 * Accessible billing history table using existing TenantOS table tokens.
 * Provisional presentation pending finalized backend invoice DTO.
 * Invoice PDF / hosted links remain intentionally unavailable (no fake URLs).
 */
const isM2Invoice = (item) =>
  item?.format === 'm2' || Number.isSafeInteger(item?.amountDue) || Number.isSafeInteger(item?.amountPaid);

export default function BillingHistory({
  invoices = null,
  hasMore = false,
  status = 'ready',
  error = null,
  demo = false,
  fetchedAt = null,
  refreshing = false,
  onRetry,
}) {
  const [statusFilter, setStatusFilter] = useState('');
  const [sortDesc, setSortDesc] = useState(true);

  const list = Array.isArray(invoices) ? invoices : [];
  const usesM2Columns = list.some(isM2Invoice);

  const filtered = useMemo(() => {
    const matching = statusFilter
      ? list.filter((item) => item.status === statusFilter)
      : list;
    return matching.slice().sort((left, right) => {
      const lt = left.date ? Date.parse(left.date) : 0;
      const rt = right.date ? Date.parse(right.date) : 0;
      if (lt === rt) return String(left.reference || '').localeCompare(String(right.reference || ''));
      return sortDesc ? rt - lt : lt - rt;
    });
  }, [list, statusFilter, sortDesc]);

  return (
    <section
      className="card report-card"
      aria-labelledby="billing-history-title"
      data-scroll-reveal="up"
      data-spotlight-section=""
    >
      <div className="card__head">
        <div className="card__title-group">
          <span className="icon-plate icon-plate--muted" aria-hidden="true">
            <Icon name="creditCard" size={18} />
          </span>
          <div>
            <h3 id="billing-history-title" className="card__title">Billing history</h3>
            <p className="card__subtitle">
              {demo
                ? 'Demo-only invoice fixture. Provisional layout; not retrieved from Stripe.'
                : 'Invoice records returned by the billing service.'}
            </p>
          </div>
        </div>
        <div className="row" style={{ alignItems: 'center', gap: 'var(--space-2)' }}>
          {refreshing ? <span className="muted" role="status">Refreshing…</span> : null}
          {onRetry && status !== 'loading' ? (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry}>
              Refresh
            </button>
          ) : null}
          {demo ? (
            <span className="badge badge--pending" title="Local demonstration records only, not real Stripe invoices.">
              Demo fixture
            </span>
          ) : null}
        </div>
      </div>

      <div className="report-controls">
        <label className="report-control">
          Status
          <select
            aria-label="Filter invoices by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            disabled={status === 'loading'}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        {statusFilter ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setStatusFilter('')}
          >
            Clear filter
          </button>
        ) : null}
      </div>

      {fetchedAt && !error ? (
        <p className="muted" style={{ marginBottom: 'var(--space-2)', fontSize: 'var(--type-caption)' }}>
          Last fetched {formatDate(fetchedAt, { dateStyle: 'medium', timeStyle: 'short' })}.
        </p>
      ) : null}

      {status === 'loading' && invoices === null ? (
        <p className="muted" role="status">Loading billing history…</p>
      ) : error && invoices === null ? (
        <div className="alert" role="alert">
          <Icon name="alertCircle" size={16} />
          <span>Billing history is unavailable. {error.message || 'Unable to load invoices.'}</span>
          {onRetry ? (
            <button type="button" className="btn btn--sm" onClick={onRetry}>
              Retry
            </button>
          ) : null}
        </div>
      ) : invoices === null ? (
        <p className="muted">Billing history is unavailable for this workspace.</p>
      ) : !list.length ? (
        <div className="report-empty">
          <p>No invoices have been recorded for this workspace yet.</p>
        </div>
      ) : !filtered.length ? (
        <div className="report-empty">
          <p>No invoices match the selected status.</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setStatusFilter('')}>
            Show all invoices
          </button>
        </div>
      ) : (
        <>
          {error ? (
            <div className="alert" role="alert" style={{ marginBottom: 'var(--space-3)' }}>
              <Icon name="alertCircle" size={16} />
              <span>Refresh failed — showing last returned invoices. {error.message || ''}</span>
              {onRetry ? (
                <button type="button" className="btn btn--sm" onClick={onRetry}>
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Workspace billing history and invoices</caption>
            <thead>
              <tr>
                <th scope="col">Invoice</th>
                <th scope="col" aria-sort={sortDesc ? 'descending' : 'ascending'}>
                  <button
                    type="button"
                    className="report-sort"
                    onClick={() => setSortDesc((value) => !value)}
                  >
                    {usesM2Columns ? 'Created' : 'Date'}
                    <span aria-hidden="true">{sortDesc ? ' ↓' : ' ↑'}</span>
                  </button>
                </th>
                {usesM2Columns ? (
                  <>
                    <th scope="col">Amount due</th>
                    <th scope="col">Amount paid</th>
                  </>
                ) : (
                  <>
                    <th scope="col">Billing period</th>
                    <th scope="col">Amount</th>
                  </>
                )}
                <th scope="col">Status</th>
                <th scope="col">Document</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((invoice) => {
                const statusMeta = getInvoiceStatusMeta(invoice.status);
                const isM2 = isM2Invoice(invoice);
                const dueLabel = Number.isSafeInteger(invoice.amountDue) && invoice.currency
                  ? formatMinorUnits(invoice.amountDue, invoice.currency, 'en-US', { allowNegative: true })
                  : 'Unavailable';
                const paidLabel = Number.isSafeInteger(invoice.amountPaid) && invoice.currency
                  ? formatMinorUnits(invoice.amountPaid, invoice.currency, 'en-US', { allowNegative: true })
                  : 'Unavailable';
                const amountLabel = Number.isSafeInteger(invoice.amountCents) && invoice.currency
                  ? formatCurrency(invoice.amountCents, invoice.currency)
                  : 'Unavailable';
                const periodLabel = invoice.periodStart && invoice.periodEnd
                  ? `${formatDate(invoice.periodStart)} – ${formatDate(invoice.periodEnd)}`
                  : 'Unavailable';
                const displayDate = invoice.created || invoice.date;
                return (
                  <tr key={invoice.id}>
                    <th scope="row" data-label="Invoice">{invoice.reference}</th>
                    <td data-label={usesM2Columns ? 'Created' : 'Date'}>{displayDate ? formatDate(displayDate) : '—'}</td>
                    {usesM2Columns ? (
                      <>
                        <td data-label="Amount due">{isM2 ? dueLabel : 'Unavailable'}</td>
                        <td data-label="Amount paid">{isM2 ? paidLabel : amountLabel}</td>
                      </>
                    ) : (
                      <>
                        <td data-label="Billing period">{periodLabel}</td>
                        <td data-label="Amount">{amountLabel}</td>
                      </>
                    )}
                    <td data-label="Status">
                      <span className={`badge ${statusMeta.badge}`.trim()}>
                        <span className="badge__dot" aria-hidden="true" />
                        {statusMeta.label}
                      </span>
                    </td>
                    <td data-label="Document">
                      <span className="muted">Unavailable</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {hasMore ? (
            <p className="muted" role="status" style={{ marginTop: 'var(--space-2)', fontSize: 'var(--type-caption)' }}>
              Additional invoices exist, but pagination is not yet available through the approved API contract.
            </p>
          ) : null}
        </>
      )}

      <p className="muted" style={{ marginTop: 'var(--space-3)', fontSize: 'var(--type-caption)' }}>
        Invoice PDF and hosted Stripe links remain disabled until the backend invoice DTO and security review are approved.
        {demo ? ' Local demo rows do not represent real charges or downloadable documents.' : ''}
      </p>
    </section>
  );
}
