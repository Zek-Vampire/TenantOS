import { useMemo } from 'react';
import Icon from '../../../components/Icon.jsx';
import { deriveInsights } from '../analytics.js';

function sourceLabel(source) {
  return source === 'DERIVED' ? 'Derived' : 'Demo data';
}

/**
 * Deterministic insights from returned demo records. Each insight shows its
 * source, period and calculation. No model call or prediction is involved.
 */
export default function InsightsPanel({ stats, usage, subscription }) {
  const insights = useMemo(
    () => deriveInsights({ stats, usage, subscription }),
    [stats, usage, subscription]
  );

  return (
    <section className="card insights-card" aria-labelledby="insights-title">
      <div className="card__head">
        <div>
          <h3 id="insights-title" className="card__title">Insights</h3>
          <p className="card__subtitle">
            Simple rules applied to the records below. No predictions are made.
          </p>
        </div>
        <span className="badge badge--pending" title="Calculated from local demo data, not a live monitoring service.">
          Rules · demo data
        </span>
      </div>

      {insights.length ? (
        <ul className="insight-list">
          {insights.map((insight, index) => (
            <li
              className="insight"
              key={insight.id}
              data-scroll-reveal="item"
              style={{ '--reveal-index': Math.min(index, 6) }}
            >
              <div className="insight__head">
                <span className="insight__title">{insight.title}</span>
                <span className={`badge ${insight.source === 'DERIVED' ? 'badge--brand' : 'badge--pending'}`}>
                  {sourceLabel(insight.source)}
                </span>
              </div>
              <div className="insight__value">{insight.value}</div>
              <p className="insight__detail">{insight.detail}</p>
              <dl className="insight__meta">
                <div>
                  <dt>Period</dt>
                  <dd>{insight.period}</dd>
                </div>
                <div>
                  <dt>Calculation</dt>
                  <dd>{insight.calculation}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          <Icon name="info" size={14} /> Not enough returned data to calculate an insight.
        </p>
      )}
    </section>
  );
}
