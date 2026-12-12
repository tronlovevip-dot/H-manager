package com.nitro.hotspot.alerts

import com.nitro.hotspot.data.model.SmartAlertSeverity
import kotlin.math.max
import kotlin.math.roundToInt

data class SmartAlertConfig(
    val enabled: Boolean = true,
    val thresholdMb: Double = 250.0,
    val windowMinutes: Int = 15,
    val sensitivity: String = "medium",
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
        nowMillis: Long
    ): SmartAlertTriggered? {
        if (remainBytes <= 0L || totalBytesUsedPlusRemain <= 0L) return null
        val pct = ((remainBytes.toDouble() / totalBytesUsedPlusRemain.toDouble()) * 100.0)
            .toInt()
            .coerceIn(0, 100)
        if (pct > quotaWarningPercent.coerceIn(5, 80)) return null

        val cooldownMs = max(5, cooldownMinutes) * 60_000L
        if (lastQuotaAlertAtMillis > 0L && (nowMillis - lastQuotaAlertAtMillis) < cooldownMs) {
            return null
        }

        return SmartAlertTriggered(
            packageName = "__nitro_quota__",
            appName = "رصيد الباقة",
            severity = SmartAlertSeverity.QUOTA_LOW,
            title = "تنبيه اقتراب نفاد الرصيد ($pct%)",
            message = "تبقى أقل من $pct% من رصيد باقة الهوتسبوت النشطة. يُنصح بمراجعة استهلاك التطبيقات.",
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
        nowMillis: Long
    ): SmartAlertTriggered? {
        if (timeLeftSeconds <= 0L) return null
        val minsLeft = (timeLeftSeconds / 60L).toInt().coerceAtLeast(1)
        val thresholdMins = timeWarningMinutes.coerceIn(5, 180)
        if (minsLeft > thresholdMins) return null

        val cooldownMs = max(5, cooldownMinutes) * 60_000L
        if (lastTimeAlertAtMillis > 0L && (nowMillis - lastTimeAlertAtMillis) < cooldownMs) {
            return null
        }

        return SmartAlertTriggered(
            packageName = "__nitro_time__",
            appName = "وقت الكرت",
            severity = SmartAlertSeverity.QUOTA_LOW,
            title = "تنبيه اقتراب انتهاء الوقت ($minsLeft د)",
            message = "تبقى حوالي $minsLeft دقيقة على انتهاء صلاحية وقت الكرت المتصل.",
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
