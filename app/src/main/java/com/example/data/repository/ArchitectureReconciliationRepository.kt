package com.example.data.repository

import com.example.BuildConfig
import com.example.core.network.AmalAuthTokenProvider
import com.example.core.network.AmalCentralBackendApi
import com.example.core.network.AmalCentralBackendClient
import com.example.core.network.BackendProbeResult
import com.example.core.network.BackendSessionRequest
import com.example.core.network.CanonicalBranchDto
import com.example.core.network.CanonicalBusinessDto
import com.example.core.network.CanonicalCatalogItemDto
import com.example.core.network.CanonicalOrderDto
import com.example.core.network.CanonicalReconcilePayload
import com.example.core.network.DataAuthorityMode
import com.example.core.network.FirebaseAuthTokenProvider
import com.example.data.local.AmalRelationalDao
import com.example.data.local.LocalSyncOutboxEntity
import com.example.data.model.BranchRecord
import com.example.data.model.BusinessRecord
import com.example.data.model.CatalogItemRecord
import com.example.data.model.OrderRecord
import com.example.data.model.UserProfile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import java.util.UUID

data class OutboxSyncSummary(
    val pendingCount: Int = 0,
    val syncedCount: Int = 0,
    val conflictCount: Int = 0,
    val failedCount: Int = 0,
    val lastSyncMessage: String? = null
) {
    val totalTracked: Int get() = pendingCount + syncedCount + conflictCount + failedCount
}

data class OutboxSyncResult(
    val syncedCount: Int,
    val conflictCount: Int,
    val failedCount: Int,
    val message: String
)

data class ReconciliationAuditReport(
    val authorityMode: DataAuthorityMode,
    val configuredBaseUrl: String,
    val totalRecordsAudited: Int,
    val orphanedReferences: List<String>,
    val duplicateSkuCollisions: List<String>,
    val activeBlockers: List<String>,
    val canonicalJsonPreview: String,
    val probeResult: BackendProbeResult,
    val outboxSummary: OutboxSyncSummary = OutboxSyncSummary(),
    val lastAuditedEpochMs: Long = System.currentTimeMillis()
) {
    val isIntegrityClean: Boolean
        get() = orphanedReferences.isEmpty() && duplicateSkuCollisions.isEmpty()
}

class ArchitectureReconciliationRepository(
    private val tokenProvider: AmalAuthTokenProvider = FirebaseAuthTokenProvider(),
    private val apiBaseUrl: String = BuildConfig.AMAL_API_BASE_URL,
    private val localDao: AmalRelationalDao? = null
) {

    fun observeOutboxSummary(ownerUid: String): Flow<OutboxSyncSummary> {
        val dao = localDao ?: return flowOf(OutboxSyncSummary())
        return dao.observeOutbox(ownerUid).map { rows ->
            OutboxSyncSummary(
                pendingCount = rows.count { it.syncStatus == "PENDING" },
                syncedCount = rows.count { it.syncStatus == "SYNCED" },
                conflictCount = rows.count { it.syncStatus == "CONFLICT" },
                failedCount = rows.count { it.syncStatus == "FAILED" },
                lastSyncMessage = rows.firstOrNull { !it.lastError.isNullOrBlank() }?.lastError
            )
        }
    }

    suspend fun enqueueOfflineMutation(
        ownerUid: String,
        tenantId: String?,
        entityType: String,
        entityId: String,
        operation: String,
        payloadMap: Map<String, Any?>,
        clientVersion: Int = 1
    ) {
        val dao = localDao ?: return
        val key = idempotencyKey(ownerUid, "${entityType.lowercase()}_${operation.lowercase()}", entityId)
        val json = runCatching {
            AmalCentralBackendClient.moshi.adapter(Map::class.java).toJson(payloadMap)
        }.getOrDefault("{}")
        val entry = LocalSyncOutboxEntity(
            id = UUID.randomUUID().toString(),
            ownerId = ownerUid,
            tenantId = tenantId,
            entityType = entityType,
            entityId = entityId,
            operation = operation,
            payloadJson = json,
            idempotencyKey = key,
            clientVersion = clientVersion,
            syncStatus = "PENDING",
            retryCount = 0
        )
        dao.enqueueOutbox(entry)
    }

    fun buildCanonicalPayload(
        ownerUid: String,
        profile: UserProfile?,
        businesses: List<BusinessRecord>,
        branches: List<BranchRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>
    ): CanonicalReconcilePayload {
        return CanonicalReconcilePayload(
            ownerFirebaseUid = ownerUid,
            ownerEmailVerifiedHint = !profile?.email.isNullOrBlank(),
            businesses = businesses.map { biz ->
                CanonicalBusinessDto(
                    id = biz.id,
                    idempotencyKey = idempotencyKey(ownerUid, "business", biz.id),
                    ownerUid = ownerUid,
                    name = biz.name,
                    category = biz.category,
                    branchCount = biz.branchCount,
                    subscriptionTier = biz.subscriptionTier,
                    approvalStatus = biz.approvalStatus,
                    address = biz.address,
                    phone = biz.phone,
                    latitude = biz.latitude,
                    longitude = biz.longitude
                )
            },
            branches = branches.map { br ->
                CanonicalBranchDto(
                    id = br.id,
                    idempotencyKey = idempotencyKey(ownerUid, "branch", br.id),
                    businessId = br.businessId,
                    name = br.name,
                    address = br.address,
                    latitude = br.latitude,
                    longitude = br.longitude,
                    active = br.active
                )
            },
            catalogItems = catalog.map { item ->
                CanonicalCatalogItemDto(
                    id = item.id,
                    idempotencyKey = idempotencyKey(ownerUid, "catalog", item.id),
                    businessId = item.businessId,
                    itemType = item.itemType,
                    categoryName = item.categoryName,
                    name = item.name,
                    priceEtb = item.priceEtb,
                    sku = item.sku,
                    stockQty = item.stockQty,
                    available = item.available
                )
            },
            orders = orders.map { ord ->
                CanonicalOrderDto(
                    id = ord.id,
                    idempotencyKey = idempotencyKey(ownerUid, "order", ord.id),
                    businessId = ord.businessId,
                    orderType = ord.orderType,
                    customerName = ord.customerName,
                    itemsSummary = ord.itemsSummary,
                    totalEtb = ord.totalEtb,
                    status = ord.status,
                    paymentMethod = ord.paymentMethod,
                    paymentStatus = ord.paymentStatus,
                    txReference = ord.txReference
                )
            }
        )
    }

    fun auditAndBuildManifest(
        ownerUid: String,
        profile: UserProfile?,
        businesses: List<BusinessRecord>,
        branches: List<BranchRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>,
        probeResult: BackendProbeResult = BackendProbeResult.NotConfigured,
        outboxSummary: OutboxSyncSummary = OutboxSyncSummary()
    ): ReconciliationAuditReport {
        val validBusinessIds = businesses.map { it.id }.filter { it.isNotBlank() }.toSet()

        val orphaned = mutableListOf<String>()
        branches.filter { it.businessId !in validBusinessIds }.forEach {
            orphaned.add("Branch '${it.name}' references missing businessId '${it.businessId}'")
        }
        catalog.filter { it.businessId !in validBusinessIds }.forEach {
            orphaned.add("Catalog item '${it.name}' references missing businessId '${it.businessId}'")
        }
        orders.filter { it.businessId !in validBusinessIds }.forEach {
            orphaned.add("Order '${it.id}' references missing businessId '${it.businessId}'")
        }

        val skuCounts = catalog.groupBy { it.sku.trim().uppercase() }
        val skuCollisions = skuCounts.filter { (sku, list) -> sku.isNotBlank() && list.size > 1 }
            .map { (sku, list) -> "SKU '$sku' appears ${list.size} times (${list.joinToString { it.name }})" }

        val payload = buildCanonicalPayload(ownerUid, profile, businesses, branches, catalog, orders)
        val adapter = AmalCentralBackendClient.moshi.adapter(CanonicalReconcilePayload::class.java).indent("  ")
        val canonicalJson = adapter.toJson(payload)

        val blockers = mutableListOf<String>()
        if (apiBaseUrl.isBlank()) {
            blockers.add("AMAL Central Backend API URL is not configured (AMAL_API_BASE_URL is empty).")
        }
        if (probeResult is BackendProbeResult.Unreachable) {
            blockers.add("Central Backend probe failed: ${probeResult.reason}")
        } else if (probeResult is BackendProbeResult.InvalidBaseUrl) {
            blockers.add("Invalid Backend URL: ${probeResult.reason}")
        } else if (probeResult is BackendProbeResult.Connected && probeResult.session == null) {
            blockers.add("Central Backend reached, but Firebase JWT session verification did not complete.")
        }
        if (outboxSummary.conflictCount > 0) {
            blockers.add("${outboxSummary.conflictCount} outbox item(s) flagged CONFLICT by Central Backend.")
        }

        val backendVerified = probeResult is BackendProbeResult.Connected &&
            probeResult.health.status.equals("ok", ignoreCase = true) &&
            probeResult.health.database.equals("connected", ignoreCase = true) &&
            probeResult.session != null

        val authorityMode = if (backendVerified) {
            DataAuthorityMode.CENTRAL_BACKEND_AUTHORITATIVE
        } else {
            DataAuthorityMode.FIREBASE_TRANSITIONAL
        }

        return ReconciliationAuditReport(
            authorityMode = authorityMode,
            configuredBaseUrl = apiBaseUrl,
            totalRecordsAudited = businesses.size + branches.size + catalog.size + orders.size,
            orphanedReferences = orphaned,
            duplicateSkuCollisions = skuCollisions,
            activeBlockers = blockers,
            canonicalJsonPreview = canonicalJson,
            probeResult = probeResult,
            outboxSummary = outboxSummary
        )
    }

    suspend fun probeCentralBackend(
        ownerUid: String,
        profile: UserProfile?
    ): BackendProbeResult {
        if (apiBaseUrl.isBlank()) return BackendProbeResult.NotConfigured

        val apiResult = AmalCentralBackendClient.createApi(apiBaseUrl)
        val api = apiResult.getOrElse {
            return BackendProbeResult.InvalidBaseUrl(it.localizedMessage ?: "Invalid backend URL")
        }

        return probeWithApi(api, ownerUid, profile)
    }

    internal suspend fun probeWithApi(
        api: AmalCentralBackendApi,
        ownerUid: String,
        profile: UserProfile?
    ): BackendProbeResult {
        return try {
            val healthResp = api.getHealth()
            if (!healthResp.isSuccessful || healthResp.body() == null) {
                return BackendProbeResult.Unreachable("Health check HTTP ${healthResp.code()}")
            }
            val health = healthResp.body()!!

            val sessResp = AmalCentralBackendClient.executeAuthenticated(tokenProvider) { bearer ->
                if (profile != null) {
                    api.verifySession(
                        bearerAuth = bearer,
                        body = BackendSessionRequest(
                            firebaseUid = ownerUid,
                            email = profile.email,
                            displayName = profile.displayName,
                            requestedRole = profile.activeRole,
                            languageCode = profile.languageCode,
                            currencyCode = profile.currencyCode
                        )
                    )
                } else {
                    api.getSession(bearerAuth = bearer)
                }
            }
            val session = if (sessResp != null && sessResp.isSuccessful) sessResp.body() else null

            BackendProbeResult.Connected(health = health, session = session)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            BackendProbeResult.Unreachable(e.localizedMessage ?: "Network probe failed")
        }
    }

    suspend fun syncPendingOutbox(
        ownerUid: String,
        profile: UserProfile?,
        businesses: List<BusinessRecord>,
        branches: List<BranchRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>,
        tenantIdOverride: String? = null
    ): OutboxSyncResult {
        val dao = localDao ?: return OutboxSyncResult(0, 0, 0, "Local Room DAO unavailable.")
        if (apiBaseUrl.isBlank()) {
            return OutboxSyncResult(0, 0, 0, "AMAL_API_BASE_URL not configured; mutations stay queued safely in Room.")
        }
        val api = AmalCentralBackendClient.createApi(apiBaseUrl).getOrElse {
            return OutboxSyncResult(0, 0, 0, it.localizedMessage ?: "Invalid backend URL")
        }
        return syncPendingOutboxWithApi(api, dao, ownerUid, profile, businesses, branches, catalog, orders, tenantIdOverride)
    }

    internal suspend fun syncPendingOutboxWithApi(
        api: AmalCentralBackendApi,
        dao: AmalRelationalDao,
        ownerUid: String,
        profile: UserProfile?,
        businesses: List<BusinessRecord>,
        branches: List<BranchRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>,
        tenantIdOverride: String? = null
    ): OutboxSyncResult {
        val retryable = dao.getRetryableOutbox(ownerUid)
        if (retryable.isEmpty()) {
            return OutboxSyncResult(0, 0, 0, "Outbox is clean; no pending offline mutations.")
        }

        val sessionResp = AmalCentralBackendClient.executeAuthenticated(tokenProvider) { bearer ->
            api.getSession(bearer)
        } ?: return OutboxSyncResult(0, 0, retryable.size, "Google Sign-In token unavailable.")

        if (!sessionResp.isSuccessful || sessionResp.body() == null) {
            return OutboxSyncResult(0, 0, retryable.size, "Backend session rejected (${sessionResp.code()}).")
        }

        val targetTenantId = tenantIdOverride ?: sessionResp.body()!!.tenantIds.firstOrNull()
        if (targetTenantId.isNullOrBlank()) {
            return OutboxSyncResult(0, 0, retryable.size, "No server tenant provisioned yet for this account.")
        }

        val payload = buildCanonicalPayload(ownerUid, profile, businesses, branches, catalog, orders)
        val batchKey = idempotencyKey(ownerUid, "reconcile", retryable.last().idempotencyKey)

        return try {
            val response = AmalCentralBackendClient.executeAuthenticated(tokenProvider) { bearer ->
                api.pushReconciliationBatch(
                    bearerAuth = bearer,
                    idempotencyKey = batchKey,
                    tenantId = targetTenantId,
                    payload = payload
                )
            }

            val now = System.currentTimeMillis()
            if (response == null) {
                return OutboxSyncResult(0, 0, retryable.size, "Missing Firebase token during sync.")
            }

            if (response.isSuccessful && response.body() != null) {
                val body = response.body()!!
                val conflictIds = body.conflicts.map { it.entityId }.toSet()
                var synced = 0
                var conflicts = 0
                retryable.forEach { entry ->
                    if (entry.entityId in conflictIds) {
                        val conflictMsg = body.conflicts.firstOrNull { it.entityId == entry.entityId }?.reason ?: "Version conflict"
                        dao.updateOutboxStatus(entry.id, "CONFLICT", entry.retryCount + 1, conflictMsg, now)
                        conflicts++
                    } else {
                        dao.updateOutboxStatus(entry.id, "SYNCED", entry.retryCount, null, now)
                        synced++
                    }
                }
                OutboxSyncResult(synced, conflicts, 0, body.message.ifBlank { "Synced $synced items to Neon." })
            } else if (response.code() == 409) {
                retryable.forEach { entry ->
                    dao.updateOutboxStatus(entry.id, "CONFLICT", entry.retryCount + 1, "HTTP 409 Conflict from server", now)
                }
                OutboxSyncResult(0, retryable.size, 0, "Conflict detected (HTTP 409); manual reconciliation required.")
            } else {
                val err = "HTTP ${response.code()}"
                retryable.forEach { entry ->
                    dao.updateOutboxStatus(entry.id, "FAILED", entry.retryCount + 1, err, now)
                }
                OutboxSyncResult(0, 0, retryable.size, "Sync deferred ($err); queued for retry.")
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val now = System.currentTimeMillis()
            val msg = e.localizedMessage ?: "Network unavailable"
            retryable.forEach { entry ->
                dao.updateOutboxStatus(entry.id, "FAILED", entry.retryCount + 1, msg, now)
            }
            OutboxSyncResult(0, 0, retryable.size, "Offline: $msg. Queued safely for retry.")
        }
    }

    companion object {
        fun idempotencyKey(ownerUid: String, entityType: String, entityId: String): String {
            val safeId = entityId.ifBlank { "pending" }
            return "android:${ownerUid.take(24)}:$entityType:$safeId"
        }
    }
}
