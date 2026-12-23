'use strict';

// Dedicated disposable MongoDB only. Both Vite clients use one backend process.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { resolve } = require('node:path');
const test = require('node:test');

test('Acme and Globex share one API with distinct browser origins', async t => {
  const uri = process.env.TENANTOS_TEST_MONGODB_URI;
  assert.equal(uri, 'mongodb://127.0.0.1:27018');
  const key = () => randomBytes(32).toString('base64url');
  const prefix = 'browser_it_' + randomBytes(8).toString('hex');
  const email = 'member@example.test';
  const password = key();
  const frontend = resolve(process.env.TENANTOS_FRONTEND || '../frontend');
  Object.assign(process.env, {
    NODE_ENV: 'development', CLIENT_URL: 'http://tenantos.local:5173',
    ROOT_DOMAIN: 'tenantos.local', PORT: '5000', MONGO_URI: uri, MONGO_DB_NAME: prefix,
    AUTH_JWT_SECRET: key(), AUTH_REFRESH_TOKEN_PEPPER: key(), AUTH_ACCESS_TOKEN_TTL: '1m',
    RATE_LIMIT_AUTH_MAX: '100', RATE_LIMIT_GLOBAL_MAX: '500',
  });
  assert.equal(require('node:fs').existsSync(resolve(__dirname, '../.env')), false, 'Run from an isolated backend without .env');
  const app = require('../src/app');
  const listen = app.listen.bind(app);
  t.mock.method(app, 'listen', () => listen(0, '127.0.0.1'));
  const db = require('../src/database-bindings');
  const lifecycle = require('../src/start').start({ development: true });
  const connections = [];
  t.after(async () => {
    try {
      for (const connection of connections) {
        assert.ok([prefix, prefix + '_acme', prefix + '_globex'].includes(connection.name));
        await connection.dropDatabase();
      }
    } finally {
      await lifecycle.shutdown();
    }
  });
  assert.equal((await lifecycle.getInitialization()).ready, true);
  const master = db.getMasterConnection();
  assert.equal(master.name, prefix);
  connections.push(master);
  const { Tenant, Identity } = master.models;
  const passwordHash = await require('../src/modules/auth/password').createPasswordService().hash(password);
  const { id: userId } = await db.createIdentityRepository({ Identity }).create({ email, name: 'Fixture', passwordHash });
  const container = require('../src/runtime/app-runtime').appRuntime.getTenantContainer();
  const sessions = {};
  await Tenant.create({ slug: 'paused', name: 'Paused', status: 'suspended' });
  for (const slug of ['acme', 'globex']) {
    await Tenant.create({ slug, name: slug, status: 'active', frontendOrigin: 'http://' + slug + '.localhost:5187',
      _internal: { database: prefix + '_' + slug } });
    const { tenant, tenantDb: { Membership, Session } } = await container.resolveTenantDatabase(slug);
    connections.push(Session.db);
    sessions[slug] = Session;
    const tenantId = tenant.id;
    await db.createMembershipRepository({ tenantId, Membership }).create({
      tenantId, userId, role: slug === 'acme' ? 'member' : 'editor',
    });
  }
  for (const slug of Object.keys(sessions)) {
    const child = spawn(process.execPath, ['scripts/check-integrated-auth.mjs'], {
      cwd: frontend, stdio: 'inherit', env: {
        PATH: process.env.PATH, HOME: process.env.HOME, TENANTOS_LOCAL_TEST: 'disposable',
        TENANTOS_EMAIL: email, TENANTOS_PASSWORD: password, TENANTOS_TENANT: slug,
        TENANTOS_PORT: '5187', TENANTOS_BACKEND_PORT: String(lifecycle.getServer().address().port),
        TENANTOS_SLEEP_TEST: slug === 'globex' ? '1' : '0',
      },
    });
    assert.equal((await once(child, 'exit'))[0], 0);
    assert.equal(await sessions[slug].countDocuments({ revokedAt: { $type: 'date' } }), 1);
  }
});
