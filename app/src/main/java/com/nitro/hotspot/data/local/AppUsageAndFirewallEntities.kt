package com.nitro.hotspot.data.local

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "usage_sessions")
data class UsageSessionEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    @ColumnInfo(name = "voucher_code") val voucherCode: String,
    @ColumnInfo(name = "speed_profile") val speedProfile: String,
    @ColumnInfo(name = "start_time_millis") val startTimeMillis: Long,
    @ColumnInfo(name = "end_time_millis") val endTimeMillis: Long? = null,
    @ColumnInfo(name = "total_rx_bytes") val totalRxBytes: Long = 0L,
    @ColumnInfo(name = "total_tx_bytes") val totalTxBytes: Long = 0L,
    @ColumnInfo(name = "wifi_bytes") val wifiBytes: Long = 0L,
    @ColumnInfo(name = "mobile_bytes") val mobileBytes: Long = 0L,
    @ColumnInfo(name = "is_active") val isActive: Boolean = true
)

@Entity(
    tableName = "usage_session_app_snapshots",
    foreignKeys = [
        ForeignKey(
            entity = UsageSessionEntity::class,
            parentColumns = ["id"],
            childColumns = ["session_id"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index(value = ["session_id"])]
)
data class UsageSessionAppSnapshotEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    @ColumnInfo(name = "session_id") val sessionId: Long,
    @ColumnInfo(name = "uid") val uid: Int,
    @ColumnInfo(name = "package_name") val packageName: String,
    @ColumnInfo(name = "app_name") val appName: String,
    @ColumnInfo(name = "wifi_rx_bytes") val wifiRxBytes: Long,
    @ColumnInfo(name = "wifi_tx_bytes") val wifiTxBytes: Long,
    @ColumnInfo(name = "mobile_rx_bytes") val mobileRxBytes: Long,
    @ColumnInfo(name = "mobile_tx_bytes") val mobileTxBytes: Long,
    @ColumnInfo(name = "captured_at_millis") val capturedAtMillis: Long
) {
    val totalBytes: Long get() = wifiRxBytes + wifiTxBytes + mobileRxBytes + mobileTxBytes
}

@Entity(tableName = "smart_alert_settings")
data class SmartAlertSettingsEntity(
    @PrimaryKey val id: Int = 1,
    @ColumnInfo(name = "enabled") val enabled: Boolean = true,
    @ColumnInfo(name = "threshold_mb") val thresholdMb: Double = 250.0,
    @ColumnInfo(name = "window_minutes") val windowMinutes: Int = 15,
    @ColumnInfo(name = "sensitivity") val sensitivity: String = "medium",
    @ColumnInfo(name = "quota_warning_percent") val quotaWarningPercent: Int = 20,
    @ColumnInfo(name = "time_alert_enabled") val timeAlertEnabled: Boolean = true,
    @ColumnInfo(name = "time_warning_minutes") val timeWarningMinutes: Int = 15,
    @ColumnInfo(name = "sound_alerts_enabled") val soundAlertsEnabled: Boolean = true,
    @ColumnInfo(name = "cooldown_minutes") val cooldownMinutes: Int = 15,
    @ColumnInfo(name = "foreground_monitor_enabled") val foregroundMonitorEnabled: Boolean = false,
    @ColumnInfo(name = "excluded_packages_csv") val excludedPackagesCsv: String = "",
    @ColumnInfo(name = "monitored_packages_csv") val monitoredPackagesCsv: String = "",
    @ColumnInfo(name = "updated_at_millis") val updatedAtMillis: Long = System.currentTimeMillis()
)

@Entity(tableName = "smart_alert_history")
data class SmartAlertHistoryEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0L,
    @ColumnInfo(name = "package_name") val packageName: String,
    @ColumnInfo(name = "app_name") val appName: String,
    @ColumnInfo(name = "severity") val severity: String,
    @ColumnInfo(name = "title") val title: String,
    @ColumnInfo(name = "message") val message: String,
    @ColumnInfo(name = "delta_mb") val deltaMb: Double,
    @ColumnInfo(name = "rate_mb_per_min") val rateMbPerMin: Double,
    @ColumnInfo(name = "created_at_millis") val createdAtMillis: Long
)

@Entity(tableName = "blocked_apps")
data class BlockedAppEntity(
    @PrimaryKey @ColumnInfo(name = "package_name") val packageName: String,
    @ColumnInfo(name = "app_name") val appName: String,
    @ColumnInfo(name = "blocked_at_millis") val blockedAtMillis: Long = System.currentTimeMillis()
)

@Dao
interface UsageSessionDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSession(session: UsageSessionEntity): Long

    @Query("UPDATE usage_sessions SET end_time_millis = :endMillis, total_rx_bytes = :rxBytes, total_tx_bytes = :txBytes, wifi_bytes = :wifiBytes, mobile_bytes = :mobileBytes, is_active = 0 WHERE id = :sessionId")
    suspend fun closeSession(
        sessionId: Long,
        endMillis: Long,
        rxBytes: Long,
        txBytes: Long,
        wifiBytes: Long,
        mobileBytes: Long
    )

    @Query("UPDATE usage_sessions SET total_rx_bytes = :rxBytes, total_tx_bytes = :txBytes, wifi_bytes = :wifiBytes, mobile_bytes = :mobileBytes WHERE id = :sessionId")
    suspend fun updateSessionTotals(
        sessionId: Long,
        rxBytes: Long,
        txBytes: Long,
        wifiBytes: Long,
        mobileBytes: Long
    )

    @Query("SELECT * FROM usage_sessions WHERE is_active = 1 ORDER BY start_time_millis DESC LIMIT 1")
    suspend fun getActiveSession(): UsageSessionEntity?

    @Query("SELECT * FROM usage_sessions ORDER BY start_time_millis DESC LIMIT :limit")
    fun observeRecentSessions(limit: Int = 25): Flow<List<UsageSessionEntity>>

    @Query("SELECT * FROM usage_sessions ORDER BY start_time_millis DESC LIMIT :limit")
    suspend fun getRecentSessions(limit: Int = 25): List<UsageSessionEntity>

    @Query("SELECT * FROM usage_sessions WHERE is_active = 0 ORDER BY start_time_millis ASC")
    suspend fun getEndedSessionsOldestFirst(): List<UsageSessionEntity>

    @Query("DELETE FROM usage_sessions WHERE id IN (:sessionIds)")
    suspend fun deleteSessionsByIds(sessionIds: List<Long>)

    @Query("SELECT COUNT(*) FROM usage_sessions")
    suspend fun countSessions(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAppSnapshots(snapshots: List<UsageSessionAppSnapshotEntity>)

    @Query("DELETE FROM usage_session_app_snapshots WHERE session_id = :sessionId")
    suspend fun clearAppSnapshotsForSession(sessionId: Long)

    @Query("SELECT * FROM usage_session_app_snapshots WHERE session_id = :sessionId ORDER BY (wifi_rx_bytes + wifi_tx_bytes + mobile_rx_bytes + mobile_tx_bytes) DESC")
    suspend fun getSnapshotsForSession(sessionId: Long): List<UsageSessionAppSnapshotEntity>

    @Query("UPDATE usage_sessions SET end_time_millis = :endMillis, is_active = 0 WHERE is_active = 1")
    suspend fun deactivateAllActiveSessions(endMillis: Long)
}

@Dao
interface SmartAlertDao {
    @Query("SELECT * FROM smart_alert_settings WHERE id = 1")
    suspend fun getSettings(): SmartAlertSettingsEntity?

    @Query("SELECT * FROM smart_alert_settings WHERE id = 1")
    fun observeSettings(): Flow<SmartAlertSettingsEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSettings(settings: SmartAlertSettingsEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAlert(event: SmartAlertHistoryEntity): Long

    @Query("SELECT * FROM smart_alert_history ORDER BY created_at_millis DESC LIMIT :limit")
    fun observeHistory(limit: Int = 50): Flow<List<SmartAlertHistoryEntity>>

    @Query("SELECT * FROM smart_alert_history ORDER BY created_at_millis DESC LIMIT :limit")
    suspend fun getHistory(limit: Int = 50): List<SmartAlertHistoryEntity>

    @Query("SELECT * FROM smart_alert_history WHERE package_name = :packageName ORDER BY created_at_millis DESC LIMIT 1")
    suspend fun getLatestAlertForPackage(packageName: String): SmartAlertHistoryEntity?

    @Query("DELETE FROM smart_alert_history")
    suspend fun clearHistory()
}

@Dao
interface BlockedAppDao {
    @Query("SELECT * FROM blocked_apps ORDER BY blocked_at_millis DESC")
    fun observeBlockedApps(): Flow<List<BlockedAppEntity>>

    @Query("SELECT * FROM blocked_apps")
    suspend fun getAllBlockedApps(): List<BlockedAppEntity>

    @Query("SELECT package_name FROM blocked_apps")
    suspend fun getBlockedPackageNames(): List<String>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun blockApp(app: BlockedAppEntity)

    @Query("DELETE FROM blocked_apps WHERE package_name = :packageName")
    suspend fun unblockApp(packageName: String)

    @Query("DELETE FROM blocked_apps")
    suspend fun unblockAll()
}
