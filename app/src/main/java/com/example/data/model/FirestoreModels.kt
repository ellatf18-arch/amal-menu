package com.example.data.model

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp

@Keep
@IgnoreExtraProperties
data class UserProfile(
    @DocumentId val id: String = "",
    val userId: String = "",
    val displayName: String = "",
    val email: String? = null,
    val activeRole: String = AccountRole.BUSINESS_OWNER.name,
    val languageCode: String = "EN",
    val currencyCode: String = "ETB",
    val accountStatus: String = "ACTIVE",
    val activeBusinessId: String? = null,
    val loyaltyPoints: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val roleEnum: AccountRole get() = AccountRole.fromName(activeRole)

    fun toCreateMap(): Map<String, Any> = mapOf(
        "userId" to userId,
        "displayName" to displayName.take(80),
        "email" to email?.take(120),
        "activeRole" to activeRole,
        "languageCode" to languageCode,
        "currencyCode" to currencyCode,
        "accountStatus" to accountStatus,
        "activeBusinessId" to activeBusinessId,
        "loyaltyPoints" to loyaltyPoints,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class BusinessRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val name: String = "",
    val category: String = BusinessCategory.CAFE.name,
    val branchCount: Long = 1L,
    val subscriptionTier: String = SubscriptionTier.PREMIUM.name,
    val approvalStatus: String = ApprovalStatus.APPROVED.name,
    val address: String = "",
    val phone: String = "",
    val latitude: Double = 7.6739,
    val longitude: Double = 36.8344,
    val storefrontTheme: String? = "FOREST_GOLD",
    val storefrontHeadline: String? = null,
    val openingHours: String? = "07:00 - 22:00",
    val orderingEnabled: Boolean = true,
    val bookingEnabled: Boolean = true,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val categoryEnum: BusinessCategory get() = BusinessCategory.fromName(category)
    val tierEnum: SubscriptionTier get() = SubscriptionTier.fromName(subscriptionTier)
    val approvalEnum: ApprovalStatus get() = ApprovalStatus.fromName(approvalStatus)

    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "name" to name.take(120),
        "category" to category,
        "branchCount" to branchCount,
        "subscriptionTier" to subscriptionTier,
        "approvalStatus" to approvalStatus,
        "address" to address.take(240),
        "phone" to phone.take(40),
        "latitude" to latitude,
        "longitude" to longitude,
        "storefrontTheme" to storefrontTheme?.take(60),
        "storefrontHeadline" to storefrontHeadline?.take(200),
        "openingHours" to openingHours?.take(120),
        "orderingEnabled" to orderingEnabled,
        "bookingEnabled" to bookingEnabled,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class BranchRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val name: String = "",
    val address: String = "",
    val latitude: Double = 7.6739,
    val longitude: Double = 36.8344,
    val active: Boolean = true,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "name" to name.take(120),
        "address" to address.take(240),
        "latitude" to latitude,
        "longitude" to longitude,
        "active" to active,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class CatalogItemRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val branchId: String? = null,
    val itemType: String = ItemType.PRODUCT.name,
    val categoryName: String = "",
    val name: String = "",
    val description: String? = null,
    val priceEtb: Double = 0.0,
    val sku: String = "",
    val stockQty: Long = 0L,
    val lowStockThreshold: Long = 5L,
    val variantsText: String? = null,
    val addonsText: String? = null,
    val available: Boolean = true,
    val approved: Boolean = true,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val itemTypeEnum: ItemType get() = ItemType.fromName(itemType)
    val isLowStock: Boolean get() = itemType == ItemType.PRODUCT.name && stockQty <= lowStockThreshold

    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "branchId" to branchId,
        "itemType" to itemType,
        "categoryName" to categoryName.take(80),
        "name" to name.take(140),
        "description" to description?.take(500),
        "priceEtb" to priceEtb,
        "sku" to sku.take(64),
        "stockQty" to stockQty,
        "lowStockThreshold" to lowStockThreshold,
        "variantsText" to variantsText?.take(200),
        "addonsText" to addonsText?.take(200),
        "available" to available,
        "approved" to approved,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class OrderRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val branchId: String? = null,
    val orderType: String = OrderType.RESTAURANT.name,
    val customerName: String = "",
    val tableOrRoomRef: String? = null,
    val itemsSummary: String = "",
    val totalEtb: Double = 0.0,
    val status: String = OrderStatus.PENDING.name,
    val paymentMethod: String = PaymentMethod.TELEBIRR.name,
    val paymentStatus: String = PaymentStatus.PENDING_VERIFICATION.name,
    val txReference: String? = null,
    val deliveryAgentName: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val orderTypeEnum: OrderType get() = OrderType.fromName(orderType)
    val statusEnum: OrderStatus get() = OrderStatus.fromName(status)
    val paymentMethodEnum: PaymentMethod get() = PaymentMethod.fromName(paymentMethod)
    val paymentStatusEnum: PaymentStatus get() = PaymentStatus.fromName(paymentStatus)

    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "branchId" to branchId,
        "orderType" to orderType,
        "customerName" to customerName.take(120),
        "tableOrRoomRef" to tableOrRoomRef?.take(80),
        "itemsSummary" to itemsSummary.take(500),
        "totalEtb" to totalEtb,
        "status" to status,
        "paymentMethod" to paymentMethod,
        "paymentStatus" to paymentStatus,
        "txReference" to txReference?.take(120),
        "deliveryAgentName" to deliveryAgentName?.take(100),
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class QrCodeRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val targetType: String = QrTargetType.TABLE.name,
    val label: String = "",
    val destinationUri: String = "",
    val scanCount: Long = 0L,
    val active: Boolean = true,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val targetTypeEnum: QrTargetType get() = QrTargetType.fromName(targetType)

    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "targetType" to targetType,
        "label" to label.take(100),
        "destinationUri" to destinationUri.take(300),
        "scanCount" to scanCount,
        "active" to active,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class MarketingCampaignRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val title: String = "",
    val promoCode: String = "",
    val discountPercent: Long = 10L,
    val loyaltyPointsBonus: Long = 25L,
    val channel: String = CampaignChannel.IN_APP.name,
    val status: String = CampaignStatus.ACTIVE.name,
    val redemptionsCount: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "title" to title.take(120),
        "promoCode" to promoCode.take(40),
        "discountPercent" to discountPercent,
        "loyaltyPointsBonus" to loyaltyPointsBonus,
        "channel" to channel,
        "status" to status,
        "redemptionsCount" to redemptionsCount,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class EmployeeRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val branchId: String? = null,
    val fullName: String = "",
    val role: String = AccountRole.EMPLOYEE.name,
    val phone: String = "",
    val shiftStatus: String = ShiftStatus.ON_SHIFT.name,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val roleEnum: AccountRole get() = AccountRole.fromName(role)
    val shiftEnum: ShiftStatus get() = ShiftStatus.fromName(shiftStatus)

    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "branchId" to branchId,
        "fullName" to fullName.take(100),
        "role" to role,
        "phone" to phone.take(40),
        "shiftStatus" to shiftStatus,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class SupportTicketRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val subject: String = "",
    val message: String = "",
    val priority: String = TicketPriority.MEDIUM.name,
    val status: String = TicketStatus.OPEN.name,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "subject" to subject.take(140),
        "message" to message.take(1000),
        "priority" to priority,
        "status" to status,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class AuditLogRecord(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val actorUid: String = "",
    val actorRole: String = "",
    val action: String = "",
    val targetType: String = "",
    val targetId: String = "",
    val details: String = "",
    @ServerTimestamp val createdAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "actorUid" to actorUid,
        "actorRole" to actorRole.take(60),
        "action" to action.take(120),
        "targetType" to targetType.take(60),
        "targetId" to targetId.take(128),
        "details" to details.take(500),
        "createdAt" to FieldValue.serverTimestamp()
    )
}

@Keep
@IgnoreExtraProperties
data class PublicMarketplaceListing(
    @DocumentId val id: String = "",
    val ownerId: String = "",
    val businessId: String = "",
    val businessName: String = "",
    val category: String = BusinessCategory.CAFE.name,
    val itemType: String = ItemType.PRODUCT.name,
    val title: String = "",
    val description: String? = null,
    val priceEtb: Double = 0.0,
    val latitude: Double = 7.6739,
    val longitude: Double = 36.8344,
    val city: String = "Jimma",
    val available: Boolean = true,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toCreateMap(): Map<String, Any> = mapOf(
        "ownerId" to ownerId,
        "businessId" to businessId,
        "businessName" to businessName.take(120),
        "category" to category,
        "itemType" to itemType,
        "title" to title.take(140),
        "description" to description?.take(500),
        "priceEtb" to priceEtb,
        "latitude" to latitude,
        "longitude" to longitude,
        "city" to city.take(80),
        "available" to available,
        "createdAt" to FieldValue.serverTimestamp(),
        "updatedAt" to FieldValue.serverTimestamp()
    ).filterValues { it != null } as Map<String, Any>
}

@Keep
@IgnoreExtraProperties
data class ProductCategoryRecord(
    @DocumentId val id: String = "",
    val businessId: String = "",
    val name: String = "",
    val sortOrder: Int = 0
)

@Keep
@IgnoreExtraProperties
data class CustomerRecord(
    @DocumentId val id: String = "",
    val tenantId: String = "",
    val fullName: String = "",
    val phone: String? = null,
    val email: String? = null,
    val loyaltyPoints: Long = 0L
)

@Keep
@IgnoreExtraProperties
data class ReportsSummaryRecord(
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
