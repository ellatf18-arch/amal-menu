package com.example.ui.screens

import android.content.Intent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddBusiness
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Web
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.formatMoney
import com.example.core.security.AmalFeature
import com.example.core.security.EntitlementEngine
import com.example.data.model.BusinessCategory
import com.example.data.model.BusinessRecord
import com.example.data.model.CatalogItemRecord
import com.example.data.model.ItemType
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.example.data.model.OrderType
import com.example.data.model.PaymentMethod
import com.example.data.model.PaymentStatus
import com.example.data.model.QrCodeRecord
import com.example.data.model.QrTargetType
import com.example.data.model.SubscriptionTier
import com.example.ui.components.AmalEmptyStateCard
import com.example.ui.components.AmalStatusBadge
import com.example.ui.components.QrCodeGenerator
import com.example.ui.theme.AmalEmerald
import com.example.ui.theme.AmalForest
import com.example.ui.theme.AmalGold
import com.example.ui.theme.AmalPine
import com.example.ui.theme.AmalWarning
import com.example.ui.viewmodel.AmalDashboardSnapshot

@Composable
fun OperationsScreen(
    snapshot: AmalDashboardSnapshot,
    selectedBusinessId: String?,
    currency: AmalCurrency,
    onSelectBusiness: (String) -> Unit,
    onRegisterBusiness: (String, BusinessCategory, SubscriptionTier, String, String, Double, Double, String) -> Unit,
    onAddBranch: (BusinessRecord, String, String) -> Unit,
    onUpdateStorefront: (String, String, String, String, Boolean, Boolean) -> Unit,
    onAddCatalogItem: (BusinessRecord, ItemType, String, String, String, Double, String, Long, String, String, Boolean) -> Unit,
    onRestockItem: (CatalogItemRecord, Long) -> Unit,
    onCreateOrder: (String, OrderType, String, String, String, Double, PaymentMethod, String) -> Unit,
    onAdvanceOrder: (OrderRecord, OrderStatus, PaymentStatus?) -> Unit,
    onCreateQrCode: (String, QrTargetType, String) -> Unit,
    onSimulateQrScan: (QrCodeRecord) -> Unit
) {
    var tabIndex by remember { mutableIntStateOf(0) }
    val tabs = listOf("Businesses & Storefront", "Catalog & Stock", "Orders & Bookings", "QR Studio")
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
            0 -> BusinessesAndStorefrontTab(
                snapshot = snapshot,
                activeBiz = activeBiz,
                onSelectBusiness = onSelectBusiness,
                onRegisterBusiness = onRegisterBusiness,
                onAddBranch = onAddBranch,
                onUpdateStorefront = onUpdateStorefront
            )
            1 -> CatalogAndInventoryTab(
                snapshot = snapshot,
                activeBiz = activeBiz,
                currency = currency,
                onAddCatalogItem = onAddCatalogItem,
                onRestockItem = onRestockItem
            )
            2 -> OrdersAndBookingsTab(
                snapshot = snapshot,
                activeBiz = activeBiz,
                currency = currency,
                onCreateOrder = onCreateOrder,
                onAdvanceOrder = onAdvanceOrder
            )
            else -> QrStudioTab(
                snapshot = snapshot,
                activeBiz = activeBiz,
                onCreateQrCode = onCreateQrCode,
                onSimulateQrScan = onSimulateQrScan
            )
        }
    }
}

@Composable
private fun BusinessesAndStorefrontTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    onSelectBusiness: (String) -> Unit,
    onRegisterBusiness: (String, BusinessCategory, SubscriptionTier, String, String, Double, Double, String) -> Unit,
    onAddBranch: (BusinessRecord, String, String) -> Unit,
    onUpdateStorefront: (String, String, String, String, Boolean, Boolean) -> Unit
) {
    var bizName by remember { mutableStateOf("") }
    var bizCategory by remember { mutableStateOf(BusinessCategory.CAFE) }
    var bizTier by remember { mutableStateOf(SubscriptionTier.PREMIUM) }
    var bizAddress by remember { mutableStateOf("Awetu Avenue, Jimma") }
    var bizPhone by remember { mutableStateOf("+251917") }
    var bizHeadline by remember { mutableStateOf("") }

    var branchName by remember { mutableStateOf("") }
    var branchAddress by remember { mutableStateOf("Jimma Center") }

    var storefrontTheme by remember(activeBiz?.id) { mutableStateOf(activeBiz?.storefrontTheme ?: "FOREST_GOLD") }
    var storefrontHeadline by remember(activeBiz?.id) { mutableStateOf(activeBiz?.storefrontHeadline.orEmpty()) }
    var openingHours by remember(activeBiz?.id) { mutableStateOf(activeBiz?.openingHours ?: "07:00 - 22:00") }
    var orderingEnabled by remember(activeBiz?.id) { mutableStateOf(activeBiz?.orderingEnabled ?: true) }
    var bookingEnabled by remember(activeBiz?.id) { mutableStateOf(activeBiz?.bookingEnabled ?: true) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Card(
                shape = RoundedCornerShape(18.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.AddBusiness, contentDescription = null, tint = AmalEmerald)
                        Spacer(Modifier.width(8.dp))
                        Text("Adaptive Business Registration", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    }
                    OutlinedTextField(
                        value = bizName,
                        onValueChange = { bizName = it },
                        label = { Text("Business Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("register_biz_name_input")
                    )
                    Text("Category", style = MaterialTheme.typography.labelLarge)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(BusinessCategory.entries) { cat ->
                            FilterChip(
                                selected = bizCategory == cat,
                                onClick = { bizCategory = cat },
                                label = { Text(cat.label) }
                            )
                        }
                    }
                    Text("Subscription Plan", style = MaterialTheme.typography.labelLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SubscriptionTier.entries.forEach { tier ->
                            FilterChip(
                                selected = bizTier == tier,
                                onClick = { bizTier = tier },
                                label = { Text(tier.label) }
                            )
                        }
                    }
                    OutlinedTextField(
                        value = bizAddress,
                        onValueChange = { bizAddress = it },
                        label = { Text("Address / Location in Jimma") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = bizPhone,
                        onValueChange = { bizPhone = it },
                        label = { Text("Business Phone") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = bizHeadline,
                        onValueChange = { bizHeadline = it },
                        label = { Text("Storefront Tagline") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            onRegisterBusiness(
                                bizName, bizCategory, bizTier, bizAddress, bizPhone,
                                7.6739 + (snapshot.businesses.size * 0.003),
                                36.8344 + (snapshot.businesses.size * 0.003),
                                bizHeadline
                            )
                            bizName = ""
                            bizHeadline = ""
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().testTag("submit_business_registration")
                    ) {
                        Text("Register Business & Create Main Branch", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        if (activeBiz != null) {
            item {
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.Web, contentDescription = null, tint = AmalEmerald)
                            Spacer(Modifier.width(8.dp))
                            Text("Website & Storefront Builder (${activeBiz.name})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(snapshot.businesses, key = { it.id }) { biz ->
                                FilterChip(
                                    selected = biz.id == activeBiz.id,
                                    onClick = { onSelectBusiness(biz.id) },
                                    label = { Text(biz.name) }
                                )
                            }
                        }
                        // Mobile preview banner
                        val previewColors = when (storefrontTheme) {
                            "PINE_MINT" -> listOf(AmalPine, AmalEmerald)
                            "EMERALD_GOLD" -> listOf(AmalEmerald, AmalGold)
                            else -> listOf(AmalForest, AmalPine)
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(Brush.linearGradient(previewColors))
                                .padding(16.dp)
                        ) {
                            Column {
                                Text("LIVE MOBILE STOREFRONT PREVIEW", style = MaterialTheme.typography.labelSmall, color = AmalGold)
                                Spacer(Modifier.height(4.dp))
                                Text(activeBiz.name, style = MaterialTheme.typography.titleLarge, color = Color.White, fontWeight = FontWeight.Bold)
                                Text(storefrontHeadline.ifBlank { "Welcome to ${activeBiz.name}" }, color = Color.White.copy(alpha = 0.85f))
                                Spacer(Modifier.height(6.dp))
                                Text("Hours: $openingHours • ${activeBiz.address}", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.8f))
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("FOREST_GOLD", "PINE_MINT", "EMERALD_GOLD").forEach { theme ->
                                FilterChip(
                                    selected = storefrontTheme == theme,
                                    onClick = { storefrontTheme = theme },
                                    label = { Text(theme.replace("_", " + ")) }
                                )
                            }
                        }
                        OutlinedTextField(
                            value = storefrontHeadline,
                            onValueChange = { storefrontHeadline = it },
                            label = { Text("Storefront Headline") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = openingHours,
                            onValueChange = { openingHours = it },
                            label = { Text("Opening Hours") },
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Online / QR Ordering Enabled")
                            Switch(checked = orderingEnabled, onCheckedChange = { orderingEnabled = it })
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Room / Service Bookings Enabled")
                            Switch(checked = bookingEnabled, onCheckedChange = { bookingEnabled = it })
                        }
                        Button(
                            onClick = {
                                onUpdateStorefront(
                                    activeBiz.id, storefrontTheme, storefrontHeadline, openingHours, orderingEnabled, bookingEnabled
                                )
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Publish Storefront Configuration")
                        }
                    }
                }
            }

            item {
                val bizBranches = snapshot.branches.filter { it.businessId == activeBiz.id }
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = "Branch Management (${bizBranches.size} / ${EntitlementEngine.maxBranches(activeBiz.tierEnum)} max on ${activeBiz.tierEnum.label})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        bizBranches.forEach { branch ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Column {
                                        Text(branch.name, fontWeight = FontWeight.Bold)
                                        Text(branch.address, style = MaterialTheme.typography.bodyMedium)
                                    }
                                    AmalStatusBadge(if (branch.active) "ACTIVE" else "PAUSED", AmalEmerald, Color.White)
                                }
                            }
                        }
                        OutlinedTextField(
                            value = branchName,
                            onValueChange = { branchName = it },
                            label = { Text("New Branch Name (e.g. Kochi Branch)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = branchAddress,
                            onValueChange = { branchAddress = it },
                            label = { Text("Branch Address") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedButton(
                            onClick = {
                                onAddBranch(activeBiz, branchName, branchAddress)
                                branchName = ""
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Add Branch")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CatalogAndInventoryTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    currency: AmalCurrency,
    onAddCatalogItem: (BusinessRecord, ItemType, String, String, String, Double, String, Long, String, String, Boolean) -> Unit,
    onRestockItem: (CatalogItemRecord, Long) -> Unit
) {
    var itemType by remember { mutableStateOf(ItemType.PRODUCT) }
    var name by remember { mutableStateOf("") }
    var categoryName by remember { mutableStateOf("Specialty Coffee") }
    var description by remember { mutableStateOf("") }
    var priceText by remember { mutableStateOf("180") }
    var sku by remember { mutableStateOf("AMAL-${snapshot.catalog.size + 101}") }
    var stockText by remember { mutableStateOf("25") }
    var variants by remember { mutableStateOf("Regular | Large") }
    var addons by remember { mutableStateOf("Extra Honey, Cardamom") }
    var publishPublic by remember { mutableStateOf(true) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeBiz != null) {
            item {
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text("Add Product, Room, or Service (${activeBiz.name})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ItemType.entries.forEach { t ->
                                FilterChip(
                                    selected = itemType == t,
                                    onClick = { itemType = t },
                                    label = { Text(t.name) }
                                )
                            }
                        }
                        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Item / Room / Service Name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = categoryName, onValueChange = { categoryName = it }, label = { Text("Category / Subcategory") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = description, onValueChange = { description = it }, label = { Text("Description / Ingredients") }, modifier = Modifier.fillMaxWidth())
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(value = priceText, onValueChange = { priceText = it }, label = { Text("Price (ETB)") }, modifier = Modifier.weight(1f))
                            OutlinedTextField(value = stockText, onValueChange = { stockText = it }, label = { Text("Stock Qty") }, modifier = Modifier.weight(1f))
                        }
                        OutlinedTextField(value = sku, onValueChange = { sku = it }, label = { Text("SKU") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = variants, onValueChange = { variants = it }, label = { Text("Sizes / Variants") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = addons, onValueChange = { addons = it }, label = { Text("Add-ons") }, modifier = Modifier.fillMaxWidth())
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Publish to Public Marketplace")
                            Switch(checked = publishPublic, onCheckedChange = { publishPublic = it })
                        }
                        Button(
                            onClick = {
                                onAddCatalogItem(
                                    activeBiz,
                                    itemType,
                                    categoryName,
                                    name,
                                    description,
                                    priceText.toDoubleOrNull() ?: 0.0,
                                    sku,
                                    stockText.toLongOrNull() ?: 10L,
                                    variants,
                                    addons,
                                    publishPublic
                                )
                                name = ""
                                description = ""
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AmalEmerald, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.Add, contentDescription = null)
                            Spacer(Modifier.width(6.dp))
                            Text("Save to Catalog & Inventory")
                        }
                    }
                }
            }
        }

        if (snapshot.catalog.isEmpty()) {
            item {
                AmalEmptyStateCard(
                    title = "No Catalog Items",
                    description = "Register a business above or initialize the Jimma Starter Ecosystem.",
                    icon = Icons.Filled.Inventory2
                )
            }
        } else {
            items(snapshot.catalog, key = { it.id }) { item ->
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (item.isLowStock) AmalWarning.copy(alpha = 0.12f) else MaterialTheme.colorScheme.surface
                    )
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                Text("SKU ${item.sku} • ${item.itemType} • ${item.categoryName}", style = MaterialTheme.typography.labelSmall)
                            }
                            Text(
                                text = formatMoney(item.priceEtb, currency),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = AmalEmerald
                            )
                        }
                        if (!item.variantsText.isNullOrBlank()) {
                            Text("Variants: ${item.variantsText} | Add-ons: ${item.addonsText ?: "-"}", style = MaterialTheme.typography.bodyMedium)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            AmalStatusBadge(
                                label = if (item.isLowStock) "LOW STOCK: ${item.stockQty}" else "IN STOCK: ${item.stockQty}",
                                containerColor = if (item.isLowStock) AmalWarning else AmalPine,
                                contentColor = Color.White
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { onRestockItem(item, -1L) }) { Text("-1") }
                                Button(onClick = { onRestockItem(item, 5L) }) { Text("+5 Restock") }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun OrdersAndBookingsTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    currency: AmalCurrency,
    onCreateOrder: (String, OrderType, String, String, String, Double, PaymentMethod, String) -> Unit,
    onAdvanceOrder: (OrderRecord, OrderStatus, PaymentStatus?) -> Unit
) {
    var orderType by remember { mutableStateOf(OrderType.RESTAURANT) }
    var customerName by remember { mutableStateOf("") }
    var refLabel by remember { mutableStateOf("Table 05") }
    var summary by remember { mutableStateOf("") }
    var totalText by remember { mutableStateOf("350") }
    var payMethod by remember { mutableStateOf(PaymentMethod.TELEBIRR) }
    var txRef by remember { mutableStateOf("") }
    var receiptOrder by remember { mutableStateOf<OrderRecord?>(null) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeBiz != null) {
            item {
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Create Order / Hotel Reservation / Appointment", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(OrderType.entries) { ot ->
                                FilterChip(
                                    selected = orderType == ot,
                                    onClick = {
                                        orderType = ot
                                        refLabel = when (ot) {
                                            OrderType.RESTAURANT -> "Table 05"
                                            OrderType.HOTEL -> "Suite 202 (2 Nights)"
                                            OrderType.SERVICE -> "14:00 Appointment"
                                            OrderType.MARKETPLACE -> "Jimma Merkato Delivery"
                                        }
                                    },
                                    label = { Text(ot.name) }
                                )
                            }
                        }
                        OutlinedTextField(value = customerName, onValueChange = { customerName = it }, label = { Text("Customer / Guest Name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = refLabel, onValueChange = { refLabel = it }, label = { Text("Table / Room / Slot / Address") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = summary, onValueChange = { summary = it }, label = { Text("Items / Room Package / Service Summary") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = totalText, onValueChange = { totalText = it }, label = { Text("Total (ETB)") }, modifier = Modifier.fillMaxWidth())
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(PaymentMethod.entries) { pm ->
                                FilterChip(selected = payMethod == pm, onClick = { payMethod = pm }, label = { Text(pm.label) })
                            }
                        }
                        OutlinedTextField(value = txRef, onValueChange = { txRef = it }, label = { Text("Payment Reference (optional)") }, modifier = Modifier.fillMaxWidth())
                        Button(
                            onClick = {
                                onCreateOrder(
                                    activeBiz.id, orderType, customerName, refLabel, summary,
                                    totalText.toDoubleOrNull() ?: 0.0, payMethod, txRef
                                )
                                customerName = ""
                                summary = ""
                                txRef = ""
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Create ${orderType.name} Ticket", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        if (snapshot.orders.isEmpty()) {
            item {
                AmalEmptyStateCard(
                    title = "No Orders or Bookings Yet",
                    description = "Orders placed from Marketplace or created here appear with live status workflows.",
                    icon = Icons.Filled.ReceiptLong
                )
            }
        } else {
            items(snapshot.orders, key = { it.id }) { order ->
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OrderActionCard(
                        order = order,
                        currency = currency,
                        primaryActionLabel = if (order.statusEnum.isTerminal) null else when (order.statusEnum) {
                            OrderStatus.PENDING -> "Confirm"
                            OrderStatus.CONFIRMED -> "Prepare / Check-In"
                            OrderStatus.PREPARING -> "Ready / Dispatch"
                            else -> "Mark Completed"
                        },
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
                    OutlinedButton(
                        onClick = { receiptOrder = order },
                        modifier = Modifier.align(Alignment.End)
                    ) {
                        Icon(Icons.Filled.ReceiptLong, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("View Digital Receipt")
                    }
                }
            }
        }
    }

    receiptOrder?.let { ord ->
        AlertDialog(
            onDismissRequest = { receiptOrder = null },
            title = { Text("AMAL Official Receipt") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Receipt ID: ${ord.id}", style = MaterialTheme.typography.labelMedium)
                    Text("Type: ${ord.orderType} | Ref: ${ord.tableOrRoomRef ?: "-"}")
                    Text("Customer: ${ord.customerName}")
                    Text("Summary: ${ord.itemsSummary}")
                    Text("Total: ${formatMoney(ord.totalEtb, currency)}", fontWeight = FontWeight.Bold, color = AmalEmerald)
                    Text("Payment: ${ord.paymentMethodEnum.label} (${ord.paymentStatusEnum.label})")
                    if (!ord.txReference.isNullOrBlank()) {
                        Text("Tx Ref: ${ord.txReference}", style = MaterialTheme.typography.labelMedium)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { receiptOrder = null }) { Text("Close") }
            }
        )
    }
}

@Composable
private fun QrStudioTab(
    snapshot: AmalDashboardSnapshot,
    activeBiz: BusinessRecord?,
    onCreateQrCode: (String, QrTargetType, String) -> Unit,
    onSimulateQrScan: (QrCodeRecord) -> Unit
) {
    val context = LocalContext.current
    var targetType by remember { mutableStateOf(QrTargetType.TABLE) }
    var label by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        if (activeBiz != null) {
            item {
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.QrCode2, contentDescription = null, tint = AmalEmerald)
                            Spacer(Modifier.width(8.dp))
                            Text("Generate Trackable QR Destination", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        }
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(QrTargetType.entries) { type ->
                                FilterChip(selected = targetType == type, onClick = { targetType = type }, label = { Text(type.label) })
                            }
                        }
                        OutlinedTextField(
                            value = label,
                            onValueChange = { label = it },
                            label = { Text("QR Label (e.g. Table 12, Room 304, Main Menu)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("qr_label_input")
                        )
                        Button(
                            onClick = {
                                onCreateQrCode(activeBiz.id, targetType, label)
                                label = ""
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().testTag("generate_qr_button")
                        ) {
                            Text("Generate Scannable QR Code", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        if (snapshot.qrCodes.isEmpty()) {
            item {
                AmalEmptyStateCard(
                    title = "No QR Codes Generated",
                    description = "Generate scannable QR codes for restaurant tables, hotel rooms, products, and storefronts.",
                    icon = Icons.Filled.QrCode2
                )
            }
        } else {
            items(snapshot.qrCodes, key = { it.id }) { qr ->
                val qrBitmap = remember(qr.destinationUri) {
                    QrCodeGenerator.generateQrBitmap(qr.destinationUri, 360)
                }
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (qrBitmap != null) {
                            Image(
                                bitmap = qrBitmap,
                                contentDescription = "QR Code for ${qr.label}",
                                modifier = Modifier
                                    .size(96.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Color.White)
                                    .padding(4.dp)
                            )
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            AmalStatusBadge(qr.targetTypeEnum.label, AmalGold.copy(alpha = 0.2f), AmalForest)
                            Text(qr.label, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                            Text(qr.destinationUri, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text("Verified Scans: ${qr.scanCount}", style = MaterialTheme.typography.labelLarge, color = AmalEmerald)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { onSimulateQrScan(qr) }) {
                                    Icon(Icons.Filled.QrCodeScanner, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Test Scan")
                                }
                                OutlinedButton(
                                    onClick = {
                                        val share = Intent(Intent.ACTION_SEND).apply {
                                            type = "text/plain"
                                            putExtra(Intent.EXTRA_TEXT, "AMAL QR Access (${qr.label}): ${qr.destinationUri}")
                                        }
                                        context.startActivity(Intent.createChooser(share, "Share AMAL QR"))
                                    }
                                ) {
                                    Icon(Icons.Filled.Share, contentDescription = "Share QR", modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
