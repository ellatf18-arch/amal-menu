import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { JSDOM } from "jsdom";
import { AmalWebApiClient, validateApiBaseUrl } from "../dist/api/amalApiClient.js";
import { AMAL_WORKSPACES, canAccessWorkspace, formatMoney } from "../dist/modules/workspaces.js";
import { PGlite } from "../../backend/node_modules/@electric-sql/pglite/dist/index.js";
import { createAmalWorkerApp } from "../../backend/dist/worker.js";
import { WebCryptoFirebaseJwtVerifier } from "../../backend/dist/auth/firebaseJwt.js";
import { NeonDataStore } from "../../backend/dist/db/neonAdapter.js";
import { SlidingWindowRateLimiter } from "../../backend/dist/middleware/rateLimit.js";
import { signProviderWebhookPayload } from "../../backend/dist/payments/providers.js";

const subtle = webcrypto.subtle;
const PROJECT_ID = "gen-lang-client-0483539195";
const KID = "web-e2e-key-1";

function toBase64Url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Buffer.from(bytes)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function collectTsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.name.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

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

async function waitForUiIdle(root, predicate, label) {
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 15));
    if (root.getAttribute("aria-busy") === "false" && (!predicate || predicate())) {
      return;
    }
  }
  throw new Error(`Timed out waiting for UI state: ${label}. TEXT=${root.textContent?.slice(0, 600)}`);
}

test("Web API client enforces HTTPS, sends Bearer JWT + Idempotency-Key, and retries 401 with forced token refresh", async () => {
  assert.throws(() => validateApiBaseUrl(""), /BACKEND_UNCONFIGURED|not configured/i);
  assert.throws(() => validateApiBaseUrl("http://amal.example.com"), /HTTPS/i);
  assert.equal(validateApiBaseUrl("https://api.amal.example.com/"), "https://api.amal.example.com");

  let callCount = 0;
  const capturedHeaders = [];
  const fakeFetch = async (_url, init) => {
    callCount++;
    capturedHeaders.push(init.headers);
    if (callCount === 1) {
      return new Response(JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(
      JSON.stringify({
        tenant: {
          id: "ten_1",
          ownerUserId: "u1",
          name: "Jimma Roastery",
          slug: "jimma-roastery",
          subscriptionTier: "PREMIUM",
          status: "ACTIVE",
          countryCode: "ET",
          defaultCurrency: "ETB",
          version: 1
        }
      }),
      { status: 201, headers: { "Content-Type": "application/json" } }
    );
  };

  const client = new AmalWebApiClient(
    "https://api.amal.example.com",
    {
      async getIdToken(forceRefresh) {
        return forceRefresh ? "fresh_jwt_token" : "stale_jwt_token";
      }
    },
    fakeFetch
  );

  const res = await client.createTenant(
    { name: "Jimma Roastery", subscriptionTier: "PREMIUM", defaultCurrency: "ETB" },
    "web-idem-1"
  );
  assert.equal(callCount, 2);
  assert.equal(capturedHeaders[0].Authorization, "Bearer stale_jwt_token");
  assert.equal(capturedHeaders[1].Authorization, "Bearer fresh_jwt_token");
  assert.equal(capturedHeaders[1]["Idempotency-Key"], "web-idem-1");
  assert.equal(res.tenant.id, "ten_1");
});

test("Web platform covers all 13 SaaS modules, enforces RBAC dashboard guards, and has zero localStorage/sessionStorage/innerHTML across all sources", () => {
  assert.equal(AMAL_WORKSPACES.length, 13);

  const adminWs = AMAL_WORKSPACES.find((w) => w.id === "ADMIN");
  const financeWs = AMAL_WORKSPACES.find((w) => w.id === "PAYMENTS_FINANCE");
  const landingWs = AMAL_WORKSPACES.find((w) => w.id === "LANDING");

  assert.equal(canAccessWorkspace(landingWs, false, null), true);
  assert.equal(canAccessWorkspace(adminWs, true, "CUSTOMER"), false);
  assert.equal(canAccessWorkspace(adminWs, true, "PLATFORM_SUPER_ADMIN"), true);
  assert.equal(canAccessWorkspace(financeWs, true, "CUSTOMER"), false);
  assert.equal(canAccessWorkspace(financeWs, true, "FINANCE_OFFICER"), true);

  assert.equal(formatMoney(1000, "ETB"), "ETB 1,000.00");

  const srcFiles = collectTsFiles("./src");
  assert.ok(srcFiles.length >= 6);
  for (const file of srcFiles) {
    const code = fs.readFileSync(file, "utf8");
    assert.equal(/\blocalStorage\s*\./.test(code), false, `${file} must not use localStorage`);
    assert.equal(/\bsessionStorage\s*\./.test(code), false, `${file} must not use sessionStorage`);
    assert.equal(/\.innerHTML\s*=/.test(code), false, `${file} must not assign innerHTML`);
  }
});

test("Web DOM E2E (jsdom + Central Backend + real PostgreSQL): Owner onboarding, Admin approval, Marketplace payment & webhook refund, Employee invite & fulfillment", async () => {
  // 1. Initialize real PostgreSQL (PGlite) with migrations 0001 + 0002 + 0003 & non-owner amal_app role
  const pg = new PGlite();
  await pg.exec(fs.readFileSync("../backend/migrations/0001_initial_amal_schema.sql", "utf8"));
  await pg.exec(fs.readFileSync("../backend/migrations/0002_payment_hardening_and_rls.sql", "utf8"));
  await pg.exec(fs.readFileSync("../backend/migrations/0003_complete_rls_and_enterprise_crud.sql", "utf8"));

  const rsaKeyPair = await subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const jwkPublic = await subtle.exportKey("jwk", rsaKeyPair.publicKey);
  const signJwt = async (claims) => {
    const now = Math.floor(Date.now() / 1000);
    const encHeader = toBase64Url(Buffer.from(JSON.stringify({ alg: "RS256", kid: KID, typ: "JWT" })));
    const encPayload = toBase64Url(
      Buffer.from(
        JSON.stringify({
          iss: `https://securetoken.google.com/${PROJECT_ID}`,
          aud: PROJECT_ID,
          iat: now - 10,
          exp: now + 3600,
          sub: claims.sub,
          email: claims.email,
          email_verified: true,
          name: claims.name
        })
      )
    );
    const sig = await subtle.sign("RSASSA-PKCS1-v1_5", rsaKeyPair.privateKey, new TextEncoder().encode(`${encHeader}.${encPayload}`));
    return `${encHeader}.${encPayload}.${toBase64Url(sig)}`;
  };

  const env = {
    API_VERSION: "v1",
    AUTHORITY_MODE: "NEON_POSTGRES",
    ALLOWED_ORIGINS: "https://amal.example.com",
    ADMIN_BOOTSTRAP_EMAIL: "eliastofik123@gmail.com",
    FIREBASE_PROJECT_ID: PROJECT_ID,
    TELEBIRR_WEBHOOK_SECRET: "tb_web_e2e_secret_123",
    CBE_BIRR_WEBHOOK_SECRET: "cbe_web_e2e_secret_123",
    CHAPA_WEBHOOK_SECRET: "chapa_web_e2e_secret_123",
    RATE_LIMIT_MAX_REQUESTS: "500",
    RATE_LIMIT_WINDOW_SECONDS: "60"
  };

  const app = createAmalWorkerApp({
    store: new NeonDataStore("postgres://pglite-in-memory/amal_web_e2e", createPGlitePool(pg)),
    jwtVerifier: new WebCryptoFirebaseJwtVerifier({
      async getKeys() {
        return [{ ...jwkPublic, kid: KID, alg: "RS256", use: "sig" }];
      }
    }),
    rateLimiter: new SlidingWindowRateLimiter()
  });

  // 2. Mount JSDOM & bind browser fetch directly to the Central Worker API
  const html = fs.readFileSync("./index.html", "utf8");
  const dom = new JSDOM(html, { url: "https://amal.example.com" });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;

  const backendFetch = async (input, init = {}) => {
    const req = new Request(String(input), {
      method: init.method ?? "GET",
      headers: {
        Origin: "https://amal.example.com",
        ...(init.headers ?? {})
      },
      body: init.body
    });
    return app.fetch(req, env);
  };

  dom.window.__AMAL_CONFIG__ = {
    apiBaseUrl: "https://api.amal.example.com",
    fetchImpl: backendFetch
  };

  try {
    const {
      renderApp,
      refreshWorkspaceData,
      setActiveSection,
      setInMemoryAuthToken
    } = await import("../dist/main.js");

    const root = dom.window.document.getElementById("amal-web-root");
    assert.ok(root);

    const ownerToken = await signJwt({ sub: "uid-web-owner", email: "owner@jimma.et", name: "Hana Owner" });
    const adminToken = await signJwt({ sub: "uid-web-admin", email: "eliastofik123@gmail.com", name: "Elias Admin" });
    const customerToken = await signJwt({ sub: "uid-web-cust", email: "cust@jimma.et", name: "Bontu Customer" });
    const staffToken = await signJwt({ sub: "uid-web-staff", email: "dawit@jimma.et", name: "Dawit Cashier" });

    // Pre-register customer & staff via session endpoint as CUSTOMER
    await backendFetch("https://api.amal.example.com/api/v1/auth/session", {
      method: "POST",
      headers: { Authorization: `Bearer ${customerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requestedRole: "CUSTOMER" })
    });
    await backendFetch("https://api.amal.example.com/api/v1/auth/session", {
      method: "POST",
      headers: { Authorization: `Bearer ${staffToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requestedRole: "CUSTOMER" })
    });

    // Journey 1: Owner signs in, creates tenant, business, product, and employee invite via DOM forms
    setInMemoryAuthToken(ownerToken);
    renderApp();
    await refreshWorkspaceData();
    setActiveSection("OWNER");

    // Verify SVG charts mount on Owner workspace without innerHTML
    assert.equal(root.querySelectorAll("svg").length, 2);

    const tenantForm = root.querySelector('[data-testid="create-tenant-form"]');
    assert.ok(tenantForm);
    tenantForm.querySelector('input[name="name"]').value = "Jimma Highland Roasters";
    tenantForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => Boolean(root.querySelector('[data-testid="create-business-form"]')), "create-business-form");

    const bizForm = root.querySelector('[data-testid="create-business-form"]');
    bizForm.querySelector('input[name="name"]').value = "Kaffa Bean Flagship";
    bizForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => Boolean(root.querySelector('[data-testid="create-product-form"]')), "create-product-form");

    const prodForm = root.querySelector('[data-testid="create-product-form"]');
    prodForm.querySelector('input[name="name"]').value = "Jimma Washed Peaberry";
    prodForm.querySelector('input[name="sku"]').value = "PEABERRY-1";
    prodForm.querySelector('input[name="priceEtb"]').value = "320";
    prodForm.querySelector('input[name="stockQty"]').value = "12";
    prodForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Saved Jimma Washed Peaberry"), "product saved toast");

    const invForm = root.querySelector('[data-testid="invite-employee-form"]');
    invForm.querySelector('input[name="fullName"]').value = "Dawit Cashier";
    invForm.querySelector('input[name="email"]').value = "dawit@jimma.et";
    invForm.querySelector('select[name="roleCode"]').value = "CASHIER";
    invForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Latest Invite Code: AMAL-"), "invite code rendered");

    const inviteMatch = /Latest Invite Code:\s*(AMAL-[A-Z0-9]{10})/.exec(root.textContent);
    assert.ok(inviteMatch, "Invite code should be visible in DOM");
    const inviteCode = inviteMatch[1];

    // Owner exercises enterprise SaaS forms: Subscription, Branch, Storefront, Category, Restock, Customer CRM, QR + Scan, Campaign, Ticket, Reports Summary
    const branchForm = root.querySelector('[data-testid="create-branch-form"]');
    assert.ok(branchForm);
    branchForm.querySelector('input[name="name"]').value = "Awetu Roastery Lounge";
    branchForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Awetu Roastery Lounge"), "branch added in DOM");

    const catForm = root.querySelector('[data-testid="create-category-form"]');
    catForm.querySelector('input[name="name"]').value = "Specialty Beans";
    catForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Specialty Beans"), "category added in DOM");

    const restockBtn = root.querySelector('[data-testid^="restock-plus-"]');
    assert.ok(restockBtn);
    restockBtn.click();
    await waitForUiIdle(root, () => root.textContent.includes("Stock: 17"), "stock restocked +5 in DOM");

    const custForm = root.querySelector('[data-testid="create-customer-form"]');
    custForm.querySelector('input[name="fullName"]').value = "Mekdes Abebe";
    custForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Mekdes Abebe"), "customer saved in DOM");

    const qrForm = root.querySelector('[data-testid="create-qr-form"]');
    qrForm.querySelector('input[name="label"]').value = "Table 07";
    qrForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Table 07"), "qr generated in DOM");

    const scanBtn = root.querySelector('[data-testid^="scan-qr-"]');
    assert.ok(scanBtn);
    scanBtn.click();
    await waitForUiIdle(root, () => root.textContent.includes("Scans: 1"), "qr scan incremented in DOM");

    const cmpForm = root.querySelector('[data-testid="create-campaign-form"]');
    cmpForm.querySelector('input[name="title"]').value = "Jimma Festival";
    cmpForm.querySelector('input[name="promoCode"]').value = "JIMMA20";
    cmpForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("JIMMA20"), "campaign launched in DOM");

    const tktForm = root.querySelector('[data-testid="create-ticket-form"]');
    tktForm.querySelector('input[name="subject"]').value = "POS Receipt Paper";
    tktForm.querySelector('input[name="message"]').value = "Need thermal paper roll replenishment";
    tktForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("POS Receipt Paper"), "ticket submitted in DOM");

    const resolveBtn = root.querySelector('[data-testid^="resolve-ticket-"]');
    assert.ok(resolveBtn);
    resolveBtn.click();
    await waitForUiIdle(root, () => root.textContent.includes("RESOLVED"), "ticket resolved in DOM");

    assert.ok(root.querySelector('[data-testid="reports-summary-card"]'));

    // Journey 2: Admin signs in, opens ADMIN workspace, approves business in DOM
    setInMemoryAuthToken(adminToken);
    await refreshWorkspaceData();
    setActiveSection("ADMIN");

    const approveBtn = root.querySelector('[data-testid^="approve-biz-"]');
    assert.ok(approveBtn, "Admin approve button must render");
    approveBtn.click();
    await waitForUiIdle(root, () => root.textContent.includes("APPROVED"), "business approved in DOM");

    // Journey 3: Customer signs in, searches Marketplace, places Chapa order, submits payment reference -> PENDING_VERIFICATION
    setInMemoryAuthToken(customerToken);
    await refreshWorkspaceData();
    setActiveSection("MARKETPLACE");

    const searchInput = root.querySelector('input[aria-label="Search marketplace"]');
    assert.ok(searchInput);
    searchInput.value = "Peaberry";
    searchInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    assert.ok(root.textContent.includes("Jimma Washed Peaberry"));

    const orderForm = root.querySelector('[data-testid^="order-form-"]');
    assert.ok(orderForm);
    orderForm.querySelector('input[name="quantity"]').value = "2";
    orderForm.querySelector('select[name="paymentMethod"]').value = "CHAPA";
    orderForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => Boolean(root.querySelector('[data-testid^="submit-payment-form-"]')), "payment submission form rendered");

    const payForm = root.querySelector('[data-testid^="submit-payment-form-"]');
    payForm.querySelector("input").value = "CHAPA-WEB-E2E-777";
    payForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(
      root,
      () => root.textContent.includes("PENDING_VERIFICATION") && !root.querySelector('[data-testid^="submit-payment-form-"]'),
      "payment enters PENDING_VERIFICATION"
    );

    // Server receives verified HMAC-SHA256 Chapa webhook
    const nowSec = Math.floor(Date.now() / 1000);
    const webhookBody = JSON.stringify({
      eventId: "ev_chapa_web_777",
      txReference: "CHAPA-WEB-E2E-777",
      amountEtb: 640,
      currencyCode: "ETB",
      status: "SUCCESS"
    });
    const sig = await signProviderWebhookPayload(env.CHAPA_WEBHOOK_SECRET, nowSec, webhookBody);
    const whRes = await backendFetch("https://api.amal.example.com/api/v1/payments/webhooks/chapa", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Chapa-Timestamp": String(nowSec),
        "Chapa-Signature": sig
      },
      body: webhookBody
    });
    assert.equal(whRes.status, 200);

    // Owner opens PAYMENTS_FINANCE and refunds verified payment via DOM
    setInMemoryAuthToken(ownerToken);
    await refreshWorkspaceData();
    setActiveSection("PAYMENTS_FINANCE");

    const refundBtn = root.querySelector('[data-testid^="refund-payment-"]');
    assert.ok(refundBtn, "Verified payment should enable authorized Refund button");
    refundBtn.click();
    await waitForUiIdle(root, () => root.textContent.includes("REFUNDED"), "refund completes in DOM");

    // Journey 4: Staff user accepts invite in EMPLOYEE workspace & advances order status
    setInMemoryAuthToken(staffToken);
    await refreshWorkspaceData();
    setActiveSection("EMPLOYEE");

    const acceptForm = root.querySelector('[data-testid="accept-invite-form"]');
    assert.ok(acceptForm);
    acceptForm.querySelector("input").value = inviteCode;
    acceptForm.dispatchEvent(new dom.window.Event("submit", { cancelable: true, bubbles: true }));
    await waitForUiIdle(root, () => root.textContent.includes("Dawit Cashier • CASHIER"), "staff appears in roster");

    const advBtn = root.querySelector('[data-testid^="advance-order-"]');
    assert.ok(advBtn, "CASHIER employee should see advance-order button");
    advBtn.click();
    await waitForUiIdle(root, () => root.textContent.includes("PREPARING / REFUNDED"), "order advanced by employee");

    // Verify unconfigured / offline API URL surfaces safe status banner cleanly
    dom.window.__AMAL_CONFIG__ = { apiBaseUrl: "" };
    await refreshWorkspaceData();
    assert.ok(root.textContent.includes("AMAL Central API URL not configured"));
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    dom.window.close();
  }
});

