package com.example.core.security

import com.example.data.model.SubscriptionTier

enum class AmalFeature {
    BASIC_STOREFRONT,
    PRODUCTS_AND_CATEGORIES,
    QR_CODES,
    BASIC_ORDERS,
    ESSENTIAL_REPORTS,
    ADVANCED_STOREFRONT,
    MARKETING_CAMPAIGNS,
    COUPONS_AND_LOYALTY,
    INVENTORY_ALERTS,
    EMPLOYEE_MANAGEMENT,
    ADVANCED_ANALYTICS,
    MULTI_BRANCH_UNLIMITED,
    CORPORATE_MANAGEMENT,
    GRANULAR_PERMISSIONS,
    BUSINESS_AUTOMATION_AI,
    CONSOLIDATED_FINANCE
}

data class PlanConfiguration(
    val tier: SubscriptionTier,
    val title: String,
    val monthlyPriceEtb: Double?, // Null when configurable by platform admin
    val trialDays: Int,
    val maxBranches: Int,
    val maxProducts: Int,
    val features: Set<AmalFeature>
)

object EntitlementEngine {
    val defaultPlans: Map<SubscriptionTier, PlanConfiguration> = mapOf(
        SubscriptionTier.STANDARD to PlanConfiguration(
            tier = SubscriptionTier.STANDARD,
            title = "STANDARD",
            monthlyPriceEtb = null,
            trialDays = 14,
            maxBranches = 1,
            maxProducts = 100,
            features = setOf(
                AmalFeature.BASIC_STOREFRONT,
                AmalFeature.PRODUCTS_AND_CATEGORIES,
                AmalFeature.QR_CODES,
                AmalFeature.BASIC_ORDERS,
                AmalFeature.ESSENTIAL_REPORTS
            )
        ),
        SubscriptionTier.PREMIUM to PlanConfiguration(
            tier = SubscriptionTier.PREMIUM,
            title = "PREMIUM",
            monthlyPriceEtb = null,
            trialDays = 14,
            maxBranches = 3,
            maxProducts = 1000,
            features = setOf(
                AmalFeature.BASIC_STOREFRONT,
                AmalFeature.PRODUCTS_AND_CATEGORIES,
                AmalFeature.QR_CODES,
                AmalFeature.BASIC_ORDERS,
                AmalFeature.ESSENTIAL_REPORTS,
                AmalFeature.ADVANCED_STOREFRONT,
                AmalFeature.MARKETING_CAMPAIGNS,
                AmalFeature.COUPONS_AND_LOYALTY,
                AmalFeature.INVENTORY_ALERTS,
                AmalFeature.EMPLOYEE_MANAGEMENT,
                AmalFeature.ADVANCED_ANALYTICS
            )
        ),
        SubscriptionTier.PREMIUM_PLUS to PlanConfiguration(
            tier = SubscriptionTier.PREMIUM_PLUS,
            title = "PREMIUM++",
            monthlyPriceEtb = null,
            trialDays = 30,
            maxBranches = 500,
            maxProducts = 100000,
            features = AmalFeature.entries.toSet()
        )
    )

    fun canAccess(tier: SubscriptionTier, feature: AmalFeature): Boolean {
        return defaultPlans[tier]?.features?.contains(feature) == true
    }

    fun maxBranches(tier: SubscriptionTier): Int {
        return defaultPlans[tier]?.maxBranches ?: 1
    }
}
