import { expect, it } from 'vitest';
import { returnPath } from '../src/utils/returnPath.js';

it.each(['//host', 'https://host', '/login', '/%2Fhost', '/users?tenant=globex', '/users%252f', '/users?tenant=acme&tenant=x', {}])('rejects unsafe return %j', (value) => {
  expect(returnPath(value, '?tenant=acme')).toBe('/dashboard?tenant=acme');
});
it('keeps internal routes and the verified override', () => {
  expect(returnPath('/users', '?tenant=acme')).toBe('/users?tenant=acme');
  expect(returnPath('/roles')).toBe('/roles');
});
