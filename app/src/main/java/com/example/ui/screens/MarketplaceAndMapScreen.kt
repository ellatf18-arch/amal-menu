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
import androidx.compose.material.icons.filled.AddShoppingCart
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.ShoppingCartCheckout
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.example.core.i18n.formatMoney
import com.example.data.model.BusinessCategory
import com.example.data.model.PaymentMethod
import com.example.data.model.PublicMarketplaceListing
import com.example.ui.components.AmalEmptyStateCard
import com.example.ui.components.AmalStatusBadge
import com.example.ui.components.JimmaMapPanel
import com.example.ui.components.MapPinItem
import com.example.ui.theme.AmalEmerald
import com.example.ui.theme.AmalForest
import com.example.ui.theme.AmalGold
import com.example.ui.theme.AmalPine
import com.example.ui.viewmodel.AmalDashboardSnapshot
import com.example.ui.viewmodel.CartEntry

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MarketplaceAndMapScreen(
    snapshot: AmalDashboardSnapshot,
    cart: List<CartEntry>,
    currency: AmalCurrency,
    onAddToCart: (PublicMarketplaceListing) -> Unit,
    onUpdateCartQty: (String, Int) -> Unit,
    onCheckoutCart: (String, String, PaymentMethod, String) -> Unit
) {
    var searchQuery by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf<BusinessCategory?>(null) }
    var selectedPinId by remember { mutableStateOf<String?>(null) }
    var showCheckoutSheet by remember { mutableStateOf(false) }

    val filteredListings = remember(snapshot.marketplace, searchQuery, selectedCategory) {
        snapshot.marketplace.filter { item ->
            val matchesCategory = selectedCategory == null || item.category == selectedCategory!!.name
            val matchesQuery = searchQuery.isBlank() ||
                item.title.contains(searchQuery, ignoreCase = true) ||
                item.businessName.contains(searchQuery, ignoreCase = true)
            matchesCategory && matchesQuery
        }
    }

    val mapPins = remember(snapshot.businesses, snapshot.marketplace) {
        if (snapshot.businesses.isNotEmpty()) {
            snapshot.businesses.map {
                MapPinItem(
                    id = it.id,
                    title = it.name,
                    subtitle = "${it.categoryEnum.label} • ${it.address}",
                    category = it.category,
                    latitude = it.latitude,
                    longitude = it.longitude
                )
            }
        } else {
            snapshot.marketplace.distinctBy { it.businessId }.map {
                MapPinItem(
                    id = it.businessId,
                    title = it.businessName,
                    subtitle = "${it.category} • ${it.city}",
                    category = it.category,
                    latitude = it.latitude,
                    longitude = it.longitude
                )
            }
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                Image(
                    painter = painterResource(id = R.drawable.img_marketplace_showcase),
                    contentDescription = "AMAL Jimma Marketplace",
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(140.dp)
                        .clip(RoundedCornerShape(20.dp)),
                    contentScale = ContentScale.Crop
                )
            }

            item {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    label = { Text("Search Jimma businesses, hotels, menus & SKUs") },
                    leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("marketplace_search_input")
                )
            }

            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    item {
                        FilterChip(
                            selected = selectedCategory == null,
                            onClick = { selectedCategory = null },
                            label = { Text("All Sectors") }
                        )
                    }
                    items(BusinessCategory.entries) { cat ->
                        FilterChip(
                            selected = selectedCategory == cat,
                            onClick = { selectedCategory = if (selectedCategory == cat) null else cat },
                            label = { Text(cat.label) }
                        )
                    }
                }
            }

            item {
                JimmaMapPanel(
                    pins = mapPins,
                    selectedPinId = selectedPinId,
                    onSelectPin = { pin -> selectedPinId = pin.id }
                )
            }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Live Marketplace & Bookings (${filteredListings.size})",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold
                    )
                    if (cart.isNotEmpty()) {
                        Button(
                            onClick = { showCheckoutSheet = true },
                            colors = ButtonDefaults.buttonColors(containerColor = AmalGold, contentColor = AmalForest),
                            modifier = Modifier.testTag("open_cart_checkout_button")
                        ) {
                            Icon(Icons.Filled.ShoppingCartCheckout, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Cart (${cart.sumOf { it.quantity }})")
                        }
                    }
                }
            }

            if (filteredListings.isEmpty()) {
                item {
                    AmalEmptyStateCard(
                        title = "No Marketplace Listings Found",
                        description = "Publish items from Operations -> Catalog, or initialize the Jimma Starter Ecosystem on Workspace.",
                        icon = Icons.Filled.Storefront
                    )
                }
            } else {
                items(filteredListings, key = { it.id }) { listing ->
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    AmalStatusBadge(listing.itemType, AmalPine, Color.White)
                                    AmalStatusBadge(
                                        BusinessCategory.fromName(listing.category).label,
                                        AmalGold.copy(alpha = 0.2f),
                                        AmalForest
                                    )
                                }
                                Text(
                                    text = listing.title,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "${listing.businessName} • ${listing.city}",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (!listing.description.isNullOrBlank()) {
                                    Text(
                                        text = listing.description,
                                        style = MaterialTheme.typography.bodyMedium
                                    )
                                }
                                Text(
                                    text = formatMoney(listing.priceEtb, currency),
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = AmalEmerald
                                )
                            }
                            Spacer(Modifier.width(10.dp))
                            Button(
                                onClick = { onAddToCart(listing) },
                                colors = ButtonDefaults.buttonColors(containerColor = AmalEmerald, contentColor = Color.White),
                                modifier = Modifier.testTag("add_to_cart_${listing.id}")
                            ) {
                                Icon(Icons.Filled.AddShoppingCart, contentDescription = "Add ${listing.title}", modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCheckoutSheet) {
        var customerName by remember { mutableStateOf(snapshot.profile?.displayName.orEmpty()) }
        var tableOrRoomRef by remember { mutableStateOf("Table 04 / Awetu Delivery") }
        var paymentMethod by remember { mutableStateOf(PaymentMethod.TELEBIRR) }
        var txRef by remember { mutableStateOf("") }

        ModalBottomSheet(onDismissRequest = { showCheckoutSheet = false }) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("AMAL Unified Checkout", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    IconButton(onClick = { showCheckoutSheet = false }) {
                        Icon(Icons.Filled.Close, contentDescription = "Close checkout")
                    }
                }

                cart.forEach { entry ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(10.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(entry.listing.title, fontWeight = FontWeight.Bold)
                                Text(formatMoney(entry.listing.priceEtb * entry.quantity, currency), color = AmalEmerald)
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(onClick = { onUpdateCartQty(entry.listing.id, -1) }) { Text("-") }
                                Text("${entry.quantity}", fontWeight = FontWeight.Bold)
                                IconButton(onClick = { onUpdateCartQty(entry.listing.id, 1) }) { Text("+") }
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = customerName,
                    onValueChange = { customerName = it },
                    label = { Text("Customer / Guest Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = tableOrRoomRef,
                    onValueChange = { tableOrRoomRef = it },
                    label = { Text("Table #, Room #, or Jimma Delivery Address") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                Text("Payment Architecture (Planned / Reference Tracking)", style = MaterialTheme.typography.labelLarge)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(PaymentMethod.entries) { method ->
                        FilterChip(
                            selected = paymentMethod == method,
                            onClick = { paymentMethod = method },
                            label = { Text(method.label) }
                        )
                    }
                }

                if (paymentMethod != PaymentMethod.CASH) {
                    OutlinedTextField(
                        value = txRef,
                        onValueChange = { txRef = it },
                        label = { Text("Transaction Reference (e.g. TB-99210)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                val totalEtb = cart.sumOf { it.listing.priceEtb * it.quantity }
                Button(
                    onClick = {
                        onCheckoutCart(customerName, tableOrRoomRef, paymentMethod, txRef)
                        showCheckoutSheet = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = AmalPine, contentColor = Color.White),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp)
                        .testTag("confirm_checkout_button")
                ) {
                    Text("Submit Order (${formatMoney(totalEtb, currency)})", fontWeight = FontWeight.Bold)
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }
}
