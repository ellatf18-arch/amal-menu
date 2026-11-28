package com.example.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.AddBusiness
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Hotel
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.PointOfSale
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.AmalLanguage
import com.example.core.i18n.AmalStrings
import com.example.core.i18n.formatMoney
import com.example.data.model.AccountRole
import com.example.data.model.BusinessRecord
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.example.data.model.OrderType
import com.example.data.model.PaymentStatus
import com.example.data.model.TicketStatus
import com.example.ui.components.AmalEmptyStateCard
import com.example.ui.components.AmalGradientHeroHeader
import com.example.ui.components.AmalStatusBadge
import com.example.ui.components.BentoKpiCard
import com.example.ui.theme.AmalEmerald
import com.example.ui.theme.AmalForest
import com.example.ui.theme.AmalGold
import com.example.ui.theme.AmalMint
import com.example.ui.theme.AmalPine
import com.example.ui.theme.AmalWarning
import com.example.ui.viewmodel.AmalDashboardSnapshot

@Composable
fun RoleDashboardScreen(
    snapshot: AmalDashboardSnapshot,
    activeRole: AccountRole,
    selectedBusinessId: String?,
    language: AmalLanguage,
    currency: AmalCurrency,
    onSelectBusiness: (String) -> Unit,
    onInitializeStarter: () -> Unit,
    onOpenRoleSwitcher: () -> Unit,
    onNavigateToSection: (Int) -> Unit,
    onAdvanceOrder: (OrderRecord, OrderStatus, PaymentStatus?) -> Unit,
    onResolveTicket: (com.example.data.model.SupportTicketRecord) -> Unit,
    onRunAiSummary: () -> Unit
) {
    val activeBiz = snapshot.businesses.firstOrNull { it.id == selectedBusinessId } ?: snapshot.businesses.firstOrNull()
    val grossVolumeEtb = snapshot.orders.filter { it.status != OrderStatus.CANCELLED.name }.sumOf { it.totalEtb }
    val pendingOrders = snapshot.orders.filter { !it.statusEnum.isTerminal }
    val lowStockItems = snapshot.catalog.filter { it.isLowStock }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            AmalGradientHeroHeader(
                title = activeRole.title,
                subtitle = activeRole.dashboardSubtitle,
                badgeText = "${AmalStrings.get("brand_name", language)} • ${activeBiz?.name ?: AmalStrings.get("jimma_hub", language)}"
            )
        }

        // First-time onboarding bootstrapper if tenant has no businesses yet
        if (snapshot.businesses.isEmpty()) {
            item {
                Card(
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
                ) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = "Launch Your Jimma Enterprise Workspace",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = "Initialize a connected multi-tenant ecosystem with Aba Jifar Heritage Hotel, Kaffa Origin Coffee House, Gibe Bakery & Juice, branches, QR codes, staff, and live marketplace listings — or register your own business in Operations.",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                onClick = onInitializeStarter,
                                colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                                modifier = Modifier.testTag("init_jimma_starter_button")
                            ) {
                                Icon(Icons.Filled.AddBusiness, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("Initialize Jimma Starter")
                            }
                            OutlinedButton(onClick = { onNavigateToSection(2) }) {
                                Text("Register Manually")
                            }
                        }
                    }
                }
            }
        }

        // Multi-business workspace selector
        if (snapshot.businesses.isNotEmpty()) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(snapshot.businesses, key = { it.id }) { biz ->
                        FilterChip(
                            selected = biz.id == activeBiz?.id,
                            onClick = { onSelectBusiness(biz.id) },
                            label = { Text("${biz.name} (${biz.tierEnum.label})") }
                        )
                    }
                }
            }
        }

        // Role-specific KPI Bento Grid
        item {
            RoleSpecificKpiGrid(
                role = activeRole,
                snapshot = snapshot,
                activeBiz = activeBiz,
                grossVolumeEtb = grossVolumeEtb,
                pendingCount = pendingOrders.size,
                lowStockCount = lowStockItems.size,
                currency = currency
            )
        }

        // Quick Action Strip tailored by Role
        item {
            RoleQuickActionsRow(
                role = activeRole,
                onOpenRoleSwitcher = onOpenRoleSwitcher,
                onNavigateToSection = onNavigateToSection,
                onRunAiSummary = onRunAiSummary
            )
        }

        // Role-specific operational workspace section
        when (activeRole) {
            AccountRole.KITCHEN_STAFF -> {
                item {
                    SectionHeading("Live Kitchen Display System (KDS)")
                }
                val kitchenTickets = snapshot.orders.filter {
                    it.orderType == OrderType.RESTAURANT.name && !it.statusEnum.isTerminal
                }
                if (kitchenTickets.isEmpty()) {
                    item {
                        AmalEmptyStateCard(
                            title = "Kitchen Queue Clear",
                            description = "New table QR & restaurant orders appear here immediately.",
                            icon = Icons.Filled.Restaurant
                        )
                    }
                } else {
                    items(kitchenTickets, key = { it.id }) { ticket ->
                        OrderActionCard(
                            order = ticket,
                            currency = currency,
                            primaryActionLabel = when (ticket.statusEnum) {
                                OrderStatus.PENDING -> "Accept Ticket"
                                OrderStatus.CONFIRMED -> "Start Preparing"
                                OrderStatus.PREPARING -> "Mark Ready"
                                else -> "Complete Pickup"
                            },
                            onPrimaryAction = {
                                val next = when (ticket.statusEnum) {
                                    OrderStatus.PENDING -> OrderStatus.CONFIRMED
                                    OrderStatus.CONFIRMED -> OrderStatus.PREPARING
                                    OrderStatus.PREPARING -> OrderStatus.READY
                                    else -> OrderStatus.COMPLETED
                                }
                                onAdvanceOrder(ticket, next, null)
                            }
                        )
                    }
                }
            }

            AccountRole.HOTEL_OWNER, AccountRole.HOTEL_MANAGER, AccountRole.RECEPTIONIST -> {
                item { SectionHeading("Hospitality Front Desk & Reservations") }
                item {
                    Image(
                        painter = painterResource(id = R.drawable.img_hospitality_showcase),
                        contentDescription = "AMAL Hospitality Suite",
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(140.dp)
                            .clip(RoundedCornerShape(18.dp)),
                        contentScale = ContentScale.Crop
                    )
                }
                val hotelOrders = snapshot.orders.filter { it.orderType == OrderType.HOTEL.name }
                if (hotelOrders.isEmpty()) {
                    item {
                        AmalEmptyStateCard(
                            title = "No Active Room Bookings",
                            description = "Create hotel reservations from Market & Map or Operations.",
                            icon = Icons.Filled.Hotel
                        )
                    }
                } else {
                    items(hotelOrders, key = { it.id }) { booking ->
                        OrderActionCard(
                            order = booking,
                            currency = currency,
                            primaryActionLabel = if (booking.statusEnum.isTerminal) null else when (booking.statusEnum) {
                                OrderStatus.PENDING -> "Confirm Booking"
                                OrderStatus.CONFIRMED -> "Check-In Guest"
                                else -> "Check-Out & Settle"
                            },
                            onPrimaryAction = {
                                val next = when (booking.statusEnum) {
                                    OrderStatus.PENDING -> OrderStatus.CONFIRMED
                                    OrderStatus.CONFIRMED -> OrderStatus.READY
                                    else -> OrderStatus.COMPLETED
                                }
                                onAdvanceOrder(
                                    booking,
                                    next,
                                    null
                                )
                            }
                        )
                    }
                }
            }

            AccountRole.DELIVERY_MANAGER, AccountRole.DELIVERY_AGENT -> {
                item { SectionHeading("Jimma Dispatch & Delivery Queue") }
                val deliveryOrders = snapshot.orders.filter {
                    it.status == OrderStatus.READY.name || it.status == OrderStatus.OUT_FOR_DELIVERY.name ||
                        it.orderType == OrderType.MARKETPLACE.name
                }
                if (deliveryOrders.isEmpty()) {
                    item {
                        AmalEmptyStateCard(
                            title = "No Active Deliveries",
                            description = "Marketplace and takeaway dispatches appear here.",
                            icon = Icons.Filled.LocalShipping
                        )
                    }
                } else {
                    items(deliveryOrders, key = { it.id }) { order ->
                        OrderActionCard(
                            order = order,
                            currency = currency,
                            primaryActionLabel = if (order.statusEnum.isTerminal) null else when (order.statusEnum) {
                                OrderStatus.OUT_FOR_DELIVERY -> "Confirm Handover"
                                else -> "Dispatch Rider"
                            },
                            onPrimaryAction = {
                                val next = if (order.statusEnum == OrderStatus.OUT_FOR_DELIVERY) {
                                    OrderStatus.COMPLETED
                                } else {
                                    OrderStatus.OUT_FOR_DELIVERY
                                }
                                onAdvanceOrder(order, next, null)
                            }
                        )
                    }
                }
            }

            AccountRole.CASHIER, AccountRole.FINANCE_OFFICER -> {
                item { SectionHeading("Payment Verification & Financial Ledger") }
                if (snapshot.orders.isEmpty()) {
                    item {
                        AmalEmptyStateCard(
                            title = "No Payment Records Yet",
                            description = "Telebirr, CBE Birr, Bank Transfer, and Cash records appear here.",
                            icon = Icons.Filled.AccountBalanceWallet
                        )
                    }
                } else {
                    items(snapshot.orders, key = { it.id }) { order ->
                        OrderActionCard(
                            order = order,
                            currency = currency,
                            primaryActionLabel = if (order.paymentStatus == PaymentStatus.UNPAID.name && !order.statusEnum.isTerminal) {
                                "Submit for Verification"
                            } else null,
                            onPrimaryAction = {
                                onAdvanceOrder(order, order.statusEnum, PaymentStatus.PENDING_VERIFICATION)
                            }
                        )
                    }
                }
            }

            AccountRole.SUPPORT_AGENT -> {
                item { SectionHeading("Customer Support Queue") }
                if (snapshot.tickets.isEmpty()) {
                    item {
                        AmalEmptyStateCard(
                            title = "Zero Open Support Tickets",
                            description = "Customer & merchant tickets submitted in Growth & AI appear here.",
                            icon = Icons.Filled.SupportAgent
                        )
                    }
                } else {
                    items(snapshot.tickets, key = { it.id }) { ticket ->
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                        ) {
                            Column(
                                modifier = Modifier.padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(ticket.subject, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                                    AmalStatusBadge(ticket.status, AmalPine, Color.White)
                                }
                                Text(ticket.message, style = MaterialTheme.typography.bodyMedium)
                                if (ticket.status != TicketStatus.RESOLVED.name) {
                                    Button(onClick = { onResolveTicket(ticket) }) {
                                        Text("Mark Resolved")
                                    }
                                }
                            }
                        }
                    }
                }
            }

            AccountRole.CUSTOMER -> {
                item { SectionHeading("Customer Portal • Loyalty & Recent Orders") }
                item {
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = AmalForest)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(18.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text("AMAL Loyalty Balance", color = Color.White.copy(alpha = 0.8f), style = MaterialTheme.typography.bodyMedium)
                                Text(
                                    text = "${snapshot.profile?.loyaltyPoints ?: 0L} pts",
                                    color = AmalGold,
                                    style = MaterialTheme.typography.headlineMedium,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Button(
                                onClick = { onNavigateToSection(1) },
                                colors = ButtonDefaults.buttonColors(containerColor = AmalGold, contentColor = AmalForest)
                            ) {
                                Text("Explore Jimma")
                            }
                        }
                    }
                }
                items(snapshot.orders.take(5), key = { it.id }) { order ->
                    OrderActionCard(order = order, currency = currency, primaryActionLabel = null, onPrimaryAction = {})
                }
            }

            else -> {
                // Executive, Corporate, Owner, Merchant, Marketing, Platform Admin overview
                if (lowStockItems.isNotEmpty()) {
                    item { SectionHeading("Inventory Low-Stock Alerts (${lowStockItems.size})") }
                    items(lowStockItems.take(4), key = { it.id }) { item ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = AmalWarning.copy(alpha = 0.12f))
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text(item.name, fontWeight = FontWeight.Bold)
                                    Text("SKU ${item.sku} • Only ${item.stockQty} left (threshold ${item.lowStockThreshold})", style = MaterialTheme.typography.bodyMedium)
                                }
                                OutlinedButton(onClick = { onNavigateToSection(2) }) {
                                    Text("Restock")
                                }
                            }
                        }
                    }
                }

                item { SectionHeading("Active Operations Queue (${pendingOrders.size})") }
                if (pendingOrders.isEmpty()) {
                    item {
                        AmalEmptyStateCard(
                            title = "All Orders Completed",
                            description = AmalStrings.get("empty_state_hint", language),
                            icon = Icons.Filled.ReceiptLong
                        )
                    }
                } else {
                    items(pendingOrders.take(5), key = { it.id }) { order ->
                        OrderActionCard(
                            order = order,
                            currency = currency,
                            primaryActionLabel = "Advance Stage",
                            onPrimaryAction = {
                                val next = when (order.statusEnum) {
                                    OrderStatus.PENDING -> OrderStatus.CONFIRMED
                                    OrderStatus.CONFIRMED -> OrderStatus.PREPARING
                                    OrderStatus.PREPARING -> OrderStatus.READY
                                    else -> OrderStatus.COMPLETED
                                }
                                onAdvanceOrder(order, next, null)
                            }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RoleSpecificKpiGrid(
    role: AccountRole,
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    grossVolumeEtb: Double,
    pendingCount: Int,
    lowStockCount: Int,
    currency: AmalCurrency
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            BentoKpiCard(
                title = if (role == AccountRole.CUSTOMER) "My Orders" else "Gross Volume",
                value = if (role == AccountRole.CUSTOMER) "${snapshot.orders.size}" else formatMoney(grossVolumeEtb, currency),
                subtitle = "${snapshot.orders.count { it.paymentStatus == PaymentStatus.RECORDED.name }} reconciled",
                icon = Icons.Filled.TrendingUp,
                accentColor = AmalMint,
                modifier = Modifier.weight(1f)
            )
            BentoKpiCard(
                title = when {
                    role == AccountRole.KITCHEN_STAFF -> "KDS Tickets"
                    role.isHospitality -> "Room Suites"
                    else -> "Active Queue"
                },
                value = if (role.isHospitality) {
                    "${snapshot.catalog.count { it.itemType == "ROOM" }}"
                } else {
                    "$pendingCount"
                },
                subtitle = "${snapshot.businesses.size} businesses • ${snapshot.branches.size} branches",
                icon = if (role.isHospitality) Icons.Filled.Hotel else Icons.Filled.NotificationsActive,
                accentColor = AmalGold,
                modifier = Modifier.weight(1f)
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            BentoKpiCard(
                title = "Catalog & Stock",
                value = "${snapshot.catalog.size} SKUs",
                subtitle = "$lowStockCount low-stock alerts",
                icon = Icons.Filled.Inventory2,
                accentColor = if (lowStockCount > 0) AmalWarning else AmalEmerald,
                modifier = Modifier.weight(1f)
            )
            BentoKpiCard(
                title = if (role.isExecutiveOrAdmin) "Audit & Staff" else "QR Touchpoints",
                value = if (role.isExecutiveOrAdmin) "${snapshot.employees.size} Staff" else "${snapshot.qrCodes.size} QRs",
                subtitle = if (role.isExecutiveOrAdmin) "${snapshot.auditLogs.size} audit events" else "${snapshot.qrCodes.sumOf { it.scanCount }} total scans",
                icon = if (role.isExecutiveOrAdmin) Icons.Filled.Security else Icons.Filled.QrCode2,
                accentColor = AmalPine,
                modifier = Modifier.weight(1f)
            )
        }
    }
}

@Composable
private fun RoleQuickActionsRow(
    role: AccountRole,
    onOpenRoleSwitcher: () -> Unit,
    onNavigateToSection: (Int) -> Unit,
    onRunAiSummary: () -> Unit
) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Button(
                onClick = onOpenRoleSwitcher,
                colors = ButtonDefaults.buttonColors(containerColor = AmalForest, contentColor = AmalGold),
                modifier = Modifier.testTag("open_role_switcher_button")
            ) {
                Text("Switch Dashboard (${role.title})")
            }
        }
        item {
            OutlinedButton(onClick = { onNavigateToSection(1) }) {
                Icon(Icons.Filled.Storefront, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Market & Map")
            }
        }
        item {
            OutlinedButton(onClick = { onNavigateToSection(2) }) {
                Icon(Icons.Filled.PointOfSale, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Orders & QR")
            }
        }
        item {
            OutlinedButton(
                onClick = {
                    onRunAiSummary()
                    onNavigateToSection(3)
                }
            ) {
                Icon(Icons.Filled.AutoAwesome, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("AI Insights")
            }
        }
    }
}

@Composable
private fun SectionHeading(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.Bold
    )
}

@Composable
fun OrderActionCard(
    order: OrderRecord,
    currency: AmalCurrency,
    primaryActionLabel: String?,
    onPrimaryAction: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "${order.customerName} • ${order.tableOrRoomRef ?: order.orderType}",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = order.itemsSummary,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                AmalStatusBadge(
                    label = order.statusEnum.label,
                    containerColor = if (order.statusEnum == OrderStatus.COMPLETED) AmalEmerald else AmalPine,
                    contentColor = Color.White
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = formatMoney(order.totalEtb, currency),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = AmalEmerald
                    )
                    Text(
                        text = "${order.paymentMethodEnum.label} • ${order.paymentStatusEnum.label}" +
                            (order.txReference?.let { " • Ref: $it" } ?: ""),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (primaryActionLabel != null) {
                    Button(
                        onClick = onPrimaryAction,
                        colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White)
                    ) {
                        Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(primaryActionLabel)
                    }
                }
            }
        }
    }
}
