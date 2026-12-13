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
  loadingLabel = 'Loading…',
  skeleton = false,
  children,
}) {
  if (status === 'loading') {
    if (skeleton) {
      return (
        <div className="skeleton" role="status" aria-live="polite" aria-label={loadingLabel}>
          <div className="skeleton__bar skeleton__bar--title" />
          <div className="skeleton__grid">
            <div className="skeleton__bar" />
            <div className="skeleton__bar" />
            <div className="skeleton__bar" />
          </div>
          <div className="skeleton__bar skeleton__bar--tall" />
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
        <strong>Something went wrong</strong>
        <span>{error?.message || 'We could not load this page.'}</span>
        {error?.requestId ? <span className="muted">Request {error.requestId}</span> : null}
        {onRetry ? (
          <button type="button" className="btn" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="state">
        <strong>{emptyTitle}</strong>
        {emptyDescription ? <span>{emptyDescription}</span> : null}
      </div>
    );
  }

  return children ?? null;
}
