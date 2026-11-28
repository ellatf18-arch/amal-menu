# Security Summary

**Reviewed Files**: 54 across `/backend`, `/web`, `/app`, and `/backend/migrations`
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Client-Controlled Payment Settlement | `app/src/main/java/com/example/ui/screens/RoleDashboardScreen.kt`, `OperationsScreen.kt`, `GrowthFinanceAdminScreen.kt` | 274, 311, 337, 470, 681, 433 | Client UI buttons passed `PaymentStatus.RECORDED` directly on order completion or cashier reconciliation actions. | High | Fixed | Removed client `RECORDED` status transitions; checkout & reconciliation buttons submit `PENDING_VERIFICATION` while server-side HMAC-SHA256 provider webhooks settle `VERIFIED` / `RECORDED`. |
| Duplicate Active Payment per Order | `backend/src/db/neonAdapter.ts`, `backend/src/db/memoryStore.ts` | 1504–1520, 1012–1031 | `recordPayment` rejected `RECORDED`/`REFUNDED` orders but allowed multiple `PENDING_VERIFICATION` payment rows for the same `orderId` using different `txReference` values. | High | Fixed | Rejected new submissions when an order is `PENDING_VERIFICATION`/`RECORDED`/`REFUNDED` or has an existing active/settled payment row (`409 CONFLICT`), allowing retry only after provider `REJECTED` resets order to `UNPAID`. |
| Offline Reconciliation Payment Status Override | `backend/src/db/neonAdapter.ts`, `backend/src/db/memoryStore.ts` | 641–643, 460 | Offline reconciliation allowed platform admins to ingest `paymentStatus: "RECORDED"` orders without a verified payment webhook. | Medium | Fixed | Capped offline reconciled orders strictly to `UNPAID` or `PENDING_VERIFICATION` so payment settlement always requires cryptographic webhook verification. |
| PostgreSQL Policy Scope for Audit & Invites | `backend/migrations/0002_payment_hardening_and_rls.sql`, `backend/src/db/neonAdapter.ts` | 334–382, 232, 1581 | Under `FORCE ROW LEVEL SECURITY` with non-owner `amal_app`, staff invite acceptance failed `WITH CHECK` when changing status to `ACCEPTED`, and non-owner customer/staff writes could not insert audit events. | High | Fixed | Scoped `amal_employee_invitations` `WITH CHECK` to owner, admin, or accepting user (`accepted_by_user_id`), and split `amal_audit_logs` policies into strict tenant/admin `SELECT` and scoped `INSERT`. |
| Android Marketplace Contract Drift | `app/src/main/java/com/example/core/network/AmalBackendContract.kt` | 263–270 | `MarketplaceListingDto` expected a non-null top-level `businessId` instead of `product.businessId` + `address`, and lacked branch/employee/subscription endpoints. | Medium | Fixed | Aligned `MarketplaceListingDto` and `AmalCentralBackendApi` methods/DTOs with `/backend/src/routes/v1.ts` and verified Moshi parsing against exact backend JSON. |
| API Security Headers | `backend/src/middleware/cors.ts` | 11–22 | Worker responses set `X-Content-Type-Options: nosniff` and explicit origin matching, but lacked frame/referrer/HSTS/CSP API hardening headers. | Low | Fixed | Added `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Strict-Transport-Security`, `Content-Security-Policy: default-src 'none'`, and `Permissions-Policy`. |
| PostgreSQL Type Inference in Payment & Stock SQL | `backend/src/db/neonAdapter.ts` | 1311, 1433, 1680–1701 | Reused parameter `$2` across `VARCHAR`/`INTEGER` assignment and literal comparison caused PostgreSQL `42P08` errors during webhook settlement and inventory updates. | Medium | Fixed | Added explicit `$2::bigint` casts on stock updates and separated boolean `$5::boolean` / `$3::boolean` parameters in `verifyPaymentWebhook`. |
| Web Client XSS & Token Storage Surface | `web/src/ui/workspaceViews.ts`, `web/src/ui/charts.ts`, `web/src/main.ts` | 1–703 | Browser UI needed interactive CRUD, analytics charts, and notifications without introducing `.innerHTML` sinks or persistent `localStorage` token exposure. | Medium | Fixed | Built all DOM nodes with `document.createElement` / `createElementNS`, kept tokens exclusively in memory, and added automated source-wide regex guards. |
| Optional Maps Key Placeholder Handling | `app/src/main/java/com/example/ui/components/JimmaMapPanel.kt` | 74–87, 236–331 | Missing or `YOUR_*` placeholder values in `MAPS_API_KEY` needed deterministic fallback and adaptive pin layout without fixed pixel assumptions. | Low | Fixed | Added `isMapsKeyConfigured(...)` guard and converted `JimmaVectorGridFallback` to `BoxWithConstraints` responsive layout. |
| Migration Compatibility (`pgcrypto`) | `backend/migrations/0001_initial_amal_schema.sql` | 7 | `CREATE EXTENSION IF NOT EXISTS pgcrypto` failed in restricted PostgreSQL / WASM runtimes where extension loading is disabled. | Low | Fixed | Removed `pgcrypto` dependency since `gen_random_uuid()` is native to PostgreSQL 13+ core. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Payment Webhook Integrity | `backend/src/payments/providers.ts`, `backend/src/db/neonAdapter.ts` | Isolated Telebirr, CBE Birr, and Chapa adapters verify HMAC-SHA256 signatures, enforce a 300s timestamp window against replay, verify amount/currency equality, and record `(provider, event_id)` in `amal_webhook_events` for idempotency. |
| Tenant Data Isolation | `backend/migrations/0002_payment_hardening_and_rls.sql` | `FORCE ROW LEVEL SECURITY` enabled on all 20 tenant-owned tables with non-owner `amal_app` (`NOSUPERUSER NOBYPASSRLS`) and transaction-local `set_config` context. |
| Authentication & Privilege Guards | `backend/src/auth/firebaseJwt.ts`, `backend/src/security/rbac.ts` | Verifies RS256 Firebase JWT signatures, audience/issuer, expiration, and `min_token_iat` session revocation; prevents self-assignment of `PLATFORM_ADMIN` / `PLATFORM_SUPER_ADMIN`. |
| Append-Only Audit Ledger | `backend/migrations/0002_payment_hardening_and_rls.sql` | Database trigger `trg_amal_audit_logs_immutable` blocks `UPDATE` and `DELETE` on `amal_audit_logs`, and `amal_app` lacks `UPDATE`/`DELETE` grants. |
| Secrets Hygiene | `app/build.gradle.kts`, `web/dist`, `.env.example` | Verified zero `DATABASE_URL`, `postgres://`, or payment webhook secrets appear in compiled Android APK dex/manifest or built Web artifacts. |

## PoC Verification

### Forged Client Payment Settlement & Tampered Webhook Replay

#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Side Payment Status Spoofing & Webhook Tampering |
| Impact | High |
| Affected File | `backend/src/routes/v1.ts:542`, `backend/src/payments/providers.ts`, `backend/src/db/neonAdapter.ts:1529`, `app/src/main/java/com/example/ui/screens/GrowthFinanceAdminScreen.kt:431` |
| Test Scenario | Customer sends `POST /api/v1/payments` with `{ verificationStatus: "VERIFIED" }`, forged webhook signature, expired timestamp (`-600s`), or manipulated `amountEtb: 1` against a `300 ETB` order. |

#### How It Was Fixed
The API explicitly rejects `VERIFIED` or `RECORDED` status fields on client payment submissions (`403 CLIENT_PAYMENT_VERIFICATION_FORBIDDEN`) and always inserts new payments as `PENDING_VERIFICATION`. Android finance and operations screens no longer emit `PaymentStatus.RECORDED` from client buttons. Only signed provider webhooks with fresh timestamps and matching `amountEtb` transition payments to `VERIFIED` and orders to `RECORDED`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged payload `{ verificationStatus: "VERIFIED" }` hits `POST /api/v1/payments` in `backend/src/routes/v1.ts:544-555`. | Rejected with HTTP `403` before DB access. |
| 2 | Valid payment submission enters `NeonDataStore.recordPayment` (`backend/src/db/neonAdapter.ts:1530-1557`). | Persisted strictly as `PENDING_VERIFICATION`. |
| 3 | Forged or stale (`-600s`) webhook enters `verifyProviderWebhook` (`backend/src/payments/providers.ts`). | Rejected with HTTP `401` (`INVALID_WEBHOOK_SIGNATURE` / `STALE_WEBHOOK_TIMESTAMP`). |
| 4 | Signed webhook with tampered `amountEtb: 1` reaches `NeonDataStore.verifyPaymentWebhook` (`backend/src/db/neonAdapter.ts:1643-1660`). | Rejected with HTTP `400` and logged to `amal_audit_logs`. |
| 5 | Valid signed webhook executes once and repeats (`eventId` collision in `amal_webhook_events`). | First call settles `VERIFIED` (`idempotentReplay: false`); repeat returns `idempotentReplay: true`. |

#### Conclusion
**Fix Verified** - Neither Android/Web clients nor forged/replayed webhooks can mark an unpaid order as verified without a valid cryptographic provider signature and matching transaction amount.

### Cross-Tenant Data Access & Privilege Escalation Under Non-Owner PostgreSQL RLS

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant Read/Write & Unauthorized Role Escalation |
| Impact | High |
| Affected File | `backend/migrations/0002_payment_hardening_and_rls.sql:94-382`, `backend/src/security/rbac.ts`, `backend/src/db/neonAdapter.ts:116-137` |
| Test Scenario | Tenant B requests Tenant A resources via API or direct SQL under `amal_app`; unprivileged user requests `PLATFORM_ADMIN` role or calls admin approval/user suspension endpoints; suspended user attempts API access with a previously valid JWT. |

#### How It Was Fixed
All pooled database transactions run under the non-owner, `NOBYPASSRLS` role `amal_app` with `FORCE ROW LEVEL SECURITY` enabled on every tenant table and transaction-local `set_config` context cleared on commit/rollback. Role claims validate against `ADMIN_BOOTSTRAP_EMAIL` and `min_token_iat` session revocation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin submits `requestedRole: "PLATFORM_ADMIN"` to `POST /api/v1/auth/session`. | `resolveSafeRequestedRole` downgrades/blocks privilege claim (`403` / non-admin role enforced). |
| 2 | Tenant B queries Tenant A orders/payments via API or raw `SELECT` on the same pooled connection. | `withTransaction` scopes `app.current_user_id`; `FORCE ROW LEVEL SECURITY` returns `0` cross-tenant rows (`404`/`403` via API). |
| 3 | Platform Admin suspends and revokes a user; user retries with existing JWT (`iat < min_token_iat`). | Rejected with HTTP `401 TOKEN_REVOKED` / `403 ACCOUNT_SUSPENDED`. |

#### Conclusion
**Fix Verified** - Cross-tenant isolation holds at both application RBAC and non-owner PostgreSQL RLS layers, and revoked sessions are blocked immediately.
