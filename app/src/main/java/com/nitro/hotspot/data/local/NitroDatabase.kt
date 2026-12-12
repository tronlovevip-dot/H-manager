package com.nitro.hotspot.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [
        UserCacheEntity::class,
        DailyUsageEntity::class,
        VoucherVaultEntity::class,
        UsageSessionEntity::class,
        UsageSessionAppSnapshotEntity::class,
        SmartAlertSettingsEntity::class,
        SmartAlertHistoryEntity::class,
        BlockedAppEntity::class,
        UsedVoucherEntity::class,
        UsedVoucherSessionEntity::class,
        PrizeVoucherEntity::class,
        WheelWinnerEntity::class,
        LocalCustomerEntity::class,
        CustomerTombstoneEntity::class,
        LocalSupportThreadEntity::class,
        LocalSupportMessageEntity::class,
        SyncOutboxEntity::class,
        ProcessedSyncEventEntity::class,
        DbOperationLogEntity::class,
        DbSizeHistoryEntity::class,
        AggregatedUsageSummaryEntity::class,
        NitroLocalSettingEntity::class,
        CustomerVoucherUsageEntity::class,
        WinnerTombstoneEntity::class,
        UserMyPrizeEntity::class
    ],
    version = 9,
    exportSchema = false
)
abstract class NitroDatabase : RoomDatabase() {
    abstract fun userCacheDao(): UserCacheDao
    abstract fun dailyUsageDao(): DailyUsageDao
    abstract fun voucherVaultDao(): VoucherVaultDao
    abstract fun usageSessionDao(): UsageSessionDao
    abstract fun smartAlertDao(): SmartAlertDao
    abstract fun blockedAppDao(): BlockedAppDao
    abstract fun nitroLocalSyncDao(): NitroLocalSyncDao

    companion object {
        const val DB_FILE_NAME = "nitro_hotspot_local.db"

        @Volatile
        private var instance: NitroDatabase? = null

        /**
         * Preserves all existing v4 user/usage/vault/alert data safely while introducing
         * v5 Hybrid Sync, Used Vouchers, Encrypted Prize Inventory, and Database Control tables.
         */
        val MIGRATION_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                // Alter existing tables safely
                db.execSQL("ALTER TABLE user_cache ADD COLUMN avatar_data TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE user_cache ADD COLUMN remaining_attempts INTEGER NOT NULL DEFAULT 3")
                db.execSQL("ALTER TABLE daily_usage ADD COLUMN download_bytes INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE daily_usage ADD COLUMN upload_bytes INTEGER NOT NULL DEFAULT 0")
                db.execSQL("UPDATE daily_usage SET download_bytes = bytes_used WHERE download_bytes = 0 AND bytes_used > 0")
                db.execSQL("ALTER TABLE smart_alert_settings ADD COLUMN time_alert_enabled INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE smart_alert_settings ADD COLUMN time_warning_minutes INTEGER NOT NULL DEFAULT 15")
                db.execSQL("ALTER TABLE smart_alert_settings ADD COLUMN sound_alerts_enabled INTEGER NOT NULL DEFAULT 1")

                // New v5 tables
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS used_vouchers (
                        id TEXT NOT NULL PRIMARY KEY,
                        voucher_code TEXT NOT NULL,
                        masked_code TEXT NOT NULL,
                        package_name TEXT NOT NULL,
                        speed_profile TEXT NOT NULL,
                        status TEXT NOT NULL,
                        first_login_at_millis INTEGER NOT NULL,
                        last_used_at_millis INTEGER NOT NULL,
                        total_bytes_used INTEGER NOT NULL,
                        download_bytes_used INTEGER NOT NULL,
                        upload_bytes_used INTEGER NOT NULL,
                        remain_bytes INTEGER NOT NULL,
                        sessions_count INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS used_voucher_sessions (
                        session_id TEXT NOT NULL PRIMARY KEY,
                        voucher_code TEXT NOT NULL,
                        speed_profile TEXT NOT NULL,
                        login_at_millis INTEGER NOT NULL,
                        ended_at_millis INTEGER,
                        bytes_used INTEGER NOT NULL,
                        download_bytes INTEGER NOT NULL,
                        upload_bytes INTEGER NOT NULL,
                        duration_seconds INTEGER NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_used_voucher_sessions_voucher_code ON used_voucher_sessions(voucher_code)")

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS prize_vouchers (
                        id TEXT NOT NULL PRIMARY KEY,
                        code_encrypted TEXT NOT NULL,
                        code_hash TEXT NOT NULL,
                        masked_code TEXT NOT NULL,
                        speed_profile TEXT NOT NULL,
                        status TEXT NOT NULL,
                        assigned_to_uid TEXT,
                        assigned_to_name TEXT,
                        created_at_millis INTEGER NOT NULL,
                        assigned_at_millis INTEGER,
                        notes TEXT NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS index_prize_vouchers_code_hash ON prize_vouchers(code_hash)")

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS wheel_winners (
                        id TEXT NOT NULL PRIMARY KEY,
                        uid TEXT NOT NULL,
                        user_name TEXT NOT NULL,
                        user_phone TEXT NOT NULL,
                        source_voucher TEXT NOT NULL,
                        source_profile TEXT NOT NULL,
                        prize_code_masked TEXT NOT NULL,
                        prize_profile TEXT NOT NULL,
                        game_type_raw TEXT NOT NULL,
                        won_at_millis INTEGER NOT NULL,
                        delivery_status TEXT NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS local_customers (
                        uid TEXT NOT NULL PRIMARY KEY,
                        full_name TEXT NOT NULL,
                        email TEXT NOT NULL,
                        phone TEXT NOT NULL,
                        avatar_data TEXT NOT NULL,
                        role TEXT NOT NULL,
                        is_deleted INTEGER NOT NULL,
                        remaining_attempts INTEGER NOT NULL,
                        total_attempts INTEGER NOT NULL,
                        active_voucher TEXT NOT NULL,
                        bytes_used_total INTEGER NOT NULL,
                        remain_bytes_total INTEGER NOT NULL,
                        used_vouchers_count INTEGER NOT NULL,
                        created_at_millis INTEGER NOT NULL,
                        last_synced_at_millis INTEGER NOT NULL,
                        sync_status TEXT NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS customer_tombstones (
                        uid TEXT NOT NULL PRIMARY KEY,
                        action TEXT NOT NULL,
                        actor_uid TEXT NOT NULL,
                        timestamp_millis INTEGER NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS local_support_threads (
                        uid TEXT NOT NULL PRIMARY KEY,
                        user_name TEXT NOT NULL,
                        user_phone TEXT NOT NULL,
                        last_message TEXT NOT NULL,
                        last_message_at_millis INTEGER NOT NULL,
                        unread_by_admin INTEGER NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS local_support_messages (
                        id TEXT NOT NULL PRIMARY KEY,
                        thread_uid TEXT NOT NULL,
                        sender_id TEXT NOT NULL,
                        is_admin INTEGER NOT NULL,
                        text TEXT NOT NULL,
                        timestamp_millis INTEGER NOT NULL,
                        delivery_status TEXT NOT NULL,
                        sync_status TEXT NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_local_support_messages_thread_uid ON local_support_messages(thread_uid)")

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS sync_outbox (
                        event_id TEXT NOT NULL PRIMARY KEY,
                        event_type TEXT NOT NULL,
                        entity_id TEXT NOT NULL,
                        recipient_uid TEXT NOT NULL,
                        payload_json TEXT NOT NULL,
                        created_at_millis INTEGER NOT NULL,
                        synced INTEGER NOT NULL,
                        attempts INTEGER NOT NULL,
                        last_error TEXT
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS processed_sync_events (
                        event_id TEXT NOT NULL PRIMARY KEY,
                        processed_at_millis INTEGER NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS db_ops_log (
                        id TEXT NOT NULL PRIMARY KEY,
                        operation_type TEXT NOT NULL,
                        reason TEXT NOT NULL,
                        size_before_bytes INTEGER NOT NULL,
                        size_after_bytes INTEGER NOT NULL,
                        freed_bytes INTEGER NOT NULL,
                        deleted_records_count INTEGER NOT NULL,
                        details TEXT NOT NULL,
                        timestamp_millis INTEGER NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS db_size_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                        total_bytes INTEGER NOT NULL,
                        relay_estimated_bytes INTEGER NOT NULL,
                        recorded_at_millis INTEGER NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS aggregated_usage_summaries (
                        id TEXT NOT NULL PRIMARY KEY,
                        period_label TEXT NOT NULL,
                        total_bytes INTEGER NOT NULL,
                        total_seconds INTEGER NOT NULL,
                        vouchers_count INTEGER NOT NULL,
                        pruned_at_millis INTEGER NOT NULL
                    )
                    """.trimIndent()
                )

                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS nitro_local_settings (
                        key TEXT NOT NULL PRIMARY KEY,
                        value TEXT NOT NULL
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_5_6 = object : Migration(5, 6) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS customer_voucher_usages (
                        id TEXT NOT NULL PRIMARY KEY,
                        uid TEXT NOT NULL,
                        customer_name TEXT NOT NULL DEFAULT '',
                        voucher_code TEXT NOT NULL,
                        masked_code TEXT NOT NULL,
                        package_name TEXT NOT NULL DEFAULT 'غير محددة',
                        speed_profile TEXT NOT NULL DEFAULT '—',
                        status TEXT NOT NULL DEFAULT 'ENDED',
                        bytes_used INTEGER NOT NULL DEFAULT 0,
                        download_bytes INTEGER NOT NULL DEFAULT 0,
                        upload_bytes INTEGER NOT NULL DEFAULT 0,
                        seconds_used INTEGER NOT NULL DEFAULT 0,
                        remain_bytes INTEGER NOT NULL DEFAULT 0,
                        sessions_count INTEGER NOT NULL DEFAULT 1,
                        first_login_at_millis INTEGER NOT NULL DEFAULT 0,
                        last_used_at_millis INTEGER NOT NULL DEFAULT 0,
                        daily_breakdown_json TEXT NOT NULL DEFAULT '{}'
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_customer_voucher_usages_uid ON customer_voucher_usages(uid)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_customer_voucher_usages_voucher_code ON customer_voucher_usages(voucher_code)")
            }
        }

        val MIGRATION_6_7 = object : Migration(6, 7) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS winner_tombstones (
                        win_id TEXT NOT NULL PRIMARY KEY,
                        deleted_at_millis INTEGER NOT NULL,
                        deleted_by_uid TEXT NOT NULL,
                        cloud_delete_status TEXT NOT NULL DEFAULT 'PENDING',
                        attempts INTEGER NOT NULL DEFAULT 0,
                        last_attempt_millis INTEGER,
                        last_error TEXT
                    )
                    """.trimIndent()
                )
            }
        }

        val MIGRATION_7_8 = object : Migration(7, 8) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS user_my_prizes (
                        prize_delivery_id TEXT NOT NULL PRIMARY KEY,
                        uid TEXT NOT NULL,
                        card_id TEXT NOT NULL,
                        round_id TEXT NOT NULL,
                        prize_id TEXT NOT NULL DEFAULT '',
                        prize_profile TEXT NOT NULL,
                        prize_code TEXT NOT NULL,
                        masked_code TEXT NOT NULL,
                        source_game TEXT NOT NULL DEFAULT 'NITRO_CARDS',
                        status TEXT NOT NULL DEFAULT 'DELIVERED',
                        awarded_at_millis INTEGER NOT NULL,
                        delivered_at_millis INTEGER NOT NULL,
                        acknowledged_at_millis INTEGER,
                        expires_at_millis INTEGER,
                        fulfilled_from_backorder INTEGER NOT NULL DEFAULT 0,
                        hidden_by_customer INTEGER NOT NULL DEFAULT 0,
                        hidden_at_millis INTEGER
                    )
                    """.trimIndent()
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS index_user_my_prizes_uid ON user_my_prizes(uid)")
            }
        }

        val MIGRATION_8_9 = object : Migration(8, 9) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE prize_vouchers ADD COLUMN prize_category TEXT NOT NULL DEFAULT 'GAME_PRIZE'")
                db.execSQL("ALTER TABLE local_customers ADD COLUMN device_hash TEXT NOT NULL DEFAULT ''")
            }
        }

        fun getInstance(context: Context): NitroDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    NitroDatabase::class.java,
                    DB_FILE_NAME
                )
                    .addMigrations(MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7, MIGRATION_7_8, MIGRATION_8_9)
                    .build()
                    .also { instance = it }
            }
        }
    }
}
