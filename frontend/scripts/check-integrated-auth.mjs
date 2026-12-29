// Run only against a dedicated local test deployment. No response interception.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { connect } from 'node:net';

const env = process.env;
const slug = env.TENANTOS_TENANT || 'acme';
const email = env.TENANTOS_EMAIL;
const password = env.TENANTOS_PASSWORD;
const port = Number(env.TENANTOS_PORT);
const backend = Number(env.TENANTOS_BACKEND_PORT);
const validPort = n => Number.isInteger(n) && n >= 1024 && n <= 65535;
let browser, vite, stage = 'configuration';

function check(ok) {
  if (!ok) throw new Error('check failed');
}
async function run() {
  if (env.NODE_ENV === 'production' || env.TENANTOS_LOCAL_TEST !== 'disposable' ||
      !validPort(port) || !validPort(backend) || backend === port ||
      !['acme','globex'].includes(slug) || !password || !/^[\w.+-]+@example\.test$/.test(email || '')) {
    console.log('BLOCKED: require disposable loopback ports and synthetic example.test credentials');
    return 2;
  }
  stage = 'loopback backend';
  await new Promise((resolve,reject) => {
    const socket = connect(backend,'127.0.0.1');
    socket.setTimeout(3000, () => socket.destroy(new Error()));
    socket.once('error',reject);
    socket.once('connect', () => { socket.destroy(); resolve(); });
  });
  stage = 'local Vite and Chromium';
  Object.assign(env, {
    VITE_USE_MOCKS:'false', VITE_ENABLE_DEMO_TOOLS:'false', VITE_ENABLE_LIVE_AUTH:'true',
    VITE_APP_BASE_DOMAIN:'tenantos.local', VITE_API_BASE_URL:'/api/v1',
    VITE_DEV_API_TARGET:'http://127.0.0.1:' + backend,
  });
  const root = fileURLToPath(new URL('../',import.meta.url));
  vite = await createServer({root,envFile:false,
    define:Object.fromEntries(['VITE_USE_MOCKS','VITE_ENABLE_DEMO_TOOLS','VITE_ENABLE_LIVE_AUTH',
      'VITE_APP_BASE_DOMAIN','VITE_API_BASE_URL'].map(key => ['import.meta.env.'+key,JSON.stringify(env[key])])),
    logLevel:'silent',
    server:{host:'localhost',port,strictPort:true,hmr:false}});
  await vite.listen();
  browser = await chromium.launch();
  const context = await browser.newContext({serviceWorkers:'block'});
  const origin = name => 'http://' + name + '.localhost:' + port;
  const allowed = ['acme','globex','paused'].map(origin);
  await context.route('**/*',route => allowed.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const page = await context.newPage();
  // A frozen page clock simulates a sleeping tab while real server time advances.
  if (env.TENANTOS_SLEEP_TEST === '1') await page.clock.setFixedTime(new Date());
  page.setDefaultTimeout(10000);
  const calls = [];
  const matches = (r,op) => r.url() === origin(slug) + '/api/v1/' + op;
  page.on('response',r => {
    if (r.url().includes('/api/v1/')) {
      const op = new URL(r.url()).pathname.split('/').pop();
      calls.push(op);
      console.log('HTTP',r.request().method(),op,r.status());
    }
  });
  const visit = name => page.goto(origin(name) + '/dashboard');
  const response = (op,timeout = 10000) => page.waitForResponse(r => matches(r,op),{timeout});
  const verify = page.getByRole('button',{name:'Verify profile'});
  const anonymous = () => page.locator('#login-email').waitFor();
  const cookie = async () => (await context.cookies(origin(slug) + '/api/v1/auth/refresh'))
    .find(c => c.name === 'tenantos_refresh');
  const role = slug === 'acme' ? 'member' : 'editor';
  async function profile(r) {
    check(r.ok());
    const {data} = await r.json();
    check(Object.keys(data).sort().join() === 'email,id,role' && data.email === email && data.role === role);
    await page.getByText(email + ' · ' + role).waitFor();
    check(await page.locator('a[href="/roles"]').count() === 0);
  }
  stage = 'tenant';
  const [tenant] = await Promise.all([page.waitForResponse(r=>matches(r,'tenant') && r.status()===200),visit(slug)]);
  const identity = (await tenant.json()).data;
  check(identity.slug === slug && identity.status === 'active');
  await anonymous();
  console.log('PASS tenant',slug);
  stage = 'login';
  await page.fill('#login-email',email);
  await page.fill('#login-password',password);
  const [login] = await Promise.all([response('auth/login'),page.click('button[type=submit]')]);
  check(login.status() === 200);
  const initialToken = (await login.json()).data.accessToken;
  await verify.waitFor();
  const first = await cookie();
  check(first?.httpOnly && first.path === '/api/v1/auth' && first.sameSite === 'Lax' && first.domain === slug+'.localhost');
  console.log('PASS login and cookie attributes');
  stage = 'profile';
  const [me] = await Promise.all([response('auth/me'),verify.click()]);
  await profile(me);
  console.log('PASS profile and role');
  stage = 'reload';
  const before = calls.length;
  const [refresh,current] = await Promise.all([response('auth/refresh'),response('auth/me'),page.reload()]);
  check(refresh.status() === 200 && calls.slice(before).filter(op=>op==='refresh').length === 1);
  check((await refresh.json()).data.accessToken !== initialToken);
  const second = await cookie();
  check(second?.httpOnly && first.value !== second.value);
  await profile(current);
  console.log('PASS reload and rotation');
  stage = 'expiry';
  check((await refresh.json()).data.expiresIn === 60);
  const expiryStart = calls.length;
  if (env.TENANTOS_SLEEP_TEST === '1') {
    await new Promise(resolve => setTimeout(resolve,62000));
    const [expired,rotated,retried] = await Promise.all([
      page.waitForResponse(r=>matches(r,'auth/me') && r.status()===401),
      response('auth/refresh'),
      page.waitForResponse(r=>matches(r,'auth/me') && r.status()===200),
      verify.click(),
    ]);
    check(expired.status() === 401 && rotated.status() === 200);
    await profile(retried);
    check(calls.slice(expiryStart).join() === 'me,refresh,me');
    console.log('PASS server expiry and bounded retry');
  } else {
    const renewal = await response('auth/refresh',75000);
    check(renewal.status() === 200);
    await profile((await Promise.all([response('auth/me'),verify.click()]))[0]);
    check(calls.slice(expiryStart).filter(op => op === 'refresh').length === 1);
    console.log('PASS real one-minute renewal');
  }
  stage = 'coordinated renewal';
  // Simulate a browser waking past its deadline. Multiple listeners run in
  // one task before the real server can finish rotating the session.
  const concurrentStart = calls.length;
  await page.clock.setFixedTime(new Date(Date.now() + 70000));
  const [shared] = await Promise.all([response('auth/refresh'),page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
  })]);
  check(shared.status() === 200);
  await profile((await Promise.all([response('auth/me'),verify.click()]))[0]);
  check(calls.slice(concurrentStart).join() === 'refresh,me');
  console.log('PASS concurrent wake events shared one real refresh');
  stage = 'workspace switch';
  const sibling = slug === 'acme' ? 'globex' : 'acme';
  const [denial] = await Promise.all([
    page.waitForResponse(r=>r.url() === origin(sibling)+'/api/v1/auth/refresh'),visit(sibling),
  ]);
  check([401,403].includes(denial.status()));
  await anonymous();
  check(await page.getByText(email,{exact:false}).count() === 0);
  await visit(slug);
  await verify.waitFor();
  console.log('PASS workspace isolation');
  stage = 'logout';
  const [out] = await Promise.all([response('auth/logout'),page.click('#app-sidebar [aria-label="Sign out"]')]);
  check(out.status() === 200 && (await out.json()).data.loggedOut === true);
  await page.getByText('Signed out on the server.').waitFor();
  check(!(await cookie()));
  const count = calls.length;
  await page.reload();
  await anonymous();
  check(!calls.slice(count).includes('refresh') && await verify.count() === 0);
  console.log('PASS logout, clearance and reload');
  stage = 'suspended workspace';
  await visit('paused');
  await page.getByText('Workspace unavailable').first().waitFor();
  console.log('PASS suspended workspace');
  if (env.TENANTOS_INACTIVE_EMAIL) {
    stage = 'inactive membership';
    check(/^[\w.+-]+@example\.test$/.test(env.TENANTOS_INACTIVE_EMAIL));
    await visit(slug);
    await anonymous();
    await page.fill('#login-email',env.TENANTOS_INACTIVE_EMAIL);
    await page.fill('#login-password',password);
    const [denied] = await Promise.all([response('auth/login'),page.click('button[type=submit]')]);
    check(denied.status() === 401 && !(await cookie()));
    await page.getByText('Check your email and password.').waitFor();
    console.log('PASS inactive membership denied');
  }
  return 0;
}

try {
  process.exitCode = await run();
} catch {
  const blocked = !browser;
  console.error(blocked ? 'BLOCKED' : 'FAIL',stage);
  process.exitCode = blocked ? 2 : 1;
} finally {
  try { await browser?.close(); } finally { await vite?.close(); }
}
