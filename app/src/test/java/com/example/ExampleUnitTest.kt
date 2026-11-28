package com.example

import com.example.core.i18n.AmalCurrency
import com.example.core.i18n.AmalLanguage
import com.example.core.i18n.AmalStrings
import com.example.core.i18n.formatMoney
import com.example.core.security.AmalFeature
import com.example.core.security.EntitlementEngine
import com.example.data.model.AccountRole
import com.example.core.network.AmalAuthTokenProvider
import com.example.core.network.AmalCentralBackendClient
import com.example.core.network.BackendHealthResponse
import com.example.core.network.BackendProbeResult
import com.example.core.network.BackendSessionResponse
import com.example.core.network.DataAuthorityMode
import com.example.data.model.BranchRecord
import com.example.data.model.BusinessCategory
import com.example.data.model.BusinessRecord
import com.example.data.model.CatalogItemRecord
import com.example.data.model.ItemType
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.example.data.model.OrderType
import com.example.data.model.PaymentMethod
import com.example.data.model.PaymentStatus
import com.example.data.model.SubscriptionTier
import com.example.data.model.UserProfile
import com.example.data.repository.AmalAiRepository
import com.example.data.repository.ArchitectureReconciliationRepository
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Response

class ExampleUnitTest {

    @Test
    fun `entitlement engine enforces tiered SaaS limits`() {
        assertEquals(1, EntitlementEngine.maxBranches(SubscriptionTier.STANDARD))
        assertTrue(EntitlementEngine.canAccess(SubscriptionTier.STANDARD, AmalFeature.QR_CODES))
        assertFalse(EntitlementEngine.canAccess(SubscriptionTier.STANDARD, AmalFeature.MARKETING_CAMPAIGNS))
        assertFalse(EntitlementEngine.canAccess(SubscriptionTier.STANDARD, AmalFeature.BUSINESS_AUTOMATION_AI))

        assertEquals(3, EntitlementEngine.maxBranches(SubscriptionTier.PREMIUM))
        assertTrue(EntitlementEngine.canAccess(SubscriptionTier.PREMIUM, AmalFeature.MARKETING_CAMPAIGNS))
        assertTrue(EntitlementEngine.canAccess(SubscriptionTier.PREMIUM, AmalFeature.EMPLOYEE_MANAGEMENT))
        assertFalse(EntitlementEngine.canAccess(SubscriptionTier.PREMIUM, AmalFeature.CORPORATE_MANAGEMENT))

        assertEquals(500, EntitlementEngine.maxBranches(SubscriptionTier.PREMIUM_PLUS))
        assertTrue(EntitlementEngine.canAccess(SubscriptionTier.PREMIUM_PLUS, AmalFeature.BUSINESS_AUTOMATION_AI))
        assertTrue(EntitlementEngine.canAccess(SubscriptionTier.PREMIUM_PLUS, AmalFeature.CONSOLIDATED_FINANCE))
    }

    @Test
    fun `localization supports English Amharic and Afaan Oromo with ETB multi-currency`() {
        assertEquals("Sign in with Google", AmalStrings.get("sign_in_google", AmalLanguage.EN))
        assertEquals("በGoogle ይግቡ", AmalStrings.get("sign_in_google", AmalLanguage.AM))
        assertEquals("Google waliin seeni", AmalStrings.get("sign_in_google", AmalLanguage.OM))

        assertEquals("ETB 1,000.00", formatMoney(1000.0, AmalCurrency.ETB))
        assertEquals("$ 8.20", formatMoney(1000.0, AmalCurrency.USD))
        assertEquals("€ 7.60", formatMoney(1000.0, AmalCurrency.EUR))
    }

    @Test
    fun `account roles include all 20 personas and block admin self-assignment`() {
        assertEquals(20, AccountRole.entries.size)
        val selfAssignable = AccountRole.selfAssignableRoles
        assertFalse(selfAssignable.contains(AccountRole.PLATFORM_ADMIN))
        assertFalse(selfAssignable.contains(AccountRole.PLATFORM_SUPER_ADMIN))
        assertTrue(selfAssignable.contains(AccountRole.HOTEL_OWNER))
        assertTrue(selfAssignable.contains(AccountRole.DELIVERY_AGENT))
        assertEquals(AccountRole.CUSTOMER, AccountRole.fromName("UNKNOWN_ROLE"))
    }

    @Test
    fun `firestore model serialization omits document id and null optional fields`() {
        val profile = UserProfile(
            id = "uid_123",
            userId = "uid_123",
            displayName = "Chaltu Gemechu",
            email = null,
            activeRole = AccountRole.RESTAURANT_OWNER.name,
            activeBusinessId = null
        )
        val map = profile.toCreateMap()
        assertFalse(map.containsKey("id"))
        assertFalse(map.containsKey("email"))
        assertFalse(map.containsKey("activeBusinessId"))
        assertEquals("uid_123", map["userId"])
        assertEquals("RESTAURANT_OWNER", map["activeRole"])
    }

    @Test
    fun `ai repository deterministic fallback surfaces low stock and hotel opportunities`() {
        val aiRepo = AmalAiRepository()
        val businesses = listOf(
            BusinessRecord(id = "b1", ownerId = "u1", name = "Aba Jifar Heritage Hotel", category = BusinessCategory.HOTEL.name),
            BusinessRecord(id = "b2", ownerId = "u1", name = "Kaffa Origin Coffee", category = BusinessCategory.CAFE.name)
        )
        val catalog = listOf(
            CatalogItemRecord(
                id = "c1", ownerId = "u1", businessId = "b2",
                itemType = ItemType.PRODUCT.name, categoryName = "Beans",
                name = "Wild Kaffa Beans", priceEtb = 890.0, sku = "KFC-500",
                stockQty = 3L, lowStockThreshold = 10L
            )
        )
        val orders = listOf(
            OrderRecord(
                id = "o1", ownerId = "u1", businessId = "b2",
                orderType = OrderType.RESTAURANT.name, customerName = "Dawit",
                itemsSummary = "2x Pour-Over", totalEtb = 290.0,
                status = OrderStatus.PENDING.name,
                paymentMethod = PaymentMethod.TELEBIRR.name,
                paymentStatus = PaymentStatus.PENDING_VERIFICATION.name
            )
        )

        val insight = aiRepo.buildDeterministicFallback(businesses, catalog, orders)
        assertFalse(insight.generatedByAi)
        assertTrue(insight.executiveSummary.contains("290.00 ETB"))
        assertTrue(insight.inventoryRiskAlert.contains("Wild Kaffa Beans"))
        assertTrue(insight.topOpportunity.contains("Aba Jifar"))
        assertNull(EntitlementEngine.defaultPlans[SubscriptionTier.STANDARD]?.monthlyPriceEtb)
    }

    @Test
    fun `central backend url validator enforces https and constructs retrofit api`() {
        assertTrue(AmalCentralBackendClient.validateBaseUrl("").isFailure)
        assertTrue(AmalCentralBackendClient.validateBaseUrl("http://api.amal.example.com").isFailure)

        val httpsUrl = AmalCentralBackendClient.validateBaseUrl("https://api.amal.example.com")
        assertTrue(httpsUrl.isSuccess)
        assertEquals("https://api.amal.example.com/", httpsUrl.getOrThrow())

        val localUrl = AmalCentralBackendClient.validateBaseUrl("http://10.0.2.2:3000")
        assertTrue(localUrl.isSuccess)
        assertTrue(AmalCentralBackendClient.createApi("https://api.amal.example.com").isSuccess)
    }

    @Test
    fun `reconciliation repository validates referential integrity sku uniqueness and authority mode`() {
        val repo = ArchitectureReconciliationRepository(
            tokenProvider = object : AmalAuthTokenProvider {
                override suspend fun getBearerToken(forceRefresh: Boolean): String? = null
            },
            apiBaseUrl = ""
        )
        val biz = BusinessRecord(id = "b1", ownerId = "u1", name = "Kaffa Roastery", category = BusinessCategory.CAFE.name)
        val branchOk = BranchRecord(id = "br1", ownerId = "u1", businessId = "b1", name = "Main", address = "Jimma")
        val item1 = CatalogItemRecord(id = "c1", ownerId = "u1", businessId = "b1", name = "Bunna", sku = "KFC-01", priceEtb = 120.0)
        val order1 = OrderRecord(id = "o1", ownerId = "u1", businessId = "b1", customerName = "Bontu", itemsSummary = "1x Bunna", totalEtb = 120.0)

        val cleanReport = repo.auditAndBuildManifest(
            ownerUid = "u1",
            profile = UserProfile(userId = "u1", displayName = "Owner", email = "owner@amal.et"),
            businesses = listOf(biz),
            branches = listOf(branchOk),
            catalog = listOf(item1),
            orders = listOf(order1)
        )
        assertTrue(cleanReport.isIntegrityClean)
        assertEquals(DataAuthorityMode.FIREBASE_TRANSITIONAL, cleanReport.authorityMode)
        assertEquals(4, cleanReport.totalRecordsAudited)
        assertTrue(cleanReport.canonicalJsonPreview.contains("android:u1:business:b1"))
        assertTrue(cleanReport.canonicalJsonPreview.contains("neon-postgresql"))

        val dirtyUnverifiedReport = repo.auditAndBuildManifest(
            ownerUid = "u1",
            profile = null,
            businesses = listOf(biz),
            branches = listOf(branchOk.copy(businessId = "missing_biz")),
            catalog = listOf(item1, item1.copy(id = "c2", name = "Bunna Copy")),
            orders = listOf(order1),
            probeResult = BackendProbeResult.Connected(
                health = BackendHealthResponse(status = "ok", database = "connected"),
                session = null
            )
        )
        assertFalse(dirtyUnverifiedReport.isIntegrityClean)
        assertEquals(1, dirtyUnverifiedReport.orphanedReferences.size)
        assertEquals(1, dirtyUnverifiedReport.duplicateSkuCollisions.size)
        // Session not verified yet -> must stay in FIREBASE_TRANSITIONAL
        assertEquals(DataAuthorityMode.FIREBASE_TRANSITIONAL, dirtyUnverifiedReport.authorityMode)

        val verifiedReport = repo.auditAndBuildManifest(
            ownerUid = "u1",
            profile = null,
            businesses = listOf(biz),
            branches = listOf(branchOk),
            catalog = listOf(item1),
            orders = listOf(order1),
            probeResult = BackendProbeResult.Connected(
                health = BackendHealthResponse(status = "ok", database = "connected"),
                session = BackendSessionResponse(
                    userId = "neon_u1",
                    firebaseUid = "u1",
                    authoritativeRole = "CAFE_OWNER",
                    tenantIds = listOf("ten_1")
                )
            )
        )
        assertEquals(DataAuthorityMode.CENTRAL_BACKEND_AUTHORITATIVE, verifiedReport.authorityMode)
    }

    @Test
    fun `executeAuthenticated refreshes token once on 401 unauthorized`() = runTest {
        val seenTokens = mutableListOf<String>()
        val tokenProvider = object : AmalAuthTokenProvider {
            override suspend fun getBearerToken(forceRefresh: Boolean): String {
                return if (forceRefresh) "fresh_token" else "stale_token"
            }
        }
        val response = AmalCentralBackendClient.executeAuthenticated(tokenProvider) { bearer ->
            seenTokens.add(bearer)
            if (bearer == "Bearer stale_token") {
                Response.error(401, """{"error":"expired"}""".toResponseBody("application/json".toMediaType()))
            } else {
                Response.success("ok")
            }
        }
        assertEquals(listOf("Bearer stale_token", "Bearer fresh_token"), seenTokens)
        assertEquals("ok", response?.body())
    }

    @Test
    fun `payment methods support chapa and optional maps key ignores placeholders`() {
        assertEquals(PaymentMethod.CHAPA, PaymentMethod.fromName("CHAPA"))
        assertEquals(PaymentStatus.PENDING_VERIFICATION, PaymentStatus.fromName("VERIFIED_CLIENT_FORGED"))

        assertFalse(com.example.ui.components.isMapsKeyConfigured(""))
        assertFalse(com.example.ui.components.isMapsKeyConfigured("MY_MAPS_API_KEY"))
        assertFalse(com.example.ui.components.isMapsKeyConfigured("YOUR_GOOGLE_MAPS_KEY"))
        assertFalse(com.example.ui.components.isMapsKeyConfigured("null"))
        assertTrue(com.example.ui.components.isMapsKeyConfigured("AIzaSyDummyNonPlaceholderKeyForUnitTest"))
    }

    @Test
    fun `android moshi contract parses exact central backend marketplace and session json`() {
        val marketplaceJson = """
            {
              "listings": [
                {
                  "product": {
                    "id": "prod_1",
                    "tenantId": "ten_1",
                    "businessId": "biz_1",
                    "itemType": "PRODUCT",
                    "categoryName": "Coffee",
                    "name": "Limmu Pour-Over",
                    "priceEtb": 150.0,
                    "sku": "LIMMU-01",
                    "stockQty": 8,
                    "available": true,
                    "version": 1
                  },
                  "businessName": "Kaffa Origin Cafe",
                  "businessCategory": "CAFE",
                  "address": "Awetu Promenade, Jimma",
                  "latitude": 7.6739,
                  "longitude": 36.8344
                }
              ]
            }
        """.trimIndent()
        val parsedListings = AmalCentralBackendClient.moshi
            .adapter(com.example.core.network.MarketplaceListingsResponse::class.java)
            .fromJson(marketplaceJson)
        assertEquals(1, parsedListings?.listings?.size)
        assertEquals("biz_1", parsedListings?.listings?.first()?.product?.businessId)
        assertEquals("Awetu Promenade, Jimma", parsedListings?.listings?.first()?.address)

        val sessionJson = """
            {
              "userId": "u_1",
              "firebaseUid": "fb_1",
              "email": "owner@jimma.et",
              "displayName": "Hana",
              "authoritativeRole": "CAFE_OWNER",
              "isPlatformAdmin": false,
              "tenantIds": ["ten_1"],
              "memberTenantIds": [],
              "languageCode": "OM",
              "currencyCode": "ETB",
              "accountStatus": "ACTIVE",
              "authorityMode": "NEON_POSTGRES"
            }
        """.trimIndent()
        val parsedSession = AmalCentralBackendClient.moshi
            .adapter(BackendSessionResponse::class.java)
            .fromJson(sessionJson)
        assertEquals("CAFE_OWNER", parsedSession?.authoritativeRole)
        assertEquals("OM", parsedSession?.languageCode)
        assertEquals("ACTIVE", parsedSession?.accountStatus)
    }
}

