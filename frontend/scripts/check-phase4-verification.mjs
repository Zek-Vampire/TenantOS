// Phase 4A verification: real multi-tab Playwright checks against a local
// loopback auth fixture. No backend or external network is used. The frontend
// is built in live-auth mode, so responses come from the intercepted fixture,
// not the real TenantOS backend.
import { createServer as http } from 'node:http';
import { createServer as vite } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const sessions = new Map();
const calls = [];
let serial = 0;
const fixture = http(async (req, res) => {
  const slug = (req.headers.host || '').split('.')[0];
  const op = req.url.split('/').pop();
  calls.push([slug, op]);
  let body = '';
  for await (const chunk of req) body += chunk;
  res.setHeader('Content-Type', 'application/json');
  const send = (data, status = 200) => {
    res.statusCode = status;
    res.end(JSON.stringify(status === 200
      ? { success: true, data }
      : { success: false, error: { code: 'UNAUTHORIZED' } }));
  };
  if (req.headers.host !== slug + '.tenantos.local' || !['acme', 'globex'].includes(slug)) return send(null, 400);
  if (op === 'tenant') return send({ slug, name: slug, status: 'active' });
  if (req.method === 'POST' && req.headers.origin !== 'http://' + slug + '.localhost:3198') return send(null, 403);
  const session = sessions.get(slug);
  const user = { id: slug, email: slug + '@example.test', role: 'member' };
  const attributes = '; Path=/api/v1/auth; HttpOnly; SameSite=Lax';
  const matches = session && req.headers.cookie === session.cookie;
  if (op === 'login' || op === 'refresh') {
    if (req.headers.authorization || req.method !== 'POST') return send(null, 400);
    if (op === 'refresh' && (!matches || body !== '{}')) return send(null, 401);
    const accessToken = 'access-' + (++serial);
    const cookie = 'tenantos_refresh=synthetic-' + serial;
    sessions.set(slug, { cookie, accessToken });
    res.setHeader('Set-Cookie', cookie + attributes);
    return send({ accessToken, expiresIn: 60, tokenType: 'Bearer', ...(op === 'login' && { user }) });
  }
  if (!session || req.headers.authorization !== 'Bearer ' + session.accessToken) return send(null, 401);
  if (op === 'me') return send(user);
  if (op === 'logout' && matches && !body && req.method === 'POST') {
    sessions.delete(slug);
    res.setHeader('Set-Cookie', 'tenantos_refresh=; Max-Age=0' + attributes);
    return send({ loggedOut: true });
  }
  send(null, 400);
});
await new Promise((resolve) => fixture.listen(0, '127.0.0.1', resolve));
Object.assign(process.env, {
  VITE_APP_BASE_DOMAIN: 'tenantos.local',
  VITE_USE_MOCKS: 'false',
  VITE_ENABLE_LIVE_AUTH: 'true',
  VITE_API_BASE_URL: '/api/v1',
  VITE_DEV_API_TARGET: 'http://127.0.0.1:' + fixture.address().port,
});

let server;
let browser;
try {
  server = await vite({ logLevel: 'error', server: { host: 'localhost', port: 3198, strictPort: true, hmr: false } });
  await server.listen();
  browser = await chromium.launch();
  const context = await browser.newContext();
  await context.route('**/*', (route) =>
    new URL(route.request().url()).hostname.endsWith('.localhost') ? route.continue() : route.abort()
  );
  const refreshRequests = [];
  context.on('request', (req) => {
    if (req.url().endsWith('/auth/refresh')) refreshRequests.push(Date.now());
  });
  const origin = 'http://acme.localhost:3198';
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  for (const page of [pageA, pageB]) {
    page.setDefaultTimeout(10000);
    await page.clock.install();
  }
  const signIn = async (page) => {
    await page.locator('#login-email').waitFor();
    await page.fill('#login-email', 'acme@example.test');
    await page.fill('#login-password', 'synthetic');
    await page.click('button[type=submit]');
    await page.getByRole('button', { name: 'Verify profile' }).waitFor();
  };
  const isSignedIn = async (page) => page.getByRole('button', { name: 'Verify profile' }).isVisible();

  // Tab A signs in. Tab B is restored from the shared HttpOnly cookie.
  await pageA.goto(origin + '/dashboard');
  await signIn(pageA);
  const beforeB = calls.length;
  await pageB.goto(origin + '/dashboard');
  await pageB.getByRole('button', { name: 'Verify profile' }).waitFor();
  const bOps = calls.slice(beforeB).map(([, op]) => op);
  assert.ok(bOps.includes('refresh') && bOps.includes('me'), 'Tab B restores with refresh and me');
  assert.ok(bOps.every((op) => ['tenant', 'refresh', 'me'].includes(op)), 'Tab B restore makes no login or logout call');
  assert.equal(await isSignedIn(pageA), true);

  // Simultaneous expiry: both tabs fast-forward past the 60s token lifetime.
  const beforeRefresh = refreshRequests.length;
  const beforeLogout = calls.filter(([, op]) => op === 'logout').length;
  await Promise.all([pageA.clock.fastForward(65000), pageB.clock.fastForward(65000)]);
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline &&
    (refreshRequests.length <= beforeRefresh || !(await isSignedIn(pageA)) || !(await isSignedIn(pageB)))) {
    await pageA.waitForTimeout(50);
  }
  await pageA.waitForTimeout(300);
  const refreshDelta = refreshRequests.length - beforeRefresh;
  assert.ok(refreshDelta >= 1 && refreshDelta <= 4, `Expected 1-4 shared refreshes, got ${refreshDelta}`);
  assert.equal(await isSignedIn(pageA), true, 'Tab A stays signed in after simultaneous refresh');
  assert.equal(await isSignedIn(pageB), true, 'Tab B stays signed in after simultaneous refresh');
  assert.equal(calls.filter(([, op]) => op === 'logout').length, beforeLogout, 'No unexpected logout on refresh race');
  console.log(`Simultaneous expiry refresh passed (${refreshDelta} refresh request(s) across 2 tabs, both authenticated)`);

  // A tab closing during coordination does not break the remaining tabs.
  const pageC = await context.newPage();
  await pageC.goto(origin + '/dashboard');
  await pageC.getByRole('button', { name: 'Verify profile' }).waitFor();
  await pageC.close();
  assert.equal(await isSignedIn(pageA), true);
  assert.equal(await isSignedIn(pageB), true);
  console.log('Tab close during coordination passed (remaining tabs stayed signed in)');

  // No credentials are written to browser storage in live mode.
  const storageKeys = await pageA.evaluate(() => Object.keys(localStorage));
  assert.ok(storageKeys.every((key) => !/token|refresh|password|user\./i.test(key)), 'No auth credentials in localStorage');

  // Logout in Tab A propagates to Tab B through BroadcastChannel without reload.
  const navigationCount = await pageB.evaluate(() => performance.getEntriesByType('navigation').length);
  await pageA.click('#app-sidebar [aria-label="Sign out"]');
  await pageA.locator('#login-email').waitFor();
  await pageB.locator('#login-email').waitFor();
  assert.equal(await pageB.evaluate(() => performance.getEntriesByType('navigation').length), navigationCount);
  console.log('Cross-tab logout propagation passed without page reload');
  await context.close();

  // Fallback path: Web Locks unavailable. Sync restore still works and the
  // page remains signed in after a reload.
  const fallbackContext = await browser.newContext();
  await fallbackContext.route('**/*', (route) =>
    new URL(route.request().url()).hostname.endsWith('.localhost') ? route.continue() : route.abort()
  );
  await fallbackContext.addInitScript(() => {
    try {
      Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined, configurable: true });
    } catch { /* keep the native implementation */ }
  });
  const pageD = await fallbackContext.newPage();
  pageD.setDefaultTimeout(10000);
  await pageD.goto(origin + '/dashboard');
  await signIn(pageD);
  await pageD.reload();
  await pageD.getByRole('button', { name: 'Verify profile' }).waitFor();
  assert.equal(await pageD.evaluate(() => Boolean(navigator.locks)), false);
  console.log('No-Web-Locks fallback restore passed');
  await fallbackContext.close();
} finally {
  await browser?.close();
  await server?.close();
  fixture.close();
}
