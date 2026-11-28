export interface WorkerEnv {
  API_VERSION?: string;
  AUTHORITY_MODE?: string;
  ALLOWED_ORIGINS?: string;
  ADMIN_BOOTSTRAP_EMAIL?: string;
  RATE_LIMIT_MAX_REQUESTS?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
  DATABASE_URL?: string;
  FIREBASE_PROJECT_ID?: string;
  INTERNAL_WORKER_SECRET?: string;
  TELEBIRR_WEBHOOK_SECRET?: string;
  CBE_BIRR_WEBHOOK_SECRET?: string;
  CHAPA_WEBHOOK_SECRET?: string;
}

export type AccountRole =
  | "PLATFORM_SUPER_ADMIN"
  | "PLATFORM_ADMIN"
  | "CORPORATE_OWNER"
  | "GENERAL_MANAGER"
  | "BUSINESS_OWNER"
  | "HOTEL_OWNER"
  | "HOTEL_MANAGER"
  | "RECEPTIONIST"
  | "RESTAURANT_OWNER"
  | "RESTAURANT_MANAGER"
  | "CAFE_OWNER"
  | "BRANCH_MANAGER"
  | "MERCHANT"
  | "EMPLOYEE"
  | "CASHIER"
  | "KITCHEN_STAFF"
  | "DELIVERY_MANAGER"
  | "DELIVERY_AGENT"
  | "FINANCE_OFFICER"
  | "MARKETING_MANAGER"
  | "SUPPORT_AGENT"
  | "CUSTOMER";

export type SubscriptionTier = "STANDARD" | "PREMIUM" | "PREMIUM_PLUS";
export type BusinessCategory =
  | "HOTEL"
  | "RESTAURANT"
  | "CAFE"
  | "BAKERY"
  | "JUICE"
  | "FAST_FOOD"
  | "RETAIL"
  | "GROCERY"
  | "SERVICE";

export type ItemType = "PRODUCT" | "SERVICE" | "ROOM";
export type OrderType = "RESTAURANT" | "HOTEL" | "MARKETPLACE" | "SERVICE";
export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "COMPLETED"
  | "CANCELLED";

export type PaymentMethod = "TELEBIRR" | "CBE_BIRR" | "CHAPA" | "BANK_TRANSFER" | "CASH";
export type PaymentProviderName = "TELEBIRR" | "CBE_BIRR" | "CHAPA";
export type PaymentStatus = "UNPAID" | "PENDING_VERIFICATION" | "RECORDED" | "REFUNDED";

export type QrTargetType = "TABLE" | "MENU" | "ROOM" | "PRODUCT" | "STOREFRONT" | "BOOKING" | "SERVICE";
export type CampaignChannel = "IN_APP" | "WHATSAPP" | "SMS" | "EMAIL";
export type CampaignStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "ENDED";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";

export interface VerifiedFirebaseToken {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  issuer: string;
  audience: string;
  issuedAt: number;
  expiresAt: number;
}

export interface AuthContext {
  userId: string;
  firebaseUid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string;
  globalRole: AccountRole;
  isPlatformAdmin: boolean;
  tenantIds: string[];
  memberTenantIds: string[];
}

export interface UserRecord {
  id: string;
  firebaseUid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string;
  globalRole: AccountRole;
  languageCode: "EN" | "AM" | "OM";
  currencyCode: "ETB" | "USD" | "EUR";
  accountStatus: "ACTIVE" | "SUSPENDED";
  loyaltyPoints: number;
  minTokenIat: number;
  createdAt: string;
  updatedAt: string;
}

export interface TenantRecord {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string;
  subscriptionTier: SubscriptionTier;
  status: "ACTIVE" | "SUSPENDED" | "PENDING";
  countryCode: string;
  defaultCurrency: "ETB" | "USD" | "EUR";
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessRecord {
  id: string;
  tenantId: string;
  ownerUserId: string;
  name: string;
  category: BusinessCategory;
  branchCount: number;
  subscriptionTier: SubscriptionTier;
  approvalStatus: "PENDING" | "APPROVED" | "SUSPENDED";
  address: string;
  phone: string;
  latitude: number;
  longitude: number;
  storefrontTheme: string | null;
  storefrontHeadline: string | null;
  openingHours: string | null;
  orderingEnabled: boolean;
  bookingEnabled: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface BranchRecord {
  id: string;
  tenantId: string;
  businessId: string;
  ownerUserId: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeRecord {
  id: string;
  tenantId: string;
  businessId: string;
  branchId: string | null;
  ownerUserId: string;
  userId: string | null;
  fullName: string;
  roleCode: AccountRole;
  phone: string;
  shiftStatus: "ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE";
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeInvitationRecord {
  id: string;
  tenantId: string;
  businessId: string;
  branchId: string | null;
  ownerUserId: string;
  inviteCode: string;
  email: string;
  fullName: string;
  roleCode: AccountRole;
  phone: string;
  status: "PENDING" | "ACCEPTED" | "REVOKED";
  acceptedByUserId: string | null;
  createdAt: string;
  acceptedAt: string | null;
}

export interface ProductCategoryRecord {
  id: string;
  tenantId: string;
  businessId: string;
  ownerUserId: string;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export interface ProductRecord {
  id: string;
  tenantId: string;
  businessId: string;
  branchId: string | null;
  ownerUserId: string;
  itemType: ItemType;
  categoryName: string;
  name: string;
  description: string | null;
  priceEtb: number;
  sku: string;
  stockQty: number;
  lowStockThreshold: number;
  available: boolean;
  approved: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  tenantId: string;
  ownerUserId: string;
  userId: string | null;
  fullName: string;
  phone: string | null;
  email: string | null;
  loyaltyPoints: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItemInput {
  productId: string;
  quantity: number;
}

export interface OrderRecord {
  id: string;
  tenantId: string;
  businessId: string;
  branchId: string | null;
  ownerUserId: string;
  createdByUserId: string | null;
  orderType: OrderType;
  customerName: string;
  tableOrRoomRef: string | null;
  itemsSummary: string;
  totalEtb: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  txReference: string | null;
  deliveryAgentName: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  tenantId: string;
  orderId: string;
  ownerUserId: string;
  createdByUserId: string | null;
  amountEtb: number;
  currencyCode: "ETB" | "USD" | "EUR";
  paymentMethod: PaymentMethod;
  txReference: string;
  verificationStatus: "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED" | "REFUNDED";
  verifiedByUserId: string | null;
  provider: PaymentProviderName | null;
  providerEventId: string | null;
  verifiedAt: string | null;
  refundedAt: string | null;
  refundedByUserId: string | null;
  refundReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QrCodeRecord {
  id: string;
  tenantId: string;
  businessId: string;
  ownerUserId: string;
  targetType: QrTargetType;
  label: string;
  destinationUri: string;
  scanCount: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecord {
  id: string;
  tenantId: string;
  businessId: string;
  ownerUserId: string;
  title: string;
  promoCode: string;
  discountPercent: number;
  loyaltyPointsBonus: number;
  channel: CampaignChannel;
  status: CampaignStatus;
  redemptionsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketRecord {
  id: string;
  tenantId: string;
  businessId: string;
  ownerUserId: string;
  subject: string;
  message: string;
  priority: TicketPriority;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ReportsSummary {
  tenantId: string | null;
  grossRevenueEtb: number;
  verifiedPaymentsEtb: number;
  pendingPaymentsEtb: number;
  refundedPaymentsEtb: number;
  totalOrders: number;
  activeOrders: number;
  completedOrders: number;
  lowStockCount: number;
  activeEmployeesCount: number;
  totalCustomersCount: number;
  totalQrScans: number;
  openTicketsCount: number;
}

export interface MarketplaceListing {
  product: ProductRecord;
  businessName: string;
  businessCategory: BusinessCategory;
  address: string;
  latitude: number;
  longitude: number;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string | null;
  ownerUserId: string;
  actorFirebaseUid: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}
