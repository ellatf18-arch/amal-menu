import { VerifiedProviderWebhook } from "../payments/providers.js";
import {
  AccountRole,
  AuditLogEntry,
  AuthContext,
  BranchRecord,
  BusinessCategory,
  BusinessRecord,
  CampaignChannel,
  CampaignRecord,
  CustomerRecord,
  EmployeeInvitationRecord,
  EmployeeRecord,
  ItemType,
  MarketplaceListing,
  OrderItemInput,
  OrderRecord,
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentRecord,
  ProductCategoryRecord,
  ProductRecord,
  QrCodeRecord,
  QrTargetType,
  ReportsSummary,
  SubscriptionTier,
  SupportTicketRecord,
  TenantRecord,
  TicketPriority,
  TicketStatus,
  UserRecord,
  VerifiedFirebaseToken
} from "../types.js";

export interface CreateTenantInput {
  name: string;
  subscriptionTier: SubscriptionTier;
  countryCode: string;
  defaultCurrency: "ETB" | "USD" | "EUR";
}

export interface CreateBusinessInput {
  tenantId: string;
  name: string;
  category: BusinessCategory;
  subscriptionTier: SubscriptionTier;
  address: string;
  phone: string;
  latitude: number;
  longitude: number;
  storefrontHeadline: string | null;
}

export interface UpdateBusinessStorefrontInput {
  storefrontTheme?: string | null;
  storefrontHeadline?: string | null;
  openingHours?: string | null;
  orderingEnabled?: boolean;
  bookingEnabled?: boolean;
  subscriptionTier?: SubscriptionTier;
}

export interface CreateBranchInput {
  tenantId: string;
  businessId: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface InviteEmployeeInput {
  tenantId: string;
  businessId: string;
  branchId: string | null;
  email: string;
  fullName: string;
  roleCode: AccountRole;
  phone: string;
}

export interface CreateProductCategoryInput {
  tenantId: string;
  businessId: string;
  name: string;
  sortOrder: number;
}

export interface CreateProductInput {
  tenantId: string;
  businessId: string;
  branchId: string | null;
  itemType: ItemType;
  categoryName: string;
  name: string;
  description: string | null;
  priceEtb: number;
  sku: string;
  stockQty: number;
  lowStockThreshold: number;
}

export interface AdjustProductStockInput {
  deltaQty: number;
  reason: string;
}

export interface CreateCustomerInput {
  tenantId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
}

export interface CreateOrderInput {
  tenantId: string;
  businessId: string;
  branchId: string | null;
  orderType: OrderType;
  customerName: string;
  tableOrRoomRef: string | null;
  paymentMethod: PaymentMethod;
  txReference: string | null;
  items: OrderItemInput[];
}

export interface CreatePaymentInput {
  tenantId: string;
  orderId: string;
  amountEtb: number;
  currencyCode: "ETB" | "USD" | "EUR";
  paymentMethod: PaymentMethod;
  txReference: string;
}

export interface CreateQrCodeInput {
  tenantId: string;
  businessId: string;
  targetType: QrTargetType;
  label: string;
}

export interface CreateCampaignInput {
  tenantId: string;
  businessId: string;
  title: string;
  promoCode: string;
  discountPercent: number;
  loyaltyPointsBonus: number;
  channel: CampaignChannel;
}

export interface CreateSupportTicketInput {
  tenantId: string;
  businessId: string;
  subject: string;
  message: string;
  priority: TicketPriority;
}

export interface WebhookProcessResult {
  idempotentReplay: boolean;
  payment: PaymentRecord;
  orderPaymentStatus: string;
}

export interface AdminManageUserInput {
  accountStatus?: "ACTIVE" | "SUSPENDED";
  globalRole?: AccountRole;
  revokeSessions?: boolean;
}

export interface ReconcileBundleInput {
  schemaVersion: string;
  ownerFirebaseUid: string;
  businesses: Array<{
    id: string;
    idempotencyKey: string;
    name: string;
    category: BusinessCategory;
    branchCount: number;
    subscriptionTier: SubscriptionTier;
    approvalStatus: "PENDING" | "APPROVED" | "SUSPENDED";
    address: string;
    phone: string;
    latitude: number;
    longitude: number;
    version?: number;
  }>;
  branches: Array<{
    id: string;
    idempotencyKey: string;
    businessId: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    active: boolean;
  }>;
  catalogItems: Array<{
    id: string;
    idempotencyKey: string;
    businessId: string;
    itemType: ItemType;
    categoryName: string;
    name: string;
    priceEtb: number;
    sku: string;
    stockQty: number;
    available: boolean;
    version?: number;
  }>;
  orders: Array<{
    id: string;
    idempotencyKey: string;
    businessId: string;
    orderType: OrderType;
    customerName: string;
    itemsSummary: string;
    totalEtb: number;
    status: OrderStatus;
    paymentMethod: PaymentMethod;
    paymentStatus: "UNPAID" | "PENDING_VERIFICATION" | "RECORDED" | "REFUNDED";
    txReference: string | null;
    version?: number;
  }>;
}

export interface ReconcileResult {
  accepted: boolean;
  insertedCount: number;
  skippedIdempotentCount: number;
  conflicts: Array<{ entityType: string; entityId: string; reason: string; serverVersion: number }>;
  message: string;
}

export interface HealthStatus {
  database: "connected" | "unconfigured" | "error";
  latencyMs: number | null;
}

export interface AmalDataStore {
  checkHealth(): Promise<HealthStatus>;
  resolveOrSyncUserSession(
    token: VerifiedFirebaseToken,
    bootstrapEmail: string | undefined,
    requestedRole?: AccountRole,
    languageCode?: "EN" | "AM" | "OM",
    currencyCode?: "ETB" | "USD" | "EUR"
  ): Promise<{ user: UserRecord; auth: AuthContext }>;

  listUsers(auth: AuthContext): Promise<UserRecord[]>;
  manageUser(auth: AuthContext, userId: string, input: AdminManageUserInput): Promise<UserRecord>;

  createTenant(auth: AuthContext, input: CreateTenantInput, idempotencyKey?: string): Promise<TenantRecord>;
  listTenants(auth: AuthContext): Promise<TenantRecord[]>;
  getTenantById(auth: AuthContext, tenantId: string): Promise<TenantRecord>;
  updateTenantSubscription(
    auth: AuthContext,
    tenantId: string,
    subscriptionTier: SubscriptionTier
  ): Promise<TenantRecord>;

  reconcileTenant(
    auth: AuthContext,
    tenantId: string,
    payload: ReconcileBundleInput,
    idempotencyKey?: string
  ): Promise<ReconcileResult>;

  createBusiness(auth: AuthContext, input: CreateBusinessInput, idempotencyKey?: string): Promise<BusinessRecord>;
  listBusinesses(auth: AuthContext, tenantId?: string): Promise<BusinessRecord[]>;
  updateBusinessStorefront(
    auth: AuthContext,
    businessId: string,
    input: UpdateBusinessStorefrontInput
  ): Promise<BusinessRecord>;
  approveBusiness(
    auth: AuthContext,
    businessId: string,
    approvalStatus: "PENDING" | "APPROVED" | "SUSPENDED"
  ): Promise<BusinessRecord>;

  createBranch(auth: AuthContext, input: CreateBranchInput, idempotencyKey?: string): Promise<BranchRecord>;
  listBranches(auth: AuthContext, tenantId?: string): Promise<BranchRecord[]>;

  inviteEmployee(auth: AuthContext, input: InviteEmployeeInput): Promise<EmployeeInvitationRecord>;
  acceptEmployeeInvite(auth: AuthContext, inviteCode: string): Promise<EmployeeRecord>;
  listEmployees(auth: AuthContext, tenantId?: string): Promise<EmployeeRecord[]>;
  updateEmployeeShift(
    auth: AuthContext,
    employeeId: string,
    shiftStatus: "ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE"
  ): Promise<EmployeeRecord>;

  createProductCategory(
    auth: AuthContext,
    input: CreateProductCategoryInput,
    idempotencyKey?: string
  ): Promise<ProductCategoryRecord>;
  listProductCategories(auth: AuthContext, tenantId?: string, businessId?: string): Promise<ProductCategoryRecord[]>;

  createProduct(auth: AuthContext, input: CreateProductInput, idempotencyKey?: string): Promise<ProductRecord>;
  listProducts(auth: AuthContext, tenantId?: string, businessId?: string): Promise<ProductRecord[]>;
  adjustProductStock(auth: AuthContext, productId: string, input: AdjustProductStockInput): Promise<ProductRecord>;
  listMarketplace(auth: AuthContext): Promise<MarketplaceListing[]>;

  createCustomer(auth: AuthContext, input: CreateCustomerInput, idempotencyKey?: string): Promise<CustomerRecord>;
  listCustomers(auth: AuthContext, tenantId?: string): Promise<CustomerRecord[]>;

  createOrder(auth: AuthContext, input: CreateOrderInput, idempotencyKey?: string): Promise<OrderRecord>;
  listOrders(auth: AuthContext, tenantId?: string): Promise<OrderRecord[]>;
  updateOrderStatus(auth: AuthContext, orderId: string, status: OrderStatus): Promise<OrderRecord>;

  recordPayment(auth: AuthContext, input: CreatePaymentInput, idempotencyKey?: string): Promise<PaymentRecord>;
  listPayments(auth: AuthContext, tenantId?: string): Promise<PaymentRecord[]>;
  verifyPaymentWebhook(webhook: VerifiedProviderWebhook): Promise<WebhookProcessResult>;
  refundPayment(auth: AuthContext, paymentId: string, reason: string): Promise<PaymentRecord>;

  createQrCode(auth: AuthContext, input: CreateQrCodeInput, idempotencyKey?: string): Promise<QrCodeRecord>;
  listQrCodes(auth: AuthContext, tenantId?: string, businessId?: string): Promise<QrCodeRecord[]>;
  recordQrScan(auth: AuthContext, qrId: string): Promise<QrCodeRecord>;

  createCampaign(auth: AuthContext, input: CreateCampaignInput, idempotencyKey?: string): Promise<CampaignRecord>;
  listCampaigns(auth: AuthContext, tenantId?: string, businessId?: string): Promise<CampaignRecord[]>;

  createSupportTicket(
    auth: AuthContext,
    input: CreateSupportTicketInput,
    idempotencyKey?: string
  ): Promise<SupportTicketRecord>;
  listSupportTickets(auth: AuthContext, tenantId?: string): Promise<SupportTicketRecord[]>;
  updateSupportTicketStatus(
    auth: AuthContext,
    ticketId: string,
    status: TicketStatus
  ): Promise<SupportTicketRecord>;

  getReportsSummary(auth: AuthContext, tenantId?: string): Promise<ReportsSummary>;
  listAuditLogs(auth: AuthContext, tenantId?: string): Promise<AuditLogEntry[]>;
}
