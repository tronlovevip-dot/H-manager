package com.nitro.hotspot.data.local

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.data.model.SyncRelayLifecycleStatus
import com.nitro.hotspot.data.model.UsedVoucherRecord
import com.nitro.hotspot.data.model.UsedVoucherSessionRecord
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.data.model.UserMyPrizeRecord
import com.nitro.hotspot.data.model.WheelWinnerRecord
import com.nitro.hotspot.data.model.WinnerCloudDeleteStatus
import com.nitro.hotspot.data.model.WinnerTombstoneRecord
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "used_vouchers")
data class UsedVoucherEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "voucher_code")
    val voucherCode: String,
    @ColumnInfo(name = "masked_code")
    val maskedCode: String,
    @ColumnInfo(name = "package_name")
    val packageName: String,
    @ColumnInfo(name = "speed_profile")
    val speedProfile: String,
    @ColumnInfo(name = "status")
    val status: String, // ACTIVE, EXHAUSTED, ENDED
    @ColumnInfo(name = "first_login_at_millis")
    val firstLoginAtMillis: Long,
    @ColumnInfo(name = "last_used_at_millis")
    val lastUsedAtMillis: Long,
    @ColumnInfo(name = "total_bytes_used")
    val totalBytesUsed: Long,
    @ColumnInfo(name = "download_bytes_used")
    val downloadBytesUsed: Long,
    @ColumnInfo(name = "upload_bytes_used")
    val uploadBytesUsed: Long,
    @ColumnInfo(name = "remain_bytes")
    val remainBytes: Long,
    @ColumnInfo(name = "sessions_count")
    val sessionsCount: Int
) {
    fun toDomain(): UsedVoucherRecord = UsedVoucherRecord(
        id = id,
        voucherCode = voucherCode,
        maskedCode = maskedCode,
        packageName = packageName,
        speedProfile = speedProfile,
        status = runCatching { UsedVoucherStatus.valueOf(status) }.getOrDefault(UsedVoucherStatus.ENDED),
        firstLoginAtMillis = firstLoginAtMillis,
        lastUsedAtMillis = lastUsedAtMillis,
        totalBytesUsed = totalBytesUsed,
        downloadBytesUsed = downloadBytesUsed,
        uploadBytesUsed = uploadBytesUsed,
        remainBytes = remainBytes,
        sessionsCount = sessionsCount
    )
}

@Entity(
    tableName = "used_voucher_sessions",
    indices = [Index(value = ["voucher_code"])]
)
data class UsedVoucherSessionEntity(
    @PrimaryKey
    @ColumnInfo(name = "session_id")
    val sessionId: String,
    @ColumnInfo(name = "voucher_code")
    val voucherCode: String,
    @ColumnInfo(name = "speed_profile")
    val speedProfile: String,
    @ColumnInfo(name = "login_at_millis")
    val loginAtMillis: Long,
    @ColumnInfo(name = "ended_at_millis")
    val endedAtMillis: Long? = null,
    @ColumnInfo(name = "bytes_used")
    val bytesUsed: Long = 0L,
    @ColumnInfo(name = "download_bytes")
    val downloadBytes: Long = 0L,
    @ColumnInfo(name = "upload_bytes")
    val uploadBytes: Long = 0L,
    @ColumnInfo(name = "duration_seconds")
    val durationSeconds: Long = 0L
) {
    fun toDomain(): UsedVoucherSessionRecord = UsedVoucherSessionRecord(
        sessionId = sessionId,
        voucherCode = voucherCode,
        speedProfile = speedProfile,
        loginAtMillis = loginAtMillis,
        endedAtMillis = endedAtMillis,
        bytesUsed = bytesUsed,
        downloadBytes = downloadBytes,
        uploadBytes = uploadBytes,
        durationSeconds = durationSeconds
    )
}

@Entity(
    tableName = "prize_vouchers",
    indices = [Index(value = ["code_hash"], unique = true)]
)
data class PrizeVoucherEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "code_encrypted")
    val codeEncrypted: String,
    @ColumnInfo(name = "code_hash")
    val codeHash: String,
    @ColumnInfo(name = "masked_code")
    val maskedCode: String,
    @ColumnInfo(name = "speed_profile")
    val speedProfile: String,
    @ColumnInfo(name = "status")
    val status: String, // AVAILABLE, ASSIGNED, DELIVERED, DISABLED
    @ColumnInfo(name = "assigned_to_uid")
    val assignedToUid: String? = null,
    @ColumnInfo(name = "assigned_to_name")
    val assignedToName: String? = null,
    @ColumnInfo(name = "created_at_millis")
    val createdAtMillis: Long,
    @ColumnInfo(name = "assigned_at_millis")
    val assignedAtMillis: Long? = null,
    @ColumnInfo(name = "notes")
    val notes: String = "",
    @ColumnInfo(name = "prize_category", defaultValue = "'GAME_PRIZE'")
    val prizeCategory: String = "GAME_PRIZE"
) {
    fun toDomain(): PrizeVoucherRecord = PrizeVoucherRecord(
        id = id,
        codeEncrypted = codeEncrypted,
        codeHash = codeHash,
        maskedCode = maskedCode,
        speedProfile = speedProfile,
        status = status,
        assignedToUid = assignedToUid,
        assignedToName = assignedToName,
        createdAtMillis = createdAtMillis,
        assignedAtMillis = assignedAtMillis,
        notes = notes,
        prizeCategory = prizeCategory
    )
}

@Entity(tableName = "wheel_winners")
data class WheelWinnerEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "user_name")
    val userName: String,
    @ColumnInfo(name = "user_phone")
    val userPhone: String,
    @ColumnInfo(name = "source_voucher")
    val sourceVoucher: String,
    @ColumnInfo(name = "source_profile")
    val sourceProfile: String,
    @ColumnInfo(name = "prize_code_masked")
    val prizeCodeMasked: String,
    @ColumnInfo(name = "prize_profile")
    val prizeProfile: String,
    @ColumnInfo(name = "game_type_raw")
    val gameTypeRaw: String = "WHEEL",
    @ColumnInfo(name = "won_at_millis")
    val wonAtMillis: Long,
    @ColumnInfo(name = "delivery_status")
    val deliveryStatus: String = "DELIVERED"
) {
    fun toDomain(): WheelWinnerRecord = WheelWinnerRecord(
        id = id,
        uid = uid,
        userName = userName,
        userPhone = userPhone,
        sourceVoucher = sourceVoucher,
        sourceProfile = sourceProfile,
        prizeCodeMasked = prizeCodeMasked,
        prizeProfile = prizeProfile,
        gameTypeRaw = gameTypeRaw,
        wonAtMillis = wonAtMillis,
        deliveryStatus = deliveryStatus
    )
}

@Entity(tableName = "local_customers")
data class LocalCustomerEntity(
    @PrimaryKey
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "full_name")
    val fullName: String,
    @ColumnInfo(name = "email")
    val email: String,
    @ColumnInfo(name = "phone")
    val phone: String,
    @ColumnInfo(name = "avatar_data")
    val avatarData: String = "",
    @ColumnInfo(name = "role")
    val role: String = "user",
    @ColumnInfo(name = "is_deleted")
    val isDeleted: Boolean = false,
    @ColumnInfo(name = "remaining_attempts")
    val remainingAttempts: Int = 3,
    @ColumnInfo(name = "total_attempts")
    val totalAttempts: Int = 3,
    @ColumnInfo(name = "active_voucher")
    val activeVoucher: String = "",
    @ColumnInfo(name = "bytes_used_total")
    val bytesUsedTotal: Long = 0L,
    @ColumnInfo(name = "remain_bytes_total")
    val remainBytesTotal: Long = 0L,
    @ColumnInfo(name = "used_vouchers_count")
    val usedVouchersCount: Int = 0,
    @ColumnInfo(name = "created_at_millis")
    val createdAtMillis: Long = 0L,
    @ColumnInfo(name = "last_synced_at_millis")
    val lastSyncedAtMillis: Long = 0L,
    @ColumnInfo(name = "sync_status")
    val syncStatus: String = SyncRelayLifecycleStatus.LOCAL_SAVED.name,
    @ColumnInfo(name = "device_hash", defaultValue = "''")
    val deviceHash: String = ""
) {
    fun toDomain(): LocalCustomerRecord = LocalCustomerRecord(
        uid = uid,
        fullName = fullName,
        email = email,
        phone = phone,
        avatarData = avatarData,
        role = role,
        isDeleted = isDeleted,
        remainingAttempts = remainingAttempts,
        totalAttempts = totalAttempts,
        activeVoucher = activeVoucher,
        bytesUsedTotal = bytesUsedTotal,
        remainBytesTotal = remainBytesTotal,
        usedVouchersCount = usedVouchersCount,
        createdAtMillis = createdAtMillis,
        lastSyncedAtMillis = lastSyncedAtMillis,
        syncStatus = runCatching { SyncRelayLifecycleStatus.valueOf(syncStatus) }
            .getOrDefault(SyncRelayLifecycleStatus.LOCAL_SAVED),
        deviceHash = deviceHash
    )
}

@Entity(tableName = "customer_tombstones")
data class CustomerTombstoneEntity(
    @PrimaryKey
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "action")
    val action: String, // DELETE, RESTORE
    @ColumnInfo(name = "actor_uid")
    val actorUid: String,
    @ColumnInfo(name = "timestamp_millis")
    val timestampMillis: Long
)

@Entity(tableName = "winner_tombstones")
data class WinnerTombstoneEntity(
    @PrimaryKey
    @ColumnInfo(name = "win_id")
    val winId: String,
    @ColumnInfo(name = "deleted_at_millis")
    val deletedAtMillis: Long,
    @ColumnInfo(name = "deleted_by_uid")
    val deletedByUid: String,
    @ColumnInfo(name = "cloud_delete_status")
    val cloudDeleteStatus: String = WinnerCloudDeleteStatus.PENDING.name,
    @ColumnInfo(name = "attempts")
    val attempts: Int = 0,
    @ColumnInfo(name = "last_attempt_millis")
    val lastAttemptMillis: Long? = null,
    @ColumnInfo(name = "last_error")
    val lastError: String? = null
) {
    fun toDomain(): WinnerTombstoneRecord = WinnerTombstoneRecord(
        winId = winId,
        deletedAtMillis = deletedAtMillis,
        deletedByUid = deletedByUid,
        cloudDeleteStatus = runCatching {
            WinnerCloudDeleteStatus.valueOf(cloudDeleteStatus)
        }.getOrDefault(WinnerCloudDeleteStatus.PENDING),
        attempts = attempts,
        lastAttemptMillis = lastAttemptMillis,
        lastError = lastError
    )
}

@Entity(
    tableName = "customer_voucher_usages",
    indices = [
        Index(value = ["uid"]),
        Index(value = ["voucher_code"])
    ]
)
data class CustomerVoucherUsageEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "customer_name")
    val customerName: String = "",
    @ColumnInfo(name = "voucher_code")
    val voucherCode: String,
    @ColumnInfo(name = "masked_code")
    val maskedCode: String,
    @ColumnInfo(name = "package_name")
    val packageName: String = "غير محددة",
    @ColumnInfo(name = "speed_profile")
    val speedProfile: String = "—",
    @ColumnInfo(name = "status")
    val status: String = UsedVoucherStatus.ENDED.name,
    @ColumnInfo(name = "bytes_used")
    val bytesUsed: Long = 0L,
    @ColumnInfo(name = "download_bytes")
    val downloadBytes: Long = 0L,
    @ColumnInfo(name = "upload_bytes")
    val uploadBytes: Long = 0L,
    @ColumnInfo(name = "seconds_used")
    val secondsUsed: Long = 0L,
    @ColumnInfo(name = "remain_bytes")
    val remainBytes: Long = 0L,
    @ColumnInfo(name = "sessions_count")
    val sessionsCount: Int = 1,
    @ColumnInfo(name = "first_login_at_millis")
    val firstLoginAtMillis: Long = 0L,
    @ColumnInfo(name = "last_used_at_millis")
    val lastUsedAtMillis: Long = 0L,
    @ColumnInfo(name = "daily_breakdown_json")
    val dailyBreakdownJson: String = "{}"
) {
    fun toDomain(): CustomerVoucherUsageRecord = CustomerVoucherUsageRecord(
        id = id,
        uid = uid,
        customerName = customerName,
        voucherCode = voucherCode,
        maskedCode = maskedCode,
        packageName = packageName,
        speedProfile = speedProfile,
        status = runCatching { UsedVoucherStatus.valueOf(status) }.getOrDefault(UsedVoucherStatus.ENDED),
        bytesUsed = bytesUsed,
        downloadBytes = downloadBytes,
        uploadBytes = uploadBytes,
        secondsUsed = secondsUsed,
        remainBytes = remainBytes,
        sessionsCount = sessionsCount,
        firstLoginAtMillis = firstLoginAtMillis,
        lastUsedAtMillis = lastUsedAtMillis,
        dailyBreakdownJson = dailyBreakdownJson
    )
}

@Entity(tableName = "local_support_threads")
data class LocalSupportThreadEntity(
    @PrimaryKey
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "user_name")
    val userName: String,
    @ColumnInfo(name = "user_phone")
    val userPhone: String,
    @ColumnInfo(name = "last_message")
    val lastMessage: String,
    @ColumnInfo(name = "last_message_at_millis")
    val lastMessageAtMillis: Long,
    @ColumnInfo(name = "unread_by_admin")
    val unreadByAdmin: Int = 0
)

@Entity(
    tableName = "local_support_messages",
    indices = [Index(value = ["thread_uid"])]
)
data class LocalSupportMessageEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "thread_uid")
    val threadUid: String,
    @ColumnInfo(name = "sender_id")
    val senderId: String,
    @ColumnInfo(name = "is_admin")
    val isAdmin: Boolean,
    @ColumnInfo(name = "text")
    val text: String,
    @ColumnInfo(name = "timestamp_millis")
    val timestampMillis: Long,
    @ColumnInfo(name = "delivery_status")
    val deliveryStatus: String = "SENT", // SENT, DELIVERED, READ
    @ColumnInfo(name = "sync_status")
    val syncStatus: String = SyncRelayLifecycleStatus.LOCAL_SAVED.name
)

@Entity(tableName = "sync_outbox")
data class SyncOutboxEntity(
    @PrimaryKey
    @ColumnInfo(name = "event_id")
    val eventId: String,
    @ColumnInfo(name = "event_type")
    val eventType: String,
    @ColumnInfo(name = "entity_id")
    val entityId: String,
    @ColumnInfo(name = "recipient_uid")
    val recipientUid: String,
    @ColumnInfo(name = "payload_json")
    val payloadJson: String,
    @ColumnInfo(name = "created_at_millis")
    val createdAtMillis: Long,
    @ColumnInfo(name = "synced")
    val synced: Boolean = false,
    @ColumnInfo(name = "attempts")
    val attempts: Int = 0,
    @ColumnInfo(name = "last_error")
    val lastError: String? = null
)

@Entity(tableName = "processed_sync_events")
data class ProcessedSyncEventEntity(
    @PrimaryKey
    @ColumnInfo(name = "event_id")
    val eventId: String,
    @ColumnInfo(name = "processed_at_millis")
    val processedAtMillis: Long
)

@Entity(tableName = "db_ops_log")
data class DbOperationLogEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "operation_type")
    val operationType: String,
    @ColumnInfo(name = "reason")
    val reason: String,
    @ColumnInfo(name = "size_before_bytes")
    val sizeBeforeBytes: Long,
    @ColumnInfo(name = "size_after_bytes")
    val sizeAfterBytes: Long,
    @ColumnInfo(name = "freed_bytes")
    val freedBytes: Long,
    @ColumnInfo(name = "deleted_records_count")
    val deletedRecordsCount: Int,
    @ColumnInfo(name = "details")
    val details: String,
    @ColumnInfo(name = "timestamp_millis")
    val timestampMillis: Long
)

@Entity(tableName = "db_size_history")
data class DbSizeHistoryEntity(
    @PrimaryKey(autoGenerate = true)
    @ColumnInfo(name = "id")
    val id: Long = 0L,
    @ColumnInfo(name = "total_bytes")
    val totalBytes: Long,
    @ColumnInfo(name = "relay_estimated_bytes")
    val relayEstimatedBytes: Long,
    @ColumnInfo(name = "recorded_at_millis")
    val recordedAtMillis: Long
)

@Entity(tableName = "aggregated_usage_summaries")
data class AggregatedUsageSummaryEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "period_label")
    val periodLabel: String,
    @ColumnInfo(name = "total_bytes")
    val totalBytes: Long,
    @ColumnInfo(name = "total_seconds")
    val totalSeconds: Long,
    @ColumnInfo(name = "vouchers_count")
    val vouchersCount: Int,
    @ColumnInfo(name = "pruned_at_millis")
    val prunedAtMillis: Long
)

@Entity(tableName = "nitro_local_settings")
data class NitroLocalSettingEntity(
    @PrimaryKey
    @ColumnInfo(name = "key")
    val key: String,
    @ColumnInfo(name = "value")
    val value: String
)

@Entity(
    tableName = "user_my_prizes",
    indices = [Index(value = ["uid"])]
)
data class UserMyPrizeEntity(
    @PrimaryKey
    @ColumnInfo(name = "prize_delivery_id")
    val prizeDeliveryId: String,
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "card_id")
    val cardId: String,
    @ColumnInfo(name = "round_id")
    val roundId: String,
    @ColumnInfo(name = "prize_id")
    val prizeId: String = "",
    @ColumnInfo(name = "prize_profile")
    val prizeProfile: String,
    @ColumnInfo(name = "prize_code")
    val prizeCode: String,
    @ColumnInfo(name = "masked_code")
    val maskedCode: String,
    @ColumnInfo(name = "source_game")
    val sourceGame: String = "NITRO_CARDS",
    @ColumnInfo(name = "status")
    val status: String = "DELIVERED",
    @ColumnInfo(name = "awarded_at_millis")
    val awardedAtMillis: Long,
    @ColumnInfo(name = "delivered_at_millis")
    val deliveredAtMillis: Long,
    @ColumnInfo(name = "acknowledged_at_millis")
    val acknowledgedAtMillis: Long? = null,
    @ColumnInfo(name = "expires_at_millis")
    val expiresAtMillis: Long? = null,
    @ColumnInfo(name = "fulfilled_from_backorder")
    val fulfilledFromBackorder: Boolean = false,
    @ColumnInfo(name = "hidden_by_customer")
    val hiddenByCustomer: Boolean = false,
    @ColumnInfo(name = "hidden_at_millis")
    val hiddenAtMillis: Long? = null
) {
    fun toDomain(): UserMyPrizeRecord = UserMyPrizeRecord(
        prizeDeliveryId = prizeDeliveryId,
        uid = uid,
        cardId = cardId,
        roundId = roundId,
        prizeId = prizeId,
        prizeProfile = prizeProfile,
        prizeCode = prizeCode,
        maskedCode = maskedCode,
        sourceGame = sourceGame,
        status = status,
        awardedAtMillis = awardedAtMillis,
        deliveredAtMillis = deliveredAtMillis,
        acknowledgedAtMillis = acknowledgedAtMillis,
        expiresAtMillis = expiresAtMillis,
        fulfilledFromBackorder = fulfilledFromBackorder,
        hiddenByCustomer = hiddenByCustomer,
        hiddenAtMillis = hiddenAtMillis
    )

    companion object {
        fun fromDomain(record: UserMyPrizeRecord): UserMyPrizeEntity = UserMyPrizeEntity(
            prizeDeliveryId = record.prizeDeliveryId,
            uid = record.uid,
            cardId = record.cardId,
            roundId = record.roundId,
            prizeId = record.prizeId,
            prizeProfile = record.prizeProfile,
            prizeCode = record.prizeCode,
            maskedCode = record.maskedCode,
            sourceGame = record.sourceGame,
            status = record.status,
            awardedAtMillis = record.awardedAtMillis,
            deliveredAtMillis = record.deliveredAtMillis,
            acknowledgedAtMillis = record.acknowledgedAtMillis,
            expiresAtMillis = record.expiresAtMillis,
            fulfilledFromBackorder = record.fulfilledFromBackorder,
            hiddenByCustomer = record.hiddenByCustomer,
            hiddenAtMillis = record.hiddenAtMillis
        )
    }
}

@Dao
interface NitroLocalSyncDao {
    // --- Used Vouchers & Sessions ---
    @Query("SELECT * FROM used_vouchers ORDER BY last_used_at_millis DESC")
    fun observeUsedVouchers(): Flow<List<UsedVoucherEntity>>

    @Query("SELECT * FROM used_vouchers ORDER BY last_used_at_millis DESC")
    suspend fun getUsedVouchers(): List<UsedVoucherEntity>

    @Query("SELECT * FROM used_vouchers WHERE id = :id LIMIT 1")
    suspend fun getUsedVoucher(id: String): UsedVoucherEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUsedVoucher(entity: UsedVoucherEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUsedVouchers(entities: List<UsedVoucherEntity>)

    @Query("DELETE FROM used_vouchers WHERE id IN (:ids)")
    suspend fun deleteUsedVouchersByIds(ids: List<String>)

    @Query("DELETE FROM used_vouchers")
    suspend fun clearUsedVouchers()

    @Query("SELECT * FROM used_voucher_sessions ORDER BY login_at_millis DESC")
    fun observeUsedVoucherSessions(): Flow<List<UsedVoucherSessionEntity>>

    @Query("SELECT * FROM used_voucher_sessions ORDER BY login_at_millis DESC")
    suspend fun getUsedVoucherSessions(): List<UsedVoucherSessionEntity>

    @Query("SELECT * FROM used_voucher_sessions WHERE session_id = :sessionId LIMIT 1")
    suspend fun getUsedVoucherSessionById(sessionId: String): UsedVoucherSessionEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUsedVoucherSession(entity: UsedVoucherSessionEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUsedVoucherSessions(entities: List<UsedVoucherSessionEntity>)

    @Query("DELETE FROM used_voucher_sessions WHERE session_id IN (:sessionIds)")
    suspend fun deleteUsedVoucherSessionsByIds(sessionIds: List<String>)

    @Query("DELETE FROM used_voucher_sessions")
    suspend fun clearUsedVoucherSessions()

    // --- Prize Inventory ---
    @Query("SELECT * FROM prize_vouchers ORDER BY created_at_millis DESC")
    fun observePrizeVouchers(): Flow<List<PrizeVoucherEntity>>

    @Query("SELECT * FROM prize_vouchers ORDER BY created_at_millis DESC")
    suspend fun getPrizeVouchers(): List<PrizeVoucherEntity>

    @Query("SELECT * FROM prize_vouchers WHERE code_hash = :hash LIMIT 1")
    suspend fun getPrizeByHash(hash: String): PrizeVoucherEntity?

    @Query("SELECT * FROM prize_vouchers WHERE status = 'AVAILABLE' AND prize_category = 'GAME_PRIZE' ORDER BY created_at_millis ASC LIMIT 1")
    suspend fun getNextAvailablePrize(): PrizeVoucherEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPrizeVoucher(entity: PrizeVoucherEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPrizeVouchers(entities: List<PrizeVoucherEntity>)

    @Query("DELETE FROM prize_vouchers WHERE id = :id")
    suspend fun deletePrizeById(id: String)

    @Query("DELETE FROM prize_vouchers WHERE id IN (:ids)")
    suspend fun deletePrizesByIds(ids: List<String>)

    @Query("DELETE FROM prize_vouchers")
    suspend fun clearPrizeVouchers()

    // --- Wheel Winners ---
    @Query("SELECT * FROM wheel_winners ORDER BY won_at_millis DESC")
    fun observeWheelWinners(): Flow<List<WheelWinnerEntity>>

    @Query("SELECT * FROM wheel_winners ORDER BY won_at_millis DESC")
    suspend fun getWheelWinners(): List<WheelWinnerEntity>

    @Query("SELECT * FROM wheel_winners WHERE id = :id LIMIT 1")
    suspend fun getWheelWinnerById(id: String): WheelWinnerEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertWheelWinner(entity: WheelWinnerEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertWheelWinners(entities: List<WheelWinnerEntity>)

    @Query("DELETE FROM wheel_winners WHERE id IN (:ids)")
    suspend fun deleteWheelWinnersByIds(ids: List<String>)

    @Query("DELETE FROM sync_outbox WHERE event_type IN ('WHEEL_WIN', 'NITRO_CARD_WIN', 'PRIZE_ASSIGNMENT') AND (entity_id IN (:entityIds) OR entity_id IN (:prefixedEntityIds))")
    suspend fun deletePendingWinnerSyncEvents(entityIds: List<String>, prefixedEntityIds: List<String>)

    @Query("DELETE FROM wheel_winners")
    suspend fun clearWheelWinners()

    // --- Winner Tombstones ---
    @Query("SELECT * FROM winner_tombstones ORDER BY deleted_at_millis DESC")
    fun observeWinnerTombstones(): Flow<List<WinnerTombstoneEntity>>

    @Query("SELECT * FROM winner_tombstones ORDER BY deleted_at_millis DESC")
    suspend fun getWinnerTombstones(): List<WinnerTombstoneEntity>

    @Query("SELECT * FROM winner_tombstones WHERE win_id = :winId LIMIT 1")
    suspend fun getWinnerTombstone(winId: String): WinnerTombstoneEntity?

    @Query("SELECT * FROM winner_tombstones WHERE cloud_delete_status != 'DONE' ORDER BY deleted_at_millis ASC")
    suspend fun getPendingWinnerCloudDeleteTombstones(): List<WinnerTombstoneEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertWinnerTombstone(entity: WinnerTombstoneEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertWinnerTombstones(entities: List<WinnerTombstoneEntity>)

    @Query("DELETE FROM winner_tombstones")
    suspend fun clearWinnerTombstones()

    // --- Customers & Tombstones ---
    @Query("SELECT * FROM local_customers ORDER BY last_synced_at_millis DESC")
    fun observeLocalCustomers(): Flow<List<LocalCustomerEntity>>

    @Query("SELECT * FROM local_customers ORDER BY last_synced_at_millis DESC")
    suspend fun getLocalCustomers(): List<LocalCustomerEntity>

    @Query("SELECT * FROM local_customers WHERE uid = :uid LIMIT 1")
    suspend fun getLocalCustomer(uid: String): LocalCustomerEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertLocalCustomer(entity: LocalCustomerEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertLocalCustomers(entities: List<LocalCustomerEntity>)

    @Query("DELETE FROM local_customers WHERE uid = :uid")
    suspend fun deleteLocalCustomerByUid(uid: String)

    @Query("DELETE FROM local_customers")
    suspend fun clearLocalCustomers()

    @Query("SELECT * FROM customer_tombstones WHERE uid = :uid LIMIT 1")
    suspend fun getTombstone(uid: String): CustomerTombstoneEntity?

    @Query("SELECT * FROM customer_tombstones ORDER BY timestamp_millis DESC")
    fun observeTombstones(): Flow<List<CustomerTombstoneEntity>>

    @Query("SELECT * FROM customer_tombstones ORDER BY timestamp_millis DESC")
    suspend fun getAllTombstones(): List<CustomerTombstoneEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTombstone(entity: CustomerTombstoneEntity)

    @Query("DELETE FROM customer_tombstones")
    suspend fun clearTombstones()

    // --- Per-Customer Voucher Usages (for customer cards modal & Multi-Use sharing view) ---
    @Query("SELECT * FROM customer_voucher_usages ORDER BY last_used_at_millis DESC")
    fun observeCustomerVoucherUsages(): Flow<List<CustomerVoucherUsageEntity>>

    @Query("SELECT * FROM customer_voucher_usages ORDER BY last_used_at_millis DESC")
    suspend fun getCustomerVoucherUsages(): List<CustomerVoucherUsageEntity>

    @Query("SELECT * FROM customer_voucher_usages WHERE id = :id LIMIT 1")
    suspend fun getCustomerVoucherUsage(id: String): CustomerVoucherUsageEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertCustomerVoucherUsage(entity: CustomerVoucherUsageEntity)

    @Query("DELETE FROM customer_voucher_usages")
    suspend fun clearCustomerVoucherUsages()

    // --- Support Threads & Messages ---
    @Query("SELECT * FROM local_support_threads ORDER BY last_message_at_millis DESC")
    fun observeSupportThreads(): Flow<List<LocalSupportThreadEntity>>

    @Query("SELECT * FROM local_support_threads ORDER BY last_message_at_millis DESC")
    suspend fun getSupportThreads(): List<LocalSupportThreadEntity>

    @Query("SELECT * FROM local_support_threads WHERE uid = :uid LIMIT 1")
    suspend fun getSupportThread(uid: String): LocalSupportThreadEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSupportThread(entity: LocalSupportThreadEntity)

    @Query("UPDATE local_support_threads SET unread_by_admin = 0 WHERE uid = :uid")
    suspend fun markThreadRead(uid: String)

    @Query("SELECT * FROM local_support_messages WHERE thread_uid = :threadUid ORDER BY timestamp_millis ASC")
    fun observeSupportMessages(threadUid: String): Flow<List<LocalSupportMessageEntity>>

    @Query("SELECT * FROM local_support_messages WHERE thread_uid = :threadUid ORDER BY timestamp_millis ASC")
    suspend fun getSupportMessagesForThread(threadUid: String): List<LocalSupportMessageEntity>

    @Query("SELECT COUNT(*) FROM local_support_messages")
    suspend fun countSupportMessages(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSupportMessage(entity: LocalSupportMessageEntity)

    @Query("UPDATE local_support_messages SET delivery_status = 'READ' WHERE thread_uid = :threadUid AND is_admin = 0")
    suspend fun markIncomingMessagesRead(threadUid: String)

    @Query("DELETE FROM local_support_messages")
    suspend fun clearSupportMessages()

    @Query("DELETE FROM local_support_threads")
    suspend fun clearSupportThreads()

    // --- Outbox & Idempotency ---
    @Query("SELECT * FROM sync_outbox WHERE synced = 0 ORDER BY created_at_millis ASC")
    suspend fun getPendingOutbox(): List<SyncOutboxEntity>

    @Query("SELECT * FROM sync_outbox ORDER BY created_at_millis DESC")
    fun observeOutbox(): Flow<List<SyncOutboxEntity>>

    @Query("SELECT * FROM sync_outbox")
    suspend fun getAllOutbox(): List<SyncOutboxEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertOutboxItem(entity: SyncOutboxEntity)

    @Query("UPDATE sync_outbox SET synced = 1, last_error = NULL WHERE event_id = :eventId")
    suspend fun markOutboxSynced(eventId: String)

    @Query("UPDATE sync_outbox SET attempts = attempts + 1, last_error = :error WHERE event_id = :eventId")
    suspend fun markOutboxFailed(eventId: String, error: String)

    @Query("DELETE FROM sync_outbox WHERE event_id = :eventId")
    suspend fun deleteOutboxItem(eventId: String)

    @Query("DELETE FROM sync_outbox")
    suspend fun clearOutbox()

    @Query("SELECT event_id FROM processed_sync_events")
    suspend fun getProcessedEventIds(): List<String>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun recordProcessedEvent(entity: ProcessedSyncEventEntity)

    @Query("DELETE FROM processed_sync_events")
    suspend fun clearProcessedEvents()

    // --- DB Control Logs, Size History, Aggregations, Settings ---
    @Query("SELECT * FROM db_ops_log ORDER BY timestamp_millis DESC LIMIT 200")
    fun observeDbOpsLog(): Flow<List<DbOperationLogEntity>>

    @Query("SELECT * FROM db_ops_log ORDER BY timestamp_millis DESC LIMIT 200")
    suspend fun getDbOpsLog(): List<DbOperationLogEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertDbOpLog(entity: DbOperationLogEntity)

    @Query("DELETE FROM db_ops_log")
    suspend fun clearDbOpsLog()

    @Query("SELECT * FROM db_size_history ORDER BY recorded_at_millis ASC LIMIT 60")
    fun observeDbSizeHistory(): Flow<List<DbSizeHistoryEntity>>

    @Query("SELECT * FROM db_size_history ORDER BY recorded_at_millis ASC LIMIT 60")
    suspend fun getDbSizeHistory(): List<DbSizeHistoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertDbSizeHistory(entity: DbSizeHistoryEntity)

    @Query("DELETE FROM db_size_history")
    suspend fun clearDbSizeHistory()

    @Query("SELECT * FROM aggregated_usage_summaries ORDER BY pruned_at_millis DESC")
    fun observeAggregatedUsageSummaries(): Flow<List<AggregatedUsageSummaryEntity>>

    @Query("SELECT * FROM aggregated_usage_summaries ORDER BY pruned_at_millis DESC")
    suspend fun getAggregatedUsageSummaries(): List<AggregatedUsageSummaryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAggregatedUsageSummary(entity: AggregatedUsageSummaryEntity)

    @Query("DELETE FROM aggregated_usage_summaries")
    suspend fun clearAggregatedUsageSummaries()

    @Query("SELECT value FROM nitro_local_settings WHERE key = :key LIMIT 1")
    suspend fun getSetting(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun setSetting(entity: NitroLocalSettingEntity)

    @Query("DELETE FROM nitro_local_settings")
    suspend fun clearSettings()

    // --- Customer Gift Box (user_my_prizes) ---
    @Query("SELECT * FROM user_my_prizes WHERE uid = :uid ORDER BY awarded_at_millis DESC")
    fun observeUserMyPrizesForUid(uid: String): Flow<List<UserMyPrizeEntity>>

    @Query("SELECT * FROM user_my_prizes WHERE uid = :uid ORDER BY awarded_at_millis DESC")
    suspend fun getUserMyPrizesForUid(uid: String): List<UserMyPrizeEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUserMyPrize(entity: UserMyPrizeEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUserMyPrizes(entities: List<UserMyPrizeEntity>)

    @Query("UPDATE user_my_prizes SET hidden_by_customer = 1, hidden_at_millis = :hiddenAtMillis WHERE uid = :uid AND prize_delivery_id = :prizeDeliveryId")
    suspend fun markCustomerGiftHidden(uid: String, prizeDeliveryId: String, hiddenAtMillis: Long)
}
