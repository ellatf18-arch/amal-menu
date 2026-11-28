import { AmalWebApiClient, ApiClientError } from "./api/amalApiClient.js";
import {
  AMAL_WORKSPACES,
  canAccessWorkspace,
  formatMoney,
  WEB_STRINGS,
  WorkspaceSectionId
} from "./modules/workspaces.js";
import {
  AmalCurrency,
  AmalLanguage,
  AuditLogDto,
  AuthSessionResponse,
  BranchDto,
  BusinessDto,
  CampaignDto,
  CustomerDto,
  EmployeeDto,
  MarketplaceListingDto,
  OrderDto,
  PaymentDto,
  ProductCategoryDto,
  ProductDto,
  QrCodeDto,
  ReportsSummaryDto,
  SupportTicketDto,
  TenantDto,
  UserDto
} from "./types.js";
import { buildOrderStatusChart, buildRevenueBarChart } from "./ui/charts.js";
import {
  el,
  renderAdminPanel,
  renderCustomerAndMarketplacePanel,
  renderEmployeePanel,
  renderFinancePanel,
  renderOwnerAndCatalogPanel,
  ViewCallbacks,
  WebAppState
} from "./ui/workspaceViews.js";

// In-memory auth session token ONLY (never persisted to localStorage/sessionStorage)
let inMemoryFirebaseIdToken: string | null = null;
let currentLanguage: AmalLanguage = "EN";
let currentCurrency: AmalCurrency = "ETB";
let activeSection: WorkspaceSectionId = "LANDING";
let isLoading = false;
let toastMessage: string | null = null;
let toastKind: "success" | "error" = "success";
let searchQuery = "";
let orderStatusFilter = "ALL";
let lastInviteCode = "";

let session: AuthSessionResponse | null = null;
let tenants: TenantDto[] = [];
let businesses: BusinessDto[] = [];
let branches: BranchDto[] = [];
let employees: EmployeeDto[] = [];
let products: ProductDto[] = [];
let productCategories: ProductCategoryDto[] = [];
let customers: CustomerDto[] = [];
let qrCodes: QrCodeDto[] = [];
let campaigns: CampaignDto[] = [];
let tickets: SupportTicketDto[] = [];
let reportsSummary: ReportsSummaryDto | null = null;
let marketplace: MarketplaceListingDto[] = [];
let orders: OrderDto[] = [];
let payments: PaymentDto[] = [];
let users: UserDto[] = [];
let auditLogs: AuditLogDto[] = [];
let apiStatusText = "Backend unconfigured — set window.__AMAL_CONFIG__.apiBaseUrl";

function getConfiguredApiUrl(): string {
  const globalCfg = (window as unknown as { __AMAL_CONFIG__?: { apiBaseUrl?: string } })
    .__AMAL_CONFIG__;
  return globalCfg?.apiBaseUrl?.trim() ?? "";
}

function getConfiguredFetch(): typeof fetch {
  const globalCfg = (window as unknown as { __AMAL_CONFIG__?: { fetchImpl?: typeof fetch } })
    .__AMAL_CONFIG__;
  return globalCfg?.fetchImpl ?? fetch;
}

function createApiClient(): AmalWebApiClient | null {
  const url = getConfiguredApiUrl();
  if (!url) return null;
  return new AmalWebApiClient(
    url,
    {
      async getIdToken() {
        return inMemoryFirebaseIdToken;
      }
    },
    getConfiguredFetch()
  );
}

const callbacks: ViewCallbacks = {
  getClient: createApiClient,
  notify(message, kind) {
    toastMessage = message;
    toastKind = kind;
    renderApp();
  },
  setLoading(loading) {
    isLoading = loading;
    renderApp();
  },
  refresh: refreshWorkspaceData,
  onSearchChange(query) {
    searchQuery = query;
    renderApp();
  },
  onOrderFilterChange(status) {
    orderStatusFilter = status;
    renderApp();
  },
  onInviteCreated(code) {
    lastInviteCode = code;
  }
};

export async function refreshWorkspaceData(): Promise<void> {
  const client = createApiClient();
  if (!client) {
    apiStatusText = "AMAL Central API URL not configured";
    renderApp();
    return;
  }
  isLoading = true;
  renderApp();
  try {
    const health = await client.getHealth();
    apiStatusText = `API ${health.status.toUpperCase()} • DB: ${health.database}`;
    if (inMemoryFirebaseIdToken) {
      session = await client.syncSession();
      const [
        tRes,
        bRes,
        brRes,
        empRes,
        pRes,
        catRes,
        custRes,
        qrRes,
        cmpRes,
        tktRes,
        repRes,
        mRes,
        oRes,
        payRes,
        audRes
      ] = await Promise.all([
        client.listTenants(),
        client.listBusinesses(),
        client.listBranches(),
        client.listEmployees(),
        client.listProducts(),
        client.listProductCategories(),
        client.listCustomers(),
        client.listQrCodes(),
        client.listCampaigns(),
        client.listTickets(),
        client.getReportsSummary(),
        client.listMarketplace(),
        client.listOrders(),
        client.listPayments(),
        client.listAuditLogs()
      ]);
      tenants = tRes.tenants;
      businesses = bRes.businesses;
      branches = brRes.branches;
      employees = empRes.employees;
      products = pRes.products;
      productCategories = catRes.categories;
      customers = custRes.customers;
      qrCodes = qrRes.qrCodes;
      campaigns = cmpRes.campaigns;
      tickets = tktRes.tickets;
      reportsSummary = repRes.summary;
      marketplace = mRes.listings;
      orders = oRes.orders;
      payments = payRes.payments;
      auditLogs = audRes.auditLogs;
      if (session.isPlatformAdmin) {
        const uRes = await client.listUsers();
        users = uRes.users;
      } else {
        users = [];
      }
    } else {
      session = null;
      tenants = [];
      businesses = [];
      branches = [];
      employees = [];
      products = [];
      productCategories = [];
      customers = [];
      qrCodes = [];
      campaigns = [];
      tickets = [];
      reportsSummary = null;
      marketplace = [];
      orders = [];
      payments = [];
      users = [];
      auditLogs = [];
    }
  } catch (err) {
    apiStatusText =
      err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Unable to reach Central Backend";
    toastMessage = apiStatusText;
    toastKind = "error";
  } finally {
    isLoading = false;
  }
  renderApp();
}

function renderStatsAndCharts(container: HTMLElement): void {
  if (!session) return;
  const stats = el("div", "amal-grid");
  const metrics: Array<[string, string]> = [
    ["Authoritative Role", session.authoritativeRole],
    ["Tenants", String(tenants.length)],
    ["Businesses", String(businesses.length)],
    ["Branches", String(branches.length)],
    ["Catalog & Rooms", String(products.length)],
    ["Orders & Bookings", String(orders.length)],
    [
      "Verified Payments",
      String(payments.filter((p) => p.verificationStatus === "VERIFIED").length)
    ],
    [
      "Order Volume",
      formatMoney(
        orders.filter((o) => o.status !== "CANCELLED").reduce((acc, o) => acc + o.totalEtb, 0),
        currentCurrency
      )
    ]
  ];
  metrics.forEach(([label, val]) => {
    const statCard = el("div", "amal-stat");
    statCard.appendChild(el("div", "amal-stat-label", label));
    statCard.appendChild(el("div", "amal-stat-value", val));
    stats.appendChild(statCard);
  });
  container.appendChild(stats);

  if (
    activeSection === "OWNER" ||
    activeSection === "ADMIN" ||
    activeSection === "MARKETING_REPORTING" ||
    activeSection === "ORDERS_SALES"
  ) {
    const charts = el("div", "amal-charts-grid");
    charts.appendChild(buildRevenueBarChart(orders, currentCurrency));
    charts.appendChild(buildOrderStatusChart(orders));
    container.appendChild(charts);
  }
}

function renderSectionBody(container: HTMLElement): void {
  const strings = WEB_STRINGS[currentLanguage];

  if (activeSection === "LANDING") {
    const hero = el("section", "amal-hero");
    hero.appendChild(el("span", "amal-badge", "AMAL • አمل / أمل • NEON POSTGRESQL + CLOUDFLARE API"));
    hero.appendChild(el("h1", "", strings.tagline));
    hero.appendChild(
      el(
        "p",
        "amal-subtitle",
        strings.heroDescription
      )
    );
    container.appendChild(hero);

    const grid = el("section", "amal-grid");
    AMAL_WORKSPACES.filter((w) => w.id !== "LANDING").forEach((ws) => {
      const card = el("article", "amal-card");
      card.appendChild(el("h3", "", ws.title));
      card.appendChild(el("p", "", ws.subtitle));
      const allowed = canAccessWorkspace(ws, Boolean(session), session?.authoritativeRole ?? null);
      const btn = el("button", "amal-btn", allowed ? strings.openWorkspace : strings.signInRequired);
      btn.type = "button";
      btn.disabled = !allowed;
      btn.addEventListener("click", () => {
        activeSection = ws.id;
        renderApp();
      });
      card.appendChild(btn);
      grid.appendChild(card);
    });
    container.appendChild(grid);
    return;
  }

  const headerCard = el("section", "amal-card");
  const wsMeta = AMAL_WORKSPACES.find((w) => w.id === activeSection);
  headerCard.appendChild(el("h2", "", wsMeta?.title ?? activeSection));
  headerCard.appendChild(el("p", "amal-subtitle", wsMeta?.subtitle ?? ""));
  container.appendChild(headerCard);

  if (!session) {
    container.appendChild(el("div", "amal-notice", strings.signInPrompt));
    return;
  }

  renderStatsAndCharts(container);

  const state: WebAppState = {
    session,
    tenants,
    businesses,
    branches,
    employees,
    products,
    productCategories,
    customers,
    qrCodes,
    campaigns,
    tickets,
    reportsSummary,
    marketplace,
    orders,
    payments,
    users,
    auditLogs,
    currency: currentCurrency,
    searchQuery,
    orderStatusFilter,
    lastInviteCode
  };

  switch (activeSection) {
    case "ADMIN":
      renderAdminPanel(container, state, callbacks);
      break;
    case "CUSTOMER":
    case "MARKETPLACE":
      renderCustomerAndMarketplacePanel(container, state, callbacks);
      break;
    case "EMPLOYEE":
      renderEmployeePanel(container, state, callbacks);
      break;
    case "PAYMENTS_FINANCE":
      renderFinancePanel(container, state, callbacks);
      break;
    default:
      renderOwnerAndCatalogPanel(container, activeSection, state, callbacks);
      break;
  }
}

export function renderApp(): void {
  const root = document.getElementById("amal-web-root");
  if (!root) return;
  root.replaceChildren();
  root.setAttribute("aria-busy", isLoading ? "true" : "false");

  const header = el("header", "amal-topbar");
  const brand = el("div", "amal-brand");
  brand.appendChild(el("strong", "", "AMAL SaaS"));
  const statusPill = el("span", "amal-status-pill", isLoading ? "Syncing..." : apiStatusText);
  statusPill.setAttribute("role", "status");
  brand.appendChild(statusPill);
  header.appendChild(brand);

  const controls = el("div", "amal-controls");
  const langSelect = el("select", "amal-select");
  langSelect.setAttribute("aria-label", "Language");
  (["EN", "AM", "OM"] as AmalLanguage[]).forEach((code) => {
    const opt = el("option", "", code);
    opt.value = code;
    opt.selected = currentLanguage === code;
    langSelect.appendChild(opt);
  });
  langSelect.addEventListener("change", () => {
    currentLanguage = langSelect.value as AmalLanguage;
    renderApp();
  });
  controls.appendChild(langSelect);

  const currSelect = el("select", "amal-select");
  currSelect.setAttribute("aria-label", "Currency");
  (["ETB", "USD", "EUR"] as AmalCurrency[]).forEach((code) => {
    const opt = el("option", "", code);
    opt.value = code;
    opt.selected = currentCurrency === code;
    currSelect.appendChild(opt);
  });
  currSelect.addEventListener("change", () => {
    currentCurrency = currSelect.value as AmalCurrency;
    renderApp();
  });
  controls.appendChild(currSelect);

  const refreshBtn = el("button", "amal-btn-outline", WEB_STRINGS[currentLanguage].syncButton);
  refreshBtn.type = "button";
  refreshBtn.addEventListener("click", () => {
    void refreshWorkspaceData();
  });
  controls.appendChild(refreshBtn);
  header.appendChild(controls);
  root.appendChild(header);

  if (toastMessage) {
    const banner = el("div", toastKind === "error" ? "amal-toast error" : "amal-toast success");
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.appendChild(el("span", "", toastMessage));
    const dismiss = el("button", "amal-btn-sm", "Dismiss");
    dismiss.type = "button";
    dismiss.addEventListener("click", () => {
      toastMessage = null;
      renderApp();
    });
    banner.appendChild(dismiss);
    root.appendChild(banner);
  }

  const shell = el("div", "amal-shell");
  const sidebar = el("nav", "amal-sidebar");
  sidebar.setAttribute("aria-label", "AMAL SaaS Workspaces");
  AMAL_WORKSPACES.forEach((ws) => {
    const allowed = canAccessWorkspace(ws, Boolean(session), session?.authoritativeRole ?? null);
    const navBtn = el(
      "button",
      ws.id === activeSection ? "amal-nav-btn active" : "amal-nav-btn",
      ws.title
    );
    navBtn.type = "button";
    navBtn.dataset.section = ws.id;
    navBtn.disabled = !allowed;
    navBtn.addEventListener("click", () => {
      activeSection = ws.id;
      renderApp();
    });
    sidebar.appendChild(navBtn);
  });
  shell.appendChild(sidebar);

  const main = el("main", "amal-main");
  renderSectionBody(main);
  shell.appendChild(main);
  root.appendChild(shell);
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    renderApp();
    void refreshWorkspaceData();
  });
}

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryFirebaseIdToken = token;
}

export function setActiveSection(section: WorkspaceSectionId): void {
  activeSection = section;
  renderApp();
}
