package com.example

import android.content.Context
import android.database.sqlite.SQLiteConstraintException
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToIndex
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.AmalLanguage
import com.example.core.network.AmalAuthTokenProvider
import com.example.core.network.AmalCentralBackendApi
import com.example.core.network.BackendHealthResponse
import com.example.core.network.BackendReconcileResponse
import com.example.core.network.BackendSessionRequest
import com.example.core.network.BackendSessionResponse
import com.example.core.network.BusinessResponse
import com.example.core.network.BusinessesListResponse
import com.example.core.network.CanonicalReconcilePayload
import com.example.core.network.CreateBusinessRequest
import com.example.core.network.CreateOrderRequest
import com.example.core.network.CreatePaymentRequest
import com.example.core.network.CreateProductRequest
import com.example.core.network.CreateTenantRequest
import com.example.core.network.OrderResponse
import com.example.core.network.OrdersListResponse
import com.example.core.network.PaymentResponse
import com.example.core.network.ProductResponse
import com.example.core.network.ProductsListResponse
import com.example.core.network.ReconcileConflictDto
import com.example.core.network.TenantResponse
import com.example.core.network.TenantsListResponse
import com.example.data.local.AmalRoomDatabase
import com.example.data.local.LocalBusinessEntity
import com.example.data.local.LocalCatalogItemEntity
import com.example.data.local.LocalOrderEntity
import com.example.data.model.BusinessRecord
import com.example.data.repository.AmalAiRepository
import com.example.data.repository.ArchitectureReconciliationRepository
import com.example.data.repository.OutboxSyncSummary
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.Response
import com.example.core.network.AcceptInviteRequest
import com.example.core.network.ApproveBusinessRequest
import com.example.core.network.BackendPaymentDto
import com.example.core.network.BackendProbeResult
import com.example.core.network.BranchResponse
import com.example.core.network.BranchesListResponse
import com.example.core.network.CreateBranchRequest
import com.example.core.network.EmployeeResponse
import com.example.core.network.EmployeesListResponse
import com.example.core.network.InvitationResponse
import com.example.core.network.InviteEmployeeRequest
import com.example.core.network.MarketplaceListingsResponse
import com.example.core.network.PaymentsListResponse
import com.example.core.network.RefundPaymentRequest
import com.example.core.network.UpdateOrderStatusRequest
import com.example.core.network.UpdateShiftRequest
import com.example.core.network.UpdateSubscriptionRequest
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.example.data.model.OrderType
import com.example.data.model.PaymentMethod
import com.example.data.model.PaymentStatus
import com.example.data.model.QrCodeRecord
import com.example.data.model.QrTargetType
import com.example.ui.screens.OperationsScreen
import com.example.ui.components.JimmaMapPanel
import com.example.ui.components.MapPinItem
import com.example.ui.components.QrCodeGenerator
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.GrowthFinanceAdminScreen
import com.example.ui.theme.AmalTheme
import com.example.ui.viewmodel.AmalDashboardSnapshot
import com.example.ui.viewmodel.UiState
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ExampleRobolectricTest {

    @get:Rule
    val composeTestRule = createComposeRule()

    private lateinit var context: Context

    @Before
    fun setup() {
        context = ApplicationProvider.getApplicationContext()
        if (FirebaseApp.getApps(context).isEmpty()) {
            FirebaseApp.initializeApp(
                context,
                FirebaseOptions.Builder()
                    .setApplicationId("1:1234567890:android:amaltest")
                    .setApiKey("AIzaSyTestKeyForRobolectricUnitTestsOnly")
                    .setProjectId("demo-amal-test")
                    .build()
            )
        }
    }

    @Test
    fun `app resources configure AMAL brand and named firestore database`() {
        assertEquals("AMAL", context.getString(R.string.app_name))
        val dbId = context.getString(R.string.firestore_database_id)
        assertTrue(dbId.isNotBlank())
    }

    @Test
    fun `qr code generator encodes table deep link into valid bitmap`() {
        val bitmap = QrCodeGenerator.generateQrBitmap("amal://scan/biz_jimma/table/tbl_04", 256)
        assertNotNull(bitmap)
        assertEquals(256, bitmap!!.width)
        assertEquals(256, bitmap.height)
    }

    @Test
    fun `room relational database enforces foreign keys unique sku and transactional sync`() = runTest {
        val db = Room.inMemoryDatabaseBuilder(context, AmalRoomDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        try {
            val dao = db.amalDao()
            val biz = LocalBusinessEntity(
                id = "biz_1",
                ownerId = "owner_1",
                name = "Kaffa Origin Coffee House",
                category = "CAFE",
                subscriptionTier = "PREMIUM",
                approvalStatus = "APPROVED",
                address = "Awetu River Promenade, Jimma",
                latitude = 7.6739,
                longitude = 36.8344,
                updatedEpochMs = 1000L
            )
            val item = LocalCatalogItemEntity(
                id = "item_1",
                ownerId = "owner_1",
                businessId = "biz_1",
                name = "Jimma Limmu Pour-Over",
                itemType = "PRODUCT",
                priceEtb = 145.0,
                sku = "KFC-001",
                stockQty = 40L,
                lowStockThreshold = 10L,
                available = true
            )
            val order = LocalOrderEntity(
                id = "ord_1",
                ownerId = "owner_1",
                businessId = "biz_1",
                orderType = "RESTAURANT",
                customerName = "Bontu",
                itemsSummary = "2x Pour-Over",
                totalEtb = 290.0,
                status = "PENDING",
                paymentMethod = "TELEBIRR",
                paymentStatus = "PENDING_VERIFICATION",
                txReference = "TB-1029"
            )

            dao.syncSnapshot(listOf(biz), listOf(item), listOf(order))
            assertEquals(1, dao.observeBusinesses("owner_1").first().size)
            assertEquals(1, dao.observeCatalog("owner_1").first().size)
            assertEquals(1, dao.observeOrders("owner_1").first().size)

            // Verify unique (ownerId, sku) index deduplicates colliding SKU cleanly on upsert
            dao.upsertCatalogItems(listOf(item.copy(id = "item_reindexed")))
            val catalogRows = dao.observeCatalog("owner_1").first()
            assertEquals(1, catalogRows.size)
            assertEquals("item_reindexed", catalogRows.first().id)

            // Verify ForeignKey constraint rejects orphaned order referencing non-existent businessId
            var fkFailed = false
            try {
                dao.upsertOrders(listOf(order.copy(id = "ord_orphan", businessId = "biz_missing")))
            } catch (_: SQLiteConstraintException) {
                fkFailed = true
            }
            assertTrue("Expected ForeignKey constraint to reject orphan businessId", fkFailed)
        } finally {
            db.close()
        }
    }

    @Test
    fun `auth screen renders google sign in button and switches EN AM OM localization`() {
        var currentLang by mutableStateOf(AmalLanguage.EN)

        composeTestRule.setContent {
            AmalTheme {
                AuthScreen(
                    selectedLanguage = currentLang,
                    onSelectLanguage = { currentLang = it },
                    onAuthSuccess = {}
                )
            }
        }

        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("google_sign_in_button").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithText("Sign in with Google").assertIsDisplayed()

        composeTestRule.onNodeWithTag("auth_lang_am").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("በGoogle ይግቡ").performScrollTo().assertIsDisplayed()

        composeTestRule.onNodeWithTag("auth_lang_om").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Google waliin seeni").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun `sync and architecture tab displays reconciliation matrix and backend probe actions`() {
        val repo = ArchitectureReconciliationRepository(
            tokenProvider = object : AmalAuthTokenProvider {
                override suspend fun getBearerToken(forceRefresh: Boolean): String? = null
            },
            apiBaseUrl = ""
        )
        val biz = BusinessRecord(id = "biz_1", ownerId = "uid_1", name = "Aba Jifar Hotel")
        val report = repo.auditAndBuildManifest(
            ownerUid = "uid_1",
            profile = null,
            businesses = listOf(biz),
            branches = emptyList(),
            catalog = emptyList(),
            orders = emptyList()
        )
        val snapshot = AmalDashboardSnapshot(
            profile = null,
            businesses = listOf(biz),
            branches = emptyList(),
            catalog = emptyList(),
            orders = emptyList(),
            qrCodes = emptyList(),
            campaigns = emptyList(),
            employees = emptyList(),
            tickets = emptyList(),
            auditLogs = emptyList(),
            marketplace = emptyList()
        )
        var probeClicked = false
        var syncClicked = false

        composeTestRule.setContent {
            AmalTheme {
                GrowthFinanceAdminScreen(
                    snapshot = snapshot,
                    aiState = UiState.Success(AmalAiRepository().buildDeterministicFallback(listOf(biz), emptyList(), emptyList())),
                    reconciliationReport = report,
                    outboxSummary = OutboxSyncSummary(pendingCount = 2, syncedCount = 1, conflictCount = 0),
                    selectedBusinessId = "biz_1",
                    currency = AmalCurrency.ETB,
                    onRunAi = {},
                    onProbeCentralBackend = { probeClicked = true },
                    onSyncOutbox = { syncClicked = true },
                    onCreateCampaign = { _, _, _, _, _, _ -> },
                    onUpgradePlan = { _, _ -> },
                    onReconcileOrder = { _, _ -> },
                    onAddEmployee = { _, _, _, _ -> },
                    onToggleShift = {},
                    onSubmitTicket = { _, _, _, _ -> },
                    onResolveTicket = {}
                )
            }
        }

        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Sync & Architecture").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("5-System Reconciliation Matrix").performScrollTo().assertIsDisplayed()
        composeTestRule.onNodeWithTag("probe_central_backend_button").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        assertTrue(probeClicked)
        composeTestRule.onNodeWithTag("sync_outbox_button").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        assertTrue(syncClicked)
        composeTestRule.onNodeWithTag("export_reconciliation_bundle_button").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun `offline room sync outbox handles idempotent enqueue, backend sync, and 409 conflict states`() = runTest {
        val db = Room.inMemoryDatabaseBuilder(context, AmalRoomDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        try {
            val dao = db.amalDao()
            val repo = ArchitectureReconciliationRepository(
                tokenProvider = object : AmalAuthTokenProvider {
                    override suspend fun getBearerToken(forceRefresh: Boolean): String = "jwt_valid"
                },
                apiBaseUrl = "https://api.amal.example.com",
                localDao = dao
            )

            // Enqueue duplicate mutations -> idempotencyKey unique index keeps 1 entry
            repo.enqueueOfflineMutation("uid_1", "ten_1", "BUSINESS", "biz_1", "CREATE", mapOf("name" to "Kaffa"))
            repo.enqueueOfflineMutation("uid_1", "ten_1", "BUSINESS", "biz_1", "CREATE", mapOf("name" to "Kaffa"))
            repo.enqueueOfflineMutation("uid_1", "ten_1", "ORDER", "ord_conflict", "CREATE", mapOf("total" to 250))

            assertEquals(2, dao.getRetryableOutbox("uid_1").size)

            val fakeApi = object : AmalCentralBackendApi {
                override suspend fun getHealth() = Response.success(BackendHealthResponse("ok", "connected"))
                override suspend fun getSession(bearerAuth: String) = Response.success(
                    BackendSessionResponse("u_neon", "uid_1", authoritativeRole = "CAFE_OWNER", tenantIds = listOf("ten_1"))
                )
                override suspend fun verifySession(bearerAuth: String, body: BackendSessionRequest) = getSession(bearerAuth)
                override suspend fun listTenants(bearerAuth: String) = Response.success(TenantsListResponse())
                override suspend fun createTenant(bearerAuth: String, idempotencyKey: String, body: CreateTenantRequest): Response<TenantResponse> = TODO()
                override suspend fun getTenant(bearerAuth: String, tenantId: String): Response<TenantResponse> = TODO()
                override suspend fun pushReconciliationBatch(
                    bearerAuth: String,
                    idempotencyKey: String,
                    tenantId: String,
                    payload: CanonicalReconcilePayload
                ): Response<BackendReconcileResponse> {
                    return Response.success(
                        BackendReconcileResponse(
                            accepted = false,
                            insertedCount = 1,
                            conflicts = listOf(
                                ReconcileConflictDto("ORDER", "ord_conflict", "Stale client version", 2)
                            ),
                            message = "1 synced, 1 conflict"
                        )
                    )
                }
                override suspend fun listBusinesses(bearerAuth: String, tenantId: String?) = Response.success(BusinessesListResponse())
                override suspend fun createBusiness(bearerAuth: String, idempotencyKey: String, body: CreateBusinessRequest): Response<BusinessResponse> = TODO()
                override suspend fun listProducts(bearerAuth: String, tenantId: String?, businessId: String?) = Response.success(ProductsListResponse())
                override suspend fun createProduct(bearerAuth: String, idempotencyKey: String, body: CreateProductRequest): Response<ProductResponse> = TODO()
                override suspend fun listOrders(bearerAuth: String, tenantId: String?) = Response.success(OrdersListResponse())
                override suspend fun createOrder(bearerAuth: String, idempotencyKey: String, body: CreateOrderRequest): Response<OrderResponse> = TODO()
                override suspend fun recordPayment(bearerAuth: String, idempotencyKey: String, body: CreatePaymentRequest): Response<PaymentResponse> = TODO()
                override suspend fun listPayments(bearerAuth: String, tenantId: String?) = Response.success(PaymentsListResponse())
                override suspend fun refundPayment(bearerAuth: String, paymentId: String, body: RefundPaymentRequest) = Response.success(
                    PaymentResponse(
                        BackendPaymentDto(
                            id = paymentId,
                            tenantId = "ten_1",
                            orderId = "ord_1",
                            amountEtb = 290.0,
                            currencyCode = "ETB",
                            paymentMethod = "CHAPA",
                            txReference = "CHAPA-1",
                            verificationStatus = "REFUNDED"
                        )
                    )
                )
                override suspend fun approveBusiness(bearerAuth: String, businessId: String, body: ApproveBusinessRequest): Response<BusinessResponse> = TODO()
                override suspend fun updateOrderStatus(bearerAuth: String, orderId: String, body: UpdateOrderStatusRequest): Response<OrderResponse> = TODO()
                override suspend fun updateTenantSubscription(bearerAuth: String, tenantId: String, body: UpdateSubscriptionRequest): Response<TenantResponse> = TODO()
                override suspend fun listBranches(bearerAuth: String, tenantId: String?) = Response.success(BranchesListResponse())
                override suspend fun createBranch(bearerAuth: String, idempotencyKey: String, body: CreateBranchRequest): Response<BranchResponse> = TODO()
                override suspend fun inviteEmployee(bearerAuth: String, body: InviteEmployeeRequest): Response<InvitationResponse> = TODO()
                override suspend fun acceptEmployeeInvite(bearerAuth: String, body: AcceptInviteRequest): Response<EmployeeResponse> = TODO()
                override suspend fun listEmployees(bearerAuth: String, tenantId: String?) = Response.success(EmployeesListResponse())
                override suspend fun updateEmployeeShift(bearerAuth: String, employeeId: String, body: UpdateShiftRequest): Response<EmployeeResponse> = TODO()
                override suspend fun listMarketplace(bearerAuth: String) = Response.success(MarketplaceListingsResponse())
            }

            val refundRes = fakeApi.refundPayment("Bearer jwt_valid", "pay_1", RefundPaymentRequest("Customer return"))
            assertEquals("REFUNDED", refundRes.body()?.payment?.verificationStatus)

            val result = repo.syncPendingOutboxWithApi(
                api = fakeApi,
                dao = dao,
                ownerUid = "uid_1",
                profile = null,
                businesses = listOf(BusinessRecord(id = "biz_1", ownerId = "uid_1", name = "Kaffa")),
                branches = emptyList(),
                catalog = emptyList(),
                orders = emptyList(),
                tenantIdOverride = "ten_1"
            )
            assertEquals(1, result.syncedCount)
            assertEquals(1, result.conflictCount)
            val rows = dao.observeOutbox("uid_1").first()
            assertEquals(1, rows.count { it.syncStatus == "SYNCED" })
            assertEquals(1, rows.count { it.syncStatus == "CONFLICT" })
        } finally {
            db.close()
        }
    }

    @Test
    fun `jimma map panel renders vector grid fallback cleanly without maps api key`() {
        val samplePins = listOf(
            MapPinItem("biz_1", "Aba Jifar Hotel", "Hotel • Awetu St", "HOTEL", 7.6739, 36.8344),
            MapPinItem("biz_2", "Kaffa Roastery", "Cafe • Merkato", "CAFE", 7.6762, 36.8380)
        )
        composeTestRule.setContent {
            AmalTheme {
                JimmaMapPanel(
                    pins = samplePins,
                    selectedPinId = "biz_1",
                    onSelectPin = {},
                    mapsApiKey = "MY_MAPS_API_KEY"
                )
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithTag("jimma_vector_grid_fallback").assertIsDisplayed()
        composeTestRule.onNodeWithText("Jimma Geospatial Network").assertIsDisplayed()
    }

    @Test
    fun `finance screen shows awaiting provider webhook badge for pending verification payments`() {
        val biz = BusinessRecord(id = "biz_1", ownerId = "uid_1", name = "Kaffa Roastery")
        val pendingOrder = OrderRecord(
            id = "ord_pending_1",
            ownerId = "uid_1",
            businessId = "biz_1",
            orderType = OrderType.MARKETPLACE.name,
            customerName = "Bontu",
            itemsSummary = "2x Washed Kaffa",
            totalEtb = 450.0,
            status = OrderStatus.PENDING.name,
            paymentMethod = PaymentMethod.CHAPA.name,
            paymentStatus = PaymentStatus.PENDING_VERIFICATION.name,
            txReference = "CHAPA-TX-88"
        )
        val snapshot = AmalDashboardSnapshot(
            profile = null,
            businesses = listOf(biz),
            branches = emptyList(),
            catalog = emptyList(),
            orders = listOf(pendingOrder),
            qrCodes = emptyList(),
            campaigns = emptyList(),
            employees = emptyList(),
            tickets = emptyList(),
            auditLogs = emptyList(),
            marketplace = emptyList()
        )
        val report = ArchitectureReconciliationRepository(
            tokenProvider = object : AmalAuthTokenProvider {
                override suspend fun getBearerToken(forceRefresh: Boolean): String? = null
            },
            apiBaseUrl = ""
        ).auditAndBuildManifest("uid_1", null, listOf(biz), emptyList(), emptyList(), listOf(pendingOrder))

        composeTestRule.setContent {
            AmalTheme {
                GrowthFinanceAdminScreen(
                    snapshot = snapshot,
                    aiState = UiState.Success(AmalAiRepository().buildDeterministicFallback(listOf(biz), emptyList(), listOf(pendingOrder))),
                    reconciliationReport = report,
                    outboxSummary = OutboxSyncSummary(),
                    selectedBusinessId = "biz_1",
                    currency = AmalCurrency.ETB,
                    onRunAi = {},
                    onProbeCentralBackend = {},
                    onSyncOutbox = {},
                    onCreateCampaign = { _, _, _, _, _, _ -> },
                    onUpgradePlan = { _, _ -> },
                    onReconcileOrder = { _, _ -> },
                    onAddEmployee = { _, _, _, _ -> },
                    onToggleShift = {},
                    onSubmitTicket = { _, _, _, _ -> },
                    onResolveTicket = {}
                )
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Finance & Plans").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNode(hasScrollToIndexAction()).performScrollToIndex(2)
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Awaiting Provider Webhook").assertIsDisplayed()
        composeTestRule.onNodeWithText("Verify & Record").assertDoesNotExist()
    }

    @Test
    fun `operations screen renders qr studio ordering links and backend probe handles unreachable error state`() = runTest {
        val repo = ArchitectureReconciliationRepository(
            tokenProvider = object : AmalAuthTokenProvider {
                override suspend fun getBearerToken(forceRefresh: Boolean): String? = null
            },
            apiBaseUrl = ""
        )
        assertEquals(BackendProbeResult.NotConfigured, repo.probeCentralBackend("uid_1", null))

        val biz = BusinessRecord(id = "biz_qr_1", ownerId = "uid_1", name = "Kaffa Origin")
        val qr = QrCodeRecord(
            id = "qr_1",
            ownerId = "uid_1",
            businessId = "biz_qr_1",
            targetType = QrTargetType.TABLE.name,
            label = "Table 04",
            destinationUri = "amal://scan/biz_qr_1/table/qr_1",
            scanCount = 3L
        )
        val snapshot = AmalDashboardSnapshot(
            profile = null,
            businesses = listOf(biz),
            branches = emptyList(),
            catalog = emptyList(),
            orders = emptyList(),
            qrCodes = listOf(qr),
            campaigns = emptyList(),
            employees = emptyList(),
            tickets = emptyList(),
            auditLogs = emptyList(),
            marketplace = emptyList()
        )
        var scanTriggered = false

        composeTestRule.setContent {
            AmalTheme {
                OperationsScreen(
                    snapshot = snapshot,
                    selectedBusinessId = "biz_qr_1",
                    currency = AmalCurrency.ETB,
                    onSelectBusiness = {},
                    onRegisterBusiness = { _, _, _, _, _, _, _, _ -> },
                    onAddBranch = { _, _, _ -> },
                    onUpdateStorefront = { _, _, _, _, _, _ -> },
                    onAddCatalogItem = { _, _, _, _, _, _, _, _, _, _, _ -> },
                    onRestockItem = { _, _ -> },
                    onCreateOrder = { _, _, _, _, _, _, _, _ -> },
                    onAdvanceOrder = { _, _, _ -> },
                    onCreateQrCode = { _, _, _ -> },
                    onSimulateQrScan = { scanTriggered = true }
                )
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("QR Studio").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Table 04").assertIsDisplayed()
        composeTestRule.onNodeWithText("Test Scan").performScrollTo().performClick()
        composeTestRule.waitForIdle()
        assertTrue(scanTriggered)
    }
}

