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

export default function StatsCards({ stats, usage }) {
  const usagePct = usage ? percent(usage.usedRequests, usage.includedRequests) : 0;
  const activeUsers = stats.activeUsers;
  const totalRoles = stats.totalRoles;
  const enabledFlags = stats.enabledFlags;
  const totalFlags = stats.totalFlags;
  const usedRequests = usage ? usage.usedRequests : null;

  const cards = [
    {
      label: 'Active team members',
      ariaValue: formatNumber(activeUsers),
      render: <Metric value={activeUsers} />,
      hint: `${formatNumber(stats.pendingInvites)} ${stats.pendingInvites === 1 ? 'invite' : 'invites'} pending · ${formatNumber(stats.totalUsers)} total`,
      icon: 'users',
    },
    {
      label: 'Active roles',
      ariaValue: formatNumber(totalRoles),
      render: <Metric value={totalRoles} />,
      hint: `${formatNumber(stats.customRoles)} custom · ${formatNumber(totalRoles - stats.customRoles)} system`,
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
      hint: 'Workspace features enabled',
      icon: 'flag',
    },
    {
      label: 'API usage this period',
      ariaValue: usage ? formatNumber(usedRequests) : '—',
      render: usage ? <Metric value={usedRequests} /> : '—',
      hint: usage && usagePct !== null
        ? `${usagePct}% of ${formatNumber(usage.includedRequests)} included`
        : 'Quota unavailable',
      icon: 'activity',
      progress: usage ? usagePct : null,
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
            <span className="stat__label">{card.label}</span>
            <span className="stat__icon" aria-hidden="true">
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
        </article>
      ))}
    </div>
  );
}
