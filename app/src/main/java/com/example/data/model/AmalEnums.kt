package com.example.data.model

enum class AccountRole(
    val title: String,
    val dashboardSubtitle: String,
    val isExecutiveOrAdmin: Boolean = false,
    val isHospitality: Boolean = false,
    val isCommerceOrFood: Boolean = false,
    val isStaffOps: Boolean = false
) {
    PLATFORM_SUPER_ADMIN("Platform Super Admin", "Global Governance, Tenant Approvals & Security", isExecutiveOrAdmin = true),
    PLATFORM_ADMIN("Platform Administrator", "Merchant Approvals, Categories & Audits", isExecutiveOrAdmin = true),
    CORPORATE_OWNER("Corporate Owner", "Multi-Business Group & Consolidated Finance", isExecutiveOrAdmin = true),
    GENERAL_MANAGER("General Manager", "Cross-Branch KPIs, Staff & Operations", isExecutiveOrAdmin = true),
    HOTEL_OWNER("Hotel Owner", "Hospitality Portfolio, Rooms & Revenue", isHospitality = true),
    HOTEL_MANAGER("Hotel Manager", "Reservations, Occupancy & Front Desk", isHospitality = true),
    RECEPTIONIST("Receptionist", "Check-In, Check-Out & Room Service", isHospitality = true, isStaffOps = true),
    RESTAURANT_OWNER("Restaurant Owner", "F&B Menu, Tables, QR & Profitability", isCommerceOrFood = true),
    RESTAURANT_MANAGER("Restaurant Manager", "Floor Service, Kitchen SLA & Stock", isCommerceOrFood = true),
    CAFE_OWNER("Café & Bakery Owner", "Coffee House, Fresh Pastry & Counter POS", isCommerceOrFood = true),
    BUSINESS_OWNER("Business Owner", "Unified Operations, Storefront & Growth", isCommerceOrFood = true),
    BRANCH_MANAGER("Branch Manager", "Branch Operations, Stock & Local Team", isCommerceOrFood = true),
    MERCHANT("Merchant", "Marketplace Catalog, Fulfillment & Settlements", isCommerceOrFood = true),
    EMPLOYEE("Employee", "Assigned Branch Tasks & Daily Operations", isStaffOps = true),
    CASHIER("Cashier", "POS Checkout, Telebirr/CBE Birr & Receipts", isStaffOps = true),
    KITCHEN_STAFF("Kitchen Staff", "Live Kitchen Display & Preparation Queue", isStaffOps = true),
    DELIVERY_MANAGER("Delivery Manager", "Jimma Dispatch Fleet, Routes & SLA", isStaffOps = true),
    DELIVERY_AGENT("Delivery Agent", "Active Drops, Route Map & Handover", isStaffOps = true),
    FINANCE_OFFICER("Finance Officer", "Ledger, Reconciliation & Settlements", isExecutiveOrAdmin = true),
    MARKETING_MANAGER("Marketing Manager", "Campaigns, Coupons, Loyalty & Growth", isCommerceOrFood = true),
    SUPPORT_AGENT("Customer Support", "Tickets, Escalations & Resolution SLA", isStaffOps = true),
    CUSTOMER("Customer", "Jimma Marketplace, QR Ordering & Bookings");

    companion object {
        fun fromName(raw: String?): AccountRole =
            entries.firstOrNull { it.name == raw } ?: CUSTOMER

        val selfAssignableRoles: List<AccountRole>
            get() = entries.filter { it != PLATFORM_ADMIN && it != PLATFORM_SUPER_ADMIN }
    }
}

enum class BusinessCategory(val label: String, val defaultOrderType: OrderType) {
    HOTEL("Hotel & Resort", OrderType.HOTEL),
    RESTAURANT("Restaurant", OrderType.RESTAURANT),
    CAFE("Coffee House & Café", OrderType.RESTAURANT),
    BAKERY("Bakery & Pastry", OrderType.RESTAURANT),
    JUICE("Juice & Beverage", OrderType.RESTAURANT),
    FAST_FOOD("Fast Food", OrderType.RESTAURANT),
    RETAIL("Retail Shop", OrderType.MARKETPLACE),
    GROCERY("Grocery Store", OrderType.MARKETPLACE),
    SERVICE("Service Business", OrderType.SERVICE);

    companion object {
        fun fromName(raw: String?): BusinessCategory =
            entries.firstOrNull { it.name == raw } ?: CAFE
    }
}

enum class SubscriptionTier(val label: String) {
    STANDARD("STANDARD"),
    PREMIUM("PREMIUM"),
    PREMIUM_PLUS("PREMIUM++");

    companion object {
        fun fromName(raw: String?): SubscriptionTier =
            entries.firstOrNull { it.name == raw } ?: STANDARD
    }
}

enum class ApprovalStatus {
    PENDING, APPROVED, SUSPENDED;
    companion object {
        fun fromName(raw: String?): ApprovalStatus =
            entries.firstOrNull { it.name == raw } ?: PENDING
    }
}

enum class ItemType {
    PRODUCT, SERVICE, ROOM;
    companion object {
        fun fromName(raw: String?): ItemType =
            entries.firstOrNull { it.name == raw } ?: PRODUCT
    }
}

enum class OrderType {
    RESTAURANT, HOTEL, MARKETPLACE, SERVICE;
    companion object {
        fun fromName(raw: String?): OrderType =
            entries.firstOrNull { it.name == raw } ?: RESTAURANT
    }
}

enum class OrderStatus(val label: String) {
    PENDING("Pending"),
    CONFIRMED("Confirmed"),
    PREPARING("Preparing"),
    READY("Ready"),
    OUT_FOR_DELIVERY("Out for Delivery"),
    COMPLETED("Completed"),
    CANCELLED("Cancelled");

    val isTerminal: Boolean get() = this == COMPLETED || this == CANCELLED

    companion object {
        fun fromName(raw: String?): OrderStatus =
            entries.firstOrNull { it.name == raw } ?: PENDING
    }
}

enum class PaymentMethod(val label: String) {
    TELEBIRR("Telebirr (Server Verified)"),
    CBE_BIRR("CBE Birr (Server Verified)"),
    CHAPA("Chapa Checkout (Server Verified)"),
    BANK_TRANSFER("Bank Transfer"),
    CASH("Cash on Handover");

    companion object {
        fun fromName(raw: String?): PaymentMethod =
            entries.firstOrNull { it.name == raw } ?: TELEBIRR
    }
}

enum class PaymentStatus(val label: String) {
    UNPAID("Unpaid"),
    PENDING_VERIFICATION("Pending Verification"),
    RECORDED("Recorded"),
    REFUNDED("Refunded");

    companion object {
        fun fromName(raw: String?): PaymentStatus =
            entries.firstOrNull { it.name == raw } ?: PENDING_VERIFICATION
    }
}

enum class QrTargetType(val label: String) {
    TABLE("Restaurant Table"),
    MENU("Digital Menu"),
    ROOM("Hotel Room"),
    PRODUCT("Product Page"),
    STOREFRONT("Business Storefront"),
    BOOKING("Booking Page"),
    SERVICE("Service Page");

    companion object {
        fun fromName(raw: String?): QrTargetType =
            entries.firstOrNull { it.name == raw } ?: TABLE
    }
}

enum class CampaignChannel {
    IN_APP, WHATSAPP, SMS, EMAIL;
    companion object {
        fun fromName(raw: String?): CampaignChannel =
            entries.firstOrNull { it.name == raw } ?: IN_APP
    }
}

enum class CampaignStatus {
    DRAFT, ACTIVE, PAUSED, ENDED;
    companion object {
        fun fromName(raw: String?): CampaignStatus =
            entries.firstOrNull { it.name == raw } ?: ACTIVE
    }
}

enum class ShiftStatus {
    ON_SHIFT, OFF_SHIFT, ON_LEAVE;
    companion object {
        fun fromName(raw: String?): ShiftStatus =
            entries.firstOrNull { it.name == raw } ?: ON_SHIFT
    }
}

enum class TicketPriority {
    LOW, MEDIUM, HIGH, URGENT;
    companion object {
        fun fromName(raw: String?): TicketPriority =
            entries.firstOrNull { it.name == raw } ?: MEDIUM
    }
}

enum class TicketStatus {
    OPEN, IN_PROGRESS, RESOLVED, CLOSED;
    companion object {
        fun fromName(raw: String?): TicketStatus =
            entries.firstOrNull { it.name == raw } ?: OPEN
    }
}
