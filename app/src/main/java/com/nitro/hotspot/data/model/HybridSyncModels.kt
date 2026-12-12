package com.nitro.hotspot.data.model

enum class SyncRelayLifecycleStatus(
    val labelAr: String,
    val isSuccess: Boolean = false,
    val isError: Boolean = false
) {
    LOCAL_SAVED("محفوظ محلياً"),
    SENDING("جارٍ الإرسال"),
    SENT_TO_FIRESTORE("تم الإرسال إلى Firestore"),
    RECEIVED_BY_TARGET("وصل إلى الجهاز المستقبِل"),
    SAVED_LOCALLY_AT_TARGET("تم حفظه محلياً لدى المستقبِل", isSuccess = true),
    SYNCED("تمت المزامنة", isSuccess = true),
    FAILED("فشلت المزامنة", isError = true)
}

enum class SyncRelayEventType {
    CUSTOMER_UPSERT,
    DAILY_USAGE_DELTA,
    VOUCHER_LOGIN_RECORDED,
    WHEEL_WIN,
    NITRO_CARD_WIN,
    PRIZE_ASSIGNMENT,
    MY_PRIZE_DELIVERED,
    PRIZE_STOCK_OUT_ALERT,
    SUPPORT_MESSAGE,
    SUPPORT_READ_RECEIPT,
    ATTEMPTS_ADJUSTED,
    TOMBSTONE,
    WINNER_TOMBSTONE,
    ACK_SAVED
}

data class SyncRelayEnvelope(
    val eventId: String,
    val senderUid: String,
    val senderDeviceId: String,
    val recipientUid: String,
    val recipientDeviceId: String = "",
    val eventType: SyncRelayEventType,
    val entityId: String,
    val schemaVersion: Int = 1,
    val sequenceNumber: Long,
    val resetEpoch: Long,
    val payloadJson: String,
    val createdAtMillis: Long,
    val expiresAtMillis: Long,
    val deliveryStatus: String = "SENT_TO_RELAY",
    val acknowledgedAtMillis: Long? = null,
    val acknowledgedByUid: String? = null
)

data class ClientSyncReport(
    val lastSyncedAtMillis: Long? = null,
    val sentCount: Int = 0,
    val receivedCount: Int = 0,
    val failedCount: Int = 0,
    val pendingCount: Int = 0,
    val isOnline: Boolean = true,
    val latestStatus: SyncRelayLifecycleStatus = SyncRelayLifecycleStatus.LOCAL_SAVED,
    val lastError: String? = null
)

data class PrizeVoucherRecord(
    val id: String,
    val codeEncrypted: String,
    val codeHash: String,
    val maskedCode: String,
    val speedProfile: String,
    val status: String, // AVAILABLE, ASSIGNED, DELIVERED, DISABLED
    val assignedToUid: String? = null,
    val assignedToName: String? = null,
    val createdAtMillis: Long = 0L,
    val assignedAtMillis: Long? = null,
    val notes: String = "",
    val prizeCategory: String = "GAME_PRIZE" // GAME_PRIZE | NEW_USER_WELCOME
)

data class WheelWinnerRecord(
    val id: String,
    val uid: String,
    val userName: String,
    val userPhone: String,
    val sourceVoucher: String,
    val sourceProfile: String,
    val prizeCodeMasked: String,
    val prizeProfile: String,
    val gameTypeRaw: String = "NITRO_CARDS",
    val wonAtMillis: Long,
    val deliveryStatus: String = "DELIVERED"
)

data class LocalCustomerRecord(
    val uid: String,
    val fullName: String,
    val email: String,
    val phone: String,
    val avatarData: String = "",
    val role: String = "user",
    val isDeleted: Boolean = false,
    val remainingAttempts: Int = 3,
    val totalAttempts: Int = 3,
    val activeVoucher: String = "",
    val bytesUsedTotal: Long = 0L,
    val remainBytesTotal: Long = 0L,
    val usedVouchersCount: Int = 0,
    val createdAtMillis: Long = 0L,
    val lastSyncedAtMillis: Long = 0L,
    val syncStatus: SyncRelayLifecycleStatus = SyncRelayLifecycleStatus.LOCAL_SAVED,
    val deviceHash: String = ""
)

data class DbSizeSummary(
    val dbFileBytes: Long = 0L,
    val walFileBytes: Long = 0L,
    val shmFileBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val maxBytes: Long = 900L * 1024L * 1024L,
    val percentUsed: Float = 0f,
    val nearLimit: Boolean = false,
    val overLimit: Boolean = false,
    val tableRowCounts: Map<String, Int> = emptyMap(),
    val measuredAtMillis: Long = 0L
)

data class DbCleanupResult(
    val sizeBeforeBytes: Long,
    val sizeAfterBytes: Long,
    val freedBytes: Long,
    val deletedRecordsCount: Int,
    val aggregatedPeriodLabel: String = "",
    val cleanupType: String = "manual"
)

data class RelayMonitorSummary(
    val docCount: Int = 0,
    val estimatedBytes: Long = 0L,
    val pendingCount: Int = 0,
    val ackedCount: Int = 0,
    val failedCount: Int = 0,
    val expiredCount: Int = 0,
    val lastCleanupAtMillis: Long? = null,
    val ttlHours: Int = 24
)

data class LegacyMigrationCounts(
    val users: Int = 0,
    val dailyUsage: Int = 0,
    val vouchers: Int = 0,
    val gameWinners: Int = 0,
    val chatThreads: Int = 0,
    val chatMessages: Int = 0
)

data class LegacyMigrationSummary(
    val executedAtMillis: Long,
    val preCounts: LegacyMigrationCounts,
    val postLocalCounts: LegacyMigrationCounts,
    val matched: Boolean,
    val errors: List<String> = emptyList(),
    val legacyCleanupExecuted: Boolean = false
)

enum class AdminCustomerFilter(val labelAr: String) {
    ALL("الكل"),
    NEW("الجدد"),
    ACTIVE("النشطون"),
    DISABLED("معطّل"),
    MULTI_USE("استخدام متعدد")
}

data class CustomerVoucherUsageRecord(
    val id: String,
    val uid: String,
    val customerName: String = "",
    val voucherCode: String,
    val maskedCode: String,
    val packageName: String = "غير محددة",
    val speedProfile: String = "—",
    val status: UsedVoucherStatus = UsedVoucherStatus.ENDED,
    val bytesUsed: Long = 0L,
    val downloadBytes: Long = 0L,
    val uploadBytes: Long = 0L,
    val secondsUsed: Long = 0L,
    val remainBytes: Long = 0L,
    val sessionsCount: Int = 1,
    val firstLoginAtMillis: Long = 0L,
    val lastUsedAtMillis: Long = 0L,
    val dailyBreakdownJson: String = "{}"
)

data class MultiUseVoucherParticipant(
    val uid: String,
    val customerName: String,
    val phone: String = "",
    val bytesUsed: Long = 0L,
    val secondsUsed: Long = 0L,
    val bytesPercent: Double = 0.0,
    val secondsPercent: Double = 0.0,
    val sessionsCount: Int = 1,
    val lastUsedAtMillis: Long = 0L
)

data class MultiUseVoucherGroup(
    val voucherCode: String,
    val maskedCode: String,
    val packageName: String,
    val totalBytesUsed: Long,
    val totalSecondsUsed: Long,
    val participantsCount: Int,
    val participants: List<MultiUseVoucherParticipant>
)

data class PrizeDeleteSummary(
    val total: Int,
    val availableOrDisabled: Int,
    val distributed: Int,
    val ids: List<String>
)

enum class AdminWinnersSubTab(val labelAr: String) {
    LIST("قائمة الفائزون"),
    DELETE("حذف")
}

enum class WheelWinnerDeliveryFilter(val labelAr: String) {
    ALL("الكل"),
    ASSIGNED("مخصص"),
    DELIVERED("تم التسليم"),
    REDEEMED("تم التفعيل"),
    OUT_OF_STOCK("نفذ المخزون"),
    PENDING_ASSIGNMENT("قيد التخصيص")
}

data class WheelWinnerStatusCounts(
    val all: Int = 0,
    val assigned: Int = 0,
    val delivered: Int = 0,
    val redeemed: Int = 0,
    val outOfStock: Int = 0,
    val pendingAssignment: Int = 0
) {
    fun countFor(filter: WheelWinnerDeliveryFilter): Int = when (filter) {
        WheelWinnerDeliveryFilter.ALL -> all
        WheelWinnerDeliveryFilter.ASSIGNED -> assigned
        WheelWinnerDeliveryFilter.DELIVERED -> delivered
        WheelWinnerDeliveryFilter.REDEEMED -> redeemed
        WheelWinnerDeliveryFilter.OUT_OF_STOCK -> outOfStock
        WheelWinnerDeliveryFilter.PENDING_ASSIGNMENT -> pendingAssignment
    }
}

enum class WinnerCloudDeleteStatus {
    PENDING,
    DONE,
    FAILED
}

data class WinnerTombstoneRecord(
    val winId: String,
    val deletedAtMillis: Long,
    val deletedByUid: String,
    val cloudDeleteStatus: WinnerCloudDeleteStatus = WinnerCloudDeleteStatus.PENDING,
    val attempts: Int = 0,
    val lastAttemptMillis: Long? = null,
    val lastError: String? = null
)

enum class WinnerDualDeleteOutcome {
    BOTH_CONFIRMED,
    LOCAL_DONE_CLOUD_PENDING,
    CLOUD_DONE_LOCAL_FAILED,
    FAILED
}

data class WinnerDualDeleteResult(
    val outcome: WinnerDualDeleteOutcome,
    val requestedCount: Int,
    val localDeletedCount: Int,
    val cloudConfirmedIdsCount: Int,
    val cloudPendingIdsCount: Int,
    val cloudFailedIdsCount: Int,
    val messageAr: String = ""
)
