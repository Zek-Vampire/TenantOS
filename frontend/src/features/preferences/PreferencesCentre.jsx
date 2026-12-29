import { useId, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon.jsx';
import { useThemeContext } from '../../contexts/ThemeContext.jsx';
import { useTenant } from '../../hooks/useTenant.js';
import { useAssist } from '../assist/AssistContext.jsx';
import { clearPreferences } from '../dashboard/preferences.js';
import { clearTourState } from '../onboarding/tour.js';
import { usePreferences } from './PreferencesContext.jsx';

/** Personal preferences centre. Every control has an immediate local effect. */
export default function PreferencesCentre({ onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const { slug } = useTenant();
  const { theme, setTheme } = useThemeContext();
  const { settings, scope, storageAvailable, recovered, systemReduced, setSetting, resetPreference } =
    usePreferences();
  const { restartTour } = useAssist();
  const [notice, setNotice] = useState('');

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.showModal === 'function' && !dialog.open) dialog.showModal();
    return () => {
      if (dialog && dialog.open && typeof dialog.close === 'function') dialog.close();
    };
  }, []);

  function resetDashboardLayout() {
    const cleared = clearPreferences({ ...scope });
    setNotice(
      cleared
        ? 'Dashboard layout reset for this workspace, account and mode in this browser.'
        : 'Dashboard layout reset for this page view. Browser storage is unavailable.'
    );
  }

  function resetTutorialProgress() {
    const cleared = clearTourState({ ...scope });
    setNotice(
      cleared
        ? 'Tutorial progress cleared in this browser.'
        : 'Tutorial progress could not be saved in this browser.'
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className="assist-dialog preferences-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
    >
      <div className="assist-dialog__head">
        <div>
          <div className="eyebrow">Personal preferences</div>
          <h2 id={titleId} className="assist-dialog__title">
            Preferences
          </h2>
          <p className="assist-dialog__subtitle">
            Display settings for this workspace and account in this browser.
          </p>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close preferences"
        >
          <Icon name="x" size={17} />
        </button>
      </div>

      <div className="assist-dialog__body">
        {!storageAvailable ? (
          <p className="notice notice--warning">
            Browser storage is unavailable. Preferences apply to this page view only.
          </p>
        ) : null}
        {recovered ? (
          <p className="notice">
            Saved preferences could not be read and defaults were restored.
          </p>
        ) : null}

        <section className="pref-section" aria-labelledby="pref-appearance">
          <div className="pref-section__head">
            <div>
              <h3 id="pref-appearance" className="pref-section__title">
                Appearance
              </h3>
              <p className="pref-section__desc">
                The existing light and dark theme. The topbar toggle changes the same setting.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setTheme('light')}
              disabled={theme === 'light'}
            >
              Reset to light
            </button>
          </div>
          <div className="pref-options" role="group" aria-label="Appearance theme">
            {[
              ['light', 'Light', 'sun'],
              ['dark', 'Dark', 'moon'],
            ].map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                className="pref-option"
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
              >
                <Icon name={icon} size={15} />
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="pref-section" aria-labelledby="pref-density">
          <div className="pref-section__head">
            <div>
              <h3 id="pref-density" className="pref-section__title">
                Table density
              </h3>
              <p className="pref-section__desc">
                Choose how much space table rows use in this browser.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => resetPreference('density')}
              disabled={settings.density === 'comfortable'}
            >
              Reset density
            </button>
          </div>
          <fieldset className="pref-fieldset">
            <legend className="sr-only">Table density</legend>
            <label className="pref-radio">
              <input
                type="radio"
                name="table-density"
                value="comfortable"
                checked={settings.density === 'comfortable'}
                onChange={() => setSetting('density', 'comfortable')}
              />
              <span>Comfortable</span>
            </label>
            <label className="pref-radio">
              <input
                type="radio"
                name="table-density"
                value="compact"
                checked={settings.density === 'compact'}
                onChange={() => setSetting('density', 'compact')}
              />
              <span>Compact</span>
            </label>
          </fieldset>
        </section>

        <section className="pref-section" aria-labelledby="pref-motion">
          <div className="pref-section__head">
            <div>
              <h3 id="pref-motion" className="pref-section__title">
                Motion
              </h3>
              <p className="pref-section__desc" id="pref-motion-desc">
                Reduce interface motion in this browser. System reduced-motion settings are always
                respected.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => resetPreference('motion')}
              disabled={settings.motion === 'system'}
            >
              Reset motion
            </button>
          </div>
          <label className="pref-switch">
            <input
              type="checkbox"
              role="switch"
              checked={settings.motion === 'reduce'}
              aria-describedby="pref-motion-desc"
              onChange={(event) =>
                setSetting('motion', event.target.checked ? 'reduce' : 'system')
              }
            />
            <span>Reduce motion</span>
          </label>
          {systemReduced ? (
            <p className="pref-note">Your system requests reduced motion, so motion stays reduced.</p>
          ) : null}
        </section>

        <section className="pref-section" aria-labelledby="pref-dashboard">
          <div className="pref-section__head">
            <div>
              <h3 id="pref-dashboard" className="pref-section__title">
                Dashboard layout
              </h3>
              <p className="pref-section__desc">
                Clear saved widget order and visibility for this workspace, account and mode.
              </p>
            </div>
            <button type="button" className="btn btn--sm" onClick={resetDashboardLayout}>
              <Icon name="layers" size={14} />
              Reset dashboard layout
            </button>
          </div>
        </section>

        <section className="pref-section" aria-labelledby="pref-tutorial">
          <div className="pref-section__head">
            <div>
              <h3 id="pref-tutorial" className="pref-section__title">
                Guided tour
              </h3>
              <p className="pref-section__desc">
                Restart the walkthrough, or clear the stored tutorial status for this scope.
              </p>
            </div>
            <div className="pref-section__actions">
              <button type="button" className="btn btn--ghost btn--sm" onClick={resetTutorialProgress}>
                Reset tutorial progress
              </button>
              <button type="button" className="btn btn--sm" onClick={restartTour}>
                <Icon name="play" size={14} />
                Restart guided tour
              </button>
            </div>
          </div>
        </section>

        <p role="status" className="pref-status">
          {notice}
        </p>
      </div>

      <div className="assist-dialog__foot">
        <p className="assist-note">
          Preferences stay in this browser for {slug || 'this workspace'} and this account. They do
          not sync to other devices.
        </p>
        <div className="assist-dialog__actions">
          <button type="button" className="btn btn--primary btn--sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
