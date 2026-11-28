package com.example.ui.viewmodel

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.AmalLanguage
import com.example.core.security.AmalFeature
import com.example.core.security.EntitlementEngine
import com.example.data.model.AccountRole
import com.example.data.model.AuditLogRecord
import com.example.data.model.BranchRecord
import com.example.data.model.BusinessCategory
import com.example.data.model.BusinessRecord
import com.example.data.model.CampaignChannel
import com.example.data.model.CatalogItemRecord
import com.example.data.model.EmployeeRecord
import com.example.data.model.ItemType
import com.example.data.model.MarketingCampaignRecord
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.example.data.model.OrderType
import com.example.data.model.PaymentMethod
import com.example.data.model.PaymentStatus
import com.example.data.model.PublicMarketplaceListing
import com.example.data.model.QrCodeRecord
import com.example.data.model.QrTargetType
import com.example.data.model.ShiftStatus
import com.example.data.model.SubscriptionTier
import com.example.data.model.SupportTicketRecord
import com.example.data.model.TicketPriority
import com.example.data.model.TicketStatus
import com.example.data.model.UserProfile
import com.example.core.network.BackendProbeResult
import com.example.data.repository.AmalAiInsight
import com.example.data.repository.AmalAiRepository
import com.example.data.repository.AmalFirestoreRepository
import com.example.data.repository.AmalPreferencesRepository
import com.example.data.repository.ArchitectureReconciliationRepository
import com.example.data.repository.OutboxSyncSummary
import com.example.data.repository.ReconciliationAuditReport
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Success<T>(val data: T) : UiState<T>
    data class Error(val message: String) : UiState<Nothing>
}

data class CartEntry(
    val listing: PublicMarketplaceListing,
    val quantity: Int
)

data class AmalDashboardSnapshot(
    val profile: UserProfile?,
    val businesses: List<BusinessRecord>,
    val branches: List<BranchRecord>,
    val catalog: List<CatalogItemRecord>,
    val orders: List<OrderRecord>,
    val qrCodes: List<QrCodeRecord>,
    val campaigns: List<MarketingCampaignRecord>,
    val employees: List<EmployeeRecord>,
    val tickets: List<SupportTicketRecord>,
    val auditLogs: List<AuditLogRecord>,
    val marketplace: List<PublicMarketplaceListing>
)

class AmalViewModel(
    private val firestoreRepo: AmalFirestoreRepository,
    private val aiRepo: AmalAiRepository,
    private val prefsRepo: AmalPreferencesRepository,
    private val currentUserId: String,
    private val userDisplayName: String,
    private val userEmail: String?,
    private val reconciliationRepo: ArchitectureReconciliationRepository = ArchitectureReconciliationRepository()
) : ViewModel() {

    val language: StateFlow<AmalLanguage> = prefsRepo.languageFlow
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), AmalLanguage.EN)

    val currency: StateFlow<AmalCurrency> = prefsRepo.currencyFlow
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), AmalCurrency.ETB)

    private val _cart = MutableStateFlow<List<CartEntry>>(emptyList())
    val cart: StateFlow<List<CartEntry>> = _cart.asStateFlow()

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private val _aiState = MutableStateFlow<UiState<AmalAiInsight>>(UiState.Loading)
    val aiState: StateFlow<UiState<AmalAiInsight>> = _aiState.asStateFlow()

    private val _selectedBusinessId = MutableStateFlow<String?>(null)
    val selectedBusinessId: StateFlow<String?> = _selectedBusinessId.asStateFlow()

    private val _lastProbeResult = MutableStateFlow<BackendProbeResult>(BackendProbeResult.NotConfigured)
    private val _reconciliationReport = MutableStateFlow<ReconciliationAuditReport?>(null)
    val reconciliationReport: StateFlow<ReconciliationAuditReport?> = _reconciliationReport.asStateFlow()

    val outboxSummary: StateFlow<OutboxSyncSummary> = reconciliationRepo
        .observeOutboxSummary(currentUserId)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000L), OutboxSyncSummary())

    private val coreStreams = combine(
        firestoreRepo.observeUserProfile(currentUserId),
        firestoreRepo.observeBusinesses(currentUserId),
        firestoreRepo.observeBranches(currentUserId),
        firestoreRepo.observeCatalog(currentUserId),
        firestoreRepo.observeOrders(currentUserId)
    ) { profile, businesses, branches, catalog, orders ->
        CoreBundle(profile, businesses, branches, catalog, orders)
    }

    private val secondaryStreams = combine(
        firestoreRepo.observeQrCodes(currentUserId),
        firestoreRepo.observeCampaigns(currentUserId),
        firestoreRepo.observeEmployees(currentUserId),
        firestoreRepo.observeTickets(currentUserId),
        firestoreRepo.observeAuditLogs(currentUserId)
    ) { qrs, campaigns, employees, tickets, logs ->
        SecondaryBundle(qrs, campaigns, employees, tickets, logs)
    }

    val dashboardState: StateFlow<UiState<AmalDashboardSnapshot>> = combine(
        coreStreams,
        secondaryStreams,
        firestoreRepo.observePublicMarketplace()
    ) { core, secondary, marketplace ->
        AmalDashboardSnapshot(
            profile = core.profile,
            businesses = core.businesses,
            branches = core.branches,
            catalog = core.catalog,
            orders = core.orders,
            qrCodes = secondary.qrs,
            campaigns = secondary.campaigns,
            employees = secondary.employees,
            tickets = secondary.tickets,
            auditLogs = secondary.logs,
            marketplace = marketplace
        )
    }.toUiStateFlow("dashboard")

    val isAdminAccount: Boolean
        get() = userEmail.equals("eliastofik123@gmail.com", ignoreCase = true)

    init {
        viewModelScope.launch {
            firestoreRepo.ensureUserProfileExists(
                displayName = userDisplayName,
                email = userEmail,
                languageCode = language.value.code,
                currencyCode = currency.value.code
            )
            // Keep Room relational cache warm whenever Firestore emits updates
            dashboardState.collect { state ->
                if (state is UiState.Success) {
                    val data = state.data
                    if (_selectedBusinessId.value == null) {
                        _selectedBusinessId.value = data.profile?.activeBusinessId
                            ?: data.businesses.firstOrNull()?.id
                    }
                    runCatching {
                        firestoreRepo.syncRelationalCache(
                            ownerId = currentUserId,
                            businesses = data.businesses,
                            catalog = data.catalog,
                            orders = data.orders
                        )
                    }
                    if (_aiState.value is UiState.Loading) {
                        _aiState.value = UiState.Success(
                            aiRepo.buildDeterministicFallback(data.businesses, data.catalog, data.orders)
                        )
                    }
                    _reconciliationReport.value = reconciliationRepo.auditAndBuildManifest(
                        ownerUid = currentUserId,
                        profile = data.profile,
                        businesses = data.businesses,
                        branches = data.branches,
                        catalog = data.catalog,
                        orders = data.orders,
                        probeResult = _lastProbeResult.value,
                        outboxSummary = outboxSummary.value
                    )
                }
            }
        }
    }

    private fun <T> Flow<T>.toUiStateFlow(label: String): StateFlow<UiState<T>> =
        this.map<T, UiState<T>> { UiState.Success(it) }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val root = firestoreError ?: error
                Log.w(TAG, "Error observing $label", root)
                emit(UiState.Error(root.message ?: "Failed to load $label"))
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(5000L),
                initialValue = UiState.Loading
            )

    fun clearBanner() {
        _statusBanner.value = null
    }

    fun selectBusiness(businessId: String) {
        _selectedBusinessId.value = businessId
        viewModelScope.launch {
            firestoreRepo.updateProfilePreferences(activeBusinessId = businessId)
        }
    }

    fun switchLanguage(lang: AmalLanguage) {
        viewModelScope.launch {
            prefsRepo.setLanguage(lang)
            firestoreRepo.updateProfilePreferences(languageCode = lang.code)
            _statusBanner.value = "Language switched to ${lang.nativeName}"
        }
    }

    fun switchCurrency(curr: AmalCurrency) {
        viewModelScope.launch {
            prefsRepo.setCurrency(curr)
            firestoreRepo.updateProfilePreferences(currencyCode = curr.code)
            _statusBanner.value = "Display currency set to ${curr.code}"
        }
    }

    fun switchRole(role: AccountRole) {
        if ((role == AccountRole.PLATFORM_ADMIN || role == AccountRole.PLATFORM_SUPER_ADMIN) && !isAdminAccount) {
            _statusBanner.value = "Access denied: Platform Admin requires verified administrator credentials."
            return
        }
        viewModelScope.launch {
            val res = firestoreRepo.updateProfilePreferences(role = role)
            _statusBanner.value = if (res.isSuccess) {
                "Active dashboard switched to ${role.title}"
            } else {
                res.exceptionOrNull()?.localizedMessage ?: "Failed to switch role"
            }
        }
    }

    fun initializeJimmaStarter(currentRole: AccountRole) {
        viewModelScope.launch {
            val res = firestoreRepo.initializeJimmaStarterEcosystem(currentRole)
            _statusBanner.value = if (res.isSuccess) {
                "Jimma multi-tenant starter ecosystem provisioned (Hotel, Café, Bakery, QR & Staff)."
            } else {
                res.exceptionOrNull()?.localizedMessage ?: "Failed to provision starter workspace"
            }
        }
    }

    fun registerBusiness(
        name: String,
        category: BusinessCategory,
        tier: SubscriptionTier,
        address: String,
        phone: String,
        latitude: Double,
        longitude: Double,
        headline: String,
        actorRole: AccountRole
    ) {
        viewModelScope.launch {
            val res = firestoreRepo.registerBusiness(
                name, category, tier, address, phone, latitude, longitude, headline, actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { newId ->
                    _selectedBusinessId.value = newId
                    viewModelScope.launch {
                        reconciliationRepo.enqueueOfflineMutation(
                            ownerUid = currentUserId,
                            tenantId = null,
                            entityType = "BUSINESS",
                            entityId = newId,
                            operation = "CREATE",
                            payloadMap = mapOf("name" to name, "category" to category.name, "tier" to tier.name)
                        )
                    }
                    "Registered '$name' (${category.label}) on ${tier.label}"
                },
                onFailure = { it.localizedMessage ?: "Business registration failed" }
            )
        }
    }

    fun addBranch(
        business: BusinessRecord,
        branchName: String,
        address: String,
        actorRole: AccountRole
    ) {
        val maxAllowed = EntitlementEngine.maxBranches(business.tierEnum)
        if (business.branchCount >= maxAllowed) {
            _statusBanner.value = "Branch limit ($maxAllowed) reached for ${business.tierEnum.label}. Upgrade to PREMIUM or PREMIUM++."
            return
        }
        viewModelScope.launch {
            val res = firestoreRepo.addBranch(
                businessId = business.id,
                branchName = branchName,
                address = address,
                latitude = business.latitude + 0.0025,
                longitude = business.longitude + 0.0025,
                newBranchCount = business.branchCount + 1L,
                actorRole = actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { "Branch '$branchName' added to ${business.name}" },
                onFailure = { it.localizedMessage ?: "Failed to add branch" }
            )
        }
    }

    fun updateStorefrontAndPlan(
        businessId: String,
        tier: SubscriptionTier? = null,
        theme: String? = null,
        headline: String? = null,
        openingHours: String? = null,
        orderingEnabled: Boolean? = null,
        bookingEnabled: Boolean? = null,
        actorRole: AccountRole
    ) {
        viewModelScope.launch {
            val res = firestoreRepo.updateBusinessStorefrontAndTier(
                businessId, tier, theme, headline, openingHours, orderingEnabled, bookingEnabled, actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { "Business settings & storefront updated." },
                onFailure = { it.localizedMessage ?: "Update failed" }
            )
        }
    }

    fun addCatalogItem(
        business: BusinessRecord,
        itemType: ItemType,
        categoryName: String,
        name: String,
        description: String,
        priceEtb: Double,
        sku: String,
        stockQty: Long,
        variants: String,
        addons: String,
        publishToMarketplace: Boolean,
        actorRole: AccountRole
    ) {
        viewModelScope.launch {
            val res = firestoreRepo.addCatalogItem(
                business = business,
                itemType = itemType,
                categoryName = categoryName,
                name = name,
                description = description,
                priceEtb = priceEtb,
                sku = sku,
                stockQty = stockQty,
                lowStockThreshold = 5L,
                variantsText = variants,
                addonsText = addons,
                publishToMarketplace = publishToMarketplace,
                actorRole = actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { "Added '$name' (SKU: ${sku.uppercase()}) to catalog" },
                onFailure = { it.localizedMessage ?: "Failed to add catalog item" }
            )
        }
    }

    fun restockItem(item: CatalogItemRecord, delta: Long) {
        viewModelScope.launch {
            val nextQty = (item.stockQty + delta).coerceAtLeast(0L)
            val res = firestoreRepo.restockCatalogItem(item.id, nextQty, nextQty > 0L)
            _statusBanner.value = res.fold(
                onSuccess = { "Updated ${item.name} stock to $nextQty" },
                onFailure = { it.localizedMessage ?: "Stock update failed" }
            )
        }
    }

    fun addToCart(listing: PublicMarketplaceListing) {
        val current = _cart.value.toMutableList()
        val index = current.indexOfFirst { it.listing.id == listing.id }
        if (index >= 0) {
            current[index] = current[index].copy(quantity = current[index].quantity + 1)
        } else {
            current.add(CartEntry(listing, 1))
        }
        _cart.value = current
        _statusBanner.value = "Added ${listing.title} to cart"
    }

    fun updateCartQuantity(listingId: String, delta: Int) {
        val current = _cart.value.mapNotNull { entry ->
            if (entry.listing.id != listingId) entry
            else {
                val next = entry.quantity + delta
                if (next <= 0) null else entry.copy(quantity = next)
            }
        }
        _cart.value = current
    }

    fun checkoutCart(
        customerName: String,
        tableOrRoomRef: String,
        paymentMethod: PaymentMethod,
        txReference: String,
        actorRole: AccountRole
    ) {
        val items = _cart.value
        if (items.isEmpty()) {
            _statusBanner.value = "Cart is empty."
            return
        }
        val firstListing = items.first().listing
        val orderType = when (firstListing.itemType) {
            ItemType.ROOM.name -> OrderType.HOTEL
            ItemType.SERVICE.name -> OrderType.SERVICE
            else -> BusinessCategory.fromName(firstListing.category).defaultOrderType
        }
        val summary = items.joinToString(", ") { "${it.quantity}x ${it.listing.title}" }
        val total = items.sumOf { it.listing.priceEtb * it.quantity }

        viewModelScope.launch {
            val res = firestoreRepo.createOrderOrBooking(
                businessId = firstListing.businessId,
                orderType = orderType,
                customerName = customerName.ifBlank { userDisplayName },
                tableOrRoomRef = tableOrRoomRef,
                itemsSummary = summary,
                totalEtb = total,
                paymentMethod = paymentMethod,
                txReference = txReference,
                actorRole = actorRole
            )
            if (res.isSuccess) {
                _cart.value = emptyList()
                firestoreRepo.updateProfilePreferences(loyaltyPointsDelta = 25L)
            }
            _statusBanner.value = res.fold(
                onSuccess = { "Order recorded ($orderType). +25 loyalty pts awarded!" },
                onFailure = { it.localizedMessage ?: "Checkout failed" }
            )
        }
    }

    fun createQuickBookingOrQrOrder(
        businessId: String,
        orderType: OrderType,
        customerName: String,
        tableOrRoomRef: String,
        summary: String,
        totalEtb: Double,
        paymentMethod: PaymentMethod,
        txReference: String,
        actorRole: AccountRole
    ) {
        viewModelScope.launch {
            val res = firestoreRepo.createOrderOrBooking(
                businessId, orderType, customerName, tableOrRoomRef, summary, totalEtb, paymentMethod, txReference, actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { "Created ${orderType.name} ticket #$it" },
                onFailure = { it.localizedMessage ?: "Failed to create order" }
            )
        }
    }

    fun advanceOrderStatus(
        order: OrderRecord,
        nextStatus: OrderStatus,
        paymentStatus: PaymentStatus? = null,
        deliveryAgentName: String? = null,
        actorRole: AccountRole
    ) {
        if (order.statusEnum.isTerminal && !isAdminAccount) {
            _statusBanner.value = "Order is already in terminal state (${order.status})."
            return
        }
        viewModelScope.launch {
            val res = firestoreRepo.updateOrderProgress(
                orderId = order.id,
                status = nextStatus,
                paymentStatus = paymentStatus,
                deliveryAgentName = deliveryAgentName,
                actorRole = actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { "Order updated to ${nextStatus.label}" },
                onFailure = { it.localizedMessage ?: "Order update failed" }
            )
        }
    }

    fun generateQrCode(
        businessId: String,
        targetType: QrTargetType,
        label: String,
        actorRole: AccountRole
    ) {
        viewModelScope.launch {
            val res = firestoreRepo.createQrCode(businessId, targetType, label, actorRole)
            _statusBanner.value = res.fold(
                onSuccess = { "Generated QR Code: $label" },
                onFailure = { it.localizedMessage ?: "QR creation failed" }
            )
        }
    }

    fun simulateQrScan(qr: QrCodeRecord) {
        viewModelScope.launch {
            val res = firestoreRepo.recordQrScan(qr.id)
            _statusBanner.value = res.fold(
                onSuccess = { "Scanned '${qr.label}' -> ${qr.destinationUri}" },
                onFailure = { it.localizedMessage ?: "QR scan log failed" }
            )
        }
    }

    fun createMarketingCampaign(
        business: BusinessRecord,
        title: String,
        promoCode: String,
        discountPercent: Long,
        loyaltyBonus: Long,
        channel: CampaignChannel,
        actorRole: AccountRole
    ) {
        if (!EntitlementEngine.canAccess(business.tierEnum, AmalFeature.MARKETING_CAMPAIGNS)) {
            _statusBanner.value = "Marketing campaigns require PREMIUM or PREMIUM++ plan."
            return
        }
        viewModelScope.launch {
            val res = firestoreRepo.createCampaign(
                business.id, title, promoCode, discountPercent, loyaltyBonus, channel, actorRole
            )
            _statusBanner.value = res.fold(
                onSuccess = { "Campaign '$title' (${promoCode.uppercase()}) launched!" },
                onFailure = { it.localizedMessage ?: "Failed to create campaign" }
            )
        }
    }

    fun addEmployee(
        business: BusinessRecord,
        fullName: String,
        role: AccountRole,
        phone: String,
        actorRole: AccountRole
    ) {
        if (!EntitlementEngine.canAccess(business.tierEnum, AmalFeature.EMPLOYEE_MANAGEMENT)) {
            _statusBanner.value = "Employee management requires PREMIUM or PREMIUM++ plan."
            return
        }
        viewModelScope.launch {
            val res = firestoreRepo.addEmployee(business.id, fullName, role, phone, actorRole)
            _statusBanner.value = res.fold(
                onSuccess = { "Added $fullName (${role.title})" },
                onFailure = { it.localizedMessage ?: "Failed to add employee" }
            )
        }
    }

    fun toggleShift(emp: EmployeeRecord) {
        val next = when (emp.shiftEnum) {
            ShiftStatus.ON_SHIFT -> ShiftStatus.OFF_SHIFT
            ShiftStatus.OFF_SHIFT -> ShiftStatus.ON_SHIFT
            ShiftStatus.ON_LEAVE -> ShiftStatus.ON_SHIFT
        }
        viewModelScope.launch {
            firestoreRepo.toggleEmployeeShift(emp.id, next)
        }
    }

    fun submitSupportTicket(businessId: String, subject: String, message: String, priority: TicketPriority) {
        viewModelScope.launch {
            val res = firestoreRepo.createSupportTicket(businessId, subject, message, priority)
            _statusBanner.value = res.fold(
                onSuccess = { "Support ticket submitted." },
                onFailure = { it.localizedMessage ?: "Failed to submit ticket" }
            )
        }
    }

    fun resolveTicket(ticket: SupportTicketRecord) {
        viewModelScope.launch {
            firestoreRepo.updateTicketStatus(ticket.id, TicketStatus.RESOLVED)
            _statusBanner.value = "Ticket '${ticket.subject}' marked RESOLVED"
        }
    }

    fun runAmalIntelligence(snapshot: AmalDashboardSnapshot) {
        viewModelScope.launch {
            _aiState.value = UiState.Loading
            val res = aiRepo.generateBusinessInsights(
                businesses = snapshot.businesses,
                catalog = snapshot.catalog,
                orders = snapshot.orders,
                languageCode = language.value.code
            )
            _aiState.value = res.fold(
                onSuccess = { UiState.Success(it) },
                onFailure = { err ->
                    // Show deterministic offline summary while also surfacing authentic AI error banner
                    _statusBanner.value = "AI service fallback: ${err.localizedMessage}"
                    UiState.Success(
                        aiRepo.buildDeterministicFallback(
                            snapshot.businesses, snapshot.catalog, snapshot.orders
                        )
                    )
                }
            )
        }
    }

    fun probeCentralBackendAndAudit(snapshot: AmalDashboardSnapshot) {
        viewModelScope.launch {
            val probe = reconciliationRepo.probeCentralBackend(
                ownerUid = currentUserId,
                profile = snapshot.profile
            )
            _lastProbeResult.value = probe
            _reconciliationReport.value = reconciliationRepo.auditAndBuildManifest(
                ownerUid = currentUserId,
                profile = snapshot.profile,
                businesses = snapshot.businesses,
                branches = snapshot.branches,
                catalog = snapshot.catalog,
                orders = snapshot.orders,
                probeResult = probe,
                outboxSummary = outboxSummary.value
            )
            _statusBanner.value = when (probe) {
                is BackendProbeResult.NotConfigured ->
                    "Backend probe skipped: AMAL_API_BASE_URL is not configured (running in Transitional Firebase Mode)."
                is BackendProbeResult.InvalidBaseUrl ->
                    "Invalid Backend URL: ${probe.reason}"
                is BackendProbeResult.Connected ->
                    if (probe.session != null) {
                        "Central AMAL Backend connected (${probe.health.database}). Role: ${probe.session.authoritativeRole}."
                    } else {
                        "Central AMAL Backend reached (${probe.health.database}), waiting for Firebase JWT verification."
                    }
                is BackendProbeResult.Unreachable ->
                    "Central AMAL Backend unreachable: ${probe.reason}"
            }
        }
    }

    fun syncPendingOutboxAndReconcile(snapshot: AmalDashboardSnapshot) {
        viewModelScope.launch {
            val result = reconciliationRepo.syncPendingOutbox(
                ownerUid = currentUserId,
                profile = snapshot.profile,
                businesses = snapshot.businesses,
                branches = snapshot.branches,
                catalog = snapshot.catalog,
                orders = snapshot.orders
            )
            _statusBanner.value = result.message
        }
    }

    private data class CoreBundle(
        val profile: UserProfile?,
        val businesses: List<BusinessRecord>,
        val branches: List<BranchRecord>,
        val catalog: List<CatalogItemRecord>,
        val orders: List<OrderRecord>
    )

    private data class SecondaryBundle(
        val qrs: List<QrCodeRecord>,
        val campaigns: List<MarketingCampaignRecord>,
        val employees: List<EmployeeRecord>,
        val tickets: List<SupportTicketRecord>,
        val logs: List<AuditLogRecord>
    )

    private companion object {
        const val TAG = "AmalViewModel"
    }
}
