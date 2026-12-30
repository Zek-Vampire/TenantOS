import Icon from '../../../components/Icon.jsx';

/**
 * Tenant feature flags. Each switch saves on change; `pendingKey` shows which
 * flag is on its way to the server.
 */
export default function FeatureFlagsPanel({ flags = [], canEdit = false, pendingKey, error, demo = false, onToggle }) {
  const enabledCount = flags.filter((flag) => flag.enabled).length;

  return (
    <section className="card" data-scroll-reveal="right">
      <div className="card__head">
        <div className="card__title-group">
          <span className="icon-plate" aria-hidden="true">
            <Icon name="flag" size={18} />
          </span>
          <div>
            <h3 className="card__title">Feature flags</h3>
            <p className="card__subtitle">
              {flags.length
                ? `${enabledCount} of ${flags.length} optional features are on.`
                : 'Turn optional workspace features on or off.'}
              {demo ? ' Demo-only browser state; flags never grant permissions.' : ''}
            </p>
          </div>
        </div>
      </div>

      {error ? (
        <div className="alert" role="alert">
          <Icon name="alertCircle" size={16} />
          <span>{error}</span>
        </div>
      ) : null}

      {flags.length === 0 ? (
        <p className="muted">No feature flags are available.</p>
      ) : (
        <ul className="flag-list">
          {flags.map((flag, index) => (
            <li
              className="flag"
              key={flag.key}
              data-scroll-reveal="item"
              style={{ '--reveal-index': Math.min(index, 6) }}
            >
              <div className="flag__body">
                <div className="flag__name" id={`flag-${flag.key}-label`}>
                  {flag.label}
                </div>
                <div className="muted flag__desc" id={`flag-${flag.key}-desc`}>
                  {flag.description}
                </div>
              </div>
              <div className="flag__control">
                <span className={`flag__state${flag.enabled ? ' is-on' : ''}`} aria-hidden="true">
                  {pendingKey === flag.key ? 'Updating…' : flag.enabled ? 'On' : 'Off'}
                </span>
                <label className="switch">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={flag.enabled}
                    aria-busy={pendingKey === flag.key || undefined}
                    aria-labelledby={`flag-${flag.key}-label`}
                    aria-describedby={`flag-${flag.key}-desc`}
                    checked={flag.enabled}
                    disabled={!canEdit || Boolean(pendingKey)}
                    onChange={(event) => onToggle(flag.key, event.target.checked)}
                  />
                  <span className="switch__track" aria-hidden="true" />
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
