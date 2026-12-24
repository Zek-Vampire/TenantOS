import { expect, it } from 'vitest';
import { formatCurrency, formatDate, formatMemberCount, formatNumber } from '../src/utils/format.js';

it('keeps English defaults across changes of locale and currency', () => {
  expect(formatCurrency(123456, 'EUR', 'de-DE')).toContain('1.234,56');
  expect(formatCurrency(123456)).toBe('$1,234.56');
  expect(formatNumber(1234567, 'en-IN')).toBe('12,34,567');
  expect(formatNumber(1234567)).toBe('1,234,567');
});

it('selects plural categories and preserves mixed scripts', () => {
  expect(formatMemberCount(1)).toBe('1 member');
  expect(formatMemberCount(0)).toBe('0 members');
  expect(formatMemberCount(2, 'pl', { one: 'osoba', few: 'osoby', other: 'osób' })).toBe('2 osoby');
  expect(formatMemberCount(4, 'ar', { few: 'أعضاء', other: 'عضو' })).toContain('أعضاء');
});

it('separates date options and keeps date-only input local', () => {
  expect(formatDate('2026-12-01', {day:'numeric',month:'long'}, 'de-DE')).toBe('1. Dezember');
  expect(formatDate('2026-12-01')).toBe('Dec 1, 2026');
  expect(formatDate('invalid')).toBe('—');
});
