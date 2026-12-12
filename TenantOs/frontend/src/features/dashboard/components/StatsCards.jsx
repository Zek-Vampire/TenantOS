import { Link } from 'react-router-dom';
import { formatNumber, percent } from '../../../utils/format.js';

export default function StatsCards({ stats, usage, actions = [] }) {
  const usagePct = usage ? percent(usage.usedRequests, usage.includedRequests) : 0;

  const cards = [
    {
      label: 'Active team members',
      value: formatNumber(stats.activeUsers),
      hint: `${formatNumber(stats.pendingInvites)} invites pending · ${formatNumber(stats.totalUsers)} total`,
    },
    {
      label: 'Active roles',
      value: formatNumber(stats.totalRoles),
      hint: `${formatNumber(stats.customRoles)} custom · ${formatNumber(stats.totalRoles - stats.customRoles)} system`,
    },
    {
      label: 'Feature flags on',
      value: `${formatNumber(stats.enabledFlags)} / ${formatNumber(stats.totalFlags)}`,
      hint: 'Workspace features',
    },
    {
      label: 'API usage this period',
      value: usage ? formatNumber(usage.usedRequests) : '—',
      hint: usage ? `${usagePct}% of ${formatNumber(usage.includedRequests)} included` : 'No usage yet',
      progress: usage ? usagePct : null,
    },
  ];

  return (
    <div className="grid grid--stats">
      {cards.map((card) => (
        <div className="stat" key={card.label}>
          <div className="stat__label">{card.label}</div>
          <div className="stat__value">{card.value}</div>
          <div className="stat__hint">{card.hint}</div>
          {typeof card.progress === 'number' ? (
            <div className="meter__track" style={{ marginTop: 8 }}>
              <div
                className={`meter__fill${card.progress >= 90 ? ' is-high' : ''}`}
                style={{ width: `${card.progress}%` }}
              />
            </div>
          ) : null}
        </div>
      ))}

      {actions.length ? (
        <div className="stat">
          <div className="stat__label">Quick actions</div>
          <div className="quick-actions">
            {actions.map((action) => (
              <Link key={action.to} className="quick-actions__link" to={action.to}>
                {action.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
