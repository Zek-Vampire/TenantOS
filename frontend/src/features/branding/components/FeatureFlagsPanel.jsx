/**
 * Tenant feature flags. Each switch saves on change; `pendingKey` shows which
 * flag is on its way to the server.
 */
export default function FeatureFlagsPanel({ flags = [], canEdit = true, pendingKey, error, onToggle }) {
  return (
    <section className="card">
      <h3 className="card__title">Feature flags</h3>

      {error ? (
        <div className="alert" role="alert">
          {error}
        </div>
      ) : null}

      {flags.length === 0 ? (
        <p className="muted">No feature flags are available.</p>
      ) : (
        <ul className="flag-list">
          {flags.map((flag) => (
            <li className="flag" key={flag.key}>
              <div>
                <div className="flag__name" id={`flag-${flag.key}-label`}>
                  {flag.label}
                </div>
                <div className="muted flag__desc" id={`flag-${flag.key}-desc`}>
                  {flag.description}
                </div>
              </div>
              <label className="switch">
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={flag.enabled}
                  aria-labelledby={`flag-${flag.key}-label`}
                  aria-describedby={`flag-${flag.key}-desc`}
                  checked={flag.enabled}
                  disabled={!canEdit || pendingKey === flag.key}
                  onChange={(event) => onToggle(flag.key, event.target.checked)}
                />
                <span className="switch__track" aria-hidden="true" />
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
