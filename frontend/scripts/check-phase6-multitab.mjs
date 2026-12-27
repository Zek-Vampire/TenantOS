// Real multi-tab browser check. Run only against a dedicated disposable local backend.
// No response interception is used on the test origins.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { connect } from 'node:net';

const env = process.env;
const slug = env.TENANTOS_TENANT || 'acme';
const email = env.TENANTOS_EMAIL;
const password = env.TENANTOS_PASSWORD;
const port = Number(env.TENANTOS_PORT);
const backend = Number(env.TENANTOS_BACKEND_PORT);
const validPort = (n) => Number.isInteger(n) && n >= 1024 && n <= 65535;
const engineName = (env.TENANTOS_BROWSER || 'chromium').toLowerCase();
const engine = { chromium, firefox, webkit }[engineName];
let browser, vite, stage = 'configuration';

async function run() {
  if (env.NODE_ENV === 'production' || env.TENANTOS_LOCAL_TEST !== 'disposable' || !engine ||
      !validPort(port) || !validPort(backend) || backend === port ||
      slug !== 'acme' || !password || !/^[\w.+-]+@example\.test$/.test(email || '')) {
    console.log('BLOCKED: require disposable loopback ports and synthetic example.test credentials');
    return 2;
  }
  stage = 'loopback backend';
  await new Promise((resolve, reject) => {
    const socket = connect(backend, '127.0.0.1');
    socket.setTimeout(3000, () => socket.destroy(new Error()));
    socket.once('error', reject);
    socket.once('connect', () => { socket.destroy(); resolve(); });
  });
  stage = 'local Vite and Chromium';
  Object.assign(env, {
    VITE_USE_MOCKS: 'false', VITE_ENABLE_DEMO_TOOLS: 'false', VITE_ENABLE_LIVE_AUTH: 'true',
    VITE_APP_BASE_DOMAIN: 'tenantos.local', VITE_API_BASE_URL: '/api/v1',
    VITE_DEV_API_TARGET: 'http://127.0.0.1:' + backend,
  });
  const root = fileURLToPath(new URL('../', import.meta.url));
  vite = await createServer({
    root, envFile: false,
    define: Object.fromEntries(['VITE_USE_MOCKS', 'VITE_ENABLE_DEMO_TOOLS', 'VITE_ENABLE_LIVE_AUTH',
      'VITE_APP_BASE_DOMAIN', 'VITE_API_BASE_URL'].map((key) => ['import.meta.env.' + key, JSON.stringify(env[key])])),
    logLevel: 'silent',
    server: { host: 'localhost', port, strictPort: true, hmr: false },
  });
  await vite.listen();
  browser = await engine.launch();
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const origin = (name) => 'http://' + name + '.localhost:' + port;
  const allowed = ['acme', 'globex', 'paused'].map(origin);
  await context.route('**/*', (route) => allowed.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const calls = [];
  context.on('response', (response) => {
    if (response.url().includes('/api/v1/')) {
      calls.push({
        method: response.request().method(),
        op: new URL(response.url()).pathname.split('/').pop(),
        status: response.status(),
        at: Date.now(),
      });
    }
  });
  const anonymous = (page) => page.locator('#login-email').waitFor();
  const verify = (page) => page.getByRole('button', { name: 'Verify profile' });
  const cookie = async () => (await context.cookies(origin(slug) + '/api/v1/auth/refresh'))
    .find((c) => c.name === 'tenantos_refresh');
  const signOut = (page) => page.click('#app-sidebar [aria-label="Sign out"]');
  const login = async (page) => {
    await anonymous(page);
    await page.fill('#login-email', email);
    await page.fill('#login-password', password);
    await page.click('button[type=submit]');
    await verify(page).waitFor();
  };
  const open = async (name = slug) => {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(origin(name) + '/dashboard');
    return page;
  };
  const waitResponse = (page, op, status = 200, timeout = 12000) =>
    page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/' + op) && r.status() === status, { timeout });
  const wake = (page, at) => page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
  });

  stage = 'login and second tab restore';
  const tabA = await open();
  await anonymous(tabA);
  await login(tabA);
  const firstCookie = await cookie();
  assert.ok(firstCookie?.httpOnly && firstCookie.path === '/api/v1/auth' && firstCookie.sameSite === 'Lax');
  const tabB = await open();
  await verify(tabB).waitFor();
  console.log('PASS second tab restored the session from the HttpOnly cookie');

  // Only synthetic credential-shaped values are checked for storage leakage.
  for (const page of [tabA, tabB]) {
    const stored = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    assert.ok(!/eyJ[A-Za-z0-9_-]{8,}|access-/.test(stored), 'credential-like value in web storage');
    assert.ok(!stored.includes('tenantos_refresh='), 'cookie value in web storage');
  }
  console.log('PASS no credential value in localStorage or sessionStorage');

  stage = 'concurrent expiry across two tabs';
  const future = new Date(Date.now() + 70000);
  await Promise.all([tabA.clock.setFixedTime(future), tabB.clock.setFixedTime(future)]);
  const beforeWake = calls.length;
  const refreshA = waitResponse(tabA, 'refresh', 200);
  const refreshB = waitResponse(tabB, 'refresh', 200);
  await Promise.all([wake(tabA), wake(tabB), refreshA, refreshB]);
  await Promise.all([verify(tabA).waitFor(), verify(tabB).waitFor()]);
  await Promise.all([
    tabA.getByText(new RegExp(email.replace('.', '\\.') + '.*member')).waitFor(),
    tabB.getByText(new RegExp(email.replace('.', '\\.') + '.*member')).waitFor(),
  ]);
  const wakeCalls = calls.slice(beforeWake);
  const refreshWins = wakeCalls.filter((c) => c.op === 'refresh' && c.status === 200);
  assert.ok(refreshWins.length >= 1, 'expected at least one real refresh after expiry');
  assert.equal(wakeCalls.filter((c) => c.op === 'refresh' && c.status === 401).length, 0,
    'losing rotation occurred');
  console.log('PASS concurrent expiry: both tabs refreshed and verified (refresh 200 count ' + refreshWins.length + ')');

  stage = 'logout propagation from the second tab';
  const messageProbe = await tabA.evaluate(() => {
    window.__phase6Messages = [];
    window.__phase6Channel = new BroadcastChannel('tenantos:auth');
    window.__phase6Channel.onmessage = (event) => window.__phase6Messages.push(event.data);
    return true;
  });
  assert.ok(messageProbe);
  const logoutResponse = waitResponse(tabB, 'logout', 200);
  await signOut(tabB);
  await logoutResponse;
  await tabB.getByText('Signed out on the server.').waitFor();
  let propagated = true;
  try {
    await anonymous(tabA);
  } catch {
    propagated = false;
  }
  const seen = await tabA.evaluate(() => window.__phase6Messages || []);
  for (const item of seen) {
    assert.deepEqual(Object.keys(item).sort(), ['at', 'sessionGeneration', 'tabId', 'tenantSlug', 'type']);
    assert.ok(!/eyJ|Bearer|refresh/i.test(JSON.stringify(item)), 'credential data in broadcast message');
  }
  console.log('PASS same-origin logout message carries no credential data (' + seen.length + ' message)');
  assert.equal(propagated, true, 'second tab logout did not sign out the first tab');

  stage = 'reload after logout';
  const reloadStart = calls.length;
  await tabA.reload();
  await anonymous(tabA);
  assert.equal(calls.slice(reloadStart).filter((c) => c.op === 'refresh' && c.status === 200).length, 0);
  assert.ok(!(await cookie()));
  console.log('PASS reload after logout stays anonymous without a successful refresh');

  stage = 'delayed logout does not clear a newer session';
  await login(tabA);
  await tabA.evaluate(() => {
    const channel = new BroadcastChannel('tenantos:auth');
    channel.postMessage({
      type: 'logout', tenantSlug: 'acme', sessionGeneration: 0,
      tabId: 'synthetic-delayed-tab', at: Date.now() - 60000,
    });
    channel.close();
  });
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(await verify(tabA).count(), 1, 'delayed old logout cleared a newer session');
  console.log('PASS delayed old logout message did not clear a newer session');

  stage = 'tab closure during coordination';
  const tabC = await open();
  await verify(tabC).waitFor();
  const lateFuture = new Date(Date.now() + 200000);
  await Promise.all([tabA.clock.setFixedTime(lateFuture), tabC.clock.setFixedTime(lateFuture)]);
  await tabB.close();
  const closeA = waitResponse(tabA, 'refresh', 200);
  const closeC = waitResponse(tabC, 'refresh', 200);
  await Promise.all([wake(tabA), wake(tabC), closeA, closeC]);
  await Promise.all([verify(tabA).waitFor(), verify(tabC).waitFor()]);
  console.log('PASS a closed tab does not block refresh in remaining tabs');

  stage = 'tenant switch';
  const switchStart = calls.length;
  const [switchResponse] = await Promise.all([
    tabA.waitForResponse((r) => r.url().includes('/api/v1/tenant') || r.url().endsWith('/api/v1/auth/refresh'), { timeout: 8000 })
      .catch(() => null),
    tabA.goto(origin('globex') + '/dashboard'),
  ]);
  await anonymous(tabA);
  assert.equal(await tabA.getByText(email).count(), 0, 'previous tenant user stayed visible');
  assert.ok(!calls.slice(switchStart).some((c) => c.op === 'refresh' && c.status === 200 && c.method === 'POST'));
  console.log('PASS workspace switch does not share the acme session');

  stage = 'fallback without Web Locks';
  const fallbackContext = await browser.newContext({ serviceWorkers: 'block' });
  await fallbackContext.addInitScript(() => {
    try { Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }); } catch { /* ignore */ }
  });
  await fallbackContext.route('**/*', (route) => allowed.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const fallback = await fallbackContext.newPage();
  fallback.setDefaultTimeout(12000);
  try {
    await fallback.goto(origin(slug) + '/dashboard');
    await anonymous(fallback);
    await login(fallback);
    await fallback.clock.setFixedTime(new Date(Date.now() + 70000));
    const fallbackRefresh = waitResponse(fallback, 'refresh', 200);
    await Promise.all([wake(fallback), fallbackRefresh]);
    const fallbackMe = waitResponse(fallback, 'me', 200);
    await verify(fallback).click();
    await fallbackMe;
    await verify(fallback).waitFor();
    console.log('PASS conservative single-tab refresh without Web Locks');
  } finally {
    await fallbackContext.close();
  }

  return 0;
}

try {
  process.exitCode = await run();
} catch (error) {
  const blocked = !browser;
  console.error(blocked ? 'BLOCKED' : 'FAIL', stage, '-', error?.message || 'check failed');
  process.exitCode = blocked ? 2 : 1;
} finally {
  try { await browser?.close(); } finally { await vite?.close(); }
}
