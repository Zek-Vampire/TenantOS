import BrandMark from '../../../components/BrandMark.jsx';
import Icon from '../../../components/Icon.jsx';
import {
  buildTenantUrl,
  isReservedSlug,
  isValidSlug,
  launcherHostFor,
  resolveTenantSlug,
  tenantHostFor,
} from '../../../utils/hostname.js';
import { USE_MOCKS } from '../../../services/apiClient.js';
import { useCallback, useState } from 'react';

/** Demo workspaces listed on the bare base domain. Override with VITE_DEMO_TENANTS. */
function usableSlug(slug) {
  return typeof slug === 'string' && isValidSlug(slug) && !isReservedSlug(slug);
}

const DEMO_WORKSPACES = Array.from(new Set(
  (import.meta.env.VITE_DEMO_TENANTS || 'acme,globex')
    .split(',')
    .map((slug) => slug.trim().toLowerCase())
    .filter(usableSlug)
));

const DESCRIPTIONS = {
  acme: 'Design agency demo workspace. Growth plan with custom branding.',
  globex: 'Logistics demo workspace. Starter plan with the default theme.',
};

const FAVORITES_KEY = 'tenantos.workspaceFavorites';
const RECENT_KEY = 'tenantos.workspaceRecent';

function titleCase(value = '') {
  return value ? value[0].toUpperCase() + value.slice(1) : 'Workspace';
}

function readList(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.filter(usableSlug).map((item) => item.trim().toLowerCase()))).slice(0, 12)
      : [];
  } catch {
    return [];
  }
}

function writeList(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked */
  }
}

export default function WorkspaceLauncherPage() {
  const launcherDomain = launcherHostFor();
  const currentSlug = resolveTenantSlug({
    hostname: typeof window !== 'undefined' ? window.location.hostname : '',
    search: typeof window !== 'undefined' ? window.location.search : '',
  });

  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState(() => readList(FAVORITES_KEY));
  const [recent, setRecent] = useState(() => readList(RECENT_KEY));
  const [manualSlug, setManualSlug] = useState('');
  const [manualError, setManualError] = useState('');

  const normalizedQuery = query.trim().toLowerCase();
  const filteredWorkspaces = DEMO_WORKSPACES.filter((slug) => {
    if (!normalizedQuery) return true;
    const haystack = `${slug} ${titleCase(slug)} ${tenantHostFor(slug)} ${DESCRIPTIONS[slug] || ''}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  function toggleFavorite(slug) {
    const next = favorites.includes(slug)
      ? favorites.filter((item) => item !== slug)
      : [slug, ...favorites];
    setFavorites(next);
    writeList(FAVORITES_KEY, next);
  }

  function recordRecent(slug) {
    if (!usableSlug(slug)) return;
    const next = [slug, ...recent.filter((item) => item !== slug && usableSlug(item))].slice(0, 6);
    setRecent(next);
    writeList(RECENT_KEY, next);
  }

  function openWorkspace(slug) {
    if (!usableSlug(slug)) return;
    recordRecent(slug);
    window.location.assign(buildTenantUrl(slug));
  }

  function submitWorkspace(event) {
    event.preventDefault();
    const slug = manualSlug.trim().toLowerCase();
    if (!slug || !isValidSlug(slug) || isReservedSlug(slug)) {
      setManualError('Enter a valid workspace slug supplied by your administrator.');
      return;
    }
    setManualError('');
    openWorkspace(slug);
  }

  const favoriteWorkspaces = DEMO_WORKSPACES.filter((slug) => favorites.includes(slug));

  return (
    <div className="launcher">
      <div className="launcher__panel">
        <div className="launcher__top">
          <div className="launcher__brand">
            <BrandMark className="sidebar__brand-mark" />
            <div>
              <div className="auth-card__title">TenantOS</div>
              <div className="launcher__domain">{launcherDomain}</div>
            </div>
          </div>
          <span className="badge badge--neutral">
            {DEMO_WORKSPACES.length} workspace{DEMO_WORKSPACES.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="launcher__intro">
          <div className="eyebrow">Workspace directory</div>
          <h2 className="page__title">Choose a workspace</h2>
          <p className="page__subtitle">
            Choose your team’s workspace. Check the subdomain before signing in.
          </p>
        </div>

        {USE_MOCKS ? (
          <p className="notice launcher__mock" role="status">
            <Icon name="info" size={15} />
            Demo mode · Changes stay in this browser.
          </p>
        ) : null}

        <label className="search-field launcher__search">
          <Icon name="search" size={16} className="search-field__icon" />
          <input
            type="search"
            aria-label="Search demo workspaces"
            placeholder="Search workspace name or address"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>

        {currentSlug ? (
          <p className="notice" role="status">
            <Icon name="info" size={15} />
            Current workspace: {currentSlug}
          </p>
        ) : null}

        {favoriteWorkspaces.length ? (
          <section className="launcher__section" aria-labelledby="favorite-workspaces-title">
            <h3 id="favorite-workspaces-title" className="launcher__section-title">Favorites</h3>
            <div className="launcher__chips">
              {favoriteWorkspaces.map((slug) => (
                <button key={slug} type="button" className="btn btn--secondary btn--sm" onClick={() => openWorkspace(slug)}>
                  {titleCase(slug)}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {recent.length ? (
          <section className="launcher__section" aria-labelledby="recent-workspaces-title">
            <h3 id="recent-workspaces-title" className="launcher__section-title">Recent</h3>
            <div className="launcher__chips">
              {recent.slice(0, 6).map((slug) => (
                <button key={slug} type="button" className="btn btn--ghost btn--sm" onClick={() => openWorkspace(slug)}>
                  {titleCase(slug)}
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {filteredWorkspaces.length ? (
          <ul className="launcher__list">
            {filteredWorkspaces.map((slug) => (
              <li key={slug}>
                <a
                  className={`launcher__item launcher__item--${slug}`}
                  href={buildTenantUrl(slug)}
                  onClick={() => recordRecent(slug)}
                  aria-current={currentSlug === slug ? 'page' : undefined}
                >
                  <span className="launcher__mark" aria-hidden="true">
                    {slug[0].toUpperCase()}
                  </span>
                  <span className="launcher__body">
                    <span className="launcher__name">
                      {titleCase(slug)}
                      {currentSlug === slug ? <span className="badge badge--active">Current</span> : null}
                      <span className="badge badge--neutral">Demo</span>
                    </span>
                    <span className="launcher__host">{tenantHostFor(slug)}</span>
                    <span className="muted launcher__desc">
                      {DESCRIPTIONS[slug] || 'Demo workspace with local mock data.'}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="icon-btn launcher__favorite"
                    aria-label={favorites.includes(slug) ? `Remove ${slug} from favorites` : `Add ${slug} to favorites`}
                    aria-pressed={favorites.includes(slug)}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      toggleFavorite(slug);
                    }}
                  >
                    <Icon name={favorites.includes(slug) ? 'check' : 'plus'} size={16} />
                  </button>
                  <span className="launcher__open" aria-hidden="true">
                    <Icon name="arrowUpRight" size={17} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="state" role="status">No demo workspaces match this search.</p>
        )}

        <form className="launcher__manual" onSubmit={submitWorkspace}>
          <label className="launcher__manual-label" htmlFor="workspace-slug">
            Open a workspace address
          </label>
          <div className="launcher__manual-row">
            <input
              id="workspace-slug"
              type="text"
              value={manualSlug}
              onChange={(event) => setManualSlug(event.target.value)}
              placeholder="workspace slug"
              aria-describedby={manualError ? 'workspace-slug-error' : undefined}
            />
            <button type="submit" className="btn btn--primary">Open</button>
          </div>
          {manualError ? <p id="workspace-slug-error" className="field-error">{manualError}</p> : null}
          <p className="muted launcher__note">
            Use the exact workspace address your administrator provided. This page does not list tenant memberships.
          </p>
        </form>

        <p className="muted launcher__note">
          Each workspace has its own sign-in and permissions. If your workspace is missing,
          use the address your administrator provided.
        </p>
      </div>
    </div>
  );
}
