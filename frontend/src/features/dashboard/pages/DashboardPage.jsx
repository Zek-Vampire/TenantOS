import { safeLogo } from '../../../utils/branding.js';
import { cleanSubscription, cleanUsage, optionalPanel } from '../../billing/metrics.js';
import { formatBillingInterval, getSubscriptionStatusMeta } from '../../billing/billingContract.js';
import { tokenStore } from '../../../services/tokenStore.js';
import { authMessage } from '../../auth/services/authContract.js';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';
import StateFeedback from '../../../components/StateFeedback.jsx';
import StatsCards from '../components/StatsCards.jsx';
import UsageTrend from '../components/UsageTrend.jsx';
import SetupChecklist from '../components/SetupChecklist.jsx';
import WorkspaceHealth from '../components/WorkspaceHealth.jsx';
import InsightsPanel from '../components/InsightsPanel.jsx';
import DashboardLayoutEditor from '../components/DashboardLayoutEditor.jsx';
import {
  clearPreferences,
  defaultPreferences,
  loadPreferences,
  normalizePreferences,
  savePreferences,
  visibleWidgets,
} from '../preferences.js';
import { useAuthContext } from '../../../contexts/AuthContext.jsx';
import { useApiResource } from '../../../hooks/useApiResource.js';
import { usePermission } from '../../../hooks/usePermission.js';
import { useTenant } from '../../../hooks/useTenant.js';
import { billingService } from '../../billing/services/billing.service.js';
import { dashboardService } from '../services/dashboard.service.js';
import { formatCurrency, formatDate, formatNumber } from '../../../utils/format.js';
import { displayName } from '../../../utils/publicUser.js';
import { useNotifications } from '../../notifications/NotificationContext.jsx';
import { pendingInviteNotice, quotaNotice } from '../../notifications/notifications.js';

const ACTIVITY_ICONS = {
  'user.invited': 'mail',
  'branding.updated': 'palette',
  'role.updated': 'shield',
};

export default function DashboardPage() {
  const { usingMocks } = useTenant();
  return usingMocks ? <DemoDashboard /> : <AccountOverview />;
}

function AccountOverview() {
  const { tenant } = useTenant();
  const { user, verifyProfile } = useAuthContext();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [retryAt, setRetryAt] = useState(0);

  async function verify() {
    if (busy || Date.now() < retryAt) return;
    setBusy(true);
    setNotice('');
    try {
      if (await verifyProfile()) setNotice('Profile verified.');
    } catch (error) {
      setNotice(authMessage(error));
      setRetryAt(error.retryAt || 0);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div data-tour="overview">
        <h2 className="page__title">Welcome back, {displayName(user)}</h2>
      </div>
      <section className="card" data-scroll-reveal="up">
        <h3 className="card__title">{tenant.name}</h3>
        <p>{user.email} · {user.role}</p>
        <p className="muted">Workspace permissions and analytics are awaiting integration.</p>
        <button className="btn" onClick={verify} disabled={busy}>
          {busy ? 'Verifying...' : 'Verify profile'}
        </button>
        <p role="status">{notice}</p>
      </section>
    </div>
  );
}

function DemoDashboard() {
  const { slug, tenant, branding, plan, baseDomain, workspaceHost, tenantSearch, usingMocks } =
    useTenant();
  const { user, can } = useAuthContext();
  const notifications = useNotifications();
  const mode = usingMocks ? 'demo' : 'live';
  const canReadBilling = usePermission('billing.read');
  const canReadUsers = usePermission('users.read');
  const canManageRoles = usePermission('roles.manage');
  const canEditBranding = usePermission('branding.update');

  const [activityCategory, setActivityCategory] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const [expandedActivity, setExpandedActivity] = useState(() => new Set());

  // Browser-local layout preferences, scoped to this workspace and account.
  const userKey = user?.id || user?.email || 'anonymous';
  const sessionGeneration = tokenStore.getGeneration(slug);
  const [prefs, setPrefs] = useState(
    () => loadPreferences({ tenantSlug: slug, userKey, mode }).preferences
  );
  const [editing, setEditing] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [layoutNotice, setLayoutNotice] = useState('');

  useEffect(() => {
    const loaded = loadPreferences({ tenantSlug: slug, userKey, mode });
    setPrefs(loaded.preferences);
    setRecovered(loaded.recovered);
    setEditing(false);
    setLayoutNotice('');
  }, [slug, userKey, mode]);

  function applyPrefs(next) {
    const normalized = normalizePreferences(next);
    setPrefs(normalized);
    const saved = savePreferences({ tenantSlug: slug, userKey, mode, preferences: normalized });
    setRecovered(false);
    setLayoutNotice(saved ? '' : 'Layout changes apply to this page view only. Browser storage is unavailable.');
  }

  function resetLayout() {
    clearPreferences({ tenantSlug: slug, userKey, mode });
    const defaults = defaultPreferences();
    setPrefs(defaults);
    setEditing(false);
    setRecovered(false);
    setLayoutNotice('Layout reset to the default for this browser.');
  }

  const actions = [
    canReadUsers && { to: '/users', label: 'Manage team', icon: 'users' },
    canManageRoles && { to: '/roles', label: 'Roles & permissions', icon: 'shield' },
    canEditBranding && { to: '/settings', label: 'Branding & features', icon: 'palette' },
    canReadBilling && { to: '/billing', label: 'Billing & usage', icon: 'creditCard' },
  ].filter(Boolean);

  const setupTasks = [
    canReadUsers && { id: 'invite', label: 'Invite a teammate', description: 'Add people and assign their role.', to: '/users', icon: 'userPlus' },
    canManageRoles && { id: 'roles', label: 'Review access roles', description: 'Confirm access for each workspace area.', to: '/roles', icon: 'shield' },
    canEditBranding && { id: 'brand', label: 'Apply workspace branding', description: 'Set the name, colours and logo preview.', to: '/settings', icon: 'palette' },
    canReadBilling && { id: 'billing', label: 'Check plan and usage', description: 'Review quotas and metered API usage.', to: '/billing', icon: 'activity' },
  ].filter(Boolean);

  const loader = useCallback(
    async (signal) => {
      const [stats, activity, usage, subscription] = await Promise.all([
        dashboardService.getStats(slug, { signal }),
        optionalPanel(dashboardService.getActivity(slug, { signal })),
        canReadBilling
          ? optionalPanel(billingService.getUsageMetrics(slug, { signal }))
          : Promise.resolve(null),
        canReadBilling
          ? optionalPanel(billingService.getSubscription(slug, { signal }))
          : Promise.resolve(null),
      ]);
      return {
        stats: stats || {},
        activity: Array.isArray(activity?.items) ? activity.items.filter(item => typeof item?.message === 'string') : null,
        usage: cleanUsage(usage),
        subscription: cleanSubscription(subscription),
      };
    },
    [slug, canReadBilling]
  );

  const { data, status, error, reload } = useApiResource(loader, [slug, userKey, mode, sessionGeneration, canReadBilling]);

  // Publish derived local notices from existing returned demo values. Stable
  // ids prevent repeats; the notification store keeps only read/dismiss ids.
  const publishNotice = notifications.publish;
  useEffect(() => {
    if (!data) return;
    const quota = quotaNotice(data.usage, { demo: mode === 'demo' });
    if (quota) publishNotice(quota);
    const invites = pendingInviteNotice(data.stats, { demo: mode === 'demo' });
    if (invites) publishNotice(invites);
  }, [data, mode, publishNotice]);

  const workspaceName = branding?.displayName || tenant?.name || 'Your workspace';
  const initial = (workspaceName[0] || 'W').toUpperCase();
  const planName =
    data?.subscription?.planName || (plan ? `${plan[0].toUpperCase()}${plan.slice(1)}` : null);
  const seats =
    data?.usage && data.usage.seatsIncluded
      ? `${formatNumber(data.usage.seatsUsed)} / ${formatNumber(data.usage.seatsIncluded)}`
      : null;

  const activityItems = Array.isArray(data?.activity) ? data.activity : [];
  const activityCategories = Array.from(new Set(activityItems.map((item) => item.type).filter(Boolean)));
  const filteredActivity = activityItems.filter((item) => {
    if (activityCategory && item.type !== activityCategory) return false;
    const searchValue = activitySearch.trim().toLowerCase();
    if (searchValue && !`${item.message || ''} ${item.type || ''}`.toLowerCase().includes(searchValue)) return false;
    return true;
  });
  const groupedActivity = filteredActivity.reduce((groups, item) => {
    const time = item.at ? Date.parse(item.at) : NaN;
    const key = Number.isFinite(time)
      ? new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' })
      : 'Unknown date';
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
    return groups;
  }, {});

  const canUse = (permission) => can(permission);
  const mainWidgets = visibleWidgets(prefs, 'main', canUse);
  const sideWidgets = visibleWidgets(prefs, 'side', canUse);

  function renderMainWidget(id, index = 0) {
    if (id === 'usage-trend') {
      if (!data.usage) return null;
      return (
        <section
          className="card"
          key={id}
          data-widget="usage-trend"
          data-scroll-reveal="left"
          data-spotlight-section=""
          style={{ '--reveal-index': Math.min(index, 6) }}
        >
          <UsageTrend key={slug} usage={data.usage} />
        </section>
      );
    }
    if (id === 'insights') {
      return (
        <div
          key={id}
          data-widget="insights"
          data-scroll-reveal="left"
          style={{ '--reveal-index': Math.min(index, 6) }}
        >
          <InsightsPanel stats={data.stats} usage={data.usage} subscription={data.subscription} />
        </div>
      );
    }
    if (id === 'activity') {
      return (
        <section
          className="card"
          key={id}
          data-widget="activity"
          data-scroll-reveal="left"
          data-spotlight-section=""
          style={{ '--reveal-index': Math.min(index, 6) }}
        >
          <div className="card__head">
            <div>
              <h3 className="card__title">Recent activity</h3>
              <p className="card__subtitle">Latest changes in your workspace.</p>
            </div>
            <span className="icon-plate icon-plate--muted" aria-hidden="true">
              <Icon name="activity" size={17} />
            </span>
          </div>
          <div className="activity-controls">
            <select
              aria-label="Filter activity by category"
              value={activityCategory}
              onChange={(event) => setActivityCategory(event.target.value)}
            >
              <option value="">All categories</option>
              {activityCategories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
            <input
              type="search"
              aria-label="Search activity"
              placeholder="Search activity"
              value={activitySearch}
              onChange={(event) => setActivitySearch(event.target.value)}
            />
          </div>
          {filteredActivity.length ? (
            <div className="activity-groups">
              {Object.entries(groupedActivity).map(([date, items], groupIndex) => (
                <section
                  key={date}
                  className="activity-group"
                  data-scroll-reveal="item"
                  style={{ '--reveal-index': Math.min(groupIndex, 6) }}
                >
                  <h4 className="activity-group__title">{date}</h4>
                  <ul className="timeline">
                    {items.map((item) => {
                      const expanded = expandedActivity.has(item.id);
                      return (
                        <li className="timeline__item" key={item.id}>
                          <span className="timeline__icon" aria-hidden="true">
                            <Icon name={ACTIVITY_ICONS[item.type] || 'activity'} size={16} />
                          </span>
                          <div className="timeline__body">
                            <div className="timeline__message">{item.message}</div>
                            <div className="timeline__time">
                              {formatDate(item.at, { dateStyle: 'medium', timeStyle: 'short' })}
                            </div>
                            {item.details ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--sm"
                                  aria-expanded={expanded}
                                  onClick={() => setExpandedActivity((previous) => {
                                    const next = new Set(previous);
                                    if (next.has(item.id)) next.delete(item.id);
                                    else next.add(item.id);
                                    return next;
                                  })}
                                >
                                  {expanded ? 'Hide details' : 'Show details'}
                                </button>
                                {expanded ? <p className="muted">{item.details}</p> : null}
                              </>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <p className="muted">{activityItems.length ? 'No activity matches these filters.' : (data.activity ? 'No activity yet.' : 'Activity unavailable.')}</p>
          )}
        </section>
      );
    }
    return null;
  }

  function renderSideWidget(id, index = 0) {
    if (id === 'workspace-health') {
      return (
        <div
          key={id}
          data-widget="workspace-health"
          data-scroll-reveal="right"
          style={{ '--reveal-index': Math.min(index, 6) }}
        >
          <WorkspaceHealth
            tenant={tenant}
            workspaceHost={workspaceHost}
            slug={slug}
            stats={data.stats}
            usage={data.usage}
            subscription={data.subscription}
            source="DEMO"
            tenantSearch={tenantSearch}
            can={can}
          />
        </div>
      );
    }
    if (id === 'setup') {
      return (
        <SetupChecklist
          key={id}
          slug={slug}
          tasks={setupTasks}
          tenantSearch={tenantSearch}
          mode={mode}
          userKey={userKey}
        />
      );
    }
    if (id === 'workspace-card') {
      return (
        <section
          className="card workspace-card"
          key={id}
          data-widget="workspace-card"
          data-scroll-reveal="right"
          style={{ '--reveal-index': Math.min(index, 6) }}
        >
          <div className="workspace-card__head">
            <div className="workspace-card__mark" aria-hidden="true">
              {safeLogo(branding?.logoUrl) ? (
                <img key={branding.logoUrl} referrerPolicy="no-referrer" src={safeLogo(branding.logoUrl)} alt="" className="workspace-card__logo" />
              ) : (
                initial
              )}
            </div>
            <div className="workspace-card__identity">
              <div className="workspace-card__name">{workspaceName}</div>
              <div className="workspace-card__host">
                {workspaceHost || `${slug}.${baseDomain}`}
              </div>
            </div>
            <span className="badge badge--active">
              <span className="badge__dot" aria-hidden="true" />
              {tenant?.status === 'active' ? 'Active' : tenant?.status || 'Active'}
            </span>
          </div>

          <div className="tenant-health">
            <span className="tenant-health__icon" aria-hidden="true">
              <Icon name="shield" size={17} />
            </span>
            <span className="tenant-health__copy">
              <span className="tenant-health__title">Host-scoped workspace</span>
              <span className="tenant-health__detail">{workspaceHost || `${slug}.${baseDomain}`}</span>
            </span>
            <span className="tenant-health__tag">Isolated</span>
          </div>

          <dl className="detail-list">
            <div className="detail-list__row">
              <dt>Workspace slug</dt>
              <dd>{tenant?.slug || slug || '—'}</dd>
            </div>
            <div className="detail-list__row">
              <dt>Plan</dt>
              <dd>{planName || '—'}</dd>
            </div>
            <div className="detail-list__row">
              <dt>Team members</dt>
              <dd>{formatNumber(data.stats.totalUsers)}</dd>
            </div>
            <div className="detail-list__row">
              <dt>Roles</dt>
              <dd>{formatNumber(data.stats.totalRoles)}</dd>
            </div>
            {seats ? (
              <div className="detail-list__row">
                <dt>Seats used</dt>
                <dd>{seats}</dd>
              </div>
            ) : null}
          </dl>

          {data.subscription ? (
            <div className="plan-strip">
              <div>
                <div className="plan-strip__label">
                  {data.subscription.planName} plan · {getSubscriptionStatusMeta(data.subscription.status).label}
                </div>
                <div className="plan-strip__price">
                  {Number.isSafeInteger(data.subscription.priceCents) && data.subscription.currency ? (
                    <>
                      {formatCurrency(data.subscription.priceCents, data.subscription.currency)}
                      {data.subscription.interval ? (
                        <span>
                          {' '}
                          {data.subscription.metered
                            ? `per unit · ${formatBillingInterval(data.subscription.interval, data.subscription.intervalCount)}`
                            : `/ ${data.subscription.intervalCount > 1 ? `${data.subscription.intervalCount} ${data.subscription.interval}s` : data.subscription.interval}`}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span className="muted">Price unavailable</span>
                  )}
                </div>
              </div>
              <div className="plan-strip__meta">
                <span>
                  {data.subscription.cancelAtPeriodEnd
                    ? `Cancels ${formatDate(data.subscription.periodEnd)}`
                    : data.subscription.renewsOn
                      ? `Renews ${formatDate(data.subscription.renewsOn)}`
                      : 'Renewal unavailable'}
                </span>
                {data.subscription.paymentMethod ? (
                  <span>
                    {data.subscription.paymentMethod.brand} ending {data.subscription.paymentMethod.last4}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      );
    }
    if (id === 'quick-actions') {
      return (
        <section
          className="card"
          key={id}
          data-widget="quick-actions"
          data-scroll-reveal="right"
          style={{ '--reveal-index': Math.min(index, 6) }}
        >
          <div className="card__head">
            <div>
              <h3 className="card__title">Quick actions</h3>
              <p className="card__subtitle">Shortcuts for your role.</p>
            </div>
          </div>
          {actions.length ? (
            <div className="quick-actions">
              {actions.map((action, actionIndex) => (
                <Link
                  key={action.to}
                  className="quick-actions__link"
                  data-scroll-reveal="item"
                  style={{ '--reveal-index': Math.min(actionIndex, 6) }}
                  to={{ pathname: action.to, search: tenantSearch }}
                >
                  <span className="quick-actions__icon" aria-hidden="true">
                    <Icon name={action.icon} size={16} />
                  </span>
                  <span className="quick-actions__label">{action.label}</span>
                  <Icon
                    name="chevronRight"
                    size={15}
                    className="quick-actions__arrow"
                  />
                </Link>
              ))}
            </div>
          ) : (
            <p className="muted">No actions are available for your role.</p>
          )}
        </section>
      );
    }
    return null;
  }

  return (
    <div className="page">
      <div className="page__header" data-tour="overview">
        <div>
          <div className="page__eyebrow-row">
            <div className="eyebrow">Workspace overview</div>
            {usingMocks ? (
              <span className="badge badge--pending" title="This page uses local demo data, not the backend.">
                Demo data
              </span>
            ) : null}
          </div>
          <h2 className="page__title">{branding?.displayName || tenant?.name || 'Your workspace'}</h2>
          <p className="page__subtitle">
            {user ? `${displayName(user)} · ` : ''}
            {workspaceHost || slug} ·{' '}
            {tenant?.status === 'active' ? 'Active' : tenant?.status || 'Loading'}
          </p>
        </div>
        <div className="page__actions">
          {actions.slice(0, 2).map((action, index) => (
            <Link
              key={action.to}
              className={`btn${index === 0 ? ' btn--primary' : ''}`}
              to={{ pathname: action.to, search: tenantSearch }}
            >
              <Icon name={action.icon} size={15} />
              {action.label}
            </Link>
          ))}
        </div>
      </div>

      <StateFeedback
        status={status}
        error={error}
        onRetry={reload}
        skeleton
        loadingLabel="Loading workspace stats…"
      >
        {data ? (
          <>
            {(!data.activity || !Object.keys(data.stats).length || (canReadBilling && (!data.usage || !data.subscription))) && (
              <div role="alert" className="notice">Some workspace data is unavailable.
                <button className="btn" onClick={reload}>Retry</button>
              </div>
            )}

            <div className="dashboard-toolbar">
              <span className="dashboard-toolbar__note">
                Layout preferences are saved in this browser only. They do not sync to other devices.
              </span>
              <div className="dashboard-toolbar__actions">
                {editing ? (
                  <button type="button" className="btn btn--ghost btn--sm" onClick={resetLayout}>
                    Reset to default layout
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn--sm"
                  data-tour="layout"
                  aria-pressed={editing}
                  onClick={() => setEditing((value) => !value)}
                >
                  <Icon name={editing ? 'check' : 'layers'} size={14} />
                  {editing ? 'Done editing layout' : 'Edit layout'}
                </button>
              </div>
            </div>
            {recovered ? (
              <p role="status" className="notice">
                Saved layout could not be read and the default layout was restored.
              </p>
            ) : null}
            {layoutNotice ? <p role="status" className="notice">{layoutNotice}</p> : null}
            {editing ? (
              <DashboardLayoutEditor
                preferences={prefs}
                onChange={applyPrefs}
                onReset={resetLayout}
                onDone={() => setEditing(false)}
              />
            ) : null}

            <StatsCards
              stats={data.stats}
              usage={data.usage}
              canReadUsers={canReadUsers}
              canReadBilling={canReadBilling}
              tenantSearch={tenantSearch}
            />

            <div className="dashboard-grid">
              <div className="stack">{mainWidgets.map((widget, index) => renderMainWidget(widget.id, index))}</div>
              <div className="stack">{sideWidgets.map((widget, index) => renderSideWidget(widget.id, index))}</div>
            </div>
          </>
        ) : null}
      </StateFeedback>
    </div>
  );
}
