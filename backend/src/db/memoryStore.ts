import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError
} from "../errors.js";
import { resolvePaymentProviderAdapter, VerifiedProviderWebhook } from "../payments/providers.js";
import {
  assertRoleAllowed,
  assertTenantAccess,
  EMPLOYEE_ASSIGNABLE_ROLES,
  MARKETING_WRITE_ROLES,
  maxBranchesForTier,
  ORDER_STATUS_WRITE_ROLES,
  PAYMENT_REFUND_ROLES,
  PAYMENT_SUBMIT_ROLES,
  PRIVILEGED_ADMIN_ROLES,
  PRODUCT_WRITE_ROLES,
  resolveSafeRequestedRole,
  SUPPORT_WRITE_ROLES,
  TENANT_WRITE_ROLES
} from "../security/rbac.js";
import {
  AccountRole,
  AuditLogEntry,
  AuthContext,
  BranchRecord,
  BusinessRecord,
  CampaignRecord,
  CustomerRecord,
  EmployeeInvitationRecord,
  EmployeeRecord,
  MarketplaceListing,
  OrderRecord,
  OrderStatus,
  PaymentRecord,
  ProductCategoryRecord,
  ProductRecord,
  QrCodeRecord,
  ReportsSummary,
  SubscriptionTier,
  SupportTicketRecord,
  TenantRecord,
  TicketStatus,
  UserRecord,
  VerifiedFirebaseToken
} from "../types.js";
import { roundMoney, slugify } from "../validation/validators.js";
import {
  AdjustProductStockInput,
  AdminManageUserInput,
  AmalDataStore,
  CreateBranchInput,
  CreateBusinessInput,
  CreateCampaignInput,
  CreateCustomerInput,
  CreateOrderInput,
  CreatePaymentInput,
  CreateProductCategoryInput,
  CreateProductInput,
  CreateQrCodeInput,
  CreateSupportTicketInput,
  CreateTenantInput,
  HealthStatus,
  InviteEmployeeInput,
  ReconcileBundleInput,
  ReconcileResult,
  UpdateBusinessStorefrontInput,
  WebhookProcessResult
} from "./store.js";

interface StateSnapshot {
  users: Map<string, UserRecord>;
  tenants: Map<string, TenantRecord>;
  businesses: Map<string, BusinessRecord>;
  branches: Map<string, BranchRecord>;
  employees: Map<string, EmployeeRecord>;
  invitations: Map<string, EmployeeInvitationRecord>;
  memberships: Array<{ userId: string; tenantId: string; roleCode: AccountRole; active: boolean }>;
  productCategories: Map<string, ProductCategoryRecord>;
  products: Map<string, ProductRecord>;
  customers: Map<string, CustomerRecord>;
  orders: Map<string, OrderRecord>;
  orderItems: Array<{ orderId: string; productId: string; quantity: number }>;
  payments: Map<string, PaymentRecord>;
  qrCodes: Map<string, QrCodeRecord>;
  campaigns: Map<string, CampaignRecord>;
  tickets: Map<string, SupportTicketRecord>;
  webhookEvents: Map<string, { paymentId: string }>;
  auditLogs: AuditLogEntry[];
  idempotency: Map<string, { ownerUserId: string; tenantId: string; responseJson: string }>;
}

/**
 * Transactional in-memory reference store mirroring PostgreSQL/RLS semantics for unit suites
 * alongside the real PostgreSQL WASM (PGlite) integration tests against NeonDataStore.
 */
export class TransactionalMemoryDataStore implements AmalDataStore {
  private state: StateSnapshot = {
    users: new Map(),
    tenants: new Map(),
    businesses: new Map(),
    branches: new Map(),
    employees: new Map(),
    invitations: new Map(),
    memberships: [],
    productCategories: new Map(),
    products: new Map(),
    customers: new Map(),
    orders: new Map(),
    orderItems: [],
    payments: new Map(),
    qrCodes: new Map(),
    campaigns: new Map(),
    tickets: new Map(),
    webhookEvents: new Map(),
    auditLogs: [],
    idempotency: new Map()
  };

  private cloneState(src: StateSnapshot): StateSnapshot {
    return {
      users: new Map(Array.from(src.users.entries()).map(([k, v]) => [k, { ...v }])),
      tenants: new Map(Array.from(src.tenants.entries()).map(([k, v]) => [k, { ...v }])),
      businesses: new Map(Array.from(src.businesses.entries()).map(([k, v]) => [k, { ...v }])),
      branches: new Map(Array.from(src.branches.entries()).map(([k, v]) => [k, { ...v }])),
      employees: new Map(Array.from(src.employees.entries()).map(([k, v]) => [k, { ...v }])),
      invitations: new Map(Array.from(src.invitations.entries()).map(([k, v]) => [k, { ...v }])),
      memberships: src.memberships.map((m) => ({ ...m })),
      productCategories: new Map(Array.from(src.productCategories.entries()).map(([k, v]) => [k, { ...v }])),
      products: new Map(Array.from(src.products.entries()).map(([k, v]) => [k, { ...v }])),
      customers: new Map(Array.from(src.customers.entries()).map(([k, v]) => [k, { ...v }])),
      orders: new Map(Array.from(src.orders.entries()).map(([k, v]) => [k, { ...v }])),
      orderItems: src.orderItems.map((i) => ({ ...i })),
      payments: new Map(Array.from(src.payments.entries()).map(([k, v]) => [k, { ...v }])),
      qrCodes: new Map(Array.from(src.qrCodes.entries()).map(([k, v]) => [k, { ...v }])),
      campaigns: new Map(Array.from(src.campaigns.entries()).map(([k, v]) => [k, { ...v }])),
      tickets: new Map(Array.from(src.tickets.entries()).map(([k, v]) => [k, { ...v }])),
      webhookEvents: new Map(Array.from(src.webhookEvents.entries()).map(([k, v]) => [k, { ...v }])),
      auditLogs: src.auditLogs.map((a) => ({ ...a })),
      idempotency: new Map(Array.from(src.idempotency.entries()).map(([k, v]) => [k, { ...v }]))
    };
  }

  private async runInTransaction<T>(fn: (txState: StateSnapshot) => T): Promise<T> {
    const working = this.cloneState(this.state);
    const result = fn(working);
    this.state = working;
    return result;
  }

  private recordAudit(tx: StateSnapshot, params: Omit<AuditLogEntry, "id" | "createdAt">): void {
    tx.auditLogs.unshift({
      id: `aud_${crypto.randomUUID().slice(0, 12)}`,
      createdAt: new Date().toISOString(),
      ...params
    });
  }

  async checkHealth(): Promise<HealthStatus> {
    return { database: "connected", latencyMs: 1 };
  }

  async resolveOrSyncUserSession(
    token: VerifiedFirebaseToken,
    bootstrapEmail: string | undefined,
    requestedRole?: AccountRole,
    languageCode?: "EN" | "AM" | "OM",
    currencyCode?: "ETB" | "USD" | "EUR"
  ): Promise<{ user: UserRecord; auth: AuthContext }> {
    return this.runInTransaction((tx) => {
      const existing = Array.from(tx.users.values()).find((u) => u.firebaseUid === token.uid);
      if (existing && token.issuedAt < existing.minTokenIat) {
        throw new UnauthorizedError("Session token has been revoked. Please sign in again.", "TOKEN_REVOKED");
      }
      const safeRole = resolveSafeRequestedRole(
        requestedRole,
        existing?.globalRole,
        token.email,
        token.emailVerified,
        bootstrapEmail
      );
      const now = new Date().toISOString();
      let user: UserRecord;
      if (!existing) {
        user = {
          id: crypto.randomUUID(),
          firebaseUid: token.uid,
          email: token.email,
          emailVerified: token.emailVerified,
          displayName: (token.name || token.email || "AMAL Partner").slice(0, 80),
          globalRole: safeRole,
          languageCode: languageCode ?? "EN",
          currencyCode: currencyCode ?? "ETB",
          accountStatus: "ACTIVE",
          loyaltyPoints: 0,
          minTokenIat: 0,
          createdAt: now,
          updatedAt: now
        };
        tx.users.set(user.id, user);
        this.recordAudit(tx, {
          tenantId: null,
          ownerUserId: user.id,
          actorFirebaseUid: token.uid,
          actorRole: safeRole,
          action: "USER_PROVISIONED",
          targetType: "USER",
          targetId: user.id,
          details: "Unified Firebase identity provisioned"
        });
      } else {
        user = {
          ...existing,
          globalRole: safeRole,
          languageCode: languageCode ?? existing.languageCode,
          currencyCode: currencyCode ?? existing.currencyCode,
          email: token.email ?? existing.email,
          emailVerified: token.emailVerified,
          updatedAt: now
        };
        tx.users.set(user.id, user);
      }
      if (user.accountStatus === "SUSPENDED") {
        throw new ForbiddenError("Account is suspended.", "ACCOUNT_SUSPENDED");
      }
      const tenantIds = Array.from(tx.tenants.values())
        .filter((t) => t.ownerUserId === user.id)
        .map((t) => t.id);
      const memberTenantIds = Array.from(
        new Set(tx.memberships.filter((m) => m.userId === user.id && m.active).map((m) => m.tenantId))
      );

      const auth: AuthContext = {
        userId: user.id,
        firebaseUid: user.firebaseUid,
        email: user.email,
        emailVerified: user.emailVerified,
        displayName: user.displayName,
        globalRole: user.globalRole,
        isPlatformAdmin: PRIVILEGED_ADMIN_ROLES.has(user.globalRole),
        tenantIds,
        memberTenantIds
      };
      return { user, auth };
    });
  }

  async listUsers(auth: AuthContext): Promise<UserRecord[]> {
    if (!auth.isPlatformAdmin) {
      throw new ForbiddenError("Platform admin privileges required.", "ADMIN_REQUIRED");
    }
    return Array.from(this.state.users.values());
  }

  async manageUser(auth: AuthContext, userId: string, input: AdminManageUserInput): Promise<UserRecord> {
    if (!auth.isPlatformAdmin) {
      throw new ForbiddenError("Platform admin privileges required.", "ADMIN_REQUIRED");
    }
    return this.runInTransaction((tx) => {
      const existing = tx.users.get(userId);
      if (!existing) throw new NotFoundError(`User '${userId}' not found.`);
      if (input.globalRole === "PLATFORM_SUPER_ADMIN" && auth.globalRole !== "PLATFORM_SUPER_ADMIN") {
        throw new ForbiddenError("Only PLATFORM_SUPER_ADMIN can assign super-admin privileges.", "PRIVILEGE_ESCALATION_BLOCKED");
      }
      const updated: UserRecord = {
        ...existing,
        accountStatus: input.accountStatus ?? existing.accountStatus,
        globalRole: input.globalRole ?? existing.globalRole,
        minTokenIat: input.revokeSessions ? Math.floor(Date.now() / 1000) + 1 : existing.minTokenIat,
        updatedAt: new Date().toISOString()
      };
      tx.users.set(userId, updated);
      this.recordAudit(tx, {
        tenantId: null,
        ownerUserId: updated.id,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "ADMIN_USER_UPDATED",
        targetType: "USER",
        targetId: updated.id,
        details: `status=${updated.accountStatus}, role=${updated.globalRole}`
      });
      return updated;
    });
  }

  async createTenant(auth: AuthContext, input: CreateTenantInput, idempotencyKey?: string): Promise<TenantRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_tenant");
    return this.runInTransaction((tx) => {
      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.ownerUserId === auth.userId) {
          return JSON.parse(cached.responseJson) as TenantRecord;
        }
      }
      const now = new Date().toISOString();
      const tenant: TenantRecord = {
        id: `ten_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        ownerUserId: auth.userId,
        name: input.name,
        slug: `${slugify(input.name)}-${crypto.randomUUID().slice(0, 6)}`,
        subscriptionTier: input.subscriptionTier,
        status: "ACTIVE",
        countryCode: input.countryCode,
        defaultCurrency: input.defaultCurrency,
        version: 1,
        createdAt: now,
        updatedAt: now
      };
      tx.tenants.set(tenant.id, tenant);
      this.recordAudit(tx, {
        tenantId: tenant.id,
        ownerUserId: auth.userId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "TENANT_CREATED",
        targetType: "TENANT",
        targetId: tenant.id,
        details: `Created tenant ${tenant.name}`
      });
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, {
          ownerUserId: auth.userId,
          tenantId: tenant.id,
          responseJson: JSON.stringify(tenant)
        });
      }
      return tenant;
    });
  }

  async listTenants(auth: AuthContext): Promise<TenantRecord[]> {
    return Array.from(this.state.tenants.values()).filter(
      (t) => auth.isPlatformAdmin || t.ownerUserId === auth.userId || auth.memberTenantIds.includes(t.id)
    );
  }

  async getTenantById(auth: AuthContext, tenantId: string): Promise<TenantRecord> {
    const tenant = this.state.tenants.get(tenantId);
    if (!tenant) throw new NotFoundError(`Tenant '${tenantId}' not found.`);
    assertTenantAccess(auth, tenant.ownerUserId, tenant.id);
    return tenant;
  }

  async updateTenantSubscription(
    auth: AuthContext,
    tenantId: string,
    subscriptionTier: SubscriptionTier
  ): Promise<TenantRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "update_subscription");
    return this.runInTransaction((tx) => {
      const tenant = tx.tenants.get(tenantId);
      if (!tenant) throw new NotFoundError(`Tenant '${tenantId}' not found.`);
      assertTenantAccess(auth, tenant.ownerUserId, tenant.id);
      const updated: TenantRecord = {
        ...tenant,
        subscriptionTier,
        version: tenant.version + 1,
        updatedAt: new Date().toISOString()
      };
      tx.tenants.set(tenantId, updated);
      this.recordAudit(tx, {
        tenantId,
        ownerUserId: tenant.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "SUBSCRIPTION_UPDATED",
        targetType: "TENANT",
        targetId: tenantId,
        details: `Subscription tier updated to ${subscriptionTier}`
      });
      return updated;
    });
  }

  async reconcileTenant(
    auth: AuthContext,
    tenantId: string,
    payload: ReconcileBundleInput,
    idempotencyKey?: string
  ): Promise<ReconcileResult> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "reconcile_tenant");
    return this.runInTransaction((tx) => {
      const tenant = tx.tenants.get(tenantId);
      if (!tenant) throw new NotFoundError(`Tenant '${tenantId}' not found.`);
      assertTenantAccess(auth, tenant.ownerUserId, tenant.id);

      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.tenantId === tenantId) {
          return JSON.parse(cached.responseJson) as ReconcileResult;
        }
      }

      let insertedCount = 0;
      let skippedIdempotentCount = 0;
      const conflicts: ReconcileResult["conflicts"] = [];
      const now = new Date().toISOString();

      for (const biz of payload.businesses) {
        if (tx.idempotency.has(biz.idempotencyKey)) {
          skippedIdempotentCount++;
          continue;
        }
        const existing = tx.businesses.get(biz.id);
        if (existing && biz.version !== undefined && biz.version < existing.version) {
          conflicts.push({ entityType: "BUSINESS", entityId: biz.id, reason: "Stale client version", serverVersion: existing.version });
          continue;
        }
        if (!existing) {
          tx.businesses.set(biz.id, {
            id: biz.id,
            tenantId,
            ownerUserId: tenant.ownerUserId,
            name: biz.name,
            category: biz.category,
            branchCount: biz.branchCount,
            subscriptionTier: biz.subscriptionTier,
            approvalStatus: auth.isPlatformAdmin ? biz.approvalStatus : "PENDING",
            address: biz.address,
            phone: biz.phone,
            latitude: biz.latitude,
            longitude: biz.longitude,
            storefrontTheme: "FOREST_GOLD",
            storefrontHeadline: null,
            openingHours: null,
            orderingEnabled: true,
            bookingEnabled: biz.category === "HOTEL" || biz.category === "SERVICE",
            version: 1,
            createdAt: now,
            updatedAt: now
          });
        }
        tx.idempotency.set(biz.idempotencyKey, { ownerUserId: tenant.ownerUserId, tenantId, responseJson: "{}" });
        insertedCount++;
      }

      for (const item of payload.catalogItems) {
        if (tx.idempotency.has(item.idempotencyKey)) {
          skippedIdempotentCount++;
          continue;
        }
        if (!tx.products.has(item.id)) {
          tx.products.set(item.id, {
            id: item.id,
            tenantId,
            businessId: item.businessId,
            branchId: null,
            ownerUserId: tenant.ownerUserId,
            itemType: item.itemType,
            categoryName: item.categoryName,
            name: item.name,
            description: null,
            priceEtb: roundMoney(item.priceEtb),
            sku: item.sku.toUpperCase(),
            stockQty: item.stockQty,
            lowStockThreshold: 5,
            available: item.available,
            approved: true,
            version: 1,
            createdAt: now,
            updatedAt: now
          });
        }
        tx.idempotency.set(item.idempotencyKey, { ownerUserId: tenant.ownerUserId, tenantId, responseJson: "{}" });
        insertedCount++;
      }

      for (const ord of payload.orders) {
        if (tx.idempotency.has(ord.idempotencyKey)) {
          skippedIdempotentCount++;
          continue;
        }
        if (!tx.orders.has(ord.id)) {
          tx.orders.set(ord.id, {
            id: ord.id,
            tenantId,
            businessId: ord.businessId,
            branchId: null,
            ownerUserId: tenant.ownerUserId,
            createdByUserId: auth.userId,
            orderType: ord.orderType,
            customerName: ord.customerName,
            tableOrRoomRef: null,
            itemsSummary: ord.itemsSummary,
            totalEtb: roundMoney(ord.totalEtb),
            status: ord.status,
            paymentMethod: ord.paymentMethod,
            paymentStatus: ord.paymentStatus === "UNPAID" ? "UNPAID" : "PENDING_VERIFICATION",
            txReference: ord.txReference,
            deliveryAgentName: null,
            version: 1,
            createdAt: now,
            updatedAt: now
          });
        }
        tx.idempotency.set(ord.idempotencyKey, { ownerUserId: tenant.ownerUserId, tenantId, responseJson: "{}" });
        insertedCount++;
      }

      const result: ReconcileResult = {
        accepted: conflicts.length === 0,
        insertedCount,
        skippedIdempotentCount,
        conflicts,
        message: `Reconciled ${insertedCount} records (${skippedIdempotentCount} idempotent skips, ${conflicts.length} conflicts).`
      };
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, { ownerUserId: auth.userId, tenantId, responseJson: JSON.stringify(result) });
      }
      return result;
    });
  }

  async createBusiness(auth: AuthContext, input: CreateBusinessInput, idempotencyKey?: string): Promise<BusinessRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_business");
    return this.runInTransaction((tx) => {
      const tenant = tx.tenants.get(input.tenantId);
      if (!tenant) throw new NotFoundError(`Tenant '${input.tenantId}' not found.`);
      assertTenantAccess(auth, tenant.ownerUserId, tenant.id);

      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.tenantId === tenant.id) {
          return JSON.parse(cached.responseJson) as BusinessRecord;
        }
      }

      const now = new Date().toISOString();
      const biz: BusinessRecord = {
        id: `biz_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: tenant.id,
        ownerUserId: tenant.ownerUserId,
        name: input.name,
        category: input.category,
        branchCount: 1,
        subscriptionTier: input.subscriptionTier,
        approvalStatus: auth.isPlatformAdmin ? "APPROVED" : "PENDING",
        address: input.address,
        phone: input.phone,
        latitude: input.latitude,
        longitude: input.longitude,
        storefrontTheme: "FOREST_GOLD",
        storefrontHeadline: input.storefrontHeadline,
        openingHours: "07:00 - 22:00",
        orderingEnabled: true,
        bookingEnabled: input.category === "HOTEL" || input.category === "SERVICE",
        version: 1,
        createdAt: now,
        updatedAt: now
      };
      tx.businesses.set(biz.id, biz);
      const mainBranch: BranchRecord = {
        id: `br_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: tenant.id,
        businessId: biz.id,
        ownerUserId: tenant.ownerUserId,
        name: `${biz.name} — Main Branch`,
        address: biz.address,
        latitude: biz.latitude,
        longitude: biz.longitude,
        active: true,
        createdAt: now,
        updatedAt: now
      };
      tx.branches.set(mainBranch.id, mainBranch);

      this.recordAudit(tx, {
        tenantId: tenant.id,
        ownerUserId: tenant.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "BUSINESS_CREATED",
        targetType: "BUSINESS",
        targetId: biz.id,
        details: `Created business ${biz.name}`
      });
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, { ownerUserId: auth.userId, tenantId: tenant.id, responseJson: JSON.stringify(biz) });
      }
      return biz;
    });
  }

  async listBusinesses(auth: AuthContext, tenantId?: string): Promise<BusinessRecord[]> {
    return Array.from(this.state.businesses.values()).filter(
      (b) =>
        (auth.isPlatformAdmin || b.ownerUserId === auth.userId || auth.memberTenantIds.includes(b.tenantId)) &&
        (!tenantId || b.tenantId === tenantId)
    );
  }

  async approveBusiness(
    auth: AuthContext,
    businessId: string,
    approvalStatus: "PENDING" | "APPROVED" | "SUSPENDED"
  ): Promise<BusinessRecord> {
    if (!auth.isPlatformAdmin) {
      throw new ForbiddenError("Only platform administrators can approve or suspend businesses.", "ADMIN_REQUIRED");
    }
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(businessId);
      if (!biz) throw new NotFoundError(`Business '${businessId}' not found.`);
      const updated: BusinessRecord = {
        ...biz,
        approvalStatus,
        version: biz.version + 1,
        updatedAt: new Date().toISOString()
      };
      tx.businesses.set(businessId, updated);
      this.recordAudit(tx, {
        tenantId: updated.tenantId,
        ownerUserId: updated.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: `BUSINESS_${approvalStatus}`,
        targetType: "BUSINESS",
        targetId: updated.id,
        details: `Admin updated ${updated.name} approval status to ${approvalStatus}`
      });
      return updated;
    });
  }

  async createBranch(auth: AuthContext, input: CreateBranchInput, idempotencyKey?: string): Promise<BranchRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_branch");
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz || biz.tenantId !== input.tenantId) {
        throw new NotFoundError(`Business '${input.businessId}' not found in tenant '${input.tenantId}'.`);
      }
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.tenantId === biz.tenantId) {
          return JSON.parse(cached.responseJson) as BranchRecord;
        }
      }

      const tenant = tx.tenants.get(input.tenantId);
      const maxBranches = maxBranchesForTier(tenant?.subscriptionTier ?? "STANDARD");
      const currentBranches = Array.from(tx.branches.values()).filter((br) => br.tenantId === input.tenantId).length;
      if (currentBranches >= maxBranches) {
        throw new ForbiddenError(
          `Subscription limit reached (${currentBranches}/${maxBranches} branches).`,
          "SUBSCRIPTION_LIMIT_REACHED"
        );
      }

      const now = new Date().toISOString();
      const branch: BranchRecord = {
        id: `br_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: biz.tenantId,
        businessId: biz.id,
        ownerUserId: biz.ownerUserId,
        name: input.name,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        active: true,
        createdAt: now,
        updatedAt: now
      };
      tx.branches.set(branch.id, branch);
      tx.businesses.set(biz.id, { ...biz, branchCount: biz.branchCount + 1, updatedAt: now });
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, { ownerUserId: auth.userId, tenantId: biz.tenantId, responseJson: JSON.stringify(branch) });
      }
      return branch;
    });
  }

  async listBranches(auth: AuthContext, tenantId?: string): Promise<BranchRecord[]> {
    return Array.from(this.state.branches.values()).filter(
      (b) =>
        (auth.isPlatformAdmin || b.ownerUserId === auth.userId || auth.memberTenantIds.includes(b.tenantId)) &&
        (!tenantId || b.tenantId === tenantId)
    );
  }

  async inviteEmployee(auth: AuthContext, input: InviteEmployeeInput): Promise<EmployeeInvitationRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "invite_employee");
    if (!EMPLOYEE_ASSIGNABLE_ROLES.has(input.roleCode)) {
      throw new ForbiddenError(`Role '${input.roleCode}' cannot be assigned through invitations.`, "PRIVILEGE_ESCALATION_BLOCKED");
    }
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz || biz.tenantId !== input.tenantId) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      const invite: EmployeeInvitationRecord = {
        id: `inv_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: biz.tenantId,
        businessId: biz.id,
        branchId: input.branchId,
        ownerUserId: biz.ownerUserId,
        inviteCode: `AMAL-${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`,
        email: input.email.toLowerCase(),
        fullName: input.fullName,
        roleCode: input.roleCode,
        phone: input.phone,
        status: "PENDING",
        acceptedByUserId: null,
        createdAt: new Date().toISOString(),
        acceptedAt: null
      };
      tx.invitations.set(invite.id, invite);
      this.recordAudit(tx, {
        tenantId: biz.tenantId,
        ownerUserId: biz.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "EMPLOYEE_INVITED",
        targetType: "EMPLOYEE_INVITATION",
        targetId: invite.id,
        details: `Invited ${invite.fullName} (${invite.roleCode})`
      });
      return invite;
    });
  }

  async acceptEmployeeInvite(auth: AuthContext, inviteCode: string): Promise<EmployeeRecord> {
    return this.runInTransaction((tx) => {
      const invite = Array.from(tx.invitations.values()).find(
        (i) => i.inviteCode === inviteCode.trim().toUpperCase()
      );
      if (!invite) throw new NotFoundError("Employee invitation code not found.");
      if (invite.status !== "PENDING") throw new ConflictError(`Invitation is already ${invite.status}.`);
      if (auth.email && invite.email.toLowerCase() !== auth.email.toLowerCase()) {
        throw new ForbiddenError("Invitation email does not match authenticated account.", "INVITE_EMAIL_MISMATCH");
      }

      const now = new Date().toISOString();
      const employee: EmployeeRecord = {
        id: `emp_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: invite.tenantId,
        businessId: invite.businessId,
        branchId: invite.branchId,
        ownerUserId: invite.ownerUserId,
        userId: auth.userId,
        fullName: invite.fullName,
        roleCode: invite.roleCode,
        phone: invite.phone,
        shiftStatus: "ON_SHIFT",
        createdAt: now,
        updatedAt: now
      };
      tx.employees.set(employee.id, employee);
      tx.memberships.push({
        userId: auth.userId,
        tenantId: invite.tenantId,
        roleCode: invite.roleCode,
        active: true
      });
      const usr = tx.users.get(auth.userId);
      if (usr && !auth.isPlatformAdmin) {
        tx.users.set(auth.userId, { ...usr, globalRole: invite.roleCode, updatedAt: now });
      }
      tx.invitations.set(invite.id, {
        ...invite,
        status: "ACCEPTED",
        acceptedByUserId: auth.userId,
        acceptedAt: now
      });
      return employee;
    });
  }

  async listEmployees(auth: AuthContext, tenantId?: string): Promise<EmployeeRecord[]> {
    return Array.from(this.state.employees.values()).filter(
      (e) =>
        (auth.isPlatformAdmin || e.ownerUserId === auth.userId || e.userId === auth.userId || auth.memberTenantIds.includes(e.tenantId)) &&
        (!tenantId || e.tenantId === tenantId)
    );
  }

  async updateEmployeeShift(
    auth: AuthContext,
    employeeId: string,
    shiftStatus: "ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE"
  ): Promise<EmployeeRecord> {
    return this.runInTransaction((tx) => {
      const emp = tx.employees.get(employeeId);
      if (!emp) throw new NotFoundError(`Employee '${employeeId}' not found.`);
      if (emp.userId !== auth.userId) {
        assertTenantAccess(auth, emp.ownerUserId, emp.tenantId);
      }
      const updated = { ...emp, shiftStatus, updatedAt: new Date().toISOString() };
      tx.employees.set(employeeId, updated);
      return updated;
    });
  }

  async createProduct(auth: AuthContext, input: CreateProductInput, idempotencyKey?: string): Promise<ProductRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "create_product");
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz || biz.tenantId !== input.tenantId) {
        throw new NotFoundError(`Business '${input.businessId}' not found in tenant '${input.tenantId}'.`);
      }
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.tenantId === biz.tenantId) {
          return JSON.parse(cached.responseJson) as ProductRecord;
        }
      }

      const normalizedSku = input.sku.trim().toUpperCase();
      const dup = Array.from(tx.products.values()).find(
        (p) => p.ownerUserId === biz.ownerUserId && p.sku === normalizedSku
      );
      if (dup) throw new ConflictError(`SKU '${normalizedSku}' already exists.`);

      const now = new Date().toISOString();
      const prod: ProductRecord = {
        id: `prod_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: biz.tenantId,
        businessId: biz.id,
        branchId: input.branchId,
        ownerUserId: biz.ownerUserId,
        itemType: input.itemType,
        categoryName: input.categoryName,
        name: input.name,
        description: input.description,
        priceEtb: roundMoney(input.priceEtb),
        sku: normalizedSku,
        stockQty: input.stockQty,
        lowStockThreshold: input.lowStockThreshold,
        available: input.stockQty > 0,
        approved: true,
        version: 1,
        createdAt: now,
        updatedAt: now
      };
      tx.products.set(prod.id, prod);
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, { ownerUserId: auth.userId, tenantId: biz.tenantId, responseJson: JSON.stringify(prod) });
      }
      return prod;
    });
  }

  async listProducts(auth: AuthContext, tenantId?: string, businessId?: string): Promise<ProductRecord[]> {
    return Array.from(this.state.products.values()).filter(
      (p) =>
        (auth.isPlatformAdmin || p.ownerUserId === auth.userId || auth.memberTenantIds.includes(p.tenantId)) &&
        (!tenantId || p.tenantId === tenantId) &&
        (!businessId || p.businessId === businessId)
    );
  }

  async listMarketplace(_auth: AuthContext): Promise<MarketplaceListing[]> {
    const listings: MarketplaceListing[] = [];
    for (const product of this.state.products.values()) {
      const biz = this.state.businesses.get(product.businessId);
      if (biz && biz.approvalStatus === "APPROVED" && biz.orderingEnabled && product.available && product.approved) {
        listings.push({
          product,
          businessName: biz.name,
          businessCategory: biz.category,
          address: biz.address,
          latitude: biz.latitude,
          longitude: biz.longitude
        });
      }
    }
    return listings;
  }

  async createOrder(auth: AuthContext, input: CreateOrderInput, idempotencyKey?: string): Promise<OrderRecord> {
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz || biz.tenantId !== input.tenantId) {
        throw new NotFoundError(`Business '${input.businessId}' not found in tenant '${input.tenantId}'.`);
      }
      const isInsider =
        auth.isPlatformAdmin ||
        auth.userId === biz.ownerUserId ||
        auth.tenantIds.includes(biz.tenantId) ||
        auth.memberTenantIds.includes(biz.tenantId);

      if (!isInsider && (biz.approvalStatus !== "APPROVED" || !biz.orderingEnabled)) {
        throw new ForbiddenError("Customers can only order from approved, ordering-enabled businesses.", "BUSINESS_NOT_APPROVED");
      }

      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.tenantId === biz.tenantId) {
          return JSON.parse(cached.responseJson) as OrderRecord;
        }
      }

      let serverTotal = 0;
      const summaryParts: string[] = [];

      for (const item of input.items) {
        const product = tx.products.get(item.productId);
        if (!product || product.businessId !== biz.id) {
          throw new ValidationError(`Product '${item.productId}' does not belong to business '${biz.id}'.`);
        }
        if (!product.available || product.stockQty < item.quantity) {
          throw new ConflictError(`Insufficient stock for '${product.name}'.`);
        }
        const lineTotal = roundMoney(product.priceEtb * item.quantity);
        serverTotal = roundMoney(serverTotal + lineTotal);
        summaryParts.push(`${item.quantity}x ${product.name}`);

        const nextStock = product.stockQty - item.quantity;
        tx.products.set(product.id, {
          ...product,
          stockQty: nextStock,
          available: nextStock > 0,
          version: product.version + 1,
          updatedAt: new Date().toISOString()
        });
      }

      const now = new Date().toISOString();
      const order: OrderRecord = {
        id: `ord_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: biz.tenantId,
        businessId: biz.id,
        branchId: input.branchId,
        ownerUserId: biz.ownerUserId,
        createdByUserId: auth.userId,
        orderType: input.orderType,
        customerName: input.customerName,
        tableOrRoomRef: input.tableOrRoomRef,
        itemsSummary: summaryParts.join(", ").slice(0, 500),
        totalEtb: serverTotal,
        status: "PENDING",
        paymentMethod: input.paymentMethod,
        paymentStatus:
          input.paymentMethod === "CASH"
            ? "UNPAID"
            : input.txReference
              ? "PENDING_VERIFICATION"
              : "UNPAID",
        txReference: input.txReference,
        deliveryAgentName: null,
        version: 1,
        createdAt: now,
        updatedAt: now
      };
      tx.orders.set(order.id, order);
      for (const item of input.items) {
        tx.orderItems.push({ orderId: order.id, productId: item.productId, quantity: item.quantity });
      }
      this.recordAudit(tx, {
        tenantId: biz.tenantId,
        ownerUserId: biz.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "ORDER_CREATED",
        targetType: "ORDER",
        targetId: order.id,
        details: `Order ${order.id} created for ${order.totalEtb} ETB`
      });
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, { ownerUserId: auth.userId, tenantId: biz.tenantId, responseJson: JSON.stringify(order) });
      }
      return order;
    });
  }

  async listOrders(auth: AuthContext, tenantId?: string): Promise<OrderRecord[]> {
    return Array.from(this.state.orders.values()).filter(
      (o) =>
        (auth.isPlatformAdmin ||
          o.ownerUserId === auth.userId ||
          o.createdByUserId === auth.userId ||
          auth.memberTenantIds.includes(o.tenantId)) &&
        (!tenantId || o.tenantId === tenantId)
    );
  }

  async updateOrderStatus(auth: AuthContext, orderId: string, status: OrderStatus): Promise<OrderRecord> {
    assertRoleAllowed(auth, ORDER_STATUS_WRITE_ROLES, "update_order_status");
    return this.runInTransaction((tx) => {
      const ord = tx.orders.get(orderId);
      if (!ord) throw new NotFoundError(`Order '${orderId}' not found.`);
      assertTenantAccess(auth, ord.ownerUserId, ord.tenantId);

      if ((ord.status === "COMPLETED" || ord.status === "CANCELLED") && !auth.isPlatformAdmin) {
        throw new ConflictError(`Order '${orderId}' is already in terminal state '${ord.status}'.`);
      }

      const now = new Date().toISOString();
      if (status === "CANCELLED" && ord.status !== "CANCELLED") {
        for (const line of tx.orderItems.filter((i) => i.orderId === ord.id)) {
          const prod = tx.products.get(line.productId);
          if (prod) {
            const nextStock = prod.stockQty + line.quantity;
            tx.products.set(prod.id, { ...prod, stockQty: nextStock, available: nextStock > 0, updatedAt: now });
          }
        }
      }

      const updated: OrderRecord = { ...ord, status, version: ord.version + 1, updatedAt: now };
      tx.orders.set(orderId, updated);
      this.recordAudit(tx, {
        tenantId: updated.tenantId,
        ownerUserId: updated.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "ORDER_STATUS_UPDATED",
        targetType: "ORDER",
        targetId: updated.id,
        details: `Order status changed from ${ord.status} to ${status}`
      });
      return updated;
    });
  }

  async recordPayment(auth: AuthContext, input: CreatePaymentInput, idempotencyKey?: string): Promise<PaymentRecord> {
    assertRoleAllowed(auth, PAYMENT_SUBMIT_ROLES, "submit_payment");
    return this.runInTransaction((tx) => {
      const ord = tx.orders.get(input.orderId);
      if (!ord || ord.tenantId !== input.tenantId) {
        throw new NotFoundError(`Order '${input.orderId}' not found in tenant '${input.tenantId}'.`);
      }
      const canAccess =
        auth.isPlatformAdmin ||
        ord.ownerUserId === auth.userId ||
        ord.createdByUserId === auth.userId ||
        auth.tenantIds.includes(ord.tenantId) ||
        auth.memberTenantIds.includes(ord.tenantId);
      if (!canAccess) {
        throw new ForbiddenError("Cross-tenant access denied: caller does not own or place this order.", "CROSS_TENANT_FORBIDDEN");
      }

      if (idempotencyKey) {
        const cached = tx.idempotency.get(idempotencyKey);
        if (cached && cached.tenantId === ord.tenantId) {
          return JSON.parse(cached.responseJson) as PaymentRecord;
        }
      }

      if (
        ord.paymentStatus === "PENDING_VERIFICATION" ||
        ord.paymentStatus === "RECORDED" ||
        ord.paymentStatus === "REFUNDED"
      ) {
        throw new ConflictError(`Order payment is already ${ord.paymentStatus}.`);
      }
      const activePay = Array.from(tx.payments.values()).find(
        (p) =>
          p.orderId === ord.id &&
          (p.verificationStatus === "PENDING_VERIFICATION" ||
            p.verificationStatus === "VERIFIED" ||
            p.verificationStatus === "REFUNDED")
      );
      if (activePay) {
        throw new ConflictError(
          `Order '${ord.id}' already has an active or settled payment (${activePay.verificationStatus}).`
        );
      }
      if (ord.status === "CANCELLED") {
        throw new ConflictError("Cannot submit payment for a cancelled order.");
      }

      const expectedTotal = roundMoney(ord.totalEtb);
      const submittedAmount = roundMoney(input.amountEtb);
      if (Math.abs(expectedTotal - submittedAmount) > 0.01) {
        throw new ValidationError(
          `Payment amount (${submittedAmount}) does not match authoritative order total (${expectedTotal}).`,
          { expectedTotal, submittedAmount }
        );
      }

      const dupTx = Array.from(tx.payments.values()).find((p) => p.txReference === input.txReference);
      if (dupTx) {
        throw new ConflictError(`Transaction reference '${input.txReference}' has already been submitted.`);
      }

      const now = new Date().toISOString();
      const payment: PaymentRecord = {
        id: `pay_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        tenantId: ord.tenantId,
        orderId: ord.id,
        ownerUserId: ord.ownerUserId,
        createdByUserId: auth.userId,
        amountEtb: submittedAmount,
        currencyCode: input.currencyCode,
        paymentMethod: input.paymentMethod,
        txReference: input.txReference,
        verificationStatus: "PENDING_VERIFICATION",
        verifiedByUserId: null,
        provider: null,
        providerEventId: null,
        verifiedAt: null,
        refundedAt: null,
        refundedByUserId: null,
        refundReason: null,
        createdAt: now,
        updatedAt: now
      };
      tx.payments.set(payment.id, payment);
      tx.orders.set(ord.id, {
        ...ord,
        paymentStatus: "PENDING_VERIFICATION",
        paymentMethod: input.paymentMethod,
        txReference: input.txReference,
        version: ord.version + 1,
        updatedAt: now
      });
      this.recordAudit(tx, {
        tenantId: ord.tenantId,
        ownerUserId: ord.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "PAYMENT_SUBMITTED_PENDING_VERIFICATION",
        targetType: "PAYMENT",
        targetId: payment.id,
        details: `Submitted ${payment.amountEtb} ${payment.currencyCode} (${payment.paymentMethod}, ref=${payment.txReference}) awaiting provider verification`
      });
      if (idempotencyKey) {
        tx.idempotency.set(idempotencyKey, { ownerUserId: auth.userId, tenantId: ord.tenantId, responseJson: JSON.stringify(payment) });
      }
      return payment;
    });
  }

  async listPayments(auth: AuthContext, tenantId?: string): Promise<PaymentRecord[]> {
    return Array.from(this.state.payments.values()).filter(
      (p) =>
        (auth.isPlatformAdmin ||
          p.ownerUserId === auth.userId ||
          p.createdByUserId === auth.userId ||
          auth.memberTenantIds.includes(p.tenantId)) &&
        (!tenantId || p.tenantId === tenantId)
    );
  }

  async verifyPaymentWebhook(webhook: VerifiedProviderWebhook): Promise<WebhookProcessResult> {
    const adapter = resolvePaymentProviderAdapter(webhook.provider);
    return this.runInTransaction((tx) => {
      const eventKey = `${webhook.provider}:${webhook.eventId}`;
      const existingEv = tx.webhookEvents.get(eventKey);
      if (existingEv) {
        const pay = tx.payments.get(existingEv.paymentId);
        if (!pay) throw new NotFoundError("Payment referenced by webhook event no longer exists.");
        const ord = tx.orders.get(pay.orderId);
        return {
          idempotentReplay: true,
          payment: pay,
          orderPaymentStatus: ord?.paymentStatus ?? "PENDING_VERIFICATION"
        };
      }

      const pay = Array.from(tx.payments.values()).find((p) => p.txReference === webhook.txReference);
      if (!pay) throw new NotFoundError(`Payment with txReference '${webhook.txReference}' not found.`);

      if (!adapter.acceptedMethods.has(pay.paymentMethod)) {
        throw new ValidationError(`Provider '${webhook.provider}' cannot verify '${pay.paymentMethod}'.`);
      }
      if (Math.abs(pay.amountEtb - webhook.amountEtb) > 0.01 || pay.currencyCode !== webhook.currencyCode) {
        this.recordAudit(tx, {
          tenantId: pay.tenantId,
          ownerUserId: pay.ownerUserId,
          actorFirebaseUid: `provider:${webhook.provider}`,
          actorRole: "PAYMENT_PROVIDER_WEBHOOK",
          action: "PAYMENT_WEBHOOK_AMOUNT_MISMATCH",
          targetType: "PAYMENT",
          targetId: pay.id,
          details: `Expected ${pay.amountEtb} ${pay.currencyCode}, received ${webhook.amountEtb} ${webhook.currencyCode}`
        });
        throw new ValidationError("Webhook amount or currency mismatch.");
      }

      if (pay.verificationStatus === "VERIFIED") {
        tx.webhookEvents.set(eventKey, { paymentId: pay.id });
        return { idempotentReplay: true, payment: pay, orderPaymentStatus: "RECORDED" };
      }

      const now = new Date().toISOString();
      const nextStatus = webhook.status === "SUCCESS" ? "VERIFIED" : "REJECTED";
      const nextOrderPayStatus = webhook.status === "SUCCESS" ? "RECORDED" : "UNPAID";
      const updatedPay: PaymentRecord = {
        ...pay,
        verificationStatus: nextStatus,
        provider: webhook.provider,
        providerEventId: webhook.eventId,
        verifiedAt: webhook.status === "SUCCESS" ? now : pay.verifiedAt,
        updatedAt: now
      };
      tx.payments.set(pay.id, updatedPay);

      const ord = tx.orders.get(pay.orderId);
      if (ord) {
        tx.orders.set(ord.id, {
          ...ord,
          paymentStatus: nextOrderPayStatus,
          status: nextOrderPayStatus === "RECORDED" && ord.status === "PENDING" ? "CONFIRMED" : ord.status,
          version: ord.version + 1,
          updatedAt: now
        });
      }
      tx.webhookEvents.set(eventKey, { paymentId: pay.id });
      this.recordAudit(tx, {
        tenantId: pay.tenantId,
        ownerUserId: pay.ownerUserId,
        actorFirebaseUid: `provider:${webhook.provider}`,
        actorRole: "PAYMENT_PROVIDER_WEBHOOK",
        action: webhook.status === "SUCCESS" ? "PAYMENT_VERIFIED_BY_PROVIDER" : "PAYMENT_REJECTED_BY_PROVIDER",
        targetType: "PAYMENT",
        targetId: pay.id,
        details: `${webhook.provider} event ${webhook.eventId}`
      });

      return { idempotentReplay: false, payment: updatedPay, orderPaymentStatus: nextOrderPayStatus };
    });
  }

  async refundPayment(auth: AuthContext, paymentId: string, reason: string): Promise<PaymentRecord> {
    assertRoleAllowed(auth, PAYMENT_REFUND_ROLES, "refund_payment");
    return this.runInTransaction((tx) => {
      const pay = tx.payments.get(paymentId);
      if (!pay) throw new NotFoundError(`Payment '${paymentId}' not found.`);
      assertTenantAccess(auth, pay.ownerUserId, pay.tenantId);

      if (pay.verificationStatus !== "VERIFIED") {
        throw new ConflictError(`Only VERIFIED payments can be refunded (current status: '${pay.verificationStatus}').`);
      }

      const now = new Date().toISOString();
      const refunded: PaymentRecord = {
        ...pay,
        verificationStatus: "REFUNDED",
        refundedAt: now,
        refundedByUserId: auth.userId,
        refundReason: reason.slice(0, 300),
        updatedAt: now
      };
      tx.payments.set(paymentId, refunded);
      const ord = tx.orders.get(pay.orderId);
      if (ord) {
        tx.orders.set(ord.id, { ...ord, paymentStatus: "REFUNDED", version: ord.version + 1, updatedAt: now });
      }
      this.recordAudit(tx, {
        tenantId: pay.tenantId,
        ownerUserId: pay.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "PAYMENT_REFUNDED",
        targetType: "PAYMENT",
        targetId: pay.id,
        details: `Refunded ${pay.amountEtb} ${pay.currencyCode}. Reason: ${reason.slice(0, 200)}`
      });
      return refunded;
    });
  }

  async updateBusinessStorefront(
    auth: AuthContext,
    businessId: string,
    input: UpdateBusinessStorefrontInput
  ): Promise<BusinessRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "update_business_storefront");
    return this.runInTransaction((tx) => {
      const existing = tx.businesses.get(businessId);
      if (!existing) throw new NotFoundError(`Business '${businessId}' not found.`);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);

      const now = new Date().toISOString();
      const updated: BusinessRecord = {
        ...existing,
        storefrontTheme: input.storefrontTheme !== undefined ? input.storefrontTheme : existing.storefrontTheme,
        storefrontHeadline: input.storefrontHeadline !== undefined ? input.storefrontHeadline : existing.storefrontHeadline,
        openingHours: input.openingHours !== undefined ? input.openingHours : existing.openingHours,
        orderingEnabled: input.orderingEnabled !== undefined ? input.orderingEnabled : existing.orderingEnabled,
        bookingEnabled: input.bookingEnabled !== undefined ? input.bookingEnabled : existing.bookingEnabled,
        subscriptionTier: input.subscriptionTier ?? existing.subscriptionTier,
        version: existing.version + 1,
        updatedAt: now
      };
      tx.businesses.set(businessId, updated);
      this.recordAudit(tx, {
        tenantId: existing.tenantId,
        ownerUserId: existing.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "BUSINESS_STOREFRONT_UPDATED",
        targetType: "BUSINESS",
        targetId: existing.id,
        details: `Updated storefront & settings for ${existing.name}`
      });
      return updated;
    });
  }

  async createProductCategory(
    auth: AuthContext,
    input: CreateProductCategoryInput
  ): Promise<ProductCategoryRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "create_product_category");
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      const existing = Array.from(tx.productCategories.values()).find(
        (c) => c.businessId === biz.id && c.name.toLowerCase() === input.name.toLowerCase()
      );
      if (existing) {
        const updated = { ...existing, sortOrder: input.sortOrder };
        tx.productCategories.set(existing.id, updated);
        return updated;
      }
      const created: ProductCategoryRecord = {
        id: `pcat_${crypto.randomUUID().slice(0, 12)}`,
        tenantId: biz.tenantId,
        businessId: biz.id,
        ownerUserId: biz.ownerUserId,
        name: input.name,
        sortOrder: input.sortOrder,
        createdAt: new Date().toISOString()
      };
      tx.productCategories.set(created.id, created);
      return created;
    });
  }

  async listProductCategories(
    auth: AuthContext,
    tenantId?: string,
    businessId?: string
  ): Promise<ProductCategoryRecord[]> {
    return Array.from(this.state.productCategories.values()).filter(
      (c) =>
        (auth.isPlatformAdmin || c.ownerUserId === auth.userId || auth.memberTenantIds.includes(c.tenantId)) &&
        (!tenantId || c.tenantId === tenantId) &&
        (!businessId || c.businessId === businessId)
    );
  }

  async adjustProductStock(
    auth: AuthContext,
    productId: string,
    input: AdjustProductStockInput
  ): Promise<ProductRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "adjust_product_stock");
    return this.runInTransaction((tx) => {
      const existing = tx.products.get(productId);
      if (!existing) throw new NotFoundError(`Product '${productId}' not found.`);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);
      const nextQty = existing.stockQty + input.deltaQty;
      if (nextQty < 0) {
        throw new ConflictError(`Stock adjustment would leave '${existing.name}' below zero.`);
      }
      const updated: ProductRecord = {
        ...existing,
        stockQty: nextQty,
        version: existing.version + 1,
        updatedAt: new Date().toISOString()
      };
      tx.products.set(productId, updated);
      this.recordAudit(tx, {
        tenantId: existing.tenantId,
        ownerUserId: existing.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "PRODUCT_STOCK_ADJUSTED",
        targetType: "PRODUCT",
        targetId: existing.id,
        details: `${existing.name}: ${existing.stockQty} -> ${nextQty} (${input.reason})`
      });
      return updated;
    });
  }

  async createCustomer(
    auth: AuthContext,
    input: CreateCustomerInput
  ): Promise<CustomerRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_customer");
    return this.runInTransaction((tx) => {
      const tenant = tx.tenants.get(input.tenantId);
      if (!tenant) throw new NotFoundError(`Tenant '${input.tenantId}' not found.`);
      assertTenantAccess(auth, tenant.ownerUserId, tenant.id);
      const now = new Date().toISOString();
      const customer: CustomerRecord = {
        id: `cust_${crypto.randomUUID().slice(0, 12)}`,
        tenantId: tenant.id,
        ownerUserId: tenant.ownerUserId,
        userId: null,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email,
        loyaltyPoints: 0,
        createdAt: now,
        updatedAt: now
      };
      tx.customers.set(customer.id, customer);
      this.recordAudit(tx, {
        tenantId: tenant.id,
        ownerUserId: tenant.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "CUSTOMER_CREATED",
        targetType: "CUSTOMER",
        targetId: customer.id,
        details: `Added CRM customer ${customer.fullName}`
      });
      return customer;
    });
  }

  async listCustomers(auth: AuthContext, tenantId?: string): Promise<CustomerRecord[]> {
    return Array.from(this.state.customers.values()).filter(
      (c) =>
        (auth.isPlatformAdmin || c.ownerUserId === auth.userId || auth.memberTenantIds.includes(c.tenantId)) &&
        (!tenantId || c.tenantId === tenantId)
    );
  }

  async createQrCode(auth: AuthContext, input: CreateQrCodeInput): Promise<QrCodeRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "create_qr_code");
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);
      const id = `qr_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      const qr: QrCodeRecord = {
        id,
        tenantId: biz.tenantId,
        businessId: biz.id,
        ownerUserId: biz.ownerUserId,
        targetType: input.targetType,
        label: input.label,
        destinationUri: `amal://scan/${biz.id}/${input.targetType.toLowerCase()}/${id}`,
        scanCount: 0,
        active: true,
        createdAt: now,
        updatedAt: now
      };
      tx.qrCodes.set(id, qr);
      this.recordAudit(tx, {
        tenantId: biz.tenantId,
        ownerUserId: biz.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "QR_CODE_CREATED",
        targetType: "QR_CODE",
        targetId: qr.id,
        details: `Generated ${qr.targetType} QR '${qr.label}'`
      });
      return qr;
    });
  }

  async listQrCodes(auth: AuthContext, tenantId?: string, businessId?: string): Promise<QrCodeRecord[]> {
    return Array.from(this.state.qrCodes.values()).filter(
      (q) =>
        (auth.isPlatformAdmin || q.ownerUserId === auth.userId || auth.memberTenantIds.includes(q.tenantId)) &&
        (!tenantId || q.tenantId === tenantId) &&
        (!businessId || q.businessId === businessId)
    );
  }

  async recordQrScan(_auth: AuthContext, qrId: string): Promise<QrCodeRecord> {
    return this.runInTransaction((tx) => {
      const existing = tx.qrCodes.get(qrId);
      if (!existing || !existing.active) throw new NotFoundError(`Active QR code '${qrId}' not found.`);
      const updated: QrCodeRecord = {
        ...existing,
        scanCount: existing.scanCount + 1,
        updatedAt: new Date().toISOString()
      };
      tx.qrCodes.set(qrId, updated);
      return updated;
    });
  }

  async createCampaign(auth: AuthContext, input: CreateCampaignInput): Promise<CampaignRecord> {
    assertRoleAllowed(auth, MARKETING_WRITE_ROLES, "create_campaign");
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);
      const id = `cmp_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      const campaign: CampaignRecord = {
        id,
        tenantId: biz.tenantId,
        businessId: biz.id,
        ownerUserId: biz.ownerUserId,
        title: input.title,
        promoCode: input.promoCode.toUpperCase(),
        discountPercent: input.discountPercent,
        loyaltyPointsBonus: input.loyaltyPointsBonus,
        channel: input.channel,
        status: "ACTIVE",
        redemptionsCount: 0,
        createdAt: now,
        updatedAt: now
      };
      tx.campaigns.set(id, campaign);
      this.recordAudit(tx, {
        tenantId: biz.tenantId,
        ownerUserId: biz.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "CAMPAIGN_CREATED",
        targetType: "CAMPAIGN",
        targetId: campaign.id,
        details: `Created ${campaign.channel} promo ${campaign.promoCode} (${campaign.discountPercent}% off)`
      });
      return campaign;
    });
  }

  async listCampaigns(auth: AuthContext, tenantId?: string, businessId?: string): Promise<CampaignRecord[]> {
    return Array.from(this.state.campaigns.values()).filter(
      (c) =>
        (auth.isPlatformAdmin || c.ownerUserId === auth.userId || auth.memberTenantIds.includes(c.tenantId)) &&
        (!tenantId || c.tenantId === tenantId) &&
        (!businessId || c.businessId === businessId)
    );
  }

  async createSupportTicket(
    auth: AuthContext,
    input: CreateSupportTicketInput
  ): Promise<SupportTicketRecord> {
    assertRoleAllowed(auth, SUPPORT_WRITE_ROLES, "create_support_ticket");
    return this.runInTransaction((tx) => {
      const biz = tx.businesses.get(input.businessId);
      if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);
      const id = `tkt_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      const ticket: SupportTicketRecord = {
        id,
        tenantId: biz.tenantId,
        businessId: biz.id,
        ownerUserId: biz.ownerUserId,
        subject: input.subject,
        message: input.message,
        priority: input.priority,
        status: "OPEN",
        createdAt: now,
        updatedAt: now
      };
      tx.tickets.set(id, ticket);
      this.recordAudit(tx, {
        tenantId: biz.tenantId,
        ownerUserId: biz.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "SUPPORT_TICKET_CREATED",
        targetType: "SUPPORT_TICKET",
        targetId: ticket.id,
        details: `Opened ticket: ${ticket.subject}`
      });
      return ticket;
    });
  }

  async listSupportTickets(auth: AuthContext, tenantId?: string): Promise<SupportTicketRecord[]> {
    return Array.from(this.state.tickets.values()).filter(
      (t) =>
        (auth.isPlatformAdmin || t.ownerUserId === auth.userId || auth.memberTenantIds.includes(t.tenantId)) &&
        (!tenantId || t.tenantId === tenantId)
    );
  }

  async updateSupportTicketStatus(
    auth: AuthContext,
    ticketId: string,
    status: TicketStatus
  ): Promise<SupportTicketRecord> {
    assertRoleAllowed(auth, SUPPORT_WRITE_ROLES, "update_support_ticket");
    return this.runInTransaction((tx) => {
      const existing = tx.tickets.get(ticketId);
      if (!existing) throw new NotFoundError(`Support ticket '${ticketId}' not found.`);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);
      const updated: SupportTicketRecord = {
        ...existing,
        status,
        updatedAt: new Date().toISOString()
      };
      tx.tickets.set(ticketId, updated);
      this.recordAudit(tx, {
        tenantId: existing.tenantId,
        ownerUserId: existing.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "SUPPORT_TICKET_STATUS_UPDATED",
        targetType: "SUPPORT_TICKET",
        targetId: existing.id,
        details: `Ticket status -> ${status}`
      });
      return updated;
    });
  }

  async getReportsSummary(auth: AuthContext, tenantId?: string): Promise<ReportsSummary> {
    const orders = await this.listOrders(auth, tenantId);
    const payments = await this.listPayments(auth, tenantId);
    const products = await this.listProducts(auth, tenantId);
    const employees = await this.listEmployees(auth, tenantId);
    const customers = await this.listCustomers(auth, tenantId);
    const qrCodes = await this.listQrCodes(auth, tenantId);
    const tickets = await this.listSupportTickets(auth, tenantId);
    return {
      tenantId: tenantId ?? null,
      grossRevenueEtb: roundMoney(orders.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.totalEtb, 0)),
      verifiedPaymentsEtb: roundMoney(payments.filter((p) => p.verificationStatus === "VERIFIED").reduce((s, p) => s + p.amountEtb, 0)),
      pendingPaymentsEtb: roundMoney(payments.filter((p) => p.verificationStatus === "PENDING_VERIFICATION").reduce((s, p) => s + p.amountEtb, 0)),
      refundedPaymentsEtb: roundMoney(payments.filter((p) => p.verificationStatus === "REFUNDED").reduce((s, p) => s + p.amountEtb, 0)),
      totalOrders: orders.length,
      activeOrders: orders.filter((o) => o.status !== "COMPLETED" && o.status !== "CANCELLED").length,
      completedOrders: orders.filter((o) => o.status === "COMPLETED").length,
      lowStockCount: products.filter((p) => p.itemType === "PRODUCT" && p.stockQty <= p.lowStockThreshold).length,
      activeEmployeesCount: employees.filter((e) => e.shiftStatus === "ON_SHIFT").length,
      totalCustomersCount: customers.length,
      totalQrScans: qrCodes.reduce((s, q) => s + q.scanCount, 0),
      openTicketsCount: tickets.filter((t) => t.status === "OPEN" || t.status === "IN_PROGRESS").length
    };
  }

  async listAuditLogs(auth: AuthContext, tenantId?: string): Promise<AuditLogEntry[]> {
    return this.state.auditLogs.filter(
      (a) =>
        (auth.isPlatformAdmin || a.ownerUserId === auth.userId || (a.tenantId && auth.memberTenantIds.includes(a.tenantId))) &&
        (!tenantId || a.tenantId === tenantId)
    );
  }
}
