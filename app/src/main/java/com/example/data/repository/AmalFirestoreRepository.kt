package com.example.data.repository

import android.content.Context
import com.example.R
import com.example.core.security.OperationType
import com.example.core.security.handleFirestoreError
import com.example.data.local.AmalRelationalDao
import com.example.data.local.LocalBusinessEntity
import com.example.data.local.LocalCatalogItemEntity
import com.example.data.local.LocalOrderEntity
import com.example.data.model.AccountRole
import com.example.data.model.ApprovalStatus
import com.example.data.model.AuditLogRecord
import com.example.data.model.BranchRecord
import com.example.data.model.BusinessCategory
import com.example.data.model.BusinessRecord
import com.example.data.model.CampaignChannel
import com.example.data.model.CampaignStatus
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
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot.ServerTimestampBehavior
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import java.util.UUID

class AmalFirestoreRepository(
    private val db: FirebaseFirestore,
    private val localDao: AmalRelationalDao,
    private val auth: FirebaseAuth = Firebase.auth
) {
    constructor(context: Context, localDao: AmalRelationalDao) : this(
        db = FirebaseFirestore.getInstance(
            context.applicationContext.getString(R.string.firestore_database_id)
        ),
        localDao = localDao
    )

    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("User must be signed in with Google before accessing AMAL.")
    }

    private fun userRoot(uid: String) = db.collection("users").document(uid)

    fun observeUserProfile(userId: String): Flow<UserProfile?> = flow {
        require(userId.isNotBlank()) { "userId must not be blank" }
        val path = "users/$userId"
        emitAll(
            userRoot(userId).snapshots()
                .map { it.toObject(UserProfile::class.java, ServerTimestampBehavior.ESTIMATE) }
                .catch { error ->
                    rethrowOrLog(error, OperationType.GET, path, userId)
                }
        )
    }

    fun observeBusinesses(userId: String): Flow<List<BusinessRecord>> =
        observeTenantCollection(userId, "businesses", BusinessRecord::class.java)

    fun observeBranches(userId: String): Flow<List<BranchRecord>> =
        observeTenantCollection(userId, "branches", BranchRecord::class.java)

    fun observeCatalog(userId: String): Flow<List<CatalogItemRecord>> =
        observeTenantCollection(userId, "catalog_items", CatalogItemRecord::class.java)

    fun observeOrders(userId: String): Flow<List<OrderRecord>> =
        observeTenantCollection(userId, "orders", OrderRecord::class.java)

    fun observeQrCodes(userId: String): Flow<List<QrCodeRecord>> =
        observeTenantCollection(userId, "qr_codes", QrCodeRecord::class.java)

    fun observeCampaigns(userId: String): Flow<List<MarketingCampaignRecord>> =
        observeTenantCollection(userId, "marketing_campaigns", MarketingCampaignRecord::class.java)

    fun observeEmployees(userId: String): Flow<List<EmployeeRecord>> =
        observeTenantCollection(userId, "employees", EmployeeRecord::class.java)

    fun observeTickets(userId: String): Flow<List<SupportTicketRecord>> =
        observeTenantCollection(userId, "support_tickets", SupportTicketRecord::class.java)

    fun observeAuditLogs(userId: String): Flow<List<AuditLogRecord>> =
        observeTenantCollection(userId, "audit_logs", AuditLogRecord::class.java)

    fun observePublicMarketplace(): Flow<List<PublicMarketplaceListing>> = flow {
        val uid = requireUserId()
        val path = "public_marketplace"
        emitAll(
            db.collection(path)
                .whereEqualTo("available", true)
                .snapshots()
                .map { snapshot ->
                    snapshot.toObjects(PublicMarketplaceListing::class.java, ServerTimestampBehavior.ESTIMATE)
                }
                .catch { error ->
                    rethrowOrLog(error, OperationType.LIST, path, uid)
                }
        )
    }

    private fun <T> observeTenantCollection(
        userId: String,
        collectionName: String,
        clazz: Class<T>
    ): Flow<List<T>> = flow {
        require(userId.isNotBlank()) { "userId must not be blank" }
        val path = "users/$userId/$collectionName"
        emitAll(
            userRoot(userId).collection(collectionName)
                .snapshots()
                .map { snapshot -> snapshot.toObjects(clazz, ServerTimestampBehavior.ESTIMATE) }
                .catch { error ->
                    rethrowOrLog(error, OperationType.LIST, path, userId)
                }
        )
    }

    private fun rethrowOrLog(
        error: Throwable,
        op: OperationType,
        path: String,
        uid: String
    ): Nothing {
        val firestoreError = generateSequence(error) { it.cause }
            .filterIsInstance<FirebaseFirestoreException>()
            .firstOrNull()
        if (firestoreError == null && error is CancellationException) throw error
        val exceptionToLog = firestoreError ?: (error as? Exception)
        if (exceptionToLog != null && auth.currentUser?.uid == uid) {
            handleFirestoreError(exceptionToLog, op, path)
        }
        throw error
    }

    suspend fun syncRelationalCache(
        ownerId: String,
        businesses: List<BusinessRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>
    ) {
        val now = System.currentTimeMillis()
        localDao.syncSnapshot(
            businesses = businesses.map {
                LocalBusinessEntity(
                    id = it.id.ifBlank { UUID.randomUUID().toString() },
                    ownerId = ownerId,
                    name = it.name,
                    category = it.category,
                    subscriptionTier = it.subscriptionTier,
                    approvalStatus = it.approvalStatus,
                    address = it.address,
                    latitude = it.latitude,
                    longitude = it.longitude,
                    updatedEpochMs = now
                )
            },
            catalogItems = catalog.map {
                LocalCatalogItemEntity(
                    id = it.id.ifBlank { UUID.randomUUID().toString() },
                    ownerId = ownerId,
                    businessId = it.businessId,
                    name = it.name,
                    itemType = it.itemType,
                    priceEtb = it.priceEtb,
                    sku = it.sku,
                    stockQty = it.stockQty,
                    lowStockThreshold = it.lowStockThreshold,
                    available = it.available
                )
            },
            orders = orders.map {
                LocalOrderEntity(
                    id = it.id.ifBlank { UUID.randomUUID().toString() },
                    ownerId = ownerId,
                    businessId = it.businessId,
                    orderType = it.orderType,
                    customerName = it.customerName,
                    itemsSummary = it.itemsSummary,
                    totalEtb = it.totalEtb,
                    status = it.status,
                    paymentMethod = it.paymentMethod,
                    paymentStatus = it.paymentStatus,
                    txReference = it.txReference
                )
            }
        )
    }

    suspend fun ensureUserProfileExists(
        displayName: String,
        email: String?,
        languageCode: String,
        currencyCode: String
    ): Result<Unit> {
        var path = "users/unknown"
        return try {
            val uid = requireUserId()
            path = "users/$uid"
            val docRef = userRoot(uid)
            val existing = docRef.get().await()
            if (!existing.exists()) {
                val isOwnerAdmin = email.equals("eliastofik123@gmail.com", ignoreCase = true)
                val defaultRole = if (isOwnerAdmin) AccountRole.PLATFORM_SUPER_ADMIN else AccountRole.BUSINESS_OWNER
                val profile = UserProfile(
                    userId = uid,
                    displayName = displayName.ifBlank { "AMAL User" },
                    email = email,
                    activeRole = defaultRole.name,
                    languageCode = languageCode,
                    currencyCode = currencyCode,
                    accountStatus = "ACTIVE",
                    loyaltyPoints = 150L
                )
                docRef.set(profile.toCreateMap()).await()
                appendAuditLog(
                    actorRole = defaultRole.name,
                    action = "ACCOUNT_INITIALIZED",
                    targetType = "USER",
                    targetId = uid,
                    details = "Unified AMAL profile created"
                )
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun updateProfilePreferences(
        role: AccountRole? = null,
        languageCode: String? = null,
        currencyCode: String? = null,
        activeBusinessId: String? = null,
        loyaltyPointsDelta: Long? = null
    ): Result<Unit> {
        var path = "users/unknown"
        return try {
            val uid = requireUserId()
            path = "users/$uid"
            val updates = mutableMapOf<String, Any>(
                "updatedAt" to FieldValue.serverTimestamp()
            )
            if (role != null) updates["activeRole"] = role.name
            if (languageCode != null) updates["languageCode"] = languageCode
            if (currencyCode != null) updates["currencyCode"] = currencyCode
            if (activeBusinessId != null) updates["activeBusinessId"] = activeBusinessId
            if (loyaltyPointsDelta != null && loyaltyPointsDelta != 0L) {
                updates["loyaltyPoints"] = FieldValue.increment(loyaltyPointsDelta)
            }
            userRoot(uid).update(updates).await()
            if (role != null) {
                appendAuditLog(
                    actorRole = role.name,
                    action = "ROLE_WORKSPACE_SWITCHED",
                    targetType = "USER",
                    targetId = uid,
                    details = "Switched dashboard mode to ${role.title}"
                )
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun registerBusiness(
        name: String,
        category: BusinessCategory,
        tier: SubscriptionTier,
        address: String,
        phone: String,
        latitude: Double,
        longitude: Double,
        headline: String,
        actorRole: AccountRole
    ): Result<String> {
        var path = "users/unknown/businesses"
        return try {
            val uid = requireUserId()
            require(name.trim().length >= 2) { "Business name must be at least 2 characters" }
            require(address.trim().length >= 2) { "Address is required" }
            require(phone.trim().length >= 4) { "Phone number is required" }

            val bizRef = userRoot(uid).collection("businesses").document()
            path = bizRef.path
            val biz = BusinessRecord(
                ownerId = uid,
                name = name.trim(),
                category = category.name,
                branchCount = 1L,
                subscriptionTier = tier.name,
                approvalStatus = if (actorRole == AccountRole.PLATFORM_ADMIN || actorRole == AccountRole.PLATFORM_SUPER_ADMIN) {
                    ApprovalStatus.APPROVED.name
                } else {
                    ApprovalStatus.PENDING.name
                },
                address = address.trim(),
                phone = phone.trim(),
                latitude = latitude,
                longitude = longitude,
                storefrontTheme = "FOREST_GOLD",
                storefrontHeadline = headline.ifBlank { "Serving Jimma with Excellence" },
                openingHours = "07:00 - 22:00",
                orderingEnabled = true,
                bookingEnabled = category == BusinessCategory.HOTEL || category == BusinessCategory.SERVICE
            )
            bizRef.set(biz.toCreateMap()).await()

            // Create main branch
            val branchRef = userRoot(uid).collection("branches").document()
            val branch = BranchRecord(
                ownerId = uid,
                businessId = bizRef.id,
                name = "${name.trim()} — Main Branch",
                address = address.trim(),
                latitude = latitude,
                longitude = longitude,
                active = true
            )
            branchRef.set(branch.toCreateMap()).await()

            appendAuditLog(
                actorRole = actorRole.name,
                action = "BUSINESS_REGISTERED",
                targetType = "BUSINESS",
                targetId = bizRef.id,
                details = "Registered ${name.trim()} (${category.label}) on ${tier.label}"
            )
            Result.success(bizRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun addBranch(
        businessId: String,
        branchName: String,
        address: String,
        latitude: Double,
        longitude: Double,
        newBranchCount: Long,
        actorRole: AccountRole
    ): Result<Unit> {
        var path = "users/unknown/branches"
        return try {
            val uid = requireUserId()
            require(businessId.isNotBlank()) { "Select a business first" }
            require(branchName.trim().length >= 2) { "Branch name required" }

            val branchRef = userRoot(uid).collection("branches").document()
            path = branchRef.path
            val branch = BranchRecord(
                ownerId = uid,
                businessId = businessId,
                name = branchName.trim(),
                address = address.trim().ifBlank { "Jimma, Ethiopia" },
                latitude = latitude,
                longitude = longitude,
                active = true
            )
            branchRef.set(branch.toCreateMap()).await()
            userRoot(uid).collection("businesses").document(businessId).update(
                mapOf(
                    "branchCount" to newBranchCount,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "BRANCH_ADDED",
                targetType = "BRANCH",
                targetId = branchRef.id,
                details = "Added branch ${branchName.trim()}"
            )
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateBusinessStorefrontAndTier(
        businessId: String,
        tier: SubscriptionTier? = null,
        theme: String? = null,
        headline: String? = null,
        openingHours: String? = null,
        orderingEnabled: Boolean? = null,
        bookingEnabled: Boolean? = null,
        actorRole: AccountRole
    ): Result<Unit> {
        var path = "users/unknown/businesses/$businessId"
        return try {
            val uid = requireUserId()
            require(businessId.isNotBlank()) { "Business ID required" }
            val docRef = userRoot(uid).collection("businesses").document(businessId)
            path = docRef.path
            val updates = mutableMapOf<String, Any>("updatedAt" to FieldValue.serverTimestamp())
            if (tier != null) updates["subscriptionTier"] = tier.name
            if (theme != null) updates["storefrontTheme"] = theme.take(60)
            if (headline != null) updates["storefrontHeadline"] = headline.take(200)
            if (openingHours != null) updates["openingHours"] = openingHours.take(120)
            if (orderingEnabled != null) updates["orderingEnabled"] = orderingEnabled
            if (bookingEnabled != null) updates["bookingEnabled"] = bookingEnabled
            docRef.update(updates).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "BUSINESS_CONFIG_UPDATED",
                targetType = "BUSINESS",
                targetId = businessId,
                details = "Updated business storefront/subscription"
            )
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun addCatalogItem(
        business: BusinessRecord,
        itemType: ItemType,
        categoryName: String,
        name: String,
        description: String,
        priceEtb: Double,
        sku: String,
        stockQty: Long,
        lowStockThreshold: Long,
        variantsText: String,
        addonsText: String,
        publishToMarketplace: Boolean,
        actorRole: AccountRole
    ): Result<String> {
        var path = "users/unknown/catalog_items"
        return try {
            val uid = requireUserId()
            require(name.trim().length >= 2) { "Item name must be at least 2 characters" }
            require(priceEtb >= 0.0) { "Price cannot be negative" }
            require(sku.trim().isNotBlank()) { "SKU is required" }

            val itemRef = userRoot(uid).collection("catalog_items").document()
            path = itemRef.path
            val record = CatalogItemRecord(
                ownerId = uid,
                businessId = business.id,
                itemType = itemType.name,
                categoryName = categoryName.trim().ifBlank { business.categoryEnum.label },
                name = name.trim(),
                description = description.trim().ifBlank { null },
                priceEtb = priceEtb,
                sku = sku.trim().uppercase(),
                stockQty = stockQty.coerceAtLeast(0L),
                lowStockThreshold = lowStockThreshold.coerceAtLeast(0L),
                variantsText = variantsText.trim().ifBlank { null },
                addonsText = addonsText.trim().ifBlank { null },
                available = true,
                approved = true
            )
            itemRef.set(record.toCreateMap()).await()

            if (publishToMarketplace) {
                val listingRef = db.collection("public_marketplace").document(itemRef.id)
                val listing = PublicMarketplaceListing(
                    ownerId = uid,
                    businessId = business.id,
                    businessName = business.name,
                    category = business.category,
                    itemType = itemType.name,
                    title = name.trim(),
                    description = description.trim().ifBlank { null },
                    priceEtb = priceEtb,
                    latitude = business.latitude,
                    longitude = business.longitude,
                    city = "Jimma",
                    available = true
                )
                listingRef.set(listing.toCreateMap()).await()
            }

            appendAuditLog(
                actorRole = actorRole.name,
                action = "CATALOG_ITEM_CREATED",
                targetType = "CATALOG_ITEM",
                targetId = itemRef.id,
                details = "Added ${name.trim()} ($priceEtb ETB, SKU ${sku.trim()})"
            )
            Result.success(itemRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun restockCatalogItem(itemId: String, newStockQty: Long, available: Boolean): Result<Unit> {
        var path = "users/unknown/catalog_items/$itemId"
        return try {
            val uid = requireUserId()
            val docRef = userRoot(uid).collection("catalog_items").document(itemId)
            path = docRef.path
            docRef.update(
                mapOf(
                    "stockQty" to newStockQty.coerceAtLeast(0L),
                    "available" to available,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun createOrderOrBooking(
        businessId: String,
        orderType: OrderType,
        customerName: String,
        tableOrRoomRef: String?,
        itemsSummary: String,
        totalEtb: Double,
        paymentMethod: PaymentMethod,
        txReference: String?,
        actorRole: AccountRole
    ): Result<String> {
        var path = "users/unknown/orders"
        return try {
            val uid = requireUserId()
            require(businessId.isNotBlank()) { "Business ID required" }
            require(customerName.trim().isNotBlank()) { "Customer name required" }
            require(itemsSummary.trim().isNotBlank()) { "Order items summary required" }
            require(totalEtb >= 0.0) { "Total cannot be negative" }

            // Idempotency key using sanitized reference if provided
            val docRef = userRoot(uid).collection("orders").document()
            path = docRef.path
            val paymentStatus = when {
                paymentMethod == PaymentMethod.CASH -> PaymentStatus.UNPAID
                !txReference.isNullOrBlank() -> PaymentStatus.PENDING_VERIFICATION
                else -> PaymentStatus.UNPAID
            }
            val order = OrderRecord(
                ownerId = uid,
                businessId = businessId,
                orderType = orderType.name,
                customerName = customerName.trim(),
                tableOrRoomRef = tableOrRoomRef?.trim()?.ifBlank { null },
                itemsSummary = itemsSummary.trim(),
                totalEtb = totalEtb,
                status = OrderStatus.PENDING.name,
                paymentMethod = paymentMethod.name,
                paymentStatus = paymentStatus.name,
                txReference = txReference?.trim()?.ifBlank { null }
            )
            docRef.set(order.toCreateMap()).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "ORDER_CREATED",
                targetType = "ORDER",
                targetId = docRef.id,
                details = "${orderType.name} order for ${customerName.trim()} ($totalEtb ETB via ${paymentMethod.name})"
            )
            Result.success(docRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateOrderProgress(
        orderId: String,
        status: OrderStatus,
        paymentStatus: PaymentStatus? = null,
        txReference: String? = null,
        deliveryAgentName: String? = null,
        actorRole: AccountRole
    ): Result<Unit> {
        var path = "users/unknown/orders/$orderId"
        return try {
            val uid = requireUserId()
            val docRef = userRoot(uid).collection("orders").document(orderId)
            path = docRef.path
            val updates = mutableMapOf<String, Any>(
                "status" to status.name,
                "updatedAt" to FieldValue.serverTimestamp()
            )
            if (paymentStatus != null) {
                val isAdmin = actorRole == AccountRole.PLATFORM_ADMIN || actorRole == AccountRole.PLATFORM_SUPER_ADMIN
                val isPrivilegedStatus = paymentStatus == PaymentStatus.RECORDED || paymentStatus == PaymentStatus.REFUNDED
                require(isAdmin || !isPrivilegedStatus) {
                    "Only server payment webhooks or Platform Admin can set paymentStatus to ${paymentStatus.name}."
                }
                updates["paymentStatus"] = paymentStatus.name
            }
            if (!txReference.isNullOrBlank()) updates["txReference"] = txReference.trim().take(120)
            if (!deliveryAgentName.isNullOrBlank()) updates["deliveryAgentName"] = deliveryAgentName.trim().take(100)
            docRef.update(updates).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "ORDER_STATUS_UPDATED",
                targetType = "ORDER",
                targetId = orderId,
                details = "Order transitioned to ${status.name}"
            )
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun createQrCode(
        businessId: String,
        targetType: QrTargetType,
        label: String,
        actorRole: AccountRole
    ): Result<String> {
        var path = "users/unknown/qr_codes"
        return try {
            val uid = requireUserId()
            require(businessId.isNotBlank()) { "Business required" }
            require(label.trim().isNotBlank()) { "QR label required" }
            val qrRef = userRoot(uid).collection("qr_codes").document()
            path = qrRef.path
            val safeUri = "amal://scan/${businessId.take(24)}/${targetType.name.lowercase()}/${qrRef.id}"
            val record = QrCodeRecord(
                ownerId = uid,
                businessId = businessId,
                targetType = targetType.name,
                label = label.trim(),
                destinationUri = safeUri,
                scanCount = 0L,
                active = true
            )
            qrRef.set(record.toCreateMap()).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "QR_CODE_GENERATED",
                targetType = "QR_CODE",
                targetId = qrRef.id,
                details = "Created ${targetType.label} QR: ${label.trim()}"
            )
            Result.success(qrRef.id)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun recordQrScan(qrId: String): Result<Unit> {
        var path = "users/unknown/qr_codes/$qrId"
        return try {
            val uid = requireUserId()
            val docRef = userRoot(uid).collection("qr_codes").document(qrId)
            path = docRef.path
            docRef.update(
                mapOf(
                    "scanCount" to FieldValue.increment(1L),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun createCampaign(
        businessId: String,
        title: String,
        promoCode: String,
        discountPercent: Long,
        loyaltyPointsBonus: Long,
        channel: CampaignChannel,
        actorRole: AccountRole
    ): Result<Unit> {
        var path = "users/unknown/marketing_campaigns"
        return try {
            val uid = requireUserId()
            require(title.trim().length >= 2) { "Campaign title required" }
            require(promoCode.trim().length >= 2) { "Promo code required" }
            val ref = userRoot(uid).collection("marketing_campaigns").document()
            path = ref.path
            val campaign = MarketingCampaignRecord(
                ownerId = uid,
                businessId = businessId,
                title = title.trim(),
                promoCode = promoCode.trim().uppercase(),
                discountPercent = discountPercent.coerceIn(0L, 100L),
                loyaltyPointsBonus = loyaltyPointsBonus.coerceAtLeast(0L),
                channel = channel.name,
                status = CampaignStatus.ACTIVE.name,
                redemptionsCount = 0L
            )
            ref.set(campaign.toCreateMap()).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "CAMPAIGN_CREATED",
                targetType = "CAMPAIGN",
                targetId = ref.id,
                details = "Launched ${title.trim()} (${promoCode.trim().uppercase()})"
            )
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun addEmployee(
        businessId: String,
        fullName: String,
        role: AccountRole,
        phone: String,
        actorRole: AccountRole
    ): Result<Unit> {
        var path = "users/unknown/employees"
        return try {
            val uid = requireUserId()
            require(fullName.trim().length >= 2) { "Employee name required" }
            require(phone.trim().length >= 4) { "Phone required" }
            val safeRole = if (role == AccountRole.PLATFORM_ADMIN || role == AccountRole.PLATFORM_SUPER_ADMIN) {
                AccountRole.EMPLOYEE
            } else {
                role
            }
            val ref = userRoot(uid).collection("employees").document()
            path = ref.path
            val emp = EmployeeRecord(
                ownerId = uid,
                businessId = businessId,
                fullName = fullName.trim(),
                role = safeRole.name,
                phone = phone.trim(),
                shiftStatus = ShiftStatus.ON_SHIFT.name
            )
            ref.set(emp.toCreateMap()).await()
            appendAuditLog(
                actorRole = actorRole.name,
                action = "EMPLOYEE_ADDED",
                targetType = "EMPLOYEE",
                targetId = ref.id,
                details = "Added ${fullName.trim()} as ${safeRole.title}"
            )
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun toggleEmployeeShift(employeeId: String, nextShift: ShiftStatus): Result<Unit> {
        var path = "users/unknown/employees/$employeeId"
        return try {
            val uid = requireUserId()
            val ref = userRoot(uid).collection("employees").document(employeeId)
            path = ref.path
            ref.update(
                mapOf(
                    "shiftStatus" to nextShift.name,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun createSupportTicket(
        businessId: String,
        subject: String,
        message: String,
        priority: TicketPriority
    ): Result<Unit> {
        var path = "users/unknown/support_tickets"
        return try {
            val uid = requireUserId()
            require(subject.trim().length >= 2) { "Subject required" }
            require(message.trim().length >= 2) { "Message required" }
            val ref = userRoot(uid).collection("support_tickets").document()
            path = ref.path
            val ticket = SupportTicketRecord(
                ownerId = uid,
                businessId = businessId,
                subject = subject.trim(),
                message = message.trim(),
                priority = priority.name,
                status = TicketStatus.OPEN.name
            )
            ref.set(ticket.toCreateMap()).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateTicketStatus(ticketId: String, status: TicketStatus): Result<Unit> {
        var path = "users/unknown/support_tickets/$ticketId"
        return try {
            val uid = requireUserId()
            val ref = userRoot(uid).collection("support_tickets").document(ticketId)
            path = ref.path
            ref.update(
                mapOf(
                    "status" to status.name,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun initializeJimmaStarterEcosystem(actorRole: AccountRole): Result<Unit> {
        var path = "users/unknown/businesses"
        return try {
            val uid = requireUserId()
            path = "users/$uid/businesses"
            val existing = userRoot(uid).collection("businesses").limit(1).get().await()
            if (!existing.isEmpty) return Result.success(Unit)

            val initialApproval = if (actorRole == AccountRole.PLATFORM_ADMIN || actorRole == AccountRole.PLATFORM_SUPER_ADMIN) {
                ApprovalStatus.APPROVED.name
            } else {
                ApprovalStatus.PENDING.name
            }

            // 1. Jimma Heritage Hotel & Spa
            val hotelRef = userRoot(uid).collection("businesses").document()
            hotelRef.set(
                BusinessRecord(
                    ownerId = uid,
                    name = "Aba Jifar Heritage Hotel",
                    category = BusinessCategory.HOTEL.name,
                    branchCount = 1L,
                    subscriptionTier = SubscriptionTier.PREMIUM_PLUS.name,
                    approvalStatus = initialApproval,
                    address = "Jiren Palace Rd, Jimma",
                    phone = "+251471112233",
                    latitude = 7.6845,
                    longitude = 36.8421,
                    storefrontTheme = "FOREST_GOLD",
                    storefrontHeadline = "Royal Jimma Hospitality & Executive Suites",
                    openingHours = "24/7 Reception",
                    orderingEnabled = true,
                    bookingEnabled = true
                ).toCreateMap()
            ).await()

            // 2. Kaffa Origin Coffee & Roastery
            val cafeRef = userRoot(uid).collection("businesses").document()
            cafeRef.set(
                BusinessRecord(
                    ownerId = uid,
                    name = "Kaffa Origin Coffee House",
                    category = BusinessCategory.CAFE.name,
                    branchCount = 2L,
                    subscriptionTier = SubscriptionTier.PREMIUM.name,
                    approvalStatus = initialApproval,
                    address = "Awetu River Promenade, Jimma",
                    phone = "+251917445566",
                    latitude = 7.6739,
                    longitude = 36.8344,
                    storefrontTheme = "PINE_MINT",
                    storefrontHeadline = "Single-Origin Jimma Bunna, Pastry & Artisan Roasts",
                    openingHours = "06:30 - 21:30",
                    orderingEnabled = true,
                    bookingEnabled = false
                ).toCreateMap()
            ).await()

            // 3. Gibe Fresh Juice & Bakery
            val bakeryRef = userRoot(uid).collection("businesses").document()
            bakeryRef.set(
                BusinessRecord(
                    ownerId = uid,
                    name = "Gibe Bakery & Tropical Juice",
                    category = BusinessCategory.BAKERY.name,
                    branchCount = 1L,
                    subscriptionTier = SubscriptionTier.STANDARD.name,
                    approvalStatus = initialApproval,
                    address = "Jimma University Main Gate, Kochi",
                    phone = "+251923887766",
                    latitude = 7.6812,
                    longitude = 36.8518,
                    storefrontTheme = "EMERALD_GOLD",
                    storefrontHeadline = "Warm Sourdough, Croissants & Cold-Pressed Avocado Spris",
                    openingHours = "07:00 - 20:30",
                    orderingEnabled = true,
                    bookingEnabled = false
                ).toCreateMap()
            ).await()

            // Branches
            listOf(
                BranchRecord(ownerId = uid, businessId = hotelRef.id, name = "Jiren Palace Flagship", address = "Jiren Rd, Jimma", latitude = 7.6845, longitude = 36.8421),
                BranchRecord(ownerId = uid, businessId = cafeRef.id, name = "Awetu Central Café", address = "Awetu Park, Jimma", latitude = 7.6739, longitude = 36.8344),
                BranchRecord(ownerId = uid, businessId = cafeRef.id, name = "Merkato Espresso Bar", address = "Merkato Square, Jimma", latitude = 7.6691, longitude = 36.8282),
                BranchRecord(ownerId = uid, businessId = bakeryRef.id, name = "Kochi University Gate", address = "Kochi, Jimma", latitude = 7.6812, longitude = 36.8518)
            ).forEach { branch ->
                userRoot(uid).collection("branches").document().set(branch.toCreateMap()).await()
            }

            // Catalog Items + Public Marketplace
            val seedItems = listOf(
                Triple(hotelRef, ItemType.ROOM, CatalogItemRecord(
                    ownerId = uid, businessId = hotelRef.id, itemType = ItemType.ROOM.name,
                    categoryName = "Executive Suite", name = "Aba Jifar King Suite",
                    description = "Garden balcony, breakfast included, high-speed fiber Wi-Fi",
                    priceEtb = 4200.0, sku = "AJH-RM-101", stockQty = 6L, lowStockThreshold = 2L,
                    variantsText = "King Bed | Twin Deluxe", addonsText = "Airport Shuttle, Spa Access"
                )),
                Triple(cafeRef, ItemType.PRODUCT, CatalogItemRecord(
                    ownerId = uid, businessId = cafeRef.id, itemType = ItemType.PRODUCT.name,
                    categoryName = "Specialty Coffee", name = "Jimma Limmu Pour-Over & Macchiato",
                    description = "Freshly roasted washed Limmu beans prepared table-side",
                    priceEtb = 145.0, sku = "KFC-BV-001", stockQty = 85L, lowStockThreshold = 15L,
                    variantsText = "Single | Double | Carafe", addonsText = "Honey, Oat Milk"
                )),
                Triple(cafeRef, ItemType.PRODUCT, CatalogItemRecord(
                    ownerId = uid, businessId = cafeRef.id, itemType = ItemType.PRODUCT.name,
                    categoryName = "Retail Beans", name = "Wild Kaffa Forest Beans (500g)",
                    description = "Traceable highland Arabica whole beans from Jimma zone",
                    priceEtb = 890.0, sku = "KFC-RT-500", stockQty = 4L, lowStockThreshold = 10L,
                    variantsText = "Whole Bean | Espresso Grind", addonsText = "Gift Tin"
                )),
                Triple(bakeryRef, ItemType.PRODUCT, CatalogItemRecord(
                    ownerId = uid, businessId = bakeryRef.id, itemType = ItemType.PRODUCT.name,
                    categoryName = "Juice & Pastry", name = "Jimma Tropical Spris + Honey Croissant",
                    description = "Layered mango-avocado-papaya juice paired with warm pastry",
                    priceEtb = 260.0, sku = "GBK-CM-012", stockQty = 28L, lowStockThreshold = 8L,
                    variantsText = "Regular | Large", addonsText = "Extra Chia, Cardamom Glaze"
                )),
                Triple(hotelRef, ItemType.SERVICE, CatalogItemRecord(
                    ownerId = uid, businessId = hotelRef.id, itemType = ItemType.SERVICE.name,
                    categoryName = "Conference & Events", name = "Gibe Hall Half-Day Business Package",
                    description = "30-seat conference suite with projector and coffee break",
                    priceEtb = 6500.0, sku = "AJH-SV-201", stockQty = 3L, lowStockThreshold = 1L,
                    variantsText = "Half-Day | Full-Day", addonsText = "Buffet Lunch"
                ))
            )

            seedItems.forEach { (biz, itemType, item) ->
                val itemRef = userRoot(uid).collection("catalog_items").document()
                itemRef.set(item.toCreateMap()).await()
                val listing = PublicMarketplaceListing(
                    ownerId = uid,
                    businessId = biz.id,
                    businessName = when (biz.id) {
                        hotelRef.id -> "Aba Jifar Heritage Hotel"
                        cafeRef.id -> "Kaffa Origin Coffee House"
                        else -> "Gibe Bakery & Tropical Juice"
                    },
                    category = when (biz.id) {
                        hotelRef.id -> BusinessCategory.HOTEL.name
                        cafeRef.id -> BusinessCategory.CAFE.name
                        else -> BusinessCategory.BAKERY.name
                    },
                    itemType = itemType.name,
                    title = item.name,
                    description = item.description,
                    priceEtb = item.priceEtb,
                    latitude = if (biz.id == hotelRef.id) 7.6845 else if (biz.id == cafeRef.id) 7.6739 else 7.6812,
                    longitude = if (biz.id == hotelRef.id) 36.8421 else if (biz.id == cafeRef.id) 36.8344 else 36.8518,
                    city = "Jimma",
                    available = true
                )
                db.collection("public_marketplace").document(itemRef.id).set(listing.toCreateMap()).await()
            }

            // Orders
            listOf(
                OrderRecord(
                    ownerId = uid, businessId = cafeRef.id, orderType = OrderType.RESTAURANT.name,
                    customerName = "Bontu Tadesse", tableOrRoomRef = "Table 04",
                    itemsSummary = "2x Jimma Limmu Pour-Over, 1x Honey Croissant", totalEtb = 435.0,
                    status = OrderStatus.PREPARING.name, paymentMethod = PaymentMethod.TELEBIRR.name,
                    paymentStatus = PaymentStatus.PENDING_VERIFICATION.name, txReference = "TB-JIM-88421"
                ),
                OrderRecord(
                    ownerId = uid, businessId = hotelRef.id, orderType = OrderType.HOTEL.name,
                    customerName = "Dawit Mekonnen", tableOrRoomRef = "Room 101",
                    itemsSummary = "2 Nights Aba Jifar King Suite + Airport Shuttle", totalEtb = 8400.0,
                    status = OrderStatus.CONFIRMED.name, paymentMethod = PaymentMethod.CBE_BIRR.name,
                    paymentStatus = PaymentStatus.RECORDED.name, txReference = "CBE-441029"
                ),
                OrderRecord(
                    ownerId = uid, businessId = bakeryRef.id, orderType = OrderType.MARKETPLACE.name,
                    customerName = "Sena Abera", tableOrRoomRef = "Kochi Campus Delivery",
                    itemsSummary = "3x Jimma Tropical Spris + Honey Croissant", totalEtb = 780.0,
                    status = OrderStatus.OUT_FOR_DELIVERY.name, paymentMethod = PaymentMethod.CASH.name,
                    paymentStatus = PaymentStatus.UNPAID.name, deliveryAgentName = "Girma F."
                )
            ).forEach { order ->
                userRoot(uid).collection("orders").document().set(order.toCreateMap()).await()
            }

            // QR Codes
            listOf(
                QrCodeRecord(ownerId = uid, businessId = cafeRef.id, targetType = QrTargetType.TABLE.name, label = "Awetu Patio Table 04", destinationUri = "amal://scan/${cafeRef.id}/table/04", scanCount = 42L, active = true),
                QrCodeRecord(ownerId = uid, businessId = hotelRef.id, targetType = QrTargetType.ROOM.name, label = "King Suite 101 Room Service", destinationUri = "amal://scan/${hotelRef.id}/room/101", scanCount = 19L, active = true),
                QrCodeRecord(ownerId = uid, businessId = bakeryRef.id, targetType = QrTargetType.STOREFRONT.name, label = "Gibe Storefront Express", destinationUri = "amal://scan/${bakeryRef.id}/storefront", scanCount = 67L, active = true)
            ).forEach { qr ->
                userRoot(uid).collection("qr_codes").document().set(qr.toCreateMap()).await()
            }

            // Campaigns & Employees
            userRoot(uid).collection("marketing_campaigns").document().set(
                MarketingCampaignRecord(
                    ownerId = uid, businessId = cafeRef.id, title = "Jimma Bunna Morning Loyalty",
                    promoCode = "JIMMA15", discountPercent = 15L, loyaltyPointsBonus = 50L,
                    channel = CampaignChannel.WHATSAPP.name, status = CampaignStatus.ACTIVE.name, redemptionsCount = 24L
                ).toCreateMap()
            ).await()

            listOf(
                EmployeeRecord(ownerId = uid, businessId = cafeRef.id, fullName = "HannaTesfaye", role = AccountRole.CASHIER.name, phone = "+251911223344", shiftStatus = ShiftStatus.ON_SHIFT.name),
                EmployeeRecord(ownerId = uid, businessId = cafeRef.id, fullName = "Tola Gemechu", role = AccountRole.KITCHEN_STAFF.name, phone = "+251912334455", shiftStatus = ShiftStatus.ON_SHIFT.name),
                EmployeeRecord(ownerId = uid, businessId = bakeryRef.id, fullName = "Girma Fikadu", role = AccountRole.DELIVERY_AGENT.name, phone = "+251913445566", shiftStatus = ShiftStatus.ON_SHIFT.name),
                EmployeeRecord(ownerId = uid, businessId = hotelRef.id, fullName = "Meron Kebede", role = AccountRole.RECEPTIONIST.name, phone = "+251914556677", shiftStatus = ShiftStatus.ON_SHIFT.name)
            ).forEach { emp ->
                userRoot(uid).collection("employees").document().set(emp.toCreateMap()).await()
            }

            userRoot(uid).update(
                mapOf(
                    "activeBusinessId" to cafeRef.id,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()

            appendAuditLog(
                actorRole = actorRole.name,
                action = "JIMMA_WORKSPACE_INITIALIZED",
                targetType = "TENANT",
                targetId = uid,
                details = "Provisioned 3 Jimma starter businesses, branches, catalog, QR codes, and staff"
            )
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    private suspend fun appendAuditLog(
        actorRole: String,
        action: String,
        targetType: String,
        targetId: String,
        details: String
    ) {
        val uid = auth.currentUser?.uid ?: return
        val log = AuditLogRecord(
            ownerId = uid,
            actorUid = uid,
            actorRole = actorRole,
            action = action,
            targetType = targetType,
            targetId = targetId,
            details = details
        )
        userRoot(uid).collection("audit_logs").document().set(log.toCreateMap()).await()
    }
}
