// Production bundle, intercepted locally. No requests reach a backend.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  const requests = [];
  page.on('pageerror', e => errors.push(e.message));
  const origin = 'http://acme.tenantos.local';
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      requests.push(url.pathname);
      if (url.pathname !== '/api/v1/tenant') return route.abort();
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' },
        json: { success:true, data:{ slug:'acme', name:'Synthetic workspace', status:'active' } },
      });
    }
    if (url.origin !== origin) return route.abort();
    const asset = url.pathname.startsWith('/assets/') ? url.pathname : '/index.html';
    return route.fulfill({ path: fileURLToPath(new URL('../dist' + asset, import.meta.url)) });
  });
  await page.goto(origin + '/billing');
  await page.locator('#login-email').waitFor();
  assert.equal(await page.locator('button[type=submit]').isDisabled(), true);
  assert.equal(await page.locator('#app-sidebar').count(), 0);
  assert.deepEqual(requests, ['/api/v1/tenant']);
  assert.deepEqual(errors, []);
  console.log('Synthetic tenant verified. Pending sign-in disabled. No protected or authentication HTTP calls.');
} finally {
  await browser.close();
}
