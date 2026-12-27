import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';
import { useCountUp } from '../../../hooks/useCountUp.js';
import { formatNumber, percent } from '../../../utils/format.js';

function moveSpotlight(event) {
  if (event.pointerType === 'touch') return;
  const card = event.currentTarget;
  const box = card.getBoundingClientRect();
  card.style.setProperty('--spot-x', `${Math.round(event.clientX - box.left)}px`);
  card.style.setProperty('--spot-y', `${Math.round(event.clientY - box.top)}px`);
}

function clearSpotlight(event) {
  event.currentTarget.style.removeProperty('--spot-x');
  event.currentTarget.style.removeProperty('--spot-y');
}

function Metric({ value }) {
  const valid = Number.isFinite(value) && value >= 0;
  const count = useCountUp(valid ? value : 0);
  return <>{valid ? formatNumber(count) : '—'}</>;
}

const validCount = (value) => Number.isFinite(value) && value >= 0;

export default function StatsCards({
  stats = {},
  usage,
  canReadUsers = false,
  canReadBilling = false,
  tenantSearch = '',
}) {
  const usagePct = usage ? percent(usage.usedRequests, usage.includedRequests) : null;
  const activeUsers = stats.activeUsers;
  const totalRoles = stats.totalRoles;
  const enabledFlags = stats.enabledFlags;
  const totalFlags = stats.totalFlags;
  const usedRequests = usage ? usage.usedRequests : null;
  const usersAvailable = validCount(activeUsers) && validCount(stats.pendingInvites) && validCount(stats.totalUsers);
  const rolesAvailable = validCount(totalRoles) && validCount(stats.customRoles);
  const flagsAvailable = validCount(enabledFlags) && validCount(totalFlags);
  const usageAvailable = usage && validCount(usedRequests);

  const cards = [
    {
      label: 'Active team members',
      ariaValue: formatNumber(activeUsers),
      render: <Metric value={activeUsers} />,
      hint: usersAvailable
        ? `${formatNumber(stats.pendingInvites)} ${stats.pendingInvites === 1 ? 'invite' : 'invites'} pending · ${formatNumber(stats.totalUsers)} total`
        : 'Member statistics unavailable',
      source: usersAvailable ? 'Demo member records' : 'No data returned',
      tooltip: 'Members with an active status. Invited and other members are counted separately.',
      icon: 'users',
      to: canReadUsers ? '/users' : null,
      linkLabel: 'View members',
    },
    {
      label: 'Active roles',
      ariaValue: formatNumber(totalRoles),
      render: <Metric value={totalRoles} />,
      hint: rolesAvailable
        ? `${formatNumber(stats.customRoles)} custom · ${formatNumber(totalRoles - stats.customRoles)} system`
        : 'Role statistics unavailable',
      source: rolesAvailable ? 'Demo role records' : 'No data returned',
      tooltip: 'Named sets of permissions defined in this workspace.',
      icon: 'shield',
    },
    {
      label: 'Feature flags on',
      ariaValue: `${formatNumber(enabledFlags)} / ${formatNumber(totalFlags)}`,
      render: (
        <>
          <Metric value={enabledFlags} />
          {' / '}
          {formatNumber(totalFlags)}
        </>
      ),
      hint: flagsAvailable ? 'Workspace features enabled' : 'Feature flag counts unavailable',
      source: flagsAvailable ? 'Demo feature flag records' : 'No data returned',
      tooltip: 'Enabled workspace feature flags out of all available flags.',
      icon: 'flag',
    },
    {
      label: 'API usage this period',
      ariaValue: usageAvailable ? formatNumber(usedRequests) : '—',
      render: usageAvailable ? <Metric value={usedRequests} /> : '—',
      hint: usageAvailable && usagePct !== null
        ? `${usagePct}% of ${formatNumber(usage.includedRequests)} included`
        : usageAvailable
          ? 'Quota limit unavailable · request count only'
          : 'Usage unavailable',
      source: usageAvailable ? 'Demo billing usage' : 'No data returned',
      tooltip: 'Recorded API requests in the current billing period. The quota bar uses the included limit.',
      icon: 'activity',
      progress: usagePct,
      to: canReadBilling ? '/billing' : null,
      linkLabel: 'View usage',
    },
  ];

  return (
    <div className="grid grid--stats">
      {cards.map((card) => (
        <article
          className="stat"
          key={card.label}
          onPointerMove={moveSpotlight}
          onPointerLeave={clearSpotlight}
        >
          <div className="stat__top">
            <span className="stat__label" title={card.tooltip}>{card.label}</span>
            <span className="stat__icon" aria-hidden="true" title={card.tooltip}>
              <Icon name={card.icon} size={17} />
            </span>
          </div>
          <div className="stat__value">
            <span aria-hidden="true">{card.render}</span>
            <span className="sr-only">{card.ariaValue}</span>
          </div>
          <div className="stat__hint">{card.hint}</div>
          {typeof card.progress === 'number' ? (
            <div className="meter__track stat__meter">
              <div
                className={`meter__fill${card.progress >= 90 ? ' is-high' : ''}`}
                style={{ transform: `scaleX(${card.progress / 100})` }}
              />
            </div>
          ) : null}
          <div className="stat__foot">
            <span className="stat__source">{card.source}</span>
            {card.to ? (
              <Link
                className="stat__link"
                to={{ pathname: card.to, search: tenantSearch }}
                aria-label={`${card.linkLabel}: ${card.label}`}
              >
                {card.linkLabel}
              </Link>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}
