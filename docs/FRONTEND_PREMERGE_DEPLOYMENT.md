# TenantOS Pre-Merge Deployment & nginx Readiness

Date: 2026-12-28
Gate: **U27** — **BLOCKED** (`nginx -t` and 14/14 local `nginx:alpine` checks **passed** with 0 findings; actual staging/production deployment, real CA TLS certs, live monitoring/alerting, and production rollback drill remain pending).

## 0. Verified Local Container Evidence (2026-12-28)

- **Image:** `nginx:alpine` (`nginx/1.31.11`)
- **Image ID:** `sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`
- **RepoDigest:** `nginx@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8`
- **Created:** `2026-12-09T21:18:33.198352844Z`
- **Evidence file:** [u27-nginx-local.json](TenantOS-Kit/evidence/application/u27-nginx-local.json)
- **`nginx -t`:** **PASS (`exit 0`)** — `syntax is ok` / `test is successful`
- **Live suite (14/14 PASS, 0 findings):** HTTP→HTTPS `301` redirect, ACME HTTP-01 challenge, TLS 1.2 & 1.3 handshake, SPA root & deep links on `acme` and `globex` (`/`, `/roles`, `/billing`, `/dashboard`, `/settings/branding`) with `no-cache, no-store, must-revalidate`, single immutable `Cache-Control` on hashed JS/CSS, `404` on missing asset, `403` dotfile denial (`/.env`, `/.git/config`), `/api/v1/health` & `/api/v1/health/ready` proxy, tenant `Host` preservation + `X-Forwarded-Proto`/`Real-IP`/`For`, spoofed `X-Forwarded-Host: evil.example` **stripped**, `Authorization`/`Cookie`/`Set-Cookie` passthrough, upstream `500` propagation + no token/cookie logged, local `v1 → v2 → reload → v1` rollback swap, upstream down `502` with security headers.
- **Cleanup:** Temporary containers and self-signed certificates removed (`Temp dir removed? True`, zero stray `tenantos-u27` containers).
- **Important note:** Local Docker verification does **not** prove production deployment readiness. Gate `U27` stays **blocked**.

## 1. Fixes Applied to `frontend/nginx.conf.example`

| Item | Previous | Updated |
|---|---|---|
| Syntax error on line 6 | `server {npm ` (invalid token + trailing space) | Clean `server {` |
| Transport security | Plain HTTP port 80 only | HTTP→HTTPS `301` redirect (with ACME challenge block) + TLS 1.2/1.3 port 443 server block (`http2 on;`, placeholder cert paths clearly commented) |
| Server banner | Default | `server_tokens off;` |
| Security headers | None | `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` with `always` (explicitly repeated in child blocks that define `add_header`) |
| `Host` forwarding | Sent both `Host` and `X-Forwarded-Host` | Forwards `Host $host` unchanged and explicitly strips spoofed client headers with `proxy_set_header X-Forwarded-Host "";` *(defect caught by live test and fixed)* |
| Upstream proxy | Basic `proxy_pass` | Adds HTTP/1.1, `Connection ""`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, and `30s` read/send timeouts |
| SPA entrypoint caching | Inherited | `location = /index.html` sets `Cache-Control: no-cache, no-store, must-revalidate` so deploys and rollbacks take effect immediately |
| Immutable assets | `/assets/` `expires 1y` + `Cache-Control: public, immutable` (duplicate headers) | Single `add_header Cache-Control "public, max-age=31536000, immutable" always;` (`expires 1y` removed) with security headers |
| Upstream `api` note | `proxy_pass http://api:5000;` without resolution note | Added note that `api` must resolve (Docker network / `/etc/hosts`) or be replaced before `nginx -t` |
| Dotfiles | Exposed if present | `location ~ /\. { deny all; access_log off; log_not_found off; }` |

> **Version note:** `http2 on;` requires nginx ≥ 1.25.1. On older nginx releases, replace `listen 443 ssl; http2 on;` with `listen 443 ssl http2;`.

## 2. Live Defect Caught & Fixed During Container Verification

- First live test sent a spoofed client header `X-Forwarded-Host: evil.example` to `https://acme.tenantos.local/api/v1/tenant` and confirmed nginx passed it through to the upstream (`receivedXForwardedHost: "evil.example"`).
- **Fix applied:** Added `proxy_set_header X-Forwarded-Host "";` inside `location /api/` in `frontend/nginx.conf.example`.
- Re-ran `nginx -t` (`exit 0`) and full 14-check suite (**14/14 PASS, 0 findings**).

*(Previous blocker note: Docker Desktop was started and `nginx:alpine` was verified locally; `C:\Program Files\Git\usr\bin\openssl.exe` generated the disposable self-signed wildcard cert for `tenantos.local` / `*.tenantos.local`.)*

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
