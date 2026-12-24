import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright';

// Run against the mock build produced by ui:screenshots.
const server = await preview({ preview: {
  host: 'localhost', port: 3000, strictPort: true, allowedHosts: ['.localhost', 'localhost'],
} });
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  const visible = selector => page.locator(selector).first().waitFor({ state: 'visible' });
  const signIn = async email => {
    await page.fill('#login-email', email);
    await page.fill('#login-password', 'demo-password');
    await page.click('button[type=submit]');
    await visible('#app-sidebar');
  };
  await page.goto('http://localhost:3000/');
  await visible('.launcher__item');
  await page.goto('http://unknown.localhost:3000/');
  await page.getByText('Workspace not found', {exact:true}).first().waitFor();
  console.log('Launcher and invalid workspace passed');
  for (const slug of ['acme', 'globex']) {
    await page.goto('http://localhost:3000/?tenant=' + slug);
    await visible('#login-email');
    assert.equal(new URL(page.url()).search, '?tenant=' + slug);
    await signIn('viewer@' + slug + '.tenantos.local');
    await page.waitForURL('http://localhost:3000/dashboard?tenant=' + slug);
    await page.click('#app-sidebar [aria-label="Sign out"]');
    await visible('#login-email');
    const origin = 'http://' + slug + '.localhost:3000';
    await page.goto(origin + '/');
    await visible('#login-email');
    await page.goto(origin + '/users');
    await visible('#login-email');
    await signIn('admin@' + slug + '.tenantos.local');
    await page.waitForURL(origin + '/users');
    await page.reload();
    await visible('#app-sidebar');
    assert.equal(await page.locator('main').count(), 1);
    await page.keyboard.press('Tab');
    await visible('.skip-content:focus');
    await page.keyboard.press('Enter');
    await visible('main:focus');
    const invite = page.getByRole('button', { name: 'Invite user' });
    await invite.click();
    await visible('#invite-email:focus');
    await page.fill('#invite-email', 'bad-address');
    await page.click('.modal button[type=submit]');
    await visible('#invite-email-error');
    await visible('#invite-email:focus');
    await page.fill('#invite-email', 'corrected@example.test');
    await page.locator('#invite-email-error').waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement.textContent.includes('Invite user'));
    await invite.click();
    await page.fill('#invite-email', 'qa@example.test');
    await page.click('.modal button[type=submit]');
    await page.getByText('qa@example.test', {exact:true}).waitFor();
    await page.fill('[aria-label="Search users"]', 'missing@example.test');
    await page.getByText('No users match these filters').waitFor();
    await page.getByText('Show all members').click();
    await visible('[aria-label="Search users"]:focus');
    await page.selectOption('[aria-label="Filter by status"]', 'invited');
    await page.getByText('qa@example.test', {exact:true}).waitFor();
    await page.goto(origin + '/dashboard');
    await page.locator('.chart-wrap').press('ArrowRight');
    await page.getByText(/requests$/).first().waitFor({state:'attached'});
    assert.ok((await page.locator('.chart-wrap .sr-only').textContent()).includes('requests'));
    await page.locator('.usage-data summary').press('Enter');
    await visible('.usage-data td');
    assert.equal(await page.locator('.usage-data tbody tr').count(), await page.locator('.chart circle').count());
    await page.goto(origin + '/roles');
    await page.getByRole('button', { name: 'Create custom role' }).click();
    await page.fill('#role-name', 'QA reviewer');
    const permission = page.locator('.permission-group input').first();
    await permission.check();
    const review = page.locator('.role-changes summary');
    await review.press('Enter');
    const grants = await page.locator('.role-changes li').allInnerTexts();
    assert.equal(grants.length, 4);
    assert.ok(grants.every(label => label.startsWith('Grant Users')));
    await permission.uncheck();
    assert.equal(await review.count(), 0);
    await permission.check();
    await page.getByRole('button', { name: 'Create role', exact:true }).click();
    await page.getByText('Edit role: QA reviewer').waitFor();
    await page.goto(origin + '/settings');
    await page.fill('#brand-name', 'Draft ' + slug);
    await page.getByText('Reset draft').click();
    assert.notEqual(await page.inputValue('#brand-name'), 'Draft ' + slug);
    await page.fill('#brand-name', 'QA ' + slug);
    await page.getByRole('button', {name: 'Save branding'}).click();
    await page.getByText(/Branding saved at/).waitFor();
    const toggle = page.getByRole('switch').first();
    const before = await toggle.isChecked();
    await toggle.focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(old => document.querySelector('[role=switch]')?.checked === !old, before);
    await page.reload();
    assert.equal(await page.inputValue('#brand-name'), 'QA ' + slug);
    assert.equal(await toggle.isChecked(), !before);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: /Switch to .* theme/ }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    for (let cycle = 0; cycle < 2; cycle++) {
      await page.click('[aria-label="Open navigation"]');
      await visible('#app-sidebar :focus');
      assert.ok(await page.locator('.app-main').evaluate(el => el.inert));
      assert.equal(await page.locator('#app-sidebar').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
      await page.keyboard.press('Shift+Tab');
      await visible('#app-sidebar :focus');
      await page.keyboard.press('Escape');
      await visible('[aria-label="Open navigation"]:focus');
      assert.notEqual(await page.evaluate(() => document.body.style.overflow), 'hidden');
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.selectOption('[aria-label="View as demo user"]', 'viewer@' + slug + '.tenantos.local');
    await page.waitForFunction(() => !document.querySelector('#app-sidebar a[href*="billing"]'));
    await page.goto(origin + '/billing');
    await page.getByText('You do not have access to this page').waitFor();
    await page.click('#app-sidebar [aria-label="Sign out"]');
    await visible('#login-email');
    await page.goto(origin + '/dashboard');
    await visible('#login-email');
    assert.equal(await page.locator('#app-sidebar').count(), 0);
    await page.goBack();
    await visible('#login-email');
    assert.equal(await page.locator('#app-sidebar').count(), 0);
    console.log(slug, 'query, host, membership, roles, chart, settings, theme, navigation, denial and history passed');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.httpServer.close();
}
