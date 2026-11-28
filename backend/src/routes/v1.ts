import { extractBearerToken, FirebaseJwtVerifier } from "../auth/firebaseJwt.js";
import { AmalDataStore, ReconcileBundleInput } from "../db/store.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors.js";
import { resolvePaymentProviderAdapter } from "../payments/providers.js";
import { AccountRole, OrderStatus, WorkerEnv } from "../types.js";
import {
  optionalBoolean,
  optionalString,
  parseCampaignChannel,
  parseCategory,
  parseItemType,
  parseOrderItems,
  parseOrderType,
  parsePaymentMethod,
  parseQrTargetType,
  parseRole,
  parseTicketPriority,
  parseTicketStatus,
  parseTier,
  requireEnum,
  requireInteger,
  requireNumber,
  requireObject,
  requireString,
  sanitizeIdentifier
} from "../validation/validators.js";

const ALLOWED_LANGUAGES = new Set(["EN", "AM", "OM"]);
const ALLOWED_CURRENCIES = new Set(["ETB", "USD", "EUR"]);
const ALLOWED_ORDER_STATUSES = new Set([
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
  "CANCELLED"
]);
const ALLOWED_PAYMENT_STATUSES = new Set([
  "UNPAID",
  "PENDING_VERIFICATION",
  "RECORDED",
  "REFUNDED"
]);
const ALLOWED_APPROVAL_STATUSES = new Set(["PENDING", "APPROVED", "SUSPENDED"]);
const ALLOWED_USER_STATUSES = new Set(["ACTIVE", "SUSPENDED"]);
const ALLOWED_SHIFT_STATUSES = new Set(["ON_SHIFT", "OFF_SHIFT", "ON_LEAVE"]);

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }
  return requireObject(raw);
}

function jsonResponse(data: unknown, status: number, requestId: string): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Request-Id": requestId,
      "Cache-Control": "no-store"
    }
  });
}

export interface ApiRouterDeps {
  store: AmalDataStore;
  jwtVerifier: FirebaseJwtVerifier;
  env: WorkerEnv;
}

export async function routeApiV1(
  request: Request,
  url: URL,
  requestId: string,
  deps: ApiRouterDeps
): Promise<Response> {
  const { store, jwtVerifier, env } = deps;
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // 1. Public Health Endpoint
  if (method === "GET" && path === "/api/v1/health") {
    const dbHealth = await store.checkHealth();
    return jsonResponse(
      {
        status: dbHealth.database === "connected" ? "ok" : "degraded",
        database: dbHealth.database,
        latencyMs: dbHealth.latencyMs,
        version: env.API_VERSION || "v1",
        authorityMode: env.AUTHORITY_MODE || "NEON_POSTGRES",
        timestamp: new Date().toISOString()
      },
      dbHealth.database === "error" ? 503 : 200,
      requestId
    );
  }

  // 2. Signed Provider Payment Webhooks (Telebirr, CBE Birr, Chapa — HMAC-SHA256 verified, no Bearer JWT)
  const webhookMatch = /^\/api\/v1\/payments\/webhooks\/([^/]+)$/.exec(path);
  if (webhookMatch && method === "POST") {
    const rawProvider = decodeURIComponent(webhookMatch[1]!);
    const adapter = resolvePaymentProviderAdapter(rawProvider);
    const rawBody = await request.text();
    const verifiedWebhook = await adapter.verifyWebhook({
      rawBody,
      headers: request.headers,
      env
    });
    const result = await store.verifyPaymentWebhook(verifiedWebhook);
    return jsonResponse(
      {
        accepted: true,
        provider: verifiedWebhook.provider,
        eventId: verifiedWebhook.eventId,
        idempotentReplay: result.idempotentReplay,
        payment: result.payment,
        orderPaymentStatus: result.orderPaymentStatus
      },
      200,
      requestId
    );
  }

  // All remaining /api/v1/* endpoints require verified Firebase Bearer JWT
  const tokenStr = extractBearerToken(request.headers.get("Authorization"));
  const decodedToken = await jwtVerifier.verify(tokenStr, env.FIREBASE_PROJECT_ID || "");
  const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() || undefined;

  // 3. Auth Session (GET & POST)
  if (path === "/api/v1/auth/session" && (method === "GET" || method === "POST")) {
    let requestedRole: AccountRole | undefined;
    let languageCode: "EN" | "AM" | "OM" | undefined;
    let currencyCode: "ETB" | "USD" | "EUR" | undefined;

    if (method === "POST") {
      const body = await parseJsonBody(request);
      requestedRole = parseRole(body.requestedRole);
      if (body.languageCode !== undefined) {
        languageCode = requireEnum<"EN" | "AM" | "OM">(body, "languageCode", ALLOWED_LANGUAGES);
      }
      if (body.currencyCode !== undefined) {
        currencyCode = requireEnum<"ETB" | "USD" | "EUR">(body, "currencyCode", ALLOWED_CURRENCIES);
      }
    }

    const { user, auth } = await store.resolveOrSyncUserSession(
      decodedToken,
      env.ADMIN_BOOTSTRAP_EMAIL,
      requestedRole,
      languageCode,
      currencyCode
    );

    return jsonResponse(
      {
        userId: user.id,
        firebaseUid: user.firebaseUid,
        email: user.email,
        displayName: user.displayName,
        authoritativeRole: user.globalRole,
        isPlatformAdmin: auth.isPlatformAdmin,
        tenantIds: auth.tenantIds,
        memberTenantIds: auth.memberTenantIds,
        languageCode: user.languageCode,
        currencyCode: user.currencyCode,
        accountStatus: user.accountStatus,
        authorityMode: "NEON_POSTGRES"
      },
      200,
      requestId
    );
  }

  // Resolve current authenticated user context against Neon PostgreSQL
  const { auth } = await store.resolveOrSyncUserSession(decodedToken, env.ADMIN_BOOTSTRAP_EMAIL);

  // 4. Platform Admin User Governance
  if (path === "/api/v1/admin/users" && method === "GET") {
    const users = await store.listUsers(auth);
    return jsonResponse({ users }, 200, requestId);
  }

  const adminUserMatch = /^\/api\/v1\/admin\/users\/([^/]+)$/.exec(path);
  if (adminUserMatch && method === "PATCH") {
    const userId = sanitizeIdentifier(decodeURIComponent(adminUserMatch[1]!), "userId");
    const body = await parseJsonBody(request);
    const accountStatus =
      body.accountStatus !== undefined
        ? requireEnum<"ACTIVE" | "SUSPENDED">(body, "accountStatus", ALLOWED_USER_STATUSES)
        : undefined;
    const globalRole = body.globalRole !== undefined ? parseRole(body.globalRole) : undefined;
    const revokeSessions = body.revokeSessions === true;
    const user = await store.manageUser(auth, userId, { accountStatus, globalRole, revokeSessions });
    return jsonResponse({ user }, 200, requestId);
  }

  // 5. Tenants & Subscriptions
  if (path === "/api/v1/tenants" && method === "POST") {
    const body = await parseJsonBody(request);
    const name = requireString(body, "name", 2, 120);
    const subscriptionTier = parseTier(body, "STANDARD");
    const countryCode = (optionalString(body, "countryCode", 4) || "ET").toUpperCase();
    const defaultCurrency =
      body.defaultCurrency !== undefined
        ? requireEnum<"ETB" | "USD" | "EUR">(body, "defaultCurrency", ALLOWED_CURRENCIES)
        : "ETB";

    const tenant = await store.createTenant(
      auth,
      { name, subscriptionTier, countryCode, defaultCurrency },
      idempotencyKey
    );
    return jsonResponse({ tenant }, 201, requestId);
  }

  if (path === "/api/v1/tenants" && method === "GET") {
    const tenants = await store.listTenants(auth);
    return jsonResponse({ tenants }, 200, requestId);
  }

  const tenantMatch = /^\/api\/v1\/tenants\/([^/]+)$/.exec(path);
  if (tenantMatch && method === "GET") {
    const tenantId = sanitizeIdentifier(decodeURIComponent(tenantMatch[1]!), "tenantId");
    const tenant = await store.getTenantById(auth, tenantId);
    const businesses = await store.listBusinesses(auth, tenantId);
    return jsonResponse({ tenant, businesses }, 200, requestId);
  }

  const tenantSubMatch = /^\/api\/v1\/tenants\/([^/]+)\/subscription$/.exec(path);
  if (tenantSubMatch && method === "PATCH") {
    const tenantId = sanitizeIdentifier(decodeURIComponent(tenantSubMatch[1]!), "tenantId");
    const body = await parseJsonBody(request);
    const tier = parseTier(body);
    const tenant = await store.updateTenantSubscription(auth, tenantId, tier);
    return jsonResponse({ tenant }, 200, requestId);
  }

  const reconcileMatch = /^\/api\/v1\/tenants\/([^/]+)\/reconcile$/.exec(path);
  if (reconcileMatch && method === "POST") {
    const tenantId = sanitizeIdentifier(decodeURIComponent(reconcileMatch[1]!), "tenantId");
    const body = await parseJsonBody(request);
    const schemaVersion = requireString(body, "schemaVersion", 2, 40);
    const ownerFirebaseUid = requireString(body, "ownerFirebaseUid", 2, 128);
    if (ownerFirebaseUid !== auth.firebaseUid && !auth.isPlatformAdmin) {
      throw new ValidationError("ownerFirebaseUid must match authenticated token subject.");
    }

    const rawBusinesses = Array.isArray(body.businesses) ? body.businesses : [];
    const rawBranches = Array.isArray(body.branches) ? body.branches : [];
    const rawCatalog = Array.isArray(body.catalogItems) ? body.catalogItems : [];
    const rawOrders = Array.isArray(body.orders) ? body.orders : [];

    const payload: ReconcileBundleInput = {
      schemaVersion,
      ownerFirebaseUid,
      businesses: rawBusinesses.map((entry) => {
        const b = requireObject(entry);
        return {
          id: sanitizeIdentifier(requireString(b, "id", 1, 128), "business.id"),
          idempotencyKey: requireString(b, "idempotencyKey", 4, 200),
          name: requireString(b, "name", 2, 120),
          category: parseCategory(b),
          branchCount: requireInteger(b, "branchCount", 1, 500),
          subscriptionTier: parseTier(b, "STANDARD"),
          approvalStatus:
            b.approvalStatus !== undefined
              ? requireEnum<"PENDING" | "APPROVED" | "SUSPENDED">(
                  b,
                  "approvalStatus",
                  ALLOWED_APPROVAL_STATUSES
                )
              : "PENDING",
          address: requireString(b, "address", 2, 240),
          phone: requireString(b, "phone", 4, 40),
          latitude: requireNumber(b, "latitude", -90, 90),
          longitude: requireNumber(b, "longitude", -180, 180),
          version: b.version !== undefined ? requireInteger(b, "version", 1, 1_000_000) : undefined
        };
      }),
      branches: rawBranches.map((entry) => {
        const br = requireObject(entry);
        return {
          id: sanitizeIdentifier(requireString(br, "id", 1, 128), "branch.id"),
          idempotencyKey: requireString(br, "idempotencyKey", 4, 200),
          businessId: sanitizeIdentifier(requireString(br, "businessId", 1, 128), "branch.businessId"),
          name: requireString(br, "name", 2, 120),
          address: requireString(br, "address", 2, 240),
          latitude: requireNumber(br, "latitude", -90, 90),
          longitude: requireNumber(br, "longitude", -180, 180),
          active: br.active !== false
        };
      }),
      catalogItems: rawCatalog.map((entry) => {
        const item = requireObject(entry);
        return {
          id: sanitizeIdentifier(requireString(item, "id", 1, 128), "catalogItem.id"),
          idempotencyKey: requireString(item, "idempotencyKey", 4, 200),
          businessId: sanitizeIdentifier(
            requireString(item, "businessId", 1, 128),
            "catalogItem.businessId"
          ),
          itemType: parseItemType(item),
          categoryName: requireString(item, "categoryName", 1, 80),
          name: requireString(item, "name", 2, 140),
          priceEtb: requireNumber(item, "priceEtb", 0, 100_000_000),
          sku: requireString(item, "sku", 1, 64),
          stockQty: requireInteger(item, "stockQty", 0, 10_000_000),
          available: item.available !== false,
          version:
            item.version !== undefined ? requireInteger(item, "version", 1, 1_000_000) : undefined
        };
      }),
      orders: rawOrders.map((entry) => {
        const ord = requireObject(entry);
        return {
          id: sanitizeIdentifier(requireString(ord, "id", 1, 128), "order.id"),
          idempotencyKey: requireString(ord, "idempotencyKey", 4, 200),
          businessId: sanitizeIdentifier(requireString(ord, "businessId", 1, 128), "order.businessId"),
          orderType: parseOrderType(ord),
          customerName: requireString(ord, "customerName", 1, 120),
          itemsSummary: requireString(ord, "itemsSummary", 1, 500),
          totalEtb: requireNumber(ord, "totalEtb", 0, 100_000_000),
          status:
            ord.status !== undefined
              ? requireEnum<OrderStatus>(ord, "status", ALLOWED_ORDER_STATUSES)
              : "PENDING",
          paymentMethod: parsePaymentMethod(ord),
          paymentStatus:
            ord.paymentStatus !== undefined
              ? requireEnum<"UNPAID" | "PENDING_VERIFICATION" | "RECORDED" | "REFUNDED">(
                  ord,
                  "paymentStatus",
                  ALLOWED_PAYMENT_STATUSES
                )
              : "UNPAID",
          txReference: optionalString(ord, "txReference", 120),
          version:
            ord.version !== undefined ? requireInteger(ord, "version", 1, 1_000_000) : undefined
        };
      })
    };

    const result = await store.reconcileTenant(auth, tenantId, payload, idempotencyKey);
    return jsonResponse(result, 200, requestId);
  }

  // 6. Businesses & Admin Approval
  if (path === "/api/v1/businesses" && method === "POST") {
    const body = await parseJsonBody(request);
    const tenantId = sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId");
    const business = await store.createBusiness(
      auth,
      {
        tenantId,
        name: requireString(body, "name", 2, 120),
        category: parseCategory(body),
        subscriptionTier: parseTier(body, "STANDARD"),
        address: requireString(body, "address", 2, 240),
        phone: requireString(body, "phone", 4, 40),
        latitude: requireNumber(body, "latitude", -90, 90),
        longitude: requireNumber(body, "longitude", -180, 180),
        storefrontHeadline: optionalString(body, "storefrontHeadline", 200)
      },
      idempotencyKey
    );
    return jsonResponse({ business }, 201, requestId);
  }

  if (path === "/api/v1/businesses" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const businesses = await store.listBusinesses(auth, tenantId);
    return jsonResponse({ businesses }, 200, requestId);
  }

  const bizUpdateMatch = /^\/api\/v1\/businesses\/([^/]+)$/.exec(path);
  if (bizUpdateMatch && method === "PATCH") {
    const businessId = sanitizeIdentifier(decodeURIComponent(bizUpdateMatch[1]!), "businessId");
    const body = await parseJsonBody(request);
    const business = await store.updateBusinessStorefront(auth, businessId, {
      storefrontTheme: body.storefrontTheme !== undefined ? optionalString(body, "storefrontTheme", 60) : undefined,
      storefrontHeadline: body.storefrontHeadline !== undefined ? optionalString(body, "storefrontHeadline", 200) : undefined,
      openingHours: body.openingHours !== undefined ? optionalString(body, "openingHours", 120) : undefined,
      orderingEnabled: optionalBoolean(body, "orderingEnabled"),
      bookingEnabled: optionalBoolean(body, "bookingEnabled"),
      subscriptionTier: body.subscriptionTier !== undefined ? parseTier(body) : undefined
    });
    return jsonResponse({ business }, 200, requestId);
  }

  const bizApprovalMatch = /^\/api\/v1\/businesses\/([^/]+)\/approval$/.exec(path);
  if (bizApprovalMatch && method === "PATCH") {
    const businessId = sanitizeIdentifier(decodeURIComponent(bizApprovalMatch[1]!), "businessId");
    const body = await parseJsonBody(request);
    const approvalStatus = requireEnum<"PENDING" | "APPROVED" | "SUSPENDED">(
      body,
      "approvalStatus",
      ALLOWED_APPROVAL_STATUSES
    );
    const business = await store.approveBusiness(auth, businessId, approvalStatus);
    return jsonResponse({ business }, 200, requestId);
  }

  // 7. Branches
  if (path === "/api/v1/branches" && method === "POST") {
    const body = await parseJsonBody(request);
    const branch = await store.createBranch(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        name: requireString(body, "name", 2, 120),
        address: requireString(body, "address", 2, 240),
        latitude: requireNumber(body, "latitude", -90, 90),
        longitude: requireNumber(body, "longitude", -180, 180)
      },
      idempotencyKey
    );
    return jsonResponse({ branch }, 201, requestId);
  }

  if (path === "/api/v1/branches" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const branches = await store.listBranches(auth, tenantId);
    return jsonResponse({ branches }, 200, requestId);
  }

  // 8. Employees & Invitations
  if (path === "/api/v1/employees/invite" && method === "POST") {
    const body = await parseJsonBody(request);
    const roleCode = parseRole(body.roleCode);
    if (!roleCode) throw new ValidationError("Field 'roleCode' is required.");
    const invitation = await store.inviteEmployee(auth, {
      tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
      businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
      branchId: optionalString(body, "branchId", 128),
      email: requireString(body, "email", 4, 120),
      fullName: requireString(body, "fullName", 2, 100),
      roleCode,
      phone: requireString(body, "phone", 4, 40)
    });
    return jsonResponse({ invitation }, 201, requestId);
  }

  if (path === "/api/v1/employees/accept" && method === "POST") {
    const body = await parseJsonBody(request);
    const inviteCode = requireString(body, "inviteCode", 4, 64);
    const employee = await store.acceptEmployeeInvite(auth, inviteCode);
    return jsonResponse({ employee }, 200, requestId);
  }

  if (path === "/api/v1/employees" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const employees = await store.listEmployees(auth, tenantId);
    return jsonResponse({ employees }, 200, requestId);
  }

  const empShiftMatch = /^\/api\/v1\/employees\/([^/]+)\/shift$/.exec(path);
  if (empShiftMatch && method === "PATCH") {
    const employeeId = sanitizeIdentifier(decodeURIComponent(empShiftMatch[1]!), "employeeId");
    const body = await parseJsonBody(request);
    const shiftStatus = requireEnum<"ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE">(
      body,
      "shiftStatus",
      ALLOWED_SHIFT_STATUSES
    );
    const employee = await store.updateEmployeeShift(auth, employeeId, shiftStatus);
    return jsonResponse({ employee }, 200, requestId);
  }

  // 9. Products, Inventory & Marketplace Discovery
  if (path === "/api/v1/products" && method === "POST") {
    const body = await parseJsonBody(request);
    const product = await store.createProduct(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        branchId: optionalString(body, "branchId", 128),
        itemType: parseItemType(body),
        categoryName: requireString(body, "categoryName", 1, 80),
        name: requireString(body, "name", 2, 140),
        description: optionalString(body, "description", 500),
        priceEtb: requireNumber(body, "priceEtb", 0, 100_000_000),
        sku: requireString(body, "sku", 1, 64),
        stockQty: requireInteger(body, "stockQty", 0, 10_000_000),
        lowStockThreshold:
          body.lowStockThreshold !== undefined
            ? requireInteger(body, "lowStockThreshold", 0, 100_000)
            : 5
      },
      idempotencyKey
    );
    return jsonResponse({ product }, 201, requestId);
  }

  if (path === "/api/v1/products" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const businessId = url.searchParams.get("businessId")
      ? sanitizeIdentifier(url.searchParams.get("businessId")!, "businessId")
      : undefined;
    const products = await store.listProducts(auth, tenantId, businessId);
    return jsonResponse({ products }, 200, requestId);
  }

  if (path === "/api/v1/marketplace" && method === "GET") {
    const listings = await store.listMarketplace(auth);
    return jsonResponse({ listings }, 200, requestId);
  }

  // 10. Orders & Status Transitions
  if (path === "/api/v1/orders" && method === "POST") {
    const body = await parseJsonBody(request);
    const order = await store.createOrder(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        branchId: optionalString(body, "branchId", 128),
        orderType: parseOrderType(body),
        customerName: requireString(body, "customerName", 1, 120),
        tableOrRoomRef: optionalString(body, "tableOrRoomRef", 80),
        paymentMethod: parsePaymentMethod(body),
        txReference: optionalString(body, "txReference", 120),
        items: parseOrderItems(body)
      },
      idempotencyKey
    );
    return jsonResponse({ order }, 201, requestId);
  }

  if (path === "/api/v1/orders" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const orders = await store.listOrders(auth, tenantId);
    return jsonResponse({ orders }, 200, requestId);
  }

  const orderStatusMatch = /^\/api\/v1\/orders\/([^/]+)\/status$/.exec(path);
  if (orderStatusMatch && method === "PATCH") {
    const orderId = sanitizeIdentifier(decodeURIComponent(orderStatusMatch[1]!), "orderId");
    const body = await parseJsonBody(request);
    const status = requireEnum<OrderStatus>(body, "status", ALLOWED_ORDER_STATUSES);
    const order = await store.updateOrderStatus(auth, orderId, status);
    return jsonResponse({ order }, 200, requestId);
  }

  // 11. Payments (Client submissions stay PENDING_VERIFICATION; server webhooks verify; authorized refunds)
  if (path === "/api/v1/payments" && method === "POST") {
    const body = await parseJsonBody(request);
    const forgedStatus =
      typeof body.verificationStatus === "string"
        ? body.verificationStatus.trim().toUpperCase()
        : typeof body.status === "string"
          ? body.status.trim().toUpperCase()
          : "";
    if (forgedStatus === "VERIFIED" || forgedStatus === "RECORDED") {
      throw new ForbiddenError(
        "Clients cannot set payment status to VERIFIED. Server-side provider webhook verification is required.",
        "CLIENT_PAYMENT_VERIFICATION_FORBIDDEN"
      );
    }

    const currencyCode =
      body.currencyCode !== undefined
        ? requireEnum<"ETB" | "USD" | "EUR">(body, "currencyCode", ALLOWED_CURRENCIES)
        : "ETB";
    const payment = await store.recordPayment(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        orderId: sanitizeIdentifier(requireString(body, "orderId", 2, 128), "orderId"),
        amountEtb: requireNumber(body, "amountEtb", 0.01, 100_000_000),
        currencyCode,
        paymentMethod: parsePaymentMethod(body),
        txReference: requireString(body, "txReference", 2, 120)
      },
      idempotencyKey
    );
    return jsonResponse({ payment }, 201, requestId);
  }

  if (path === "/api/v1/payments" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const payments = await store.listPayments(auth, tenantId);
    return jsonResponse({ payments }, 200, requestId);
  }

  const refundMatch = /^\/api\/v1\/payments\/([^/]+)\/refund$/.exec(path);
  if (refundMatch && method === "POST") {
    const paymentId = sanitizeIdentifier(decodeURIComponent(refundMatch[1]!), "paymentId");
    const body = await parseJsonBody(request);
    const reason = requireString(body, "reason", 3, 300);
    const payment = await store.refundPayment(auth, paymentId, reason);
    return jsonResponse({ payment }, 200, requestId);
  }

  if (path === "/api/v1/product-categories" && method === "POST") {
    const body = await parseJsonBody(request);
    const category = await store.createProductCategory(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        name: requireString(body, "name", 1, 80),
        sortOrder: body.sortOrder !== undefined ? requireInteger(body, "sortOrder", 0, 10000) : 0
      },
      idempotencyKey
    );
    return jsonResponse({ category }, 201, requestId);
  }

  if (path === "/api/v1/product-categories" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const businessId = url.searchParams.get("businessId")
      ? sanitizeIdentifier(url.searchParams.get("businessId")!, "businessId")
      : undefined;
    const categories = await store.listProductCategories(auth, tenantId, businessId);
    return jsonResponse({ categories }, 200, requestId);
  }

  const productStockMatch = /^\/api\/v1\/products\/([^/]+)\/stock$/.exec(path);
  if (productStockMatch && method === "PATCH") {
    const productId = sanitizeIdentifier(decodeURIComponent(productStockMatch[1]!), "productId");
    const body = await parseJsonBody(request);
    const deltaQty = requireInteger(body, "deltaQty", -100000, 100000);
    if (deltaQty === 0) throw new ValidationError("Field 'deltaQty' must be non-zero.");
    const reason = optionalString(body, "reason", 80) || "MANUAL_RESTOCK";
    const product = await store.adjustProductStock(auth, productId, { deltaQty, reason });
    return jsonResponse({ product }, 200, requestId);
  }

  // 12. Customers CRM
  if (path === "/api/v1/customers" && method === "POST") {
    const body = await parseJsonBody(request);
    const customer = await store.createCustomer(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        fullName: requireString(body, "fullName", 2, 120),
        phone: optionalString(body, "phone", 40),
        email: optionalString(body, "email", 120)
      },
      idempotencyKey
    );
    return jsonResponse({ customer }, 201, requestId);
  }

  if (path === "/api/v1/customers" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const customers = await store.listCustomers(auth, tenantId);
    return jsonResponse({ customers }, 200, requestId);
  }

  // 13. QR Codes & Touchpoint Scans
  if (path === "/api/v1/qr-codes" && method === "POST") {
    const body = await parseJsonBody(request);
    const qrCode = await store.createQrCode(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        targetType: parseQrTargetType(body),
        label: requireString(body, "label", 1, 100)
      },
      idempotencyKey
    );
    return jsonResponse({ qrCode }, 201, requestId);
  }

  if (path === "/api/v1/qr-codes" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const businessId = url.searchParams.get("businessId")
      ? sanitizeIdentifier(url.searchParams.get("businessId")!, "businessId")
      : undefined;
    const qrCodes = await store.listQrCodes(auth, tenantId, businessId);
    return jsonResponse({ qrCodes }, 200, requestId);
  }

  const qrScanMatch = /^\/api\/v1\/qr-codes\/([^/]+)\/scan$/.exec(path);
  if (qrScanMatch && method === "POST") {
    const qrId = sanitizeIdentifier(decodeURIComponent(qrScanMatch[1]!), "qrId");
    const qrCode = await store.recordQrScan(auth, qrId);
    return jsonResponse({ qrCode }, 200, requestId);
  }

  // 14. Marketing Campaigns & Loyalty
  if (path === "/api/v1/campaigns" && method === "POST") {
    const body = await parseJsonBody(request);
    const campaign = await store.createCampaign(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        title: requireString(body, "title", 2, 120),
        promoCode: requireString(body, "promoCode", 2, 40),
        discountPercent: requireInteger(body, "discountPercent", 0, 100),
        loyaltyPointsBonus:
          body.loyaltyPointsBonus !== undefined
            ? requireInteger(body, "loyaltyPointsBonus", 0, 100000)
            : 25,
        channel: parseCampaignChannel(body)
      },
      idempotencyKey
    );
    return jsonResponse({ campaign }, 201, requestId);
  }

  if (path === "/api/v1/campaigns" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const businessId = url.searchParams.get("businessId")
      ? sanitizeIdentifier(url.searchParams.get("businessId")!, "businessId")
      : undefined;
    const campaigns = await store.listCampaigns(auth, tenantId, businessId);
    return jsonResponse({ campaigns }, 200, requestId);
  }

  // 15. Support Tickets
  if (path === "/api/v1/tickets" && method === "POST") {
    const body = await parseJsonBody(request);
    const ticket = await store.createSupportTicket(
      auth,
      {
        tenantId: sanitizeIdentifier(requireString(body, "tenantId", 2, 128), "tenantId"),
        businessId: sanitizeIdentifier(requireString(body, "businessId", 2, 128), "businessId"),
        subject: requireString(body, "subject", 2, 140),
        message: requireString(body, "message", 2, 1000),
        priority: parseTicketPriority(body)
      },
      idempotencyKey
    );
    return jsonResponse({ ticket }, 201, requestId);
  }

  if (path === "/api/v1/tickets" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const tickets = await store.listSupportTickets(auth, tenantId);
    return jsonResponse({ tickets }, 200, requestId);
  }

  const ticketStatusMatch = /^\/api\/v1\/tickets\/([^/]+)\/status$/.exec(path);
  if (ticketStatusMatch && method === "PATCH") {
    const ticketId = sanitizeIdentifier(decodeURIComponent(ticketStatusMatch[1]!), "ticketId");
    const body = await parseJsonBody(request);
    const status = parseTicketStatus(body);
    const ticket = await store.updateSupportTicketStatus(auth, ticketId, status);
    return jsonResponse({ ticket }, 200, requestId);
  }

  // 16. Enterprise Reports & Audit Logs
  if (path === "/api/v1/reports/summary" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const summary = await store.getReportsSummary(auth, tenantId);
    return jsonResponse({ summary }, 200, requestId);
  }

  if (path === "/api/v1/audit-logs" && method === "GET") {
    const tenantId = url.searchParams.get("tenantId")
      ? sanitizeIdentifier(url.searchParams.get("tenantId")!, "tenantId")
      : undefined;
    const auditLogs = await store.listAuditLogs(auth, tenantId);
    return jsonResponse({ auditLogs }, 200, requestId);
  }

  throw new NotFoundError(`Route '${method} ${path}' not found.`);
}
