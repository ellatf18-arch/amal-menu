import { AmalWebApiClient, ApiClientError } from "../api/amalApiClient.js";
import { formatMoney, WorkspaceSectionId } from "../modules/workspaces.js";
import {
  AccountRole,
  AmalCurrency,
  AuditLogDto,
  AuthSessionResponse,
  BranchDto,
  BusinessCategory,
  BusinessDto,
  CampaignDto,
  CustomerDto,
  EmployeeDto,
  MarketplaceListingDto,
  OrderDto,
  OrderStatus,
  PaymentDto,
  PaymentMethod,
  ProductCategoryDto,
  ProductDto,
  QrCodeDto,
  ReportsSummaryDto,
  SubscriptionTier,
  SupportTicketDto,
  TenantDto,
  UserDto
} from "../types.js";
import { buildOrderStatusChart, buildRevenueBarChart } from "./charts.js";
import { renderEnterpriseOperationsPanels } from "./enterpriseViews.js";

export interface WebAppState {
  session: AuthSessionResponse | null;
  tenants: TenantDto[];
  businesses: BusinessDto[];
  branches: BranchDto[];
  employees: EmployeeDto[];
  products: ProductDto[];
  productCategories: ProductCategoryDto[];
  customers: CustomerDto[];
  qrCodes: QrCodeDto[];
  campaigns: CampaignDto[];
  tickets: SupportTicketDto[];
  reportsSummary: ReportsSummaryDto | null;
  marketplace: MarketplaceListingDto[];
  orders: OrderDto[];
  payments: PaymentDto[];
  users: UserDto[];
  auditLogs: AuditLogDto[];
  currency: AmalCurrency;
  searchQuery: string;
  orderStatusFilter: string;
  lastInviteCode: string;
}

export interface ViewCallbacks {
  getClient(): AmalWebApiClient | null;
  notify(message: string, kind: "success" | "error"): void;
  setLoading(loading: boolean): void;
  refresh(): Promise<void>;
  onSearchChange(query: string): void;
  onOrderFilterChange(status: string): void;
  onInviteCreated(code: string): void;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function labeledInput(
  label: string,
  name: string,
  options: { type?: string; value?: string; placeholder?: string; required?: boolean; min?: string } = {}
): { wrap: HTMLLabelElement; input: HTMLInputElement } {
  const wrap = el("label", "amal-field");
  wrap.appendChild(el("span", "amal-field-label", label));
  const input = el("input", "amal-input");
  input.name = name;
  input.type = options.type ?? "text";
  if (options.value !== undefined) input.value = options.value;
  if (options.placeholder) input.placeholder = options.placeholder;
  if (options.required) input.required = true;
  if (options.min !== undefined) input.min = options.min;
  input.setAttribute("aria-label", label);
  wrap.appendChild(input);
  return { wrap, input };
}

export function labeledSelect(
  label: string,
  name: string,
  choices: ReadonlyArray<string>
): { wrap: HTMLLabelElement; select: HTMLSelectElement } {
  const wrap = el("label", "amal-field");
  wrap.appendChild(el("span", "amal-field-label", label));
  const select = el("select", "amal-select");
  select.name = name;
  select.setAttribute("aria-label", label);
  choices.forEach((choice) => {
    const opt = el("option", "", choice);
    opt.value = choice;
    select.appendChild(opt);
  });
  wrap.appendChild(select);
  return { wrap, select };
}

export async function runAction(cb: ViewCallbacks, fn: (client: AmalWebApiClient) => Promise<void>): Promise<void> {
  const client = cb.getClient();
  if (!client) {
    cb.notify("Configure Central Backend URL first.", "error");
    return;
  }
  cb.setLoading(true);
  try {
    await fn(client);
    await cb.refresh();
  } catch (err) {
    const msg = err instanceof ApiClientError ? `${err.code}: ${err.message}` : "Operation failed.";
    cb.notify(msg, "error");
  } finally {
    cb.setLoading(false);
  }
}

export function renderAdminPanel(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const bizCard = el("section", "amal-card");
  bizCard.appendChild(el("h3", "", "Business Approvals & Governance"));
  if (state.businesses.length === 0) {
    bizCard.appendChild(el("p", "amal-muted", "No registered businesses yet."));
  } else {
    const table = el("table", "amal-table");
    const thead = el("thead");
    const hr = el("tr");
    ["Business", "Category", "Tier", "Status", "Actions"].forEach((h) => hr.appendChild(el("th", "", h)));
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = el("tbody");
    state.businesses.forEach((b) => {
      const tr = el("tr");
      tr.appendChild(el("td", "", `${b.name} (${b.address})`));
      tr.appendChild(el("td", "", b.category));
      tr.appendChild(el("td", "", b.subscriptionTier));
      tr.appendChild(el("td", "", b.approvalStatus));
      const tdAct = el("td", "amal-actions-cell");
      const approveBtn = el("button", "amal-btn-sm", "Approve");
      approveBtn.type = "button";
      approveBtn.dataset.testid = `approve-biz-${b.id}`;
      approveBtn.addEventListener("click", () => {
        void runAction(cb, async (client) => {
          await client.approveBusiness(b.id, "APPROVED");
          cb.notify(`Approved ${b.name}.`, "success");
        });
      });
      const suspendBtn = el("button", "amal-btn-danger-sm", "Suspend");
      suspendBtn.type = "button";
      suspendBtn.addEventListener("click", () => {
        void runAction(cb, async (client) => {
          await client.approveBusiness(b.id, "SUSPENDED");
          cb.notify(`Suspended ${b.name}.`, "success");
        });
      });
      tdAct.append(approveBtn, suspendBtn);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    bizCard.appendChild(table);
  }
  container.appendChild(bizCard);

  const userCard = el("section", "amal-card");
  userCard.appendChild(el("h3", "", "Platform User Accounts & Session Revocation"));
  if (state.users.length === 0) {
    userCard.appendChild(el("p", "amal-muted", "Sign in as Platform Admin to inspect user accounts."));
  } else {
    const table = el("table", "amal-table");
    const tbody = el("tbody");
    state.users.forEach((u) => {
      const tr = el("tr");
      tr.appendChild(el("td", "", u.displayName));
      tr.appendChild(el("td", "", u.email ?? u.firebaseUid));
      tr.appendChild(el("td", "", u.globalRole));
      tr.appendChild(el("td", "", u.accountStatus));
      const tdAct = el("td", "amal-actions-cell");
      const nextStatus = u.accountStatus === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
      const toggleBtn = el("button", "amal-btn-danger-sm", u.accountStatus === "ACTIVE" ? "Suspend & Revoke" : "Reactivate");
      toggleBtn.type = "button";
      toggleBtn.dataset.testid = `toggle-user-${u.id}`;
      toggleBtn.addEventListener("click", () => {
        void runAction(cb, async (client) => {
          await client.manageUser(u.id, {
            accountStatus: nextStatus,
            revokeSessions: nextStatus === "SUSPENDED"
          });
          cb.notify(`Updated ${u.displayName} to ${nextStatus}.`, "success");
        });
      });
      tdAct.appendChild(toggleBtn);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    userCard.appendChild(table);
  }
  container.appendChild(userCard);

  const auditCard = el("section", "amal-card");
  auditCard.appendChild(el("h3", "", `Immutable Audit Trail (${state.auditLogs.length})`));
  state.auditLogs.slice(0, 12).forEach((log) => {
    const row = el("div", "amal-row");
    row.appendChild(el("strong", "", `${log.action} (${log.actorRole})`));
    row.appendChild(el("span", "amal-muted", log.details));
    auditCard.appendChild(row);
  });
  container.appendChild(auditCard);
}

export function renderOwnerAndCatalogPanel(
  container: HTMLElement,
  section: WorkspaceSectionId,
  state: WebAppState,
  cb: ViewCallbacks
): void {
  const formsGrid = el("div", "amal-grid");

  // 1. Create Tenant Form
  const tenantCard = el("section", "amal-card");
  tenantCard.appendChild(el("h3", "", "Create Corporate Tenant"));
  const tForm = el("form", "amal-form");
  tForm.dataset.testid = "create-tenant-form";
  const tName = labeledInput("Tenant Name", "name", { placeholder: "Jimma Highland Group", required: true });
  const tTier = labeledSelect("Subscription Tier", "subscriptionTier", ["STANDARD", "PREMIUM", "PREMIUM_PLUS"]);
  const tSubmit = el("button", "amal-btn", "Create Tenant");
  tSubmit.type = "submit";
  tForm.append(tName.wrap, tTier.wrap, tSubmit);
  tForm.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const name = tName.input.value.trim();
    if (name.length < 2) {
      cb.notify("Tenant name must be at least 2 characters.", "error");
      return;
    }
    void runAction(cb, async (client) => {
      await client.createTenant(
        {
          name,
          subscriptionTier: tTier.select.value as SubscriptionTier,
          defaultCurrency: state.currency
        },
        `web-ten-${Date.now()}`
      );
      cb.notify(`Created tenant ${name}.`, "success");
    });
  });
  tenantCard.appendChild(tForm);
  formsGrid.appendChild(tenantCard);

  // 2. Register Business Form
  if (state.tenants.length > 0) {
    const bizCard = el("section", "amal-card");
    bizCard.appendChild(el("h3", "", "Register Business / Venue"));
    const bForm = el("form", "amal-form");
    bForm.dataset.testid = "create-business-form";
    const bTenant = labeledSelect("Tenant", "tenantId", state.tenants.map((t) => t.id));
    const bName = labeledInput("Business Name", "name", { placeholder: "Aba Jifar Hotel", required: true });
    const defaultCat: BusinessCategory =
      section === "HOTEL" ? "HOTEL" : section === "CAFE_BAKERY" ? "CAFE" : "RESTAURANT";
    const bCat = labeledSelect("Category", "category", [
      "HOTEL", "RESTAURANT", "CAFE", "BAKERY", "JUICE", "FAST_FOOD", "RETAIL", "GROCERY", "SERVICE"
    ]);
    bCat.select.value = defaultCat;
    const bAddr = labeledInput("Address", "address", { value: "Awetu St, Jimma", required: true });
    const bPhone = labeledInput("Phone", "phone", { value: "+251917000111", required: true });
    const bSubmit = el("button", "amal-btn", "Register Business");
    bSubmit.type = "submit";
    bForm.append(bTenant.wrap, bName.wrap, bCat.wrap, bAddr.wrap, bPhone.wrap, bSubmit);
    bForm.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const name = bName.input.value.trim();
      if (name.length < 2) {
        cb.notify("Business name is required.", "error");
        return;
      }
      void runAction(cb, async (client) => {
        await client.createBusiness(
          {
            tenantId: bTenant.select.value,
            name,
            category: bCat.select.value as BusinessCategory,
            subscriptionTier: "PREMIUM",
            address: bAddr.input.value.trim(),
            phone: bPhone.input.value.trim(),
            latitude: 7.6739,
            longitude: 36.8344
          },
          `web-biz-${Date.now()}`
        );
        cb.notify(`Registered ${name} (awaiting admin approval for marketplace).`, "success");
      });
    });
    bizCard.appendChild(bForm);
    formsGrid.appendChild(bizCard);
  }

  // 3. Add Product / Room / Service & Invite Staff
  if (state.businesses.length > 0) {
    const prodCard = el("section", "amal-card");
    prodCard.appendChild(el("h3", "", "Add Product / Hotel Room / Service"));
    const pForm = el("form", "amal-form");
    pForm.dataset.testid = "create-product-form";
    const pBiz = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
    const pType = labeledSelect("Item Type", "itemType", ["PRODUCT", "ROOM", "SERVICE"]);
    if (section === "HOTEL") pType.select.value = "ROOM";
    const pName = labeledInput("Item Name", "name", { placeholder: "Kaffa Single-Origin Beans", required: true });
    const pSku = labeledInput("SKU", "sku", { placeholder: "KAFFA-101", required: true });
    const pPrice = labeledInput("Price (ETB)", "priceEtb", { type: "number", value: "250", min: "1", required: true });
    const pStock = labeledInput("Stock Qty", "stockQty", { type: "number", value: "20", min: "0", required: true });
    const pSubmit = el("button", "amal-btn", "Save Catalog Item");
    pSubmit.type = "submit";
    pForm.append(pBiz.wrap, pType.wrap, pName.wrap, pSku.wrap, pPrice.wrap, pStock.wrap, pSubmit);
    pForm.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const biz = state.businesses.find((b) => b.id === pBiz.select.value);
      if (!biz) return;
      const priceEtb = Number(pPrice.input.value);
      const stockQty = Number(pStock.input.value);
      if (!Number.isFinite(priceEtb) || priceEtb <= 0 || !Number.isInteger(stockQty) || stockQty < 0) {
        cb.notify("Enter a positive price and non-negative integer stock quantity.", "error");
        return;
      }
      void runAction(cb, async (client) => {
        await client.createProduct(
          {
            tenantId: biz.tenantId,
            businessId: biz.id,
            itemType: pType.select.value as "PRODUCT" | "ROOM" | "SERVICE",
            categoryName: section === "HOTEL" ? "Suites" : "Catalog",
            name: pName.input.value.trim(),
            priceEtb,
            sku: pSku.input.value.trim().toUpperCase(),
            stockQty
          },
          `web-prod-${Date.now()}`
        );
        cb.notify(`Saved ${pName.input.value.trim()} to catalog.`, "success");
      });
    });
    prodCard.appendChild(pForm);
    formsGrid.appendChild(prodCard);

    const invCard = el("section", "amal-card");
    invCard.appendChild(el("h3", "", "Invite Employee to Tenant"));
    const iForm = el("form", "amal-form");
    iForm.dataset.testid = "invite-employee-form";
    const iBiz = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
    const iName = labeledInput("Staff Name", "fullName", { placeholder: "Dawit Tesfaye", required: true });
    const iEmail = labeledInput("Staff Google Email", "email", { type: "email", placeholder: "staff@jimma.et", required: true });
    const iRole = labeledSelect("Role", "roleCode", [
      "CASHIER", "KITCHEN_STAFF", "RECEPTIONIST", "DELIVERY_AGENT", "FINANCE_OFFICER", "MARKETING_MANAGER", "BRANCH_MANAGER", "EMPLOYEE"
    ]);
    const iPhone = labeledInput("Phone", "phone", { value: "+251911223344", required: true });
    const iSubmit = el("button", "amal-btn", "Send Staff Invite");
    iSubmit.type = "submit";
    iForm.append(iBiz.wrap, iName.wrap, iEmail.wrap, iRole.wrap, iPhone.wrap, iSubmit);
    iForm.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const biz = state.businesses.find((b) => b.id === iBiz.select.value);
      if (!biz) return;
      void runAction(cb, async (client) => {
        const res = await client.inviteEmployee({
          tenantId: biz.tenantId,
          businessId: biz.id,
          email: iEmail.input.value.trim(),
          fullName: iName.input.value.trim(),
          roleCode: iRole.select.value as AccountRole,
          phone: iPhone.input.value.trim()
        });
        cb.onInviteCreated(res.invitation.inviteCode);
        cb.notify(`Invitation code generated: ${res.invitation.inviteCode}`, "success");
      });
    });
    invCard.appendChild(iForm);
    if (state.lastInviteCode) {
      invCard.appendChild(el("div", "amal-notice", `Latest Invite Code: ${state.lastInviteCode}`));
    }
    formsGrid.appendChild(invCard);
  }

  container.appendChild(formsGrid);
  renderEnterpriseOperationsPanels(container, section, state, cb);
  renderCatalogAndOrdersTables(container, state, cb);
}

export function renderCustomerAndMarketplacePanel(
  container: HTMLElement,
  state: WebAppState,
  cb: ViewCallbacks
): void {
  const filterBar = el("div", "amal-filterbar");
  const searchInput = el("input", "amal-input");
  searchInput.type = "search";
  searchInput.placeholder = "Search approved businesses or products...";
  searchInput.value = state.searchQuery;
  searchInput.setAttribute("aria-label", "Search marketplace");
  searchInput.addEventListener("input", () => cb.onSearchChange(searchInput.value));
  filterBar.appendChild(searchInput);
  container.appendChild(filterBar);

  const filtered = state.marketplace.filter((m) => {
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      m.product.name.toLowerCase().includes(q) ||
      m.businessName.toLowerCase().includes(q) ||
      m.product.categoryName.toLowerCase().includes(q)
    );
  });

  const mktGrid = el("section", "amal-grid");
  if (filtered.length === 0) {
    mktGrid.appendChild(
      el("div", "amal-card", "No approved marketplace listings match your filter.")
    );
  } else {
    filtered.forEach((listing) => {
      const card = el("article", "amal-card");
      card.appendChild(el("span", "amal-pill", `${listing.businessCategory} • ${listing.businessName}`));
      card.appendChild(el("h3", "", listing.product.name));
      card.appendChild(
        el(
          "p",
          "amal-muted",
          `${formatMoney(listing.product.priceEtb, state.currency)} • Stock: ${listing.product.stockQty}`
        )
      );

      const form = el("form", "amal-form");
      form.dataset.testid = `order-form-${listing.product.id}`;
      const qtyInput = labeledInput("Quantity", "quantity", { type: "number", value: "1", min: "1", required: true });
      const methodSel = labeledSelect("Payment Method", "paymentMethod", [
        "TELEBIRR", "CBE_BIRR", "CHAPA", "BANK_TRANSFER", "CASH"
      ]);
      const orderBtn = el("button", "amal-btn", "Place Order");
      orderBtn.type = "submit";
      form.append(qtyInput.wrap, methodSel.wrap, orderBtn);
      form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        const qty = Number(qtyInput.input.value);
        if (!Number.isInteger(qty) || qty < 1) {
          cb.notify("Quantity must be at least 1.", "error");
          return;
        }
        void runAction(cb, async (client) => {
          const ordRes = await client.createOrder(
            {
              tenantId: listing.product.tenantId,
              businessId: listing.product.businessId,
              orderType: listing.product.itemType === "ROOM" ? "HOTEL" : "MARKETPLACE",
              customerName: state.session?.displayName ?? "Customer",
              paymentMethod: methodSel.select.value as PaymentMethod,
              items: [{ productId: listing.product.id, quantity: qty }]
            },
            `web-ord-${Date.now()}`
          );
          cb.notify(`Order ${ordRes.order.id} created (${ordRes.order.paymentStatus}).`, "success");
        });
      });
      card.appendChild(form);
      mktGrid.appendChild(card);
    });
  }
  container.appendChild(mktGrid);

  renderCustomerOrdersPaymentSubmission(container, state, cb);
}

function renderCustomerOrdersPaymentSubmission(
  container: HTMLElement,
  state: WebAppState,
  cb: ViewCallbacks
): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", `Orders & Server-Verified Payment Submission (${state.orders.length})`));
  if (state.orders.length === 0) {
    card.appendChild(el("p", "amal-muted", "No orders placed yet."));
  } else {
    state.orders.forEach((ord) => {
      const row = el("div", "amal-order-item");
      const info = el("div");
      info.appendChild(
        el("strong", "", `${ord.itemsSummary} — ${formatMoney(ord.totalEtb, state.currency)}`)
      );
      info.appendChild(
        el(
          "div",
          "amal-muted",
          `Order: ${ord.status} • Payment: ${ord.paymentMethod} (${ord.paymentStatus})`
        )
      );
      row.appendChild(info);

      if (ord.paymentStatus === "UNPAID" && ord.status !== "CANCELLED") {
        const payForm = el("form", "amal-inline-form");
        payForm.dataset.testid = `submit-payment-form-${ord.id}`;
        const refInput = el("input", "amal-input");
        refInput.placeholder = "Tx Reference (e.g. TB-9001)";
        refInput.required = true;
        refInput.setAttribute("aria-label", "Transaction reference");
        const payBtn = el("button", "amal-btn-sm", "Submit Reference");
        payBtn.type = "submit";
        payForm.append(refInput, payBtn);
        payForm.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const txRef = refInput.value.trim();
          if (txRef.length < 2) {
            cb.notify("Enter a valid transaction reference.", "error");
            return;
          }
          void runAction(cb, async (client) => {
            const pRes = await client.recordPayment(
              {
                tenantId: ord.tenantId,
                orderId: ord.id,
                amountEtb: ord.totalEtb,
                currencyCode: state.currency,
                paymentMethod: ord.paymentMethod,
                txReference: txRef
              },
              `web-pay-${Date.now()}`
            );
            cb.notify(
              `Submitted ref ${pRes.payment.txReference} — status is ${pRes.payment.verificationStatus} until provider webhook verifies.`,
              "success"
            );
          });
        });
        row.appendChild(payForm);
      }
      card.appendChild(row);
    });
  }
  container.appendChild(card);
}

export function renderEmployeePanel(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const inviteCard = el("section", "amal-card");
  inviteCard.appendChild(el("h3", "", "Accept Staff Invitation Code"));
  const form = el("form", "amal-inline-form");
  form.dataset.testid = "accept-invite-form";
  const codeInput = el("input", "amal-input");
  codeInput.placeholder = "AMAL-XXXXXXXXXX";
  codeInput.required = true;
  codeInput.setAttribute("aria-label", "Invitation code");
  const acceptBtn = el("button", "amal-btn", "Join Business");
  acceptBtn.type = "submit";
  form.append(codeInput, acceptBtn);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void runAction(cb, async (client) => {
      const res = await client.acceptEmployeeInvite(codeInput.value.trim());
      cb.notify(`Joined as ${res.employee.roleCode}.`, "success");
    });
  });
  inviteCard.appendChild(form);
  container.appendChild(inviteCard);

  const rosterCard = el("section", "amal-card");
  rosterCard.appendChild(el("h3", "", `Active Staff Roster (${state.employees.length})`));
  state.employees.forEach((emp) => {
    const row = el("div", "amal-row");
    row.appendChild(el("span", "", `${emp.fullName} • ${emp.roleCode} (${emp.shiftStatus})`));
    const nextShift = emp.shiftStatus === "ON_SHIFT" ? "OFF_SHIFT" : "ON_SHIFT";
    const shiftBtn = el("button", "amal-btn-sm", `Set ${nextShift}`);
    shiftBtn.type = "button";
    shiftBtn.addEventListener("click", () => {
      void runAction(cb, async (client) => {
        await client.updateEmployeeShift(emp.id, nextShift);
        cb.notify(`Shift updated to ${nextShift}.`, "success");
      });
    });
    row.appendChild(shiftBtn);
    rosterCard.appendChild(row);
  });
  container.appendChild(rosterCard);
  renderCatalogAndOrdersTables(container, state, cb);
}

export function renderFinancePanel(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const chartsGrid = el("div", "amal-charts-grid");
  chartsGrid.appendChild(buildRevenueBarChart(state.orders, state.currency));
  chartsGrid.appendChild(buildOrderStatusChart(state.orders));
  container.appendChild(chartsGrid);

  const payCard = el("section", "amal-card");
  payCard.appendChild(el("h3", "", `Payments & Authorized Refunds (${state.payments.length})`));
  if (state.payments.length === 0) {
    payCard.appendChild(el("p", "amal-muted", "No payment submissions recorded yet."));
  } else {
    const table = el("table", "amal-table");
    const thead = el("thead");
    const hr = el("tr");
    ["Tx Ref", "Method", "Amount", "Verification", "Actions"].forEach((h) => hr.appendChild(el("th", "", h)));
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = el("tbody");
    state.payments.forEach((p) => {
      const tr = el("tr");
      tr.appendChild(el("td", "", p.txReference));
      tr.appendChild(el("td", "", p.paymentMethod));
      tr.appendChild(el("td", "", formatMoney(p.amountEtb, state.currency)));
      tr.appendChild(el("td", "", p.verificationStatus));
      const tdAct = el("td");
      if (p.verificationStatus === "VERIFIED") {
        const refundBtn = el("button", "amal-btn-danger-sm", "Refund");
        refundBtn.type = "button";
        refundBtn.dataset.testid = `refund-payment-${p.id}`;
        refundBtn.addEventListener("click", () => {
          void runAction(cb, async (client) => {
            await client.refundPayment(p.id, "Merchant authorized refund via Finance Console");
            cb.notify(`Refunded payment ${p.txReference}.`, "success");
          });
        });
        tdAct.appendChild(refundBtn);
      } else {
        tdAct.appendChild(el("span", "amal-muted", p.verificationStatus === "PENDING_VERIFICATION" ? "Awaiting webhook" : "-"));
      }
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    payCard.appendChild(table);
  }
  container.appendChild(payCard);
}

function renderCatalogAndOrdersTables(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const filterBar = el("div", "amal-filterbar");
  const searchInput = el("input", "amal-input");
  searchInput.type = "search";
  searchInput.placeholder = "Filter products or orders...";
  searchInput.value = state.searchQuery;
  searchInput.setAttribute("aria-label", "Filter catalog and orders");
  searchInput.addEventListener("input", () => cb.onSearchChange(searchInput.value));

  const statusSel = el("select", "amal-select");
  statusSel.setAttribute("aria-label", "Filter orders by status");
  ["ALL", "PENDING", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "COMPLETED", "CANCELLED"].forEach((s) => {
    const opt = el("option", "", s);
    opt.value = s;
    opt.selected = state.orderStatusFilter === s;
    statusSel.appendChild(opt);
  });
  statusSel.addEventListener("change", () => cb.onOrderFilterChange(statusSel.value));
  filterBar.append(searchInput, statusSel);
  container.appendChild(filterBar);

  const ordCard = el("section", "amal-card");
  ordCard.appendChild(el("h3", "", `Order Fulfillment Queue (${state.orders.length})`));
  const q = state.searchQuery.trim().toLowerCase();
  const visibleOrders = state.orders.filter((o) => {
    const matchesStatus = state.orderStatusFilter === "ALL" || o.status === state.orderStatusFilter;
    const matchesSearch =
      !q ||
      o.customerName.toLowerCase().includes(q) ||
      o.itemsSummary.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  if (visibleOrders.length === 0) {
    ordCard.appendChild(el("p", "amal-muted", "No orders match the current filter."));
  } else {
    const table = el("table", "amal-table");
    const tbody = el("tbody");
    visibleOrders.forEach((o) => {
      const tr = el("tr");
      tr.appendChild(el("td", "", `${o.customerName}: ${o.itemsSummary}`));
      tr.appendChild(el("td", "", formatMoney(o.totalEtb, state.currency)));
      tr.appendChild(el("td", "", `${o.status} / ${o.paymentStatus}`));
      const tdAct = el("td", "amal-actions-cell");
      if (o.status !== "COMPLETED" && o.status !== "CANCELLED") {
        const nextStatus: OrderStatus =
          o.status === "PENDING"
            ? "CONFIRMED"
            : o.status === "CONFIRMED"
              ? "PREPARING"
              : o.status === "PREPARING"
                ? "READY"
                : "COMPLETED";
        const advBtn = el("button", "amal-btn-sm", `Mark ${nextStatus}`);
        advBtn.type = "button";
        advBtn.dataset.testid = `advance-order-${o.id}`;
        advBtn.addEventListener("click", () => {
          void runAction(cb, async (client) => {
            await client.updateOrderStatus(o.id, nextStatus);
            cb.notify(`Order ${o.id} -> ${nextStatus}.`, "success");
          });
        });
        tdAct.appendChild(advBtn);
      }
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    ordCard.appendChild(table);
  }
  container.appendChild(ordCard);
}
