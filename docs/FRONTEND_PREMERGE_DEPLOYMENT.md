# TenantOS Pre-Merge Deployment & nginx Readiness

Date: 2026-12-28
Gate: **U27** — **BLOCKED** (example config corrected and hardened; `nginx -t`, live deploy, monitoring, and rollback evidence still pending).

## 1. Fixes Applied to `frontend/nginx.conf.example`

| Item | Previous | Updated |
|---|---|---|
| Syntax error on line 6 | `server {npm ` (invalid token + trailing space) | Clean `server {` |
| Transport security | Plain HTTP port 80 only | HTTP→HTTPS `301` redirect (with ACME challenge block) + TLS 1.2/1.3 port 443 server block (`http2 on;`, placeholder cert paths clearly commented) |
| Server banner | Default | `server_tokens off;` |
| Security headers | None | `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` with `always` (explicitly repeated in child blocks that define `add_header`) |
| `Host` forwarding | Sent both `Host` and `X-Forwarded-Host` | Forwards `Host $host` unchanged; removes misleading `X-Forwarded-Host` (backend derives tenant strictly from raw `Host` and ignores `X-Forwarded-Host`) |
| Upstream proxy | Basic `proxy_pass` | Adds HTTP/1.1, `Connection ""`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, and `30s` read/send timeouts |
| SPA entrypoint caching | Inherited | `location = /index.html` sets `Cache-Control: no-cache, no-store, must-revalidate` so deploys and rollbacks take effect immediately |
| Immutable assets | `/assets/` `expires 1y` + `Cache-Control: public, immutable` (duplicate headers) | Single `add_header Cache-Control "public, max-age=31536000, immutable" always;` (`expires 1y` removed) with security headers |
| Upstream `api` note | `proxy_pass http://api:5000;` without resolution note | Added note that `api` must resolve (Docker network / `/etc/hosts`) or be replaced before `nginx -t` |
| Dotfiles | Exposed if present | `location ~ /\. { deny all; access_log off; log_not_found off; }` |

> **Version note:** `http2 on;` requires nginx ≥ 1.25.1. On older nginx releases, replace `listen 443 ssl; http2 on;` with `listen 443 ssl http2;`.

## 2. Why `nginx -t` Was Not Executed Locally

- `nginx` binary: **not installed** on host.
- Docker Desktop **is installed** (`C:\Program Files\Docker\Docker\Docker Desktop.exe`), but the daemon is **not running** (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`).
- `C:\Program Files\Git\usr\bin\openssl.exe` is available for generating disposable test certificates once Docker Desktop is started.
- `git diff --check -- frontend/nginx.conf.example`: **PASS** (exit 0, no whitespace errors).

### Approval / User Step Needed for `nginx -t`
1. Launch **Docker Desktop** and wait until the Linux engine is running (or install nginx locally).
2. Run the self-contained validation command (uses disposable self-signed test certs and a throwaway `api` host alias so `nginx -t` tests the exact syntax, TLS directives, and upstream block without touching production):
   ```powershell
   & "C:\Program Files\Git\usr\bin\openssl.exe" req -x509 -nodes -newkey rsa:2048 -days 1 -subj "/CN=*.tenantos.local" -keyout "$env:TEMP\tenantos-test.key" -out "$env:TEMP\tenantos-test.crt"
   docker run --rm --add-host api:127.0.0.1 `
     -v "$env:TEMP\tenantos-test.crt:/etc/letsencrypt/live/tenantos.local/fullchain.pem:ro" `
     -v "$env:TEMP\tenantos-test.key:/etc/letsencrypt/live/tenantos.local/privkey.pem:ro" `
     -v "$PWD/nginx.conf.example:/etc/nginx/conf.d/default.conf:ro" `
     nginx:alpine nginx -t
   ```
   *(Local `nginx -t` validates syntax/directives only — it does not prove live production deployment readiness, monitoring, or rollback.)*

## 3. Reproducible Deployment Validation Recipe

Once nginx or Docker is available:

```bash
# 1. Validate nginx syntax using a disposable container (replace domain/certs for staging)
docker run --rm \
  -v "$(pwd)/frontend/nginx.conf.example:/etc/nginx/conf.d/default.conf:ro" \
  nginx:alpine nginx -t

# 2. Verify production build environment (no secrets in VITE_* variables)
cd frontend
VITE_APP_BASE_DOMAIN=tenantos.example \
VITE_API_BASE_URL=/api/v1 \
VITE_USE_MOCKS=false \
VITE_ENABLE_LIVE_AUTH=true \
VITE_ENABLE_DEMO_TOOLS=false \
npm run build
```

> Note: Replace the placeholder TLS certificate paths or mount temporary self-signed certs when running `nginx -t` in a container, since `nginx -t` verifies that `ssl_certificate` and `ssl_certificate_key` files exist.

## 4. Required Environment Variables

See `frontend/.env.example`:
- `VITE_APP_BASE_DOMAIN` — root domain (e.g. `tenantos.example`)
- `VITE_API_BASE_URL` — same-origin `/api/v1` (recommended behind nginx) or `https://{tenant}.<BASE_DOMAIN>/api/v1`
- `VITE_USE_MOCKS=false` — **must** be `false` in production
- `VITE_ENABLE_DEMO_TOOLS=false` — **must** be `false` in production (prevents stray mocks)
- `VITE_ENABLE_LIVE_AUTH=true` — opt-in only with HTTPS tenant API or trusted same-origin `/api/v1` proxy

## 5. Pre-Deployment Checklist & Rollback Plan

- **Secure cookie compatibility:** `tenantos_refresh` is `HttpOnly`, `Secure` (prod), `SameSite=Lax`, `Path=/api/v1/auth` — requires HTTPS termination and accurate `X-Forwarded-Proto`.
- **CORS & Origin compatibility:** Same-origin `/api/v1` proxy keeps browser requests aligned with exact `frontendOrigin`; backend still requires raw Origin equality and CSRF approval.
- **Health & readiness probes:** Verify `GET /api/v1/health` (200) and `GET /api/v1/health/ready` (200, `ready: true`) through the proxy on a real host.
- **Monitoring & logging:** Configure upstream 5xx alerts, TLS expiry monitoring, readiness probe uptime checks, and access-log redaction (never log `Authorization` or `Cookie`).
- **Rollback procedure:** Keep immutable versioned `dist/` artifacts. On failure, switch nginx root/symlink (or container tag) back to the previous known-good build, reload nginx (`nginx -s reload`), and smoke-test Acme and Globex sign-in, `/api/v1/health/ready`, and deep links (`/roles`, `/billing`).
