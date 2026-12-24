import { it, expect } from 'vitest';
import { orderMembers } from '../src/features/users/orderMembers';

const rows = Object.freeze([{ name: 'Team 10' }, { name: 'Team 2' }, { email: 'Team 1' }]);

it('preserves server order by default and for unsupported choices', () => {
  expect(orderMembers(rows, '')).toBe(rows);
  expect(orderMembers(rows, 'constructor')).toBe(rows);
});

it('sorts names numerically with email fallback without mutating cached rows', () => {
  expect(orderMembers(rows, 'ascending')).toEqual([rows[2], rows[1], rows[0]]);
  expect(orderMembers(rows, 'descending')).toEqual(rows);
});
