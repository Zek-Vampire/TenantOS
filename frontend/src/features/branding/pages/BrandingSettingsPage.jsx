import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../../../components/Icon.jsx';
import FeatureFlagsPanel from '../components/FeatureFlagsPanel.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import { useToast } from '../../../components/ToastProvider.jsx';
import { DEFAULT_PRIMARY, DEFAULT_SECONDARY } from '../../../contexts/ThemeContext.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { brandingService } from '../services/branding.service.js';

import { HEX_PATTERN, safeLogo } from '../../../utils/branding.js';

export default function BrandingSettingsPage() {
  const { slug } = useTenant();
  return <WorkspaceSettings key={slug} />;
}

function WorkspaceSettings() {
  const { tenant, branding, slug, usingMocks, baseDomain, workspaceHost, status, error, reloadTenant, updateBranding } =
    useTenant();
  const canEdit = usePermission('branding.update');
  const toast = useToast();

  const flagsLoader = useCallback((signal) => brandingService.getFeatureFlags(slug, { signal }), [slug]);
  const flagsResource = useApiResource(flagsLoader, [slug]);

  const [draft, setDraft] = useState(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [feedback, setFeedback] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [pendingKey, setPendingKey] = useState(null);
  const [flagError, setFlagError] = useState(null);

  const form = draft || (tenant && {
    workspaceName: branding?.displayName || tenant.name || '',
    primaryColor: branding?.primaryColor || DEFAULT_PRIMARY,
    secondaryColor: branding?.secondaryColor || DEFAULT_SECONDARY,
    logoUrl: branding?.logoUrl || '',
  });

  function resetDraft() {
    setDraft(null);
    setFeedback(null);
    setFieldErrors({});
  }

  function setField(key, value) {
    setDraft({ ...form, [key]: value });
    setFeedback(null);
    setFieldErrors({});
  }

  async function saveBranding(event) {
    event.preventDefault();
    if (!canEdit || saving || pendingKey) return;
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

    if (form.logoUrl.trim() && !safeLogo(form.logoUrl.trim())) {
      setFieldErrors({ logoUrl: 'Enter an HTTPS image URL without credentials.' });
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
      if (!active.current) return;
      const branding = result?.branding;
      if (!branding?.displayName?.trim() || !HEX_PATTERN.test(branding.primaryColor) ||
          !HEX_PATTERN.test(branding.secondaryColor) || (branding.logoUrl && !safeLogo(branding.logoUrl)) ||
          (result.tenant?.slug && result.tenant.slug !== slug)) {
        throw new Error('Branding save was not confirmed.');
      }
      updateBranding(branding);
      setDraft(null);
      const savedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setFeedback({
        type: 'ok',
        message: 'Branding saved at ' + savedAt + (usingMocks ? ' in this browser (demo).' : '.'),
      });
      reloadTenant({ quiet: true });
    } catch (err) {
      setFieldErrors(err.fieldErrors || {});
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function toggleFlag(flagKey, enabled) {
    if (!canEdit || pendingKey || saving) return;
    setFlagError(null);
    setPendingKey(flagKey);
    try {
      const result = await brandingService.toggleFeatureFlag(flagKey, enabled, slug);
      if (!active.current) return;
      if (result?.item?.key !== flagKey || result.item.enabled !== enabled) {
        throw new Error('Feature change was not confirmed.');
      }
      toast.notify(`Feature flag "${flagKey.replaceAll('_', ' ')}" ${enabled ? 'enabled' : 'disabled'}.`);
      flagsResource.reload();
      reloadTenant({ quiet: true });
    } catch (err) {
      setFlagError(err.message);
    } finally {
      setPendingKey(null);
    }
  }

  const previewPrimary =
    form && HEX_PATTERN.test(form.primaryColor) ? form.primaryColor : DEFAULT_PRIMARY;
  const previewSecondary =
    form && HEX_PATTERN.test(form.secondaryColor) ? form.secondaryColor : DEFAULT_SECONDARY;
  const previewName = form?.workspaceName?.trim() || 'Workspace';

  return (
    <div className="page">
      <div>
        <div className="eyebrow">Workspace settings</div>
        <h2 className="page__title">Branding &amp; features</h2>
        <p className="page__subtitle">
          Make the workspace look like your brand. Turn optional features on or off.
        </p>
      </div>

      {feedback ? (
        <div
          className={feedback.type === 'error' ? 'alert' : 'notice'}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          <Icon
            name={feedback.type === 'error' ? 'alertCircle' : 'checkCircle'}
            size={16}
          />
          <span>{feedback.message}</span>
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
          <div className="settings-grid">
            <form className="card brand-form" onSubmit={saveBranding} noValidate>
              <div className="card__head">
                <div className="card__title-group">
                  <span className="icon-plate" aria-hidden="true">
                    <Icon name="palette" size={18} />
                  </span>
                  <div>
                    <h3 className="card__title">Brand</h3>
                    <p className="card__subtitle">
                      Name, colours and logo for your workspace.
                    </p>
                  </div>
                </div>
              </div>

              <div className="field">
                <label className="field__label" htmlFor="brand-name">
                  Workspace name
                </label>
                <input
                  id="brand-name"
                  value={form.workspaceName}
                  onChange={(event) => setField('workspaceName', event.target.value)}
                  disabled={!canEdit || saving}
                  aria-invalid={Boolean(fieldErrors.displayName || fieldErrors.workspaceName)}
                />
                {fieldErrors.displayName || fieldErrors.workspaceName ? (
                  <span className="field__error">
                    {fieldErrors.displayName || fieldErrors.workspaceName}
                  </span>
                ) : (
                  <span className="field__hint">Shown in the sidebar, login and workspace list.</span>
                )}
              </div>

              <div className="color-fields">
                {[
                  ['primaryColor', 'Primary color'],
                  ['secondaryColor', 'Secondary color'],
                ].map(([key, label]) => (
                  <div className="field" key={key}>
                    <label className="field__label" htmlFor={`brand-${key}`}>
                      {label}
                    </label>
                    <div className="swatch-row">
                      <input
                        type="color"
                        aria-label={label}
                        id={`brand-${key}`}
                        value={HEX_PATTERN.test(form[key]) ? form[key] : '#000000'}
                        onChange={(event) => setField(key, event.target.value)}
                        disabled={!canEdit || saving}
                      />
                      <input
                        aria-label={`${label} hex`}
                        value={form[key]}
                        onChange={(event) => setField(key, event.target.value)}
                        disabled={!canEdit || saving}
                        aria-invalid={Boolean(fieldErrors[key])}
                      />
                    </div>
                    {fieldErrors[key] ? <span className="field__error">{fieldErrors[key]}</span> : null}
                  </div>
                ))}
              </div>

              <div className="field">
                <label className="field__label" htmlFor="brand-logo">
                  Logo URL
                </label>
                <input
                  id="brand-logo"
                  value={form.logoUrl}
                  onChange={(event) => setField('logoUrl', event.target.value)}
                  placeholder="https://example.com/logo.png"
                  disabled={!canEdit || saving}
                  aria-invalid={Boolean(fieldErrors.logoUrl)}
                />
                {fieldErrors.logoUrl ? (
                  <span className="field__error">{fieldErrors.logoUrl}</span>
                ) : (
                  <span className="field__hint">Use a square image that starts with https://.</span>
                )}
              </div>

              {canEdit ? (
                <div className="brand-form__footer">
                  <span className="muted brand-form__footer-note">
                    {draft && !saving && <strong>Unsaved changes</strong>}
                    {usingMocks ? 'Demo changes stay in this browser.' : 'Changes apply to this workspace.'}
                  </span>
                  <button type="button" className="btn" disabled={!draft || saving} onClick={resetDraft}>Reset draft</button>
                  <button type="submit" className="btn btn--primary" disabled={saving || Boolean(pendingKey)}>
                    {saving ? (
                      <>
                        <span className="btn__spinner" aria-hidden="true" />
                        Saving…
                      </>
                    ) : (
                      <>
                        <Icon name="check" size={15} />
                        Save branding
                      </>
                    )}
                  </button>
                </div>
              ) : null}
            </form>

            <div className="stack">
              <section className="card brand-preview-card">
                <div className="card__head">
                  <div>
                    <h3 className="card__title">Live preview</h3>
                    <p className="card__subtitle">How your workspace looks to members.</p>
                  </div>
                  <span className="badge">Preview</span>
                </div>

                <div
                  className="brand-preview"
                  aria-label="Brand preview"
                  style={{
                    '--preview-primary': previewPrimary,
                    '--preview-secondary': previewSecondary,
                  }}
                >
                  <div className="brand-preview__sidebar">
                    <div className="brand-preview__brand">
                      <span className="brand-preview__mark" aria-hidden="true">
                        {safeLogo(form.logoUrl) ? (
                          <img key={form.logoUrl} referrerPolicy="no-referrer" src={safeLogo(form.logoUrl)} alt="" className="brand-preview__img" />
                        ) : (
                          (previewName[0] || 'W').toUpperCase()
                        )}
                      </span>
                      <span className="brand-preview__name">{previewName}</span>
                    </div>
                    <div className="brand-preview__nav">
                      <span className="brand-preview__nav-item is-active">
                        <span className="brand-preview__dot" />
                        Dashboard
                      </span>
                      <span className="brand-preview__nav-item">
                        <span className="brand-preview__dot" />
                        Users
                      </span>
                      <span className="brand-preview__nav-item">
                        <span className="brand-preview__dot" />
                        Billing
                      </span>
                    </div>
                  </div>
                  <div className="brand-preview__main">
                    <div className="brand-preview__topbar">
                      <span className="brand-preview__title">Overview</span>
                      <span className="brand-preview__avatar" aria-hidden="true">
                        {(previewName[0] || 'W').toUpperCase()}
                      </span>
                    </div>
                    <div className="brand-preview__content">
                      <div className="brand-preview__banner">
                        <div>
                          <div className="brand-preview__banner-title">Welcome to {previewName}</div>
                          <div className="brand-preview__banner-text">
                            {workspaceHost || `${slug}.${baseDomain}`}
                          </div>
                        </div>
                        <span className="brand-preview__button">Invite user</span>
                      </div>
                      <div className="brand-preview__tiles">
                        <div className="brand-preview__tile">
                          <span className="brand-preview__tile-label">Members</span>
                          <span className="brand-preview__tile-value">4</span>
                        </div>
                        <div className="brand-preview__tile">
                          <span className="brand-preview__tile-label">Roles</span>
                          <span className="brand-preview__tile-value">4</span>
                        </div>
                      </div>
                      <div className="brand-preview__badges">
                        <span className="brand-preview__badge">Active</span>
                        <span className="brand-preview__badge is-muted">Synced</span>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              <StateFeedback
                status={flagsResource.status}
                error={flagsResource.error}
                onRetry={flagsResource.reload}
                loadingLabel="Loading feature flags…"
              >
                {flagsResource.data ? (
                  <FeatureFlagsPanel
                    flags={flagsResource.data.items}
                    canEdit={canEdit && !saving}
                    pendingKey={pendingKey}
                    error={flagError}
                    onToggle={toggleFlag}
                  />
                ) : null}
              </StateFeedback>
            </div>
          </div>
        ) : null}
      </StateFeedback>
    </div>
  );
}
