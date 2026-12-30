import { TextField } from '../../../components/FieldFeedback.jsx';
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

import { HEX_PATTERN, accentInk, brandContrastReport, onAccent, safeLogo } from '../../../utils/branding.js';
import ConfirmDialog from '../../../components/ConfirmDialog.jsx';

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
  const formRef = useRef(null);
  const feedbackRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [pendingKey, setPendingKey] = useState(null);
  const [flagError, setFlagError] = useState(null);
  const flagSeqRef = useRef(0);
  const slugRef = useRef(slug);
  slugRef.current = slug;
  const [previewContext, setPreviewContext] = useState('workspace');
  const [previewSize, setPreviewSize] = useState('desktop');
  const [previewTheme, setPreviewTheme] = useState('light');
  const [logoFailed, setLogoFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const savedForm = tenant && {
    workspaceName: branding?.displayName || tenant.name || '',
    primaryColor: branding?.primaryColor || DEFAULT_PRIMARY,
    secondaryColor: branding?.secondaryColor || DEFAULT_SECONDARY,
    logoUrl: branding?.logoUrl || '',
  };
  const form = draft || savedForm;
  const dirty = Boolean(
    savedForm && form && (
      form.workspaceName !== savedForm.workspaceName ||
      form.primaryColor !== savedForm.primaryColor ||
      form.secondaryColor !== savedForm.secondaryColor ||
      form.logoUrl !== savedForm.logoUrl
    )
  );

  useEffect(() => {
    setLogoFailed(false);
  }, [form?.logoUrl]);

  useEffect(() => {
    if (!dirty || saving || typeof window === 'undefined') return undefined;
    function onBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty, saving]);

  useEffect(() => {
    if (!feedback || saving) return;
    const invalid = formRef.current?.querySelector('[aria-invalid="true"]');
    (invalid || feedbackRef.current)?.focus();
  }, [feedback, saving]);

  function resetDraft() {
    setDraft(null);
    setFeedback(null);
    setFieldErrors({});
    setConfirmDiscard(false);
  }

  function setField(key, value) {
    setDraft({ ...form, [key]: value });
    setFeedback(null);
    setFieldErrors(previous => {
      const next = { ...previous };
      delete next[key];
      if (key === 'workspaceName') delete next.displayName;
      return next;
    });
  }

  async function saveBranding(event) {
    event.preventDefault();
    if (!canEdit || saving || pendingKey) return;
    setFeedback(null);
    setFieldErrors({});

    const next = {};
    if (!form.workspaceName.trim()) next.displayName = 'Enter a workspace name.';
    if (!HEX_PATTERN.test(form.primaryColor)) next.primaryColor = 'Use a value like #4f46e5.';
    if (!HEX_PATTERN.test(form.secondaryColor)) next.secondaryColor = 'Use a value like #0ea5e9.';
    if (form.logoUrl.trim() && !safeLogo(form.logoUrl.trim())) {
      next.logoUrl = 'Enter an HTTPS image URL without credentials.';
    }
    const count = Object.keys(next).length;
    if (count) {
      setFieldErrors(next);
      const message = count > 1 ? 'Review ' + count + ' highlighted fields before saving.'
        : next.displayName || (next.logoUrl ? 'Check the logo address.' : 'Colors must be 6-digit hex values, like #4f46e5.');
      setFeedback({ type: 'error', message });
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
      if (!active.current) return;
      setFieldErrors(err.fieldErrors || {});
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setSaving(false);
    }
  }

  async function toggleFlag(flagKey, enabled) {
    if (!canEdit || pendingKey || saving) return;
    const requestSlug = slug;
    const seq = ++flagSeqRef.current;
    setFlagError(null);
    setPendingKey(flagKey);
    try {
      const result = await brandingService.toggleFeatureFlag(flagKey, enabled, requestSlug);
      if (!active.current || seq !== flagSeqRef.current || slugRef.current !== requestSlug) return;
      if (result?.item?.key !== flagKey || result.item.enabled !== enabled) {
        throw new Error('Feature change was not confirmed.');
      }
      toast.notify(`Feature flag "${flagKey.replaceAll('_', ' ')}" ${enabled ? 'enabled' : 'disabled'}.`);
      flagsResource.reload();
      reloadTenant({ quiet: true });
    } catch (err) {
      if (!active.current || seq !== flagSeqRef.current || slugRef.current !== requestSlug) return;
      setFlagError(err.message);
      flagsResource.reload();
    } finally {
      if (active.current && seq === flagSeqRef.current && slugRef.current === requestSlug) {
        setPendingKey(null);
      }
    }
  }

  const previewPrimary =
    form && HEX_PATTERN.test(form.primaryColor) ? form.primaryColor : DEFAULT_PRIMARY;
  const previewSecondary =
    form && HEX_PATTERN.test(form.secondaryColor) ? form.secondaryColor : DEFAULT_SECONDARY;
  const previewName = form?.workspaceName?.trim() || 'Workspace';
  const previewLogo = form?.logoUrl ? safeLogo(form.logoUrl) : '';
  const showLogo = Boolean(previewLogo) && !logoFailed;
  const contrastPairs = brandContrastReport({ primary: previewPrimary, secondary: previewSecondary });

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="eyebrow">Workspace settings</div>
          <h2 className="page__title">Branding &amp; features</h2>
          <p className="page__subtitle">
            Make the workspace look like your brand. Turn optional features on or off.
          </p>
        </div>
      </div>

      {feedback ? (
        <div
          ref={feedbackRef}
          tabIndex={-1}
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

      {confirmDiscard ? (
        <ConfirmDialog
          title="Discard unsaved branding changes?"
          action="Discard changes"
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={resetDraft}
        >
          <p>Your preview changes will be removed. Saved workspace branding is not changed.</p>
        </ConfirmDialog>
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
            <form
              ref={formRef}
              className="card brand-form"
              data-scroll-reveal="left"
              onSubmit={saveBranding}
              noValidate
            >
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

              <TextField
                id="brand-name"
                label="Workspace name"
                hint="Shown in the sidebar, login and workspace list."
                error={fieldErrors.displayName || fieldErrors.workspaceName}
                value={form.workspaceName}
                onChange={event => setField('workspaceName', event.target.value)}
                disabled={!canEdit || saving}
              />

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
                        aria-describedby={fieldErrors[key] ? key + '-error' : undefined}
                        aria-invalid={Boolean(fieldErrors[key])}
                      />
                    </div>
                    <div className="brand-color-meta">
                      {fieldErrors[key] ? (
                        <span id={key + '-error'} className="field__error">{fieldErrors[key]}</span>
                      ) : !HEX_PATTERN.test(form[key]) ? (
                        <span className="field__hint">
                          Preview uses the default colour until this is a valid 6-digit hex value.
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() =>
                          setField(key, key === 'primaryColor' ? DEFAULT_PRIMARY : DEFAULT_SECONDARY)
                        }
                        disabled={
                          !canEdit ||
                          saving ||
                          form[key] === (key === 'primaryColor' ? DEFAULT_PRIMARY : DEFAULT_SECONDARY)
                        }
                        aria-label={`Reset ${label.toLowerCase()} to default`}
                      >
                        Reset to default
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <TextField
                id="brand-logo"
                label="Logo URL"
                hint="Use a square image that starts with https://."
                error={fieldErrors.logoUrl}
                value={form.logoUrl}
                onChange={event => setField('logoUrl', event.target.value)}
                disabled={!canEdit || saving}
                type="url"
                placeholder="https://example.com/logo.png"
              />

              {canEdit ? (
                <div className="brand-form__footer">
                  <span className="muted brand-form__footer-note">
                    {dirty && !saving ? (
                      <>
                        <strong>Unsaved changes</strong>
                        <span> · Previewing unsaved changes — nothing is saved yet. </span>
                      </>
                    ) : null}
                    {usingMocks ? 'Demo changes stay in this browser.' : 'Changes apply to this workspace.'}
                  </span>
                  <div className="brand-form__actions">
                    {dirty && !saving ? (
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => setConfirmDiscard(true)}
                      >
                        Discard unsaved changes
                      </button>
                    ) : null}
                    <button type="button" className="btn" disabled={!dirty || saving} onClick={resetDraft}>Reset draft</button>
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
                </div>
              ) : null}
            </form>

            <div className="stack">
              <section className="card brand-preview-card" data-scroll-reveal="right" data-spotlight-section="">
                <div className="card__head">
                  <div>
                    <h3 className="card__title">Live preview</h3>
                    <p className="card__subtitle">
                      How your workspace looks to members. Preview changes do not change the
                      workspace until you save.
                    </p>
                  </div>
                  <span className="badge">{dirty ? 'Preview · unsaved' : 'Preview'}</span>
                </div>

                <div className="brand-preview-toolbar">
                  <div className="brand-segment" role="group" aria-label="Preview context">
                    <button
                      type="button"
                      className="brand-segment__btn"
                      aria-pressed={previewContext === 'workspace'}
                      onClick={() => setPreviewContext('workspace')}
                    >
                      Workspace
                    </button>
                    <button
                      type="button"
                      className="brand-segment__btn"
                      aria-pressed={previewContext === 'signin'}
                      onClick={() => setPreviewContext('signin')}
                    >
                      Sign-in
                    </button>
                  </div>
                  <div className="brand-segment" role="group" aria-label="Preview size">
                    <button
                      type="button"
                      className="brand-segment__btn"
                      aria-pressed={previewSize === 'desktop'}
                      onClick={() => setPreviewSize('desktop')}
                    >
                      <Icon name="monitor" size={14} />
                      Desktop
                    </button>
                    <button
                      type="button"
                      className="brand-segment__btn"
                      aria-pressed={previewSize === 'mobile'}
                      onClick={() => setPreviewSize('mobile')}
                    >
                      <Icon name="smartphone" size={14} />
                      Mobile
                    </button>
                  </div>
                  <div className="brand-segment" role="group" aria-label="Preview theme">
                    <button
                      type="button"
                      className="brand-segment__btn"
                      aria-pressed={previewTheme === 'light'}
                      onClick={() => setPreviewTheme('light')}
                    >
                      <Icon name="sun" size={14} />
                      Light
                    </button>
                    <button
                      type="button"
                      className="brand-segment__btn"
                      aria-pressed={previewTheme === 'dark'}
                      onClick={() => setPreviewTheme('dark')}
                    >
                      <Icon name="moon" size={14} />
                      Dark
                    </button>
                  </div>
                </div>

                <div
                  className={`brand-preview${previewSize === 'mobile' ? ' brand-preview--mobile' : ''}${previewContext === 'signin' ? ' brand-preview--signin' : ''}`}
                  data-preview-theme={previewTheme}
                  aria-label={previewContext === 'signin' ? 'Sign-in preview' : 'Brand preview'}
                  style={{
                    '--preview-primary': previewPrimary,
                    '--preview-secondary': previewSecondary,
                    '--preview-on-primary': onAccent(previewPrimary),
                    '--preview-accent-light': accentInk(previewPrimary, false),
                    '--preview-accent-dark': accentInk(previewPrimary, true),
                  }}
                >
                  {previewContext === 'signin' ? (
                    <div className="brand-preview__signin">
                      <div className="brand-preview__signin-card">
                        <div className="brand-preview__brand">
                          <span className="brand-preview__mark" aria-hidden="true">
                            {showLogo ? (
                              <img
                                key={previewLogo}
                                referrerPolicy="no-referrer"
                                src={previewLogo}
                                alt=""
                                className="brand-preview__img"
                                onError={() => setLogoFailed(true)}
                              />
                            ) : (
                              (previewName[0] || 'W').toUpperCase()
                            )}
                          </span>
                          <span className="brand-preview__name">{previewName}</span>
                        </div>
                        <div className="brand-preview__signin-title">Welcome back</div>
                        <div className="brand-preview__signin-text">Sign in to {previewName}</div>
                        <div className="brand-preview__field" aria-hidden="true">Work email</div>
                        <div className="brand-preview__field" aria-hidden="true">Password</div>
                        <span className="brand-preview__button brand-preview__button--block">
                          Sign in
                        </span>
                        <div className="brand-preview__signin-foot">
                          {workspaceHost || `${slug}.${baseDomain}`}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="brand-preview__sidebar">
                        <div className="brand-preview__brand">
                          <span className="brand-preview__mark" aria-hidden="true">
                            {showLogo ? (
                              <img
                                key={previewLogo}
                                referrerPolicy="no-referrer"
                                src={previewLogo}
                                alt=""
                                className="brand-preview__img"
                                onError={() => setLogoFailed(true)}
                              />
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
                              <div className="brand-preview__banner-title">
                                Welcome to {previewName}
                              </div>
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
                    </>
                  )}
                </div>

                {previewLogo && logoFailed ? (
                  <p className="brand-preview__fallback-note">
                    The logo image could not be loaded, so the preview shows the workspace initial.
                  </p>
                ) : null}

                <div className="brand-contrast" aria-label="Colour contrast feedback" data-scroll-reveal="up">
                  <div className="brand-contrast__head">
                    <h4 className="brand-contrast__title">Contrast feedback</h4>
                    <span className="badge">Preview colours</span>
                  </div>
                  <ul className="brand-contrast__list">
                    {contrastPairs.map((pair) => (
                      <li
                        key={pair.id}
                        className={`brand-contrast__row${pair.passes ? ' is-pass' : ' is-fail'}`}
                      >
                        <span
                          className="brand-contrast__swatch"
                          style={{ background: pair.background, color: pair.foreground }}
                          aria-hidden="true"
                        >
                          Aa
                        </span>
                        <span className="brand-contrast__copy">
                          <span className="brand-contrast__label">{pair.label}</span>
                          <span className="brand-contrast__note">
                            {pair.passes
                              ? `Meets ${pair.required}:1 for normal text`
                              : `Below ${pair.required}:1 for normal text — consider a different colour`}
                          </span>
                        </span>
                        <span className="brand-contrast__ratio">
                          {pair.ratio !== null ? `${pair.ratio}:1` : 'Unavailable'}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="brand-contrast__disclaimer">
                    These checks cover selected colour pairs only. They are not a full accessibility
                    test.
                  </p>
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
                    demo={usingMocks}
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
