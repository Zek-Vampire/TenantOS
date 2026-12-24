import Icon from '../../../components/Icon.jsx';
import { formatNumber, percent } from '../../../utils/format.js';

export default function StatsCards({ stats, usage }) {
  const usagePct = usage ? percent(usage.usedRequests, usage.includedRequests) : 0;

  const cards = [
    {
      label: 'Active team members',
      value: formatNumber(stats.activeUsers),
      hint: `${formatNumber(stats.pendingInvites)} ${stats.pendingInvites === 1 ? 'invite' : 'invites'} pending · ${formatNumber(stats.totalUsers)} total`,
      icon: 'users',
    },
    {
      label: 'Active roles',
      value: formatNumber(stats.totalRoles),
      hint: `${formatNumber(stats.customRoles)} custom · ${formatNumber(stats.totalRoles - stats.customRoles)} system`,
      icon: 'shield',
    },
    {
      label: 'Feature flags on',
      value: `${formatNumber(stats.enabledFlags)} / ${formatNumber(stats.totalFlags)}`,
      hint: 'Workspace features enabled',
      icon: 'flag',
    },
    {
      label: 'API usage this period',
      value: usage ? formatNumber(usage.usedRequests) : '—',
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
        <article className="stat" key={card.label}>
          <div className="stat__top">
            <span className="stat__label">{card.label}</span>
            <span className="stat__icon" aria-hidden="true">
              <Icon name={card.icon} size={17} />
            </span>
          </div>
          <div className="stat__value">{card.value}</div>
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
