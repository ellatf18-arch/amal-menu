package com.example.ui.screens

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.filled.WorkspacePremium
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.formatMoney
import com.example.core.security.AmalFeature
import com.example.core.security.EntitlementEngine
import com.example.data.model.AccountRole
import com.example.data.model.BusinessRecord
import com.example.data.model.CampaignChannel
import com.example.data.model.EmployeeRecord
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.example.data.model.PaymentStatus
import com.example.data.model.SubscriptionTier
import com.example.data.model.SupportTicketRecord
import com.example.data.model.TicketPriority
import com.example.data.model.TicketStatus
import com.example.core.network.BackendProbeResult
import com.example.core.network.DataAuthorityMode
import com.example.data.repository.AmalAiInsight
import com.example.data.repository.OutboxSyncSummary
import com.example.data.repository.ReconciliationAuditReport
import com.example.ui.components.AmalEmptyStateCard
import com.example.ui.components.AmalGradientHeroHeader
import com.example.ui.components.AmalStatusBadge
import com.example.ui.theme.AmalEmerald
import com.example.ui.theme.AmalForest
import com.example.ui.theme.AmalGold
import com.example.ui.theme.AmalMint
import com.example.ui.theme.AmalPine
import com.example.ui.viewmodel.AmalDashboardSnapshot
import com.example.ui.viewmodel.UiState

@Composable
fun GrowthFinanceAdminScreen(
    snapshot: AmalDashboardSnapshot,
    aiState: UiState<AmalAiInsight>,
    reconciliationReport: ReconciliationAuditReport?,
    outboxSummary: OutboxSyncSummary = OutboxSyncSummary(),
    selectedBusinessId: String?,
    currency: AmalCurrency,
    onRunAi: () -> Unit,
    onProbeCentralBackend: () -> Unit,
    onSyncOutbox: () -> Unit = {},
    onCreateCampaign: (BusinessRecord, String, String, Long, Long, CampaignChannel) -> Unit,
    onUpgradePlan: (String, SubscriptionTier) -> Unit,
    onReconcileOrder: (OrderRecord, PaymentStatus) -> Unit,
    onAddEmployee: (BusinessRecord, String, AccountRole, String) -> Unit,
    onToggleShift: (EmployeeRecord) -> Unit,
    onSubmitTicket: (String, String, String, TicketPriority) -> Unit,
    onResolveTicket: (SupportTicketRecord) -> Unit
) {
    var tabIndex by remember { mutableIntStateOf(0) }
    val tabs = listOf(
        "AMAL Intelligence",
        "Marketing & Loyalty",
        "Finance & Plans",
        "Staff, Support & Audits",
        "Sync & Architecture"
    )
    val activeBiz = snapshot.businesses.firstOrNull { it.id == selectedBusinessId } ?: snapshot.businesses.firstOrNull()

    Column(modifier = Modifier.fillMaxSize()) {
        ScrollableTabRow(
            selectedTabIndex = tabIndex,
            edgePadding = 12.dp,
            containerColor = MaterialTheme.colorScheme.surface
        ) {
            tabs.forEachIndexed { idx, title ->
                Tab(
                    selected = tabIndex == idx,
                    onClick = { tabIndex = idx },
                    text = { Text(title, fontWeight = if (tabIndex == idx) FontWeight.Bold else FontWeight.Normal) }
                )
            }
        }

        when (tabIndex) {
            0 -> AmalIntelligenceTab(aiState = aiState, activeBiz = activeBiz, onRunAi = onRunAi)
            1 -> MarketingAndLoyaltyTab(snapshot = snapshot, activeBiz = activeBiz, onCreateCampaign = onCreateCampaign)
            2 -> FinanceAndPlansTab(
                snapshot = snapshot,
                activeBiz = activeBiz,
                currency = currency,
                onUpgradePlan = onUpgradePlan,
                onReconcileOrder = onReconcileOrder
            )
            3 -> StaffSupportAuditTab(
                snapshot = snapshot,
                activeBiz = activeBiz,
                onAddEmployee = onAddEmployee,
                onToggleShift = onToggleShift,
                onSubmitTicket = onSubmitTicket,
                onResolveTicket = onResolveTicket
            )
            else -> ArchitectureReconciliationTab(
                report = reconciliationReport,
                outboxSummary = outboxSummary,
                onProbeCentralBackend = onProbeCentralBackend,
                onSyncOutbox = onSyncOutbox
            )
        }
    }
}

@Composable
private fun AmalIntelligenceTab(
    aiState: UiState<AmalAiInsight>,
    activeBiz: BusinessRecord?,
    onRunAi: () -> Unit
) {
    val aiEntitled = activeBiz == null || EntitlementEngine.canAccess(activeBiz.tierEnum, AmalFeature.BUSINESS_AUTOMATION_AI)

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            AmalGradientHeroHeader(
                title = "AMAL Intelligence",
                subtitle = "Gemini 3.8 Flash business analytics, demand forecasting, inventory alerts & localized marketing recommendations.",
                badgeText = "FIREBASE AI LOGIC • APP CHECK"
            )
        }
        item {
            Button(
                onClick = onRunAi,
                colors = ButtonDefaults.buttonColors(containerColor = AmalGold, contentColor = AmalForest),
                modifier = Modifier.fillMaxWidth().height(50.dp).testTag("run_amal_intelligence_button")
            ) {
                Icon(Icons.Filled.AutoAwesome, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (aiEntitled) "Generate Live Gemini Business Insights" else "Run Local Operational Summary (AI requires PREMIUM++)",
                    fontWeight = FontWeight.Bold
                )
            }
        }
        item {
            when (aiState) {
                is UiState.Loading -> {
                    Card(shape = RoundedCornerShape(16.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(20.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(22.dp))
                            Spacer(Modifier.width(12.dp))
                            Text("Analyzing tenant metrics via Firebase AI Logic...")
                        }
                    }
                }
                is UiState.Error -> {
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.errorContainer) {
                        Text(aiState.message, modifier = Modifier.padding(14.dp), color = MaterialTheme.colorScheme.onErrorContainer)
                    }
                }
                is UiState.Success -> {
                    val insight = aiState.data
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        AmalStatusBadge(
                            label = if (insight.generatedByAi) "LIVE GEMINI 3.8 FLASH OUTPUT" else "DETERMINISTIC OFFLINE FALLBACK",
                            containerColor = if (insight.generatedByAi) AmalEmerald else AmalPine,
                            contentColor = Color.White
                        )
                        InsightCard("Executive Summary", insight.executiveSummary)
                        InsightCard("Top Revenue Opportunity", insight.topOpportunity)
                        InsightCard("Inventory & Capacity Alert", insight.inventoryRiskAlert)
                        InsightCard("Marketing Suggestion", insight.marketingIdea)
                        InsightCard("Demand Forecast", insight.demandForecast)
                    }
                }
            }
        }
    }
}

@Composable
private fun InsightCard(title: String, body: String) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = AmalEmerald)
            Text(body.ifBlank { "No observations yet." }, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun MarketingAndLoyaltyTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    onCreateCampaign: (BusinessRecord, String, String, Long, Long, CampaignChannel) -> Unit
) {
    val context = LocalContext.current
    var title by remember { mutableStateOf("") }
    var promoCode by remember { mutableStateOf("") }
    var discount by remember { mutableStateOf("15") }
    var points by remember { mutableStateOf("50") }
    var channel by remember { mutableStateOf(CampaignChannel.WHATSAPP) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeBiz != null) {
            item {
                Card(shape = RoundedCornerShape(18.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.Campaign, contentDescription = null, tint = AmalEmerald)
                            Spacer(Modifier.width(8.dp))
                            Text("Campaign, Coupon & Loyalty Builder", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Campaign Title") }, modifier = Modifier.fillMaxWidth())
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(value = promoCode, onValueChange = { promoCode = it }, label = { Text("Promo Code") }, modifier = Modifier.weight(1f))
                            OutlinedTextField(value = discount, onValueChange = { discount = it }, label = { Text("Discount %") }, modifier = Modifier.weight(1f))
                        }
                        OutlinedTextField(value = points, onValueChange = { points = it }, label = { Text("Loyalty Points Bonus") }, modifier = Modifier.fillMaxWidth())
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(CampaignChannel.entries) { ch ->
                                FilterChip(selected = channel == ch, onClick = { channel = ch }, label = { Text(ch.name) })
                            }
                        }
                        Button(
                            onClick = {
                                onCreateCampaign(
                                    activeBiz, title, promoCode,
                                    discount.toLongOrNull() ?: 10L,
                                    points.toLongOrNull() ?: 25L,
                                    channel
                                )
                                title = ""
                                promoCode = ""
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Launch Campaign", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        if (snapshot.campaigns.isEmpty()) {
            item {
                AmalEmptyStateCard(
                    title = "No Active Campaigns",
                    description = "Create promo codes, loyalty rewards, and shareable WhatsApp/SMS offers.",
                    icon = Icons.Filled.Campaign
                )
            }
        } else {
            items(snapshot.campaigns, key = { it.id }) { camp ->
                Card(shape = RoundedCornerShape(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                AmalStatusBadge(camp.promoCode, AmalGold, AmalForest)
                                AmalStatusBadge(camp.channel, AmalPine, Color.White)
                            }
                            Text(camp.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text("${camp.discountPercent}% off • +${camp.loyaltyPointsBonus} pts • ${camp.redemptionsCount} redemptions", style = MaterialTheme.typography.bodyMedium)
                        }
                        OutlinedButton(
                            onClick = {
                                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(
                                        Intent.EXTRA_TEXT,
                                        "AMAL Offer: ${camp.title}! Use code ${camp.promoCode} for ${camp.discountPercent}% off & +${camp.loyaltyPointsBonus} loyalty points."
                                    )
                                }
                                context.startActivity(Intent.createChooser(sendIntent, "Share Campaign"))
                            }
                        ) {
                            Icon(Icons.Filled.Share, contentDescription = "Share campaign", modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FinanceAndPlansTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    currency: AmalCurrency,
    onUpgradePlan: (String, SubscriptionTier) -> Unit,
    onReconcileOrder: (OrderRecord, PaymentStatus) -> Unit
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeBiz != null) {
            item {
                Card(shape = RoundedCornerShape(18.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.WorkspacePremium, contentDescription = null, tint = AmalGold)
                            Spacer(Modifier.width(8.dp))
                            Text("Configurable Subscription & Entitlements", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        Text(
                            text = "Active Plan for ${activeBiz.name}: ${activeBiz.tierEnum.label} (Configurable billing & trial limits; no live gateway charges simulated).",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        SubscriptionTier.entries.forEach { tier ->
                            val plan = EntitlementEngine.defaultPlans[tier]!!
                            val isCurrent = activeBiz.tierEnum == tier
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = if (isCurrent) AmalPine else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = "${plan.title} • ${plan.trialDays}d Trial • Max ${plan.maxBranches} Branches",
                                            fontWeight = FontWeight.Bold,
                                            color = if (isCurrent) Color.White else MaterialTheme.colorScheme.onSurface
                                        )
                                        Text(
                                            text = "${plan.features.size} unlocked enterprise features",
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = if (isCurrent) Color.White.copy(alpha = 0.8f) else MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (isCurrent) {
                                        Icon(Icons.Filled.CheckCircle, contentDescription = "Current plan", tint = AmalGold)
                                    } else {
                                        Button(onClick = { onUpgradePlan(activeBiz.id, tier) }) {
                                            Text("Activate")
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            Text("Payment Verification Ledger (Telebirr / CBE Birr / Chapa / Bank / Cash)", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }

        items(snapshot.orders, key = { it.id }) { order ->
            Card(shape = RoundedCornerShape(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${order.customerName} • ${formatMoney(order.totalEtb, currency)}", fontWeight = FontWeight.Bold)
                        Text("${order.paymentMethodEnum.label} • Status: ${order.paymentStatusEnum.label}", style = MaterialTheme.typography.bodyMedium)
                        Text("Ref: ${order.txReference ?: "Pending reference"}", style = MaterialTheme.typography.labelSmall)
                    }
                    when {
                        order.paymentStatus == PaymentStatus.UNPAID.name && !order.statusEnum.isTerminal -> {
                            Button(onClick = { onReconcileOrder(order, PaymentStatus.PENDING_VERIFICATION) }) {
                                Text("Submit Verification")
                            }
                        }
                        order.paymentStatus == PaymentStatus.PENDING_VERIFICATION.name -> {
                            AmalStatusBadge("Awaiting Provider Webhook", AmalGold.copy(alpha = 0.25f), AmalForest)
                        }
                        else -> {
                            AmalStatusBadge(order.paymentStatusEnum.label, AmalEmerald, Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StaffSupportAuditTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    onAddEmployee: (BusinessRecord, String, AccountRole, String) -> Unit,
    onToggleShift: (EmployeeRecord) -> Unit,
    onSubmitTicket: (String, String, String, TicketPriority) -> Unit,
    onResolveTicket: (SupportTicketRecord) -> Unit
) {
    var empName by remember { mutableStateOf("") }
    var empRole by remember { mutableStateOf(AccountRole.CASHIER) }
    var empPhone by remember { mutableStateOf("+251911") }

    var ticketSubject by remember { mutableStateOf("") }
    var ticketMessage by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeBiz != null) {
            item {
                Card(shape = RoundedCornerShape(18.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.People, contentDescription = null, tint = AmalEmerald)
                            Spacer(Modifier.width(8.dp))
                            Text("Employee & Delivery Fleet Roster", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        OutlinedTextField(value = empName, onValueChange = { empName = it }, label = { Text("Staff Full Name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = empPhone, onValueChange = { empPhone = it }, label = { Text("Phone Number") }, modifier = Modifier.fillMaxWidth())
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(
                                listOf(
                                    AccountRole.CASHIER,
                                    AccountRole.KITCHEN_STAFF,
                                    AccountRole.RECEPTIONIST,
                                    AccountRole.DELIVERY_AGENT,
                                    AccountRole.EMPLOYEE,
                                    AccountRole.FINANCE_OFFICER,
                                    AccountRole.MARKETING_MANAGER
                                )
                            ) { role ->
                                FilterChip(selected = empRole == role, onClick = { empRole = role }, label = { Text(role.title) })
                            }
                        }
                        Button(
                            onClick = {
                                onAddEmployee(activeBiz, empName, empRole, empPhone)
                                empName = ""
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Assign Staff Member")
                        }
                    }
                }
            }
        }

        items(snapshot.employees, key = { it.id }) { emp ->
            Card(shape = RoundedCornerShape(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(emp.fullName, fontWeight = FontWeight.Bold)
                        Text("${emp.roleEnum.title} • ${emp.phone}", style = MaterialTheme.typography.bodyMedium)
                    }
                    OutlinedButton(onClick = { onToggleShift(emp) }) {
                        Text(emp.shiftStatus.replace("_", " "))
                    }
                }
            }
        }

        if (activeBiz != null) {
            item {
                Card(shape = RoundedCornerShape(18.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.SupportAgent, contentDescription = null, tint = AmalEmerald)
                            Spacer(Modifier.width(8.dp))
                            Text("Customer & Merchant Support Desk", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        OutlinedTextField(value = ticketSubject, onValueChange = { ticketSubject = it }, label = { Text("Ticket Subject") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = ticketMessage, onValueChange = { ticketMessage = it }, label = { Text("Description") }, modifier = Modifier.fillMaxWidth())
                        Button(
                            onClick = {
                                onSubmitTicket(activeBiz.id, ticketSubject, ticketMessage, TicketPriority.MEDIUM)
                                ticketSubject = ""
                                ticketMessage = ""
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Submit Support Ticket")
                        }
                    }
                }
            }
        }

        items(snapshot.tickets, key = { it.id }) { ticket ->
            Card(shape = RoundedCornerShape(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(ticket.subject, fontWeight = FontWeight.Bold)
                        Text("${ticket.message} (${ticket.status})", style = MaterialTheme.typography.bodyMedium)
                    }
                    if (ticket.status != TicketStatus.RESOLVED.name) {
                        OutlinedButton(onClick = { onResolveTicket(ticket) }) { Text("Resolve") }
                    }
                }
            }
        }

        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Security, contentDescription = null, tint = AmalEmerald)
                Spacer(Modifier.width(8.dp))
                Text("Immutable Security & Tenant Audit Logs (${snapshot.auditLogs.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
        }

        items(snapshot.auditLogs.take(15), key = { it.id }) { log ->
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)
            ) {
                Column(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                    Text("${log.action} • ${log.actorRole}", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold, color = AmalPine)
                    Text(log.details, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

@Composable
private fun ArchitectureReconciliationTab(
    report: ReconciliationAuditReport?,
    outboxSummary: OutboxSyncSummary,
    onProbeCentralBackend: () -> Unit,
    onSyncOutbox: () -> Unit
) {
    val context = LocalContext.current

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            AmalGradientHeroHeader(
                title = "Architecture & Neon Sync",
                subtitle = "Unified Firebase JWT -> Central AMAL Backend -> Neon PostgreSQL authority governance & idempotency audit.",
                badgeText = report?.authorityMode?.label?.uppercase() ?: "AUDITING"
            )
        }

        if (report == null) {
            item {
                Card(shape = RoundedCornerShape(16.dp)) {
                    Text("Preparing tenant reconciliation manifest...", modifier = Modifier.padding(16.dp))
                }
            }
        } else {
            item {
                Card(shape = RoundedCornerShape(18.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.Sync, contentDescription = null, tint = AmalEmerald)
                            Spacer(Modifier.width(8.dp))
                            Text("5-System Reconciliation Matrix", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        Text(report.authorityMode.description, style = MaterialTheme.typography.bodyMedium)

                        SystemStatusRow("Android Client (Jetpack Compose)", "ACTIVE", AmalEmerald)
                        SystemStatusRow("Firebase Identity, App Check & AI Logic", "ACTIVE", AmalEmerald)
                        SystemStatusRow(
                            "Room Offline Cache & Outbox",
                            "${outboxSummary.pendingCount} PENDING • ${outboxSummary.syncedCount} SYNCED • ${outboxSummary.conflictCount} CONFLICT",
                            if (outboxSummary.conflictCount > 0) AmalGold else AmalEmerald
                        )
                        val apiStatus = when (report.probeResult) {
                            is BackendProbeResult.Connected -> "CONNECTED (${report.probeResult.health.database})"
                            is BackendProbeResult.NotConfigured -> "UNCONFIGURED (AMAL_API_BASE_URL empty)"
                            is BackendProbeResult.InvalidBaseUrl -> "INVALID URL"
                            is BackendProbeResult.Unreachable -> "UNREACHABLE"
                        }
                        SystemStatusRow(
                            "AMAL Central Backend API",
                            apiStatus,
                            if (report.authorityMode == DataAuthorityMode.CENTRAL_BACKEND_AUTHORITATIVE) AmalEmerald else AmalGold
                        )
                        SystemStatusRow("Neon PostgreSQL Authoritative DB", "BACKEND-MEDIATED ONLY (NO APK CREDS)", AmalPine)

                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Button(
                                onClick = onProbeCentralBackend,
                                colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                                modifier = Modifier.weight(1f).testTag("probe_central_backend_button")
                            ) {
                                Text("Probe Backend")
                            }
                            Button(
                                onClick = onSyncOutbox,
                                colors = ButtonDefaults.buttonColors(containerColor = AmalEmerald, contentColor = Color.White),
                                modifier = Modifier.weight(1f).testTag("sync_outbox_button")
                            ) {
                                Text("Sync Outbox")
                            }
                        }
                        OutlinedButton(
                            onClick = {
                                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                                    type = "application/json"
                                    putExtra(Intent.EXTRA_SUBJECT, "AMAL Canonical Neon Reconciliation Bundle")
                                    putExtra(Intent.EXTRA_TEXT, report.canonicalJsonPreview)
                                }
                                context.startActivity(Intent.createChooser(shareIntent, "Export Reconciliation Bundle"))
                            },
                            modifier = Modifier.fillMaxWidth().testTag("export_reconciliation_bundle_button")
                        ) {
                            Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Export Reconciliation JSON")
                        }
                    }
                }
            }

            item {
                Card(shape = RoundedCornerShape(18.dp)) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Pre-Migration Integrity Checks", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("Records audited with deterministic idempotency keys: ${report.totalRecordsAudited}", style = MaterialTheme.typography.bodyMedium)
                        Text(
                            text = if (report.isIntegrityClean) "PASS: Zero orphaned business references and zero duplicate SKUs."
                            else "ATTENTION: ${report.orphanedReferences.size} orphan refs, ${report.duplicateSkuCollisions.size} SKU collisions.",
                            color = if (report.isIntegrityClean) AmalEmerald else MaterialTheme.colorScheme.error,
                            fontWeight = FontWeight.SemiBold
                        )
                        report.activeBlockers.forEach { blocker ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)
                            ) {
                                Row(modifier = Modifier.fillMaxWidth().padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Filled.Warning, contentDescription = null, tint = AmalGold, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(8.dp))
                                    Text(blocker, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SystemStatusRow(systemName: String, status: String, badgeColor: Color) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(systemName, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            AmalStatusBadge(status, badgeColor, if (badgeColor == AmalGold) AmalForest else Color.White)
        }
    }
}
