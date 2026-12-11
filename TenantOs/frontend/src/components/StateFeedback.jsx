/**
 * One component for the three async states: loading, empty and error.
 * Render it in place of page content, or wrap content with <StateFeedback>.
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
  children,
}) {
  if (status === 'loading') {
    return (
      <div className="state" role="status" aria-live="polite">
        <span className="state__spinner" aria-hidden="true" />
        <span>{loadingLabel}</span>
      </div>
    );
  }

  if (status === 'error') {
    const message = error?.message || 'We could not load this page.';
    return (
      <div className="state state--error" role="alert">
        <strong>Something went wrong</strong>
        <span>{message}</span>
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
        {emptyAction}
      </div>
    );
  }

  return children ?? null;
}
