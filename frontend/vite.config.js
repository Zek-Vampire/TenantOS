import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base domain comes from VITE_APP_BASE_DOMAIN (default tenantos.local).
// Wildcard subdomain hosts must be allowed here so the dev server serves
// acme.tenantos.local and acme.localhost, and the backend origin-policy.js
// accepts the origin.
const baseDomain = (process.env.VITE_APP_BASE_DOMAIN || 'tenantos.local')
  .trim()
  .toLowerCase()
  .replace(/^\./, '');

const devApiTarget = process.env.VITE_DEV_API_TARGET || 'http://localhost:5000';
const hmrClientPort = Number(process.env.VITE_HMR_CLIENT_PORT) || undefined;

const RESERVED_SLUGS = new Set(['www', 'api', 'admin', 'app']);
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Finds the tenant slug for a proxied API request. This mirrors the browser
 * resolver: *.localhost host or X-Tenant-Slug hint from the API client.
 * The backend still validates the tenant; this only sets the Host header.
 */
function tenantSlugFromRequest(req) {
  const rawHost = String(req.headers.host || '')
    .trim()
    .toLowerCase();
  const hostname = rawHost.replace(/:\d+$/, '');

  let slug = null;
  if (hostname.endsWith('.localhost') && hostname !== 'localhost') {
    slug = hostname.slice(0, -'.localhost'.length);
  }
  if (!slug) {
    slug = String(req.headers['x-tenant-slug'] || '')
      .trim()
      .toLowerCase();
  }
  if (!slug || slug.includes('.') || !SLUG_PATTERN.test(slug) || RESERVED_SLUGS.has(slug)) {
    return null;
  }
  return slug;
}

/** Dev-only proxy: forwards /api to the local backend without a hosts edit. */
const devApiProxy = {
  '/api': {
    target: devApiTarget,
    changeOrigin: false,
    configure(proxy) {
      proxy.on('proxyReq', (proxyReq, req) => {
        const slug = tenantSlugFromRequest(req);
        if (slug) {
          // The backend resolves the tenant from Host. Give it the canonical
          // tenant hostname even when the browser uses acme.localhost.
          proxyReq.setHeader('host', `${slug}.${baseDomain}`);
        }
      });
    },
  },
};

const allowedHosts = [
  `.${baseDomain}`,
  '.localhost',
  'localhost',
  '127.0.0.1',
  '.agent37.app',
  '.freebuff.site',
];

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000,
    strictPort: false,
    allowedHosts,
    // Only use a fixed HMR client port when a tunnel/proxy needs it.
    ...(hmrClientPort ? { hmr: { clientPort: hmrClientPort } } : {}),
    proxy: devApiProxy,
  },
  preview: {
    host: true,
    port: 3000,
    allowedHosts,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.{js,jsx}'],
    env: {
      VITE_APP_BASE_DOMAIN: 'tenantos.local',
      VITE_USE_MOCKS: 'false',
    },
  },
});
