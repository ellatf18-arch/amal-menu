package com.example.data.local

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

@Entity(
    tableName = "local_businesses",
    indices = [Index(value = ["ownerId", "category"])]
)
data class LocalBusinessEntity(
    @PrimaryKey val id: String,
    val ownerId: String,
    val name: String,
    val category: String,
    val subscriptionTier: String,
    val approvalStatus: String,
    val address: String,
    val latitude: Double,
    val longitude: Double,
    val updatedEpochMs: Long
)

@Entity(
    tableName = "local_catalog_items",
    foreignKeys = [
        ForeignKey(
            entity = LocalBusinessEntity::class,
            parentColumns = ["id"],
            childColumns = ["businessId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [
        Index(value = ["businessId"]),
        Index(value = ["ownerId", "sku"], unique = true)
    ]
)
data class LocalCatalogItemEntity(
    @PrimaryKey val id: String,
    val ownerId: String,
    val businessId: String,
    val name: String,
    val itemType: String,
    val priceEtb: Double,
    val sku: String,
    val stockQty: Long,
    val lowStockThreshold: Long,
    val available: Boolean
)

@Entity(
    tableName = "local_orders",
    foreignKeys = [
        ForeignKey(
            entity = LocalBusinessEntity::class,
            parentColumns = ["id"],
            childColumns = ["businessId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index(value = ["businessId", "status"])]
)
data class LocalOrderEntity(
    @PrimaryKey val id: String,
    val ownerId: String,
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

@Entity(
    tableName = "local_sync_outbox",
    indices = [
        Index(value = ["ownerId", "syncStatus"]),
        Index(value = ["idempotencyKey"], unique = true)
    ]
)
data class LocalSyncOutboxEntity(
    @PrimaryKey val id: String,
    val ownerId: String,
    val tenantId: String?,
    val entityType: String,
    val entityId: String,
    val operation: String,
    val payloadJson: String,
    val idempotencyKey: String,
    val clientVersion: Int = 1,
    val syncStatus: String = "PENDING",
    val retryCount: Int = 0,
    val lastError: String? = null,
    val createdEpochMs: Long = System.currentTimeMillis(),
    val updatedEpochMs: Long = System.currentTimeMillis()
)

@Dao
interface AmalRelationalDao {
    @Query("SELECT * FROM local_businesses WHERE ownerId = :ownerId ORDER BY updatedEpochMs DESC")
    fun observeBusinesses(ownerId: String): Flow<List<LocalBusinessEntity>>

    @Query("SELECT * FROM local_catalog_items WHERE ownerId = :ownerId ORDER BY name ASC")
    fun observeCatalog(ownerId: String): Flow<List<LocalCatalogItemEntity>>

    @Query("SELECT * FROM local_orders WHERE ownerId = :ownerId ORDER BY id DESC")
    fun observeOrders(ownerId: String): Flow<List<LocalOrderEntity>>

    @Query("SELECT * FROM local_sync_outbox WHERE ownerId = :ownerId ORDER BY createdEpochMs DESC")
    fun observeOutbox(ownerId: String): Flow<List<LocalSyncOutboxEntity>>

    @Query("SELECT * FROM local_sync_outbox WHERE ownerId = :ownerId AND syncStatus IN ('PENDING', 'FAILED') ORDER BY createdEpochMs ASC")
    suspend fun getRetryableOutbox(ownerId: String): List<LocalSyncOutboxEntity>

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun enqueueOutbox(entry: LocalSyncOutboxEntity): Long

    @Query(
        "UPDATE local_sync_outbox SET syncStatus = :syncStatus, retryCount = :retryCount, lastError = :lastError, updatedEpochMs = :updatedEpochMs WHERE id = :id"
    )
    suspend fun updateOutboxStatus(
        id: String,
        syncStatus: String,
        retryCount: Int,
        lastError: String?,
        updatedEpochMs: Long
    )

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertBusinesses(items: List<LocalBusinessEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCatalogItems(items: List<LocalCatalogItemEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertOrders(items: List<LocalOrderEntity>)

    @Transaction
    suspend fun syncSnapshot(
        businesses: List<LocalBusinessEntity>,
        catalogItems: List<LocalCatalogItemEntity>,
        orders: List<LocalOrderEntity>
    ) {
        upsertBusinesses(businesses)
        upsertCatalogItems(catalogItems)
        upsertOrders(orders)
    }
}

@Database(
    entities = [
        LocalBusinessEntity::class,
        LocalCatalogItemEntity::class,
        LocalOrderEntity::class,
        LocalSyncOutboxEntity::class
    ],
    version = 2,
    exportSchema = false
)
abstract class AmalRoomDatabase : RoomDatabase() {
    abstract fun amalDao(): AmalRelationalDao

    companion object {
        @Volatile
        private var INSTANCE: AmalRoomDatabase? = null

        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `local_sync_outbox` (
                        `id` TEXT NOT NULL,
                        `ownerId` TEXT NOT NULL,
                        `tenantId` TEXT,
                        `entityType` TEXT NOT NULL,
                        `entityId` TEXT NOT NULL,
                        `operation` TEXT NOT NULL,
                        `payloadJson` TEXT NOT NULL,
                        `idempotencyKey` TEXT NOT NULL,
                        `clientVersion` INTEGER NOT NULL,
                        `syncStatus` TEXT NOT NULL,
                        `retryCount` INTEGER NOT NULL,
                        `lastError` TEXT,
                        `createdEpochMs` INTEGER NOT NULL,
                        `updatedEpochMs` INTEGER NOT NULL,
                        PRIMARY KEY(`id`)
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS `index_local_sync_outbox_ownerId_syncStatus` ON `local_sync_outbox` (`ownerId`, `syncStatus`)"
                )
                db.execSQL(
                    "CREATE UNIQUE INDEX IF NOT EXISTS `index_local_sync_outbox_idempotencyKey` ON `local_sync_outbox` (`idempotencyKey`)"
                )
            }
        }

        fun getInstance(context: Context): AmalRoomDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    AmalRoomDatabase::class.java,
                    "amal_enterprise_local.db"
                )
                    .addMigrations(MIGRATION_1_2)
                    .fallbackToDestructiveMigration(dropAllTables = true)
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
