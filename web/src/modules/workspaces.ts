import { AccountRole, AmalCurrency, AmalLanguage } from "../types.js";

export type WorkspaceSectionId =
  | "LANDING"
  | "ADMIN"
  | "OWNER"
  | "HOTEL"
  | "RESTAURANT"
  | "CAFE_BAKERY"
  | "EMPLOYEE"
  | "CUSTOMER"
  | "MARKETPLACE"
  | "ORDERS_SALES"
  | "PRODUCTS_INVENTORY"
  | "PAYMENTS_FINANCE"
  | "MARKETING_REPORTING";

export interface WorkspaceDefinition {
  id: WorkspaceSectionId;
  title: string;
  subtitle: string;
  requiresAuth: boolean;
  allowedRoles: ReadonlyArray<AccountRole> | "ANY_AUTHENTICATED";
}

export const AMAL_WORKSPACES: ReadonlyArray<WorkspaceDefinition> = [
  {
    id: "LANDING",
    title: "Main AMAL Website",
    subtitle: "One Platform. Infinite Possibilities. Connected multi-tenant SaaS OS.",
    requiresAuth: false,
    allowedRoles: "ANY_AUTHENTICATED"
  },
  {
    id: "ADMIN",
    title: "Platform Admin",
    subtitle: "Global tenant governance, approvals, subscriptions & immutable audit logs.",
    requiresAuth: true,
    allowedRoles: ["PLATFORM_SUPER_ADMIN", "PLATFORM_ADMIN"]
  },
  {
    id: "OWNER",
    title: "Business Owner",
    subtitle: "Corporate tenants, multi-branch storefronts, KPIs & Neon reconciliation.",
    requiresAuth: true,
    allowedRoles: [
      "PLATFORM_SUPER_ADMIN",
      "PLATFORM_ADMIN",
      "CORPORATE_OWNER",
      "GENERAL_MANAGER",
      "BUSINESS_OWNER",
      "HOTEL_OWNER",
      "RESTAURANT_OWNER",
      "CAFE_OWNER",
      "MERCHANT",
      "BRANCH_MANAGER"
    ]
  },
  {
    id: "HOTEL",
    title: "Hotel & Hospitality",
    subtitle: "Executive suites, room availability, guest check-in & conference packages.",
    requiresAuth: true,
    allowedRoles: [
      "PLATFORM_SUPER_ADMIN",
      "PLATFORM_ADMIN",
      "CORPORATE_OWNER",
      "GENERAL_MANAGER",
      "HOTEL_OWNER",
      "HOTEL_MANAGER",
      "BUSINESS_OWNER",
      "RECEPTIONIST"
    ]
  },
  {
    id: "RESTAURANT",
    title: "Restaurant & Dining",
    subtitle: "Table QR menus, kitchen queue tickets & dining settlement.",
    requiresAuth: true,
    allowedRoles: [
      "PLATFORM_SUPER_ADMIN",
      "PLATFORM_ADMIN",
      "CORPORATE_OWNER",
      "GENERAL_MANAGER",
      "RESTAURANT_OWNER",
      "RESTAURANT_MANAGER",
      "BUSINESS_OWNER",
      "KITCHEN_STAFF",
      "CASHIER"
    ]
  },
  {
    id: "CAFE_BAKERY",
    title: "Café, Juice & Bakery",
    subtitle: "Espresso bar, fresh pastry batches, rapid counter POS & takeaway orders.",
    requiresAuth: true,
    allowedRoles: [
      "PLATFORM_SUPER_ADMIN",
      "PLATFORM_ADMIN",
      "CORPORATE_OWNER",
      "GENERAL_MANAGER",
      "CAFE_OWNER",
      "BUSINESS_OWNER",
      "MERCHANT",
      "CASHIER",
      "KITCHEN_STAFF"
    ]
  },
  {
    id: "EMPLOYEE",
    title: "Employee Workspace",
    subtitle: "Active shifts, fulfillment queues, delivery dispatches & table service.",
    requiresAuth: true,
    allowedRoles: "ANY_AUTHENTICATED"
  },
  {
    id: "CUSTOMER",
    title: "Customer Portal",
    subtitle: "Live order status, Telebirr/CBE receipts & loyalty rewards.",
    requiresAuth: true,
    allowedRoles: "ANY_AUTHENTICATED"
  },
  {
    id: "MARKETPLACE",
    title: "AMAL Marketplace",
    subtitle: "Unified discovery across verified Jimma & Ethiopian merchants.",
    requiresAuth: true,
    allowedRoles: "ANY_AUTHENTICATED"
  },
  {
    id: "ORDERS_SALES",
    title: "Orders & Sales",
    subtitle: "Real-time multi-channel order book & transactional fulfillment.",
    requiresAuth: true,
    allowedRoles: "ANY_AUTHENTICATED"
  },
  {
    id: "PRODUCTS_INVENTORY",
    title: "Products & Inventory",
    subtitle: "Catalog SKUs, atomic stock ledger & low-stock replenishment alerts.",
    requiresAuth: true,
    allowedRoles: "ANY_AUTHENTICATED"
  },
  {
    id: "PAYMENTS_FINANCE",
    title: "Payments & Finance",
    subtitle: "Telebirr, CBE Birr, bank transfer verification & revenue accounting.",
    requiresAuth: true,
    allowedRoles: [
      "PLATFORM_SUPER_ADMIN",
      "PLATFORM_ADMIN",
      "BUSINESS_OWNER",
      "HOTEL_OWNER",
      "RESTAURANT_OWNER",
      "CAFE_OWNER",
      "BRANCH_MANAGER",
      "FINANCE_OFFICER",
      "CASHIER"
    ]
  },
  {
    id: "MARKETING_REPORTING",
    title: "Marketing & Reporting",
    subtitle: "Promo campaigns, loyalty bonuses & cross-branch performance reports.",
    requiresAuth: true,
    allowedRoles: [
      "PLATFORM_SUPER_ADMIN",
      "PLATFORM_ADMIN",
      "BUSINESS_OWNER",
      "HOTEL_OWNER",
      "RESTAURANT_OWNER",
      "CAFE_OWNER",
      "MARKETING_MANAGER",
      "BRANCH_MANAGER"
    ]
  }
];

export function canAccessWorkspace(
  workspace: WorkspaceDefinition,
  isAuthenticated: boolean,
  role: AccountRole | null
): boolean {
  if (!workspace.requiresAuth) return true;
  if (!isAuthenticated || !role) return false;
  if (role === "PLATFORM_SUPER_ADMIN" || role === "PLATFORM_ADMIN") return true;
  if (workspace.allowedRoles === "ANY_AUTHENTICATED") return true;
  return workspace.allowedRoles.includes(role);
}

export function formatMoney(amountEtb: number, currency: AmalCurrency): string {
  const safe = Number.isFinite(amountEtb) ? amountEtb : 0;
  switch (currency) {
    case "ETB":
      return `ETB ${safe.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "USD":
      return `$ ${(safe * 0.0082).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "EUR":
      return `€ ${(safe * 0.0076).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

export interface WebLocalizedStrings {
  tagline: string;
  signInPrompt: string;
  syncButton: string;
  openWorkspace: string;
  signInRequired: string;
  heroDescription: string;
}

export const WEB_STRINGS: Record<AmalLanguage, WebLocalizedStrings> = {
  EN: {
    tagline: "ONE PLATFORM. INFINITE POSSIBILITIES.",
    signInPrompt: "Authenticate via Firebase Google Sign-In to connect to Neon PostgreSQL.",
    syncButton: "Sync Backend",
    openWorkspace: "Open Workspace",
    signInRequired: "Sign In Required",
    heroDescription:
      "Unified SaaS operating system connecting Hotels, Restaurants, Cafés, Bakeries, Retail, Employees, and Customers on one authoritative Neon PostgreSQL database."
  },
  AM: {
    tagline: "አንድ መድረክ። ማለቂያ የሌላቸው እድሎች።",
    signInPrompt: "ከNeon PostgreSQL ጋር ለመገናኘት በGoogle ይግቡ።",
    syncButton: "ዳታ አዘምን",
    openWorkspace: "ክፈት",
    signInRequired: "መግባት ያስፈልጋል",
    heroDescription:
      "ሆቴሎችን፣ ሬስቶራንቶችን፣ ካፌዎችን፣ ዳቦ ቤቶችን፣ ሰራተኞችን እና ደንበኞችን በአንድ Neon PostgreSQL የውሂብ ጎታ የሚያገናኝ የተዋሃደ የንግድ ሥርዓት።"
  },
  OM: {
    tagline: "Waltajjii Tokko. Carraawwan Daangaa Hin Qabne.",
    signInPrompt: "Neon PostgreSQL waliin walqunnamuuf Google waliin seeni.",
    syncButton: "Haaromsi",
    openWorkspace: "Bani",
    signInRequired: "Seenuun Barbaachisa",
    heroDescription:
      "Sirna daldalaa SaaS walitti hidhame kan hoteelota, mana nyaataa, kaafee, daabboo, hojjettoota fi maamiltoota kuusaa Neon PostgreSQL tokkotti qindeessu."
  }
};
