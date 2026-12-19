package com.nitro.hotspot.alerts

import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

enum class LiveConnectionHealth(
    val key: String,
    val labelAr: String,
    val shortLabelAr: String
) {
    CONNECTED("CONNECTED", "متصل بالشبكة", "متصل"),
    UNSTABLE("UNSTABLE", "اتصال ضعيف", "غير مستقر"),
    GATEWAY_UNREACHABLE("GATEWAY_UNREACHABLE", "النظام لا يستجيب", "لا تستجيب"),
    CHECKING("CHECKING", "جارٍ التحقق", "جارٍ التحقق"),
    DISCONNECTED("DISCONNECTED", "غير متصل", "غير متصل")
}

enum class LiveMonitorRuntimeState(val key: String) {
    ACTIVE("ACTIVE"),
    PAUSED_NO_WIFI("PAUSED_NO_WIFI"),
    WAITING_LOGIN("WAITING_LOGIN"),
    PERMISSION_DENIED("PERMISSION_DENIED"),
    DISABLED("DISABLED")
}

data class SmartLiveNotificationSettings(
    val enabled: Boolean = true,
    val pingEnabled: Boolean = true,
    val showBalance: Boolean = true,
    val showTimeLeft: Boolean = true,
    val showValidity: Boolean = true,
    val gatewayHost: String = NitroLiveNotificationMath.DEFAULT_GATEWAY_HOST
)

data class LiveTelemetrySnapshot(
    val wifiConnected: Boolean = false,
    val hotspotLoggedIn: Boolean = false,
    val voucherCode: String = "",
    val remainBytes: Long? = null,
    val usedBytes: Long? = null,
    val hasDataQuota: Boolean = false,
    val timeLeftSeconds: Long? = null,
    val hasTimeLimit: Boolean = false,
    val telemetryKnown: Boolean = false,
    val validityRaw: String? = null,
    val expiresAtMillis: Long? = null,
    val speedProfile: String = "",
    val pingMs: Int? = null,
    val consecutivePingFailures: Int = 0,
    val isChecking: Boolean = false,
    val lastPingAtMillis: Long? = null,
    val lastTelemetrySyncAtMillis: Long = 0L,
    val lastUpdatedAtMillis: Long = 0L
)

object NitroLiveNotificationMath {

    const val DEFAULT_GATEWAY_HOST = "10.0.0.1"
    const val BASE_PING_INTERVAL_MS = 10_000L
    const val PING_TIMEOUT_MS = 1_000
    const val SCREEN_OFF_PING_INTERVAL_MS = 30_000L
    const val MAX_BACKOFF_INTERVAL_MS = 30_000L
    const val UNSTABLE_PING_THRESHOLD_MS = 150
    const val UNREACHABLE_FAILURE_THRESHOLD = 2
    const val INITIAL_STAGGER_MAX_MS = 4_000L
    const val JITTER_WINDOW_MS = 650L

    private val IPV4_REGEX = Regex("^\\d{1,3}(?:\\.\\d{1,3}){3}$")
    private val ROUTER_PLACEHOLDER_REGEX = Regex("^\\$\\([^)]+\\)$")

    fun sanitizeGatewayHost(raw: String?): String {
        val cleaned = raw.orEmpty()
            .trim()
            .replace(Regex("^https?://", RegexOption.IGNORE_CASE), "")
            .substringBefore('/')
            .substringBefore(':')
            .trim()
        if (cleaned.isEmpty()) return DEFAULT_GATEWAY_HOST
        if (IPV4_REGEX.matches(cleaned)) {
            val valid = cleaned.split('.').all { part ->
                val num = part.toIntOrNull()
                num != null && num in 0..255
            }
            if (valid) return cleaned
        }
        return DEFAULT_GATEWAY_HOST
    }

    /**
     * Deterministic per-device stagger in [0, 3999] ms so 150 concurrent clients
     * distribute their 10-second gateway checks evenly without burst spikes.
     */
    fun computeInitialStaggerDelayMs(deviceSeed: String): Long {
        val seed = deviceSeed.trim()
        if (seed.isEmpty()) return 1_250L
        var hash = 0x811c9dc5u
        for (ch in seed) {
            hash = hash xor ch.code.toUInt()
            hash *= 0x01000193u
        }
        return (hash.toLong() and 0xFFFFFFFFL) % INITIAL_STAGGER_MAX_MS
    }

    /**
     * Computes next probe delay with jitter, failure backoff, and screen-off power saving.
     */
    fun computeNextPingDelayMs(
        consecutiveFailures: Int,
        screenInteractive: Boolean,
        powerSaveMode: Boolean = false,
        jitterUnit: Double = 0.0
    ): Long {
        val safeFailures = max(0, consecutiveFailures)
        val clampedUnit = jitterUnit.coerceIn(-1.0, 1.0)
        val jitter = (clampedUnit * JITTER_WINDOW_MS.toDouble()).toLong()

        if (!screenInteractive || powerSaveMode) {
            return max(15_000L, SCREEN_OFF_PING_INTERVAL_MS + jitter)
        }

        val base = when {
            safeFailures <= 0 -> BASE_PING_INTERVAL_MS
            safeFailures == 1 -> 12_000L
            safeFailures == 2 -> 18_000L
            else -> MAX_BACKOFF_INTERVAL_MS
        }
        return min(MAX_BACKOFF_INTERVAL_MS + JITTER_WINDOW_MS, max(8_000L, base + jitter))
    }

    /**
     * Combines Wi-Fi transport state, MikroTik hotspot session state, and gateway ping.
     * A ping timeout alone NEVER counts as a hotspot logout.
     */
    fun evaluateConnectionHealth(
        wifiConnected: Boolean,
        hotspotLoggedIn: Boolean,
        pingEnabled: Boolean,
        pingMs: Int?,
        consecutivePingFailures: Int,
        isChecking: Boolean = false
    ): LiveConnectionHealth {
        if (!wifiConnected) return LiveConnectionHealth.DISCONNECTED
        if (isChecking) return LiveConnectionHealth.CHECKING
        if (!hotspotLoggedIn) return LiveConnectionHealth.DISCONNECTED
        if (!pingEnabled) return LiveConnectionHealth.CONNECTED

        val safeFailures = max(0, consecutivePingFailures)
        if (safeFailures >= UNREACHABLE_FAILURE_THRESHOLD) {
            return LiveConnectionHealth.GATEWAY_UNREACHABLE
        }
        if (safeFailures == 1) {
            return LiveConnectionHealth.UNSTABLE
        }
        if (pingMs == null || pingMs < 0) {
            return LiveConnectionHealth.CHECKING
        }
        if (pingMs >= UNSTABLE_PING_THRESHOLD_MS) {
            return LiveConnectionHealth.UNSTABLE
        }
        return LiveConnectionHealth.CONNECTED
    }

    fun resolveRuntimeState(
        enabled: Boolean,
        permissionGranted: Boolean,
        wifiConnected: Boolean,
        hotspotLoggedIn: Boolean
    ): LiveMonitorRuntimeState {
        if (!enabled) return LiveMonitorRuntimeState.DISABLED
        if (!permissionGranted) return LiveMonitorRuntimeState.PERMISSION_DENIED
        if (!hotspotLoggedIn) return LiveMonitorRuntimeState.WAITING_LOGIN
        if (!wifiConnected) return LiveMonitorRuntimeState.PAUSED_NO_WIFI
        return LiveMonitorRuntimeState.ACTIVE
    }

    fun formatPingLabel(
        pingEnabled: Boolean,
        wifiConnected: Boolean,
        pingMs: Int?,
        consecutiveFailures: Int
    ): String {
        if (!pingEnabled) return "معطّل"
        if (!wifiConnected) return "غير متصل"
        if (consecutiveFailures >= UNREACHABLE_FAILURE_THRESHOLD) return "لا يستجيب"
        if (pingMs != null && pingMs >= 0) {
            val shown = max(1, pingMs)
            return "$shown ms"
        }
        return "جارٍ القياس"
    }

    fun formatRemainBytesLabel(remainBytes: Long?, hasDataQuota: Boolean): String {
        if (remainBytes == null) return "غير متوفر"
        val safe = max(0L, remainBytes)
        if (safe == 0L && !hasDataQuota) return "غير محدود"
        val kb = 1024.0
        val mb = 1024.0 * 1024.0
        val gb = 1024.0 * 1024.0 * 1024.0
        return when {
            safe >= gb -> {
                val value = safe / gb
                val formatted = if (value >= 10.0) {
                    String.format(java.util.Locale.US, "%.1f", value)
                } else {
                    String.format(java.util.Locale.US, "%.2f", value)
                        .trimEnd('0')
                        .trimEnd('.')
                }
                "$formatted GB"
            }
            safe >= mb -> {
                val value = safe / mb
                val formatted = if (value >= 100.0) {
                    value.roundToInt().toString()
                } else {
                    String.format(java.util.Locale.US, "%.1f", value)
                        .trimEnd('0')
                        .trimEnd('.')
                }
                "$formatted MB"
            }
            safe >= kb -> "${(safe / kb).roundToInt()} KB"
            else -> "$safe B"
        }
    }

    fun sanitizeVoucherCode(raw: String?): String {
        val clean = raw?.trim().orEmpty()
        if (clean.isEmpty()) return ""
        if (ROUTER_PLACEHOLDER_REGEX.matches(clean)) return ""
        val lower = clean.lowercase()
        if (clean == "متصل" ||
            clean == "غير متوفر" ||
            clean == "غير معروف" ||
            lower == "active" ||
            lower == "connected" ||
            lower == "null" ||
            lower == "undefined"
        ) {
            return ""
        }
        return clean
    }

    fun formatSessionTimeLeftLabel(
        timeLeftSeconds: Long?,
        hasTimeLimit: Boolean,
        telemetryKnown: Boolean = true
    ): String {
        if (!telemetryKnown && !hasTimeLimit && timeLeftSeconds == null) {
            return "غير متوفر"
        }
        if (!hasTimeLimit) return "مفتوح"
        if (timeLeftSeconds == null) return "غير متوفر"
        val safe = max(0L, timeLeftSeconds)
        if (safe == 0L) return "00:00"
        val days = safe / 86_400L
        val hours = (safe % 86_400L) / 3_600L
        val mins = (safe % 3_600L) / 60L
        val secs = safe % 60L
        val hh = String.format(java.util.Locale.US, "%02d", hours)
        val mm = String.format(java.util.Locale.US, "%02d", mins)
        val ss = String.format(java.util.Locale.US, "%02d", secs)
        return when {
            days > 0L -> "${days}ي $hh:$mm"
            hours > 0L -> "$hh:$mm"
            mins > 0L -> "00:$mm"
            else -> "00:00:$ss"
        }
    }

    fun formatArabicDaysCount(days: Long): String {
        val safe = max(0L, days)
        return when {
            safe == 0L -> "أقل من يوم"
            safe == 1L -> "يوم واحد"
            safe == 2L -> "يومان"
            safe <= 10L -> "$safe أيام"
            else -> "$safe يوماً"
        }
    }

    fun resolveValidityLabel(
        explicitValidityRaw: String?,
        expiresAtMillis: Long?,
        timeLeftSeconds: Long?,
        hasTimeLimit: Boolean,
        telemetryKnown: Boolean = true,
        nowMillis: Long = System.currentTimeMillis()
    ): String {
        val cleanExplicit = explicitValidityRaw?.trim().orEmpty()
        if (cleanExplicit.isNotEmpty() &&
            !ROUTER_PLACEHOLDER_REGEX.matches(cleanExplicit) &&
            cleanExplicit != "غير محددة" &&
            cleanExplicit != "غير متوفر" &&
            cleanExplicit != "--"
        ) {
            return cleanExplicit
        }
        if (expiresAtMillis != null && expiresAtMillis > 0L) {
            val diffSec = max(0L, (expiresAtMillis - nowMillis) / 1000L)
            if (diffSec == 0L) return "منتهية"
            if (diffSec >= 86_400L) {
                val days = ceil(diffSec.toDouble() / 86_400.0).toLong()
                return formatArabicDaysCount(days)
            }
            val hours = max(1L, ceil(diffSec.toDouble() / 3_600.0).toLong())
            return when (hours) {
                1L -> "ساعة واحدة"
                2L -> "ساعتان"
                else -> "$hours ساعات"
            }
        }
        if (hasTimeLimit && timeLeftSeconds != null && timeLeftSeconds > 0L) {
            if (timeLeftSeconds >= 86_400L) {
                return formatArabicDaysCount(timeLeftSeconds / 86_400L)
            }
            return "أقل من يوم"
        }
        if (!telemetryKnown) {
            return "غير متوفر"
        }
        return "غير محددة"
    }

    fun buildCollapsedSummaryLine(
        settings: SmartLiveNotificationSettings,
        snapshot: LiveTelemetrySnapshot,
        health: LiveConnectionHealth,
        nowMillis: Long = System.currentTimeMillis()
    ): String {
        if (health == LiveConnectionHealth.DISCONNECTED) {
            return "انقطع اتصال Wi-Fi — بانتظار عودة الشبكة"
        }
        val parts = mutableListOf<String>()
        if (settings.pingEnabled) {
            parts.add(
                formatPingLabel(
                    pingEnabled = true,
                    wifiConnected = snapshot.wifiConnected,
                    pingMs = snapshot.pingMs,
                    consecutiveFailures = snapshot.consecutivePingFailures
                )
            )
        }
        if (settings.showBalance) {
            parts.add(formatRemainBytesLabel(snapshot.remainBytes, snapshot.hasDataQuota))
        }
        if (settings.showTimeLeft) {
            parts.add(
                formatSessionTimeLeftLabel(
                    timeLeftSeconds = snapshot.timeLeftSeconds,
                    hasTimeLimit = snapshot.hasTimeLimit,
                    telemetryKnown = snapshot.telemetryKnown
                )
            )
        }
        if (settings.showValidity && parts.size < 3) {
            parts.add(
                resolveValidityLabel(
                    explicitValidityRaw = snapshot.validityRaw,
                    expiresAtMillis = snapshot.expiresAtMillis,
                    timeLeftSeconds = snapshot.timeLeftSeconds,
                    hasTimeLimit = snapshot.hasTimeLimit,
                    telemetryKnown = snapshot.telemetryKnown,
                    nowMillis = nowMillis
                )
            )
        }
        if (parts.isEmpty()) {
            return health.labelAr
        }
        return parts.joinToString("  •  ")
    }

    fun maskVoucherForNotification(raw: String): String {
        val clean = sanitizeVoucherCode(raw)
        if (clean.isEmpty()) return ""
        if (clean.length <= 4) return clean
        return "${clean.take(4)}••"
    }

    fun sanitizeSpeedProfile(raw: String?): String {
        val clean = raw?.trim().orEmpty()
        if (clean.isEmpty()) return ""
        if (ROUTER_PLACEHOLDER_REGEX.matches(clean)) return ""
        if (clean == "—" || clean == "--" || clean.equals("null", ignoreCase = true) || clean.equals("undefined", ignoreCase = true)) {
            return ""
        }
        return clean.take(64)
    }

    fun formatSpeedProfileLabel(rawSpeed: String?): String {
        val clean = sanitizeSpeedProfile(rawSpeed)
        if (clean.isEmpty()) return "سرعة افتراضية"
        val lower = clean.lowercase()
        return when {
            lower == "1m/1m" || lower.contains("اقتصادي") || lower.contains("eco") -> "سرعة اقتصادية"
            lower == "1m/2m" || lower.contains("بطي") || lower.contains("slow") -> "سرعة بطيئة"
            lower == "2m/4m" || lower.contains("متوسط") || lower.contains("normal") -> "سرعة متوسطة"
            lower == "4m/8m" || lower.contains("عالي") || lower.contains("high") -> "سرعة عالية"
            lower == "0m/0m" || lower.contains("بلا حدود") || lower.contains("nitro") -> "سرعة بلا حدود"
            lower.contains("إدارة") || lower.contains("أدارة") || lower.contains("manager") -> "خاص بالإدارة"
            lower == "default" || lower == "افتراضي" || lower == "افتراضية" || lower == "السرعة الافتراضية" || lower == "سرعة افتراضية" -> "سرعة افتراضية"
            else -> {
                val primary = clean.substringBefore('/').trim()
                primary.ifEmpty { clean }
            }
        }
    }

    fun computeConsumedPercent(
        usedBytes: Long?,
        remainBytes: Long?,
        hasDataQuota: Boolean
    ): Int? {
        if (!hasDataQuota) return null
        if (remainBytes == null || usedBytes == null) return null
        val safeUsed = max(0L, usedBytes)
        val safeRemain = max(0L, remainBytes)
        val total = safeUsed + safeRemain
        if (total <= 0L) return null
        return ((safeUsed.toDouble() / total.toDouble()) * 100.0)
            .roundToInt()
            .coerceIn(0, 100)
    }

    fun formatConsumedPercentLabel(
        usedBytes: Long?,
        remainBytes: Long?,
        hasDataQuota: Boolean
    ): String {
        val pct = computeConsumedPercent(
            usedBytes = usedBytes,
            remainBytes = remainBytes,
            hasDataQuota = hasDataQuota
        ) ?: return "—"
        return "$pct%"
    }
}
