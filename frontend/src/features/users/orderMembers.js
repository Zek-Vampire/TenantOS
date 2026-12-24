const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function orderMembers(rows, direction) {
  if (direction !== 'ascending' && direction !== 'descending') return rows;
  const sign = direction === 'ascending' ? 1 : -1;
  return [...rows].sort((a, b) => sign * collator.compare(a.name || a.email, b.name || b.email));
}
