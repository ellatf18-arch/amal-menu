import { Pool } from "@neondatabase/serverless";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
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
  maxProductsForTier,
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
  mapAuditLogRow,
  mapBranchRow,
  mapBusinessRow,
  mapCampaignRow,
  mapCustomerRow,
  mapEmployeeInviteRow,
  mapEmployeeRow,
  mapOrderRow,
  mapPaymentRow,
  mapProductCategoryRow,
  mapProductRow,
  mapQrCodeRow,
  mapSupportTicketRow,
  mapTenantRow,
  mapUserRow
} from "./mappers.js";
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

export interface SqlQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount?: number | null;
}

export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<SqlQueryResult<T>>;
  release(): void;
}

export interface SqlPool {
  connect(): Promise<SqlClient>;
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<SqlQueryResult<T>>;
}

export class NeonDataStore implements AmalDataStore {
  private pool: SqlPool | null = null;

  constructor(
    private readonly databaseUrl: string | undefined,
    injectedPool?: SqlPool
  ) {
    if (injectedPool) {
      this.pool = injectedPool;
    }
  }

  private getPool(): SqlPool {
    if (this.pool) return this.pool;
    if (!this.databaseUrl || !this.databaseUrl.trim()) {
      throw new ServiceUnavailableError(
        "Neon DATABASE_URL is not configured on this worker.",
        "DATABASE_NOT_CONFIGURED"
      );
    }
    this.pool = new Pool({
      connectionString: this.databaseUrl,
      max: 5,
      idleTimeoutMillis: 15000,
      connectionTimeoutMillis: 10000
    }) as unknown as SqlPool;
    return this.pool;
  }

  private async withTransaction<T>(
    auth: AuthContext | null,
    fn: (client: SqlClient) => Promise<T>,
    scope = ""
  ): Promise<T> {
    const client = await this.getPool().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT set_config('app.current_user_id', $1, true), set_config('app.current_role', $2, true), set_config('app.current_scope', $3, true)",
        [auth?.userId ?? "", auth?.globalRole ?? "", scope]
      );
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private async writeAuditLog(
    client: SqlClient,
    params: {
      tenantId: string | null;
      ownerUserId: string;
      actorFirebaseUid: string;
      actorRole: string;
      action: string;
      targetType: string;
      targetId: string;
      details: string;
    }
  ): Promise<void> {
    await client.query(
      `INSERT INTO amal_audit_logs
       (tenant_id, owner_user_id, actor_firebase_uid, actor_role, action, target_type, target_id, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        params.tenantId,
        params.ownerUserId,
        params.actorFirebaseUid,
        params.actorRole,
        params.action,
        params.targetType,
        params.targetId,
        params.details.slice(0, 500)
      ]
    );
  }

  async checkHealth(): Promise<HealthStatus> {
    if (!this.pool && (!this.databaseUrl || !this.databaseUrl.trim())) {
      return { database: "unconfigured", latencyMs: null };
    }
    const start = Date.now();
    try {
      const pool = this.getPool();
      await pool.query("SELECT 1");
      return { database: "connected", latencyMs: Date.now() - start };
    } catch {
      return { database: "error", latencyMs: Date.now() - start };
    }
  }

  async resolveOrSyncUserSession(
    token: VerifiedFirebaseToken,
    bootstrapEmail: string | undefined,
    requestedRole?: AccountRole,
    languageCode?: "EN" | "AM" | "OM",
    currencyCode?: "ETB" | "USD" | "EUR"
  ): Promise<{ user: UserRecord; auth: AuthContext }> {
    return this.withTransaction(
      null,
      async (client) => {
        const existingRes = await client.query<Record<string, unknown>>(
          "SELECT * FROM amal_users WHERE firebase_uid = $1 LIMIT 1",
          [token.uid]
        );
      const existingRow = existingRes.rows[0];
      const existingUser = existingRow ? mapUserRow(existingRow) : undefined;

      if (existingUser && token.issuedAt < existingUser.minTokenIat) {
        throw new UnauthorizedError(
          "Session token has been revoked. Please sign in again.",
          "TOKEN_REVOKED"
        );
      }

      const safeRole = resolveSafeRequestedRole(
        requestedRole,
        existingUser?.globalRole,
        token.email,
        token.emailVerified,
        bootstrapEmail
      );

      let userRow = existingRow;
      if (!existingUser) {
        const insertRes = await client.query<Record<string, unknown>>(
          `INSERT INTO amal_users
           (firebase_uid, email, email_verified, display_name, global_role, language_code, currency_code)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING *`,
          [
            token.uid,
            token.email,
            token.emailVerified,
            (token.name || token.email || "AMAL Partner").slice(0, 80),
            safeRole,
            languageCode ?? "EN",
            currencyCode ?? "ETB"
          ]
        );
        userRow = insertRes.rows[0];
        if (!userRow) throw new ServiceUnavailableError("Failed to create user record.");
        await client.query(
          "SELECT set_config('app.current_user_id', $1, true), set_config('app.current_role', $2, true)",
          [String(userRow.id), safeRole]
        );
        await this.writeAuditLog(client, {
          tenantId: null,
          ownerUserId: String(userRow.id),
          actorFirebaseUid: token.uid,
          actorRole: safeRole,
          action: "USER_PROVISIONED",
          targetType: "USER",
          targetId: String(userRow.id),
          details: "Unified Firebase identity provisioned in Neon PostgreSQL"
        });
      } else if (
        (requestedRole && requestedRole !== existingUser.globalRole) ||
        languageCode ||
        currencyCode
      ) {
        const updRes = await client.query<Record<string, unknown>>(
          `UPDATE amal_users
           SET global_role = $2,
               language_code = COALESCE($3, language_code),
               currency_code = COALESCE($4, currency_code),
               email = COALESCE($5, email),
               email_verified = $6,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            existingUser.id,
            safeRole,
            languageCode ?? null,
            currencyCode ?? null,
            token.email,
            token.emailVerified
          ]
        );
        userRow = updRes.rows[0];
      }

      if (!userRow) throw new ServiceUnavailableError("Failed to resolve user record.");
      const user = mapUserRow(userRow);
      if (user.accountStatus === "SUSPENDED") {
        throw new ForbiddenError("Account is suspended.", "ACCOUNT_SUSPENDED");
      }

      await client.query(
        "SELECT set_config('app.current_user_id', $1, true), set_config('app.current_role', $2, true)",
        [user.id, user.globalRole]
      );

      const tenantsRes = await client.query<{ id: string }>(
        "SELECT id FROM amal_tenants WHERE owner_user_id = $1 ORDER BY created_at DESC",
        [user.id]
      );
      const memberRes = await client.query<{ tenant_id: string }>(
        "SELECT DISTINCT tenant_id FROM amal_tenant_memberships WHERE user_id = $1 AND active = TRUE",
        [user.id]
      );

      const auth: AuthContext = {
        userId: user.id,
        firebaseUid: user.firebaseUid,
        email: user.email,
        emailVerified: user.emailVerified,
        displayName: user.displayName,
        globalRole: user.globalRole,
        isPlatformAdmin: PRIVILEGED_ADMIN_ROLES.has(user.globalRole),
        tenantIds: tenantsRes.rows.map((r) => r.id),
        memberTenantIds: memberRes.rows.map((r) => r.tenant_id)
      };

      return { user, auth };
    }, "AUTH_BOOTSTRAP");
  }

  async listUsers(auth: AuthContext): Promise<UserRecord[]> {
    if (!auth.isPlatformAdmin) {
      throw new ForbiddenError("Platform admin privileges required.", "ADMIN_REQUIRED");
    }
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_users ORDER BY created_at DESC"
      );
      return res.rows.map(mapUserRow);
    });
  }

  async manageUser(
    auth: AuthContext,
    userId: string,
    input: AdminManageUserInput
  ): Promise<UserRecord> {
    if (!auth.isPlatformAdmin) {
      throw new ForbiddenError("Platform admin privileges required.", "ADMIN_REQUIRED");
    }
    return this.withTransaction(auth, async (client) => {
      const existingRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_users WHERE id = $1 LIMIT 1",
        [userId]
      );
      const existingRow = existingRes.rows[0];
      if (!existingRow) throw new NotFoundError(`User '${userId}' not found.`);
      const existing = mapUserRow(existingRow);

      if (input.globalRole === "PLATFORM_SUPER_ADMIN" && auth.globalRole !== "PLATFORM_SUPER_ADMIN") {
        throw new ForbiddenError(
          "Only PLATFORM_SUPER_ADMIN can assign super-admin privileges.",
          "PRIVILEGE_ESCALATION_BLOCKED"
        );
      }

      const nextRevokeIat = input.revokeSessions ? Math.floor(Date.now() / 1000) + 1 : existing.minTokenIat;
      const updRes = await client.query<Record<string, unknown>>(
        `UPDATE amal_users
         SET account_status = COALESCE($2, account_status),
             global_role = COALESCE($3, global_role),
             min_token_iat = GREATEST(min_token_iat, $4),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [userId, input.accountStatus ?? null, input.globalRole ?? null, nextRevokeIat]
      );
      const updated = mapUserRow(updRes.rows[0]!);
      await this.writeAuditLog(client, {
        tenantId: null,
        ownerUserId: updated.id,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "ADMIN_USER_UPDATED",
        targetType: "USER",
        targetId: updated.id,
        details: `status=${updated.accountStatus}, role=${updated.globalRole}, revoked=${Boolean(input.revokeSessions)}`
      });
      return updated;
    });
  }

  async createTenant(
    auth: AuthContext,
    input: CreateTenantInput,
    idempotencyKey?: string
  ): Promise<TenantRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_tenant");
    return this.withTransaction(auth, async (client) => {
      if (idempotencyKey) {
        const cached = await client.query<{ response_json: string | null }>(
          "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND owner_user_id = $2",
          [idempotencyKey, auth.userId]
        );
        if (cached.rows[0]?.response_json) {
          return JSON.parse(cached.rows[0].response_json) as TenantRecord;
        }
      }

      const uniqueSlug = `${slugify(input.name)}-${crypto.randomUUID().slice(0, 6)}`;
      const res = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_tenants
         (owner_user_id, name, slug, subscription_tier, status, country_code, default_currency)
         VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6)
         RETURNING *`,
        [auth.userId, input.name, uniqueSlug, input.subscriptionTier, input.countryCode, input.defaultCurrency]
      );
      const tenant = mapTenantRow(res.rows[0]!);

      await client.query(
        `INSERT INTO amal_subscriptions
         (tenant_id, owner_user_id, tier, status, max_branches, max_products, trial_ends_at)
         VALUES ($1, $2, $3, 'TRIALING', $4, $5, NOW() + INTERVAL '14 days')`,
        [
          tenant.id,
          auth.userId,
          input.subscriptionTier,
          maxBranchesForTier(input.subscriptionTier),
          maxProductsForTier(input.subscriptionTier)
        ]
      );

      await client.query(
        `INSERT INTO amal_tenant_memberships (user_id, tenant_id, role_code)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [auth.userId, tenant.id, auth.globalRole]
      );

      await this.writeAuditLog(client, {
        tenantId: tenant.id,
        ownerUserId: auth.userId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "TENANT_CREATED",
        targetType: "TENANT",
        targetId: tenant.id,
        details: `Created tenant ${tenant.name} (${tenant.subscriptionTier})`
      });

      if (idempotencyKey) {
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys
           (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
           VALUES ($1, $2, $3, 'TENANT', $4, 201, $5)
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [idempotencyKey, tenant.id, auth.userId, tenant.id, JSON.stringify(tenant)]
        );
      }

      return tenant;
    });
  }

  async listTenants(auth: AuthContext): Promise<TenantRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_tenants ORDER BY created_at DESC"
      );
      return res.rows.map(mapTenantRow);
    });
  }

  async getTenantById(auth: AuthContext, tenantId: string): Promise<TenantRecord> {
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_tenants WHERE id = $1 LIMIT 1",
        [tenantId]
      );
      const row = res.rows[0];
      if (!row) throw new NotFoundError(`Tenant '${tenantId}' not found.`);
      assertTenantAccess(auth, String(row.owner_user_id), String(row.id));
      return mapTenantRow(row);
    });
  }

  async updateTenantSubscription(
    auth: AuthContext,
    tenantId: string,
    subscriptionTier: SubscriptionTier
  ): Promise<TenantRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "update_subscription");
    return this.withTransaction(auth, async (client) => {
      const tRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_tenants WHERE id = $1 LIMIT 1",
        [tenantId]
      );
      const existing = tRes.rows[0];
      if (!existing) throw new NotFoundError(`Tenant '${tenantId}' not found.`);
      assertTenantAccess(auth, String(existing.owner_user_id), tenantId);

      const updRes = await client.query<Record<string, unknown>>(
        `UPDATE amal_tenants
         SET subscription_tier = $2, version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [tenantId, subscriptionTier]
      );
      await client.query(
        `UPDATE amal_subscriptions
         SET tier = $2, status = 'ACTIVE', max_branches = $3, max_products = $4, updated_at = NOW()
         WHERE tenant_id = $1`,
        [tenantId, subscriptionTier, maxBranchesForTier(subscriptionTier), maxProductsForTier(subscriptionTier)]
      );
      const updated = mapTenantRow(updRes.rows[0]!);
      await this.writeAuditLog(client, {
        tenantId,
        ownerUserId: updated.ownerUserId,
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
    return this.withTransaction(auth, async (client) => {
      const tenantRes = await client.query<{ id: string; owner_user_id: string }>(
        "SELECT id, owner_user_id FROM amal_tenants WHERE id = $1 LIMIT 1",
        [tenantId]
      );
      const tenant = tenantRes.rows[0];
      if (!tenant) throw new NotFoundError(`Tenant '${tenantId}' not found.`);
      assertTenantAccess(auth, tenant.owner_user_id, tenant.id);

      if (idempotencyKey) {
        const batchCheck = await client.query<{ response_json: string | null }>(
          "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND tenant_id = $2",
          [idempotencyKey, tenantId]
        );
        if (batchCheck.rows[0]?.response_json) {
          return JSON.parse(batchCheck.rows[0].response_json) as ReconcileResult;
        }
      }

      let insertedCount = 0;
      let skippedIdempotentCount = 0;
      const conflicts: ReconcileResult["conflicts"] = [];

      for (const biz of payload.businesses) {
        const keyCheck = await client.query(
          "SELECT 1 FROM amal_sync_idempotency_keys WHERE idempotency_key = $1",
          [biz.idempotencyKey]
        );
        if (keyCheck.rowCount && keyCheck.rowCount > 0) {
          skippedIdempotentCount++;
          continue;
        }
        await client.query(
          `INSERT INTO amal_businesses
           (id, tenant_id, owner_user_id, name, category, branch_count, subscription_tier, approval_status, address, phone, latitude, longitude)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO NOTHING`,
          [
            biz.id,
            tenantId,
            tenant.owner_user_id,
            biz.name,
            biz.category,
            biz.branchCount,
            biz.subscriptionTier,
            auth.isPlatformAdmin ? biz.approvalStatus : "PENDING",
            biz.address,
            biz.phone,
            biz.latitude,
            biz.longitude
          ]
        );
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id)
           VALUES ($1, $2, $3, 'BUSINESS', $4) ON CONFLICT DO NOTHING`,
          [biz.idempotencyKey, tenantId, tenant.owner_user_id, biz.id]
        );
        insertedCount++;
      }

      for (const br of payload.branches) {
        const keyCheck = await client.query(
          "SELECT 1 FROM amal_sync_idempotency_keys WHERE idempotency_key = $1",
          [br.idempotencyKey]
        );
        if (keyCheck.rowCount && keyCheck.rowCount > 0) {
          skippedIdempotentCount++;
          continue;
        }
        await client.query(
          `INSERT INTO amal_branches (id, tenant_id, business_id, owner_user_id, name, address, latitude, longitude, active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`,
          [br.id, tenantId, br.businessId, tenant.owner_user_id, br.name, br.address, br.latitude, br.longitude, br.active]
        );
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id)
           VALUES ($1, $2, $3, 'BRANCH', $4) ON CONFLICT DO NOTHING`,
          [br.idempotencyKey, tenantId, tenant.owner_user_id, br.id]
        );
        insertedCount++;
      }

      for (const item of payload.catalogItems) {
        const keyCheck = await client.query(
          "SELECT 1 FROM amal_sync_idempotency_keys WHERE idempotency_key = $1",
          [item.idempotencyKey]
        );
        if (keyCheck.rowCount && keyCheck.rowCount > 0) {
          skippedIdempotentCount++;
          continue;
        }
        await client.query(
          `INSERT INTO amal_products
           (id, tenant_id, business_id, owner_user_id, item_type, category_name, name, price_etb, sku, stock_qty, available)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (owner_user_id, sku) DO NOTHING`,
          [
            item.id,
            tenantId,
            item.businessId,
            tenant.owner_user_id,
            item.itemType,
            item.categoryName,
            item.name,
            roundMoney(item.priceEtb),
            item.sku.toUpperCase(),
            item.stockQty,
            item.available
          ]
        );
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id)
           VALUES ($1, $2, $3, 'PRODUCT', $4) ON CONFLICT DO NOTHING`,
          [item.idempotencyKey, tenantId, tenant.owner_user_id, item.id]
        );
        insertedCount++;
      }

      for (const ord of payload.orders) {
        const keyCheck = await client.query(
          "SELECT 1 FROM amal_sync_idempotency_keys WHERE idempotency_key = $1",
          [ord.idempotencyKey]
        );
        if (keyCheck.rowCount && keyCheck.rowCount > 0) {
          skippedIdempotentCount++;
          continue;
        }
        const safePaymentStatus =
          ord.paymentStatus === "UNPAID" ? "UNPAID" : "PENDING_VERIFICATION";
        await client.query(
          `INSERT INTO amal_orders
           (id, tenant_id, business_id, owner_user_id, created_by_user_id, order_type, customer_name, items_summary, total_etb, status, payment_method, payment_status, tx_reference)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
          [
            ord.id,
            tenantId,
            ord.businessId,
            tenant.owner_user_id,
            auth.userId,
            ord.orderType,
            ord.customerName,
            ord.itemsSummary,
            roundMoney(ord.totalEtb),
            ord.status,
            ord.paymentMethod,
            safePaymentStatus,
            ord.txReference
          ]
        );
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id)
           VALUES ($1, $2, $3, 'ORDER', $4) ON CONFLICT DO NOTHING`,
          [ord.idempotencyKey, tenantId, tenant.owner_user_id, ord.id]
        );
        insertedCount++;
      }

      const result: ReconcileResult = {
        accepted: conflicts.length === 0,
        insertedCount,
        skippedIdempotentCount,
        conflicts,
        message: `Reconciled ${insertedCount} records into Neon (${skippedIdempotentCount} idempotent skips).`
      };

      await this.writeAuditLog(client, {
        tenantId,
        ownerUserId: tenant.owner_user_id,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "TENANT_RECONCILED",
        targetType: "TENANT",
        targetId: tenantId,
        details: result.message
      });

      if (idempotencyKey) {
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys
           (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
           VALUES ($1, $2, $3, 'RECONCILE', $4, 200, $5) ON CONFLICT DO NOTHING`,
          [idempotencyKey, tenantId, auth.userId, tenantId, JSON.stringify(result)]
        );
      }

      return result;
    });
  }

  async createBusiness(
    auth: AuthContext,
    input: CreateBusinessInput,
    idempotencyKey?: string
  ): Promise<BusinessRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_business");
    return this.withTransaction(auth, async (client) => {
      const tRes = await client.query<{ id: string; owner_user_id: string }>(
        "SELECT id, owner_user_id FROM amal_tenants WHERE id = $1 LIMIT 1",
        [input.tenantId]
      );
      const tenant = tRes.rows[0];
      if (!tenant) throw new NotFoundError(`Tenant '${input.tenantId}' not found.`);
      assertTenantAccess(auth, tenant.owner_user_id, tenant.id);

      if (idempotencyKey) {
        const cached = await client.query<{ response_json: string | null }>(
          "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND tenant_id = $2",
          [idempotencyKey, tenant.id]
        );
        if (cached.rows[0]?.response_json) {
          return JSON.parse(cached.rows[0].response_json) as BusinessRecord;
        }
      }

      const initialApproval = auth.isPlatformAdmin ? "APPROVED" : "PENDING";
      const res = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_businesses
         (tenant_id, owner_user_id, name, category, branch_count, subscription_tier, approval_status, address, phone, latitude, longitude, storefront_headline, booking_enabled)
         VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING *`,
        [
          tenant.id,
          tenant.owner_user_id,
          input.name,
          input.category,
          input.subscriptionTier,
          initialApproval,
          input.address,
          input.phone,
          input.latitude,
          input.longitude,
          input.storefrontHeadline,
          input.category === "HOTEL" || input.category === "SERVICE"
        ]
      );
      const biz = mapBusinessRow(res.rows[0]!);

      await client.query(
        `INSERT INTO amal_business_ownership (tenant_id, business_id, owner_user_id, ownership_percent, is_primary_owner)
         VALUES ($1, $2, $3, 100.00, TRUE)`,
        [tenant.id, biz.id, tenant.owner_user_id]
      );

      await client.query(
        `INSERT INTO amal_branches (tenant_id, business_id, owner_user_id, name, address, latitude, longitude, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)`,
        [tenant.id, biz.id, tenant.owner_user_id, `${biz.name} — Main Branch`, biz.address, biz.latitude, biz.longitude]
      );

      await this.writeAuditLog(client, {
        tenantId: tenant.id,
        ownerUserId: tenant.owner_user_id,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "BUSINESS_CREATED",
        targetType: "BUSINESS",
        targetId: biz.id,
        details: `Created business ${biz.name} (${biz.category}, status=${biz.approvalStatus})`
      });

      if (idempotencyKey) {
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys
           (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
           VALUES ($1, $2, $3, 'BUSINESS', $4, 201, $5) ON CONFLICT DO NOTHING`,
          [idempotencyKey, tenant.id, auth.userId, biz.id, JSON.stringify(biz)]
        );
      }

      return biz;
    });
  }

  async listBusinesses(auth: AuthContext, tenantId?: string): Promise<BusinessRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_businesses WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_businesses ORDER BY created_at DESC"
          );
      return res.rows.map(mapBusinessRow);
    });
  }

  async approveBusiness(
    auth: AuthContext,
    businessId: string,
    approvalStatus: "PENDING" | "APPROVED" | "SUSPENDED"
  ): Promise<BusinessRecord> {
    if (!auth.isPlatformAdmin) {
      throw new ForbiddenError(
        "Only platform administrators can approve or suspend businesses.",
        "ADMIN_REQUIRED"
      );
    }
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        `UPDATE amal_businesses
         SET approval_status = $2, version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [businessId, approvalStatus]
      );
      const row = res.rows[0];
      if (!row) throw new NotFoundError(`Business '${businessId}' not found.`);
      const biz = mapBusinessRow(row);
      await this.writeAuditLog(client, {
        tenantId: biz.tenantId,
        ownerUserId: biz.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: `BUSINESS_${approvalStatus}`,
        targetType: "BUSINESS",
        targetId: biz.id,
        details: `Admin updated ${biz.name} approval status to ${approvalStatus}`
      });
      return biz;
    });
  }

  async createBranch(
    auth: AuthContext,
    input: CreateBranchInput,
    idempotencyKey?: string
  ): Promise<BranchRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_branch");
    return this.withTransaction(auth, async (client) => {
      const bizRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_businesses WHERE id = $1 AND tenant_id = $2 LIMIT 1",
        [input.businessId, input.tenantId]
      );
      const bizRow = bizRes.rows[0];
      if (!bizRow) {
        throw new NotFoundError(`Business '${input.businessId}' not found in tenant '${input.tenantId}'.`);
      }
      assertTenantAccess(auth, String(bizRow.owner_user_id), input.tenantId);

      if (idempotencyKey) {
        const cached = await client.query<{ response_json: string | null }>(
          "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND tenant_id = $2",
          [idempotencyKey, input.tenantId]
        );
        if (cached.rows[0]?.response_json) {
          return JSON.parse(cached.rows[0].response_json) as BranchRecord;
        }
      }

      const subRes = await client.query<{ max_branches: number }>(
        "SELECT max_branches FROM amal_subscriptions WHERE tenant_id = $1 LIMIT 1",
        [input.tenantId]
      );
      const maxBranches = subRes.rows[0]?.max_branches ?? maxBranchesForTier("STANDARD");
      const countRes = await client.query<{ cnt: string }>(
        "SELECT COUNT(*)::text AS cnt FROM amal_branches WHERE tenant_id = $1",
        [input.tenantId]
      );
      const currentBranches = Number(countRes.rows[0]?.cnt ?? 0);
      if (currentBranches >= maxBranches) {
        throw new ForbiddenError(
          `Subscription limit reached (${currentBranches}/${maxBranches} branches). Upgrade subscription tier to add more branches.`,
          "SUBSCRIPTION_LIMIT_REACHED"
        );
      }

      const brRes = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_branches (tenant_id, business_id, owner_user_id, name, address, latitude, longitude, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
         RETURNING *`,
        [
          input.tenantId,
          input.businessId,
          String(bizRow.owner_user_id),
          input.name,
          input.address,
          input.latitude,
          input.longitude
        ]
      );
      await client.query(
        "UPDATE amal_businesses SET branch_count = branch_count + 1, updated_at = NOW() WHERE id = $1",
        [input.businessId]
      );
      const branch = mapBranchRow(brRes.rows[0]!);
      await this.writeAuditLog(client, {
        tenantId: input.tenantId,
        ownerUserId: String(bizRow.owner_user_id),
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "BRANCH_CREATED",
        targetType: "BRANCH",
        targetId: branch.id,
        details: `Created branch ${branch.name}`
      });

      if (idempotencyKey) {
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys
           (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
           VALUES ($1, $2, $3, 'BRANCH', $4, 201, $5) ON CONFLICT DO NOTHING`,
          [idempotencyKey, input.tenantId, auth.userId, branch.id, JSON.stringify(branch)]
        );
      }
      return branch;
    });
  }

  async listBranches(auth: AuthContext, tenantId?: string): Promise<BranchRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_branches WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_branches ORDER BY created_at DESC"
          );
      return res.rows.map(mapBranchRow);
    });
  }

  async inviteEmployee(auth: AuthContext, input: InviteEmployeeInput): Promise<EmployeeInvitationRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "invite_employee");
    if (!EMPLOYEE_ASSIGNABLE_ROLES.has(input.roleCode)) {
      throw new ForbiddenError(
        `Role '${input.roleCode}' cannot be assigned through employee invitations.`,
        "PRIVILEGE_ESCALATION_BLOCKED"
      );
    }
    return this.withTransaction(auth, async (client) => {
      const bizRes = await client.query<{ id: string; tenant_id: string; owner_user_id: string }>(
        "SELECT id, tenant_id, owner_user_id FROM amal_businesses WHERE id = $1 AND tenant_id = $2 LIMIT 1",
        [input.businessId, input.tenantId]
      );
      const biz = bizRes.rows[0];
      if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      assertTenantAccess(auth, biz.owner_user_id, biz.tenant_id);

      const inviteCode = `AMAL-${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;
      const res = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_employee_invitations
         (tenant_id, business_id, branch_id, owner_user_id, invite_code, email, full_name, role_code, phone)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          biz.tenant_id,
          biz.id,
          input.branchId,
          biz.owner_user_id,
          inviteCode,
          input.email.toLowerCase(),
          input.fullName,
          input.roleCode,
          input.phone
        ]
      );
      const invite = mapEmployeeInviteRow(res.rows[0]!);
      await this.writeAuditLog(client, {
        tenantId: biz.tenant_id,
        ownerUserId: biz.owner_user_id,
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
    return this.withTransaction(
      auth,
      async (client) => {
        const invRes = await client.query<Record<string, unknown>>(
          "SELECT * FROM amal_employee_invitations WHERE invite_code = $1 FOR UPDATE",
          [inviteCode.trim().toUpperCase()]
        );
        const invRow = invRes.rows[0];
        if (!invRow) throw new NotFoundError("Employee invitation code not found.");
        const inv = mapEmployeeInviteRow(invRow);
        if (inv.status !== "PENDING") {
          throw new ConflictError(`Invitation is already ${inv.status}.`);
        }
        if (auth.email && inv.email.toLowerCase() !== auth.email.toLowerCase()) {
          throw new ForbiddenError(
            "Invitation email does not match authenticated account.",
            "INVITE_EMAIL_MISMATCH"
          );
        }

        const empRes = await client.query<Record<string, unknown>>(
          `INSERT INTO amal_employees
           (tenant_id, business_id, branch_id, owner_user_id, user_id, full_name, role_code, phone, shift_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ON_SHIFT')
           RETURNING *`,
          [
            inv.tenantId,
            inv.businessId,
            inv.branchId,
            inv.ownerUserId,
            auth.userId,
            inv.fullName,
            inv.roleCode,
            inv.phone
          ]
        );

        await client.query(
          `INSERT INTO amal_tenant_memberships (user_id, tenant_id, business_id, branch_id, role_code, active)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           ON CONFLICT (user_id, tenant_id, role_code) DO UPDATE SET active = TRUE`,
          [auth.userId, inv.tenantId, inv.businessId, inv.branchId, inv.roleCode]
        );

        if (!auth.isPlatformAdmin) {
          await client.query(
            "UPDATE amal_users SET global_role = $2, updated_at = NOW() WHERE id = $1",
            [auth.userId, inv.roleCode]
          );
        }

        await client.query(
          `UPDATE amal_employee_invitations
           SET status = 'ACCEPTED', accepted_by_user_id = $2, accepted_at = NOW()
           WHERE id = $1`,
          [inv.id, auth.userId]
        );

        const employee = mapEmployeeRow(empRes.rows[0]!);
        await this.writeAuditLog(client, {
          tenantId: inv.tenantId,
          ownerUserId: inv.ownerUserId,
          actorFirebaseUid: auth.firebaseUid,
          actorRole: inv.roleCode,
          action: "EMPLOYEE_INVITE_ACCEPTED",
          targetType: "EMPLOYEE",
          targetId: employee.id,
          details: `${employee.fullName} joined tenant as ${employee.roleCode}`
        });
        return employee;
      },
      "EMPLOYEE_INVITE_ACCEPT"
    );
  }

  async listEmployees(auth: AuthContext, tenantId?: string): Promise<EmployeeRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_employees WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_employees ORDER BY created_at DESC"
          );
      return res.rows.map(mapEmployeeRow);
    });
  }

  async updateEmployeeShift(
    auth: AuthContext,
    employeeId: string,
    shiftStatus: "ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE"
  ): Promise<EmployeeRecord> {
    return this.withTransaction(auth, async (client) => {
      const empRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_employees WHERE id = $1 FOR UPDATE",
        [employeeId]
      );
      const empRow = empRes.rows[0];
      if (!empRow) throw new NotFoundError(`Employee '${employeeId}' not found.`);
      const emp = mapEmployeeRow(empRow);
      if (emp.userId !== auth.userId) {
        assertTenantAccess(auth, emp.ownerUserId, emp.tenantId);
      }

      const updRes = await client.query<Record<string, unknown>>(
        "UPDATE amal_employees SET shift_status = $2, updated_at = NOW() WHERE id = $1 RETURNING *",
        [employeeId, shiftStatus]
      );
      return mapEmployeeRow(updRes.rows[0]!);
    });
  }

  async createProduct(
    auth: AuthContext,
    input: CreateProductInput,
    idempotencyKey?: string
  ): Promise<ProductRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "create_product");
    return this.withTransaction(auth, async (client) => {
      const bRes = await client.query<{ id: string; tenant_id: string; owner_user_id: string }>(
        "SELECT id, tenant_id, owner_user_id FROM amal_businesses WHERE id = $1 AND tenant_id = $2 LIMIT 1",
        [input.businessId, input.tenantId]
      );
      const biz = bRes.rows[0];
      if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found in tenant '${input.tenantId}'.`);
      assertTenantAccess(auth, biz.owner_user_id, biz.tenant_id);

      if (idempotencyKey) {
        const cached = await client.query<{ response_json: string | null }>(
          "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND tenant_id = $2",
          [idempotencyKey, biz.tenant_id]
        );
        if (cached.rows[0]?.response_json) {
          return JSON.parse(cached.rows[0].response_json) as ProductRecord;
        }
      }

      const normalizedSku = input.sku.trim().toUpperCase();
      const dupSku = await client.query(
        "SELECT id FROM amal_products WHERE owner_user_id = $1 AND sku = $2 LIMIT 1",
        [biz.owner_user_id, normalizedSku]
      );
      if (dupSku.rowCount && dupSku.rowCount > 0) {
        throw new ConflictError(`SKU '${normalizedSku}' already exists for this business owner.`);
      }

      const res = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_products
         (tenant_id, business_id, branch_id, owner_user_id, item_type, category_name, name, description, price_etb, sku, stock_qty, low_stock_threshold, available, approved)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE)
         RETURNING *`,
        [
          biz.tenant_id,
          biz.id,
          input.branchId,
          biz.owner_user_id,
          input.itemType,
          input.categoryName,
          input.name,
          input.description,
          roundMoney(input.priceEtb),
          normalizedSku,
          input.stockQty,
          input.lowStockThreshold,
          input.stockQty > 0
        ]
      );
      const product = mapProductRow(res.rows[0]!);

      await client.query(
        `INSERT INTO amal_inventory_ledger
         (tenant_id, product_id, owner_user_id, delta_qty, resulting_qty, reason, reference_id)
         VALUES ($1, $2, $3, $4, $4, 'INITIAL_STOCK', $2)`,
        [biz.tenant_id, product.id, biz.owner_user_id, input.stockQty]
      );

      if (idempotencyKey) {
        await client.query(
          `INSERT INTO amal_sync_idempotency_keys
           (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
           VALUES ($1, $2, $3, 'PRODUCT', $4, 201, $5) ON CONFLICT DO NOTHING`,
          [idempotencyKey, biz.tenant_id, auth.userId, product.id, JSON.stringify(product)]
        );
      }

      return product;
    });
  }

  async listProducts(auth: AuthContext, tenantId?: string, businessId?: string): Promise<ProductRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const conditions: string[] = [];
      const params: unknown[] = [];
      if (tenantId) {
        params.push(tenantId);
        conditions.push(`tenant_id = $${params.length}`);
      }
      if (businessId) {
        params.push(businessId);
        conditions.push(`business_id = $${params.length}`);
      }
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const res = await client.query<Record<string, unknown>>(
        `SELECT * FROM amal_products ${whereClause} ORDER BY created_at DESC`,
        params
      );
      return res.rows.map(mapProductRow);
    });
  }

  async listMarketplace(auth: AuthContext): Promise<MarketplaceListing[]> {
    return this.withTransaction(
      auth,
      async (client) => {
        const res = await client.query<Record<string, unknown>>(
          `SELECT p.*, b.name AS business_name, b.category AS business_category, b.address, b.latitude, b.longitude
           FROM amal_products p
           INNER JOIN amal_businesses b ON b.id = p.business_id
           WHERE b.approval_status = 'APPROVED'
             AND b.ordering_enabled = TRUE
             AND p.available = TRUE
             AND p.approved = TRUE
           ORDER BY p.created_at DESC`
        );
        return res.rows.map((row) => ({
          product: mapProductRow(row),
          businessName: String(row.business_name),
          businessCategory: row.business_category as MarketplaceListing["businessCategory"],
          address: String(row.address),
          latitude: Number(row.latitude),
          longitude: Number(row.longitude)
        }));
      },
      "MARKETPLACE_DISCOVERY"
    );
  }

  async createOrder(
    auth: AuthContext,
    input: CreateOrderInput,
    idempotencyKey?: string
  ): Promise<OrderRecord> {
    return this.withTransaction(
      auth,
      async (client) => {
        const bRes = await client.query<{
          id: string;
          tenant_id: string;
          owner_user_id: string;
          approval_status: string;
          ordering_enabled: boolean;
        }>(
          "SELECT id, tenant_id, owner_user_id, approval_status, ordering_enabled FROM amal_businesses WHERE id = $1 AND tenant_id = $2 LIMIT 1",
          [input.businessId, input.tenantId]
        );
        const biz = bRes.rows[0];
        if (!biz) throw new NotFoundError(`Business '${input.businessId}' not found in tenant '${input.tenantId}'.`);

        const isTenantInsider =
          auth.isPlatformAdmin ||
          auth.userId === biz.owner_user_id ||
          auth.tenantIds.includes(biz.tenant_id) ||
          auth.memberTenantIds.includes(biz.tenant_id);

        if (!isTenantInsider && (biz.approval_status !== "APPROVED" || !biz.ordering_enabled)) {
          throw new ForbiddenError(
            "Customers can only order from approved, ordering-enabled businesses.",
            "BUSINESS_NOT_APPROVED"
          );
        }

        if (idempotencyKey) {
          const cached = await client.query<{ response_json: string | null }>(
            "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND tenant_id = $2",
            [idempotencyKey, biz.tenant_id]
          );
          if (cached.rows[0]?.response_json) {
            return JSON.parse(cached.rows[0].response_json) as OrderRecord;
          }
        }

        let serverTotal = 0;
        const summaryParts: string[] = [];
        const lineItems: Array<{ productId: string; name: string; qty: number; unitPrice: number; lineTotal: number }> = [];

        for (const item of input.items) {
          const pRes = await client.query<{
            id: string;
            name: string;
            price_etb: string;
            stock_qty: string;
            available: boolean;
          }>(
            "SELECT id, name, price_etb, stock_qty, available FROM amal_products WHERE id = $1 AND business_id = $2 FOR UPDATE",
            [item.productId, biz.id]
          );
          const product = pRes.rows[0];
          if (!product) {
            throw new ValidationError(`Product '${item.productId}' does not belong to business '${biz.id}'.`);
          }
          const currentStock = Number(product.stock_qty);
          if (!product.available || currentStock < item.quantity) {
            throw new ConflictError(`Insufficient stock for '${product.name}'.`);
          }
          const unitPrice = roundMoney(Number(product.price_etb));
          const lineTotal = roundMoney(unitPrice * item.quantity);
          serverTotal = roundMoney(serverTotal + lineTotal);
          summaryParts.push(`${item.quantity}x ${product.name}`);
          lineItems.push({
            productId: product.id,
            name: product.name,
            qty: item.quantity,
            unitPrice,
            lineTotal
          });

          const nextStock = currentStock - item.quantity;
          await client.query(
            "UPDATE amal_products SET stock_qty = $2, available = ($2::bigint > 0), version = version + 1, updated_at = NOW() WHERE id = $1",
            [product.id, nextStock]
          );
          await client.query(
            `INSERT INTO amal_inventory_ledger
             (tenant_id, product_id, owner_user_id, delta_qty, resulting_qty, reason, reference_id)
             VALUES ($1, $2, $3, $4, $5, 'ORDER_ALLOCATION', $6)`,
            [biz.tenant_id, product.id, biz.owner_user_id, -item.quantity, nextStock, idempotencyKey ?? biz.id]
          );
        }

        const paymentStatus =
          input.paymentMethod === "CASH"
            ? "UNPAID"
            : input.txReference
              ? "PENDING_VERIFICATION"
              : "UNPAID";

        const ordRes = await client.query<Record<string, unknown>>(
          `INSERT INTO amal_orders
           (tenant_id, business_id, branch_id, owner_user_id, created_by_user_id, order_type, customer_name, table_or_room_ref, items_summary, total_etb, status, payment_method, payment_status, tx_reference)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING', $11, $12, $13)
           RETURNING *`,
          [
            biz.tenant_id,
            biz.id,
            input.branchId,
            biz.owner_user_id,
            auth.userId,
            input.orderType,
            input.customerName,
            input.tableOrRoomRef,
            summaryParts.join(", ").slice(0, 500),
            serverTotal,
            input.paymentMethod,
            paymentStatus,
            input.txReference
          ]
        );
        const order = mapOrderRow(ordRes.rows[0]!);

        for (const line of lineItems) {
          await client.query(
            `INSERT INTO amal_order_items
             (tenant_id, order_id, product_id, owner_user_id, product_name, quantity, unit_price_etb, line_total_etb)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [biz.tenant_id, order.id, line.productId, biz.owner_user_id, line.name, line.qty, line.unitPrice, line.lineTotal]
          );
        }

        await this.writeAuditLog(client, {
          tenantId: biz.tenant_id,
          ownerUserId: biz.owner_user_id,
          actorFirebaseUid: auth.firebaseUid,
          actorRole: auth.globalRole,
          action: "ORDER_CREATED",
          targetType: "ORDER",
          targetId: order.id,
          details: `Order ${order.id} created for ${order.totalEtb} ETB`
        });

        if (idempotencyKey) {
          await client.query(
            `INSERT INTO amal_sync_idempotency_keys
             (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
             VALUES ($1, $2, $3, 'ORDER', $4, 201, $5) ON CONFLICT DO NOTHING`,
            [idempotencyKey, biz.tenant_id, auth.userId, order.id, JSON.stringify(order)]
          );
        }

        return order;
      },
      "CUSTOMER_CHECKOUT"
    );
  }

  async listOrders(auth: AuthContext, tenantId?: string): Promise<OrderRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_orders WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_orders ORDER BY created_at DESC"
          );
      return res.rows.map(mapOrderRow);
    });
  }

  async updateOrderStatus(
    auth: AuthContext,
    orderId: string,
    status: OrderStatus
  ): Promise<OrderRecord> {
    assertRoleAllowed(auth, ORDER_STATUS_WRITE_ROLES, "update_order_status");
    return this.withTransaction(auth, async (client) => {
      const oRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_orders WHERE id = $1 FOR UPDATE",
        [orderId]
      );
      const ordRow = oRes.rows[0];
      if (!ordRow) throw new NotFoundError(`Order '${orderId}' not found.`);
      const existing = mapOrderRow(ordRow);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);

      if ((existing.status === "COMPLETED" || existing.status === "CANCELLED") && !auth.isPlatformAdmin) {
        throw new ConflictError(`Order '${orderId}' is already in terminal state '${existing.status}'.`);
      }

      if (status === "CANCELLED" && existing.status !== "CANCELLED") {
        const itemsRes = await client.query<{ product_id: string; quantity: number }>(
          "SELECT product_id, quantity FROM amal_order_items WHERE order_id = $1",
          [existing.id]
        );
        for (const line of itemsRes.rows) {
          const pRes = await client.query<{ stock_qty: string }>(
            "SELECT stock_qty FROM amal_products WHERE id = $1 FOR UPDATE",
            [line.product_id]
          );
          const nextStock = Number(pRes.rows[0]?.stock_qty ?? 0) + Number(line.quantity);
          await client.query(
            "UPDATE amal_products SET stock_qty = $2, available = ($2::bigint > 0), version = version + 1, updated_at = NOW() WHERE id = $1",
            [line.product_id, nextStock]
          );
          await client.query(
            `INSERT INTO amal_inventory_ledger
             (tenant_id, product_id, owner_user_id, delta_qty, resulting_qty, reason, reference_id)
             VALUES ($1, $2, $3, $4, $5, 'ORDER_CANCELLED_RESTOCK', $6)`,
            [existing.tenantId, line.product_id, existing.ownerUserId, Number(line.quantity), nextStock, existing.id]
          );
        }
      }

      const updRes = await client.query<Record<string, unknown>>(
        "UPDATE amal_orders SET status = $2, version = version + 1, updated_at = NOW() WHERE id = $1 RETURNING *",
        [orderId, status]
      );
      const updated = mapOrderRow(updRes.rows[0]!);
      await this.writeAuditLog(client, {
        tenantId: updated.tenantId,
        ownerUserId: updated.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "ORDER_STATUS_UPDATED",
        targetType: "ORDER",
        targetId: updated.id,
        details: `Order status changed from ${existing.status} to ${status}`
      });
      return updated;
    });
  }

  async recordPayment(
    auth: AuthContext,
    input: CreatePaymentInput,
    idempotencyKey?: string
  ): Promise<PaymentRecord> {
    assertRoleAllowed(auth, PAYMENT_SUBMIT_ROLES, "submit_payment");
    return this.withTransaction(
      auth,
      async (client) => {
        const oRes = await client.query<Record<string, unknown>>(
          "SELECT * FROM amal_orders WHERE id = $1 AND tenant_id = $2 FOR UPDATE",
          [input.orderId, input.tenantId]
        );
        const ordRow = oRes.rows[0];
        if (!ordRow) throw new NotFoundError(`Order '${input.orderId}' not found in tenant '${input.tenantId}'.`);
        const ord = mapOrderRow(ordRow);

        const canAccessOrder =
          auth.isPlatformAdmin ||
          ord.ownerUserId === auth.userId ||
          ord.createdByUserId === auth.userId ||
          auth.tenantIds.includes(ord.tenantId) ||
          auth.memberTenantIds.includes(ord.tenantId);

        if (!canAccessOrder) {
          throw new ForbiddenError(
            "Cross-tenant access denied: caller does not own or place this order.",
            "CROSS_TENANT_FORBIDDEN"
          );
        }

        if (idempotencyKey) {
          const cached = await client.query<{ response_json: string | null }>(
            "SELECT response_json FROM amal_sync_idempotency_keys WHERE idempotency_key = $1 AND tenant_id = $2",
            [idempotencyKey, ord.tenantId]
          );
          if (cached.rows[0]?.response_json) {
            return JSON.parse(cached.rows[0].response_json) as PaymentRecord;
          }
        }

        if (
          ord.paymentStatus === "PENDING_VERIFICATION" ||
          ord.paymentStatus === "RECORDED" ||
          ord.paymentStatus === "REFUNDED"
        ) {
          throw new ConflictError(`Order payment is already ${ord.paymentStatus}.`);
        }
        const activeOrderPay = await client.query<{ id: string; verification_status: string }>(
          "SELECT id, verification_status FROM amal_payments WHERE order_id = $1 AND verification_status IN ('PENDING_VERIFICATION', 'VERIFIED', 'REFUNDED') LIMIT 1",
          [ord.id]
        );
        if (activeOrderPay.rows[0]) {
          throw new ConflictError(
            `Order '${ord.id}' already has an active or settled payment (${activeOrderPay.rows[0].verification_status}).`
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

        const dupTx = await client.query(
          "SELECT id FROM amal_payments WHERE tx_reference = $1 LIMIT 1",
          [input.txReference]
        );
        if (dupTx.rowCount && dupTx.rowCount > 0) {
          throw new ConflictError(`Transaction reference '${input.txReference}' has already been submitted.`);
        }

        // Security requirement: client-submitted payments ALWAYS enter PENDING_VERIFICATION (never VERIFIED)
        const payRes = await client.query<Record<string, unknown>>(
          `INSERT INTO amal_payments
           (tenant_id, order_id, owner_user_id, created_by_user_id, amount_etb, currency_code, payment_method, tx_reference, verification_status, verified_by_user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING_VERIFICATION', NULL)
           RETURNING *`,
          [
            ord.tenantId,
            ord.id,
            ord.ownerUserId,
            auth.userId,
            submittedAmount,
            input.currencyCode,
            input.paymentMethod,
            input.txReference
          ]
        );
        const payment = mapPaymentRow(payRes.rows[0]!);

        await client.query(
          `UPDATE amal_orders
           SET payment_status = 'PENDING_VERIFICATION',
               payment_method = $2,
               tx_reference = $3,
               version = version + 1,
               updated_at = NOW()
           WHERE id = $1`,
          [ord.id, input.paymentMethod, input.txReference]
        );

        await this.writeAuditLog(client, {
          tenantId: ord.tenantId,
          ownerUserId: ord.ownerUserId,
          actorFirebaseUid: auth.firebaseUid,
          actorRole: auth.globalRole,
          action: "PAYMENT_SUBMITTED_PENDING_VERIFICATION",
          targetType: "PAYMENT",
          targetId: payment.id,
          details: `Submitted ${payment.amountEtb} ${payment.currencyCode} (${payment.paymentMethod}, ref=${payment.txReference}) awaiting server provider verification`
        });

        if (idempotencyKey) {
          await client.query(
            `INSERT INTO amal_sync_idempotency_keys
             (idempotency_key, tenant_id, owner_user_id, entity_type, entity_id, response_code, response_json)
             VALUES ($1, $2, $3, 'PAYMENT', $4, 201, $5) ON CONFLICT DO NOTHING`,
            [idempotencyKey, ord.tenantId, auth.userId, payment.id, JSON.stringify(payment)]
          );
        }

        return payment;
      },
      "CUSTOMER_PAYMENT_SUBMIT"
    );
  }

  async listPayments(auth: AuthContext, tenantId?: string): Promise<PaymentRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_payments WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_payments ORDER BY created_at DESC"
          );
      return res.rows.map(mapPaymentRow);
    });
  }

  async verifyPaymentWebhook(webhook: VerifiedProviderWebhook): Promise<WebhookProcessResult> {
    const adapter = resolvePaymentProviderAdapter(webhook.provider);
    return this.withTransaction(
      null,
      async (client) => {
        const existingEvent = await client.query<{ payment_id: string | null }>(
          "SELECT payment_id FROM amal_webhook_events WHERE provider = $1 AND event_id = $2 LIMIT 1",
          [webhook.provider, webhook.eventId]
        );
        if (existingEvent.rows[0]) {
          const pRes = await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_payments WHERE id = $1 LIMIT 1",
            [existingEvent.rows[0].payment_id]
          );
          const pRow = pRes.rows[0];
          if (!pRow) throw new NotFoundError("Payment referenced by webhook event no longer exists.");
          const payment = mapPaymentRow(pRow);
          const ordRes = await client.query<{ payment_status: string }>(
            "SELECT payment_status FROM amal_orders WHERE id = $1 LIMIT 1",
            [payment.orderId]
          );
          return {
            idempotentReplay: true,
            payment,
            orderPaymentStatus: ordRes.rows[0]?.payment_status ?? "PENDING_VERIFICATION"
          };
        }

        const payRes = await client.query<Record<string, unknown>>(
          "SELECT * FROM amal_payments WHERE tx_reference = $1 FOR UPDATE",
          [webhook.txReference]
        );
        const payRow = payRes.rows[0];
        if (!payRow) {
          throw new NotFoundError(`Payment with txReference '${webhook.txReference}' not found.`);
        }
        const existingPayment = mapPaymentRow(payRow);

        if (!adapter.acceptedMethods.has(existingPayment.paymentMethod)) {
          throw new ValidationError(
            `Provider '${webhook.provider}' cannot verify payment method '${existingPayment.paymentMethod}'.`
          );
        }

        if (
          Math.abs(existingPayment.amountEtb - webhook.amountEtb) > 0.01 ||
          existingPayment.currencyCode !== webhook.currencyCode
        ) {
          await this.writeAuditLog(client, {
            tenantId: existingPayment.tenantId,
            ownerUserId: existingPayment.ownerUserId,
            actorFirebaseUid: `provider:${webhook.provider}`,
            actorRole: "PAYMENT_PROVIDER_WEBHOOK",
            action: "PAYMENT_WEBHOOK_AMOUNT_MISMATCH",
            targetType: "PAYMENT",
            targetId: existingPayment.id,
            details: `Expected ${existingPayment.amountEtb} ${existingPayment.currencyCode}, received ${webhook.amountEtb} ${webhook.currencyCode}`
          });
          throw new ValidationError(
            `Webhook amount (${webhook.amountEtb} ${webhook.currencyCode}) does not match pending payment (${existingPayment.amountEtb} ${existingPayment.currencyCode}).`,
            { expectedAmount: existingPayment.amountEtb, receivedAmount: webhook.amountEtb }
          );
        }

        if (existingPayment.verificationStatus === "VERIFIED") {
          await client.query(
            `INSERT INTO amal_webhook_events
             (provider, event_id, tx_reference, payment_id, payload_sha256, processing_status)
             VALUES ($1, $2, $3, $4, $5, 'DUPLICATE') ON CONFLICT DO NOTHING`,
            [webhook.provider, webhook.eventId, webhook.txReference, existingPayment.id, webhook.payloadSha256]
          );
          return {
            idempotentReplay: true,
            payment: existingPayment,
            orderPaymentStatus: "RECORDED"
          };
        }

        const nextStatus = webhook.status === "SUCCESS" ? "VERIFIED" : "REJECTED";
        const nextOrderPayStatus = webhook.status === "SUCCESS" ? "RECORDED" : "UNPAID";

        const isVerifiedSuccess = webhook.status === "SUCCESS";
        const updPayRes = await client.query<Record<string, unknown>>(
          `UPDATE amal_payments
           SET verification_status = $2,
               provider = $3,
               provider_event_id = $4,
               verified_at = CASE WHEN $5::boolean THEN NOW() ELSE verified_at END,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [existingPayment.id, nextStatus, webhook.provider, webhook.eventId, isVerifiedSuccess]
        );
        const updatedPayment = mapPaymentRow(updPayRes.rows[0]!);

        await client.query(
          `UPDATE amal_orders
           SET payment_status = $2,
               status = CASE WHEN $3::boolean AND status = 'PENDING' THEN 'CONFIRMED' ELSE status END,
               version = version + 1,
               updated_at = NOW()
           WHERE id = $1`,
          [updatedPayment.orderId, nextOrderPayStatus, isVerifiedSuccess]
        );

        await client.query(
          `INSERT INTO amal_webhook_events
           (provider, event_id, tx_reference, payment_id, payload_sha256, processing_status)
           VALUES ($1, $2, $3, $4, $5, 'PROCESSED')`,
          [webhook.provider, webhook.eventId, webhook.txReference, updatedPayment.id, webhook.payloadSha256]
        );

        await this.writeAuditLog(client, {
          tenantId: updatedPayment.tenantId,
          ownerUserId: updatedPayment.ownerUserId,
          actorFirebaseUid: `provider:${webhook.provider}`,
          actorRole: "PAYMENT_PROVIDER_WEBHOOK",
          action: webhook.status === "SUCCESS" ? "PAYMENT_VERIFIED_BY_PROVIDER" : "PAYMENT_REJECTED_BY_PROVIDER",
          targetType: "PAYMENT",
          targetId: updatedPayment.id,
          details: `${webhook.provider} event ${webhook.eventId} verified ${updatedPayment.amountEtb} ${updatedPayment.currencyCode}`
        });

        return {
          idempotentReplay: false,
          payment: updatedPayment,
          orderPaymentStatus: nextOrderPayStatus
        };
      },
      "PAYMENT_WEBHOOK_VERIFIER"
    );
  }

  async refundPayment(
    auth: AuthContext,
    paymentId: string,
    reason: string
  ): Promise<PaymentRecord> {
    assertRoleAllowed(auth, PAYMENT_REFUND_ROLES, "refund_payment");
    return this.withTransaction(auth, async (client) => {
      const pRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_payments WHERE id = $1 FOR UPDATE",
        [paymentId]
      );
      const pRow = pRes.rows[0];
      if (!pRow) throw new NotFoundError(`Payment '${paymentId}' not found.`);
      const existing = mapPaymentRow(pRow);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);

      if (existing.verificationStatus !== "VERIFIED") {
        throw new ConflictError(
          `Only VERIFIED payments can be refunded (current status: '${existing.verificationStatus}').`
        );
      }

      const updPayRes = await client.query<Record<string, unknown>>(
        `UPDATE amal_payments
         SET verification_status = 'REFUNDED',
             refunded_at = NOW(),
             refunded_by_user_id = $2,
             refund_reason = $3,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existing.id, auth.userId, reason.slice(0, 300)]
      );
      const refunded = mapPaymentRow(updPayRes.rows[0]!);

      await client.query(
        `UPDATE amal_orders
         SET payment_status = 'REFUNDED',
             version = version + 1,
             updated_at = NOW()
         WHERE id = $1`,
        [existing.orderId]
      );

      await client.query(
        `INSERT INTO amal_payment_refunds
         (tenant_id, payment_id, order_id, owner_user_id, requested_by_user_id, amount_etb, reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          existing.tenantId,
          existing.id,
          existing.orderId,
          existing.ownerUserId,
          auth.userId,
          existing.amountEtb,
          reason.slice(0, 300)
        ]
      );

      await this.writeAuditLog(client, {
        tenantId: existing.tenantId,
        ownerUserId: existing.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "PAYMENT_REFUNDED",
        targetType: "PAYMENT",
        targetId: existing.id,
        details: `Refunded ${existing.amountEtb} ${existing.currencyCode}. Reason: ${reason.slice(0, 200)}`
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
    return this.withTransaction(auth, async (client) => {
      const bizRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_businesses WHERE id = $1 FOR UPDATE",
        [businessId]
      );
      const bizRow = bizRes.rows[0];
      if (!bizRow) throw new NotFoundError(`Business '${businessId}' not found.`);
      const existing = mapBusinessRow(bizRow);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);

      const nextTheme = input.storefrontTheme !== undefined ? input.storefrontTheme : existing.storefrontTheme;
      const nextHeadline = input.storefrontHeadline !== undefined ? input.storefrontHeadline : existing.storefrontHeadline;
      const nextHours = input.openingHours !== undefined ? input.openingHours : existing.openingHours;
      const nextOrdering = input.orderingEnabled !== undefined ? input.orderingEnabled : existing.orderingEnabled;
      const nextBooking = input.bookingEnabled !== undefined ? input.bookingEnabled : existing.bookingEnabled;
      const nextTier = input.subscriptionTier ?? existing.subscriptionTier;

      const updRes = await client.query<Record<string, unknown>>(
        `UPDATE amal_businesses
         SET storefront_theme = $2,
             storefront_headline = $3,
             opening_hours = $4,
             ordering_enabled = $5,
             booking_enabled = $6,
             subscription_tier = $7,
             version = version + 1,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existing.id, nextTheme, nextHeadline, nextHours, nextOrdering, nextBooking, nextTier]
      );
      const updated = mapBusinessRow(updRes.rows[0]!);
      await this.writeAuditLog(client, {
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
    return this.withTransaction(auth, async (client) => {
      const bRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_businesses WHERE id = $1 LIMIT 1",
        [input.businessId]
      );
      const bRow = bRes.rows[0];
      if (!bRow) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      const biz = mapBusinessRow(bRow);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      const insRes = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_product_categories (tenant_id, business_id, owner_user_id, name, sort_order)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (business_id, name) DO UPDATE SET sort_order = EXCLUDED.sort_order
         RETURNING *`,
        [biz.tenantId, biz.id, biz.ownerUserId, input.name, input.sortOrder]
      );
      return mapProductCategoryRow(insRes.rows[0]!);
    });
  }

  async listProductCategories(
    auth: AuthContext,
    tenantId?: string,
    businessId?: string
  ): Promise<ProductCategoryRecord[]> {
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        `SELECT * FROM amal_product_categories
         WHERE ($1::text IS NULL OR tenant_id = $1)
           AND ($2::text IS NULL OR business_id = $2)
         ORDER BY sort_order ASC, name ASC`,
        [tenantId ?? null, businessId ?? null]
      );
      return res.rows.map(mapProductCategoryRow);
    });
  }

  async adjustProductStock(
    auth: AuthContext,
    productId: string,
    input: AdjustProductStockInput
  ): Promise<ProductRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "adjust_product_stock");
    return this.withTransaction(auth, async (client) => {
      const pRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_products WHERE id = $1 FOR UPDATE",
        [productId]
      );
      const pRow = pRes.rows[0];
      if (!pRow) throw new NotFoundError(`Product '${productId}' not found.`);
      const existing = mapProductRow(pRow);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);

      const nextQty = existing.stockQty + input.deltaQty;
      if (nextQty < 0) {
        throw new ConflictError(
          `Stock adjustment would leave '${existing.name}' below zero (current: ${existing.stockQty}, delta: ${input.deltaQty}).`
        );
      }

      const updRes = await client.query<Record<string, unknown>>(
        `UPDATE amal_products
         SET stock_qty = $2,
             version = version + 1,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existing.id, nextQty]
      );
      await client.query(
        `INSERT INTO amal_inventory_ledger
         (tenant_id, product_id, owner_user_id, delta_qty, resulting_qty, reason, reference_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [existing.tenantId, existing.id, existing.ownerUserId, input.deltaQty, nextQty, input.reason.slice(0, 80), existing.id]
      );
      await this.writeAuditLog(client, {
        tenantId: existing.tenantId,
        ownerUserId: existing.ownerUserId,
        actorFirebaseUid: auth.firebaseUid,
        actorRole: auth.globalRole,
        action: "PRODUCT_STOCK_ADJUSTED",
        targetType: "PRODUCT",
        targetId: existing.id,
        details: `${existing.name}: ${existing.stockQty} -> ${nextQty} (${input.reason})`
      });
      return mapProductRow(updRes.rows[0]!);
    });
  }

  async createCustomer(
    auth: AuthContext,
    input: CreateCustomerInput
  ): Promise<CustomerRecord> {
    assertRoleAllowed(auth, TENANT_WRITE_ROLES, "create_customer");
    return this.withTransaction(auth, async (client) => {
      const tRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_tenants WHERE id = $1 LIMIT 1",
        [input.tenantId]
      );
      const tRow = tRes.rows[0];
      if (!tRow) throw new NotFoundError(`Tenant '${input.tenantId}' not found.`);
      const tenant = mapTenantRow(tRow);
      assertTenantAccess(auth, tenant.ownerUserId, tenant.id);

      const insRes = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_customers (tenant_id, owner_user_id, full_name, phone, email, loyalty_points)
         VALUES ($1, $2, $3, $4, $5, 0)
         RETURNING *`,
        [tenant.id, tenant.ownerUserId, input.fullName, input.phone, input.email]
      );
      const customer = mapCustomerRow(insRes.rows[0]!);
      await this.writeAuditLog(client, {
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
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_customers WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_customers ORDER BY created_at DESC"
          );
      return res.rows.map(mapCustomerRow);
    });
  }

  async createQrCode(
    auth: AuthContext,
    input: CreateQrCodeInput
  ): Promise<QrCodeRecord> {
    assertRoleAllowed(auth, PRODUCT_WRITE_ROLES, "create_qr_code");
    return this.withTransaction(auth, async (client) => {
      const bRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_businesses WHERE id = $1 LIMIT 1",
        [input.businessId]
      );
      const bRow = bRes.rows[0];
      if (!bRow) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      const biz = mapBusinessRow(bRow);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      const id = `qr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const uri = `amal://scan/${biz.id}/${input.targetType.toLowerCase()}/${id}`;
      const insRes = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_qr_codes
         (id, tenant_id, business_id, owner_user_id, target_type, label, destination_uri, scan_count, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 0, TRUE)
         RETURNING *`,
        [id, biz.tenantId, biz.id, biz.ownerUserId, input.targetType, input.label, uri]
      );
      const qr = mapQrCodeRow(insRes.rows[0]!);
      await this.writeAuditLog(client, {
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
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        `SELECT * FROM amal_qr_codes
         WHERE ($1::text IS NULL OR tenant_id = $1)
           AND ($2::text IS NULL OR business_id = $2)
         ORDER BY created_at DESC`,
        [tenantId ?? null, businessId ?? null]
      );
      return res.rows.map(mapQrCodeRow);
    });
  }

  async recordQrScan(auth: AuthContext, qrId: string): Promise<QrCodeRecord> {
    return this.withTransaction(
      auth,
      async (client) => {
        const res = await client.query<Record<string, unknown>>(
          `UPDATE amal_qr_codes
           SET scan_count = scan_count + 1,
               updated_at = NOW()
           WHERE id = $1 AND active = TRUE
           RETURNING *`,
          [qrId]
        );
        const row = res.rows[0];
        if (!row) throw new NotFoundError(`Active QR code '${qrId}' not found.`);
        return mapQrCodeRow(row);
      },
      "QR_SCAN_RECORD"
    );
  }

  async createCampaign(
    auth: AuthContext,
    input: CreateCampaignInput
  ): Promise<CampaignRecord> {
    assertRoleAllowed(auth, MARKETING_WRITE_ROLES, "create_campaign");
    return this.withTransaction(auth, async (client) => {
      const bRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_businesses WHERE id = $1 LIMIT 1",
        [input.businessId]
      );
      const bRow = bRes.rows[0];
      if (!bRow) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      const biz = mapBusinessRow(bRow);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      const id = `cmp_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const insRes = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_marketing_campaigns
         (id, tenant_id, business_id, owner_user_id, title, promo_code, discount_percent, loyalty_points_bonus, channel, status, redemptions_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ACTIVE', 0)
         RETURNING *`,
        [
          id,
          biz.tenantId,
          biz.id,
          biz.ownerUserId,
          input.title,
          input.promoCode.toUpperCase(),
          input.discountPercent,
          input.loyaltyPointsBonus,
          input.channel
        ]
      );
      const campaign = mapCampaignRow(insRes.rows[0]!);
      await this.writeAuditLog(client, {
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
    return this.withTransaction(auth, async (client) => {
      const res = await client.query<Record<string, unknown>>(
        `SELECT * FROM amal_marketing_campaigns
         WHERE ($1::text IS NULL OR tenant_id = $1)
           AND ($2::text IS NULL OR business_id = $2)
         ORDER BY created_at DESC`,
        [tenantId ?? null, businessId ?? null]
      );
      return res.rows.map(mapCampaignRow);
    });
  }

  async createSupportTicket(
    auth: AuthContext,
    input: CreateSupportTicketInput
  ): Promise<SupportTicketRecord> {
    assertRoleAllowed(auth, SUPPORT_WRITE_ROLES, "create_support_ticket");
    return this.withTransaction(auth, async (client) => {
      const bRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_businesses WHERE id = $1 LIMIT 1",
        [input.businessId]
      );
      const bRow = bRes.rows[0];
      if (!bRow) throw new NotFoundError(`Business '${input.businessId}' not found.`);
      const biz = mapBusinessRow(bRow);
      assertTenantAccess(auth, biz.ownerUserId, biz.tenantId);

      const id = `tkt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const insRes = await client.query<Record<string, unknown>>(
        `INSERT INTO amal_support_tickets
         (id, tenant_id, business_id, owner_user_id, subject, message, priority, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN')
         RETURNING *`,
        [id, biz.tenantId, biz.id, biz.ownerUserId, input.subject, input.message, input.priority]
      );
      const ticket = mapSupportTicketRow(insRes.rows[0]!);
      await this.writeAuditLog(client, {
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
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_support_tickets WHERE tenant_id = $1 ORDER BY created_at DESC",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_support_tickets ORDER BY created_at DESC"
          );
      return res.rows.map(mapSupportTicketRow);
    });
  }

  async updateSupportTicketStatus(
    auth: AuthContext,
    ticketId: string,
    status: TicketStatus
  ): Promise<SupportTicketRecord> {
    assertRoleAllowed(auth, SUPPORT_WRITE_ROLES, "update_support_ticket");
    return this.withTransaction(auth, async (client) => {
      const tRes = await client.query<Record<string, unknown>>(
        "SELECT * FROM amal_support_tickets WHERE id = $1 FOR UPDATE",
        [ticketId]
      );
      const tRow = tRes.rows[0];
      if (!tRow) throw new NotFoundError(`Support ticket '${ticketId}' not found.`);
      const existing = mapSupportTicketRow(tRow);
      assertTenantAccess(auth, existing.ownerUserId, existing.tenantId);

      const updRes = await client.query<Record<string, unknown>>(
        `UPDATE amal_support_tickets
         SET status = $2, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existing.id, status]
      );
      const updated = mapSupportTicketRow(updRes.rows[0]!);
      await this.writeAuditLog(client, {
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
    return this.withTransaction(auth, async (client) => {
      const filter = tenantId ?? null;
      const ordAgg = await client.query<Record<string, unknown>>(
        `SELECT
           COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN total_etb ELSE 0 END), 0) AS gross_rev,
           COUNT(*)::int AS total_orders,
           COUNT(*) FILTER (WHERE status NOT IN ('COMPLETED', 'CANCELLED'))::int AS active_orders,
           COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed_orders
         FROM amal_orders
         WHERE ($1::text IS NULL OR tenant_id = $1)`,
        [filter]
      );
      const payAgg = await client.query<Record<string, unknown>>(
        `SELECT
           COALESCE(SUM(CASE WHEN verification_status = 'VERIFIED' THEN amount_etb ELSE 0 END), 0) AS verified_etb,
           COALESCE(SUM(CASE WHEN verification_status = 'PENDING_VERIFICATION' THEN amount_etb ELSE 0 END), 0) AS pending_etb,
           COALESCE(SUM(CASE WHEN verification_status = 'REFUNDED' THEN amount_etb ELSE 0 END), 0) AS refunded_etb
         FROM amal_payments
         WHERE ($1::text IS NULL OR tenant_id = $1)`,
        [filter]
      );
      const invAgg = await client.query<Record<string, unknown>>(
        `SELECT COUNT(*) FILTER (WHERE item_type = 'PRODUCT' AND stock_qty <= low_stock_threshold)::int AS low_stock
         FROM amal_products
         WHERE ($1::text IS NULL OR tenant_id = $1)`,
        [filter]
      );
      const empAgg = await client.query<Record<string, unknown>>(
        `SELECT COUNT(*) FILTER (WHERE shift_status = 'ON_SHIFT')::int AS on_shift
         FROM amal_employees
         WHERE ($1::text IS NULL OR tenant_id = $1)`,
        [filter]
      );
      const custAgg = await client.query<Record<string, unknown>>(
        "SELECT COUNT(*)::int AS cust_count FROM amal_customers WHERE ($1::text IS NULL OR tenant_id = $1)",
        [filter]
      );
      const qrAgg = await client.query<Record<string, unknown>>(
        "SELECT COALESCE(SUM(scan_count), 0)::bigint AS qr_scans FROM amal_qr_codes WHERE ($1::text IS NULL OR tenant_id = $1)",
        [filter]
      );
      const tktAgg = await client.query<Record<string, unknown>>(
        "SELECT COUNT(*) FILTER (WHERE status IN ('OPEN', 'IN_PROGRESS'))::int AS open_tickets FROM amal_support_tickets WHERE ($1::text IS NULL OR tenant_id = $1)",
        [filter]
      );

      const o = ordAgg.rows[0] ?? {};
      const p = payAgg.rows[0] ?? {};
      return {
        tenantId: filter,
        grossRevenueEtb: Number(o.gross_rev ?? 0),
        verifiedPaymentsEtb: Number(p.verified_etb ?? 0),
        pendingPaymentsEtb: Number(p.pending_etb ?? 0),
        refundedPaymentsEtb: Number(p.refunded_etb ?? 0),
        totalOrders: Number(o.total_orders ?? 0),
        activeOrders: Number(o.active_orders ?? 0),
        completedOrders: Number(o.completed_orders ?? 0),
        lowStockCount: Number(invAgg.rows[0]?.low_stock ?? 0),
        activeEmployeesCount: Number(empAgg.rows[0]?.on_shift ?? 0),
        totalCustomersCount: Number(custAgg.rows[0]?.cust_count ?? 0),
        totalQrScans: Number(qrAgg.rows[0]?.qr_scans ?? 0),
        openTicketsCount: Number(tktAgg.rows[0]?.open_tickets ?? 0)
      };
    });
  }

  async listAuditLogs(auth: AuthContext, tenantId?: string): Promise<AuditLogEntry[]> {
    return this.withTransaction(auth, async (client) => {
      const res = tenantId
        ? await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_audit_logs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 200",
            [tenantId]
          )
        : await client.query<Record<string, unknown>>(
            "SELECT * FROM amal_audit_logs ORDER BY created_at DESC LIMIT 200"
          );
      return res.rows.map(mapAuditLogRow);
    });
  }
}
