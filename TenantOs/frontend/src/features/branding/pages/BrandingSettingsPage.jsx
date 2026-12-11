import { useEffect, useState } from 'react';
import FeatureFlagsPanel from '../components/FeatureFlagsPanel.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { brandingService } from '../services/branding.service.js';

export default function BrandingSettingsPage() {
  const { tenant, slug, status, error, reloadTenant, updateBranding } = useTenant();
  const canManageBranding = usePermission('branding.manage');
  const canManageFlags = usePermission('flags.manage');

  const [form, setForm] = useState(null);
  const [flags, setFlags] = useState({});
  const [feedback, setFeedback] = useState(null);
  const [savingBranding, setSavingBranding] = useState(false);
  const [savingFlags, setSavingFlags] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    setForm({
      displayName: tenant.branding?.displayName || tenant.name || '',
      primaryColor: tenant.branding?.primaryColor || '#4f46e5',
      secondaryColor: tenant.branding?.secondaryColor || '#0ea5e9',
      logoUrl: tenant.branding?.logoUrl || '',
      supportEmail: tenant.branding?.supportEmail || '',
    });
    setFlags(tenant.featureFlags || {});
  }, [tenant]);

  function setField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    if (name === 'primaryColor' || name === 'secondaryColor') {
      updateBranding({ [name]: value });
    }
  }

  async function saveBranding(event) {
    event.preventDefault();
    setFeedback(null);
    setSavingBranding(true);
    try {
      const result = await brandingService.updateBranding({ branding: form, tenantSlug: slug });
      updateBranding(result.branding);
      setFeedback({ type: 'ok', message: 'Branding saved.' });
      reloadTenant({ quiet: true });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSavingBranding(false);
    }
  }

  async function saveFlags() {
    setFeedback(null);
    setSavingFlags(true);
    try {
      const result = await brandingService.updateFeatureFlags({ flags, tenantSlug: slug });
      setFlags(result.featureFlags);
      setFeedback({ type: 'ok', message: 'Feature flags saved.' });
      reloadTenant({ quiet: true });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSavingFlags(false);
    }
  }

  return (
    <div className="page">
      <div>
        <h2 className="page__title">Branding & features</h2>
        <p className="page__subtitle">Make the workspace look like your brand. Turn optional features on or off.</p>
      </div>

      {feedback ? (
        <div
          className={feedback.type === 'error' ? 'alert' : 'card'}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          {feedback.message}
        </div>
      ) : null}

      <StateFeedback status={form ? 'ready' : status} error={error} onRetry={reloadTenant} loadingLabel="Loading branding…">
        {form ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', alignItems: 'start' }}>
          <form className="card" onSubmit={saveBranding}>
            <h3 className="card__title">Brand</h3>

            <div className="field">
              <label className="field__label" htmlFor="brand-name">
                Display name
              </label>
              <input
                id="brand-name"
                value={form.displayName}
                onChange={(event) => setField('displayName', event.target.value)}
                disabled={!canManageBranding}
              />
            </div>

            <div className="field">
              <span className="field__label">Primary color</span>
              <div className="swatch-row">
                <input
                  type="color"
                  aria-label="Primary color"
                  value={form.primaryColor}
                  onChange={(event) => setField('primaryColor', event.target.value)}
                  disabled={!canManageBranding}
                />
                <input
                  aria-label="Primary color hex"
                  value={form.primaryColor}
                  onChange={(event) => setField('primaryColor', event.target.value)}
                  disabled={!canManageBranding}
                />
              </div>
            </div>

            <div className="field">
              <span className="field__label">Secondary color</span>
              <div className="swatch-row">
                <input
                  type="color"
                  aria-label="Secondary color"
                  value={form.secondaryColor}
                  onChange={(event) => setField('secondaryColor', event.target.value)}
                  disabled={!canManageBranding}
                />
                <input
                  aria-label="Secondary color hex"
                  value={form.secondaryColor}
                  onChange={(event) => setField('secondaryColor', event.target.value)}
                  disabled={!canManageBranding}
                />
              </div>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="brand-logo">
                Logo URL
              </label>
              <input
                id="brand-logo"
                value={form.logoUrl}
                onChange={(event) => setField('logoUrl', event.target.value)}
                placeholder="https://…/logo.png"
                disabled={!canManageBranding}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="brand-support">
                Support email
              </label>
              <input
                id="brand-support"
                type="email"
                value={form.supportEmail}
                onChange={(event) => setField('supportEmail', event.target.value)}
                disabled={!canManageBranding}
              />
            </div>

            <div className="brand-preview">
              <div className="brand-preview__mark" aria-hidden="true">
                {(form.displayName || 'T')[0]}
              </div>
              <div>
                <div style={{ fontWeight: 600 }}>{form.displayName || 'Workspace'}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {form.supportEmail || `support@${slug}.tenantos.local`}
                </div>
              </div>
            </div>

            {canManageBranding ? (
              <div className="row" style={{ marginTop: 'var(--space-4)', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn--primary" disabled={savingBranding}>
                  {savingBranding ? 'Saving…' : 'Save branding'}
                </button>
              </div>
            ) : null}
          </form>

          <FeatureFlagsPanel
            flags={flags}
            onChange={setFlags}
            onSave={saveFlags}
            canEdit={canManageFlags}
            saving={savingFlags}
          />
        </div>
        ) : null}
      </StateFeedback>
    </div>
  );
}
