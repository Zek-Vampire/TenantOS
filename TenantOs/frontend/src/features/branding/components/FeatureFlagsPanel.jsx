const FLAG_LABELS = {
  advancedRoles: 'Advanced roles',
  ssoLogin: 'Single sign-on (SSO)',
  auditLog: 'Audit log',
  apiAccess: 'API access',
  customDomain: 'Custom domain',
};

function labelize(key) {
  if (FLAG_LABELS[key]) return FLAG_LABELS[key];
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

export default function FeatureFlagsPanel({ flags = {}, onChange, onSave, canEdit = true, saving = false }) {
  const entries = Object.entries(flags);

  return (
    <section className="card">
      <h3 className="card__title">Feature flags</h3>
      {entries.length === 0 ? (
        <p className="muted">No feature flags are available.</p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {entries.map(([key, enabled]) => (
            <label className="checkbox" key={key}>
              <input
                type="checkbox"
                checked={Boolean(enabled)}
                disabled={!canEdit || saving}
                onChange={(event) => onChange({ ...flags, [key]: event.target.checked })}
              />
              <span>{labelize(key)}</span>
            </label>
          ))}
        </div>
      )}
      {canEdit ? (
        <div className="row" style={{ marginTop: 'var(--space-4)', justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--primary" onClick={onSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save flags'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
