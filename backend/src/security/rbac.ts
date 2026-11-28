import { ForbiddenError } from "../errors.js";
import { AccountRole, AuthContext, SubscriptionTier } from "../types.js";

export const PRIVILEGED_ADMIN_ROLES: ReadonlySet<AccountRole> = new Set([
  "PLATFORM_ADMIN",
  "PLATFORM_SUPER_ADMIN"
]);

export const SELF_ASSIGNABLE_ROLES: ReadonlySet<AccountRole> = new Set([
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

export const EMPLOYEE_ASSIGNABLE_ROLES: ReadonlySet<AccountRole> = new Set([
  "GENERAL_MANAGER",
  "HOTEL_MANAGER",
  "RECEPTIONIST",
  "RESTAURANT_MANAGER",
  "BRANCH_MANAGER",
  "EMPLOYEE",
  "CASHIER",
  "KITCHEN_STAFF",
  "DELIVERY_MANAGER",
  "DELIVERY_AGENT",
  "FINANCE_OFFICER",
  "MARKETING_MANAGER",
  "SUPPORT_AGENT"
]);

export const TENANT_WRITE_ROLES: ReadonlySet<AccountRole> = new Set([
  "PLATFORM_SUPER_ADMIN",
  "PLATFORM_ADMIN",
  "CORPORATE_OWNER",
  "GENERAL_MANAGER",
  "BUSINESS_OWNER",
  "HOTEL_OWNER",
  "HOTEL_MANAGER",
  "RESTAURANT_OWNER",
  "RESTAURANT_MANAGER",
  "CAFE_OWNER",
  "BRANCH_MANAGER",
  "MERCHANT"
]);

export const PRODUCT_WRITE_ROLES: ReadonlySet<AccountRole> = new Set([
  ...TENANT_WRITE_ROLES,
  "EMPLOYEE"
]);

export const ORDER_STATUS_WRITE_ROLES: ReadonlySet<AccountRole> = new Set([
  ...TENANT_WRITE_ROLES,
  "CASHIER",
  "KITCHEN_STAFF",
  "RECEPTIONIST",
  "DELIVERY_MANAGER",
  "DELIVERY_AGENT",
  "EMPLOYEE"
]);

export const PAYMENT_SUBMIT_ROLES: ReadonlySet<AccountRole> = new Set([
  ...TENANT_WRITE_ROLES,
  "FINANCE_OFFICER",
  "CASHIER",
  "CUSTOMER"
]);

export const PAYMENT_REFUND_ROLES: ReadonlySet<AccountRole> = new Set([
  "PLATFORM_SUPER_ADMIN",
  "PLATFORM_ADMIN",
  "CORPORATE_OWNER",
  "GENERAL_MANAGER",
  "BUSINESS_OWNER",
  "HOTEL_OWNER",
  "RESTAURANT_OWNER",
  "CAFE_OWNER",
  "MERCHANT",
  "FINANCE_OFFICER"
]);

export const MARKETING_WRITE_ROLES: ReadonlySet<AccountRole> = new Set([
  ...TENANT_WRITE_ROLES,
  "MARKETING_MANAGER"
]);

export const SUPPORT_WRITE_ROLES: ReadonlySet<AccountRole> = new Set([
  ...TENANT_WRITE_ROLES,
  "SUPPORT_AGENT",
  "EMPLOYEE",
  "CUSTOMER"
]);

export const PAYMENT_VERIFY_ROLES = PAYMENT_SUBMIT_ROLES;

export function isBootstrapAdminEmail(email: string | null, bootstrapEmail?: string): boolean {
  const configured = (bootstrapEmail || "eliastofik123@gmail.com").trim().toLowerCase();
  return Boolean(email && email.trim().toLowerCase() === configured);
}

export function resolveSafeRequestedRole(
  requestedRole: AccountRole | undefined,
  existingRole: AccountRole | undefined,
  email: string | null,
  emailVerified: boolean,
  bootstrapEmail?: string
): AccountRole {
  const bootstrapEligible = emailVerified && isBootstrapAdminEmail(email, bootstrapEmail);

  if (existingRole && PRIVILEGED_ADMIN_ROLES.has(existingRole)) {
    return existingRole;
  }

  if (requestedRole && PRIVILEGED_ADMIN_ROLES.has(requestedRole)) {
    if (!bootstrapEligible) {
      throw new ForbiddenError(
        "Privilege escalation blocked: administrator role requires verified platform admin assignment.",
        "PRIVILEGE_ESCALATION_BLOCKED"
      );
    }
    return requestedRole;
  }

  if (bootstrapEligible && !existingRole) {
    return "PLATFORM_SUPER_ADMIN";
  }

  if (requestedRole && SELF_ASSIGNABLE_ROLES.has(requestedRole)) {
    return requestedRole;
  }

  return existingRole ?? "BUSINESS_OWNER";
}

export function assertTenantAccess(
  auth: AuthContext,
  ownerUserId: string,
  tenantId?: string
): void {
  if (auth.isPlatformAdmin) return;
  if (auth.userId === ownerUserId) return;
  if (tenantId && auth.tenantIds.includes(tenantId)) return;
  if (tenantId && auth.memberTenantIds.includes(tenantId)) return;
  throw new ForbiddenError(
    "Cross-tenant access denied: caller does not own or belong to this tenant.",
    "CROSS_TENANT_FORBIDDEN"
  );
}

export function assertRoleAllowed(
  auth: AuthContext,
  allowedRoles: ReadonlySet<AccountRole>,
  actionName: string
): void {
  if (auth.isPlatformAdmin || allowedRoles.has(auth.globalRole)) {
    return;
  }
  throw new ForbiddenError(
    `Role '${auth.globalRole}' is not authorized to perform '${actionName}'.`,
    "INSUFFICIENT_ROLE"
  );
}

export function maxBranchesForTier(tier: SubscriptionTier): number {
  switch (tier) {
    case "STANDARD":
      return 1;
    case "PREMIUM":
      return 3;
    case "PREMIUM_PLUS":
      return 500;
  }
}

export function maxProductsForTier(tier: SubscriptionTier): number {
  switch (tier) {
    case "STANDARD":
      return 100;
    case "PREMIUM":
      return 1000;
    case "PREMIUM_PLUS":
      return 100000;
  }
}
