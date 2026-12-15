import { useCallback, useEffect, useState } from 'react';
import FeatureFlagsPanel from '../components/FeatureFlagsPanel.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { DEFAULT_PRIMARY, DEFAULT_SECONDARY } from '../../../contexts/ThemeContext.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { brandingService } from '../services/branding.service.js';

const HEX_PATTERN = /^#[0-9a-f]{6}$/i;

export default function BrandingSettingsPage() {
  const { tenant, slug, baseDomain, status, error, reloadTenant, updateBranding } = useTenant();
  const canEdit = usePermission('branding.update');
  const toast = useToast();

  const flagsLoader = useCallback(() => brandingService.getFeatureFlags(slug), [slug]);
  const flagsResource = useApiResource(flagsLoader, [slug]);

  const [form, setForm] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [pendingKey, setPendingKey] = useState(null);
  const [flagError, setFlagError] = useState(null);

  useEffect(() => {
    if (!tenant) return;
    setForm({
      workspaceName: tenant.branding?.displayName || tenant.name || '',
      primaryColor: tenant.branding?.primaryColor || DEFAULT_PRIMARY,
      secondaryColor: tenant.branding?.secondaryColor || DEFAULT_SECONDARY,
      logoUrl: tenant.branding?.logoUrl || '',
    });
  }, [tenant]);

  function setField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
    // Optimistic preview: repaint the palette before the save request.
    if (key === 'primaryColor' || key === 'secondaryColor') updateBranding({ [key]: value });
  }

  async function saveBranding(event) {
    event.preventDefault();
    setFeedback(null);
    setFieldErrors({});

    if (!form.workspaceName.trim()) {
      setFieldErrors({ displayName: 'Enter a workspace name.' });
      setFeedback({ type: 'error', message: 'Enter a workspace name.' });
      return;
    }
    if (!HEX_PATTERN.test(form.primaryColor) || !HEX_PATTERN.test(form.secondaryColor)) {
      const next = {};
      if (!HEX_PATTERN.test(form.primaryColor)) next.primaryColor = 'Use a value like #4f46e5.';
      if (!HEX_PATTERN.test(form.secondaryColor)) next.secondaryColor = 'Use a value like #0ea5e9.';
      setFieldErrors(next);
      setFeedback({ type: 'error', message: 'Colors must be 6-digit hex values, like #4f46e5.' });
      return;
    }

    setSaving(true);
    try {
      const result = await brandingService.updateBranding({
        displayName: form.workspaceName.trim(),
        primaryColor: form.primaryColor,
        secondaryColor: form.secondaryColor,
        logoUrl: form.logoUrl.trim(),
        tenantSlug: slug,
      });
      // Backend contract: { branding, tenant }. Apply the persisted values now.
      const branding = result.branding || {
        displayName: form.workspaceName.trim(),
        primaryColor: form.primaryColor,
        secondaryColor: form.secondaryColor,
        logoUrl: form.logoUrl.trim(),
      };
      updateBranding(branding);
      if (result.tenant) {
        setForm((prev) => ({
          ...prev,
          workspaceName: branding.displayName || prev.workspaceName,
          logoUrl: branding.logoUrl ?? prev.logoUrl,
        }));
      }
      const savedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setFeedback({
        type: 'ok',
        message: `Branding saved at ${savedAt}. The server persisted “${branding.displayName}” with ${branding.primaryColor} and ${branding.secondaryColor}.`,
      });
      toast.notify(`Branding saved for ${branding.displayName}.`);
      reloadTenant({ quiet: true });
    } catch (err) {
      setFieldErrors(err.fieldErrors || {});
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function toggleFlag(flagKey, enabled) {
    setFlagError(null);
    setPendingKey(flagKey);
    try {
      await brandingService.toggleFeatureFlag(flagKey, enabled, slug);
      toast.notify(`Feature flag "${flagKey.replaceAll('_', ' ')}" ${enabled ? 'enabled' : 'disabled'}.`);
      flagsResource.reload();
      reloadTenant({ quiet: true });
    } catch (err) {
      setFlagError(err.message);
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <div className="page">
      <div>
        <h2 className="page__title">Settings</h2>
        <p className="page__subtitle">
          Make the workspace look like your brand. Turn optional features on or off.
        </p>
      </div>

      {feedback ? (
        <div
          className={feedback.type === 'error' ? 'alert' : 'notice'}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          {feedback.message}
        </div>
      ) : null}

      <StateFeedback
        status={form ? 'ready' : status}
        error={error}
        onRetry={reloadTenant}
        skeleton
        loadingLabel="Loading branding…"
      >
        {form ? (
          <div className="split split--wide">
            <form className="card" onSubmit={saveBranding} noValidate>
              <h3 className="card__title">Brand</h3>

              <div className="field">
                <label className="field__label" htmlFor="brand-name">
                  Workspace name
                </label>
                <input
                  id="brand-name"
                  value={form.workspaceName}
                  onChange={(event) => setField('workspaceName', event.target.value)}
                  disabled={!canEdit}
                  aria-invalid={Boolean(fieldErrors.displayName || fieldErrors.workspaceName)}
                />
                {fieldErrors.displayName || fieldErrors.workspaceName ? (
                  <span className="field__error">
                    {fieldErrors.displayName || fieldErrors.workspaceName}
                  </span>
                ) : null}
              </div>

              {[
                ['primaryColor', 'Primary color'],
                ['secondaryColor', 'Secondary color'],
              ].map(([key, label]) => (
                <div className="field" key={key}>
                  <span className="field__label">{label}</span>
                  <div className="swatch-row">
                    <input
                      type="color"
                      aria-label={label}
                      value={HEX_PATTERN.test(form[key]) ? form[key] : '#000000'}
                      onChange={(event) => setField(key, event.target.value)}
                      disabled={!canEdit}
                    />
                    <input
                      aria-label={`${label} hex`}
                      value={form[key]}
                      onChange={(event) => setField(key, event.target.value)}
                      disabled={!canEdit}
                      aria-invalid={Boolean(fieldErrors[key])}
                    />
                  </div>
                  {fieldErrors[key] ? <span className="field__error">{fieldErrors[key]}</span> : null}
                </div>
              ))}

              <div className="field">
                <label className="field__label" htmlFor="brand-logo">
                  Logo URL
                </label>
                <input
                  id="brand-logo"
                  value={form.logoUrl}
                  onChange={(event) => setField('logoUrl', event.target.value)}
                  placeholder="https://example.com/logo.png"
                  disabled={!canEdit}
                  aria-invalid={Boolean(fieldErrors.logoUrl)}
                />
                {fieldErrors.logoUrl ? (
                  <span className="field__error">{fieldErrors.logoUrl}</span>
                ) : null}
              </div>

              <div className="brand-preview">
                <div className="brand-preview__mark" aria-hidden="true">
                  {form.logoUrl ? (
                    <img src={form.logoUrl} alt="" className="brand-preview__img" />
                  ) : (
                    (form.workspaceName || 'T')[0]
                  )}
                </div>
                <div>
                  <div style={{ fontWeight: 600 }}>{form.workspaceName || 'Workspace'}</div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {slug}.{baseDomain}
                  </div>
                </div>
              </div>

              {canEdit ? (
                <div className="row" style={{ marginTop: 'var(--space-4)', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn--primary" disabled={saving}>
                    {saving ? 'Saving…' : 'Save branding'}
                  </button>
                </div>
              ) : null}
            </form>

            <StateFeedback
              status={flagsResource.data ? 'ready' : flagsResource.status}
              error={flagsResource.error}
              onRetry={flagsResource.reload}
              loadingLabel="Loading feature flags…"
            >
              {flagsResource.data ? (
                <FeatureFlagsPanel
                  flags={flagsResource.data.items}
                  canEdit={canEdit}
                  pendingKey={pendingKey}
                  error={flagError}
                  onToggle={toggleFlag}
                />
              ) : null}
            </StateFeedback>
          </div>
        ) : null}
      </StateFeedback>
    </div>
  );
}
