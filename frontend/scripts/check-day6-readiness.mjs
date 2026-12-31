import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

// Run against the mock preview build produced with VITE_USE_MOCKS=true VITE_ENABLE_DEMO_TOOLS=true.
const EVIDENCE_DIR = '../docs/TenantOS-Kit/evidence/upgrade/day6';
await mkdir(EVIDENCE_DIR, { recursive: true });

const server = await preview({
  preview: {
    host: 'localhost',
    port: 3214,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost'],
  },
});

async function signIn(page, slug, email, readySelector = '#app-sidebar') {
  await page.fill('#login-email', email);
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type=submit]');
  await page.locator(readySelector).first().waitFor({ state: 'visible' });
}

async function settleAnimations(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (typeof document.getAnimations === 'function') {
      const running = document.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished');
      await Promise.all(running.map((a) => a.finished.catch(() => {})));
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

const ROLE_CASES = [
  { key: 'admin', emailPrefix: 'admin', expected: ['Dashboard', 'Users', 'Roles', 'Branding', 'Billing'] },
  { key: 'manager', emailPrefix: 'manager', expected: ['Dashboard', 'Users', 'Roles', 'Branding'] },
  { key: 'viewer', emailPrefix: 'viewer', expected: ['Dashboard', 'Users', 'Roles'] },
];

const results = {
  capturedAt: new Date().toISOString(),
  engines: {},
  responsive: {},
};

try {
  for (const [engineName, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    let browser;
    try {
      browser = await launcher.launch();
      const engineResult = {};
      for (const slug of ['acme', 'globex']) {
        const tenantRoles = {};
        for (const roleCase of ROLE_CASES) {
          const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
          const page = await context.newPage();
          page.setDefaultTimeout(10000);
          await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
              !url.pathname.startsWith('/api/')
              ? route.continue()
              : route.abort();
          });
          const base = `http://${slug}.localhost:3214`;
          await page.goto(`${base}/dashboard`);
          await page.locator('#login-email').waitFor({ state: 'visible' });
          await signIn(page, slug, `${roleCase.emailPrefix}@${slug}.tenantos.local`);

          const labels = await page.locator('#app-sidebar .app-sidebar__link').evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute('aria-label'))
          );
          assert.deepEqual(labels, roleCase.expected, `${engineName}/${slug}/${roleCase.key}: sidebar mismatch`);

          if (!roleCase.expected.includes('Billing')) {
            await page.locator('#app-sidebar').getByRole('link', { name: 'Dashboard', exact: true }).waitFor({ state: 'visible' });
            await page.goto(`${base}/billing`);
            await page.getByRole('alert').waitFor({ state: 'visible' });
            assert.ok((await page.getByRole('alert').textContent()).includes('billing.read'));
          }

          if (engineName === 'chromium' && slug === 'acme') {
            await page.goto(`${base}/dashboard`);
            await settleAnimations(page);
            await page.locator('#app-sidebar').screenshot({ path: `${EVIDENCE_DIR}/01-sidebar-${roleCase.key}.png` });
          }

          tenantRoles[roleCase.key] = { links: labels, overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };
          assert.equal(tenantRoles[roleCase.key].overflow, 0);
          await context.close();
        }
        engineResult[slug] = tenantRoles;
      }
      results.engines[engineName] = { status: 'PASS', version: browser.version(), tenants: engineResult };
    } finally {
      await browser?.close();
    }
  }

  // Chromium evidence: mobile permission-filtered drawer + light/dark settled billing.
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
        !url.pathname.startsWith('/api/')
        ? route.continue()
        : route.abort();
    });
    await page.goto('http://acme.localhost:3214/dashboard');
    await signIn(page, 'acme', 'viewer@acme.tenantos.local', '.app-topbar');
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('#app-sidebar').waitFor({ state: 'visible' });
    await settleAnimations(page);
    await page.screenshot({ path: `${EVIDENCE_DIR}/02-mobile-nav-viewer.png` });
    await context.close();

    const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const deskPage = await desk.newPage();
    await deskPage.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
        !url.pathname.startsWith('/api/')
        ? route.continue()
        : route.abort();
    });
    await deskPage.goto('http://acme.localhost:3214/billing');
    await signIn(deskPage, 'acme', 'admin@acme.tenantos.local');
    await deskPage.locator('.usage-card').waitFor({ state: 'visible' });
    // Reveal every section deterministically before light and dark full-page captures.
    await deskPage.evaluate(async () => {
      const step = Math.max(300, Math.floor(window.innerHeight * 0.7));
      for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const nodes = Array.from(document.querySelectorAll('[data-scroll-reveal]'));
      const anims = nodes
        .flatMap((node) => (typeof node.getAnimations === 'function' ? node.getAnimations() : []))
        .filter((a) => a.playState !== 'finished');
      await Promise.all(anims.map((a) => a.finished.catch(() => {})));
      window.scrollTo(0, 0);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await settleAnimations(deskPage);
    await deskPage.screenshot({ path: `${EVIDENCE_DIR}/03-billing-light.png`, fullPage: true });

    await deskPage.evaluate(() => window.scrollTo(0, 0));
    await deskPage.getByRole('button', { name: /Switch to .* theme/ }).click();
    await deskPage.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await settleAnimations(deskPage);
    await deskPage.evaluate(async () => {
      window.scrollTo(0, 0);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const darkHidden = await deskPage.evaluate(() =>
      Array.from(document.querySelectorAll('[data-scroll-reveal]')).filter((el) => Number(getComputedStyle(el).opacity) < 0.99).length
    );
    assert.equal(darkHidden, 0, `Expected all billing sections revealed in dark capture, found ${darkHidden} still hidden`);
    await deskPage.screenshot({ path: `${EVIDENCE_DIR}/04-billing-dark.png`, fullPage: true });

    for (const width of [320, 375, 768, 1024, 1280, 1440]) {
      await deskPage.setViewportSize({ width, height: 900 });
      await deskPage.waitForTimeout(80);
      const overflow = await deskPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      results.responsive[width] = overflow;
      assert.equal(overflow, 0, `Overflow at ${width}px: ${overflow}`);
    }
    await desk.close();
  } finally {
    await browser?.close();
  }

  await writeFile(`${EVIDENCE_DIR}/day6-verification.json`, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await server.httpServer.close();
}
