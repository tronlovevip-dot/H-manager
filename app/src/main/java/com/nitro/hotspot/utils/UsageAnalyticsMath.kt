package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.MikrotikApiStatus
import com.nitro.hotspot.data.model.UsagePeriodFilter
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.max
import org.json.JSONObject

data class UsageDeltaCheckpoint(
    val voucherCode: String,
    val lastTotalBytes: Long,
    val lastUptimeSeconds: Long
)

data class UsageDeltaOutput(
    val deltaBytes: Long,
    val deltaSeconds: Long,
    val nextCheckpoint: UsageDeltaCheckpoint,
    val counterWasReset: Boolean,
    val voucherSwitched: Boolean
)

object UsageAnalyticsMath {

    private val winVoucherRegex = Regex("\\bWIN[A-Z0-9_-]{2,}\\b", RegexOption.IGNORE_CASE)

    fun formatDateYmd(timeMillis: Long = System.currentTimeMillis()): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return sdf.format(Date(timeMillis))
    }

    fun dateYmdDaysAgo(daysAgo: Int, nowMillis: Long = System.currentTimeMillis()): String {
        val cal = Calendar.getInstance().apply {
            timeInMillis = nowMillis
            add(Calendar.DAY_OF_YEAR, -max(0, daysAgo))
        }
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return sdf.format(cal.time)
    }

    private fun extractStatusJsonObject(rawBody: String): JSONObject? {
        val tagRegex = Regex(
            "<(?:script|div|span|pre)[^>]*id=[\"']?nitro-status-json[\"']?[^>]*>([\\s\\S]*?)</(?:script|div|span|pre)>",
            RegexOption.IGNORE_CASE
        )
        val tagMatch = tagRegex.find(rawBody)
        if (tagMatch != null) {
            val inner = tagMatch.groupValues[1].trim()
            val start = inner.indexOf('{')
            val end = inner.lastIndexOf('}')
            if (start in 0 until end) {
                runCatching { return JSONObject(inner.substring(start, end + 1)) }
            }
        }
        val trimmed = rawBody.trim()
        val start = trimmed.indexOf('{')
        val end = trimmed.lastIndexOf('}')
        if (start in 0 until end) {
            runCatching { return JSONObject(trimmed.substring(start, end + 1)) }
        }
        return null
    }

    private fun cleanJsonString(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        if (Regex("^\\$\\([^)]+\\)$").matches(trimmed)) return null
        return trimmed
    }

    private fun firstCleanJsonString(obj: JSONObject, vararg keys: String): String {
        for (key in keys) {
            if (!obj.has(key) || obj.isNull(key)) continue
            val candidate = cleanJsonString(obj.optString(key, ""))
            if (!candidate.isNullOrBlank()) return candidate
        }
        return ""
    }

    /**
     * Parses `http://10.0.0.1/status?var=callBack` / `/api_status.html` JSON payloads
     * (including HTML wrapping `#nitro-status-json`).
     */
    fun parseMikrotikApiStatusJson(rawBody: String): MikrotikApiStatus? {
        val trimmed = rawBody.trim()
        if (trimmed.isEmpty()) return null

        val obj = extractStatusJsonObject(trimmed) ?: return null

        val rawLoggedIn = when {
            obj.has("logged_in") -> obj.opt("logged_in")
            obj.has("loggedIn") -> obj.opt("loggedIn")
            obj.has("logged-in") -> obj.opt("logged-in")
            else -> null
        }

        val rawUsername = firstCleanJsonString(
            obj,
            "username",
            "user",
            "user_name",
            "userName",
            "user-name"
        )
        val username = if (rawUsername in setOf("متصل", "غير متوفر", "ACTIVE", "connected")) "" else rawUsername

        val loggedIn = when (rawLoggedIn) {
            is Boolean -> rawLoggedIn
            is Number -> rawLoggedIn.toInt() == 1
            is String -> {
                val lower = cleanJsonString(rawLoggedIn)?.lowercase().orEmpty()
                when (lower) {
                    "true", "yes", "1", "on", "active" -> true
                    "false", "no", "0", "off" -> false
                    else -> username.isNotBlank()
                }
            }
            else -> username.isNotBlank()
        }

        val mac = firstCleanJsonString(obj, "mac", "mac_address", "macAddress", "mac-address")

        val bytesIn = listOf("bytes_in", "bytesIn", "bytes-in", "bytes_in_nice", "bytesInNice")
            .firstNotNullOfOrNull { key ->
                if (obj.has(key) && !obj.isNull(key)) HotspotLogic.parseMikrotikByteValue(obj.opt(key)) else null
            } ?: 0L
        val bytesOut = listOf("bytes_out", "bytesOut", "bytes-out", "bytes_out_nice", "bytesOutNice")
            .firstNotNullOfOrNull { key ->
                if (obj.has(key) && !obj.isNull(key)) HotspotLogic.parseMikrotikByteValue(obj.opt(key)) else null
            } ?: 0L

        val remainKeys = listOf(
            "remain_bytes_total",
            "remainBytesTotal",
            "remain-bytes-total",
            "remain_bytes",
            "remainBytes",
            "remain-bytes",
            "bytes_remain",
            "remaining_bytes",
            "traffic_left",
            "remain_bytes_total_nice",
            "remainBytesTotalNice",
            "remain_bytes_nice",
            "remainBytesNice"
        )
        var parsedRemain: Long? = null
        var hasUnlimitedDataExplicit = false
        for (key in remainKeys) {
            if (!obj.has(key) || obj.isNull(key)) continue
            val rawVal = obj.opt(key)
            val parsedVal = HotspotLogic.parseMikrotikByteValue(rawVal)
            if (parsedVal != null) {
                parsedRemain = parsedVal
                break
            }
            if (rawVal is String && HotspotLogic.isExplicitUnlimitedValue(rawVal)) {
                hasUnlimitedDataExplicit = true
            }
        }
        val remainBytesProvided = parsedRemain != null || hasUnlimitedDataExplicit
        val remainBytes = (parsedRemain ?: 0L).coerceAtLeast(0L)

        val uptimeRaw = firstCleanJsonString(obj, "uptime", "session_uptime", "sessionUptime")
        val rawTimeLeftCandidate = firstCleanJsonString(
            obj,
            "time_left",
            "timeLeft",
            "time-left",
            "session_time_left",
            "sessionTimeLeft",
            "session-time-left",
            "remaining_time",
            "uptime_left",
            "session_time_left_nice"
        )
        val hasUnlimitedTimeExplicit = HotspotLogic.isExplicitUnlimitedValue(rawTimeLeftCandidate)
        val timeLeftRaw = if (hasUnlimitedTimeExplicit) "" else rawTimeLeftCandidate
        val timeLeftProvided = timeLeftRaw.isNotBlank() || hasUnlimitedTimeExplicit

        val uptimeSeconds = parseFlexibleDuration(uptimeRaw)
        val timeLeftSeconds = parseFlexibleDuration(timeLeftRaw)
        val rawValidity = firstCleanJsonString(
            obj,
            "validity",
            "card_validity",
            "cardValidity",
            "valid_until",
            "validUntil",
            "expires_at",
            "expiresAt",
            "expire_date",
            "expireDate"
        )
        val validityRaw = if (rawValidity in setOf("غير محددة", "غير متوفر", "--")) "" else rawValidity

        return MikrotikApiStatus(
            loggedIn = loggedIn,
            username = username,
            mac = mac,
            bytesIn = bytesIn.coerceAtLeast(0L),
            bytesOut = bytesOut.coerceAtLeast(0L),
            remainBytes = remainBytes,
            uptimeRaw = uptimeRaw,
            uptimeSeconds = uptimeSeconds,
            timeLeftRaw = timeLeftRaw,
            timeLeftSeconds = timeLeftSeconds,
            validityRaw = validityRaw,
            remainBytesProvided = remainBytesProvided,
            hasDataQuota = parsedRemain != null && parsedRemain > 0L,
            hasUnlimitedDataExplicit = hasUnlimitedDataExplicit,
            timeLeftProvided = timeLeftProvided,
            hasTimeLimit = timeLeftRaw.isNotBlank() || timeLeftSeconds > 0L,
            hasUnlimitedTimeExplicit = hasUnlimitedTimeExplicit,
            hasTelemetryPayload = remainBytesProvided || timeLeftProvided ||
                bytesIn > 0L || bytesOut > 0L || uptimeRaw.isNotBlank() || validityRaw.isNotBlank()
        )
    }

    fun parseMikrotikStatusPayload(rawBody: String): MikrotikApiStatus? {
        return parseMikrotikApiStatusJson(rawBody) ?: HotspotLogic.parseMikrotikHtmlStatusSnapshot(rawBody)
    }

    fun parseFlexibleDuration(raw: String): Long {
        val cleaned = raw.trim()
        if (cleaned.isEmpty()) return 0L
        cleaned.toLongOrNull()?.let { return max(0L, it) }
        return HotspotLogic.parseDurationToSeconds(cleaned)
    }

    /**
     * Computes accurate byte and time increments while safely handling:
     * 1) Counter resets when a router reconnects or counters drop below previous values.
     * 2) Voucher switching so an old voucher's historical byte count is never credited as new usage.
     */
    fun computeUsageDelta(
        previous: UsageDeltaCheckpoint?,
        currentVoucher: String,
        currentTotalBytes: Long,
        currentUptimeSeconds: Long
    ): UsageDeltaOutput {
        val safeVoucher = currentVoucher.trim()
        val safeBytes = max(0L, currentTotalBytes)
        val safeSeconds = max(0L, currentUptimeSeconds)

        if (safeVoucher.isEmpty()) {
            return UsageDeltaOutput(
                deltaBytes = 0L,
                deltaSeconds = 0L,
                nextCheckpoint = previous ?: UsageDeltaCheckpoint("", 0L, 0L),
                counterWasReset = false,
                voucherSwitched = false
            )
        }

        if (previous == null || previous.voucherCode != safeVoucher) {
            val switched = previous != null && previous.voucherCode.isNotEmpty()
            // Fresh session counters (e.g., new card login within first 30s) can credit initial bytes/uptime directly.
            // Mid-session attach uses current counters as baseline to avoid double-counting old session usage.
            val isFreshSession = safeSeconds <= 30L
            return UsageDeltaOutput(
                deltaBytes = if (isFreshSession) safeBytes else 0L,
                deltaSeconds = if (isFreshSession) safeSeconds else 0L,
                nextCheckpoint = UsageDeltaCheckpoint(
                    voucherCode = safeVoucher,
                    lastTotalBytes = safeBytes,
                    lastUptimeSeconds = safeSeconds
                ),
                counterWasReset = false,
                voucherSwitched = switched
            )
        }

        val byteReset = safeBytes < previous.lastTotalBytes
        val timeReset = safeSeconds < previous.lastUptimeSeconds

        val deltaBytes = if (byteReset) {
            safeBytes
        } else {
            safeBytes - previous.lastTotalBytes
        }

        val deltaSeconds = if (timeReset) {
            safeSeconds
        } else {
            safeSeconds - previous.lastUptimeSeconds
        }

        return UsageDeltaOutput(
            deltaBytes = max(0L, deltaBytes),
            deltaSeconds = max(0L, deltaSeconds),
            nextCheckpoint = UsageDeltaCheckpoint(
                voucherCode = safeVoucher,
                lastTotalBytes = safeBytes,
                lastUptimeSeconds = safeSeconds
            ),
            counterWasReset = byteReset || timeReset,
            voucherSwitched = false
        )
    }

    fun filterRecordsByPeriod(
        records: List<DailyUsagePoint>,
        period: UsagePeriodFilter,
        nowMillis: Long = System.currentTimeMillis()
    ): List<DailyUsagePoint> {
        val minDate = dateYmdDaysAgo(period.daysCount - 1, nowMillis)
        val maxDate = formatDateYmd(nowMillis)
        return records
            .filter { it.date >= minDate && it.date <= maxDate }
            .sortedBy { it.date }
    }

    fun isWinGiftVoucher(code: String): Boolean {
        val clean = code.trim().uppercase()
        return clean.startsWith("WIN") && clean.length >= 4 &&
            Regex("^[0-9a-zA-Z_-]+$").matches(clean)
    }

    fun extractWinVoucherCodes(text: String): List<String> {
        if (text.isBlank()) return emptyList()
        return winVoucherRegex.findAll(text)
            .map { it.value.trim().uppercase() }
            .distinct()
            .toList()
    }

    fun sanitizeVoucherDocId(code: String): String {
        val cleaned = HotspotLogic.normalizeCardInput(
            code,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return cleaned.take(64).ifBlank { "voucher_${System.currentTimeMillis()}" }
    }

    fun formatCompactArabicDuration(seconds: Long): String {
        val safe = max(0L, seconds)
        if (safe == 0L) return "0 ثانية"
        val days = safe / 86400L
        val hours = (safe % 86400L) / 3600L
        val mins = (safe % 3600L) / 60L
        val secs = safe % 60L
        val parts = mutableListOf<String>()
        if (days > 0L) parts.add("$days يوم")
        if (hours > 0L) parts.add("$hours ساعة")
        if (mins > 0L) parts.add("$mins دقيقة")
        if (secs > 0L && days == 0L && hours == 0L) parts.add("$secs ثانية")
        return parts.joinToString(" ")
    }
}
