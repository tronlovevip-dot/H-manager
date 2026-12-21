package com.nitro.hotspot.data.model

enum class AdType(val arabicLabel: String) {
    TEXT("نص كتابي"),
    IMAGE("صورة"),
    VIDEO("فيديو")
}

enum class AdRequirementMode(val arabicLabel: String) {
    OPTIONAL("اختياري"),
    MANDATORY("إجباري بمكافأة")
}

enum class AdPlacement(val wireValue: String, val arabicLabel: String) {
    WHEEL("WHEEL", "نقاط نيترو (قسم الهدايا)"),
    OVERLAY("OVERLAY", "نافذة منبثقة")
}

enum class AdAnalyticsPeriod(val arabicLabel: String) {
    TODAY("اليوم"),
    LAST_7_DAYS("آخر 7 أيام"),
    LAST_30_DAYS("آخر 30 يوماً"),
    THIS_MONTH("هذا الشهر"),
    ALL_TIME("إجمالي الاستخدام")
}

data class AdCampaign(
    val id: String = "",
    val title: String = "",
    val adType: AdType = AdType.TEXT,
    val textContent: String = "",
    val mediaUrl: String = "",
    val storagePath: String = "",
    val mimeType: String = "text/plain",
    val fileSizeBytes: Long = 0L,
    val isEnabled: Boolean = true,
    val isArchived: Boolean = false,
    val requirementMode: AdRequirementMode = AdRequirementMode.OPTIONAL,
    val rewardAttempts: Int = 0,
    val showInWheel: Boolean = true,
    val showInOverlay: Boolean = true,
    val wheelDurationSeconds: Int = 10,
    val overlayDurationSeconds: Int = 15,
    val maxDailyClaimsPerUser: Int = 1,
    val priorityOrder: Int = 1,
    val createdByUid: String = "",
    val createdAtMillis: Long = 0L,
    val updatedAtMillis: Long = 0L
) {
    fun durationFor(placement: AdPlacement): Int =
        if (placement == AdPlacement.WHEEL) wheelDurationSeconds else overlayDurationSeconds
}

data class AdDailyCapRecord(
    val capId: String = "",
    val uid: String = "",
    val adId: String = "",
    val dateYmd: String = "",
    val claimsCount: Int = 0,
    val maxDailyClaims: Int = 1
)

data class AdDailyStatRecord(
    val statId: String = "",
    val dateYmd: String = "",
    val adId: String = "",
    val adTitle: String = "",
    val adType: AdType = AdType.TEXT,
    val viewsCount: Long = 0L,
    val completedViews: Long = 0L,
    val skippedViews: Long = 0L,
    val actualDownloadCount: Long = 0L,
    val downloadedBytes: Long = 0L,
    val attemptsGranted: Long = 0L,
    val updatedAtMillis: Long = 0L
)

data class PerAdAnalyticsRow(
    val adId: String,
    val adTitle: String,
    val adType: AdType,
    val fileSizeBytes: Long,
    val viewsCount: Long,
    val downloadedBytes: Long,
    val actualDownloadCount: Long,
    val completedViews: Long,
    val skippedViews: Long,
    val attemptsGranted: Long,
    val isEnabled: Boolean,
    val isArchived: Boolean
)

data class AdAnalyticsSummary(
    val period: AdAnalyticsPeriod = AdAnalyticsPeriod.TODAY,
    val storageUsedBytes: Long = 0L,
    val imageStorageBytes: Long = 0L,
    val videoStorageBytes: Long = 0L,
    val downloadedTransferBytes: Long = 0L,
    val totalViews: Long = 0L,
    val activeAdsCount: Int = 0,
    val archivedAdsCount: Int = 0,
    val totalCompletedViews: Long = 0L,
    val totalSkippedViews: Long = 0L,
    val totalAttemptsGranted: Long = 0L,
    val perAdRows: List<PerAdAnalyticsRow> = emptyList(),
    val lastUpdatedMillis: Long = 0L,
    val transferTrackingNoteAr: String =
        "يُحسب حجم التخزين السحابي من ملفات Firebase Storage، بينما يُسجل استهلاك التحميل فقط عند عدم التوفر في الذاكرة المؤقتة."
)

data class AdRewardClaimResult(
    val claimed: Boolean,
    val alreadyClaimed: Boolean,
    val dailyLimitReached: Boolean = false,
    val grantedAttempts: Int,
    val nextRemainingAttempts: Int,
    val messageAr: String
)
