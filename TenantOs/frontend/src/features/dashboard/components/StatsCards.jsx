import { formatCurrency, formatNumber } from '../../../utils/format.js';

export default function StatsCards({ stats }) {
  const cards = [
    {
      label: 'Total users',
      value: formatNumber(stats.totalUsers),
      hint: `${formatNumber(stats.activeUsers)} active · ${formatNumber(stats.pendingInvites)} invited`,
      change: stats.usersChangePct,
    },
    {
      label: 'Roles',
      value: formatNumber(stats.roles),
      hint: 'Custom and system roles',
    },
    {
      label: 'API calls (30d)',
      value: formatNumber(stats.apiCalls30d),
      hint: 'Across all API keys',
      change: stats.apiCallsChangePct,
    },
    {
      label: 'Storage used',
      value: `${formatNumber(stats.storageUsedGb)} GB`,
      hint: 'Files and audit logs',
    },
    {
      label: 'Monthly spend',
      value: formatCurrency(stats.monthlySpendCents, stats.currency),
      hint: 'Current plan',
    },
  ];

  return (
    <div className="grid grid--stats">
      {cards.map((card) => (
        <div className="stat" key={card.label}>
          <div className="stat__label">{card.label}</div>
          <div className="stat__value">{card.value}</div>
          <div className="stat__hint">
            {card.hint}
            {typeof card.change === 'number' ? (
              <span style={{ color: card.change >= 0 ? 'var(--color-success)' : 'var(--color-danger)', marginLeft: 6 }}>
                {card.change >= 0 ? '+' : ''}
                {card.change}%
              </span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
