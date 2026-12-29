// Only the router's known destinations and the verified development override survive.
export function returnPath(from, tenantSearch = '') {
  const fallback = '/dashboard' + tenantSearch;
  if (typeof from !== 'string' || !/^\/(dashboard|users|roles|settings|billing)\/?(?:\?tenant=[a-z0-9-]+)?$/.test(from)) return fallback;
  const [path, query] = from.split('?');
  if (query && '?' + query !== tenantSearch) return fallback;
  return path + tenantSearch;
}
