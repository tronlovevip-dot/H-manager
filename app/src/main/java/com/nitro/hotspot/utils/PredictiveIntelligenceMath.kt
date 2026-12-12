package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

enum class SessionRunwayRisk {
    HEALTHY,
    WATCH,
    CRITICAL
}

data class SessionRunwayInsight(
    val burnRateMbPerHour: Double,
    val estimatedHoursRemaining: Double?,
    val estimatedRunwayLabelAr: String,
    val risk: SessionRunwayRisk,
    val recommendDataSaver: Boolean,
    val adviceAr: String
)

data class UsageForecastInsight(
    val hasData: Boolean,
    val activeDaysCount: Int,
    val avgDailyMb: Double,
    val projected7DaysMb: Double,
    val projected7DaysLabelAr: String,
    val peakDate: String?,
    val peakDayMb: Double,
    val recommendedPackage: PackageItem?,
    val recommendationReasonAr: String
)

enum class AdminPrioritySeverity {
    CRITICAL,
    WARNING,
    INFO
}

data class AdminPriorityAlert(
    val id: String,
    val severity: AdminPrioritySeverity,
    val titleAr: String,
    val subtitleAr: String,
    val targetTab: AdminDashboardTab,
    val badgeText: String
)

/**
 * Pure deterministic functional intelligence engine for NITRO Hotspot Studio (Android).
 * Mirrors src/utils/predictiveIntelligenceLogic.ts with zero external dependencies
 * so it can be verified offline via JUnit tests in CI.
 */
object PredictiveIntelligenceMath {

    private const val BYTES_PER_MB = 1024.0 * 1024.0

    private val groupedNumberRegex = Regex("""\d[\d\s\-_]{5,18}\d""")
    private val contiguousDigitsRegex = Regex("""\d{6,16}""")
    private val sizeValueRegex = Regex("""(\d+(?:\.\d+)?)\s*(gb|g|جيجا|غيغا|قيقا|mb|m|ميجا|ميغا)""", RegexOption.IGNORE_CASE)

    /**
     * Normalizes Arabic-Indic / Persian numerals to ASCII 0-9.
     */
    fun normalizeArabicDigits(raw: String): String {
        if (raw.isEmpty()) return ""
        val sb = StringBuilder(raw.length)
        for (ch in raw) {
            when (ch) {
                in '٠'..'٩' -> sb.append(('0'.code + (ch.code - '٠'.code)).toChar())
                in '۰'..'۹' -> sb.append(('0'.code + (ch.code - '۰'.code)).toChar())
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    /**
     * Extracts a clean numeric voucher code (6..maxLength digits) from noisy SMS/WhatsApp text,
     * handling Arabic-Indic digits and dashed/spaced groups like "٨٨٤٤-١١٢٢".
     */
    fun extractSmartVoucherCode(rawText: String, maxLength: Int = 12): String {
        val safeMax = maxLength.coerceIn(6, 20)
        val normalized = normalizeArabicDigits(rawText).trim()
        if (normalized.isEmpty()) return ""

        val candidates = mutableListOf<String>()

        groupedNumberRegex.findAll(normalized).forEach { match ->
            val digitsOnly = match.value.filter { it.isDigit() }
            if (digitsOnly.length in 6..safeMax) {
                candidates.add(digitsOnly)
            }
        }

        contiguousDigitsRegex.findAll(normalized).forEach { match ->
            val digitsOnly = match.value
            if (digitsOnly.length in 6..safeMax) {
                candidates.add(digitsOnly)
            } else if (digitsOnly.length > safeMax) {
                candidates.add(digitsOnly.take(safeMax))
            }
        }

        val distinct = candidates.distinct()
        if (distinct.isNotEmpty()) {
            // Prefer typical 8..12 digit voucher codes first, otherwise longest valid candidate
            val ideal = distinct.firstOrNull { it.length in 8..safeMax }
            return ideal ?: distinct.maxByOrNull { it.length } ?: distinct.first()
        }

        val fallbackDigits = normalized.filter { it.isDigit() }
        return if (fallbackDigits.length > safeMax) fallbackDigits.take(safeMax) else fallbackDigits
    }

    /**
     * Computes live session burn rate, estimated remaining runway, risk level,
     * and proactive Data Saver recommendation.
     */
    fun computeSessionRunway(
        bytesIn: Long,
        bytesOut: Long,
        remainBytesTotal: Long,
        uptimeRaw: String,
        blockGoogleUpdates: Boolean
    ): SessionRunwayInsight {
        val usedBytes = (bytesIn.coerceAtLeast(0L) + bytesOut.coerceAtLeast(0L)).toDouble()
        val remainBytes = remainBytesTotal.coerceAtLeast(0L).toDouble()
        val totalBytes = usedBytes + remainBytes
        val remainPercent = if (totalBytes > 0.0) ((remainBytes / totalBytes) * 100.0) else 100.0

        val uptimeSeconds = HotspotLogic.parseDurationToSeconds(uptimeRaw).coerceAtLeast(0L)
        val usedMb = usedBytes / BYTES_PER_MB
        val remainMb = remainBytes / BYTES_PER_MB

        val burnRateMbPerHour = if (uptimeSeconds >= 60L && usedMb > 0.0) {
            val hours = uptimeSeconds / 3600.0
            ((usedMb / hours) * 10.0).roundToInt() / 10.0
        } else {
            0.0
        }

        val estimatedHoursRemaining = if (burnRateMbPerHour >= 1.0 && remainMb > 0.0) {
            ((remainMb / burnRateMbPerHour) * 10.0).roundToInt() / 10.0
        } else {
            null
        }

        val estimatedRunwayLabelAr = when {
            remainBytes <= 0.0 -> "انتهى الرصيد"
            estimatedHoursRemaining == null -> "جاري قياس المعدل"
            estimatedHoursRemaining < 1.0 -> {
                val mins = max(1, (estimatedHoursRemaining * 60.0).roundToInt())
                "حوالي $mins دقيقة"
            }
            estimatedHoursRemaining < 24.0 -> {
                val formatted = String.format(Locale.US, "%.1f", estimatedHoursRemaining)
                "حوالي $formatted ساعة"
            }
            else -> {
                val days = String.format(Locale.US, "%.1f", estimatedHoursRemaining / 24.0)
                "حوالي $days يوم"
            }
        }

        val risk = when {
            remainPercent <= 15.0 || (estimatedHoursRemaining != null && estimatedHoursRemaining <= 1.5) ->
                SessionRunwayRisk.CRITICAL
            remainPercent <= 35.0 || (estimatedHoursRemaining != null && estimatedHoursRemaining <= 5.0) || burnRateMbPerHour >= 240.0 ->
                SessionRunwayRisk.WATCH
            else -> SessionRunwayRisk.HEALTHY
        }

        val recommendDataSaver = !blockGoogleUpdates && (
            risk == SessionRunwayRisk.CRITICAL ||
                risk == SessionRunwayRisk.WATCH ||
                burnRateMbPerHour >= 180.0
            )

        val adviceAr = when {
            risk == SessionRunwayRisk.CRITICAL && !blockGoogleUpdates ->
                "الرصيد منخفض — فعّل إيقاف تحديثات جوجل فوراً لحماية المتبقي"
            risk == SessionRunwayRisk.CRITICAL ->
                "الرصيد شارف على الانتهاء — يُنصح بتجهيز كرت بديل قريباً"
            recommendDataSaver ->
                "معدل الاستهلاك مرتفع (${String.format(Locale.US, "%.0f", burnRateMbPerHour)} ميجا/ساعة) — تفعيل التوفير يطيل مدة الكرت"
            burnRateMbPerHour > 0.0 ->
                "معدل استهلاك مستقر (${String.format(Locale.US, "%.1f", burnRateMbPerHour)} ميجا/ساعة)"
            else ->
                "الجلسة مستقرة — سيتم حساب المدة المتوقعة مع استمرار التصفح"
        }

        return SessionRunwayInsight(
            burnRateMbPerHour = burnRateMbPerHour,
            estimatedHoursRemaining = estimatedHoursRemaining,
            estimatedRunwayLabelAr = estimatedRunwayLabelAr,
            risk = risk,
            recommendDataSaver = recommendDataSaver,
            adviceAr = adviceAr
        )
    }

    /**
     * Parses a human-readable package quota string (e.g., "2 جيجا", "500 ميجا", "1.5 GB") into MB.
     */
    fun parsePackageSizeToMb(sizeText: String): Double? {
        val normalized = normalizeArabicDigits(sizeText).trim()
        if (normalized.isEmpty()) return null
        val match = sizeValueRegex.find(normalized) ?: return null
        val numeric = match.groupValues[1].toDoubleOrNull() ?: return null
        if (numeric <= 0.0) return null
        val unit = match.groupValues[2].lowercase(Locale.US)
        val isGb = unit == "gb" || unit == "g" || unit == "جيجا" || unit == "غيغا" || unit == "قيقا"
        return if (isGb) numeric * 1024.0 else numeric
    }

    /**
     * Aggregates multi-voucher daily records, computes 14-day rolling average & 7-day forecast,
     * and recommends the closest covering PackageItem from portal config.
     */
    fun computeUsageForecastAndPackageMatch(
        records: List<DailyUsagePoint>,
        packages: List<PackageItem>
    ): UsageForecastInsight {
        val totalsByDate = linkedMapOf<String, Long>()
        for (record in records) {
            val cleanDate = record.date.trim()
            if (cleanDate.isEmpty()) continue
            val bytes = record.bytesUsed.coerceAtLeast(0L)
            if (bytes <= 0L) continue
            totalsByDate[cleanDate] = (totalsByDate[cleanDate] ?: 0L) + bytes
        }

        if (totalsByDate.isEmpty()) {
            return UsageForecastInsight(
                hasData = false,
                activeDaysCount = 0,
                avgDailyMb = 0.0,
                projected7DaysMb = 0.0,
                projected7DaysLabelAr = "0 ميجا",
                peakDate = null,
                peakDayMb = 0.0,
                recommendedPackage = null,
                recommendationReasonAr = "لا توجد بيانات استخدام كافية بعد لحساب التوقّع"
            )
        }

        val recentActive = totalsByDate.entries
            .sortedBy { it.key }
            .takeLast(14)

        val totalMb = recentActive.sumOf { it.value.toDouble() / BYTES_PER_MB }
        val avgDailyMb = ((totalMb / recentActive.size) * 10.0).roundToInt() / 10.0
        val projected7DaysMb = ((avgDailyMb * 7.0) * 10.0).roundToInt() / 10.0

        val peakEntry = recentActive.maxByOrNull { it.value }
        val peakDate = peakEntry?.key
        val peakDayMb = if (peakEntry != null) {
            ((peakEntry.value.toDouble() / BYTES_PER_MB) * 10.0).roundToInt() / 10.0
        } else {
            0.0
        }

        val projected7DaysLabelAr = if (projected7DaysMb >= 1024.0) {
            "${String.format(Locale.US, "%.2f", projected7DaysMb / 1024.0)} جيجا"
        } else {
            "${projected7DaysMb.roundToInt()} ميجا"
        }

        val sizedPackages = packages.mapNotNull { pkg ->
            val mb = parsePackageSizeToMb(pkg.size) ?: return@mapNotNull null
            pkg to mb
        }.sortedBy { it.second }

        val recommended = when {
            sizedPackages.isEmpty() -> null
            else -> sizedPackages.firstOrNull { it.second >= projected7DaysMb }?.first
                ?: sizedPackages.minByOrNull { abs(it.second - projected7DaysMb) }?.first
        }

        val reasonAr = if (recommended != null) {
            "بناءً على متوسط ${avgDailyMb.roundToInt()} ميجا/يوم (توقّع 7 أيام: $projected7DaysLabelAr)"
        } else {
            "متوسط الاستهلاك اليومي ${avgDailyMb.roundToInt()} ميجا عبر ${recentActive.size} أيام نشطة"
        }

        return UsageForecastInsight(
            hasData = true,
            activeDaysCount = recentActive.size,
            avgDailyMb = avgDailyMb,
            projected7DaysMb = projected7DaysMb,
            projected7DaysLabelAr = projected7DaysLabelAr,
            peakDate = peakDate,
            peakDayMb = peakDayMb,
            recommendedPackage = recommended,
            recommendationReasonAr = reasonAr
        )
    }

    /**
     * Generates prioritized actionable alerts for the MT Super Admin Control Hub.
     */
    fun computeAdminPriorityAlerts(
        metrics: AdminControlHubMetrics,
        prizes: List<PrizeVoucherRecord>,
        lowStockThreshold: Int = 3
    ): List<AdminPriorityAlert> {
        val alerts = mutableListOf<AdminPriorityAlert>()
        val safeThreshold = lowStockThreshold.coerceAtLeast(1)

        if (metrics.availablePrizesCount == 0) {
            alerts.add(
                AdminPriorityAlert(
                    id = "prizes-empty",
                    severity = AdminPrioritySeverity.CRITICAL,
                    titleAr = "مخزون كروت الجوائز فارغ",
                    subtitleAr = "لا توجد كروت متاحة للصرف التلقائي في لعبة بطائق نيترو",
                    targetTab = AdminDashboardTab.PRIZES,
                    badgeText = "0 متاح"
                )
            )
        } else {
            val availableByProfile = linkedMapOf<String, Int>()
            prizes.forEach { prize ->
                val profile = prize.speedProfile.trim().ifEmpty { "عام" }
                if (profile !in availableByProfile) {
                    availableByProfile[profile] = 0
                }
                if (prize.status.equals("AVAILABLE", ignoreCase = true)) {
                    availableByProfile[profile] = (availableByProfile[profile] ?: 0) + 1
                }
            }
            val lowProfiles = availableByProfile.entries.filter { it.value in 0..safeThreshold }
            if (lowProfiles.isNotEmpty()) {
                val previewNames = lowProfiles.take(2).joinToString("، ") { "${it.key} (${it.value})" }
                val hasDepleted = lowProfiles.any { it.value == 0 }
                alerts.add(
                    AdminPriorityAlert(
                        id = "prizes-low-stock",
                        severity = if (hasDepleted) AdminPrioritySeverity.CRITICAL else AdminPrioritySeverity.WARNING,
                        titleAr = if (hasDepleted) "نفاد كروت فئة جائزة" else "انخفاض مخزون الجوائز",
                        subtitleAr = "الفئات المحتاجة لتغذية: $previewNames",
                        targetTab = AdminDashboardTab.PRIZES,
                        badgeText = "${lowProfiles.size} فئة"
                    )
                )
            }
        }

        if (metrics.unreadThreadsCount > 0) {
            alerts.add(
                AdminPriorityAlert(
                    id = "inbox-unread",
                    severity = AdminPrioritySeverity.WARNING,
                    titleAr = "رسائل دعم بانتظار الرد",
                    subtitleAr = "يوجد ${metrics.unreadThreadsCount} رسالة غير مقروءة من العملاء",
                    targetTab = AdminDashboardTab.INBOX,
                    badgeText = "${metrics.unreadThreadsCount} جديد"
                )
            )
        }

        if (metrics.pendingSyncCount > 0) {
            alerts.add(
                AdminPriorityAlert(
                    id = "sync-pending",
                    severity = AdminPrioritySeverity.INFO,
                    titleAr = "عمليات معلّقة للمزامنة",
                    subtitleAr = "هناك ${metrics.pendingSyncCount} سجل بانتظار الرفع إلى السحابة",
                    targetTab = AdminDashboardTab.DATABASE,
                    badgeText = "${metrics.pendingSyncCount} معلق"
                )
            )
        }

        return alerts.sortedBy { it.severity.ordinal }
    }
}
