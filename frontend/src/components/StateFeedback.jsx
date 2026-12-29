import React from 'react';
import Icon from './Icon.jsx';

/**
 * One component for the async states: loading, empty and error.
 * Render it in place of page content, or wrap content with <StateFeedback>.
 * `skeleton` draws card placeholders instead of the spinner.
 */
export default function StateFeedback({
  status = 'loading',
  error,
  onRetry,
  isEmpty = false,
  emptyTitle = 'Nothing here yet',
  emptyDescription,
  emptyAction,
  loadingLabel = 'Loading…',
  skeleton = false,
  children,
}) {
  if (status === 'loading') {
    if (skeleton) {
      return (
        <div className="skeleton" aria-busy="true" role="status" aria-live="polite" aria-label={loadingLabel}>
          <div aria-hidden="true" className="skeleton__head">
            <div className="skeleton__bar skeleton__bar--title" />
            <div className="skeleton__bar skeleton__bar--subtitle" />
          </div>
          <div aria-hidden="true" className="skeleton__grid">
            <div className="skeleton__bar skeleton__bar--stat" />
            <div className="skeleton__bar skeleton__bar--stat" />
            <div className="skeleton__bar skeleton__bar--stat" />
            <div className="skeleton__bar skeleton__bar--stat" />
          </div>
          <div aria-hidden="true" className="skeleton__panel">
            <div className="skeleton__panel-head">
              <div className="skeleton__bar skeleton__bar--label" />
              <div className="skeleton__bar skeleton__bar--chip" />
            </div>
            <div className="skeleton__bar skeleton__bar--row" />
            <div className="skeleton__bar skeleton__bar--row skeleton__bar--row-short" />
            <div className="skeleton__bar skeleton__bar--row" />
            <div className="skeleton__bar skeleton__bar--row skeleton__bar--row-short" />
          </div>
        </div>
      );
    }
    return (
      <div className="state" role="status" aria-live="polite">
        <span className="state__spinner" aria-hidden="true" />
        <span>{loadingLabel}</span>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="state state--error" role="alert">
        <span className="state__icon" aria-hidden="true">
          <Icon name="alertCircle" size={22} />
        </span>
        <strong className="state__title">Something went wrong</strong>
        <span className="state__text">{error?.message || 'We could not load this page.'}</span>
        {error?.requestId ? <span className="muted">Request {error.requestId}</span> : null}
        {onRetry && error?.isRetryable !== false ? (
          <button type="button" className="btn btn--primary" onClick={onRetry}>
            <Icon name="refresh" size={15} />
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="state">
        <span className="state__icon state__icon--muted" aria-hidden="true">
          <Icon name="layers" size={22} />
        </span>
        <strong className="state__title">{emptyTitle}</strong>
        {emptyDescription ? <span className="state__text">{emptyDescription}</span> : null}
        {emptyAction}
      </div>
    );
  }

  return children ?? null;
}
