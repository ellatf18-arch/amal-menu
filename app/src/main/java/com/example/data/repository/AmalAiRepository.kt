package com.example.data.repository

import android.util.Log
import com.example.data.model.BusinessRecord
import com.example.data.model.CatalogItemRecord
import com.example.data.model.OrderRecord
import com.example.data.model.OrderStatus
import com.google.firebase.Firebase
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.Schema
import com.google.firebase.ai.type.generationConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

data class AmalAiInsight(
    val executiveSummary: String,
    val topOpportunity: String,
    val inventoryRiskAlert: String,
    val marketingIdea: String,
    val demandForecast: String,
    val generatedByAi: Boolean
)

class AmalAiRepository {
    private val insightSchema = Schema.obj(
        properties = mapOf(
            "executiveSummary" to Schema.string("Concise 2-sentence operational & sales summary in ETB."),
            "topOpportunity" to Schema.string("Highest ROI business or cross-sell opportunity."),
            "inventoryRiskAlert" to Schema.string("Specific low-stock or capacity action item."),
            "marketingIdea" to Schema.string("Actionable Jimma-tailored campaign or promo idea."),
            "demandForecast" to Schema.string("Short-term demand prediction across hospitality, F&B, and retail.")
        )
    )

    private val model by lazy {
        Firebase.ai.generativeModel(
            modelName = "gemini-3.8-flash",
            generationConfig = generationConfig {
                responseMimeType = "application/json"
                responseSchema = insightSchema
            }
        )
    }

    suspend fun generateBusinessInsights(
        businesses: List<BusinessRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>,
        languageCode: String
    ): Result<AmalAiInsight> {
        val totalRevenueEtb = orders.filter { it.status != OrderStatus.CANCELLED.name }.sumOf { it.totalEtb }
        val lowStockItems = catalog.filter { it.isLowStock }
        val activeOrders = orders.count { !it.statusEnum.isTerminal }

        val prompt = buildString {
            appendLine("You are AMAL Intelligence, an enterprise operations advisor for businesses in Jimma, Ethiopia.")
            appendLine("Respond in language code '$languageCode' (EN=English, AM=Amharic, OM=Afaan Oromo).")
            appendLine("Tenant portfolio: ${businesses.size} businesses (${businesses.joinToString { "${it.name} [${it.category}]" }}).")
            appendLine("Catalog: ${catalog.size} items, ${lowStockItems.size} low stock (${lowStockItems.joinToString { "${it.name}: ${it.stockQty} left" }}).")
            appendLine("Orders: ${orders.size} total, $activeOrders active, ${"%.2f".format(totalRevenueEtb)} ETB gross volume.")
            appendLine("Generate concrete, practical insights grounded strictly in these operational metrics.")
        }

        return try {
            val response = withTimeout(60_000L) {
                model.generateContent(prompt)
            }
            val rawJson = response.text ?: throw IllegalStateException("AI returned an empty response.")
            val json = JSONObject(rawJson)
            Result.success(
                AmalAiInsight(
                    executiveSummary = json.optString("executiveSummary"),
                    topOpportunity = json.optString("topOpportunity"),
                    inventoryRiskAlert = json.optString("inventoryRiskAlert"),
                    marketingIdea = json.optString("marketingIdea"),
                    demandForecast = json.optString("demandForecast"),
                    generatedByAi = true
                )
            )
        } catch (e: TimeoutCancellationException) {
            Log.e(TAG, "AMAL Intelligence timed out", e)
            Result.failure(Exception("AMAL Intelligence timed out after 60s. Showing deterministic fallback."))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "AMAL Intelligence request failed", e)
            Result.failure(e)
        }
    }

    fun buildDeterministicFallback(
        businesses: List<BusinessRecord>,
        catalog: List<CatalogItemRecord>,
        orders: List<OrderRecord>
    ): AmalAiInsight {
        val totalEtb = orders.filter { it.status != OrderStatus.CANCELLED.name }.sumOf { it.totalEtb }
        val lowStock = catalog.filter { it.isLowStock }
        val pendingCount = orders.count { it.status == OrderStatus.PENDING.name || it.status == OrderStatus.PREPARING.name }
        return AmalAiInsight(
            executiveSummary = "Tracking ${businesses.size} active businesses and ${orders.size} orders totaling ${"%.2f".format(totalEtb)} ETB across Jimma operations.",
            topOpportunity = if (businesses.any { it.category == "HOTEL" }) {
                "Bundle Aba Jifar room bookings with Kaffa morning coffee QR room-service upsells."
            } else {
                "Promote QR table & storefront quick-orders during peak 08:00-11:00 and 17:00-20:00 hours."
            },
            inventoryRiskAlert = if (lowStock.isNotEmpty()) {
                "Restock alert: ${lowStock.joinToString { "${it.name} (${it.stockQty} left)" }}."
            } else {
                "All ${catalog.size} catalog SKUs are above safety thresholds."
            },
            marketingIdea = "Launch a 15% loyalty promo code for repeat Telebirr / CBE Birr QR orders.",
            demandForecast = "$pendingCount active tickets in progress; prepare high-demand beverage and pastry stock for afternoon rush.",
            generatedByAi = false
        )
    }

    private companion object {
        const val TAG = "AmalAiRepository"
    }
}
