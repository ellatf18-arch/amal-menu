package com.example.core.network

import android.util.Log
import com.example.BuildConfig
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.squareup.moshi.JsonClass
import com.squareup.moshi.Moshi
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import kotlinx.coroutines.tasks.await
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.moshi.MoshiConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.net.URI
import java.util.concurrent.TimeUnit

enum class DataAuthorityMode(val label: String, val description: String) {
    FIREBASE_TRANSITIONAL(
        label = "Transitional Firebase Mode",
        description = "Central AMAL API unverified or unconfigured. Writes queue in Room Sync Outbox + Cloud Firestore with idempotent Neon manifests ready."
    ),
    CENTRAL_BACKEND_AUTHORITATIVE(
        label = "Central Backend & Neon Authoritative",
        description = "Central AMAL API verified via Firebase JWT. Neon PostgreSQL is authoritative; outbox syncs idempotently."
    )
}

interface AmalAuthTokenProvider {
    suspend fun getBearerToken(forceRefresh: Boolean = false): String?
}

class FirebaseAuthTokenProvider(
    private val auth: FirebaseAuth = Firebase.auth
) : AmalAuthTokenProvider {
    override suspend fun getBearerToken(forceRefresh: Boolean): String? {
        return try {
            auth.currentUser?.getIdToken(forceRefresh)?.await()?.token
        } catch (e: Exception) {
            Log.w("AmalAuthToken", "Unable to acquire Firebase ID token", e)
            null
        }
    }
}

@JsonClass(generateAdapter = false)
data class BackendHealthResponse(
    val status: String = "unknown",
    val database: String = "unknown",
    val latencyMs: Long? = null,
    val version: String? = null,
    val authorityMode: String? = null
)

@JsonClass(generateAdapter = false)
data class BackendSessionRequest(
    val firebaseUid: String,
    val email: String?,
    val displayName: String,
    val requestedRole: String,
    val languageCode: String,
    val currencyCode: String
)

@JsonClass(generateAdapter = false)
data class BackendSessionResponse(
    val userId: String,
    val firebaseUid: String,
    val email: String? = null,
    val displayName: String? = null,
    val authoritativeRole: String,
    val isPlatformAdmin: Boolean = false,
    val tenantIds: List<String> = emptyList(),
    val memberTenantIds: List<String> = emptyList(),
    val languageCode: String = "EN",
    val currencyCode: String = "ETB",
    val accountStatus: String = "ACTIVE",
    val authorityMode: String = "NEON_POSTGRES"
)

@JsonClass(generateAdapter = false)
data class BackendTenantDto(
    val id: String,
    val ownerUserId: String,
    val name: String,
    val slug: String,
    val subscriptionTier: String,
    val status: String,
    val countryCode: String = "ET",
    val defaultCurrency: String = "ETB",
    val version: Int = 1
)

@JsonClass(generateAdapter = false)
data class CreateTenantRequest(
    val name: String,
    val subscriptionTier: String = "STANDARD",
    val countryCode: String = "ET",
    val defaultCurrency: String = "ETB"
)

@JsonClass(generateAdapter = false)
data class TenantResponse(val tenant: BackendTenantDto)

@JsonClass(generateAdapter = false)
data class TenantsListResponse(val tenants: List<BackendTenantDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateBusinessRequest(
    val tenantId: String,
    val name: String,
    val category: String,
    val subscriptionTier: String = "STANDARD",
    val address: String,
    val phone: String,
    val latitude: Double,
    val longitude: Double,
    val storefrontHeadline: String? = null
)

@JsonClass(generateAdapter = false)
data class BackendBusinessDto(
    val id: String,
    val tenantId: String,
    val ownerUserId: String,
    val name: String,
    val category: String,
    val branchCount: Long,
    val subscriptionTier: String,
    val approvalStatus: String,
    val address: String,
    val phone: String,
    val latitude: Double,
    val longitude: Double,
    val storefrontTheme: String? = "FOREST_GOLD",
    val storefrontHeadline: String? = null,
    val openingHours: String? = "07:00 - 22:00",
    val orderingEnabled: Boolean = true,
    val bookingEnabled: Boolean = false,
    val version: Int = 1
)

@JsonClass(generateAdapter = false)
data class UpdateBusinessStorefrontRequest(
    val storefrontTheme: String? = null,
    val storefrontHeadline: String? = null,
    val openingHours: String? = null,
    val orderingEnabled: Boolean? = null,
    val bookingEnabled: Boolean? = null,
    val subscriptionTier: String? = null
)

@JsonClass(generateAdapter = false)
data class BusinessResponse(val business: BackendBusinessDto)

@JsonClass(generateAdapter = false)
data class BusinessesListResponse(val businesses: List<BackendBusinessDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateProductRequest(
    val tenantId: String,
    val businessId: String,
    val itemType: String = "PRODUCT",
    val categoryName: String,
    val name: String,
    val description: String? = null,
    val priceEtb: Double,
    val sku: String,
    val stockQty: Long,
    val lowStockThreshold: Long = 5L
)

@JsonClass(generateAdapter = false)
data class AdjustProductStockRequest(
    val deltaQty: Long,
    val reason: String = "MANUAL_RESTOCK"
)

@JsonClass(generateAdapter = false)
data class BackendProductDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val itemType: String,
    val categoryName: String,
    val name: String,
    val description: String? = null,
    val priceEtb: Double,
    val sku: String,
    val stockQty: Long,
    val lowStockThreshold: Long = 5L,
    val available: Boolean,
    val version: Int = 1
)

@JsonClass(generateAdapter = false)
data class ProductResponse(val product: BackendProductDto)

@JsonClass(generateAdapter = false)
data class ProductsListResponse(val products: List<BackendProductDto> = emptyList())

@JsonClass(generateAdapter = false)
data class OrderItemRequestDto(
    val productId: String,
    val quantity: Int
)

@JsonClass(generateAdapter = false)
data class CreateOrderRequest(
    val tenantId: String,
    val businessId: String,
    val orderType: String,
    val customerName: String,
    val tableOrRoomRef: String? = null,
    val paymentMethod: String,
    val txReference: String? = null,
    val items: List<OrderItemRequestDto>
)

@JsonClass(generateAdapter = false)
data class BackendOrderDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val branchId: String? = null,
    val orderType: String,
    val customerName: String,
    val tableOrRoomRef: String? = null,
    val itemsSummary: String,
    val totalEtb: Double,
    val status: String,
    val paymentMethod: String,
    val paymentStatus: String,
    val txReference: String? = null,
    val version: Int = 1
)

@JsonClass(generateAdapter = false)
data class OrderResponse(val order: BackendOrderDto)

@JsonClass(generateAdapter = false)
data class OrdersListResponse(val orders: List<BackendOrderDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreatePaymentRequest(
    val tenantId: String,
    val orderId: String,
    val amountEtb: Double,
    val currencyCode: String = "ETB",
    val paymentMethod: String,
    val txReference: String
)

@JsonClass(generateAdapter = false)
data class BackendPaymentDto(
    val id: String,
    val tenantId: String,
    val orderId: String,
    val amountEtb: Double,
    val currencyCode: String,
    val paymentMethod: String,
    val txReference: String,
    val verificationStatus: String,
    val provider: String? = null,
    val refundReason: String? = null
)

@JsonClass(generateAdapter = false)
data class PaymentResponse(val payment: BackendPaymentDto)

@JsonClass(generateAdapter = false)
data class PaymentsListResponse(val payments: List<BackendPaymentDto> = emptyList())

@JsonClass(generateAdapter = false)
data class ApproveBusinessRequest(val approvalStatus: String)

@JsonClass(generateAdapter = false)
data class UpdateOrderStatusRequest(val status: String)

@JsonClass(generateAdapter = false)
data class RefundPaymentRequest(val reason: String)

@JsonClass(generateAdapter = false)
data class UpdateSubscriptionRequest(val subscriptionTier: String)

@JsonClass(generateAdapter = false)
data class CreateBranchRequest(
    val tenantId: String,
    val businessId: String,
    val name: String,
    val address: String,
    val latitude: Double,
    val longitude: Double
)

@JsonClass(generateAdapter = false)
data class BackendBranchDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val name: String,
    val address: String,
    val latitude: Double,
    val longitude: Double,
    val active: Boolean = true
)

@JsonClass(generateAdapter = false)
data class BranchResponse(val branch: BackendBranchDto)

@JsonClass(generateAdapter = false)
data class BranchesListResponse(val branches: List<BackendBranchDto> = emptyList())

@JsonClass(generateAdapter = false)
data class InviteEmployeeRequest(
    val tenantId: String,
    val businessId: String,
    val branchId: String? = null,
    val email: String,
    val fullName: String,
    val roleCode: String,
    val phone: String
)

@JsonClass(generateAdapter = false)
data class EmployeeInvitationDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val inviteCode: String,
    val email: String,
    val fullName: String,
    val roleCode: String,
    val phone: String,
    val status: String
)

@JsonClass(generateAdapter = false)
data class InvitationResponse(val invitation: EmployeeInvitationDto)

@JsonClass(generateAdapter = false)
data class AcceptInviteRequest(val inviteCode: String)

@JsonClass(generateAdapter = false)
data class BackendEmployeeDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val branchId: String? = null,
    val userId: String? = null,
    val fullName: String,
    val roleCode: String,
    val phone: String,
    val shiftStatus: String
)

@JsonClass(generateAdapter = false)
data class EmployeeResponse(val employee: BackendEmployeeDto)

@JsonClass(generateAdapter = false)
data class EmployeesListResponse(val employees: List<BackendEmployeeDto> = emptyList())

@JsonClass(generateAdapter = false)
data class UpdateShiftRequest(val shiftStatus: String)

@JsonClass(generateAdapter = false)
data class MarketplaceListingDto(
    val product: BackendProductDto,
    val businessName: String,
    val businessCategory: String,
    val address: String = "",
    val latitude: Double,
    val longitude: Double
)

@JsonClass(generateAdapter = false)
data class MarketplaceListingsResponse(val listings: List<MarketplaceListingDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateProductCategoryRequest(
    val tenantId: String,
    val businessId: String,
    val name: String,
    val sortOrder: Int = 0
)

@JsonClass(generateAdapter = false)
data class BackendProductCategoryDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val name: String,
    val sortOrder: Int = 0
)

@JsonClass(generateAdapter = false)
data class ProductCategoryResponse(val category: BackendProductCategoryDto)

@JsonClass(generateAdapter = false)
data class ProductCategoriesListResponse(val categories: List<BackendProductCategoryDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateCustomerRequest(
    val tenantId: String,
    val fullName: String,
    val phone: String? = null,
    val email: String? = null
)

@JsonClass(generateAdapter = false)
data class BackendCustomerDto(
    val id: String,
    val tenantId: String,
    val fullName: String,
    val phone: String? = null,
    val email: String? = null,
    val loyaltyPoints: Long = 0L
)

@JsonClass(generateAdapter = false)
data class CustomerResponse(val customer: BackendCustomerDto)

@JsonClass(generateAdapter = false)
data class CustomersListResponse(val customers: List<BackendCustomerDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateQrCodeRequest(
    val tenantId: String,
    val businessId: String,
    val targetType: String,
    val label: String
)

@JsonClass(generateAdapter = false)
data class BackendQrCodeDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val targetType: String,
    val label: String,
    val destinationUri: String,
    val scanCount: Long = 0L,
    val active: Boolean = true
)

@JsonClass(generateAdapter = false)
data class QrCodeResponse(val qrCode: BackendQrCodeDto)

@JsonClass(generateAdapter = false)
data class QrCodesListResponse(val qrCodes: List<BackendQrCodeDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateCampaignRequest(
    val tenantId: String,
    val businessId: String,
    val title: String,
    val promoCode: String,
    val discountPercent: Long,
    val loyaltyPointsBonus: Long = 25L,
    val channel: String
)

@JsonClass(generateAdapter = false)
data class BackendCampaignDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val title: String,
    val promoCode: String,
    val discountPercent: Long,
    val loyaltyPointsBonus: Long,
    val channel: String,
    val status: String,
    val redemptionsCount: Long = 0L
)

@JsonClass(generateAdapter = false)
data class CampaignResponse(val campaign: BackendCampaignDto)

@JsonClass(generateAdapter = false)
data class CampaignsListResponse(val campaigns: List<BackendCampaignDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CreateTicketRequest(
    val tenantId: String,
    val businessId: String,
    val subject: String,
    val message: String,
    val priority: String
)

@JsonClass(generateAdapter = false)
data class UpdateTicketStatusRequest(val status: String)

@JsonClass(generateAdapter = false)
data class BackendTicketDto(
    val id: String,
    val tenantId: String,
    val businessId: String,
    val subject: String,
    val message: String,
    val priority: String,
    val status: String
)

@JsonClass(generateAdapter = false)
data class TicketResponse(val ticket: BackendTicketDto)

@JsonClass(generateAdapter = false)
data class TicketsListResponse(val tickets: List<BackendTicketDto> = emptyList())

@JsonClass(generateAdapter = false)
data class BackendReportsSummaryDto(
    val tenantId: String? = null,
    val grossRevenueEtb: Double = 0.0,
    val verifiedPaymentsEtb: Double = 0.0,
    val pendingPaymentsEtb: Double = 0.0,
    val refundedPaymentsEtb: Double = 0.0,
    val totalOrders: Int = 0,
    val activeOrders: Int = 0,
    val completedOrders: Int = 0,
    val lowStockCount: Int = 0,
    val activeEmployeesCount: Int = 0,
    val totalCustomersCount: Int = 0,
    val totalQrScans: Long = 0L,
    val openTicketsCount: Int = 0
)

@JsonClass(generateAdapter = false)
data class ReportsSummaryResponse(val summary: BackendReportsSummaryDto)

@JsonClass(generateAdapter = false)
data class BackendAuditLogDto(
    val id: String,
    val tenantId: String? = null,
    val actorFirebaseUid: String,
    val actorRole: String,
    val action: String,
    val targetType: String,
    val targetId: String,
    val details: String
)

@JsonClass(generateAdapter = false)
data class AuditLogsListResponse(val auditLogs: List<BackendAuditLogDto> = emptyList())

@JsonClass(generateAdapter = false)
data class CanonicalBusinessDto(
    val id: String,
    val idempotencyKey: String,
    val ownerUid: String,
    val name: String,
    val category: String,
    val branchCount: Long,
    val subscriptionTier: String,
    val approvalStatus: String,
    val address: String,
    val phone: String,
    val latitude: Double,
    val longitude: Double
)

@JsonClass(generateAdapter = false)
data class CanonicalBranchDto(
    val id: String,
    val idempotencyKey: String,
    val businessId: String,
    val name: String,
    val address: String,
    val latitude: Double,
    val longitude: Double,
    val active: Boolean
)

@JsonClass(generateAdapter = false)
data class CanonicalCatalogItemDto(
    val id: String,
    val idempotencyKey: String,
    val businessId: String,
    val itemType: String,
    val categoryName: String,
    val name: String,
    val priceEtb: Double,
    val sku: String,
    val stockQty: Long,
    val available: Boolean
)

@JsonClass(generateAdapter = false)
data class CanonicalOrderDto(
    val id: String,
    val idempotencyKey: String,
    val businessId: String,
    val orderType: String,
    val customerName: String,
    val itemsSummary: String,
    val totalEtb: Double,
    val status: String,
    val paymentMethod: String,
    val paymentStatus: String,
    val txReference: String?
)

@JsonClass(generateAdapter = false)
data class CanonicalReconcilePayload(
    val schemaVersion: String = "amal.reconcile.v1",
    val sourceSystem: String = "android-firebase-transitional",
    val targetDatabase: String = "neon-postgresql",
    val ownerFirebaseUid: String,
    val ownerEmailVerifiedHint: Boolean,
    val businesses: List<CanonicalBusinessDto>,
    val branches: List<CanonicalBranchDto>,
    val catalogItems: List<CanonicalCatalogItemDto>,
    val orders: List<CanonicalOrderDto>
)

@JsonClass(generateAdapter = false)
data class ReconcileConflictDto(
    val entityType: String,
    val entityId: String,
    val reason: String,
    val serverVersion: Int
)

@JsonClass(generateAdapter = false)
data class BackendReconcileResponse(
    val accepted: Boolean,
    val insertedCount: Int = 0,
    val skippedIdempotentCount: Int = 0,
    val conflicts: List<ReconcileConflictDto> = emptyList(),
    val message: String = ""
)

interface AmalCentralBackendApi {
    @GET("api/v1/health")
    suspend fun getHealth(): Response<BackendHealthResponse>

    @GET("api/v1/auth/session")
    suspend fun getSession(
        @Header("Authorization") bearerAuth: String
    ): Response<BackendSessionResponse>

    @POST("api/v1/auth/session")
    suspend fun verifySession(
        @Header("Authorization") bearerAuth: String,
        @Body body: BackendSessionRequest
    ): Response<BackendSessionResponse>

    @GET("api/v1/tenants")
    suspend fun listTenants(
        @Header("Authorization") bearerAuth: String
    ): Response<TenantsListResponse>

    @POST("api/v1/tenants")
    suspend fun createTenant(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateTenantRequest
    ): Response<TenantResponse>

    @GET("api/v1/tenants/{tenantId}")
    suspend fun getTenant(
        @Header("Authorization") bearerAuth: String,
        @Path("tenantId") tenantId: String
    ): Response<TenantResponse>

    @POST("api/v1/tenants/{tenantId}/reconcile")
    suspend fun pushReconciliationBatch(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Path("tenantId") tenantId: String,
        @Body payload: CanonicalReconcilePayload
    ): Response<BackendReconcileResponse>

    @GET("api/v1/businesses")
    suspend fun listBusinesses(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<BusinessesListResponse>

    @POST("api/v1/businesses")
    suspend fun createBusiness(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateBusinessRequest
    ): Response<BusinessResponse>

    @GET("api/v1/products")
    suspend fun listProducts(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null,
        @Query("businessId") businessId: String? = null
    ): Response<ProductsListResponse>

    @POST("api/v1/products")
    suspend fun createProduct(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateProductRequest
    ): Response<ProductResponse>

    @GET("api/v1/orders")
    suspend fun listOrders(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<OrdersListResponse>

    @POST("api/v1/orders")
    suspend fun createOrder(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateOrderRequest
    ): Response<OrderResponse>

    @POST("api/v1/payments")
    suspend fun recordPayment(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreatePaymentRequest
    ): Response<PaymentResponse>

    @GET("api/v1/payments")
    suspend fun listPayments(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<PaymentsListResponse>

    @POST("api/v1/payments/{paymentId}/refund")
    suspend fun refundPayment(
        @Header("Authorization") bearerAuth: String,
        @Path("paymentId") paymentId: String,
        @Body body: RefundPaymentRequest
    ): Response<PaymentResponse>

    @PATCH("api/v1/businesses/{businessId}/approval")
    suspend fun approveBusiness(
        @Header("Authorization") bearerAuth: String,
        @Path("businessId") businessId: String,
        @Body body: ApproveBusinessRequest
    ): Response<BusinessResponse>

    @PATCH("api/v1/orders/{orderId}/status")
    suspend fun updateOrderStatus(
        @Header("Authorization") bearerAuth: String,
        @Path("orderId") orderId: String,
        @Body body: UpdateOrderStatusRequest
    ): Response<OrderResponse>

    @PATCH("api/v1/tenants/{tenantId}/subscription")
    suspend fun updateTenantSubscription(
        @Header("Authorization") bearerAuth: String,
        @Path("tenantId") tenantId: String,
        @Body body: UpdateSubscriptionRequest
    ): Response<TenantResponse>

    @GET("api/v1/branches")
    suspend fun listBranches(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<BranchesListResponse>

    @POST("api/v1/branches")
    suspend fun createBranch(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateBranchRequest
    ): Response<BranchResponse>

    @POST("api/v1/employees/invite")
    suspend fun inviteEmployee(
        @Header("Authorization") bearerAuth: String,
        @Body body: InviteEmployeeRequest
    ): Response<InvitationResponse>

    @POST("api/v1/employees/accept")
    suspend fun acceptEmployeeInvite(
        @Header("Authorization") bearerAuth: String,
        @Body body: AcceptInviteRequest
    ): Response<EmployeeResponse>

    @GET("api/v1/employees")
    suspend fun listEmployees(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<EmployeesListResponse>

    @PATCH("api/v1/employees/{employeeId}/shift")
    suspend fun updateEmployeeShift(
        @Header("Authorization") bearerAuth: String,
        @Path("employeeId") employeeId: String,
        @Body body: UpdateShiftRequest
    ): Response<EmployeeResponse>

    @GET("api/v1/marketplace")
    suspend fun listMarketplace(
        @Header("Authorization") bearerAuth: String
    ): Response<MarketplaceListingsResponse>

    @PATCH("api/v1/businesses/{businessId}")
    suspend fun updateBusinessStorefront(
        @Header("Authorization") bearerAuth: String,
        @Path("businessId") businessId: String,
        @Body body: UpdateBusinessStorefrontRequest
    ): Response<BusinessResponse>

    @GET("api/v1/product-categories")
    suspend fun listProductCategories(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null,
        @Query("businessId") businessId: String? = null
    ): Response<ProductCategoriesListResponse>

    @POST("api/v1/product-categories")
    suspend fun createProductCategory(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateProductCategoryRequest
    ): Response<ProductCategoryResponse>

    @PATCH("api/v1/products/{productId}/stock")
    suspend fun adjustProductStock(
        @Header("Authorization") bearerAuth: String,
        @Path("productId") productId: String,
        @Body body: AdjustProductStockRequest
    ): Response<ProductResponse>

    @GET("api/v1/customers")
    suspend fun listCustomers(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<CustomersListResponse>

    @POST("api/v1/customers")
    suspend fun createCustomer(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateCustomerRequest
    ): Response<CustomerResponse>

    @GET("api/v1/qr-codes")
    suspend fun listQrCodes(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null,
        @Query("businessId") businessId: String? = null
    ): Response<QrCodesListResponse>

    @POST("api/v1/qr-codes")
    suspend fun createQrCode(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateQrCodeRequest
    ): Response<QrCodeResponse>

    @POST("api/v1/qr-codes/{qrId}/scan")
    suspend fun recordQrScan(
        @Header("Authorization") bearerAuth: String,
        @Path("qrId") qrId: String
    ): Response<QrCodeResponse>

    @GET("api/v1/campaigns")
    suspend fun listCampaigns(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null,
        @Query("businessId") businessId: String? = null
    ): Response<CampaignsListResponse>

    @POST("api/v1/campaigns")
    suspend fun createCampaign(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateCampaignRequest
    ): Response<CampaignResponse>

    @GET("api/v1/tickets")
    suspend fun listTickets(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<TicketsListResponse>

    @POST("api/v1/tickets")
    suspend fun createTicket(
        @Header("Authorization") bearerAuth: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body body: CreateTicketRequest
    ): Response<TicketResponse>

    @PATCH("api/v1/tickets/{ticketId}/status")
    suspend fun updateTicketStatus(
        @Header("Authorization") bearerAuth: String,
        @Path("ticketId") ticketId: String,
        @Body body: UpdateTicketStatusRequest
    ): Response<TicketResponse>

    @GET("api/v1/reports/summary")
    suspend fun getReportsSummary(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<ReportsSummaryResponse>

    @GET("api/v1/audit-logs")
    suspend fun listAuditLogs(
        @Header("Authorization") bearerAuth: String,
        @Query("tenantId") tenantId: String? = null
    ): Response<AuditLogsListResponse>
}

sealed interface BackendProbeResult {
    data object NotConfigured : BackendProbeResult
    data class InvalidBaseUrl(val reason: String) : BackendProbeResult
    data class Connected(val health: BackendHealthResponse, val session: BackendSessionResponse?) : BackendProbeResult
    data class Unreachable(val reason: String) : BackendProbeResult
}

object AmalCentralBackendClient {
    val moshi: Moshi = Moshi.Builder()
        .addLast(KotlinJsonAdapterFactory())
        .build()

    fun validateBaseUrl(rawUrl: String): Result<String> {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) {
            return Result.failure(IllegalArgumentException("AMAL_API_BASE_URL is not configured."))
        }
        val uri = runCatching { URI(trimmed) }.getOrElse {
            return Result.failure(IllegalArgumentException("Invalid backend URL format."))
        }
        val scheme = uri.scheme?.lowercase()
        val host = uri.host?.lowercase().orEmpty()
        val isLocal = host == "localhost" || host == "127.0.0.1" || host == "10.0.2.2"
        if (scheme != "https" && !(scheme == "http" && isLocal)) {
            return Result.failure(
                IllegalArgumentException("Central Backend API URL must use HTTPS (HTTP allowed only for localhost/10.0.2.2).")
            )
        }
        val normalized = if (trimmed.endsWith("/")) trimmed else "$trimmed/"
        return Result.success(normalized)
    }

    suspend fun <T> executeAuthenticated(
        tokenProvider: AmalAuthTokenProvider,
        block: suspend (bearerAuth: String) -> Response<T>
    ): Response<T>? {
        val token = tokenProvider.getBearerToken(forceRefresh = false) ?: return null
        val first = block("Bearer $token")
        if (first.code() != 401) return first
        val refreshed = tokenProvider.getBearerToken(forceRefresh = true) ?: return first
        return block("Bearer $refreshed")
    }

    fun createApi(baseUrl: String): Result<AmalCentralBackendApi> {
        val validUrl = validateBaseUrl(baseUrl).getOrElse { return Result.failure(it) }

        val clientHeaderInterceptor = Interceptor { chain ->
            val request = chain.request().newBuilder()
                .header("Accept", "application/json")
                .header("X-Amal-Client", "android-${BuildConfig.APPLICATION_ID}")
                .build()
            chain.proceed(request)
        }

        val logging = HttpLoggingInterceptor().apply {
            // Never log Authorization headers or tokens
            redactHeader("Authorization")
            level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC else HttpLoggingInterceptor.Level.NONE
        }

        val okHttp = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .addInterceptor(clientHeaderInterceptor)
            .addInterceptor(logging)
            .build()

        val retrofit = Retrofit.Builder()
            .baseUrl(validUrl)
            .client(okHttp)
            .addConverterFactory(MoshiConverterFactory.create(moshi))
            .build()

        return Result.success(retrofit.create(AmalCentralBackendApi::class.java))
    }
}
