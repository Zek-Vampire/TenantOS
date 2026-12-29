import React from 'react';
import { Button } from './Primitives.jsx';

/** Clear one constraint without disturbing the others. Owner restores focus after removal. */
export default function FilterChips({ filters, onRemove, onClear }) {
  if (!filters.length) return null;
  return (
    <div className="filter-chips" role="group" aria-label="Active filters">
      {filters.map(({ id, label }) => (
        <Button variant="secondary" key={id} aria-label={'Remove ' + label}
          onClick={() => onRemove(id)}>
          <span>{label}</span><span aria-hidden="true">×</span>
        </Button>
      ))}
      <Button variant="ghost" onClick={onClear}>Clear filters</Button>
    </div>
  );
}
