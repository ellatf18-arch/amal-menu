# AMAL Enterprise Architecture Reconciliation & Integration Plan

## 1. Environment & Repository Audit (Verified On-Disk Facts)

| Component | Verified Status in Workspace | Findings & Constraints |
|---|---|---|
| **Android App (`com.aistudio.amal.jmqxkt`)** | **Present & Verified** | Jetpack Compose + Material 3 app with 20 account roles, 9 business verticals, Room SQLite offline cache (`AmalRoomDatabase`), ZXing QR generator, Google Maps Compose, and EN/AM/OM + ETB/USD/EUR support. |
| **Firebase Project (`gen-lang-client-0483539195`)** | **Present & Provisioned** | Named Firestore enterprise DB (`ai-studio-android-amal-04645293-ffe3-4c19-9df6-71adf1777d99`), Google Sign-In (`CredentialManager`), App Check, and Firebase AI Logic (`Firebase.ai`) active; `firestore.rules` tested (6/6) and deployed. |
| **AMAL GitHub Repository** | **Unavailable in Container** | `.git` is absent and no GitHub remote, web app (`Next.js`/`TypeScript`), or backend source tree is mounted in `/app/applet`. |
| **Neon PostgreSQL Database** | **Unavailable in Container** | No `DATABASE_URL`, `PG*`, `NEON_*` env variables or SQL migrations are present. Android APKs must **never** hold direct PostgreSQL credentials or connect directly to Neon. |
| **AMAL Central Backend API** | **Unavailable in Container** | No deployed backend endpoint (`AMAL_API_BASE_URL` unset) or server route tree exists in this container. |

---

## 2. Target Authoritative Architecture (Zero Competing Identities or Databases)

```
┌───────────────────────────┐      ┌──────────────────────────────────┐
│  Android App (Kotlin)     │      │  Responsive Web App (Next.js)    │
│  - CredentialManager      │      │  - Google Sign-In / Firebase Auth│
│  - Firebase AI Logic      │      └────────────────┬─────────────────┘
│  - Room Offline Cache     │                       │
└─────────────┬─────────────┘                       │
              │ HTTPS + Bearer <Firebase ID Token>  │
              └───────────────────┬─────────────────┘
                                  ▼
                 ┌────────────────────────────────────┐
                 │  AMAL Central Backend API          │
                 │  - Verifies Firebase ID JWT        │
                 │  - Resolves tenant_id & role       │
                 │  - Enforces Idempotency-Key        │
                 │  - Sets PostgreSQL RLS context     │
                 └────────────────┬───────────────────┘
                                  ▼
                 ┌────────────────────────────────────┐
                 │  Neon PostgreSQL (Authoritative)   │
                 │  - Row-Level Security (RLS)        │
                 │  - Multi-tenant business ledger    │
                 │  - Immutable audit_logs            │
                 └────────────────────────────────────┘
```

### Role Division (No Duplication)
- **Neon PostgreSQL (via Central Backend API)**: Sole authoritative system of record for tenants, businesses, branches, catalog items, inventory stock, orders, bookings, Telebirr/CBE Birr settlements, employees, support tickets, subscriptions, and audit logs.
- **Firebase Auth + App Check + Firebase AI Logic**: Single unified mobile identity provider (`firebase_uid` + verified email) issuing signed JWTs (`getIdToken()`) verified by the Central Backend API, plus mobile App Check attestation and Gemini inference (`Firebase.ai`).
- **Cloud Firestore (Transitional / Mobile Staging Quarantine)**: Used while `AMAL_API_BASE_URL` is unconfigured (`FIREBASE_TRANSITIONAL` mode). Once the Central Backend handshake passes (`/api/v1/health` + `/api/v1/auth/session`), `DataAuthorityMode` switches to `CENTRAL_BACKEND_AUTHORITATIVE`, halting competing Firestore business writes.
- **Room SQLite**: Device-local relational read/offline cache strictly keyed by `ownerId` with `ForeignKey.CASCADE` and unique `(ownerId, sku)`.

---

## 3. Staged Integration Plan

### Stage 1 — Unified Identity & HTTP Transport Contract (Implemented in Android)
- Added `AmalAuthTokenProvider` to exchange the active Google/Firebase session for a short-lived Firebase ID JWT (`Authorization: Bearer <token>`).
- Implemented `AmalCentralBackendApi` (Retrofit + Moshi + OkHttp) with strict HTTPS enforcement, `Idempotency-Key` support, `/api/v1/health`, `/api/v1/auth/session`, `/api/v1/tenants/{tenantId}/reconcile`, and `/api/v1/businesses` / `/api/v1/orders` endpoints.

### Stage 2 — Canonical Relational Schema & Pre-Migration Quarantine (Implemented)
- Added `/docs/neon_schema_reconciliation.sql` defining the exact Neon PostgreSQL tables, foreign keys, `(owner_id, sku)` uniqueness, `firebase_uid` unique mapping, `sync_idempotency_keys`, and RLS policies.
- Added `ArchitectureReconciliationRepository` in Android to validate referential integrity, detect SKU collisions, compute deterministic idempotency keys (`android:<uid>:<type>:<id>`), and export a secret-free Neon reconciliation JSON bundle.

### Stage 3 — Backend Integration (Pending External Repo & Endpoint)
- Mount or configure the AMAL GitHub backend repository:
  1. Add Firebase Admin JWT verification middleware mapping `decodedToken.uid` -> `users.firebase_uid`.
  2. Apply `/docs/neon_schema_reconciliation.sql` on a **non-production Neon branch** first.
  3. Implement `GET /api/v1/health`, `POST /api/v1/auth/session`, and `POST /api/v1/tenants/{tenantId}/reconcile` (reading `sync_idempotency_keys`).
  4. Build Android with `-PAMAL_API_BASE_URL=https://<your-backend-domain>/` and run the in-app **Live Backend Handshake** in the *Sync & Architecture* tab.

### Stage 4 — Cutover & Firestore Business-Write Freeze
- Once `/api/v1/tenants/{tenantId}/reconcile` confirms idempotent ingestion into Neon, switch Android `DataAuthorityMode` to `CENTRAL_BACKEND_AUTHORITATIVE` so all mutations hit Neon via the Central Backend API exclusively, leaving Firebase for Auth, App Check, FCM notifications, and AI Logic.
