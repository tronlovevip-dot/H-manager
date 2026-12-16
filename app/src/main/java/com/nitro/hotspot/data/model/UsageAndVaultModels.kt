package com.nitro.hotspot.data.model

import androidx.compose.ui.graphics.ImageBitmap

enum class UsagePeriodFilter(val label: String, val daysCount: Int) {
    DAILY("يومي", 1),
    WEEKLY("أسبوعي", 7),
    MONTHLY("شهري", 30)
}

enum class UsageComparisonMode(val label: String) {
    DAY_VS_DAY("يوم مقابل يوم"),
    WEEK_VS_WEEK("أسبوع مقابل أسبوع"),
    MONTH_VS_MONTH("شهر مقابل شهر"),
    CUSTOM("فترة مخصصة")
}

data class CustomDateRange(
    val startMillis: Long,
    val endMillis: Long
)

data class UsageComparisonResult(
    val mode: UsageComparisonMode = UsageComparisonMode.DAY_VS_DAY,
    val labelA: String = "",
    val labelB: String = "",
    val bytesA: Long = 0L,
    val bytesB: Long = 0L,
    val downloadBytesA: Long = 0L,
    val downloadBytesB: Long = 0L,
    val uploadBytesA: Long = 0L,
    val uploadBytesB: Long = 0L,
    val secondsA: Long = 0L,
    val secondsB: Long = 0L,
    val deltaBytes: Long = 0L,
    val deltaPercent: Int? = null,
    val deltaSeconds: Long = 0L,
    val ratioBarA: Int = 4,
    val ratioBarB: Int = 4,
    val isSavingBytes: Boolean = true,
    val summaryTextAr: String = ""
)

enum class UsedVoucherStatus(val labelAr: String) {
    ACTIVE("نشط"),
    EXHAUSTED("مستنفد"),
    ENDED("منتهي")
}

data class UsedVoucherRecord(
    val id: String = "",
    val voucherCode: String = "",
    val maskedCode: String = "",
    val packageName: String = "",
    val speedProfile: String = "",
    val status: UsedVoucherStatus = UsedVoucherStatus.ENDED,
    val firstLoginAtMillis: Long = 0L,
    val lastUsedAtMillis: Long = 0L,
    val totalBytesUsed: Long = 0L,
    val downloadBytesUsed: Long = 0L,
    val uploadBytesUsed: Long = 0L,
    val remainBytes: Long = 0L,
    val sessionsCount: Int = 1
)

data class UsedVoucherSessionRecord(
    val sessionId: String = "",
    val voucherCode: String = "",
    val speedProfile: String = "",
    val loginAtMillis: Long = 0L,
    val endedAtMillis: Long? = null,
    val bytesUsed: Long = 0L,
    val downloadBytes: Long = 0L,
    val uploadBytes: Long = 0L,
    val durationSeconds: Long = 0L
)

data class DailyUsagePoint(
    val date: String,
    val voucherCode: String,
    val bytesUsed: Long,
    val secondsUsed: Long,
    val remainBytes: Long = 0L,
    val timeLeftSeconds: Long = 0L,
    val downloadBytes: Long = bytesUsed,
    val uploadBytes: Long = 0L
)

data class MikrotikApiStatus(
    val loggedIn: Boolean = false,
    val username: String = "",
    val mac: String = "",
    val bytesIn: Long = 0L,
    val bytesOut: Long = 0L,
    val remainBytes: Long = 0L,
    val uptimeRaw: String = "",
    val uptimeSeconds: Long = 0L,
    val timeLeftRaw: String = "",
    val timeLeftSeconds: Long = 0L,
    val validityRaw: String = "",
    val remainBytesProvided: Boolean = false,
    val hasDataQuota: Boolean = remainBytes > 0L,
    val hasUnlimitedDataExplicit: Boolean = false,
    val timeLeftProvided: Boolean = false,
    val hasTimeLimit: Boolean = timeLeftRaw.isNotBlank() || timeLeftSeconds > 0L,
    val hasUnlimitedTimeExplicit: Boolean = false,
    val hasTelemetryPayload: Boolean = false
) {
    val totalSessionBytes: Long
        get() = (bytesIn + bytesOut).coerceAtLeast(0L)
}

enum class VaultVoucherStatus(val arabicLabel: String) {
    SAVED("محفوظ"),
    ACTIVE("نشط"),
    EXHAUSTED("منتهي")
}

enum class VaultVoucherSource(val arabicLabel: String) {
    MANUAL("إدخال يدوي"),
    CONNECTED("مستخدم بالشبكة"),
    GIFT_WIN("هدية بطائق نيترو")
}

data class VaultVoucher(
    val id: String = "",
    val voucherCode: String = "",
    val source: VaultVoucherSource = VaultVoucherSource.MANUAL,
    val status: VaultVoucherStatus = VaultVoucherStatus.SAVED,
    val isGift: Boolean = false,
    val speedProfile: String = "",
    val remainBytes: Long = 0L,
    val timeLeft: String = "",
    val notes: String = "",
    val savedAtMillis: Long = 0L,
    val updatedAtMillis: Long = 0L
) {
    val isGiftWin: Boolean
        get() = isGift || source == VaultVoucherSource.GIFT_WIN
}

enum class AppUsagePeriod(val label: String, val days: Int) {
    TODAY("اليوم", 1),
    WEEK("7 أيام", 7),
    MONTH("30 يوماً", 30),
    CURRENT_SESSION("الجلسة الحالية", 1),
    CUSTOM("مخصص", 1)
}

enum class AppNetworkFilter(val label: String) {
    ALL("الكل"),
    WIFI("Wi-Fi"),
    MOBILE("بيانات الجوال")
}

enum class AppSortMode(val label: String) {
    TOTAL_DESC("الأكثر استهلاكاً"),
    GROWTH_DESC("الأسرع نمواً"),
    NAME_ASC("أبجدياً")
}

enum class SmartAlertSeverity(val arabicLabel: String) {
    NORMAL("آمن"),
    HIGH("استهلاك مرتفع"),
    RAPID_DRAIN("استنزاف سريع"),
    QUOTA_LOW("رصيد الكرت منخفض")
}

data class AppWifiUsageItem(
    val uid: Int,
    val packageName: String,
    val appName: String,
    val rxBytes: Long,
    val txBytes: Long,
    val totalBytes: Long = (rxBytes + txBytes).coerceAtLeast(0L),
    val percentOfTotal: Float = 0f,
    val icon: ImageBitmap? = null,
    val wifiRxBytes: Long = rxBytes,
    val wifiTxBytes: Long = txBytes,
    val mobileRxBytes: Long = 0L,
    val mobileTxBytes: Long = 0L,
    val previousPeriodBytes: Long = 0L,
    val growthPercent: Float? = null,
    val growthRateBytesPerHour: Long = 0L,
    val isBlocked: Boolean = false,
    val isBackgroundRestricted: Boolean = false,
    val isSystemApp: Boolean = false,
    val lastUpdatedMillis: Long = 0L
) {
    val wifiTotalBytes: Long
        get() = (wifiRxBytes + wifiTxBytes).coerceAtLeast(0L)

    val mobileTotalBytes: Long
        get() = (mobileRxBytes + mobileTxBytes).coerceAtLeast(0L)
}

data class AppUsageSnapshotRecord(
    val id: Long = 0L,
    val sessionId: Long = 0L,
    val packageName: String,
    val appName: String,
    val wifiBytes: Long,
    val mobileBytes: Long,
    val deltaBytes: Long,
    val recordedAtMillis: Long
)

data class UsageSessionSummary(
    val id: Long,
    val voucherCode: String,
    val speedProfile: String,
    val startTimeMillis: Long,
    val endTimeMillis: Long? = null,
    val totalRxBytes: Long = 0L,
    val totalTxBytes: Long = 0L,
    val wifiBytes: Long = 0L,
    val mobileBytes: Long = 0L,
    val isActive: Boolean = false,
    val topAppName: String = ""
) {
    val totalBytes: Long
        get() = (totalRxBytes + totalTxBytes).coerceAtLeast(wifiBytes + mobileBytes)
}

data class SmartAlertLogEntry(
    val id: Long,
    val alertType: String,
    val packageName: String,
    val appName: String,
    val message: String,
    val severity: SmartAlertSeverity,
    val triggeredAtMillis: Long,
    val bytesValue: Long
)
