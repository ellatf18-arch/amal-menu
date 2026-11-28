package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.AmalLanguage
import com.example.core.i18n.AmalStrings
import com.example.data.model.AccountRole
import com.example.ui.components.RoleSwitcherBottomSheet
import com.example.ui.theme.AmalEmerald
import com.example.ui.theme.AmalForest
import com.example.ui.theme.AmalGold
import com.example.ui.theme.AmalPine
import com.example.ui.viewmodel.AmalViewModel
import com.example.ui.viewmodel.UiState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AmalMainShell(
    viewModel: AmalViewModel,
    onSignedOut: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember { CredentialManager.create(context) }

    val dashboardState by viewModel.dashboardState.collectAsStateWithLifecycle()
    val aiState by viewModel.aiState.collectAsStateWithLifecycle()
    val language by viewModel.language.collectAsStateWithLifecycle()
    val currency by viewModel.currency.collectAsStateWithLifecycle()
    val cart by viewModel.cart.collectAsStateWithLifecycle()
    val selectedBusinessId by viewModel.selectedBusinessId.collectAsStateWithLifecycle()
    val statusBanner by viewModel.statusBanner.collectAsStateWithLifecycle()
    val reconciliationReport by viewModel.reconciliationReport.collectAsStateWithLifecycle()
    val outboxSummary by viewModel.outboxSummary.collectAsStateWithLifecycle()

    var selectedTab by remember { mutableIntStateOf(0) }
    var showRoleSheet by remember { mutableStateOf(false) }
    var showLocaleMenu by remember { mutableStateOf(false) }
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(statusBanner) {
        val msg = statusBanner
        if (!msg.isNullOrBlank()) {
            snackbarHostState.showSnackbar(msg)
            viewModel.clearBanner()
        }
    }

    // BackHandler returns secondary tabs to Workspace dashboard
    if (selectedTab != 0) {
        BackHandler { selectedTab = 0 }
    }

    val navItems = listOf(
        Triple(0, AmalStrings.get("nav_dashboard", language), Icons.Filled.Dashboard),
        Triple(1, AmalStrings.get("nav_marketplace", language), Icons.Filled.Storefront),
        Triple(2, AmalStrings.get("nav_operations", language), Icons.Filled.Build),
        Triple(3, AmalStrings.get("nav_growth", language), Icons.Filled.AutoAwesome)
    )

    val currentRole = (dashboardState as? UiState.Success)?.data?.profile?.roleEnum
        ?: if (viewModel.isAdminAccount) AccountRole.PLATFORM_SUPER_ADMIN else AccountRole.BUSINESS_OWNER

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val useRail = maxWidth >= 600.dp

        Scaffold(
            contentWindowInsets = WindowInsets.safeDrawing,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            topBar = {
                TopAppBar(
                    title = {
                        Column {
                            Text(
                                text = AmalStrings.get("brand_name", language),
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.Bold,
                                color = AmalGold
                            )
                            Text(
                                text = "${currentRole.title} • ${currency.code}",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White.copy(alpha = 0.85f)
                            )
                        }
                    },
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = AmalForest,
                        titleContentColor = Color.White,
                        actionIconContentColor = Color.White
                    ),
                    actions = {
                        IconButton(
                            onClick = { showRoleSheet = true },
                            modifier = Modifier.testTag("top_bar_role_switch")
                        ) {
                            Icon(Icons.Filled.SwapHoriz, contentDescription = AmalStrings.get("switch_role", language))
                        }
                        Box {
                            IconButton(
                                onClick = { showLocaleMenu = true },
                                modifier = Modifier.testTag("top_bar_locale_menu")
                            ) {
                                Icon(Icons.Filled.Language, contentDescription = "Language and Currency")
                            }
                            DropdownMenu(
                                expanded = showLocaleMenu,
                                onDismissRequest = { showLocaleMenu = false }
                            ) {
                                AmalLanguage.entries.forEach { lang ->
                                    DropdownMenuItem(
                                        text = { Text("Language: ${lang.nativeName}") },
                                        onClick = {
                                            viewModel.switchLanguage(lang)
                                            showLocaleMenu = false
                                        }
                                    )
                                }
                                AmalCurrency.entries.forEach { curr ->
                                    DropdownMenuItem(
                                        text = { Text("Currency: ${curr.code} (${curr.symbol})") },
                                        onClick = {
                                            viewModel.switchCurrency(curr)
                                            showLocaleMenu = false
                                        }
                                    )
                                }
                            }
                        }
                        IconButton(
                            onClick = {
                                signOutUser(credentialManager, scope, onSignedOut)
                            },
                            modifier = Modifier.testTag("top_bar_sign_out")
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = AmalStrings.get("sign_out", language))
                        }
                    }
                )
            },
            bottomBar = {
                if (!useRail) {
                    NavigationBar(containerColor = MaterialTheme.colorScheme.surface) {
                        navItems.forEach { (idx, label, icon) ->
                            NavigationBarItem(
                                selected = selectedTab == idx,
                                onClick = { selectedTab = idx },
                                icon = { Icon(icon, contentDescription = label) },
                                label = { Text(label, maxLines = 1) },
                                modifier = Modifier.testTag("nav_tab_$idx")
                            )
                        }
                    }
                }
            }
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (useRail) {
                    NavigationRail(
                        containerColor = AmalPine,
                        contentColor = Color.White,
                        modifier = Modifier.fillMaxHeight()
                    ) {
                        Spacer(Modifier.size(12.dp))
                        navItems.forEach { (idx, label, icon) ->
                            NavigationRailItem(
                                selected = selectedTab == idx,
                                onClick = { selectedTab = idx },
                                icon = { Icon(icon, contentDescription = label) },
                                label = { Text(label) }
                            )
                        }
                    }
                }

                Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                    when (val state = dashboardState) {
                        is UiState.Loading -> {
                            Column(
                                modifier = Modifier.fillMaxSize(),
                                verticalArrangement = Arrangement.Center,
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                CircularProgressIndicator(color = AmalEmerald)
                                Spacer(Modifier.size(12.dp))
                                Text("Syncing AMAL Enterprise Workspace...")
                            }
                        }
                        is UiState.Error -> {
                            Surface(
                                modifier = Modifier.padding(16.dp),
                                color = MaterialTheme.colorScheme.errorContainer,
                                shape = MaterialTheme.shapes.medium
                            ) {
                                Text(
                                    text = state.message,
                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                    modifier = Modifier.padding(16.dp)
                                )
                            }
                        }
                        is UiState.Success -> {
                            val snapshot = state.data
                            when (selectedTab) {
                                0 -> RoleDashboardScreen(
                                    snapshot = snapshot,
                                    activeRole = currentRole,
                                    selectedBusinessId = selectedBusinessId,
                                    language = language,
                                    currency = currency,
                                    onSelectBusiness = viewModel::selectBusiness,
                                    onInitializeStarter = { viewModel.initializeJimmaStarter(currentRole) },
                                    onOpenRoleSwitcher = { showRoleSheet = true },
                                    onNavigateToSection = { selectedTab = it },
                                    onAdvanceOrder = { ord, st, pay ->
                                        viewModel.advanceOrderStatus(ord, st, pay, null, currentRole)
                                    },
                                    onResolveTicket = viewModel::resolveTicket,
                                    onRunAiSummary = { viewModel.runAmalIntelligence(snapshot) }
                                )
                                1 -> MarketplaceAndMapScreen(
                                    snapshot = snapshot,
                                    cart = cart,
                                    currency = currency,
                                    onAddToCart = viewModel::addToCart,
                                    onUpdateCartQty = viewModel::updateCartQuantity,
                                    onCheckoutCart = { cust, ref, pay, tx ->
                                        viewModel.checkoutCart(cust, ref, pay, tx, currentRole)
                                    }
                                )
                                2 -> OperationsScreen(
                                    snapshot = snapshot,
                                    selectedBusinessId = selectedBusinessId,
                                    currency = currency,
                                    onSelectBusiness = viewModel::selectBusiness,
                                    onRegisterBusiness = { name, cat, tier, addr, phone, lat, lon, head ->
                                        viewModel.registerBusiness(name, cat, tier, addr, phone, lat, lon, head, currentRole)
                                    },
                                    onAddBranch = { biz, bName, bAddr ->
                                        viewModel.addBranch(biz, bName, bAddr, currentRole)
                                    },
                                    onUpdateStorefront = { bizId, theme, head, hours, ordOn, bookOn ->
                                        viewModel.updateStorefrontAndPlan(
                                            businessId = bizId,
                                            theme = theme,
                                            headline = head,
                                            openingHours = hours,
                                            orderingEnabled = ordOn,
                                            bookingEnabled = bookOn,
                                            actorRole = currentRole
                                        )
                                    },
                                    onAddCatalogItem = { biz, type, cat, name, desc, price, sku, stock, vars, adds, pub ->
                                        viewModel.addCatalogItem(biz, type, cat, name, desc, price, sku, stock, vars, adds, pub, currentRole)
                                    },
                                    onRestockItem = viewModel::restockItem,
                                    onCreateOrder = { bizId, type, cust, ref, sum, total, pay, tx ->
                                        viewModel.createQuickBookingOrQrOrder(bizId, type, cust, ref, sum, total, pay, tx, currentRole)
                                    },
                                    onAdvanceOrder = { ord, st, pay ->
                                        viewModel.advanceOrderStatus(ord, st, pay, null, currentRole)
                                    },
                                    onCreateQrCode = { bizId, target, lbl ->
                                        viewModel.generateQrCode(bizId, target, lbl, currentRole)
                                    },
                                    onSimulateQrScan = viewModel::simulateQrScan
                                )
                                else -> GrowthFinanceAdminScreen(
                                    snapshot = snapshot,
                                    aiState = aiState,
                                    reconciliationReport = reconciliationReport,
                                    outboxSummary = outboxSummary,
                                    selectedBusinessId = selectedBusinessId,
                                    currency = currency,
                                    onRunAi = { viewModel.runAmalIntelligence(snapshot) },
                                    onProbeCentralBackend = { viewModel.probeCentralBackendAndAudit(snapshot) },
                                    onSyncOutbox = { viewModel.syncPendingOutboxAndReconcile(snapshot) },
                                    onCreateCampaign = { biz, title, code, disc, pts, ch ->
                                        viewModel.createMarketingCampaign(biz, title, code, disc, pts, ch, currentRole)
                                    },
                                    onUpgradePlan = { bizId, tier ->
                                        viewModel.updateStorefrontAndPlan(
                                            businessId = bizId,
                                            tier = tier,
                                            actorRole = currentRole
                                        )
                                    },
                                    onReconcileOrder = { ord, pay ->
                                        viewModel.advanceOrderStatus(ord, ord.statusEnum, pay, null, currentRole)
                                    },
                                    onAddEmployee = { biz, name, role, phone ->
                                        viewModel.addEmployee(biz, name, role, phone, currentRole)
                                    },
                                    onToggleShift = viewModel::toggleShift,
                                    onSubmitTicket = viewModel::submitSupportTicket,
                                    onResolveTicket = viewModel::resolveTicket
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showRoleSheet) {
        RoleSwitcherBottomSheet(
            currentRole = currentRole,
            isAdminAccount = viewModel.isAdminAccount,
            onSelectRole = viewModel::switchRole,
            onDismiss = { showRoleSheet = false }
        )
    }
}
