import { afterEach, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/services/apiClient.js';
import { tokenStore } from '../src/services/tokenStore.js';
import { createAuthService } from '../src/features/auth/services/auth.service.js';
import { authMessage } from '../src/features/auth/services/authContract.js';

const user = { id: 'u1', email: 'qa@example.test', role: 'member' };
const data = { user, accessToken: 'fixture', expiresIn: 37, tokenType: 'Bearer' };
const input = { email: user.email, password: '  untouched  ', tenantSlug: 'acme' };
const response = (payload, status = 200, headers) => new Response(JSON.stringify(payload), { status, headers });

function fixture(options = {}) {
  const fetchImpl = vi.fn();
  const mockRunner = vi.fn();
  const client = createApiClient({
    fetchImpl, mockRunner, useMocks: false, liveAuth: true,
    baseUrlTemplate: 'https://{tenant}.tenantos.local/api/v1', ...options,
  });
  return { client, fetchImpl, mockRunner, service: createAuthService({client, useMocks:false}) };
}

afterEach(() => {
  tokenStore.clearAll();
  vi.useRealTimers();
});

it('sends only public credentials with no bearer and browser-managed cookies and strips extra fields', async () => {
  const { service, fetchImpl } = fixture();
  tokenStore.set('acme', 'prior');
  fetchImpl.mockResolvedValue(response({ success:true, data:{
    ...data, refreshToken:'unexpected', user:{...user, sessionId:'private', permissions:['billing.read']},
  }}));
  const result = await service.login({...input, role:'Admin', tenantId:'other', permissions:[]});
  expect(result).toEqual(data);
  const [url, request] = fetchImpl.mock.calls[0];
  expect(url).toBe('https://acme.tenantos.local/api/v1/auth/login');
  expect(JSON.parse(request.body)).toEqual({email:input.email, password:input.password});
  expect(request.headers.Authorization).toBeUndefined();
  expect(request.headers['X-Tenant-Slug']).toBeUndefined();
  expect(request.credentials).toBe('include');
  expect(request.redirect).toBe('error');
  expect(tokenStore.get('acme')).toBe('prior');
});

it.each([
  null, [], {}, { ...data, accessToken:undefined }, { ...data, accessToken:'  ' },
  { ...data, accessToken:'bad token' }, { ...data, tokenType:'Basic' },
  ...[0, -1, '37', 1.5, null, undefined].map(expiresIn => ({ ...data, expiresIn })),
  ...[null, [], { ...user, id:'' }, { ...user, id:4 }, { ...user, email:'bad' },
    { ...user, role:' ' }, { ...user, role:undefined }].map(user => ({...data,user})),
])('rejects invalid login data #%#', async value => {
  const { service, fetchImpl } = fixture();
  fetchImpl.mockResolvedValue(response({success:true, data:value}));
  await expect(service.login(input)).rejects.toMatchObject({code:'INVALID_AUTH_RESPONSE'});
});

it.each([new Response('{'), response({success:false, data}), response({data}),
  response({success:true,data},201), response(null)])('rejects invalid envelope #%#', async reply => {
  const {service, fetchImpl} = fixture();
  fetchImpl.mockResolvedValue(reply);
  await expect(service.login(input)).rejects.toThrow();
});

it('normalizes flat profiles and binds credentials and roles to the requested workspace', async () => {
  const { service, fetchImpl } = fixture();
  tokenStore.set('acme','alpha',15);
  await expect(service.me('globex')).rejects.toMatchObject({status:401});
  expect(fetchImpl).not.toHaveBeenCalled();
  tokenStore.set('globex','beta',45);
  for (const [slug, token, role] of [['acme','alpha','member'],['globex','beta','owner']]) {
    fetchImpl.mockResolvedValueOnce(response({ success:true, data:{ ...user, role, tokenId:'private' }}));
    expect(await service.me(slug)).toEqual({ user:{ ...user, role } });
    const [url, request] = fetchImpl.mock.lastCall;
    expect(url).toBe('https://' + slug + '.tenantos.local/api/v1/auth/me');
    expect(request.headers.Authorization).toBe('Bearer ' + token);
  }
});

it.each([null, [], { user }, { ...user, role:null }])('rejects an invalid current user #%#', async profile => {
  const { service, fetchImpl } = fixture();
  tokenStore.set('acme','alpha',15);
  fetchImpl.mockResolvedValue(response({ success:true, data:profile }));
  await expect(service.me('acme')).rejects.toMatchObject({code:'INVALID_AUTH_RESPONSE'});
});

it('blocks an expired token even before the browser timer runs', async () => {
  vi.useFakeTimers();
  const {service, fetchImpl} = fixture();
  tokenStore.set('acme','alpha',37);
  vi.setSystemTime(Date.now() + 37000);
  await expect(service.me('acme',{restoring:true})).rejects.toMatchObject({status:401});
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('discards a profile arriving after logout', async () => {
  const {service, fetchImpl} = fixture();
  tokenStore.set('acme','alpha',30);
  fetchImpl.mockResolvedValue(response({success:true,data:user}));
  const pending = service.me('acme');
  tokenStore.clear('acme');
  await expect(pending).rejects.toMatchObject({code:'CANCELLED'});
});

it.each(['https://outside.test/api/v1','https://globex.tenantos.local/api/v1',
  'http://{tenant}.tenantos.local/api/v1', '/api/v1', ''])('blocks unsafe or unmatched origin %s', async baseUrlTemplate => {
  const { service, fetchImpl } = fixture({baseUrlTemplate});
  await expect(service.login(input)).rejects.toMatchObject({code:'AUTH_UNAVAILABLE'});
  expect(fetchImpl).not.toHaveBeenCalled();
});

it.each([[401,'AUTH_INVALID_CREDENTIALS'],[403,'AUTH_USER_INACTIVE'],[403,'TENANT_INACTIVE'],
  [403,'FORBIDDEN'],[404,'TENANT_NOT_FOUND'],[429,'RATE_LIMITED'],[500,'AUTH_CONFIGURATION_ERROR']])(
  'keeps %i %s separate from demo and retains prior login credentials', async (status, code) => {
    const {service, fetchImpl, mockRunner} = fixture();
    tokenStore.set('acme','previous',30);
    fetchImpl.mockResolvedValue(response({success:false,error:{code,message:'internal details'}},status,
      {'Retry-After':'5'}));
    const before = Date.now();
    const error = await service.login(input).catch(error => error);
    expect(error).toMatchObject({status,code});
    expect(error.message).not.toContain('internal details');
    expect(authMessage(error)).not.toContain('internal details');
    if (status === 429) expect(error.retryAt).toBeGreaterThanOrEqual(before + 5000);
    expect(tokenStore.get('acme')).toBe('previous');
    expect(mockRunner).not.toHaveBeenCalled();
  });

it('blocks registration despite enabled authentication', async () => {
  const {client, service, fetchImpl} = fixture();
  expect(service.isOperationLive('login','acme')).toBe(true);
  expect(service.isOperationLive('me','acme')).toBe(true);
  for (const name of ['register']) {
    expect(service.isOperationLive(name,'acme')).toBe(false);
    await expect(client.post('/auth/'+name, {}, {tenantSlug:'acme'})).rejects.toMatchObject({code:'AUTH_UNAVAILABLE'});
  }
  expect(fetchImpl).not.toHaveBeenCalled();
});

const rotated = { accessToken:'replacement', expiresIn:60, tokenType:'Bearer' };
const ok = data => response({success:true,data});
const denied = (status = 401) => response({success:false,error:{code:'UNAUTHORIZED'}}, status);

it('shares a refresh between concurrent 401s and replays each GET once', async () => {
  const {service,fetchImpl,mockRunner} = fixture();
  tokenStore.set('acme','prior',60);
  fetchImpl.mockImplementation(async (url, options) => {
    if (url.endsWith('/refresh')) return ok(rotated);
    return options.headers.Authorization === 'Bearer replacement' ? ok(user) : denied();
  });
  const results = await Promise.all([service.me('acme'), service.me('acme')]);
  expect(results).toEqual([{user},{user}]);
  const refresh = fetchImpl.mock.calls.filter(([url]) => url.endsWith('/refresh'));
  expect(refresh).toHaveLength(1);
  expect(refresh[0][1]).toMatchObject({method:'POST',body:'{}',credentials:'include'});
  expect(refresh[0][1].headers.Authorization).toBeUndefined();
  expect(fetchImpl).toHaveBeenCalledTimes(5);
  expect(mockRunner).not.toHaveBeenCalled();
});

it('rotates expired credentials first and stops on a subsequent unauthorized profile', async () => {
  vi.useFakeTimers();
  const {service,fetchImpl} = fixture();
  tokenStore.set('acme','old',1);
  vi.advanceTimersByTime(1100);
  fetchImpl.mockResolvedValueOnce(ok(rotated)).mockResolvedValueOnce(denied());
  await expect(service.me('acme')).rejects.toMatchObject({status:401});
  expect(fetchImpl.mock.calls.map(([url]) => url.split('/').pop())).toEqual(['refresh','me']);
  expect(tokenStore.get('acme')).toBeFalsy();
});

it('does not refresh a forbidden profile', async () => {
  const {service,fetchImpl} = fixture();
  tokenStore.set('acme','old',10);
  fetchImpl.mockResolvedValueOnce(denied(403));
  await expect(service.me('acme')).rejects.toMatchObject({status:403});
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(tokenStore.get('acme')).toBe('old');
});

it.each([401,403,429,503,0])('ends failed rotation without fallback or retry for status %i', async status => {
  const {service,fetchImpl,mockRunner} = fixture();
  tokenStore.set('acme','old',60);
  if (status) fetchImpl.mockResolvedValueOnce(denied(status));
  else fetchImpl.mockRejectedValueOnce(new TypeError('offline'));
  await expect(service.refresh('acme')).rejects.toMatchObject({status});
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(tokenStore.get('acme')).toBeFalsy();
  expect(mockRunner).not.toHaveBeenCalled();
});

it.each([{expiresIn:0},{accessToken:''},{tokenType:'Basic'}])('rejects malformed replacement %j', async patch => {
  const {service,fetchImpl} = fixture();
  fetchImpl.mockResolvedValueOnce(ok({...rotated,...patch}));
  await expect(service.refresh('acme',{restoring:true})).rejects.toMatchObject({code:'INVALID_AUTH_RESPONSE'});
  expect(tokenStore.get('acme')).toBeFalsy();
});

it.each(['logout','login'])('isolates simultaneous tenants and discards delayed rotation after %s', async change => {
  const {service,fetchImpl} = fixture();
  let finish;
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(ok({...rotated,accessToken:'other'}));
  tokenStore.set('acme','old',60);
  const pending = service.refresh('acme');
  await service.refresh('globex',{restoring:true});
  if (change === 'login') tokenStore.set('acme','new',60);
  else {
    service.cancelRefresh('acme');
    tokenStore.clear('acme');
  }
  finish(ok(rotated));
  await expect(pending).rejects.toBeDefined();
  expect(tokenStore.get('acme')).toBe(change === 'login' ? 'new' : null);
  expect(tokenStore.get('globex')).toBe('other');
});

it.each([true,false])('preserves the captured logout bearer and validates confirmation %s', async loggedOut => {
  const {service,fetchImpl} = fixture();
  tokenStore.set('acme','prior',60);
  fetchImpl.mockResolvedValueOnce(ok({loggedOut}));
  const pending = service.logout('acme');
  tokenStore.clear('acme');
  tokenStore.set('acme','new',60);
  if (loggedOut) await expect(pending).resolves.toEqual({loggedOut:true});
  else await expect(pending).rejects.toBeDefined();
  expect(fetchImpl.mock.calls[0][1]).toMatchObject({
    body:undefined,method:'POST',credentials:'include',headers:{Authorization:'Bearer prior'},
  });
  expect(tokenStore.get('acme')).toBe('new');
});
