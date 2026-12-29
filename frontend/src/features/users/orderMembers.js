const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const FIELD_ALIASES = {
  name: 'name',
  role: 'role',
  status: 'status',
  lastActive: 'lastActiveAt',
  'last-active': 'lastActiveAt',
  lastActiveAt: 'lastActiveAt',
};

function normalizedField(field) {
  return FIELD_ALIASES[field] || 'name';
}

function valueFor(row, field) {
  switch (field) {
    case 'role':
      return row?.role ?? row?.roleName ?? '';
    case 'status':
      return row?.status ?? '';
    case 'lastActiveAt':
      if (!row?.lastActiveAt) return null;
      const time = Date.parse(row.lastActiveAt);
      return Number.isFinite(time) ? time : null;
    default:
      return row?.name || row?.email || '';
  }
}

export function orderMembers(rows, direction = '', field = 'name') {
  if (direction !== 'ascending' && direction !== 'descending') return rows;
  const activeField = normalizedField(field);
  const sign = direction === 'ascending' ? 1 : -1;
  const indexed = rows.map((row, index) => ({ row, index }));
  indexed.sort((left, right) => {
    const leftValue = valueFor(left.row, activeField);
    const rightValue = valueFor(right.row, activeField);
    const bothMissing = leftValue === null && rightValue === null;
    if (bothMissing) return left.index - right.index;
    if (leftValue === null) return 1;
    if (rightValue === null) return -1;
    let comparison = 0;
    if (activeField === 'lastActiveAt') {
      comparison = leftValue - rightValue;
    } else {
      comparison = collator.compare(String(leftValue), String(rightValue));
    }
    if (comparison === 0) return left.index - right.index;
    return sign * comparison;
  });
  return indexed.map((entry) => entry.row);
}
