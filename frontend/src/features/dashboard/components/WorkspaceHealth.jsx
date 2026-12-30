import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';
import { workspaceHealth, seatUtilization, summarizeUsage } from '../analytics.js';

const STATUS_BADGE = {
  ok: 'badge--active',
  attention: 'badge--danger',
  unavailable: 'badge',
  info: 'badge--brand',
};

function sourceLabel(source) {
  if (source === 'LIVE') return 'Live tenant record';
  if (source === 'DERIVED') return 'Derived';
  return 'Demo data';
}

/**
 * Actionable workspace overview built from verified tenant identity and the
 * returned demo analytics. Separate status categories, no overall score.
 */
export default function WorkspaceHealth({
  tenant,
  workspaceHost,
  slug,
  stats,
  usage,
  subscription,
  source = 'DEMO',
  tenantSearch = '',
  can = () => false,
}) {
  const categories = useMemo(
    () => workspaceHealth({ tenant, workspaceHost, slug, stats, usage, subscription, source }),
    [tenant, workspaceHost, slug, stats, usage, subscription, source]
  );
  const summary = useMemo(() => summarizeUsage(usage), [usage]);
  const seats = seatUtilization(usage?.seatsUsed, usage?.seatsIncluded);
  const suspended =
    usage?.suspendedUsers ??
    (Number.isSafeInteger(stats?.suspendedUsers) ? stats.suspendedUsers : 0);

  const actions = [];
  if (seats.status === 'attention' || seats.status === 'over' || seats.status === 'full') {
    if (can('users.read')) {
      actions.push({ id: 'seats', to: '/users', label: `Review occupied seats (${usage.seatsUsed} of ${usage.seatsIncluded})` });
    }
  }
  if (suspended > 0 && can('users.read')) {
    actions.push({ id: 'suspended', to: '/users', label: `Inspect ${suspended} suspended ${suspended === 1 ? 'member' : 'members'}` });
  }
  if (Number.isSafeInteger(stats?.pendingInvites) && stats.pendingInvites > 0 && can('users.read')) {
    actions.push({ id: 'invites', to: '/users', label: `Review ${stats.pendingInvites} pending ${stats.pendingInvites === 1 ? 'invitation' : 'invitations'}` });
  }
  if ((summary.overage > 0 || (summary.quotaPct !== null && summary.quotaPct >= 90)) && can('billing.read')) {
    actions.push({ id: 'usage', to: '/billing', label: 'Inspect billing usage details' });
  }

  return (
    <section className="card health-card" aria-labelledby="workspace-health-title" data-spotlight-section="">
      <div className="card__head">
        <div>
          <h3 id="workspace-health-title" className="card__title">Workspace health</h3>
          <p className="card__subtitle">
            Separate checks from returned records. No overall score is calculated.
          </p>
        </div>
        <span className="icon-plate icon-plate--muted" aria-hidden="true">
          <Icon name="shield" size={17} />
        </span>
      </div>

      <ul className="health-list">
        {categories.map((category, index) => (
          <li
            className="health-item"
            key={category.id}
            data-scroll-reveal="item"
            style={{ '--reveal-index': Math.min(index, 6) }}
          >
            <div className="health-item__head">
              <span className="health-item__title">{category.title}</span>
              <span className={`badge ${STATUS_BADGE[category.status] || 'badge'}`}>
                <span className="badge__dot" aria-hidden="true" />
                {category.statusLabel}
              </span>
            </div>
            <div className="health-item__detail">{category.detail}</div>
            <div className="health-item__meta">
              <span>{sourceLabel(category.source)}</span>
              {category.note ? <span>{category.note}</span> : null}
            </div>
          </li>
        ))}
      </ul>

      {actions.length ? (
        <div className="health-actions">
          <div className="health-actions__title">Suggested next steps</div>
          <ul className="health-actions__list">
            {actions.map((action) => (
              <li key={action.id}>
                <Link
                  className="health-actions__link"
                  to={{ pathname: action.to, search: tenantSearch }}
                >
                  {action.label}
                  <Icon name="chevronRight" size={13} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="muted health-card__note">No suggested actions for the returned records.</p>
      )}
    </section>
  );
}
