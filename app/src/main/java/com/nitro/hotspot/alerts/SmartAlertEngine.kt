package com.nitro.hotspot.alerts

import com.nitro.hotspot.data.model.SmartAlertSeverity
import com.nitro.hotspot.utils.HotspotLogic
import kotlin.math.max
import kotlin.math.roundToInt

data class SmartAlertConfig(
    val enabled: Boolean = true,
    val thresholdMb: Double = 250.0,
    val windowMinutes: Int = 15,
    val sensitivity: String = "medium",
    val quotaAlertEnabled: Boolean = true,
    val quotaWarningPercent: Int = 20,
    val timeAlertEnabled: Boolean = true,
    val timeWarningMinutes: Int = 15,
    val soundAlertsEnabled: Boolean = true,
    val cooldownMinutes: Int = 15,
    val foregroundMonitorEnabled: Boolean = false,
    val excludedPackages: Set<String> = emptySet(),
    val monitoredPackages: Set<String> = emptySet()
)

data class SmartAlertEvaluationCandidate(
    val packageName: String,
    val appName: String,
    val currentBytes: Long,
    val previousBytes: Long
)

data class SmartAlertTriggered(
    val packageName: String,
    val appName: String,
    val severity: SmartAlertSeverity,
    val title: String,
    val message: String,
    val deltaMb: Double,
    val rateMbPerMin: Double,
    val createdAtMillis: Long
)

object SmartAlertEngine {

    private val pseudoPackages = setOf("android.tethering", "android.removed")

    fun sensitivityMultiplier(sensitivity: String): Double {
        return when (sensitivity.lowercase()) {
            "high" -> 0.65
            "low" -> 1.35
            else -> 1.0
        }
    }

    fun evaluateRates(
        candidates: List<SmartAlertEvaluationCandidate>,
        config: SmartAlertConfig,
        elapsedMinutes: Double,
        lastAlertTimestampByPackage: Map<String, Long>,
        nowMillis: Long
    ): List<SmartAlertTriggered> {
        if (!config.enabled) return emptyList()

        val safeWindow = max(1, config.windowMinutes).toDouble()
        val safeElapsed = max(0.5, elapsedMinutes)
        val effectiveThresholdMb = max(10.0, config.thresholdMb * sensitivityMultiplier(config.sensitivity))
        val rateThresholdMbPerMin = effectiveThresholdMb / safeWindow
        val cooldownMs = max(1, config.cooldownMinutes) * 60_000L

        val triggered = mutableListOf<SmartAlertTriggered>()

        for (candidate in candidates) {
            val pkg = candidate.packageName.trim()
            if (pkg.isEmpty() || pkg in pseudoPackages) continue
            if (pkg in config.excludedPackages) continue
            if (config.monitoredPackages.isNotEmpty() && pkg !in config.monitoredPackages) continue

            val deltaBytes = max(0L, candidate.currentBytes - candidate.previousBytes)
            val deltaMb = deltaBytes.toDouble() / (1024.0 * 1024.0)
            if (deltaMb <= 0.5) continue

            val rateMbPerMin = deltaMb / safeElapsed
            val isRapidDrain = deltaMb >= effectiveThresholdMb * 1.5 || rateMbPerMin >= rateThresholdMbPerMin * 1.6
            val isHigh = deltaMb >= effectiveThresholdMb || rateMbPerMin >= rateThresholdMbPerMin
            if (!isHigh) continue

            val lastAlertAt = lastAlertTimestampByPackage[pkg] ?: 0L
            if (lastAlertAt > 0L && (nowMillis - lastAlertAt) < cooldownMs) {
                continue
            }

            val severity = if (isRapidDrain) SmartAlertSeverity.RAPID_DRAIN else SmartAlertSeverity.HIGH
            val roundedDelta = (deltaMb * 10.0).roundToInt() / 10.0
            val roundedRate = (rateMbPerMin * 10.0).roundToInt() / 10.0

            val title = if (isRapidDrain) {
                "تنبيه استنزاف سريع: ${candidate.appName}"
            } else {
                "ارتفاع استهلاك البيانات: ${candidate.appName}"
            }
            val message = if (isRapidDrain) {
                "استهلك تطبيق ${candidate.appName} حوالي $roundedDelta ميجابايت بمعدل $roundedRate ميجابايت/دقيقة."
            } else {
                "تجاوز تطبيق ${candidate.appName} الحد المحدد ($roundedDelta ميجابايت خلال النافذة الزمنية)."
            }

            triggered += SmartAlertTriggered(
                packageName = pkg,
                appName = candidate.appName,
                severity = severity,
                title = title,
                message = message,
                deltaMb = roundedDelta,
                rateMbPerMin = roundedRate,
                createdAtMillis = nowMillis
            )
        }

        return triggered.sortedByDescending { it.deltaMb }
    }

    fun evaluateQuotaWarning(
        remainBytes: Long,
        totalBytesUsedPlusRemain: Long,
        quotaWarningPercent: Int,
        lastQuotaAlertAtMillis: Long,
        cooldownMinutes: Int,
        nowMillis: Long,
        hasFiniteQuota: Boolean = remainBytes > 0L,
        consumedBytes: Long = max(0L, totalBytesUsedPlusRemain - max(0L, remainBytes))
    ): SmartAlertTriggered? {
        if (!hasFiniteQuota || totalBytesUsedPlusRemain <= 0L) return null
        val pct = ((max(0L, remainBytes).toDouble() / totalBytesUsedPlusRemain.toDouble()) * 100.0)
            .roundToInt()
            .coerceIn(0, 100)
        val thresholdPct = quotaWarningPercent.coerceIn(5, 80)
        val isExhausted = remainBytes <= 0L
        if (!isExhausted && pct > thresholdPct) return null

        val cooldownMs = max(5, cooldownMinutes) * 60_000L
        if (!isExhausted && lastQuotaAlertAtMillis > 0L && (nowMillis - lastQuotaAlertAtMillis) < cooldownMs) {
            return null
        }

        val safeConsumed = max(0L, consumedBytes)
        val consumedLabel = HotspotLogic.toArabicBytes(safeConsumed)
        val remainLabel = HotspotLogic.toArabicBytes(max(0L, remainBytes))
        return SmartAlertTriggered(
            packageName = if (isExhausted) "__nitro_quota_exhausted__" else "__nitro_quota__",
            appName = "رصيد الباقة",
            severity = SmartAlertSeverity.QUOTA_LOW,
            title = if (isExhausted) {
                "انتهى رصيد الكرت بالكامل"
            } else {
                "تنبيه اقتراب نفاد الرصيد ($pct%)"
            },
            message = if (isExhausted) {
                if (safeConsumed > 0L) {
                    "تم استهلاك $consumedLabel من باقة البيانات للكرت المتصل. اضغط لإدخال كرت آخر من الدخول السريع."
                } else {
                    "تم استهلاك كامل باقة البيانات للكرت المتصل. اضغط لإدخال كرت آخر من الدخول السريع."
                }
            } else {
                "تبقى $remainLabel ($pct%) من رصيد الكرت وهو ضمن حد التنبيه ($thresholdPct%)."
            },
            deltaMb = 0.0,
            rateMbPerMin = 0.0,
            createdAtMillis = nowMillis
        )
    }

    fun evaluateTimeWarning(
        timeLeftSeconds: Long,
        timeWarningMinutes: Int,
        lastTimeAlertAtMillis: Long,
        cooldownMinutes: Int,
        nowMillis: Long,
        hasTimeLimit: Boolean = timeLeftSeconds > 0L,
        consumedBytes: Long = 0L
    ): SmartAlertTriggered? {
        if (!hasTimeLimit) return null
        val thresholdMins = timeWarningMinutes.coerceIn(1, 180)
        if (timeLeftSeconds > thresholdMins * 60L) return null

        val isExpired = timeLeftSeconds <= 0L
        val cooldownMs = max(5, cooldownMinutes) * 60_000L
        if (!isExpired && lastTimeAlertAtMillis > 0L && (nowMillis - lastTimeAlertAtMillis) < cooldownMs) {
            return null
        }

        val safeConsumed = max(0L, consumedBytes)
        val consumedLabel = HotspotLogic.toArabicBytes(safeConsumed)
        val minsLeft = kotlin.math.ceil(timeLeftSeconds.toDouble() / 60.0).toInt().coerceAtLeast(1)
        return SmartAlertTriggered(
            packageName = if (isExpired) "__nitro_time_expired__" else "__nitro_time__",
            appName = "وقت الكرت",
            severity = SmartAlertSeverity.QUOTA_LOW,
            title = if (isExpired) {
                "انتهت المدة المحددة للكرت"
            } else {
                "تنبيه اقتراب انتهاء الوقت ($minsLeft د)"
            },
            message = if (isExpired) {
                if (safeConsumed > 0L) {
                    "انتهت المدة المحددة للكرت المتصل بعد استهلاك $consumedLabel. اضغط لإدخال كرت آخر من الدخول السريع."
                } else {
                    "انتهت المدة المحددة للكرت المتصل. اضغط لإدخال كرت آخر من الدخول السريع."
                }
            } else {
                "تبقى حوالي $minsLeft دقيقة على انتهاء صلاحية وقت الكرت المتصل."
            },
            deltaMb = 0.0,
            rateMbPerMin = 0.0,
            createdAtMillis = nowMillis
        )
    }

    fun evaluateUnexpectedDisconnectExpiration(
        voucherCode: String,
        consumedBytes: Long,
        remainBytes: Long,
        hasDataQuota: Boolean,
        hasTimeLimit: Boolean,
        timeLeftSeconds: Long,
        expirationHint: String?,
        nowMillis: Long
    ): SmartAlertTriggered? {
        val code = voucherCode.trim().ifEmpty { "ACTIVE" }
        val safeConsumed = max(0L, consumedBytes)
        val consumedLabel = HotspotLogic.toArabicBytes(safeConsumed)
        val isTimeExpired = expirationHint == "time" || (hasTimeLimit && timeLeftSeconds <= 60L)
        if (isTimeExpired) {
            return SmartAlertTriggered(
                packageName = "__nitro_time_expired__",
                appName = "وقت الكرت",
                severity = SmartAlertSeverity.QUOTA_LOW,
                title = "انتهت المدة المحددة للكرت",
                message = if (safeConsumed > 0L) {
                    "انتهت المدة المحددة للكرت ($code) وتم فصل الاتصال بعد استهلاك $consumedLabel. اضغط لإدخال كرت آخر من الدخول السريع."
                } else {
                    "انتهت المدة المحددة للكرت ($code) وتم فصل الاتصال. اضغط لإدخال كرت آخر من الدخول السريع."
                },
                deltaMb = 0.0,
                rateMbPerMin = 0.0,
                createdAtMillis = nowMillis
            )
        }

        val isQuotaExhausted = expirationHint == "quota" || (hasDataQuota && remainBytes <= 5L * 1024L * 1024L)
        if (!isQuotaExhausted && expirationHint.isNullOrBlank()) {
            return null
        }
        return SmartAlertTriggered(
            packageName = "__nitro_quota_exhausted__",
            appName = "رصيد الباقة",
            severity = SmartAlertSeverity.QUOTA_LOW,
            title = if (isQuotaExhausted) "انتهى رصيد الكرت بالكامل" else "انتهت صلاحية الكرت المتصل",
            message = "تم استهلاك $consumedLabel من باقة البيانات للكرت ($code) وانقطع الاتصال. اضغط لإدخال كرت آخر من الدخول السريع.",
            deltaMb = 0.0,
            rateMbPerMin = 0.0,
            createdAtMillis = nowMillis
        )
    }

    fun computeOverallSeverity(
        recentAlerts: List<SmartAlertTriggered>,
        remainingQuotaPercent: Int?,
        quotaWarningPercent: Int
    ): SmartAlertSeverity {
        if (remainingQuotaPercent != null && remainingQuotaPercent <= quotaWarningPercent) {
            return SmartAlertSeverity.QUOTA_LOW
        }
        if (recentAlerts.any { it.severity == SmartAlertSeverity.RAPID_DRAIN }) {
            return SmartAlertSeverity.RAPID_DRAIN
        }
        if (recentAlerts.any { it.severity == SmartAlertSeverity.HIGH || it.severity == SmartAlertSeverity.QUOTA_LOW }) {
            return SmartAlertSeverity.HIGH
        }
        return SmartAlertSeverity.NORMAL
    }
}
