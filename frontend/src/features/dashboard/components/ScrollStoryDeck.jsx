import { useEffect, useRef } from 'react';
import Icon from '../../../components/Icon.jsx';
import { computeDeckCardFrame, useScrollStory } from '../../../hooks/useScrollStory.js';

/**
 * Scroll-controlled layered card deck presentation for real dashboard insights.
 * Never mutates values, keeps only the active card exposed to assistive tech,
 * and provides keyboard-accessible Previous / Next / Restore list controls.
 */
export default function ScrollStoryDeck({ insights = [], sourceLabel, onRestoreList }) {
  const trackRef = useRef(null);
  const stageRef = useRef(null);
  const cardRefs = useRef([]);
  const barRef = useRef(null);
  const counterRef = useRef(null);
  const prevBtnRef = useRef(null);
  const nextBtnRef = useRef(null);
  const count = insights.length;

  const { scrollToIndex } = useScrollStory({
    trackRef,
    stageRef,
    cardRefs,
    barRef,
    counterRef,
    prevBtnRef,
    nextBtnRef,
    count,
    enabled: count > 1,
  });

  // Apply initial layered frame immediately on mount so there is zero flash.
  useEffect(() => {
    for (let i = 0; i < count; i += 1) {
      const el = cardRefs.current[i];
      if (!el) continue;
      const frame = computeDeckCardFrame(i, 0, count);
      el.style.transform = frame.transform;
      el.style.opacity = frame.opacity;
      el.style.zIndex = String(frame.zIndex);
      const isCurrent = i === 0;
      el.dataset.deckActive = isCurrent ? 'true' : 'false';
      el.setAttribute('aria-hidden', isCurrent ? 'false' : 'true');
      if ('inert' in el) {
        el.inert = !isCurrent;
      }
    }
    if (prevBtnRef.current) prevBtnRef.current.disabled = true;
    if (nextBtnRef.current) nextBtnRef.current.disabled = count <= 1;
  }, [count, insights]);

  function getActiveIndex() {
    const raw = Number(trackRef.current?.dataset?.activeIndex);
    return Number.isFinite(raw) ? raw : 0;
  }

  return (
    <div
      ref={trackRef}
      className="insight-story"
      data-active-index="0"
    >
      <div ref={stageRef} className="insight-story__stage">
        <div className="insight-story__hud">
          <span ref={counterRef} className="insight-story__counter">
            Insight 1 of {count}
          </span>
          <div className="insight-story__actions">
            <button
              ref={prevBtnRef}
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => scrollToIndex(getActiveIndex() - 1)}
              aria-label="Previous insight"
            >
              <Icon name="chevronLeft" size={14} />
              Prev
            </button>
            <button
              ref={nextBtnRef}
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => scrollToIndex(getActiveIndex() + 1)}
              aria-label="Next insight"
            >
              Next
              <Icon name="chevronRight" size={14} />
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={onRestoreList}
            >
              Restore list
            </button>
          </div>
        </div>

        <div className="insight-story__progress" aria-hidden="true">
          <div ref={barRef} className="insight-story__bar" />
        </div>

        <ul className="insight-deck" aria-label="Insight card deck">
          {insights.map((insight, index) => (
            <li
              key={insight.id}
              ref={(node) => {
                cardRefs.current[index] = node;
              }}
              className="insight insight-deck__item"
              data-deck-active={index === 0 ? 'true' : 'false'}
              aria-hidden={index === 0 ? 'false' : 'true'}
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

        <p className="insight-deck__hint">
          Scroll to peel through insights or use Previous and Next. Restore list returns to the full view anytime.
        </p>
      </div>
    </div>
  );
}
