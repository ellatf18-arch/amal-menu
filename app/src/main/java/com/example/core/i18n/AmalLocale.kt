package com.example.core.i18n

import java.text.NumberFormat
import java.util.Locale

enum class AmalLanguage(val code: String, val nativeName: String) {
    EN("EN", "English"),
    AM("AM", "አማርኛ"),
    OM("OM", "Afaan Oromo");

    companion object {
        fun fromCode(code: String): AmalLanguage =
            entries.firstOrNull { it.code.equals(code, ignoreCase = true) } ?: EN
    }
}

enum class AmalCurrency(val code: String, val symbol: String, val rateFromEtb: Double) {
    ETB("ETB", "ETB", 1.0),
    USD("USD", "$", 0.0082),
    EUR("EUR", "€", 0.0076);

    companion object {
        fun fromCode(code: String): AmalCurrency =
            entries.firstOrNull { it.code.equals(code, ignoreCase = true) } ?: ETB
    }
}

fun formatMoney(amountEtb: Double, currency: AmalCurrency): String {
    val converted = amountEtb * currency.rateFromEtb
    val nf = NumberFormat.getNumberInstance(Locale.US).apply {
        minimumFractionDigits = 2
        maximumFractionDigits = 2
    }
    return "${currency.symbol} ${nf.format(converted)}"
}

object AmalStrings {
    fun get(key: String, lang: AmalLanguage): String {
        return when (lang) {
            AmalLanguage.EN -> en[key] ?: key
            AmalLanguage.AM -> am[key] ?: en[key] ?: key
            AmalLanguage.OM -> om[key] ?: en[key] ?: key
        }
    }

    private val en = mapOf(
        "brand_name" to "AMAL",
        "brand_tagline" to "ONE PLATFORM. INFINITE POSSIBILITIES.",
        "nav_dashboard" to "Workspace",
        "nav_marketplace" to "Market & Map",
        "nav_operations" to "Operations",
        "nav_growth" to "Growth & AI",
        "sign_in_google" to "Sign in with Google",
        "sign_out" to "Sign Out",
        "switch_role" to "Switch Role / Dashboard",
        "register_business" to "Register Business",
        "orders_bookings" to "Orders & Bookings",
        "qr_studio" to "QR Studio",
        "storefront" to "Storefront Builder",
        "inventory" to "Catalog & Inventory",
        "marketing" to "Marketing & Loyalty",
        "payments" to "Payments & Finance",
        "subscriptions" to "Subscriptions",
        "employees" to "Staff & Delivery",
        "admin" to "Platform Admin",
        "intelligence" to "AMAL Intelligence",
        "jimma_hub" to "Jimma, Ethiopia Hub",
        "checkout" to "Place Order / Booking",
        "empty_state_hint" to "Add your first record to activate live operations."
    )

    private val am = mapOf(
        "brand_name" to "አማል (AMAL)",
        "brand_tagline" to "አንድ መድረክ። ማለቂያ የሌላቸው እድሎች።",
        "nav_dashboard" to "ዳሽቦርድ",
        "nav_marketplace" to "ገበያ እና ካርታ",
        "nav_operations" to "ስራዎች",
        "nav_growth" to "እድገት እና AI",
        "sign_in_google" to "በGoogle ይግቡ",
        "sign_out" to "ውጣ",
        "switch_role" to "ሚና ይቀይሩ",
        "register_business" to "ንግድ ይመዝግቡ",
        "orders_bookings" to "ትዕዛዞች እና ቦታ ማስያዝ",
        "qr_studio" to "QR ስቱዲዮ",
        "storefront" to "የመደብር ገንቢ",
        "inventory" to "ምርቶች እና ክምችት",
        "marketing" to "ማስታወቂያ እና ታማኝነት",
        "payments" to "ክፍያዎች እና ፋይናንስ",
        "subscriptions" to "የደንበኝነት ዕቅዶች",
        "employees" to "ሰራተኞች እና አቅርቦት",
        "admin" to "የመድረክ አስተዳደር",
        "intelligence" to "AMAL ብልህነት",
        "jimma_hub" to "ጅማ፣ ኢትዮጵያ",
        "checkout" to "ትዕዛዝ ይላኩ",
        "empty_state_hint" to "ቀጥታ ስራን ለመጀመር የመጀመሪያውን መረጃ ያስገቡ።"
    )

    private val om = mapOf(
        "brand_name" to "AMAL",
        "brand_tagline" to "WALTAA TOKKO. CARRAALEE DAANGAA HIN QABNE.",
        "nav_dashboard" to "Hooggansa",
        "nav_marketplace" to "Gabaa fi Kaartaa",
        "nav_operations" to "Hojiiwwan",
        "nav_growth" to "Guddina fi AI",
        "sign_in_google" to "Google waliin seeni",
        "sign_out" to "Ba'i",
        "switch_role" to "Gahee Jijjiiri",
        "register_business" to "Daldala Galmeessi",
        "orders_bookings" to "Ajaja fi Boqonnaa",
        "qr_studio" to "Istuudiyoo QR",
        "storefront" to "Ijaarsa Suuqii",
        "inventory" to "Oomisha fi Kuusaa",
        "marketing" to "Beeksisa fi Amanamummaa",
        "payments" to "Kaffaltii fi Faayinaansii",
        "subscriptions" to "Karoora Maammilaa",
        "employees" to "Hojjettoota fi Geejjibaa",
        "admin" to "Bulchiinsa Waltajjii",
        "intelligence" to "Hubannoo AMAL",
        "jimma_hub" to "Jimmaa, Itoophiyaa",
        "checkout" to "Ajaja Ergi",
        "empty_state_hint" to "Hojii kallattii jalqabuuf galmee jalqabaa dabali."
    )
}
