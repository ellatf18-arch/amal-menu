# AMAL — Phase 5 Staging Integration & Deployment Readiness Runbook

This runbook defines the exact Neon PostgreSQL staging setup, Cloudflare Worker deployment & rollback procedure, HTTPS client API configuration, environment variable checklist, database backup/recovery workflow, and go/no-go gate before connecting live staging or production infrastructure. **No live production deployments, database migrations, or credential generation were executed against production resources.**

## 1. Authoritative Architecture Boundaries
- **Authoritative Business Database**: Neon PostgreSQL (migrations `0001_initial_amal_schema.sql` and `0002_payment_hardening_and_rls.sql`).
- **Central API & Payment Webhook Verifier**: TypeScript Cloudflare Worker (`/backend`), enforcing Firebase RS256 JWT verification, sliding-window rate limiting, strict CORS + API security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Content-Security-Policy`, `Cache-Control: no-store`), RBAC, duplicate-payment prevention, and isolated HMAC-SHA256 webhook adapters (`TELEBIRR`, `CBE_BIRR`, `CHAPA`).
- **Clients**:
  - **Android (`/app`)**: Firebase Auth + Credential Manager Google Sign-In, Retrofit (`AmalCentralBackendApi` enforcing HTTPS outside localhost), Room offline outbox (`AmalRoomDatabase`), and optional Google Maps (`MAPS_API_KEY` falls back cleanly to `JimmaVectorGridFallback`).
  - **Web (`/web`)**: Responsive 13-module SaaS console keeping Firebase ID tokens strictly in memory (`inMemoryFirebaseIdToken`), enforcing HTTPS outside localhost (`validateApiBaseUrl`), with zero `localStorage`, `sessionStorage`, or `.innerHTML`.

## 2. Neon Staging Branch Setup, Migrations & Backup / Recovery
1. Create an isolated Neon staging branch (`staging`) from `main` in the Neon console or CLI without mutating production data.
2. Take a baseline Neon branch snapshot / note the Point-In-Time Restore (PITR) timestamp prior to applying migrations.
3. Apply migrations strictly in order against the staging branch owner connection:
   - `backend/migrations/0001_initial_amal_schema.sql`
   - `backend/migrations/0002_payment_hardening_and_rls.sql`
4. Verify:
   - `SELECT version FROM amal_schema_migrations ORDER BY version;` returns `['0001', '0002']`.
   - `SELECT tablename, rowsecurity, relforcerowsecurity` confirms `FORCE ROW LEVEL SECURITY` on all 20 tenant-scoped tables.
   - `trg_amal_audit_logs_immutable` blocks `UPDATE` / `DELETE` on `amal_audit_logs`.
   - Runtime role `amal_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`) has least-privilege grants (`SELECT, INSERT` only on `amal_audit_logs`).
5. **Backup & Recovery Procedure**:
   - Neon retains automated WAL history (configurable per Neon plan; 24h+ on Free tier, up to 7–30 days on paid plans) enabling instant branch creation or Point-In-Time Restore (`neon branches restore`) before and after deployments.
   - Before any future schema migration, create a pre-migration Neon branch snapshot and verify logical `pg_dump --schema-only` + `pg_dump --data-only` recovery into a temporary verification branch.

## 3. Cloudflare Worker Staging Config & HTTPS API Setup
- Staging Worker config is defined in `backend/wrangler.toml` (`name = "amal-central-api"`, `main = "src/worker.ts"`, `nodejs_compat`).
- Deploy command (after setting secrets and verifying `npm --prefix backend run deploy:dry-run`):
  - `npx wrangler deploy` (or with `--env staging` when a dedicated staging Worker service is added).
- **HTTPS Client Configuration**:
  - **Web**: Set `window.__AMAL_CONFIG__ = { apiBaseUrl: "https://<staging-worker-domain>" }` on the HTTPS host matching `ALLOWED_ORIGINS`.
  - **Android**: Set `AMAL_API_BASE_URL=https://<staging-worker-domain>` in AI Studio Secrets / build environment (injected via `BuildConfig.AMAL_API_BASE_URL`). `MAPS_API_KEY` remains optional; leaving it empty or placeholder keeps the vector-grid fallback active with zero paid Maps SDK billing.

## 4. Environment Variable & Secrets Checklist (Never Commit Real Values)

| Variable | Target | Required? | Purpose & Notes |
|---|---|---|---|
| `DATABASE_URL` | Cloudflare Worker Secret | Required (Backend) | Pooled Neon staging connection string (`sslmode=require`, `amal_app` runtime role) |
| `FIREBASE_PROJECT_ID` | Cloudflare Worker Secret | Required (Backend) | Expected `aud` / `iss` (`gen-lang-client-0483539195`) |
| `ADMIN_BOOTSTRAP_EMAIL` | Cloudflare Worker Var | Required (Backend) | Bootstrap admin email (`eliastofik123@gmail.com`) |
| `ALLOWED_ORIGINS` | Cloudflare Worker Var | Required (Backend) | Explicit HTTPS Web origin allowlist (never `*`) |
| `INTERNAL_WORKER_SECRET` | Cloudflare Worker Secret | Optional / Recommended | HMAC-SHA256 service-to-service header signature secret |
| `TELEBIRR_WEBHOOK_SECRET` | Cloudflare Worker Secret | Required for Telebirr | HMAC-SHA256 webhook verification key (`/api/v1/payments/webhooks/telebirr`) |
| `CBE_BIRR_WEBHOOK_SECRET` | Cloudflare Worker Secret | Required for CBE Birr | HMAC-SHA256 webhook verification key (`/api/v1/payments/webhooks/cbe-birr`) |
| `CHAPA_WEBHOOK_SECRET` | Cloudflare Worker Secret | Required for Chapa | HMAC-SHA256 webhook verification key (`/api/v1/payments/webhooks/chapa`) |
| `RATE_LIMIT_MAX_REQUESTS` | Cloudflare Worker Var | Optional (default `120`) | Max requests per IP per window |
| `RATE_LIMIT_WINDOW_SECONDS` | Cloudflare Worker Var | Optional (default `60`) | Rate-limit sliding window seconds |
| `AMAL_API_BASE_URL` | Android Build / Web Config | Required for Central API | HTTPS URL of deployed Worker (`https://...`); empty activates Android Transitional Mode |
| `MAPS_API_KEY` | Android Build Secret | **Optional** | Google Maps SDK key; fallback renders `JimmaVectorGridFallback` when unset/placeholder |

## 5. Staging Deployment & Pre-Promotion Verification Checklist
- [ ] `npm --prefix backend run typecheck && npm --prefix backend run build && npm --prefix backend test` passes (API security + PGlite PostgreSQL RLS suites).
- [ ] `npm --prefix web run typecheck && npm --prefix web run build && npm --prefix web test` passes (`jsdom` + PGlite E2E suites).
- [ ] `npm --prefix backend audit --audit-level=moderate` and `npm --prefix web audit --audit-level=moderate` report 0 moderate/high/critical vulnerabilities.
- [ ] `gradle :app:testDebugUnitTest` and `compile_applet` pass cleanly.
- [ ] Zero real secrets (`DATABASE_URL`, `postgres://`, `INTERNAL_WORKER_SECRET`, webhook secrets, `AIza...`) exist in `web/dist/`, `BuildConfig.java`, or `app-debug.apk`.
- [ ] Staging `GET /api/v1/health` returns HTTP 200 `{ status: "ok", database: "connected" }` with security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Cache-Control: no-store`).
- [ ] Signed test webhooks verified on staging for Telebirr, CBE Birr, and Chapa (`PENDING_VERIFICATION` -> `VERIFIED`, `REJECTED` -> `UNPAID` retry, replay idempotency, and authorized `REFUNDED`).
- [ ] Two-business tenant isolation verified on live Neon staging branch under `amal_app` role.

## 6. Rollback Instructions
1. **Cloudflare Worker Rollback**:
   - Run `npx wrangler rollback` inside `/backend` (or select the previous deployment ID in Cloudflare Dashboard) to revert API routing immediately with zero schema downtime.
2. **Neon Database Rollback**:
   - Migrations `0001` and `0002` are additive and idempotent. To revert staging state cleanly, restore the Neon staging branch to the pre-deployment PITR timestamp (`neon branches restore`) or switch `DATABASE_URL` back to the pre-migration branch snapshot.
3. **Client Rollback**:
   - Web SPA: re-publish previous `/web/dist` static bundle. Android: point `AMAL_API_BASE_URL` back to previous versioned endpoint or rely on Room outbox queuing during maintenance.

