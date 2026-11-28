import { AmalWebApiClient } from "../api/amalApiClient.js";
import { formatMoney, WorkspaceSectionId } from "../modules/workspaces.js";
import {
  CampaignChannel,
  QrTargetType,
  SubscriptionTier,
  TicketPriority,
  TicketStatus
} from "../types.js";
import { el, labeledInput, labeledSelect, runAction, ViewCallbacks, WebAppState } from "./workspaceViews.js";

export function renderEnterpriseOperationsPanels(
  container: HTMLElement,
  section: WorkspaceSectionId,
  state: WebAppState,
  cb: ViewCallbacks
): void {
  if (state.reportsSummary) {
    renderReportsSummaryCard(container, state);
  }

  if (section === "MARKETING_REPORTING") {
    renderCampaignsCard(container, state, cb);
    renderQrStudioCard(container, state, cb);
    renderSupportTicketsCard(container, state, cb);
    return;
  }

  if (section === "PRODUCTS_INVENTORY") {
    renderProductCategoriesAndRestock(container, state, cb);
    return;
  }

  if (section === "ORDERS_SALES") {
    renderCustomersCard(container, state, cb);
    renderSupportTicketsCard(container, state, cb);
    return;
  }

  // OWNER / HOTEL / RESTAURANT / CAFE_BAKERY
  if (state.tenants.length > 0) {
    renderSubscriptionCard(container, state, cb);
  }
  if (state.businesses.length > 0) {
    renderBranchesCard(container, state, cb);
    renderStorefrontBuilderCard(container, state, cb);
    renderProductCategoriesAndRestock(container, state, cb);
    renderCustomersCard(container, state, cb);
    renderQrStudioCard(container, state, cb);
    renderCampaignsCard(container, state, cb);
    renderSupportTicketsCard(container, state, cb);
  }
}

export function renderReportsSummaryCard(container: HTMLElement, state: WebAppState): void {
  const s = state.reportsSummary;
  if (!s) return;
  const card = el("section", "amal-card");
  card.dataset.testid = "reports-summary-card";
  card.appendChild(el("h3", "", "Enterprise Reports Summary (Neon Live Aggregates)"));
  const grid = el("div", "amal-grid");
  const rows: Array<[string, string]> = [
    ["Verified Payments", formatMoney(s.verifiedPaymentsEtb, state.currency)],
    ["Gross Order Value", formatMoney(s.grossRevenueEtb, state.currency)],
    ["Pending Payments", formatMoney(s.pendingPaymentsEtb, state.currency)],
    ["Refunded Payments", formatMoney(s.refundedPaymentsEtb, state.currency)],
    ["Orders (Active / Total)", `${s.activeOrders} / ${s.totalOrders}`],
    ["Low-Stock Alerts", String(s.lowStockCount)],
    ["CRM Customers", String(s.totalCustomersCount)],
    ["QR Scans Total", String(s.totalQrScans)],
    ["On-Shift Staff", String(s.activeEmployeesCount)],
    ["Open Tickets", String(s.openTicketsCount)]
  ];
  rows.forEach(([label, val]) => {
    const stat = el("div", "amal-stat");
    stat.appendChild(el("div", "amal-stat-label", label));
    stat.appendChild(el("div", "amal-stat-value", val));
    grid.appendChild(stat);
  });
  card.appendChild(grid);
  container.appendChild(card);
}

function renderSubscriptionCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", "Tenant Subscription Plans & Branch Entitlements"));
  const form = el("form", "amal-inline-form");
  form.dataset.testid = "upgrade-subscription-form";
  const tSel = labeledSelect("Tenant", "tenantId", state.tenants.map((t) => t.id));
  const tierSel = labeledSelect("Plan", "subscriptionTier", ["STANDARD", "PREMIUM", "PREMIUM_PLUS"]);
  const btn = el("button", "amal-btn-sm", "Update Subscription");
  btn.type = "submit";
  form.append(tSel.wrap, tierSel.wrap, btn);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void runAction(cb, async (client: AmalWebApiClient) => {
      const res = await client.updateTenantSubscription(
        tSel.select.value,
        tierSel.select.value as SubscriptionTier
      );
      cb.notify(`Updated tenant ${res.tenant.name} to ${res.tenant.subscriptionTier}.`, "success");
    });
  });
  card.appendChild(form);
  container.appendChild(card);
}

function renderBranchesCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", `Branches (${state.branches.length})`));
  const form = el("form", "amal-inline-form");
  form.dataset.testid = "create-branch-form";
  const bSel = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
  const nameIn = labeledInput("Branch Name", "name", { placeholder: "Merkato Branch", required: true });
  const addrIn = labeledInput("Address", "address", { value: "Merkato Center, Jimma", required: true });
  const btn = el("button", "amal-btn-sm", "Add Branch");
  btn.type = "submit";
  form.append(bSel.wrap, nameIn.wrap, addrIn.wrap, btn);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const biz = state.businesses.find((b) => b.id === bSel.select.value);
    if (!biz) return;
    void runAction(cb, async (client) => {
      const res = await client.createBranch(
        {
          tenantId: biz.tenantId,
          businessId: biz.id,
          name: nameIn.input.value.trim(),
          address: addrIn.input.value.trim(),
          latitude: biz.latitude + 0.002,
          longitude: biz.longitude + 0.002
        },
        `web-br-${Date.now()}`
      );
      cb.notify(`Added branch ${res.branch.name}.`, "success");
    });
  });
  card.appendChild(form);

  state.branches.forEach((br) => {
    const row = el("div", "amal-row");
    row.appendChild(el("span", "", `${br.name} — ${br.address}`));
    row.appendChild(el("span", "amal-pill", br.active ? "ACTIVE" : "PAUSED"));
    card.appendChild(row);
  });
  container.appendChild(card);
}

function renderStorefrontBuilderCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", "Storefront & Ordering Builder"));
  const form = el("form", "amal-form");
  form.dataset.testid = "update-storefront-form";
  const bSel = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
  const headlineIn = labeledInput("Storefront Headline", "storefrontHeadline", {
    placeholder: "Single-Origin Jimma Coffee & Pastry"
  });
  const hoursIn = labeledInput("Opening Hours", "openingHours", { value: "07:00 - 22:00" });
  const btn = el("button", "amal-btn-sm", "Publish Storefront");
  btn.type = "submit";
  form.append(bSel.wrap, headlineIn.wrap, hoursIn.wrap, btn);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void runAction(cb, async (client) => {
      const res = await client.updateBusinessStorefront(bSel.select.value, {
        storefrontHeadline: headlineIn.input.value.trim() || undefined,
        openingHours: hoursIn.input.value.trim() || undefined,
        orderingEnabled: true
      });
      cb.notify(`Updated storefront for ${res.business.name}.`, "success");
    });
  });
  card.appendChild(form);
  container.appendChild(card);
}

function renderProductCategoriesAndRestock(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  if (state.businesses.length > 0) {
    const catCard = el("section", "amal-card");
    catCard.appendChild(el("h3", "", `Product Categories (${state.productCategories.length})`));
    const cForm = el("form", "amal-inline-form");
    cForm.dataset.testid = "create-category-form";
    const bSel = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
    const nameIn = labeledInput("Category Name", "name", { placeholder: "Single-Origin Coffee", required: true });
    const btn = el("button", "amal-btn-sm", "Add Category");
    btn.type = "submit";
    cForm.append(bSel.wrap, nameIn.wrap, btn);
    cForm.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const biz = state.businesses.find((b) => b.id === bSel.select.value);
      if (!biz) return;
      void runAction(cb, async (client) => {
        const res = await client.createProductCategory(
          { tenantId: biz.tenantId, businessId: biz.id, name: nameIn.input.value.trim() },
          `web-cat-${Date.now()}`
        );
        cb.notify(`Added category ${res.category.name}.`, "success");
      });
    });
    catCard.appendChild(cForm);
    state.productCategories.forEach((cat) => {
      const row = el("div", "amal-row");
      row.appendChild(el("span", "", cat.name));
      row.appendChild(el("span", "amal-muted", `Order #${cat.sortOrder}`));
      catCard.appendChild(row);
    });
    container.appendChild(catCard);
  }

  const stockCard = el("section", "amal-card");
  stockCard.appendChild(el("h3", "", `Catalog & Atomic Inventory Stock (${state.products.length})`));
  if (state.products.length === 0) {
    stockCard.appendChild(el("p", "amal-muted", "No catalog items yet."));
  } else {
    const table = el("table", "amal-table");
    const tbody = el("tbody");
    state.products.forEach((p) => {
      const tr = el("tr");
      tr.appendChild(el("td", "", `${p.name} (${p.sku})`));
      tr.appendChild(el("td", "", formatMoney(p.priceEtb, state.currency)));
      tr.appendChild(el("td", "", `Stock: ${p.stockQty}`));
      const tdAct = el("td", "amal-actions-cell");
      const restockBtn = el("button", "amal-btn-sm", "+5 Restock");
      restockBtn.type = "button";
      restockBtn.dataset.testid = `restock-plus-${p.id}`;
      restockBtn.addEventListener("click", () => {
        void runAction(cb, async (client) => {
          const res = await client.adjustProductStock(p.id, 5, "WEB_RESTOCK");
          cb.notify(`${res.product.name} stock updated to ${res.product.stockQty}.`, "success");
        });
      });
      const deductBtn = el("button", "amal-btn-secondary", "-1");
      deductBtn.type = "button";
      deductBtn.dataset.testid = `restock-minus-${p.id}`;
      deductBtn.addEventListener("click", () => {
        void runAction(cb, async (client) => {
          const res = await client.adjustProductStock(p.id, -1, "WEB_ADJUST");
          cb.notify(`${res.product.name} stock updated to ${res.product.stockQty}.`, "success");
        });
      });
      tdAct.append(restockBtn, deductBtn);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    stockCard.appendChild(table);
  }
  container.appendChild(stockCard);
}

function renderCustomersCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", `Customers CRM (${state.customers.length})`));
  if (state.tenants.length > 0) {
    const form = el("form", "amal-inline-form");
    form.dataset.testid = "create-customer-form";
    const tSel = labeledSelect("Tenant", "tenantId", state.tenants.map((t) => t.id));
    const nameIn = labeledInput("Customer Name", "fullName", { placeholder: "Abebe Bikila", required: true });
    const phoneIn = labeledInput("Phone", "phone", { placeholder: "+251911000000" });
    const btn = el("button", "amal-btn-sm", "Add Customer");
    btn.type = "submit";
    form.append(tSel.wrap, nameIn.wrap, phoneIn.wrap, btn);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      void runAction(cb, async (client) => {
        const res = await client.createCustomer(
          {
            tenantId: tSel.select.value,
            fullName: nameIn.input.value.trim(),
            phone: phoneIn.input.value.trim() || undefined
          },
          `web-cust-${Date.now()}`
        );
        cb.notify(`Saved customer ${res.customer.fullName}.`, "success");
      });
    });
    card.appendChild(form);
  }
  state.customers.forEach((c) => {
    const row = el("div", "amal-row");
    row.appendChild(el("span", "", `${c.fullName} ${c.phone ? `• ${c.phone}` : ""}`));
    row.appendChild(el("span", "amal-pill", `${c.loyaltyPoints} pts`));
    card.appendChild(row);
  });
  container.appendChild(card);
}

function renderQrStudioCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", `QR Touchpoints & Scans (${state.qrCodes.length})`));
  if (state.businesses.length > 0) {
    const form = el("form", "amal-inline-form");
    form.dataset.testid = "create-qr-form";
    const bSel = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
    const typeSel = labeledSelect("Target", "targetType", ["TABLE", "MENU", "ROOM", "PRODUCT", "STOREFRONT", "BOOKING", "SERVICE"]);
    const labelIn = labeledInput("Label", "label", { placeholder: "Table 08", required: true });
    const btn = el("button", "amal-btn-sm", "Generate QR");
    btn.type = "submit";
    form.append(bSel.wrap, typeSel.wrap, labelIn.wrap, btn);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const biz = state.businesses.find((b) => b.id === bSel.select.value);
      if (!biz) return;
      void runAction(cb, async (client) => {
        const res = await client.createQrCode(
          {
            tenantId: biz.tenantId,
            businessId: biz.id,
            targetType: typeSel.select.value as QrTargetType,
            label: labelIn.input.value.trim()
          },
          `web-qr-${Date.now()}`
        );
        cb.notify(`Generated QR ${res.qrCode.label}.`, "success");
      });
    });
    card.appendChild(form);
  }
  state.qrCodes.forEach((qr) => {
    const row = el("div", "amal-row");
    row.appendChild(el("span", "", `${qr.label} (${qr.targetType}) • Scans: ${qr.scanCount} • ${qr.destinationUri}`));
    const scanBtn = el("button", "amal-btn-sm", "Test Scan");
    scanBtn.type = "button";
    scanBtn.dataset.testid = `scan-qr-${qr.id}`;
    scanBtn.addEventListener("click", () => {
      void runAction(cb, async (client) => {
        const res = await client.recordQrScan(qr.id);
        cb.notify(`QR scan recorded (${res.qrCode.scanCount}).`, "success");
      });
    });
    row.appendChild(scanBtn);
    card.appendChild(row);
  });
  container.appendChild(card);
}

function renderCampaignsCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", `Marketing Campaigns & Promos (${state.campaigns.length})`));
  if (state.businesses.length > 0) {
    const form = el("form", "amal-inline-form");
    form.dataset.testid = "create-campaign-form";
    const bSel = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
    const titleIn = labeledInput("Campaign Title", "title", { placeholder: "Jimma Harvest Promo", required: true });
    const codeIn = labeledInput("Promo Code", "promoCode", { placeholder: "BUNNA15", required: true });
    const discIn = labeledInput("Discount %", "discountPercent", { type: "number", value: "15", min: "0", required: true });
    const chSel = labeledSelect("Channel", "channel", ["IN_APP", "WHATSAPP", "SMS", "EMAIL"]);
    const btn = el("button", "amal-btn-sm", "Launch Campaign");
    btn.type = "submit";
    form.append(bSel.wrap, titleIn.wrap, codeIn.wrap, discIn.wrap, chSel.wrap, btn);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const biz = state.businesses.find((b) => b.id === bSel.select.value);
      if (!biz) return;
      void runAction(cb, async (client) => {
        const res = await client.createCampaign(
          {
            tenantId: biz.tenantId,
            businessId: biz.id,
            title: titleIn.input.value.trim(),
            promoCode: codeIn.input.value.trim().toUpperCase(),
            discountPercent: Number(discIn.input.value) || 0,
            loyaltyPointsBonus: 50,
            channel: chSel.select.value as CampaignChannel
          },
          `web-cmp-${Date.now()}`
        );
        cb.notify(`Launched campaign ${res.campaign.promoCode}.`, "success");
      });
    });
    card.appendChild(form);
  }
  state.campaigns.forEach((cmp) => {
    const row = el("div", "amal-row");
    row.appendChild(el("span", "", `${cmp.title} (${cmp.promoCode}) • ${cmp.discountPercent}% off • ${cmp.channel}`));
    row.appendChild(el("span", "amal-pill", `+${cmp.loyaltyPointsBonus} pts`));
    card.appendChild(row);
  });
  container.appendChild(card);
}

export function renderSupportTicketsCard(container: HTMLElement, state: WebAppState, cb: ViewCallbacks): void {
  const card = el("section", "amal-card");
  card.appendChild(el("h3", "", `Support Desk (${state.tickets.length})`));
  if (state.businesses.length > 0) {
    const form = el("form", "amal-inline-form");
    form.dataset.testid = "create-ticket-form";
    const bSel = labeledSelect("Business", "businessId", state.businesses.map((b) => b.id));
    const subIn = labeledInput("Subject", "subject", { placeholder: "POS printer sync", required: true });
    const msgIn = labeledInput("Details", "message", { placeholder: "Describe issue...", required: true });
    const prioSel = labeledSelect("Priority", "priority", ["LOW", "MEDIUM", "HIGH", "URGENT"]);
    const btn = el("button", "amal-btn-sm", "Submit Ticket");
    btn.type = "submit";
    form.append(bSel.wrap, subIn.wrap, msgIn.wrap, prioSel.wrap, btn);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const biz = state.businesses.find((b) => b.id === bSel.select.value);
      if (!biz) return;
      void runAction(cb, async (client) => {
        const res = await client.createTicket(
          {
            tenantId: biz.tenantId,
            businessId: biz.id,
            subject: subIn.input.value.trim(),
            message: msgIn.input.value.trim(),
            priority: prioSel.select.value as TicketPriority
          },
          `web-tkt-${Date.now()}`
        );
        cb.notify(`Ticket ${res.ticket.subject} submitted.`, "success");
      });
    });
    card.appendChild(form);
  }
  state.tickets.forEach((tkt) => {
    const row = el("div", "amal-row");
    row.appendChild(el("span", "", `${tkt.subject} (${tkt.priority}) — ${tkt.status}`));
    if (tkt.status !== "RESOLVED" && tkt.status !== "CLOSED") {
      const resBtn = el("button", "amal-btn-sm", "Resolve");
      resBtn.type = "button";
      resBtn.dataset.testid = `resolve-ticket-${tkt.id}`;
      resBtn.addEventListener("click", () => {
        void runAction(cb, async (client) => {
          const res = await client.updateTicketStatus(tkt.id, "RESOLVED" as TicketStatus);
          cb.notify(`Ticket ${res.ticket.subject} marked RESOLVED.`, "success");
        });
      });
      row.appendChild(resBtn);
    }
    card.appendChild(row);
  });
  container.appendChild(card);
}
