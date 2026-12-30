import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import { useMediaQuery } from '../../../hooks/useMediaQuery.js';
import { useReducedMotion } from '../../../hooks/useScrollReveal.js';
import { deriveInsights } from '../analytics.js';
import ScrollStoryDeck from './ScrollStoryDeck.jsx';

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
  const [storyMode, setStoryMode] = useState(false);
  const isWideViewport = useMediaQuery('(min-width: 961px)');
  const reducedMotion = useReducedMotion();
  const supportsObserver = typeof IntersectionObserver === 'function';
  const storyEligible = isWideViewport && !reducedMotion && supportsObserver && insights.length >= 2;
  const activeStory = storyMode && storyEligible;
  const toggleBtnRef = useRef(null);

  useEffect(() => {
    if (storyMode && !storyEligible) {
      setStoryMode(false);
    }
  }, [storyMode, storyEligible]);

  function restoreList() {
    setStoryMode(false);
    requestAnimationFrame(() => {
      toggleBtnRef.current?.focus();
    });
  }

  return (
    <section
      className="card insights-card"
      aria-labelledby="insights-title"
      data-spotlight-section=""
      onKeyDown={(event) => {
        if (activeStory && event.key === 'Escape') {
          event.stopPropagation();
          restoreList();
        }
      }}
    >
      <div className="card__head">
        <div>
          <h3 id="insights-title" className="card__title">Insights</h3>
          <p className="card__subtitle">
            Simple rules applied to the records below. No predictions are made.
          </p>
        </div>
        <div className="insights-card__controls">
          {storyEligible ? (
            <button
              ref={toggleBtnRef}
              type="button"
              className={`btn btn--sm insights-story-toggle${activeStory ? ' btn--primary' : ''}`}
              aria-pressed={activeStory}
              onClick={() => (activeStory ? restoreList() : setStoryMode(true))}
            >
              <Icon name="layers" size={14} />
              {activeStory ? 'Restore list' : 'Scroll story'}
            </button>
          ) : null}
          <span className="badge badge--pending" title="Calculated from local demo data, not a live monitoring service.">
            Rules · demo data
          </span>
        </div>
      </div>

      {insights.length ? (
        activeStory ? (
          <ScrollStoryDeck
            insights={insights}
            sourceLabel={sourceLabel}
            onRestoreList={restoreList}
          />
        ) : (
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
        )
      ) : (
        <p className="muted">
          <Icon name="info" size={14} /> Not enough returned data to calculate an insight.
        </p>
      )}
    </section>
  );
}
