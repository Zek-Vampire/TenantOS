import React from 'react';
import { formatDate, formatNumber } from '../utils/format.js';

export function measured(day) {
  return Number.isSafeInteger(day.requests) && day.requests >= 0;
}

/** Keyboard and touch alternative to chart hover, including unavailable readings. */
export default function UsageData({ records }) {
  return (
    <details className="usage-data">
      <summary>View usage data</summary>
      <table>
        <caption>Daily API requests</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Requests</th></tr></thead>
        <tbody>
          {records.map(day => (
            <tr key={day.date}>
              <th scope="row">{formatDate(day.date)}</th>
              <td>{measured(day) ? formatNumber(day.requests) : 'Unavailable'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
