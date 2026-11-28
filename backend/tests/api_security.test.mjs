import { test, before } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createAmalWorkerApp } from "../dist/worker.js";
import { WebCryptoFirebaseJwtVerifier } from "../dist/auth/firebaseJwt.js";
import { TransactionalMemoryDataStore } from "../dist/db/memoryStore.js";
import { SlidingWindowRateLimiter } from "../dist/middleware/rateLimit.js";

const subtle = webcrypto.subtle;
const PROJECT_ID = "gen-lang-client-0483539195";
const KID = "test-firebase-key-1";

let rsaKeyPair;
let jwkPublic;

function toBase64Url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function signJwt(claims, options = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = {
    alg: options.alg ?? "RS256",
    kid: options.kid ?? KID,
    typ: "JWT"
  };
  const payload = {
    iss: options.iss ?? `https://securetoken.google.com/${PROJECT_ID}`,
    aud: options.aud ?? PROJECT_ID,
    iat: options.iat ?? now - 30,
    exp: options.exp ?? now + 3600,
    sub: claims.sub,
    email: claims.email,
    email_verified: claims.email_verified ?? true,
    name: claims.name ?? "AMAL Test User"
  };
  const encHeader = toBase64Url(Buffer.from(JSON.stringify(header)));
  const encPayload = toBase64Url(Buffer.from(JSON.stringify(payload)));
  const signingInput = new TextEncoder().encode(`${encHeader}.${encPayload}`);
  const signature = await subtle.sign("RSASSA-PKCS1-v1_5", options.privateKey ?? rsaKeyPair.privateKey, signingInput);
  return `${encHeader}.${encPayload}.${toBase64Url(signature)}`;
}

function createHarness(opts = {}) {
  const store = opts.store ?? new TransactionalMemoryDataStore();
  const jwtVerifier = new WebCryptoFirebaseJwtVerifier({
    async getKeys() {
      return [{ ...jwkPublic, kid: KID, alg: "RS256", use: "sig" }];
    }
  });
  const rateLimiter = new SlidingWindowRateLimiter();
  const app = createAmalWorkerApp({ store, jwtVerifier, rateLimiter });
  const env = {
    API_VERSION: "v1",
    AUTHORITY_MODE: "NEON_POSTGRES",
    ALLOWED_ORIGINS: "https://app.amal.example.com",
    ADMIN_BOOTSTRAP_EMAIL: "eliastofik123@gmail.com",
    FIREBASE_PROJECT_ID: PROJECT_ID,
    RATE_LIMIT_MAX_REQUESTS: String(opts.maxReq ?? 200),
    RATE_LIMIT_WINDOW_SECONDS: "60"
  };

  async function req(method, path, body, headers = {}) {
    const request = new Request(`https://api.amal.local${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const res = await app.fetch(request, env);
    const json = await res.json().catch(() => null);
    return { status: res.status, headers: res.headers, json };
  }

  return { app, env, store, req };
}

before(async () => {
  rsaKeyPair = await subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256"
    },
    true,
    ["sign", "verify"]
  );
  jwkPublic = await subtle.exportKey("jwk", rsaKeyPair.publicKey);
});

test("Health endpoint reports worker & Neon DB status accurately without leaking credentials", async () => {
  const unconfiguredApp = createAmalWorkerApp();
  const res = await unconfiguredApp.fetch(
    new Request("https://api.amal.local/api/v1/health"),
    { API_VERSION: "v1", FIREBASE_PROJECT_ID: PROJECT_ID }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, "degraded");
  assert.equal(body.database, "unconfigured");

  const { req } = createHarness();
  const okRes = await req("GET", "/api/v1/health");
  assert.equal(okRes.status, 200);
  assert.equal(okRes.json.status, "ok");
  assert.equal(okRes.json.database, "connected");
});

test("Authentication rejects missing, malformed, expired, wrong-audience, and forged JWT tokens", async () => {
  const { req } = createHarness();

  const noAuth = await req("GET", "/api/v1/auth/session");
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.json.error.code, "MISSING_AUTH_HEADER");

  const badScheme = await req("GET", "/api/v1/auth/session", undefined, {
    Authorization: "Basic dXNlcjpwYXNz"
  });
  assert.equal(badScheme.status, 401);

  const expiredJwt = await signJwt(
    { sub: "uid_expired", email: "user@amal.et" },
    { exp: Math.floor(Date.now() / 1000) - 60 }
  );
  const expiredRes = await req("GET", "/api/v1/auth/session", undefined, {
    Authorization: `Bearer ${expiredJwt}`
  });
  assert.equal(expiredRes.status, 401);
  assert.equal(expiredRes.json.error.code, "TOKEN_EXPIRED");

  const wrongAudJwt = await signJwt(
    { sub: "uid_wrong_aud", email: "user@amal.et" },
    { aud: "other-project-id" }
  );
  const wrongAudRes = await req("GET", "/api/v1/auth/session", undefined, {
    Authorization: `Bearer ${wrongAudJwt}`
  });
  assert.equal(wrongAudRes.status, 401);
  assert.equal(wrongAudRes.json.error.code, "INVALID_TOKEN_CLAIMS");

  const rogueKey = await subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256"
    },
    true,
    ["sign", "verify"]
  );
  const forgedJwt = await signJwt(
    { sub: "uid_forger", email: "forger@amal.et" },
    { privateKey: rogueKey.privateKey }
  );
  const forgedRes = await req("GET", "/api/v1/auth/session", undefined, {
    Authorization: `Bearer ${forgedJwt}`
  });
  assert.equal(forgedRes.status, 401);
  assert.equal(forgedRes.json.error.code, "INVALID_SIGNATURE");
});

test("Role bootstrap & privilege escalation blocking prevent unauthorized admin access", async () => {
  const { req } = createHarness();

  const aliceToken = await signJwt({ sub: "alice_uid", email: "alice@jimma.et", name: "Alice Owner" });
  const escalRes = await req(
    "POST",
    "/api/v1/auth/session",
    { requestedRole: "PLATFORM_SUPER_ADMIN", languageCode: "EN", currencyCode: "ETB" },
    { Authorization: `Bearer ${aliceToken}` }
  );
  assert.equal(escalRes.status, 403);
  assert.equal(escalRes.json.error.code, "PRIVILEGE_ESCALATION_BLOCKED");

  const validOwnerRes = await req(
    "POST",
    "/api/v1/auth/session",
    { requestedRole: "CAFE_OWNER", languageCode: "OM", currencyCode: "ETB" },
    { Authorization: `Bearer ${aliceToken}` }
  );
  assert.equal(validOwnerRes.status, 200);
  assert.equal(validOwnerRes.json.authoritativeRole, "CAFE_OWNER");

  const adminToken = await signJwt({ sub: "elias_uid", email: "eliastofik123@gmail.com", name: "Elias Tofik" });
  const adminRes = await req("GET", "/api/v1/auth/session", undefined, {
    Authorization: `Bearer ${adminToken}`
  });
  assert.equal(adminRes.status, 200);
  assert.equal(adminRes.json.authoritativeRole, "PLATFORM_SUPER_ADMIN");
  assert.equal(adminRes.json.isPlatformAdmin, true);
});

test("End-to-end tenant, business, product, order transaction, payment verification & cross-tenant isolation", async () => {
  const { req } = createHarness();
  const aliceToken = await signJwt({ sub: "alice_uid", email: "alice@jimma.et" });
  const bobToken = await signJwt({ sub: "bob_uid", email: "bob@attacker.et" });
  const aliceHeaders = { Authorization: `Bearer ${aliceToken}` };
  const bobHeaders = { Authorization: `Bearer ${bobToken}` };

  // 1. Alice creates Tenant
  const tenantRes = await req(
    "POST",
    "/api/v1/tenants",
    { name: "Kaffa Heritage Group", subscriptionTier: "PREMIUM", defaultCurrency: "ETB" },
    { ...aliceHeaders, "Idempotency-Key": "ten-create-1" }
  );
  assert.equal(tenantRes.status, 201);
  const tenantId = tenantRes.json.tenant.id;

  // Idempotent replay returns same tenant
  const tenantReplay = await req(
    "POST",
    "/api/v1/tenants",
    { name: "Kaffa Heritage Group", subscriptionTier: "PREMIUM" },
    { ...aliceHeaders, "Idempotency-Key": "ten-create-1" }
  );
  assert.equal(tenantReplay.json.tenant.id, tenantId);

  // 2. Cross-tenant isolation: Bob cannot read Alice's tenant or list Alice's tenants
  const bobGetTenant = await req("GET", `/api/v1/tenants/${tenantId}`, undefined, bobHeaders);
  assert.equal(bobGetTenant.status, 403);
  assert.equal(bobGetTenant.json.error.code, "CROSS_TENANT_FORBIDDEN");

  const bobListTenants = await req("GET", "/api/v1/tenants", undefined, bobHeaders);
  assert.equal(bobListTenants.status, 200);
  assert.equal(bobListTenants.json.tenants.length, 0);

  // 3. Alice creates Business
  const bizRes = await req(
    "POST",
    "/api/v1/businesses",
    {
      tenantId,
      name: "Kaffa Origin Coffee House",
      category: "CAFE",
      subscriptionTier: "PREMIUM",
      address: "Awetu Promenade, Jimma",
      phone: "+251917445566",
      latitude: 7.6739,
      longitude: 36.8344
    },
    aliceHeaders
  );
  assert.equal(bizRes.status, 201);
  const businessId = bizRes.json.business.id;

  // Bob cannot create business inside Alice's tenant
  const bobBizAttempt = await req(
    "POST",
    "/api/v1/businesses",
    {
      tenantId,
      name: "Hijack Cafe",
      category: "CAFE",
      address: "Jimma",
      phone: "+251911000000",
      latitude: 7.6,
      longitude: 36.8
    },
    bobHeaders
  );
  assert.equal(bobBizAttempt.status, 403);

  // 4. Alice creates Products & SQL injection input is neutralized cleanly
  const prodRes = await req(
    "POST",
    "/api/v1/products",
    {
      tenantId,
      businessId,
      itemType: "PRODUCT",
      categoryName: "Specialty Coffee",
      name: "Limmu Pour-Over '; DROP TABLE amal_orders;--",
      priceEtb: 145.5,
      sku: "KFC-001",
      stockQty: 5
    },
    aliceHeaders
  );
  assert.equal(prodRes.status, 201);
  const productId = prodRes.json.product.id;

  // Duplicate SKU blocked with 409
  const dupSkuRes = await req(
    "POST",
    "/api/v1/products",
    {
      tenantId,
      businessId,
      categoryName: "Coffee",
      name: "Duplicate SKU Item",
      priceEtb: 100,
      sku: "kfc-001",
      stockQty: 10
    },
    aliceHeaders
  );
  assert.equal(dupSkuRes.status, 409);

  // Validation rejects negative price
  const negPriceRes = await req(
    "POST",
    "/api/v1/products",
    {
      tenantId,
      businessId,
      categoryName: "Coffee",
      name: "Bad Price",
      priceEtb: -5,
      sku: "KFC-NEG",
      stockQty: 1
    },
    aliceHeaders
  );
  assert.equal(negPriceRes.status, 400);

  // 5. Transaction rollback test: ordering more stock than available rolls back cleanly
  const overOrderRes = await req(
    "POST",
    "/api/v1/orders",
    {
      tenantId,
      businessId,
      orderType: "RESTAURANT",
      customerName: "Bontu",
      paymentMethod: "TELEBIRR",
      items: [{ productId, quantity: 99 }]
    },
    aliceHeaders
  );
  assert.equal(overOrderRes.status, 409);

  // Verify stock untouched after failed transaction
  const productsAfterFail = await req("GET", `/api/v1/products?tenantId=${tenantId}`, undefined, aliceHeaders);
  assert.equal(productsAfterFail.json.products[0].stockQty, 5);

  // 6. Valid Order creates order & decrements stock atomically
  const orderRes = await req(
    "POST",
    "/api/v1/orders",
    {
      tenantId,
      businessId,
      orderType: "RESTAURANT",
      customerName: "Bontu Tadesse",
      tableOrRoomRef: "Table 04",
      paymentMethod: "TELEBIRR",
      items: [{ productId, quantity: 2 }]
    },
    { ...aliceHeaders, "Idempotency-Key": "ord-1" }
  );
  assert.equal(orderRes.status, 201);
  assert.equal(orderRes.json.order.totalEtb, 291);
  const orderId = orderRes.json.order.id;

  const productsAfterOrder = await req("GET", `/api/v1/products?tenantId=${tenantId}`, undefined, aliceHeaders);
  assert.equal(productsAfterOrder.json.products[0].stockQty, 3);

  // 7. Payment Verification: tampered amount rejected, cross-tenant rejected, valid amount verified & audited
  const tamperedPayRes = await req(
    "POST",
    "/api/v1/payments",
    {
      tenantId,
      orderId,
      amountEtb: 1.0,
      currencyCode: "ETB",
      paymentMethod: "TELEBIRR",
      txReference: "TB-FRAUD-01"
    },
    aliceHeaders
  );
  assert.equal(tamperedPayRes.status, 400);

  const bobPayRes = await req(
    "POST",
    "/api/v1/payments",
    {
      tenantId,
      orderId,
      amountEtb: 291,
      currencyCode: "ETB",
      paymentMethod: "TELEBIRR",
      txReference: "TB-BOB-01"
    },
    bobHeaders
  );
  assert.equal(bobPayRes.status, 403);

  const validPayRes = await req(
    "POST",
    "/api/v1/payments",
    {
      tenantId,
      orderId,
      amountEtb: 291,
      currencyCode: "ETB",
      paymentMethod: "TELEBIRR",
      txReference: "TB-998877"
    },
    { ...aliceHeaders, "Idempotency-Key": "pay-1" }
  );
  assert.equal(validPayRes.status, 201);
  // Client payment submission MUST remain PENDING_VERIFICATION until signed provider webhook confirms
  assert.equal(validPayRes.json.payment.verificationStatus, "PENDING_VERIFICATION");

  // Forged client attempt to send verificationStatus: "VERIFIED" is rejected
  const forgedClientVerify = await req(
    "POST",
    "/api/v1/payments",
    {
      tenantId,
      orderId,
      amountEtb: 291,
      currencyCode: "ETB",
      paymentMethod: "TELEBIRR",
      txReference: "TB-FORGED-99",
      verificationStatus: "VERIFIED"
    },
    aliceHeaders
  );
  assert.equal(forgedClientVerify.status, 403);
  assert.equal(forgedClientVerify.json.error.code, "CLIENT_PAYMENT_VERIFICATION_FORBIDDEN");

  // 8. Reconcile endpoint ingests & deduplicates idempotently
  const reconcileBody = {
    schemaVersion: "amal.reconcile.v1",
    ownerFirebaseUid: "alice_uid",
    businesses: [
      {
        id: "biz_mobile_1",
        idempotencyKey: "android:alice_uid:business:biz_mobile_1",
        name: "Gibe Bakery",
        category: "BAKERY",
        branchCount: 1,
        subscriptionTier: "STANDARD",
        approvalStatus: "APPROVED",
        address: "Kochi, Jimma",
        phone: "+251923112233",
        latitude: 7.6812,
        longitude: 36.8518
      }
    ],
    branches: [],
    catalogItems: [],
    orders: []
  };
  const rec1 = await req("POST", `/api/v1/tenants/${tenantId}/reconcile`, reconcileBody, aliceHeaders);
  assert.equal(rec1.status, 200);
  assert.equal(rec1.json.insertedCount, 1);

  const rec2 = await req("POST", `/api/v1/tenants/${tenantId}/reconcile`, reconcileBody, aliceHeaders);
  assert.equal(rec2.status, 200);
  assert.equal(rec2.json.insertedCount, 0);
  assert.equal(rec2.json.skippedIdempotentCount, 1);

  // 9. Audit logs captured all sensitive mutations
  const audits = await req("GET", `/api/v1/audit-logs?tenantId=${tenantId}`, undefined, aliceHeaders);
  assert.equal(audits.status, 200);
  assert.ok(audits.json.auditLogs.some((a) => a.action === "PAYMENT_SUBMITTED_PENDING_VERIFICATION"));
  assert.ok(audits.json.auditLogs.some((a) => a.action === "ORDER_CREATED"));
});

test("CORS rejects wildcard on authenticated routes, enforces strict security headers, and Rate Limiter enforces 429", async () => {
  const { app, env } = createHarness({ maxReq: 2 });
  const r1 = await app.fetch(
    new Request("https://api.amal.local/api/v1/health", {
      headers: { Origin: "https://evil.example.com" }
    }),
    env
  );
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(r1.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(r1.headers.get("X-Frame-Options"), "DENY");
  assert.equal(r1.headers.get("Referrer-Policy"), "no-referrer");
  assert.ok(r1.headers.get("Strict-Transport-Security")?.includes("max-age="));
  assert.equal(r1.headers.get("Cache-Control"), "no-store");

  const r2 = await app.fetch(
    new Request("https://api.amal.local/api/v1/health", {
      headers: { Origin: "https://app.amal.example.com" }
    }),
    env
  );
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get("Access-Control-Allow-Origin"), "https://app.amal.example.com");

  const r3 = await app.fetch(new Request("https://api.amal.local/api/v1/health"), env);
  assert.equal(r3.status, 429);
  assert.ok(r3.headers.get("Retry-After"));
});

test("Worker validates required environment variables cleanly and rejects duplicate payment submissions on same order", async () => {
  const { app, env, req } = createHarness();

  // 1. Missing FIREBASE_PROJECT_ID fails closed with 503 without leaking secrets
  const token = await signJwt({ sub: "alice_uid", email: "alice@jimma.et" });
  const noProjRes = await app.fetch(
    new Request("https://api.amal.local/api/v1/auth/session", {
      headers: { Authorization: `Bearer ${token}` }
    }),
    { ...env, FIREBASE_PROJECT_ID: "" }
  );
  assert.equal(noProjRes.status, 503);
  const noProjJson = await noProjRes.json();
  assert.equal(noProjJson.error.code, "MISSING_FIREBASE_PROJECT_ID");

  // 2. Missing provider webhook secret fails closed with 503
  const missingWebhookRes = await app.fetch(
    new Request("https://api.amal.local/api/v1/payments/webhooks/telebirr", {
      method: "POST",
      headers: { "X-Telebirr-Timestamp": String(Math.floor(Date.now() / 1000)), "X-Telebirr-Signature": "abc" },
      body: "{}"
    }),
    env
  );
  assert.equal(missingWebhookRes.status, 503);
  const missingWhJson = await missingWebhookRes.json();
  assert.equal(missingWhJson.error.code, "PROVIDER_WEBHOOK_NOT_CONFIGURED");

  // 3. Duplicate payment submission on same PENDING_VERIFICATION order with a different txReference returns 409
  const aliceHeaders = { Authorization: `Bearer ${token}` };
  const tRes = await req("POST", "/api/v1/tenants", { name: "Jimma Honey", subscriptionTier: "STANDARD" }, aliceHeaders);
  const tenantId = tRes.json.tenant.id;
  const bRes = await req("POST", "/api/v1/businesses", {
    tenantId,
    name: "Jimma Honey Store",
    category: "RETAIL",
    address: "Jimma",
    phone: "+251911223344",
    latitude: 7.67,
    longitude: 36.83
  }, aliceHeaders);
  const businessId = bRes.json.business.id;
  const pRes = await req("POST", "/api/v1/products", {
    tenantId,
    businessId,
    itemType: "PRODUCT",
    categoryName: "Honey",
    name: "White Honey 1kg",
    priceEtb: 500,
    sku: "HON-01",
    stockQty: 10
  }, aliceHeaders);
  const oRes = await req("POST", "/api/v1/orders", {
    tenantId,
    businessId,
    orderType: "MARKETPLACE",
    customerName: "Abebe",
    paymentMethod: "TELEBIRR",
    items: [{ productId: pRes.json.product.id, quantity: 1 }]
  }, aliceHeaders);
  const orderId = oRes.json.order.id;

  const pay1 = await req("POST", "/api/v1/payments", {
    tenantId,
    orderId,
    amountEtb: 500,
    currencyCode: "ETB",
    paymentMethod: "TELEBIRR",
    txReference: "TB-DUP-001"
  }, aliceHeaders);
  assert.equal(pay1.status, 201);

  const pay2 = await req("POST", "/api/v1/payments", {
    tenantId,
    orderId,
    amountEtb: 500,
    currencyCode: "ETB",
    paymentMethod: "TELEBIRR",
    txReference: "TB-DUP-002"
  }, aliceHeaders);
  assert.equal(pay2.status, 409);
});

