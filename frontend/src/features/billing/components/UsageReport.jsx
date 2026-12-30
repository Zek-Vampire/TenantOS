import { useMemo, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import { analyzeDailyRecords, filterByDateRange, isCount } from '../../dashboard/analytics.js';
import { downloadCsv, sanitizeFilename, toCsv } from '../../../utils/csv.js';
import { formatDate, formatNumber } from '../../../utils/format.js';

const COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'requests', label: 'Requests' },
];

/**
 * Accessible usage report with local filtering, sorting and CSV export.
 * Only the returned date and request count are exported.
 */
export default function UsageReport({ usage, demo = false, slug = 'workspace' }) {
  const dailyAnalysis = useMemo(() => analyzeDailyRecords(usage?.daily), [usage]);
  const all = dailyAnalysis.records;
  const duplicateCount = dailyAnalysis.duplicateDates.length;
  const measuredRows = useMemo(() => all.filter((day) => isCount(day.requests)), [all]);
  const first = all[0]?.date || '';
  const last = all[all.length - 1]?.date || '';

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sortDesc, setSortDesc] = useState(false);
  const [notice, setNotice] = useState('');

  const isFiltered = Boolean(from || to);
  const rangeInvalid = Boolean(from && to && from > to);

  const filtered = useMemo(() => {
    if (rangeInvalid) return [];
    const rows = filterByDateRange(all, { from, to });
    return sortDesc ? rows.slice().reverse() : rows;
  }, [all, from, to, sortDesc, rangeInvalid]);

  function resetRange() {
    setFrom('');
    setTo('');
    setNotice('');
  }

  function exportRows() {
    if (!filtered.length) {
      setNotice('There are no rows to export for the current filter.');
      return;
    }
    const csv = toCsv(filtered, COLUMNS);
    const scope = isFiltered ? 'filtered' : 'complete';
    const name = sanitizeFilename(`tenantos-${demo ? 'demo-' : ''}usage-${slug}-${from || first}-to-${to || last}`);
    const result = downloadCsv(`${name}.csv`, csv);
    setNotice(
      result.ok
        ? `Exported ${formatNumber(filtered.length)} ${scope} ${filtered.length === 1 ? 'row' : 'rows'} as a local CSV file.${demo ? ' Demonstration data only.' : ''}`
        : `Export failed: ${result.error}`
    );
  }

  if (!all.length) {
    return (
      <section className="card report-card" aria-labelledby="usage-report-title" data-scroll-reveal="up">
        <div className="card__head">
          <div>
            <h3 id="usage-report-title" className="card__title">Usage report</h3>
            <p className="card__subtitle">No daily records were returned, so no report is available.</p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="card report-card" aria-labelledby="usage-report-title" data-scroll-reveal="up">
      <div className="card__head">
        <div>
          <h3 id="usage-report-title" className="card__title">Usage report</h3>
          <p className="card__subtitle">
            Daily API requests from the returned usage records. Exports run in this browser.
          </p>
        </div>
        {demo ? (
          <span className="badge badge--pending" title="Local demonstration data, not a real backend export.">
            Demo data
          </span>
        ) : null}
      </div>

      <div className="report-controls">
        <label className="report-control">
          From
          <input
            type="date"
            value={from}
            min={first}
            max={last}
            onChange={(event) => setFrom(event.target.value)}
          />
        </label>
        <label className="report-control">
          To
          <input
            type="date"
            value={to}
            min={first}
            max={last}
            onChange={(event) => setTo(event.target.value)}
          />
        </label>
        {isFiltered ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={resetRange}>
            Clear range
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--sm"
          onClick={exportRows}
          disabled={!filtered.length}
          aria-describedby="usage-report-scope"
        >
          <Icon name="arrowUpRight" size={14} />
          Export CSV
        </button>
      </div>

      <p id="usage-report-scope" className="report-scope">
        {rangeInvalid
          ? 'The start date is after the end date. Select a valid range to view and export rows.'
          : isFiltered
            ? `Filtered view: ${formatNumber(filtered.length)} of ${formatNumber(all.length)} recorded ${all.length === 1 ? 'day' : 'days'}. The export includes only the visible filtered rows.`
            : `Complete view: all ${formatNumber(all.length)} recorded ${all.length === 1 ? 'day' : 'days'} (${formatDate(first)} – ${formatDate(last)}). Returned records may not cover the full billing period.`}
        {measuredRows.length !== all.length
          ? ` ${formatNumber(all.length - measuredRows.length)} rows have no unambiguous count and show Unavailable.`
          : ''}
        {duplicateCount > 0
          ? ` ${formatNumber(duplicateCount)} duplicate ${duplicateCount === 1 ? 'date was' : 'dates were'} marked Unavailable.`
          : ''}
      </p>

      {filtered.length ? (
        <div className="table-wrap">
          <table className="report-table">
            <caption>Daily API requests report</caption>
            <thead>
              <tr>
                <th scope="col" aria-sort={sortDesc ? 'descending' : 'ascending'}>
                  <button
                    type="button"
                    className="report-sort"
                    onClick={() => setSortDesc((value) => !value)}
                  >
                    Date
                    <span aria-hidden="true">{sortDesc ? ' ↓' : ' ↑'}</span>
                  </button>
                </th>
                <th scope="col">Requests</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{formatDate(day.date)}</th>
                  <td>{isCount(day.requests) ? formatNumber(day.requests) : 'Unavailable'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="report-empty">
          <p>No usage records match this date range.</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={resetRange}>
            Show all recorded days
          </button>
        </div>
      )}

      <p role="status" className="report-notice">{notice}</p>
    </section>
  );
}
