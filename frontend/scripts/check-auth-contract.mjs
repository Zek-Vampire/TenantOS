// Build only in memory. Intercept every URL, including API and navigation.
import assert from 'node:assert/strict';
import { build } from 'vite';
import { chromium } from 'playwright';

Object.assign(process.env, {
  VITE_ENABLE_LIVE_AUTH: 'true',
  VITE_USE_MOCKS: 'false',
  VITE_ENABLE_DEMO_TOOLS: 'false',
  VITE_API_BASE_URL: '/api/v1',
  VITE_APP_BASE_DOMAIN: 'tenantos.local',
});
const { output } = await build({build:{write:false},logLevel:'error'});
const assets = new Map(output.map(file => ['/' + file.fileName, file.code ?? file.source]));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.clock.install();
  const origin = 'https://acme.tenantos.local';
  const user = { id:'fixture', email:'test@example.test', role:'member' };
  const errors = [];
  const calls = [];
  const failures = new Map();
  let scenario = 'invalid';
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) {
      errors.push('Unexpected origin');
      return route.abort();
    }
    const path = url.pathname;
    if (!path.startsWith('/api/')) {
      const body = assets.get(path.startsWith('/assets/') ? path : '/index.html');
      const contentType = path.endsWith('.js') ? 'application/javascript'
        : path.endsWith('.css') ? 'text/css' : 'text/html';
      return body ? route.fulfill({body,contentType}) : route.abort();
    }
    calls.push(path);
    const ok = data => route.fulfill({json:{success:true,data}});
    const fail = (status, code, headers) => {
      // Only count known fixture routes and status codes. No request data or user identifiers.
      const operation = ['login', 'refresh', 'me', 'logout'].find(key => path === '/api/v1/auth/' + key);
      if (operation) {
        const key = operation + ' ' + status;
        failures.set(key, (failures.get(key) || 0) + 1);
      }
      return route.fulfill({
        status, headers, json:{success:false,error:{code,message:'private fixture detail'}},
      });
    };
    if (path === '/api/v1/tenant') return ok({slug:'acme', name:'Acme', status:'active'});
    if (path === '/api/v1/auth/refresh') {
      if (req.method() !== 'POST' || req.postData() !== '{}' || req.headers().authorization) errors.push('Invalid refresh');
      return fail(401,'UNAUTHORIZED');
    }
    if (path === '/api/v1/auth/logout') {
      if (req.method() !== 'POST' || req.postData() || req.headers().authorization !== 'Bearer contract-fixture') errors.push('Invalid logout');
      return ok({loggedOut:true});
    }
    if (path === '/api/v1/auth/login') {
      const body = req.postDataJSON();
      if (req.headers().authorization || req.method() !== 'POST' ||
          Object.keys(body).sort().join() !== 'email,password' || body.password !== '  fixture  ') {
        errors.push('Unexpected login request shape');
      }
      if (scenario === 'invalid') return fail(401,'AUTH_INVALID_CREDENTIALS');
      if (scenario === 'limited') return fail(429,'RATE_LIMITED',{'Retry-After':'8'});
      if (scenario === 'blocked') return fail(403,'TENANT_INACTIVE');
      if (scenario === 'unknown') return fail(404,'TENANT_NOT_FOUND');
      if (scenario === 'inactive') return fail(403,'AUTH_USER_INACTIVE');
      if (scenario === 'config') return fail(500,'AUTH_CONFIGURATION_ERROR');
      return ok({accessToken:'contract-fixture',tokenType:'Bearer',expiresIn:60,user});
    }
    if (path === '/api/v1/auth/me') {
      if (req.headers().authorization !== 'Bearer contract-fixture') errors.push('Wrong profile credential');
      if (scenario === 'expired') return fail(401,'UNAUTHORIZED');
      if (scenario === 'forbidden') return fail(403,'FORBIDDEN');
      return ok({...user, role:'reviewer'});
    }
    errors.push('Unexpected API path ' + path);
    return route.abort();
  });
  const submit = page.locator('button[type=submit]');
  async function enter() {
    await page.fill('#login-email', user.email);
    await page.fill('#login-password', '  fixture  ');
  }
  await page.goto(origin + '/dashboard');
  await enter();
  await page.evaluate(() => {
    const form = document.querySelector('.auth-form');
    form.requestSubmit();
    form.requestSubmit();
  });
  await page.getByText('Check your email and password.').waitFor();
  assert.deepEqual(calls, ['/api/v1/tenant','/api/v1/auth/refresh','/api/v1/auth/login']);
  for (const [key,message] of [['inactive','This account is unavailable.'],
    ['config','Sign-in is temporarily unavailable. Try again later.'],
    ['limited','Too many attempts. Please wait before trying again.']]) {
    scenario = key;
    await submit.click();
    await page.getByText(message).waitFor();
    assert.equal(await page.getByText('private fixture detail').count(), 0);
  }
  assert.ok(await submit.isDisabled());
  await page.clock.fastForward(9000);
  scenario = 'valid';
  await submit.click();
  const verify = page.getByRole('button',{name:'Verify profile'});
  await verify.waitFor();
  assert.equal(calls.includes('/api/v1/auth/me'), false);
  assert.equal(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]).includes('contract-fixture')), false);
  await verify.click();
  await page.getByText('Profile verified.').waitFor();
  await page.getByText(/test@example.test.*reviewer/).waitFor();
  scenario = 'forbidden';
  await verify.click();
  await page.getByText('Access to this workspace was denied.').waitFor();
  await page.clock.fastForward(61000);
  await page.getByText(/Your session expired/).waitFor();
  await enter();
  scenario = 'valid';
  await submit.click();
  await page.click('#app-sidebar [aria-label="Sign out"]');
  await enter();
  await submit.click();
  scenario = 'expired';
  await verify.click();
  await page.getByText(/Your session expired/).waitFor();
  for (const [name,title] of [['blocked','Workspace unavailable'],['unknown','Workspace not found']]) {
    scenario = name;
    await page.goto(origin + '/login');
    await enter();
    await submit.click();
    await page.getByText(title, {exact:true}).first().waitFor();
  }
  assert.deepEqual(errors, []);
  if (process.argv.includes('--diagnostics')) {
    const { writeFile } = await import('node:fs/promises');
    for (const key of ['login 401','login 429','me 401']) assert.ok(failures.has(key), key);
    const evidence = { release:output.find(asset => asset.isEntry)?.fileName, counts:Object.fromEntries(failures) };
    await writeFile(new URL('../../docs/TenantOS-Kit/evidence/application/auth-failures.json',import.meta.url),
      JSON.stringify(evidence,null,2));
  }
  console.log('Intercepted login, retry, profile, denial, expiry, logout, workspace errors passed');
} finally {
  await browser.close();
}
