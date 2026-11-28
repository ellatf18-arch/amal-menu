import {
  AccountRole,
  AuditLogEntry,
  BranchRecord,
  BusinessRecord,
  CampaignRecord,
  CustomerRecord,
  EmployeeInvitationRecord,
  EmployeeRecord,
  OrderRecord,
  PaymentRecord,
  ProductCategoryRecord,
  ProductRecord,
  QrCodeRecord,
  SupportTicketRecord,
  TenantRecord,
  UserRecord
} from "../types.js";

export function mapUserRow(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    firebaseUid: String(row.firebase_uid),
    email: (row.email as string | null) ?? null,
    emailVerified: Boolean(row.email_verified),
    displayName: String(row.display_name),
    globalRole: row.global_role as AccountRole,
    languageCode: row.language_code as "EN" | "AM" | "OM",
    currencyCode: row.currency_code as "ETB" | "USD" | "EUR",
    accountStatus: row.account_status as "ACTIVE" | "SUSPENDED",
    loyaltyPoints: Number(row.loyalty_points ?? 0),
    minTokenIat: Number(row.min_token_iat ?? 0),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapTenantRow(row: Record<string, unknown>): TenantRecord {
  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    slug: String(row.slug),
    subscriptionTier: row.subscription_tier as TenantRecord["subscriptionTier"],
    status: row.status as TenantRecord["status"],
    countryCode: String(row.country_code),
    defaultCurrency: row.default_currency as TenantRecord["defaultCurrency"],
    version: Number(row.version),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapBusinessRow(row: Record<string, unknown>): BusinessRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    category: row.category as BusinessRecord["category"],
    branchCount: Number(row.branch_count),
    subscriptionTier: row.subscription_tier as BusinessRecord["subscriptionTier"],
    approvalStatus: row.approval_status as BusinessRecord["approvalStatus"],
    address: String(row.address),
    phone: String(row.phone),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    storefrontTheme: (row.storefront_theme as string | null) ?? null,
    storefrontHeadline: (row.storefront_headline as string | null) ?? null,
    openingHours: (row.opening_hours as string | null) ?? null,
    orderingEnabled: Boolean(row.ordering_enabled),
    bookingEnabled: Boolean(row.booking_enabled),
    version: Number(row.version),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapBranchRow(row: Record<string, unknown>): BranchRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    address: String(row.address),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    active: Boolean(row.active),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapEmployeeRow(row: Record<string, unknown>): EmployeeRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    branchId: (row.branch_id as string | null) ?? null,
    ownerUserId: String(row.owner_user_id),
    userId: (row.user_id as string | null) ?? null,
    fullName: String(row.full_name),
    roleCode: row.role_code as AccountRole,
    phone: String(row.phone),
    shiftStatus: row.shift_status as EmployeeRecord["shiftStatus"],
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapEmployeeInviteRow(row: Record<string, unknown>): EmployeeInvitationRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    branchId: (row.branch_id as string | null) ?? null,
    ownerUserId: String(row.owner_user_id),
    inviteCode: String(row.invite_code),
    email: String(row.email),
    fullName: String(row.full_name),
    roleCode: row.role_code as AccountRole,
    phone: String(row.phone),
    status: row.status as EmployeeInvitationRecord["status"],
    acceptedByUserId: (row.accepted_by_user_id as string | null) ?? null,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    acceptedAt: row.accepted_at ? new Date(row.accepted_at as string | Date).toISOString() : null
  };
}

export function mapProductCategoryRow(row: Record<string, unknown>): ProductCategoryRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    ownerUserId: String(row.owner_user_id),
    name: String(row.name),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: new Date(row.created_at as string | Date).toISOString()
  };
}

export function mapProductRow(row: Record<string, unknown>): ProductRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    branchId: (row.branch_id as string | null) ?? null,
    ownerUserId: String(row.owner_user_id),
    itemType: row.item_type as ProductRecord["itemType"],
    categoryName: String(row.category_name),
    name: String(row.name),
    description: (row.description as string | null) ?? null,
    priceEtb: Number(row.price_etb),
    sku: String(row.sku),
    stockQty: Number(row.stock_qty),
    lowStockThreshold: Number(row.low_stock_threshold),
    available: Boolean(row.available),
    approved: Boolean(row.approved),
    version: Number(row.version),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapCustomerRow(row: Record<string, unknown>): CustomerRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    ownerUserId: String(row.owner_user_id),
    userId: (row.user_id as string | null) ?? null,
    fullName: String(row.full_name),
    phone: (row.phone as string | null) ?? null,
    email: (row.email as string | null) ?? null,
    loyaltyPoints: Number(row.loyalty_points ?? 0),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapOrderRow(row: Record<string, unknown>): OrderRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    branchId: (row.branch_id as string | null) ?? null,
    ownerUserId: String(row.owner_user_id),
    createdByUserId: (row.created_by_user_id as string | null) ?? null,
    orderType: row.order_type as OrderRecord["orderType"],
    customerName: String(row.customer_name),
    tableOrRoomRef: (row.table_or_room_ref as string | null) ?? null,
    itemsSummary: String(row.items_summary),
    totalEtb: Number(row.total_etb),
    status: row.status as OrderRecord["status"],
    paymentMethod: row.payment_method as OrderRecord["paymentMethod"],
    paymentStatus: row.payment_status as OrderRecord["paymentStatus"],
    txReference: (row.tx_reference as string | null) ?? null,
    deliveryAgentName: (row.delivery_agent_name as string | null) ?? null,
    version: Number(row.version),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapPaymentRow(row: Record<string, unknown>): PaymentRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    orderId: String(row.order_id),
    ownerUserId: String(row.owner_user_id),
    createdByUserId: (row.created_by_user_id as string | null) ?? null,
    amountEtb: Number(row.amount_etb),
    currencyCode: row.currency_code as PaymentRecord["currencyCode"],
    paymentMethod: row.payment_method as PaymentRecord["paymentMethod"],
    txReference: String(row.tx_reference),
    verificationStatus: row.verification_status as PaymentRecord["verificationStatus"],
    verifiedByUserId: (row.verified_by_user_id as string | null) ?? null,
    provider: (row.provider as PaymentRecord["provider"]) ?? null,
    providerEventId: (row.provider_event_id as string | null) ?? null,
    verifiedAt: row.verified_at ? new Date(row.verified_at as string | Date).toISOString() : null,
    refundedAt: row.refunded_at ? new Date(row.refunded_at as string | Date).toISOString() : null,
    refundedByUserId: (row.refunded_by_user_id as string | null) ?? null,
    refundReason: (row.refund_reason as string | null) ?? null,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapQrCodeRow(row: Record<string, unknown>): QrCodeRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    ownerUserId: String(row.owner_user_id),
    targetType: row.target_type as QrCodeRecord["targetType"],
    label: String(row.label),
    destinationUri: String(row.destination_uri),
    scanCount: Number(row.scan_count ?? 0),
    active: Boolean(row.active),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapCampaignRow(row: Record<string, unknown>): CampaignRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    ownerUserId: String(row.owner_user_id),
    title: String(row.title),
    promoCode: String(row.promo_code),
    discountPercent: Number(row.discount_percent ?? 0),
    loyaltyPointsBonus: Number(row.loyalty_points_bonus ?? 0),
    channel: row.channel as CampaignRecord["channel"],
    status: row.status as CampaignRecord["status"],
    redemptionsCount: Number(row.redemptions_count ?? 0),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapSupportTicketRow(row: Record<string, unknown>): SupportTicketRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    businessId: String(row.business_id),
    ownerUserId: String(row.owner_user_id),
    subject: String(row.subject),
    message: String(row.message),
    priority: row.priority as SupportTicketRecord["priority"],
    status: row.status as SupportTicketRecord["status"],
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString()
  };
}

export function mapAuditLogRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    tenantId: (row.tenant_id as string | null) ?? null,
    ownerUserId: String(row.owner_user_id),
    actorFirebaseUid: String(row.actor_firebase_uid),
    actorRole: String(row.actor_role),
    action: String(row.action),
    targetType: String(row.target_type),
    targetId: String(row.target_id),
    details: String(row.details),
    createdAt: new Date(row.created_at as string | Date).toISOString()
  };
}
