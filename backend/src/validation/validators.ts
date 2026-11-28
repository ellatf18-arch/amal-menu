import { ValidationError } from "../errors.js";
import {
  AccountRole,
  BusinessCategory,
  CampaignChannel,
  ItemType,
  OrderItemInput,
  OrderType,
  PaymentMethod,
  QrTargetType,
  SubscriptionTier,
  TicketPriority,
  TicketStatus
} from "../types.js";

const ALLOWED_CATEGORIES: ReadonlySet<string> = new Set([
  "HOTEL", "RESTAURANT", "CAFE", "BAKERY", "JUICE", "FAST_FOOD", "RETAIL", "GROCERY", "SERVICE"
]);
const ALLOWED_TIERS: ReadonlySet<string> = new Set(["STANDARD", "PREMIUM", "PREMIUM_PLUS"]);
const ALLOWED_ITEM_TYPES: ReadonlySet<string> = new Set(["PRODUCT", "SERVICE", "ROOM"]);
const ALLOWED_ORDER_TYPES: ReadonlySet<string> = new Set(["RESTAURANT", "HOTEL", "MARKETPLACE", "SERVICE"]);
const ALLOWED_PAYMENT_METHODS: ReadonlySet<string> = new Set([
  "TELEBIRR",
  "CBE_BIRR",
  "CHAPA",
  "BANK_TRANSFER",
  "CASH"
]);
const ALLOWED_QR_TARGETS: ReadonlySet<string> = new Set([
  "TABLE", "MENU", "ROOM", "PRODUCT", "STOREFRONT", "BOOKING", "SERVICE"
]);
const ALLOWED_CAMPAIGN_CHANNELS: ReadonlySet<string> = new Set(["IN_APP", "WHATSAPP", "SMS", "EMAIL"]);
const ALLOWED_TICKET_PRIORITIES: ReadonlySet<string> = new Set(["LOW", "MEDIUM", "HIGH", "URGENT"]);
const ALLOWED_TICKET_STATUSES: ReadonlySet<string> = new Set(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]);

const ALLOWED_ROLES: ReadonlySet<string> = new Set([
  "PLATFORM_SUPER_ADMIN",
  "PLATFORM_ADMIN",
  "CORPORATE_OWNER",
  "GENERAL_MANAGER",
  "BUSINESS_OWNER",
  "HOTEL_OWNER",
  "HOTEL_MANAGER",
  "RECEPTIONIST",
  "RESTAURANT_OWNER",
  "RESTAURANT_MANAGER",
  "CAFE_OWNER",
  "BRANCH_MANAGER",
  "MERCHANT",
  "EMPLOYEE",
  "CASHIER",
  "KITCHEN_STAFF",
  "DELIVERY_MANAGER",
  "DELIVERY_AGENT",
  "FINANCE_OFFICER",
  "MARKETING_MANAGER",
  "SUPPORT_AGENT",
  "CUSTOMER"
]);

export function requireObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ValidationError("Request body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

export function requireString(
  obj: Record<string, unknown>,
  field: string,
  minLen = 1,
  maxLen = 200
): string {
  const val = obj[field];
  if (typeof val !== "string") {
    throw new ValidationError(`Field '${field}' must be a string.`);
  }
  const trimmed = val.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new ValidationError(
      `Field '${field}' must be between ${minLen} and ${maxLen} characters.`
    );
  }
  return trimmed;
}

export function optionalString(
  obj: Record<string, unknown>,
  field: string,
  maxLen = 300
): string | null {
  const val = obj[field];
  if (val === undefined || val === null) return null;
  if (typeof val !== "string") {
    throw new ValidationError(`Field '${field}' must be a string if provided.`);
  }
  const trimmed = val.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLen) {
    throw new ValidationError(`Field '${field}' exceeds maximum length of ${maxLen}.`);
  }
  return trimmed;
}

export function optionalBoolean(obj: Record<string, unknown>, field: string): boolean | undefined {
  const val = obj[field];
  if (val === undefined) return undefined;
  if (typeof val !== "boolean") {
    throw new ValidationError(`Field '${field}' must be a boolean if provided.`);
  }
  return val;
}

export function requireNumber(
  obj: Record<string, unknown>,
  field: string,
  min = 0,
  max = 1_000_000_000
): number {
  const val = obj[field];
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new ValidationError(`Field '${field}' must be a finite number.`);
  }
  if (val < min || val > max) {
    throw new ValidationError(`Field '${field}' must be between ${min} and ${max}.`);
  }
  return val;
}

export function requireInteger(
  obj: Record<string, unknown>,
  field: string,
  min = 0,
  max = 1_000_000
): number {
  const num = requireNumber(obj, field, min, max);
  if (!Number.isInteger(num)) {
    throw new ValidationError(`Field '${field}' must be an integer.`);
  }
  return num;
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function requireEnum<T extends string>(
  obj: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<string>
): T {
  const val = requireString(obj, field, 1, 64).toUpperCase();
  if (!allowed.has(val)) {
    throw new ValidationError(`Invalid value '${val}' for '${field}'.`);
  }
  return val as T;
}

export function parseRole(raw: unknown): AccountRole | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") throw new ValidationError("Role must be a string.");
  const normalized = raw.trim().toUpperCase();
  if (!ALLOWED_ROLES.has(normalized)) {
    throw new ValidationError(`Unknown role '${normalized}'.`);
  }
  return normalized as AccountRole;
}

export function parseCategory(obj: Record<string, unknown>): BusinessCategory {
  return requireEnum<BusinessCategory>(obj, "category", ALLOWED_CATEGORIES);
}

export function parseTier(obj: Record<string, unknown>, fallback: SubscriptionTier = "STANDARD"): SubscriptionTier {
  if (obj.subscriptionTier === undefined) return fallback;
  return requireEnum<SubscriptionTier>(obj, "subscriptionTier", ALLOWED_TIERS);
}

export function parseItemType(obj: Record<string, unknown>): ItemType {
  if (obj.itemType === undefined) return "PRODUCT";
  return requireEnum<ItemType>(obj, "itemType", ALLOWED_ITEM_TYPES);
}

export function parseOrderType(obj: Record<string, unknown>): OrderType {
  if (obj.orderType === undefined) return "RESTAURANT";
  return requireEnum<OrderType>(obj, "orderType", ALLOWED_ORDER_TYPES);
}

export function parsePaymentMethod(obj: Record<string, unknown>): PaymentMethod {
  return requireEnum<PaymentMethod>(obj, "paymentMethod", ALLOWED_PAYMENT_METHODS);
}

export function parseQrTargetType(obj: Record<string, unknown>): QrTargetType {
  if (obj.targetType === undefined) return "TABLE";
  return requireEnum<QrTargetType>(obj, "targetType", ALLOWED_QR_TARGETS);
}

export function parseCampaignChannel(obj: Record<string, unknown>): CampaignChannel {
  if (obj.channel === undefined) return "IN_APP";
  return requireEnum<CampaignChannel>(obj, "channel", ALLOWED_CAMPAIGN_CHANNELS);
}

export function parseTicketPriority(obj: Record<string, unknown>): TicketPriority {
  if (obj.priority === undefined) return "MEDIUM";
  return requireEnum<TicketPriority>(obj, "priority", ALLOWED_TICKET_PRIORITIES);
}

export function parseTicketStatus(obj: Record<string, unknown>): TicketStatus {
  return requireEnum<TicketStatus>(obj, "status", ALLOWED_TICKET_STATUSES);
}

export function parseOrderItems(obj: Record<string, unknown>): OrderItemInput[] {
  const raw = obj.items;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) {
    throw new ValidationError("Order must include between 1 and 100 line items.");
  }
  return raw.map((entry, idx) => {
    const item = requireObject(entry);
    const productId = requireString(item, "productId", 2, 128);
    const quantity = requireInteger(item, "quantity", 1, 10000);
    if (!/^[A-Za-z0-9_-]+$/.test(productId)) {
      throw new ValidationError(`Invalid productId format at items[${idx}].`);
    }
    return { productId, quantity };
  });
}

export function sanitizeIdentifier(raw: string, fieldName: string): string {
  const trimmed = raw.trim();
  if (!/^[A-Za-z0-9_.:-]{2,128}$/.test(trimmed)) {
    throw new ValidationError(`Invalid ${fieldName} identifier.`);
  }
  return trimmed;
}

export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "tenant";
}
