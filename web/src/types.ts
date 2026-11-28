export type AccountRole =
  | "PLATFORM_SUPER_ADMIN"
  | "PLATFORM_ADMIN"
  | "CORPORATE_OWNER"
  | "GENERAL_MANAGER"
  | "BUSINESS_OWNER"
  | "HOTEL_OWNER"
  | "HOTEL_MANAGER"
  | "RESTAURANT_OWNER"
  | "RESTAURANT_MANAGER"
  | "CAFE_OWNER"
  | "MERCHANT"
  | "BRANCH_MANAGER"
  | "CASHIER"
  | "KITCHEN_STAFF"
  | "RECEPTIONIST"
  | "DELIVERY_MANAGER"
  | "DELIVERY_AGENT"
  | "FINANCE_OFFICER"
  | "MARKETING_MANAGER"
  | "SUPPORT_AGENT"
  | "EMPLOYEE"
  | "CUSTOMER";

export type AmalLanguage = "EN" | "AM" | "OM";
export type AmalCurrency = "ETB" | "USD" | "EUR";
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

export type PaymentMethod = "TELEBIRR" | "CBE_BIRR" | "CHAPA" | "BANK_TRANSFER" | "CASH";
export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "COMPLETED"
  | "CANCELLED";

export interface HealthResponse {
  status: string;
  database: string;
  latencyMs: number | null;
  version: string;
  authorityMode: string;
  timestamp: string;
}

export interface AuthSessionResponse {
  userId: string;
  firebaseUid: string;
  email: string | null;
  displayName: string;
  authoritativeRole: AccountRole;
  isPlatformAdmin: boolean;
  tenantIds: string[];
  memberTenantIds?: string[];
  languageCode: AmalLanguage;
  currencyCode: AmalCurrency;
  accountStatus?: "ACTIVE" | "SUSPENDED";
  authorityMode: string;
}

export interface UserDto {
  id: string;
  firebaseUid: string;
  email: string | null;
  displayName: string;
  globalRole: AccountRole;
  accountStatus: "ACTIVE" | "SUSPENDED";
  languageCode: AmalLanguage;
  currencyCode: AmalCurrency;
  loyaltyPoints: number;
}

export interface TenantDto {
  id: string;
  ownerUserId: string;
  name: string;
  slug: string;
  subscriptionTier: SubscriptionTier;
  status: string;
  countryCode: string;
  defaultCurrency: AmalCurrency;
  version: number;
}

export interface BusinessDto {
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
  storefrontHeadline: string | null;
  orderingEnabled: boolean;
  bookingEnabled: boolean;
}

export interface BranchDto {
  id: string;
  tenantId: string;
  businessId: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  active: boolean;
}

export interface EmployeeDto {
  id: string;
  tenantId: string;
  businessId: string;
  branchId: string | null;
  userId: string | null;
  fullName: string;
  roleCode: AccountRole;
  phone: string;
  shiftStatus: "ON_SHIFT" | "OFF_SHIFT" | "ON_LEAVE";
}

export interface EmployeeInvitationDto {
  id: string;
  tenantId: string;
  businessId: string;
  inviteCode: string;
  email: string;
  fullName: string;
  roleCode: AccountRole;
  phone: string;
  status: "PENDING" | "ACCEPTED" | "REVOKED";
}

export interface ProductDto {
  id: string;
  tenantId: string;
  businessId: string;
  itemType: "PRODUCT" | "SERVICE" | "ROOM";
  categoryName: string;
  name: string;
  description: string | null;
  priceEtb: number;
  sku: string;
  stockQty: number;
  lowStockThreshold: number;
  available: boolean;
}

export interface MarketplaceListingDto {
  product: ProductDto;
  businessName: string;
  businessCategory: BusinessCategory;
  address: string;
  latitude: number;
  longitude: number;
}

export interface OrderDto {
  id: string;
  tenantId: string;
  businessId: string;
  orderType: "RESTAURANT" | "HOTEL" | "MARKETPLACE" | "SERVICE";
  customerName: string;
  tableOrRoomRef: string | null;
  itemsSummary: string;
  totalEtb: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: "UNPAID" | "PENDING_VERIFICATION" | "RECORDED" | "REFUNDED";
  txReference: string | null;
}

export interface PaymentDto {
  id: string;
  tenantId: string;
  orderId: string;
  amountEtb: number;
  currencyCode: AmalCurrency;
  paymentMethod: PaymentMethod;
  txReference: string;
  verificationStatus: "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED" | "REFUNDED";
  provider?: string | null;
  refundReason?: string | null;
}

export interface AuditLogDto {
  id: string;
  tenantId: string | null;
  actorFirebaseUid: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface ProductCategoryDto {
  id: string;
  tenantId: string;
  businessId: string;
  name: string;
  sortOrder: number;
}

export interface CustomerDto {
  id: string;
  tenantId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  loyaltyPoints: number;
  createdAt: string;
}

export type QrTargetType =
  | "TABLE"
  | "MENU"
  | "ROOM"
  | "PRODUCT"
  | "STOREFRONT"
  | "BOOKING"
  | "SERVICE";

export interface QrCodeDto {
  id: string;
  tenantId: string;
  businessId: string;
  targetType: QrTargetType;
  label: string;
  destinationUri: string;
  scanCount: number;
  active: boolean;
}

export type CampaignChannel = "IN_APP" | "WHATSAPP" | "SMS" | "EMAIL";

export interface CampaignDto {
  id: string;
  tenantId: string;
  businessId: string;
  title: string;
  promoCode: string;
  discountPercent: number;
  loyaltyPointsBonus: number;
  channel: CampaignChannel;
  status: string;
  redemptionsCount: number;
}

export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";

export interface SupportTicketDto {
  id: string;
  tenantId: string;
  businessId: string;
  subject: string;
  message: string;
  priority: TicketPriority;
  status: TicketStatus;
  createdAt: string;
}

export interface ReportsSummaryDto {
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
