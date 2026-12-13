import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base domain comes from VITE_APP_BASE_DOMAIN (default tenantos.local).
// Wildcard subdomain hosts must be allowed here so the dev server serves
// acme.tenantos.local, and the backend origin-policy.js accepts the origin.
const baseDomain = process.env.VITE_APP_BASE_DOMAIN || 'tenantos.local';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000,
    strictPort: false,
    // Leading dot = wildcard subdomain match.
    allowedHosts: [`.${baseDomain}`, 'localhost', '127.0.0.1', '.agent37.app', '.freebuff.site'],
    hmr: {
      clientPort: 443,
    },
  },
  preview: {
    host: true,
    port: 3000,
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
