import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const EVIDENCE_DIR = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'upgrade', 'day6');
await mkdir(EVIDENCE_DIR, { recursive: true });

// Controlled contract-fixture harness served exclusively in-memory via Vite middleware.
// Does NOT modify frontend/src or production dist/.
const FIXTURE_HTML = `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Day 6 Contract Fixture Harness</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/@day6-fixture-entry.jsx"></script>
</body>
</html>`;

const FIXTURE_ENTRY = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/styles/variables.css';
import '/src/styles/global.css';
import '/src/styles/premium.css';
import BillingHistory from '/src/features/billing/components/BillingHistory.jsx';
import UsageMetrics from '/src/features/billing/components/UsageMetrics.jsx';
import { formatBillingInterval, getSubscriptionStatusMeta, normalizeInvoicePageEnvelope } from '/src/features/billing/billingContract.js';
import { cleanSubscription, cleanUsage } from '/src/features/billing/metrics.js';
import { formatCurrency, formatDate } from '/src/utils/format.js';

const params = new URLSearchParams(location.search);
const view = params.get('view') || 'sub';
const theme = params.get('theme') || 'light';
document.documentElement.dataset.theme = theme;

const Banner = () => (
  <div className="notice" style={{ marginBottom: 16 }}>
    <strong>CONTROLLED CONTRACT FIXTURE</strong> — M2 service projection test state (not live backend data).
  </div>
);

const m2Sub = cleanSubscription({
  planName: 'API Metered',
  status: 'active',
  interval: 'month',
  intervalCount: 3,
  currency: 'USD',
  priceCents: 250,
  metered: true,
  cancelAtPeriodEnd: true,
  renewsOn: null,
  periodStart: '2026-12-01T00:00:00.000Z',
  periodEnd: '2027-03-01T00:00:00.000Z',
  paymentMethod: null,
});

const usageFor = (syncStatus) => cleanUsage({
  metric: 'api_requests',
  periodStart: '2026-12-01T00:00:00.000Z',
  periodEnd: '2027-01-01T00:00:00.000Z',
  usedRequests: syncStatus === 'pending' ? 0 : 4200,
  daily: syncStatus === 'pending' ? [] : [
    { date: '2026-12-01', requests: 1200 },
    { date: '2026-12-02', requests: 3000 },
  ],
  endpoints: syncStatus === 'pending' ? [] : [
    { method: 'GET', path: '/api/v1/users', requests: 2900 },
    { method: 'POST', path: '/api/v1/roles', requests: 1300 },
  ],
  syncStatus,
  lastSyncedAt: syncStatus === 'synced' ? '2026-12-30T12:00:00.000Z' : null,
});

const invoicePage = normalizeInvoicePageEnvelope({
  success: true,
  data: {
    invoices: [
      { id: 'in_101', status: 'open', created: '2026-12-15T10:00:00.000Z', amountDue: 14900, amountPaid: 0, currency: 'USD' },
      { id: 'in_102', status: 'paid', created: '2026-11-15T10:00:00.000Z', amountDue: 0, amountPaid: 14900, currency: 'USD' },
      { id: 'in_103', status: 'paid', created: '2026-10-15T10:00:00.000Z', amountDue: -500, amountPaid: 0, currency: 'USD' },
    ],
    hasMore: true,
  },
});

function SubscriptionFixture() {
  const statusMeta = getSubscriptionStatusMeta(m2Sub.status);
  return (
    <section className="card subscription-card">
      <div className="card__head">
        <div>
          <h3 className="card__title">Subscription</h3>
          <p className="card__subtitle">M2 projection fixture · metered &amp; scheduled cancellation</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className="badge badge--pending">Scheduled cancellation</span>
          <span className={\`badge \${statusMeta.badge}\`}><span className="badge__dot" />{statusMeta.label}</span>
        </div>
      </div>
      <p className="muted" role="status" style={{ marginBottom: 12 }}>
        This subscription remains active until the end of the current period ({formatDate(m2Sub.periodEnd)}), when cancellation is scheduled.
      </p>
      <div className="subscription-hero">
        <div>
          <div className="eyebrow">Metered plan</div>
          <div className="plan__name">{m2Sub.planName}</div>
          <div className="subscription-price">
            {formatCurrency(m2Sub.priceCents, m2Sub.currency)} <span>per unit · {formatBillingInterval(m2Sub.interval, m2Sub.intervalCount)}</span>
          </div>
        </div>
        <div className="subscription-renewal">
          <span className="subscription-renewal__label">Cancels at period end</span>
          <strong className="subscription-renewal__date">{formatDate(m2Sub.periodEnd)}</strong>
        </div>
      </div>
      <div className="info-grid">
        <div className="info-tile"><span className="info-tile__label">Seats</span><span className="info-tile__value">Unavailable</span></div>
        <div className="info-tile"><span className="info-tile__label">Billing cycle</span><span className="info-tile__value">{formatBillingInterval(m2Sub.interval, m2Sub.intervalCount)}</span></div>
        <div className="info-tile"><span className="info-tile__label">Payment method</span><span className="info-tile__value">Unavailable</span></div>
      </div>
    </section>
  );
}

let content = <SubscriptionFixture />;
if (view === 'sync-pending') content = <UsageMetrics usage={usageFor('pending')} />;
if (view === 'sync-retrying') content = <UsageMetrics usage={usageFor('retrying')} />;
if (view === 'sync-failed') content = <UsageMetrics usage={usageFor('failed')} />;
if (view === 'sync-synced') content = <UsageMetrics usage={usageFor('synced')} />;
if (view === 'invoices') content = <BillingHistory invoices={invoicePage.invoices} hasMore={invoicePage.hasMore} status="ready" />;

createRoot(document.getElementById('root')).render(
  <main style={{ maxWidth: 1080, margin: '0 auto', padding: 24 }}>
    <Banner />
    {content}
  </main>
);
`;

const VIRTUAL_ID = path.join(frontendRoot, '__day6_fixture_entry__.jsx').replace(/\\/g, '/');

const fixturePlugin = {
  name: 'day6-fixture-harness',
  resolveId(id) {
    if (id === '/@day6-fixture-entry.jsx') return VIRTUAL_ID;
    return null;
  },
  load(id) {
    if (id.replace(/\\/g, '/') === VIRTUAL_ID) return FIXTURE_ENTRY;
    return null;
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/__day6_fixture__')) {
        server.transformIndexHtml(req.url, FIXTURE_HTML).then((html) => {
          res.setHeader('Content-Type', 'text/html');
          res.end(html);
        }).catch(next);
        return;
      }
      next();
    });
  },
};

const viteServer = await createServer({
  root: frontendRoot,
  configFile: path.join(frontendRoot, 'vite.config.js'),
  plugins: [fixturePlugin],
  server: { host: 'localhost', port: 3219, strictPort: true },
  logLevel: 'error',
});

let browser;
try {
  await viteServer.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1120, height: 820 } });
  const captures = [
    ['sub', '05-fixture-sub-scheduled-cancel-metered.png'],
    ['sync-pending', '06-fixture-sync-pending.png'],
    ['sync-retrying', '07-fixture-sync-retrying.png'],
    ['sync-failed', '08-fixture-sync-failed.png'],
    ['sync-synced', '09-fixture-sync-synced.png'],
    ['invoices', '10-fixture-invoices-m2-hasmore.png'],
  ];
  for (const [view, file] of captures) {
    await page.goto(`http://localhost:3219/__day6_fixture__?view=${view}&theme=light`, { waitUntil: 'networkidle' });
    await page.locator('main .notice').waitFor({ state: 'visible', timeout: 8000 });
    await page.evaluate(async () => {
      await document.fonts?.ready;
      const anims = document.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished');
      await Promise.all(anims.map((a) => a.finished.catch(() => {})));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, file), fullPage: true });
    console.log(`Captured ${file}`);
  }
} finally {
  await browser?.close();
  await viteServer.close();
}
