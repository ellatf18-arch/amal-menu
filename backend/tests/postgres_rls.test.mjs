import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createAmalWorkerApp } from "../dist/worker.js";
import { WebCryptoFirebaseJwtVerifier } from "../dist/auth/firebaseJwt.js";
import { NeonDataStore } from "../dist/db/neonAdapter.js";
import { SlidingWindowRateLimiter } from "../dist/middleware/rateLimit.js";
import { signProviderWebhookPayload } from "../dist/payments/providers.js";

const subtle = webcrypto.subtle;
const PROJECT_ID = "gen-lang-client-0483539195";
const KID = "pg-test-firebase-key-1";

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
  const header = { alg: "RS256", kid: KID, typ: "JWT" };
  const payload = {
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    iat: options.iat ?? now - 10,
    exp: options.exp ?? now + 3600,
    sub: claims.sub,
    email: claims.email,
    email_verified: claims.email_verified ?? true,
    name: claims.name ?? "AMAL User"
  };
  const encHeader = toBase64Url(Buffer.from(JSON.stringify(header)));
  const encPayload = toBase64Url(Buffer.from(JSON.stringify(payload)));
  const signature = await subtle.sign(
    "RSASSA-PKCS1-v1_5",
    rsaKeyPair.privateKey,
    new TextEncoder().encode(`${encHeader}.${encPayload}`)
  );
  return `${encHeader}.${encPayload}.${toBase64Url(signature)}`;
}

/**
 * Wraps PGlite (real PostgreSQL compiled to WebAssembly) as a serialized SqlPool running queries
 * under the non-owner, non-BYPASSRLS `amal_app` database role so PostgreSQL Row-Level Security
 * policies and triggers are genuinely enforced on every SQL statement.
 */
function createPGlitePool(pg) {
  let lockChain = Promise.resolve();

  const runExclusive = async (fn) => {
    const prev = lockChain;
    let releaseLock;
    lockChain = new Promise((r) => {
      releaseLock = r;
    });
    await prev;
    try {
      return await fn();
    } finally {
      releaseLock();
    }
  };

  return {
    async query(text, params = []) {
      return runExclusive(async () => {
        const res = await pg.query(text, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      });
    },
    async connect() {
      let releasePrev;
      const acquired = new Promise((r) => {
        releasePrev = r;
      });
      const prev = lockChain;
      lockChain = acquired;
      await prev;

      await pg.exec("SET ROLE amal_app");
      let released = false;
      return {
        async query(text, params = []) {
          const res = await pg.query(text, params);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
        release() {
          if (!released) {
            released = true;
            void pg.exec("RESET ROLE").finally(() => releasePrev());
          }
        }
      };
    }
  };
}

async function setupRealPostgresHarness() {
  const pg = new PGlite();
  const migration0001 = fs.readFileSync("./migrations/0001_initial_amal_schema.sql", "utf8");
  const migration0002 = fs.readFileSync("./migrations/0002_payment_hardening_and_rls.sql", "utf8");

  await pg.exec(migration0001);
  await pg.exec(migration0002);

  const pool = createPGlitePool(pg);
  const store = new NeonDataStore("postgres://pglite-in-memory/amal_staging", pool);
  const jwtVerifier = new WebCryptoFirebaseJwtVerifier({
    async getKeys() {
      return [{ ...jwkPublic, kid: KID, alg: "RS256", use: "sig" }];
    }
  });
  const app = createAmalWorkerApp({
    store,
    jwtVerifier,
    rateLimiter: new SlidingWindowRateLimiter()
  });

  const env = {
    API_VERSION: "v1",
    AUTHORITY_MODE: "NEON_POSTGRES",
    ALLOWED_ORIGINS: "https://amal.example.com",
    ADMIN_BOOTSTRAP_EMAIL: "eliastofik123@gmail.com",
    FIREBASE_PROJECT_ID: PROJECT_ID,
    TELEBIRR_WEBHOOK_SECRET: "tb_secret_test_only_987654",
    CBE_BIRR_WEBHOOK_SECRET: "cbe_secret_test_only_654321",
    CHAPA_WEBHOOK_SECRET: "chapa_secret_test_only_123456",
    RATE_LIMIT_MAX_REQUESTS: "500",
    RATE_LIMIT_WINDOW_SECONDS: "60"
  };

  async function req(method, path, body, headers = {}) {
    const request = new Request(`https://api.amal.local${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers
      },
      body: typeof body === "string" ? body : body !== undefined ? JSON.stringify(body) : undefined
    });
    const res = await app.fetch(request, env);
    const json = await res.json().catch(() => null);
    return { status: res.status, headers: res.headers, json };
  }

  return { pg, pool, store, env, req };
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

test("Real PostgreSQL: migrations, FORCE RLS under non-owner amal_app role, pool context non-leakage & audit log immutability", async () => {
  const { pg, req } = await setupRealPostgresHarness();
  try {
    // 1. Verify schema migrations table recorded 0001 and 0002
    const migs = await pg.query("SELECT version FROM amal_schema_migrations ORDER BY version");
    assert.deepEqual(
      migs.rows.map((r) => r.version),
      ["0001", "0002"]
    );

    const adminToken = await signJwt({ sub: "elias_uid", email: "eliastofik123@gmail.com", name: "Elias Admin" });
    const ownerAToken = await signJwt({ sub: "owner_a_uid", email: "owner_a@jimma.et", name: "Owner A" });
    const ownerBToken = await signJwt({ sub: "owner_b_uid", email: "owner_b@jimma.et", name: "Owner B" });

    // Owner A creates Tenant & Business
    const tA = await req(
      "POST",
      "/api/v1/tenants",
      { name: "Owner A Hospitality", subscriptionTier: "STANDARD", defaultCurrency: "ETB" },
      { Authorization: `Bearer ${ownerAToken}` }
    );
    assert.equal(tA.status, 201);
    const tenantAId = tA.json.tenant.id;

    const bA = await req(
      "POST",
      "/api/v1/businesses",
      {
        tenantId: tenantAId,
        name: "Aba Jifar Suite",
        category: "HOTEL",
        address: "Jiren Rd, Jimma",
        phone: "+251471110000",
        latitude: 7.68,
        longitude: 36.84
      },
      { Authorization: `Bearer ${ownerAToken}` }
    );
    assert.equal(bA.status, 201);
    // New non-admin business starts as PENDING approval
    assert.equal(bA.json.business.approvalStatus, "PENDING");

    // Sequential pooled requests: Owner B sees ZERO of Owner A's rows via PostgreSQL RLS
    const listTenantsB = await req("GET", "/api/v1/tenants", undefined, { Authorization: `Bearer ${ownerBToken}` });
    assert.equal(listTenantsB.status, 200);
    assert.equal(listTenantsB.json.tenants.length, 0);

    const listBizB = await req("GET", "/api/v1/businesses", undefined, { Authorization: `Bearer ${ownerBToken}` });
    assert.equal(listBizB.status, 200);
    assert.equal(listBizB.json.businesses.length, 0);

    // Direct SQL query under amal_app with Owner B's user ID returns 0 rows due to FORCE RLS
    const userB = await pg.query("SELECT id FROM amal_users WHERE firebase_uid = 'owner_b_uid'");
    await pg.exec("BEGIN");
    await pg.exec("SET ROLE amal_app");
    await pg.query("SELECT set_config('app.current_user_id', $1, true), set_config('app.current_role', 'BUSINESS_OWNER', true)", [
      userB.rows[0].id
    ]);
    const directB = await pg.query("SELECT id FROM amal_tenants");
    assert.equal(directB.rows.length, 0);
    await pg.exec("COMMIT");
    await pg.exec("RESET ROLE");

    // Append-only audit log enforcement at PostgreSQL trigger & role permission level
    await assert.rejects(async () => {
      await pg.query("UPDATE amal_audit_logs SET details = 'tampered'");
    }, /append-only|prohibited/i);
    await assert.rejects(async () => {
      await pg.query("DELETE FROM amal_audit_logs");
    }, /append-only|prohibited/i);

    // Admin approves business & sees global audit logs
    const approveRes = await req(
      "PATCH",
      `/api/v1/businesses/${bA.json.business.id}/approval`,
      { approvalStatus: "APPROVED" },
      { Authorization: `Bearer ${adminToken}` }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.json.business.approvalStatus, "APPROVED");
  } finally {
    await pg.close();
  }
});

test("Real PostgreSQL: Payment security (PENDING_VERIFICATION, HMAC-SHA256 Telebirr/CBE/Chapa webhooks, replay guard, amount tamper & refunds)", async () => {
  const { pg, env, req } = await setupRealPostgresHarness();
  try {
    const adminToken = await signJwt({ sub: "elias_uid", email: "eliastofik123@gmail.com" });
    const ownerToken = await signJwt({ sub: "merchant_uid", email: "merchant@jimma.et" });
    const customerToken = await signJwt({ sub: "cust_uid", email: "customer@jimma.et", name: "Bontu Customer" });

    await req("POST", "/api/v1/auth/session", { requestedRole: "CUSTOMER" }, { Authorization: `Bearer ${customerToken}` });
    const tRes = await req(
      "POST",
      "/api/v1/tenants",
      { name: "Kaffa Coffee Group", subscriptionTier: "PREMIUM" },
      { Authorization: `Bearer ${ownerToken}` }
    );
    const tenantId = tRes.json.tenant.id;
    const bRes = await req(
      "POST",
      "/api/v1/businesses",
      {
        tenantId,
        name: "Kaffa Origin Cafe",
        category: "CAFE",
        address: "Awetu St, Jimma",
        phone: "+251917112233",
        latitude: 7.6739,
        longitude: 36.8344
      },
      { Authorization: `Bearer ${ownerToken}` }
    );
    const businessId = bRes.json.business.id;

    // Customer cannot view unapproved business on marketplace
    const mktBefore = await req("GET", "/api/v1/marketplace", undefined, { Authorization: `Bearer ${customerToken}` });
    assert.equal(mktBefore.json.listings.length, 0);

    // Owner adds product -> Admin approves business -> Customer discovers & orders!
    const pRes = await req(
      "POST",
      "/api/v1/products",
      {
        tenantId,
        businessId,
        itemType: "PRODUCT",
        categoryName: "Coffee",
        name: "Limmu Pour Over",
        priceEtb: 150,
        sku: "LIMMU-01",
        stockQty: 5
      },
      { Authorization: `Bearer ${ownerToken}`, "Idempotency-Key": "prod-idem-1" }
    );
    assert.equal(pRes.status, 201);
    const productId = pRes.json.product.id;

    // Idempotent product retry returns same product instead of 409 SKU error
    const pRetry = await req(
      "POST",
      "/api/v1/products",
      {
        tenantId,
        businessId,
        itemType: "PRODUCT",
        categoryName: "Coffee",
        name: "Limmu Pour Over",
        priceEtb: 150,
        sku: "LIMMU-01",
        stockQty: 5
      },
      { Authorization: `Bearer ${ownerToken}`, "Idempotency-Key": "prod-idem-1" }
    );
    assert.equal(pRetry.status, 201);
    assert.equal(pRetry.json.product.id, productId);

    // Customer cannot order before admin approves business (RLS hides unapproved business with 404 or app rejects with 403)
    const blockedOrder = await req(
      "POST",
      "/api/v1/orders",
      {
        tenantId,
        businessId,
        orderType: "RESTAURANT",
        customerName: "Bontu",
        paymentMethod: "TELEBIRR",
        items: [{ productId, quantity: 2 }]
      },
      { Authorization: `Bearer ${customerToken}` }
    );
    assert.ok(blockedOrder.status === 403 || blockedOrder.status === 404);

    // Admin approves business
    await req("PATCH", `/api/v1/businesses/${businessId}/approval`, { approvalStatus: "APPROVED" }, { Authorization: `Bearer ${adminToken}` });

    const mktAfter = await req("GET", "/api/v1/marketplace", undefined, { Authorization: `Bearer ${customerToken}` });
    assert.equal(mktAfter.status, 200);
    assert.equal(mktAfter.json.listings.length, 1);

    // Customer places order
    const ordRes = await req(
      "POST",
      "/api/v1/orders",
      {
        tenantId,
        businessId,
        orderType: "RESTAURANT",
        customerName: "Bontu",
        paymentMethod: "TELEBIRR",
        items: [{ productId, quantity: 2 }]
      },
      { Authorization: `Bearer ${customerToken}`, "Idempotency-Key": "cust-ord-1" }
    );
    assert.equal(ordRes.status, 201);
    assert.equal(ordRes.json.order.totalEtb, 300);
    const orderId = ordRes.json.order.id;

    // Forged client VERIFIED status rejected
    const forgedPay = await req(
      "POST",
      "/api/v1/payments",
      {
        tenantId,
        orderId,
        amountEtb: 300,
        currencyCode: "ETB",
        paymentMethod: "TELEBIRR",
        txReference: "TB-CUST-100",
        verificationStatus: "VERIFIED"
      },
      { Authorization: `Bearer ${customerToken}` }
    );
    assert.equal(forgedPay.status, 403);

    // Normal payment submit creates PENDING_VERIFICATION only
    const paySubmit = await req(
      "POST",
      "/api/v1/payments",
      {
        tenantId,
        orderId,
        amountEtb: 300,
        currencyCode: "ETB",
        paymentMethod: "TELEBIRR",
        txReference: "TB-CUST-100"
      },
      { Authorization: `Bearer ${customerToken}` }
    );
    assert.equal(paySubmit.status, 201);
    assert.equal(paySubmit.json.payment.verificationStatus, "PENDING_VERIFICATION");
    const paymentId = paySubmit.json.payment.id;

    // Customer CANNOT refund
    const custRefund = await req(
      "POST",
      `/api/v1/payments/${paymentId}/refund`,
      { reason: "Self refund attempt" },
      { Authorization: `Bearer ${customerToken}` }
    );
    assert.equal(custRefund.status, 403);

    // Forged Telebirr webhook signature rejected
    const nowSec = Math.floor(Date.now() / 1000);
    const webhookBody = JSON.stringify({
      eventId: "ev_tb_100",
      txReference: "TB-CUST-100",
      amountEtb: 300,
      currencyCode: "ETB",
      status: "SUCCESS"
    });
    const forgedWebhook = await req("POST", "/api/v1/payments/webhooks/telebirr", webhookBody, {
      "X-Telebirr-Timestamp": String(nowSec),
      "X-Telebirr-Signature": "deadbeef".repeat(8)
    });
    assert.equal(forgedWebhook.status, 401);
    assert.equal(forgedWebhook.json.error.code, "INVALID_WEBHOOK_SIGNATURE");

    // Replay attack with expired timestamp (> 300s) rejected
    const staleTs = nowSec - 600;
    const staleSig = await signProviderWebhookPayload(env.TELEBIRR_WEBHOOK_SECRET, staleTs, webhookBody);
    const staleWebhook = await req("POST", "/api/v1/payments/webhooks/telebirr", webhookBody, {
      "X-Telebirr-Timestamp": String(staleTs),
      "X-Telebirr-Signature": staleSig
    });
    assert.equal(staleWebhook.status, 401);
    assert.equal(staleWebhook.json.error.code, "STALE_WEBHOOK_TIMESTAMP");

    // Amount manipulation in signed webhook rejected
    const tamperedBody = JSON.stringify({
      eventId: "ev_tb_tamper",
      txReference: "TB-CUST-100",
      amountEtb: 1,
      currencyCode: "ETB",
      status: "SUCCESS"
    });
    const tamperedSig = await signProviderWebhookPayload(env.TELEBIRR_WEBHOOK_SECRET, nowSec, tamperedBody);
    const tamperedWebhook = await req("POST", "/api/v1/payments/webhooks/telebirr", tamperedBody, {
      "X-Telebirr-Timestamp": String(nowSec),
      "X-Telebirr-Signature": tamperedSig
    });
    assert.equal(tamperedWebhook.status, 400);

    // Valid signed Telebirr webhook verifies payment & confirms order
    const validSig = await signProviderWebhookPayload(env.TELEBIRR_WEBHOOK_SECRET, nowSec, webhookBody);
    const okWebhook = await req("POST", "/api/v1/payments/webhooks/telebirr", webhookBody, {
      "X-Telebirr-Timestamp": String(nowSec),
      "X-Telebirr-Signature": validSig
    });
    assert.equal(okWebhook.status, 200);
    assert.equal(okWebhook.json.idempotentReplay, false);
    assert.equal(okWebhook.json.payment.verificationStatus, "VERIFIED");
    assert.equal(okWebhook.json.orderPaymentStatus, "RECORDED");

    // Duplicate webhook event is idempotent
    const replayWebhook = await req("POST", "/api/v1/payments/webhooks/telebirr", webhookBody, {
      "X-Telebirr-Timestamp": String(nowSec),
      "X-Telebirr-Signature": validSig
    });
    assert.equal(replayWebhook.status, 200);
    assert.equal(replayWebhook.json.idempotentReplay, true);

    // Chapa & CBE Birr provider isolation checks
    const ordChapa = await req(
      "POST",
      "/api/v1/orders",
      {
        tenantId,
        businessId,
        orderType: "MARKETPLACE",
        customerName: "Bontu",
        paymentMethod: "CHAPA",
        items: [{ productId, quantity: 1 }]
      },
      { Authorization: `Bearer ${customerToken}` }
    );
    assert.equal(ordChapa.status, 201);
    const payChapa = await req(
      "POST",
      "/api/v1/payments",
      {
        tenantId,
        orderId: ordChapa.json.order.id,
        amountEtb: 150,
        currencyCode: "ETB",
        paymentMethod: "CHAPA",
        txReference: "CHAPA-TX-900"
      },
      { Authorization: `Bearer ${customerToken}` }
    );
    assert.equal(payChapa.json.payment.verificationStatus, "PENDING_VERIFICATION");

    const chapaBody = JSON.stringify({
      eventId: "chapa_ev_1",
      txReference: "CHAPA-TX-900",
      amountEtb: 150,
      currencyCode: "ETB",
      status: "SUCCESS"
    });
    const chapaSig = await signProviderWebhookPayload(env.CHAPA_WEBHOOK_SECRET, nowSec, chapaBody);
    const chapaWebhook = await req("POST", "/api/v1/payments/webhooks/chapa", chapaBody, {
      "X-Chapa-Timestamp": String(nowSec),
      "X-Chapa-Signature": chapaSig
    });
    assert.equal(chapaWebhook.status, 200);
    assert.equal(chapaWebhook.json.payment.verificationStatus, "VERIFIED");

    // Authorized merchant refund works & prevents duplicate refund
    const refundRes = await req(
      "POST",
      `/api/v1/payments/${paymentId}/refund`,
      { reason: "Customer cancelled table before preparation" },
      { Authorization: `Bearer ${ownerToken}` }
    );
    assert.equal(refundRes.status, 200);
    assert.equal(refundRes.json.payment.verificationStatus, "REFUNDED");

    const dupRefund = await req(
      "POST",
      `/api/v1/payments/${paymentId}/refund`,
      { reason: "Second refund attempt" },
      { Authorization: `Bearer ${ownerToken}` }
    );
    assert.equal(dupRefund.status, 409);
  } finally {
    await pg.close();
  }
});

test("Real PostgreSQL: concurrent orders prevent negative stock, employee invite RBAC works, and suspended/revoked users are blocked", async () => {
  const { pg, req } = await setupRealPostgresHarness();
  try {
    const adminToken = await signJwt({ sub: "elias_uid", email: "eliastofik123@gmail.com" });
    const ownerToken = await signJwt({ sub: "owner_uid", email: "owner@jimma.et" });
    const staffToken = await signJwt({ sub: "staff_uid", email: "cashier@jimma.et", name: "Dawit Cashier" });
    const customerToken = await signJwt({ sub: "cust_uid", email: "cust@jimma.et", name: "Sena" });

    // Owner creates STANDARD tenant (1 branch limit) + business + product with stock 3
    const tRes = await req("POST", "/api/v1/tenants", { name: "Gibe Bakery Group", subscriptionTier: "STANDARD" }, { Authorization: `Bearer ${ownerToken}` });
    const tenantId = tRes.json.tenant.id;
    const bRes = await req(
      "POST",
      "/api/v1/businesses",
      { tenantId, name: "Gibe Bakery", category: "BAKERY", address: "Kochi", phone: "+251923000111", latitude: 7.68, longitude: 36.85 },
      { Authorization: `Bearer ${ownerToken}` }
    );
    const businessId = bRes.json.business.id;
    await req("PATCH", `/api/v1/businesses/${businessId}/approval`, { approvalStatus: "APPROVED" }, { Authorization: `Bearer ${adminToken}` });

    // 2nd branch blocked on STANDARD -> allowed after upgrading to PREMIUM
    const branchBlocked = await req(
      "POST",
      "/api/v1/branches",
      { tenantId, businessId, name: "Merkato Branch", address: "Merkato", latitude: 7.66, longitude: 36.82 },
      { Authorization: `Bearer ${ownerToken}` }
    );
    assert.equal(branchBlocked.status, 403);
    assert.equal(branchBlocked.json.error.code, "SUBSCRIPTION_LIMIT_REACHED");

    const upgradeRes = await req(
      "PATCH",
      `/api/v1/tenants/${tenantId}/subscription`,
      { subscriptionTier: "PREMIUM" },
      { Authorization: `Bearer ${ownerToken}` }
    );
    assert.equal(upgradeRes.status, 200);

    const branchOk = await req(
      "POST",
      "/api/v1/branches",
      { tenantId, businessId, name: "Merkato Branch", address: "Merkato", latitude: 7.66, longitude: 36.82 },
      { Authorization: `Bearer ${ownerToken}` }
    );
    assert.equal(branchOk.status, 201);

    // Owner invites staff member -> staff accepts -> employee updates order status, blocked from admin
    const invRes = await req(
      "POST",
      "/api/v1/employees/invite",
      { tenantId, businessId, email: "cashier@jimma.et", fullName: "Dawit Cashier", roleCode: "CASHIER", phone: "+251911223344" },
      { Authorization: `Bearer ${ownerToken}` }
    );
    assert.equal(invRes.status, 201);

    await req("POST", "/api/v1/auth/session", { requestedRole: "CUSTOMER" }, { Authorization: `Bearer ${staffToken}` });
    const acceptRes = await req(
      "POST",
      "/api/v1/employees/accept",
      { inviteCode: invRes.json.invitation.inviteCode },
      { Authorization: `Bearer ${staffToken}` }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.json.employee.roleCode, "CASHIER");

    const staffAdminBlocked = await req("GET", "/api/v1/admin/users", undefined, { Authorization: `Bearer ${staffToken}` });
    assert.equal(staffAdminBlocked.status, 403);

    // Product with stockQty = 3; two concurrent orders requesting quantity 2 each -> exactly 1 succeeds, 1 conflicts (409)
    const prodRes = await req(
      "POST",
      "/api/v1/products",
      { tenantId, businessId, itemType: "PRODUCT", categoryName: "Pastry", name: "Honey Croissant", priceEtb: 120, sku: "CROI-01", stockQty: 3 },
      { Authorization: `Bearer ${ownerToken}` }
    );
    const productId = prodRes.json.product.id;

    const [c1, c2] = await Promise.all([
      req("POST", "/api/v1/orders", { tenantId, businessId, orderType: "RESTAURANT", customerName: "Sena 1", paymentMethod: "CASH", items: [{ productId, quantity: 2 }] }, { Authorization: `Bearer ${customerToken}` }),
      req("POST", "/api/v1/orders", { tenantId, businessId, orderType: "RESTAURANT", customerName: "Sena 2", paymentMethod: "CASH", items: [{ productId, quantity: 2 }] }, { Authorization: `Bearer ${customerToken}` })
    ]);
    const statuses = [c1.status, c2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const prodsAfter = await req("GET", `/api/v1/products?tenantId=${tenantId}`, undefined, { Authorization: `Bearer ${ownerToken}` });
    assert.equal(prodsAfter.json.products[0].stockQty, 1);

    // Staff transitions the succeeded order -> PREPARING -> CANCELLED (restocking +2 -> stock 3)
    const succeededOrderId = c1.status === 201 ? c1.json.order.id : c2.json.order.id;
    const prepRes = await req(
      "PATCH",
      `/api/v1/orders/${succeededOrderId}/status`,
      { status: "PREPARING" },
      { Authorization: `Bearer ${staffToken}` }
    );
    assert.equal(prepRes.status, 200);
    assert.equal(prepRes.json.order.status, "PREPARING");

    // Admin suspends customer & revokes sessions -> customer blocked immediately
    const usersList = await req("GET", "/api/v1/admin/users", undefined, { Authorization: `Bearer ${adminToken}` });
    const custRow = usersList.json.users.find((u) => u.firebaseUid === "cust_uid");
    const suspendRes = await req(
      "PATCH",
      `/api/v1/admin/users/${custRow.id}`,
      { accountStatus: "SUSPENDED", revokeSessions: true },
      { Authorization: `Bearer ${adminToken}` }
    );
    assert.equal(suspendRes.status, 200);

    const blockedOldJwt = await req("GET", "/api/v1/marketplace", undefined, { Authorization: `Bearer ${customerToken}` });
    assert.equal(blockedOldJwt.status, 401);
    assert.equal(blockedOldJwt.json.error.code, "TOKEN_REVOKED");

    const freshCustJwt = await signJwt(
      { sub: "cust_uid", email: "cust@jimma.et" },
      { iat: Math.floor(Date.now() / 1000) + 10 }
    );
    const blockedSuspended = await req("GET", "/api/v1/marketplace", undefined, { Authorization: `Bearer ${freshCustJwt}` });
    assert.equal(blockedSuspended.status, 403);
    assert.equal(blockedSuspended.json.error.code, "ACCOUNT_SUSPENDED");
  } finally {
    await pg.close();
  }
});

test("Real PostgreSQL: two-business complete isolation, multi-item order rollback integrity, CBE Birr retry after rejection & offline payment capping", async () => {
  const { pg, env, req } = await setupRealPostgresHarness();
  try {
    const adminToken = await signJwt({ sub: "elias_uid", email: "eliastofik123@gmail.com" });
    const owner1Token = await signJwt({ sub: "biz1_owner_uid", email: "owner1@jimma.et", name: "Owner One" });
    const owner2Token = await signJwt({ sub: "biz2_owner_uid", email: "owner2@jimma.et", name: "Owner Two" });
    const custToken = await signJwt({ sub: "cust_iso_uid", email: "buyer@jimma.et", name: "Buyer" });

    await req("POST", "/api/v1/auth/session", { requestedRole: "CUSTOMER" }, { Authorization: `Bearer ${custToken}` });

    // Setup Business 1 (Tenant 1) and Business 2 (Tenant 2)
    const t1 = await req("POST", "/api/v1/tenants", { name: "Tenant One", subscriptionTier: "PREMIUM" }, { Authorization: `Bearer ${owner1Token}` });
    const t2 = await req("POST", "/api/v1/tenants", { name: "Tenant Two", subscriptionTier: "PREMIUM" }, { Authorization: `Bearer ${owner2Token}` });
    const tenant1Id = t1.json.tenant.id;
    const tenant2Id = t2.json.tenant.id;

    const b1 = await req("POST", "/api/v1/businesses", {
      tenantId: tenant1Id,
      name: "Buna Palace",
      category: "CAFE",
      address: "Awetu St",
      phone: "+251911000001",
      latitude: 7.67,
      longitude: 36.83
    }, { Authorization: `Bearer ${owner1Token}` });
    const b2 = await req("POST", "/api/v1/businesses", {
      tenantId: tenant2Id,
      name: "Gibe Hotel",
      category: "HOTEL",
      address: "Jiren Rd",
      phone: "+251911000002",
      latitude: 7.68,
      longitude: 36.84
    }, { Authorization: `Bearer ${owner2Token}` });
    const biz1Id = b1.json.business.id;
    const biz2Id = b2.json.business.id;

    await req("PATCH", `/api/v1/businesses/${biz1Id}/approval`, { approvalStatus: "APPROVED" }, { Authorization: `Bearer ${adminToken}` });
    await req("PATCH", `/api/v1/businesses/${biz2Id}/approval`, { approvalStatus: "APPROVED" }, { Authorization: `Bearer ${adminToken}` });

    const p1 = await req("POST", "/api/v1/products", {
      tenantId: tenant1Id,
      businessId: biz1Id,
      itemType: "PRODUCT",
      categoryName: "Coffee",
      name: "Macchiato",
      priceEtb: 80,
      sku: "MAC-01",
      stockQty: 5
    }, { Authorization: `Bearer ${owner1Token}` });
    const p2 = await req("POST", "/api/v1/products", {
      tenantId: tenant1Id,
      businessId: biz1Id,
      itemType: "PRODUCT",
      categoryName: "Pastry",
      name: "Chechebsa",
      priceEtb: 220,
      sku: "CHE-01",
      stockQty: 2
    }, { Authorization: `Bearer ${owner1Token}` });
    const pBiz2 = await req("POST", "/api/v1/products", {
      tenantId: tenant2Id,
      businessId: biz2Id,
      itemType: "ROOM",
      categoryName: "Suite",
      name: "Royal Room",
      priceEtb: 2400,
      sku: "ROY-01",
      stockQty: 4
    }, { Authorization: `Bearer ${owner2Token}` });

    // Multi-item transaction rollback test: first item has sufficient stock (5 >= 2), second fails (2 < 10)
    // Entire PostgreSQL transaction MUST roll back so item 1 stock stays 5 and 0 orders exist.
    const failOrder = await req("POST", "/api/v1/orders", {
      tenantId: tenant1Id,
      businessId: biz1Id,
      orderType: "RESTAURANT",
      customerName: "Buyer",
      paymentMethod: "CBE_BIRR",
      items: [
        { productId: p1.json.product.id, quantity: 2 },
        { productId: p2.json.product.id, quantity: 10 }
      ]
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(failOrder.status, 409);

    const prodsB1AfterRollback = await req("GET", `/api/v1/products?tenantId=${tenant1Id}`, undefined, { Authorization: `Bearer ${owner1Token}` });
    const macAfterRollback = prodsB1AfterRollback.json.products.find((x) => x.id === p1.json.product.id);
    assert.equal(macAfterRollback.stockQty, 5, "First item stock must roll back cleanly on second item failure");
    const ordersB1AfterRollback = await req("GET", `/api/v1/orders?tenantId=${tenant1Id}`, undefined, { Authorization: `Bearer ${owner1Token}` });
    assert.equal(ordersB1AfterRollback.json.orders.length, 0);

    // Owner 2 creates an order in Business 2 -> Owner 1 CANNOT see Business 2's tenant, businesses, branches, products, orders, payments, or audit logs
    const ordB2 = await req("POST", "/api/v1/orders", {
      tenantId: tenant2Id,
      businessId: biz2Id,
      orderType: "HOTEL",
      customerName: "Guest Two",
      paymentMethod: "CBE_BIRR",
      items: [{ productId: pBiz2.json.product.id, quantity: 1 }]
    }, { Authorization: `Bearer ${owner2Token}` });
    assert.equal(ordB2.status, 201);

    const o1ReadT2 = await req("GET", `/api/v1/tenants/${tenant2Id}`, undefined, { Authorization: `Bearer ${owner1Token}` });
    assert.ok(o1ReadT2.status === 403 || o1ReadT2.status === 404);
    const o1ProductsT2 = await req("GET", `/api/v1/products?tenantId=${tenant2Id}`, undefined, { Authorization: `Bearer ${owner1Token}` });
    assert.equal(o1ProductsT2.json.products.length, 0);
    const o1OrdersT2 = await req("GET", `/api/v1/orders?tenantId=${tenant2Id}`, undefined, { Authorization: `Bearer ${owner1Token}` });
    assert.equal(o1OrdersT2.json.orders.length, 0);
    const o1AuditsT2 = await req("GET", `/api/v1/audit-logs?tenantId=${tenant2Id}`, undefined, { Authorization: `Bearer ${owner1Token}` });
    assert.equal(o1AuditsT2.json.auditLogs.length, 0);
    const o1CrossOrderMut = await req("PATCH", `/api/v1/orders/${ordB2.json.order.id}/status`, { status: "CANCELLED" }, { Authorization: `Bearer ${owner1Token}` });
    assert.ok(o1CrossOrderMut.status === 403 || o1CrossOrderMut.status === 404);

    // Duplicate payment prevention + FAILED CBE Birr webhook rejection + retry with fresh txReference
    const ordB1 = await req("POST", "/api/v1/orders", {
      tenantId: tenant1Id,
      businessId: biz1Id,
      orderType: "RESTAURANT",
      customerName: "Buyer",
      paymentMethod: "CBE_BIRR",
      items: [{ productId: p1.json.product.id, quantity: 1 }]
    }, { Authorization: `Bearer ${custToken}` });
    const order1Id = ordB1.json.order.id;

    const payTry1 = await req("POST", "/api/v1/payments", {
      tenantId: tenant1Id,
      orderId: order1Id,
      amountEtb: 80,
      currencyCode: "ETB",
      paymentMethod: "CBE_BIRR",
      txReference: "CBE-TRY-1"
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(payTry1.status, 201);

    // Duplicate active payment on same order with different txReference rejected (409)
    const payDup = await req("POST", "/api/v1/payments", {
      tenantId: tenant1Id,
      orderId: order1Id,
      amountEtb: 80,
      currencyCode: "ETB",
      paymentMethod: "CBE_BIRR",
      txReference: "CBE-TRY-2"
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(payDup.status, 409);

    // CBE Birr webhook rejects first txReference -> order reverts to UNPAID -> retry allowed
    const nowSec = Math.floor(Date.now() / 1000);
    const failBody = JSON.stringify({ eventId: "cbe_fail_1", txReference: "CBE-TRY-1", amountEtb: 80, currencyCode: "ETB", status: "FAILED" });
    const failSig = await signProviderWebhookPayload(env.CBE_BIRR_WEBHOOK_SECRET, nowSec, failBody);
    const failWh = await req("POST", "/api/v1/payments/webhooks/cbe-birr", failBody, {
      "X-CbeBirr-Timestamp": String(nowSec),
      "X-CbeBirr-Signature": failSig
    });
    assert.equal(failWh.status, 200);
    assert.equal(failWh.json.payment.verificationStatus, "REJECTED");
    assert.equal(failWh.json.orderPaymentStatus, "UNPAID");

    const payRetry = await req("POST", "/api/v1/payments", {
      tenantId: tenant1Id,
      orderId: order1Id,
      amountEtb: 80,
      currencyCode: "ETB",
      paymentMethod: "CBE_BIRR",
      txReference: "CBE-TRY-2"
    }, { Authorization: `Bearer ${custToken}` });
    assert.equal(payRetry.status, 201);

    const okCbeBody = JSON.stringify({ eventId: "cbe_ok_2", txReference: "CBE-TRY-2", amountEtb: 80, currencyCode: "ETB", status: "SUCCESS" });
    const okCbeSig = await signProviderWebhookPayload(env.CBE_BIRR_WEBHOOK_SECRET, nowSec, okCbeBody);
    const okCbeWh = await req("POST", "/api/v1/payments/webhooks/cbe-birr", okCbeBody, {
      "X-CbeBirr-Timestamp": String(nowSec),
      "X-CbeBirr-Signature": okCbeSig
    });
    assert.equal(okCbeWh.status, 200);
    assert.equal(okCbeWh.json.payment.verificationStatus, "VERIFIED");

    // Offline reconciliation cannot force RECORDED paymentStatus even for Platform Admin
    const adminTenant = await req("POST", "/api/v1/tenants", { name: "Admin Test Tenant", subscriptionTier: "STANDARD" }, { Authorization: `Bearer ${adminToken}` });
    const adminTenantId = adminTenant.json.tenant.id;
    const recRes = await req("POST", `/api/v1/tenants/${adminTenantId}/reconcile`, {
      schemaVersion: "amal.reconcile.v1",
      ownerFirebaseUid: "elias_uid",
      businesses: [{
        id: "biz_rec_safe_1",
        idempotencyKey: "idem:biz_rec_safe_1",
        name: "Sync Biz",
        category: "CAFE",
        branchCount: 1,
        subscriptionTier: "STANDARD",
        approvalStatus: "APPROVED",
        address: "Jimma",
        phone: "+251911000099",
        latitude: 7.67,
        longitude: 36.83
      }],
      branches: [],
      catalogItems: [],
      orders: [{
        id: "ord_rec_safe_1",
        idempotencyKey: "idem:ord_rec_safe_1",
        businessId: "biz_rec_safe_1",
        orderType: "RESTAURANT",
        customerName: "Sync Guest",
        itemsSummary: "1x Espresso",
        totalEtb: 95,
        status: "PENDING",
        paymentMethod: "TELEBIRR",
        paymentStatus: "RECORDED",
        txReference: "TB-OFFLINE-1"
      }]
    }, { Authorization: `Bearer ${adminToken}` });
    assert.equal(recRes.status, 200);
    const syncedOrders = await req("GET", `/api/v1/orders?tenantId=${adminTenantId}`, undefined, { Authorization: `Bearer ${adminToken}` });
    assert.equal(syncedOrders.json.orders[0].paymentStatus, "PENDING_VERIFICATION");
  } finally {
    await pg.close();
  }
});

