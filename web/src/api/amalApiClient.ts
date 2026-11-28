import {
  AccountRole,
  AmalCurrency,
  AmalLanguage,
  AuditLogDto,
  AuthSessionResponse,
  BranchDto,
  BusinessCategory,
  BusinessDto,
  CampaignChannel,
  CampaignDto,
  CustomerDto,
  EmployeeDto,
  EmployeeInvitationDto,
  HealthResponse,
  MarketplaceListingDto,
  OrderDto,
  OrderStatus,
  PaymentDto,
  PaymentMethod,
  ProductCategoryDto,
  ProductDto,
  QrCodeDto,
  QrTargetType,
  ReportsSummaryDto,
  SubscriptionTier,
  SupportTicketDto,
  TenantDto,
  TicketPriority,
  TicketStatus,
  UserDto
} from "../types.js";

export interface WebTokenProvider {
  getIdToken(forceRefresh?: boolean): Promise<string | null>;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }
}

export function validateApiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ApiClientError(
      0,
      "BACKEND_UNCONFIGURED",
      "AMAL_API_BASE_URL is not configured."
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ApiClientError(0, "INVALID_BASE_URL", "Invalid AMAL_API_BASE_URL format.");
  }
  const isLocal =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
    throw new ApiClientError(
      0,
      "INSECURE_BASE_URL",
      "AMAL_API_BASE_URL must use HTTPS outside localhost."
    );
  }
  return trimmed.replace(/\/+$/, "");
}

export class AmalWebApiClient {
  private readonly baseUrl: string;

  constructor(
    rawBaseUrl: string,
    private readonly tokenProvider: WebTokenProvider,
    private readonly fetchImpl: typeof fetch = fetch
  ) {
    this.baseUrl = validateApiBaseUrl(rawBaseUrl);
  }

  private async request<T>(
    method: string,
    path: string,
    options: {
      requireAuth?: boolean;
      body?: unknown;
      idempotencyKey?: string;
    } = {}
  ): Promise<T> {
    const requireAuth = options.requireAuth ?? true;
    const execute = async (forceRefresh: boolean): Promise<Response> => {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "X-Amal-Client": "web-saas"
      };
      if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      if (options.idempotencyKey) {
        headers["Idempotency-Key"] = options.idempotencyKey;
      }
      if (requireAuth) {
        const token = await this.tokenProvider.getIdToken(forceRefresh);
        if (!token) {
          throw new ApiClientError(401, "NOT_SIGNED_IN", "Please sign in with Google to continue.");
        }
        headers["Authorization"] = `Bearer ${token}`;
      }
      return this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined
      });
    };

    let res = await execute(false);
    if (res.status === 401 && requireAuth) {
      res = await execute(true);
    }

    const json = (await res.json().catch(() => null)) as
      | (T & { error?: { code?: string; message?: string } })
      | null;

    if (!res.ok) {
      const code = json?.error?.code ?? `HTTP_${res.status}`;
      const message = json?.error?.message ?? `Request failed (${res.status}).`;
      throw new ApiClientError(res.status, code, message);
    }

    if (!json) {
      throw new ApiClientError(res.status, "EMPTY_RESPONSE", "Empty JSON response from server.");
    }
    return json;
  }

  getHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>("GET", "/api/v1/health", { requireAuth: false });
  }

  syncSession(params?: {
    requestedRole?: string;
    languageCode?: AmalLanguage;
    currencyCode?: AmalCurrency;
  }): Promise<AuthSessionResponse> {
    if (!params) {
      return this.request<AuthSessionResponse>("GET", "/api/v1/auth/session");
    }
    return this.request<AuthSessionResponse>("POST", "/api/v1/auth/session", { body: params });
  }

  listUsers(): Promise<{ users: UserDto[] }> {
    return this.request<{ users: UserDto[] }>("GET", "/api/v1/admin/users");
  }

  manageUser(
    userId: string,
    input: { accountStatus?: "ACTIVE" | "SUSPENDED"; globalRole?: AccountRole; revokeSessions?: boolean }
  ): Promise<{ user: UserDto }> {
    return this.request<{ user: UserDto }>(
      "PATCH",
      `/api/v1/admin/users/${encodeURIComponent(userId)}`,
      { body: input }
    );
  }

  listTenants(): Promise<{ tenants: TenantDto[] }> {
    return this.request<{ tenants: TenantDto[] }>("GET", "/api/v1/tenants");
  }

  createTenant(
    input: { name: string; subscriptionTier: SubscriptionTier; defaultCurrency: AmalCurrency },
    idempotencyKey?: string
  ): Promise<{ tenant: TenantDto }> {
    return this.request<{ tenant: TenantDto }>("POST", "/api/v1/tenants", {
      body: input,
      idempotencyKey
    });
  }

  updateTenantSubscription(
    tenantId: string,
    subscriptionTier: SubscriptionTier
  ): Promise<{ tenant: TenantDto }> {
    return this.request<{ tenant: TenantDto }>(
      "PATCH",
      `/api/v1/tenants/${encodeURIComponent(tenantId)}/subscription`,
      { body: { subscriptionTier } }
    );
  }

  listBusinesses(tenantId?: string): Promise<{ businesses: BusinessDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ businesses: BusinessDto[] }>("GET", `/api/v1/businesses${query}`);
  }

  createBusiness(
    input: {
      tenantId: string;
      name: string;
      category: BusinessCategory;
      subscriptionTier: SubscriptionTier;
      address: string;
      phone: string;
      latitude: number;
      longitude: number;
      storefrontHeadline?: string;
    },
    idempotencyKey?: string
  ): Promise<{ business: BusinessDto }> {
    return this.request<{ business: BusinessDto }>("POST", "/api/v1/businesses", {
      body: input,
      idempotencyKey
    });
  }

  approveBusiness(
    businessId: string,
    approvalStatus: "PENDING" | "APPROVED" | "SUSPENDED"
  ): Promise<{ business: BusinessDto }> {
    return this.request<{ business: BusinessDto }>(
      "PATCH",
      `/api/v1/businesses/${encodeURIComponent(businessId)}/approval`,
      { body: { approvalStatus } }
    );
  }

  listBranches(tenantId?: string): Promise<{ branches: BranchDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ branches: BranchDto[] }>("GET", `/api/v1/branches${query}`);
  }

  createBranch(
    input: {
      tenantId: string;
      businessId: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
    },
    idempotencyKey?: string
  ): Promise<{ branch: BranchDto }> {
    return this.request<{ branch: BranchDto }>("POST", "/api/v1/branches", {
      body: input,
      idempotencyKey
    });
  }

  inviteEmployee(input: {
    tenantId: string;
    businessId: string;
    branchId?: string;
    email: string;
    fullName: string;
    roleCode: AccountRole;
    phone: string;
  }): Promise<{ invitation: EmployeeInvitationDto }> {
    return this.request<{ invitation: EmployeeInvitationDto }>("POST", "/api/v1/employees/invite", {
      body: input
    });
  }

  acceptEmployeeInvite(inviteCode: string): Promise<{ employee: EmployeeDto }> {
    return this.request<{ employee: EmployeeDto }>("POST", "/api/v1/employees/accept", {
      body: { inviteCode }
    });
  }

  listEmployees(tenantId?: string): Promise<{ employees: EmployeeDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ employees: EmployeeDto[] }>("GET", `/api/v1/employees${query}`);
  }

  updateEmployeeShift(
    employeeId: string,
    shiftStatus: "ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE"
  ): Promise<{ employee: EmployeeDto }> {
    return this.request<{ employee: EmployeeDto }>(
      "PATCH",
      `/api/v1/employees/${encodeURIComponent(employeeId)}/shift`,
      { body: { shiftStatus } }
    );
  }

  listProducts(tenantId?: string, businessId?: string): Promise<{ products: ProductDto[] }> {
    const params = new URLSearchParams();
    if (tenantId) params.set("tenantId", tenantId);
    if (businessId) params.set("businessId", businessId);
    const qs = params.toString();
    return this.request<{ products: ProductDto[] }>("GET", `/api/v1/products${qs ? `?${qs}` : ""}`);
  }

  createProduct(
    input: {
      tenantId: string;
      businessId: string;
      itemType: "PRODUCT" | "SERVICE" | "ROOM";
      categoryName: string;
      name: string;
      priceEtb: number;
      sku: string;
      stockQty: number;
    },
    idempotencyKey?: string
  ): Promise<{ product: ProductDto }> {
    return this.request<{ product: ProductDto }>("POST", "/api/v1/products", {
      body: input,
      idempotencyKey
    });
  }

  listMarketplace(): Promise<{ listings: MarketplaceListingDto[] }> {
    return this.request<{ listings: MarketplaceListingDto[] }>("GET", "/api/v1/marketplace");
  }

  listOrders(tenantId?: string): Promise<{ orders: OrderDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ orders: OrderDto[] }>("GET", `/api/v1/orders${query}`);
  }

  createOrder(
    input: {
      tenantId: string;
      businessId: string;
      orderType: "RESTAURANT" | "HOTEL" | "MARKETPLACE" | "SERVICE";
      customerName: string;
      tableOrRoomRef?: string;
      paymentMethod: PaymentMethod;
      txReference?: string;
      items: Array<{ productId: string; quantity: number }>;
    },
    idempotencyKey?: string
  ): Promise<{ order: OrderDto }> {
    return this.request<{ order: OrderDto }>("POST", "/api/v1/orders", {
      body: input,
      idempotencyKey
    });
  }

  updateOrderStatus(orderId: string, status: OrderStatus): Promise<{ order: OrderDto }> {
    return this.request<{ order: OrderDto }>(
      "PATCH",
      `/api/v1/orders/${encodeURIComponent(orderId)}/status`,
      { body: { status } }
    );
  }

  listPayments(tenantId?: string): Promise<{ payments: PaymentDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ payments: PaymentDto[] }>("GET", `/api/v1/payments${query}`);
  }

  recordPayment(
    input: {
      tenantId: string;
      orderId: string;
      amountEtb: number;
      currencyCode: AmalCurrency;
      paymentMethod: PaymentMethod;
      txReference: string;
    },
    idempotencyKey?: string
  ): Promise<{ payment: PaymentDto }> {
    // Clients never transmit verificationStatus='VERIFIED'; server sets PENDING_VERIFICATION
    return this.request<{ payment: PaymentDto }>("POST", "/api/v1/payments", {
      body: input,
      idempotencyKey
    });
  }

  refundPayment(paymentId: string, reason: string): Promise<{ payment: PaymentDto }> {
    return this.request<{ payment: PaymentDto }>(
      "POST",
      `/api/v1/payments/${encodeURIComponent(paymentId)}/refund`,
      { body: { reason } }
    );
  }

  listAuditLogs(tenantId?: string): Promise<{ auditLogs: AuditLogDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ auditLogs: AuditLogDto[] }>("GET", `/api/v1/audit-logs${query}`);
  }

  updateBusinessStorefront(
    businessId: string,
    input: {
      storefrontTheme?: string;
      storefrontHeadline?: string;
      openingHours?: string;
      orderingEnabled?: boolean;
      bookingEnabled?: boolean;
      subscriptionTier?: SubscriptionTier;
    }
  ): Promise<{ business: BusinessDto }> {
    return this.request<{ business: BusinessDto }>(
      "PATCH",
      `/api/v1/businesses/${encodeURIComponent(businessId)}`,
      { body: input }
    );
  }

  listProductCategories(
    tenantId?: string,
    businessId?: string
  ): Promise<{ categories: ProductCategoryDto[] }> {
    const params = new URLSearchParams();
    if (tenantId) params.set("tenantId", tenantId);
    if (businessId) params.set("businessId", businessId);
    const qs = params.toString();
    return this.request<{ categories: ProductCategoryDto[] }>(
      "GET",
      `/api/v1/product-categories${qs ? `?${qs}` : ""}`
    );
  }

  createProductCategory(
    input: { tenantId: string; businessId: string; name: string; sortOrder?: number },
    idempotencyKey?: string
  ): Promise<{ category: ProductCategoryDto }> {
    return this.request<{ category: ProductCategoryDto }>("POST", "/api/v1/product-categories", {
      body: input,
      idempotencyKey
    });
  }

  adjustProductStock(
    productId: string,
    deltaQty: number,
    reason = "MANUAL_RESTOCK"
  ): Promise<{ product: ProductDto }> {
    return this.request<{ product: ProductDto }>(
      "PATCH",
      `/api/v1/products/${encodeURIComponent(productId)}/stock`,
      { body: { deltaQty, reason } }
    );
  }

  listCustomers(tenantId?: string): Promise<{ customers: CustomerDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ customers: CustomerDto[] }>("GET", `/api/v1/customers${query}`);
  }

  createCustomer(
    input: { tenantId: string; fullName: string; phone?: string; email?: string },
    idempotencyKey?: string
  ): Promise<{ customer: CustomerDto }> {
    return this.request<{ customer: CustomerDto }>("POST", "/api/v1/customers", {
      body: input,
      idempotencyKey
    });
  }

  listQrCodes(tenantId?: string, businessId?: string): Promise<{ qrCodes: QrCodeDto[] }> {
    const params = new URLSearchParams();
    if (tenantId) params.set("tenantId", tenantId);
    if (businessId) params.set("businessId", businessId);
    const qs = params.toString();
    return this.request<{ qrCodes: QrCodeDto[] }>("GET", `/api/v1/qr-codes${qs ? `?${qs}` : ""}`);
  }

  createQrCode(
    input: { tenantId: string; businessId: string; targetType: QrTargetType; label: string },
    idempotencyKey?: string
  ): Promise<{ qrCode: QrCodeDto }> {
    return this.request<{ qrCode: QrCodeDto }>("POST", "/api/v1/qr-codes", {
      body: input,
      idempotencyKey
    });
  }

  recordQrScan(qrId: string): Promise<{ qrCode: QrCodeDto }> {
    return this.request<{ qrCode: QrCodeDto }>(
      "POST",
      `/api/v1/qr-codes/${encodeURIComponent(qrId)}/scan`,
      { body: {} }
    );
  }

  listCampaigns(tenantId?: string, businessId?: string): Promise<{ campaigns: CampaignDto[] }> {
    const params = new URLSearchParams();
    if (tenantId) params.set("tenantId", tenantId);
    if (businessId) params.set("businessId", businessId);
    const qs = params.toString();
    return this.request<{ campaigns: CampaignDto[] }>(
      "GET",
      `/api/v1/campaigns${qs ? `?${qs}` : ""}`
    );
  }

  createCampaign(
    input: {
      tenantId: string;
      businessId: string;
      title: string;
      promoCode: string;
      discountPercent: number;
      loyaltyPointsBonus?: number;
      channel: CampaignChannel;
    },
    idempotencyKey?: string
  ): Promise<{ campaign: CampaignDto }> {
    return this.request<{ campaign: CampaignDto }>("POST", "/api/v1/campaigns", {
      body: input,
      idempotencyKey
    });
  }

  listTickets(tenantId?: string): Promise<{ tickets: SupportTicketDto[] }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ tickets: SupportTicketDto[] }>("GET", `/api/v1/tickets${query}`);
  }

  createTicket(
    input: {
      tenantId: string;
      businessId: string;
      subject: string;
      message: string;
      priority: TicketPriority;
    },
    idempotencyKey?: string
  ): Promise<{ ticket: SupportTicketDto }> {
    return this.request<{ ticket: SupportTicketDto }>("POST", "/api/v1/tickets", {
      body: input,
      idempotencyKey
    });
  }

  updateTicketStatus(ticketId: string, status: TicketStatus): Promise<{ ticket: SupportTicketDto }> {
    return this.request<{ ticket: SupportTicketDto }>(
      "PATCH",
      `/api/v1/tickets/${encodeURIComponent(ticketId)}/status`,
      { body: { status } }
    );
  }

  getReportsSummary(tenantId?: string): Promise<{ summary: ReportsSummaryDto }> {
    const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : "";
    return this.request<{ summary: ReportsSummaryDto }>(
      "GET",
      `/api/v1/reports/summary${query}`
    );
  }
}
