package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.SpeedOption
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import org.json.JSONObject

data class NormalizeInputOptions(
    val removeWhiteSpaces: Boolean = true,
    val toArabicNumbers: Boolean = true,
    val toLower: Boolean = false,
    val toUpper: Boolean = false,
    val onlyNumbers: Boolean = false,
    val onlyAlphanumeric: Boolean = false
)

data class CardValidationResult(
    val valid: Boolean,
    val error: String? = null
)

data class UniformCardCredentials(
    val username: String,
    val password: String
)

data class UsageStats(
    val percentage: Int,
    val sweepFraction: Float,
    val accentColorHex: Long
)

enum class BalanceTier {
    OPTIMAL,
    GOOD,
    LOW,
    CRITICAL
}

data class BalanceBreakdown(
    val totalBytes: Long,
    val remainingBytes: Long,
    val downloadBytes: Long,
    val uploadBytes: Long,
    val remainingPercent: Int,
    val downloadPercent: Int,
    val uploadPercent: Int,
    val tier: BalanceTier,
    val tierLabel: String,
    val accentColorHex: Long
)

data class BalanceChartPoint(
    val x: Float,
    val y: Float,
    val value: Int
)

data class BalanceAreaChartData(
    val points: List<BalanceChartPoint>,
    val gridLineYs: List<Float>,
    val latestValue: Int,
    val minValue: Int,
    val maxValue: Int
)

data class ConnectionStatusDisplay(
    val isOnline: Boolean,
    val label: String,
    val compactLabel: String,
    val ariaLabel: String
)

object HotspotLogic {

    private data class ErrorPattern(val pattern: String, val message: String)

    private val errorPatterns = listOf(
        ErrorPattern("user&not found", "لقد ادخلت الكرت بطريقة غير صحيحة، الرجاء المحاولة مرة اخرى"),
        ErrorPattern("simultaneous session limit reached|no more sessions are allowed", "المعذرة ، هذا الكرت مستخدم حالياً في جهاز آخر"),
        ErrorPattern("invalid password", "تاكد من كتابة كلمة المرور بشكل صحيح"),
        ErrorPattern("uptime limit reached|No more online time|uptime limit", "عذراً لقد انتهى الوقت المتاح لك"),
        ErrorPattern("traffic limit|transfer limit reached", "لقد انتهى رصيد هذا الكرت"),
        ErrorPattern("invalid username or password|not found", "لقد ادخلت اسم المستخدم بطريقة غير صحيحة، الرجاء المحاولة مرة اخرى"),
        ErrorPattern("no valid profile found", "لقد انتهى صلاحية هذا الكرت"),
        ErrorPattern("invalid Calling-Station-Id", "هذا الكرت مقترن بجهاز آخر!"),
        ErrorPattern("server&is&not&responding", "يرجى الانتظار، يتم الآن اعادة تشغيل الشبكة، هذه العملية قد تستغرق بعض الوقت"),
        ErrorPattern("web&browser&did&not&send", "يرجى محاولة ادخال الكرت مرة اخرى")
    )

    fun normalizeCardInput(
        rawValue: String,
        options: NormalizeInputOptions = NormalizeInputOptions()
    ): String {
        var value = rawValue
        if (options.removeWhiteSpaces) {
            value = value.replace(" ", "")
        }
        if (options.toLower) {
            value = value.lowercase()
        }
        if (options.toUpper) {
            value = value.uppercase()
        }
        if (options.toArabicNumbers) {
            value = value
                .replace(":", "0")
                .replace("٠", "0")
                .replace("١", "1")
                .replace("٢", "2")
                .replace("٣", "3")
                .replace("٤", "4")
                .replace("٥", "5")
                .replace("٦", "6")
                .replace("٧", "7")
                .replace("٨", "8")
                .replace("٩", "9")
        }
        if (options.onlyNumbers) {
            value = value.replace(Regex("\\D"), "")
        }
        if (options.onlyAlphanumeric) {
            value = value.replace(Regex("[^0-9a-zA-Z]"), "")
        }
        return value
    }

    fun toArabicTime(duration: String): String {
        if (duration.isBlank()) return ""
        var rest = duration
        var days = ""
        var hours = ""
        var minutes = ""
        var seconds = ""

        if ('d' in rest) {
            val parts = rest.split('d', limit = 2)
            if (parts[0].isNotBlank()) days = "${parts[0]} يوم "
            rest = parts.getOrElse(1) { "" }
        }
        if ('h' in rest) {
            val parts = rest.split('h', limit = 2)
            if (parts[0].isNotBlank()) hours = "${parts[0]} ساعة "
            rest = parts.getOrElse(1) { "" }
        }
        if ('m' in rest) {
            val parts = rest.split('m', limit = 2)
            if (parts[0].isNotBlank()) minutes = "${parts[0]} دقيقة "
            rest = parts.getOrElse(1) { "" }
        }
        if ('s' in rest) {
            val parts = rest.split('s', limit = 2)
            if (parts[0].isNotBlank()) seconds = "${parts[0]} ثانية "
        }

        return "$days$hours$minutes$seconds".trim()
    }

    fun toArabicBytes(bytes: Long): String {
        if (bytes <= 0L) return "0 بايت"
        val value = bytes.toDouble()
        return when {
            bytes < 1024L -> "${value.roundToInt()} بايت"
            bytes < 1048576L -> "${(value / 1024.0).roundToInt()} كيلوبايت"
            bytes < 1073741824L -> "${(value / 1048576.0).roundToInt()} ميجابايت"
            else -> String.format(java.util.Locale.US, "%.2f جيجابايت", value / 1073741824.0)
        }
    }

    fun formatBytes(bytes: Long): String = toArabicBytes(bytes)

    fun hideHalfCard(username: String): String {
        if (username.isEmpty()) return ""
        return "${username.take(4)}**"
    }

    fun toArabicError(errorText: String?): String {
        val normalized = errorText.orEmpty()
        for (entry in errorPatterns) {
            when {
                entry.pattern.contains('&') -> {
                    val tokens = entry.pattern.split('&')
                    if (tokens.all { normalized.contains(it) }) return entry.message
                }
                entry.pattern.contains('|') -> {
                    val tokens = entry.pattern.split('|')
                    if (tokens.any { normalized.contains(it) }) return entry.message
                }
                normalized.contains(entry.pattern) -> return entry.message
            }
        }
        return "حصل خطأ: $normalized"
    }

    fun calculateUsageStats(usedBytes: Long, remainingBytes: Long): UsageStats {
        val safeUsed = max(0L, usedBytes)
        val safeRemain = max(0L, remainingBytes)
        val total = safeUsed + safeRemain
        val percentage = if (total == 0L) 100 else ((safeRemain.toDouble() / total.toDouble()) * 100.0).toInt()
        val clamped = percentage.coerceIn(0, 100)
        val colorHex = when {
            clamped > 75 -> 0xFF22C55EL
            clamped > 50 -> 0xFFEAB308L
            clamped > 25 -> 0xFFF97316L
            else -> 0xFFDC2626L
        }
        return UsageStats(
            percentage = clamped,
            sweepFraction = clamped / 100f,
            accentColorHex = colorHex
        )
    }

    fun calculateBalanceBreakdown(
        bytesIn: Long,
        bytesOut: Long,
        remainBytesTotal: Long
    ): BalanceBreakdown {
        val uploadBytes = max(0L, bytesIn)
        val downloadBytes = max(0L, bytesOut)
        val remainingBytes = max(0L, remainBytesTotal)
        val totalBytes = uploadBytes + downloadBytes + remainingBytes

        if (totalBytes <= 0L) {
            return BalanceBreakdown(
                totalBytes = 0L,
                remainingBytes = 0L,
                downloadBytes = 0L,
                uploadBytes = 0L,
                remainingPercent = 100,
                downloadPercent = 0,
                uploadPercent = 0,
                tier = BalanceTier.OPTIMAL,
                tierLabel = "ممتاز",
                accentColorHex = 0xFF10B981L
            )
        }

        val remainingPercent = ((remainingBytes.toDouble() / totalBytes.toDouble()) * 100.0)
            .toInt()
            .coerceIn(0, 100)
        val downloadPercent = ((downloadBytes.toDouble() / totalBytes.toDouble()) * 100.0)
            .roundToInt()
            .coerceIn(0, 100 - remainingPercent)
        val uploadPercent = max(0, 100 - remainingPercent - downloadPercent)

        val (tier, label, accent) = when {
            remainingPercent >= 70 -> Triple(BalanceTier.OPTIMAL, "ممتاز", 0xFF10B981L)
            remainingPercent >= 40 -> Triple(BalanceTier.GOOD, "جيد", 0xFF0EA5E9L)
            remainingPercent >= 18 -> Triple(BalanceTier.LOW, "منخفض", 0xFFF59E0BL)
            else -> Triple(BalanceTier.CRITICAL, "حرج", 0xFFEF4444L)
        }

        return BalanceBreakdown(
            totalBytes = totalBytes,
            remainingBytes = remainingBytes,
            downloadBytes = downloadBytes,
            uploadBytes = uploadBytes,
            remainingPercent = remainingPercent,
            downloadPercent = downloadPercent,
            uploadPercent = uploadPercent,
            tier = tier,
            tierLabel = label,
            accentColorHex = accent
        )
    }

    fun buildBalanceAreaChart(
        rawValues: List<Int>,
        width: Float = 320f,
        height: Float = 104f,
        padX: Float = 12f,
        padY: Float = 14f
    ): BalanceAreaChartData {
        val sanitized = (if (rawValues.isNotEmpty()) rawValues else listOf(100))
            .map { it.coerceIn(0, 100) }
        val series = if (sanitized.size == 1) listOf(sanitized[0], sanitized[0]) else sanitized

        val usableW = max(10f, width - padX * 2f)
        val usableH = max(10f, height - padY * 2f)
        val baselineY = height - padY

        val rawMin = series.minOrNull() ?: 0
        val rawMax = series.maxOrNull() ?: 100
        val minBound = max(0, floor((rawMin - 8) / 5.0).toInt() * 5)
        val maxBound = min(100, ceil((rawMax + 6) / 5.0).toInt() * 5)
        val span = max(12, maxBound - minBound).toFloat()

        val points = series.mapIndexed { idx, value ->
            val x = if (series.size == 1) {
                padX + usableW / 2f
            } else {
                padX + (idx.toFloat() / (series.size - 1).toFloat()) * usableW
            }
            val ratio = (value - minBound).toFloat() / span
            val y = baselineY - ratio * usableH
            BalanceChartPoint(x = x, y = y, value = value)
        }

        val gridLineYs = listOf(0.25f, 0.5f, 0.75f).map { pct -> padY + usableH * pct }

        return BalanceAreaChartData(
            points = points,
            gridLineYs = gridLineYs,
            latestValue = points.last().value,
            minValue = rawMin,
            maxValue = rawMax
        )
    }

    fun getDefaultSpeedOption(speedOptions: List<SpeedOption>): SpeedOption? {
        val visible = speedOptions.filter { it.visible }
        if (visible.isEmpty()) return null
        return visible.firstOrNull { it.isDefault } ?: visible.first()
    }

    fun getConnectionStatusDisplay(isOnline: Boolean): ConnectionStatusDisplay {
        return if (isOnline) {
            ConnectionStatusDisplay(
                isOnline = true,
                label = "متصل بالإنترنت",
                compactLabel = "متصل",
                ariaLabel = "حالة الاتصال: متصل بالإنترنت"
            )
        } else {
            ConnectionStatusDisplay(
                isOnline = false,
                label = "انقطع الاتصال",
                compactLabel = "انقطع الاتصال",
                ariaLabel = "حالة الاتصال: انقطع الاتصال بالإنترنت"
            )
        }
    }

    fun validateCardCode(rawCode: String): CardValidationResult {
        val normalized = normalizeCardInput(
            rawCode,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim()

        if (normalized.isEmpty()) {
            return CardValidationResult(valid = false, error = "يرجى إدخال رقم الكرت للمتابعة")
        }
        if (normalized.length < 4) {
            return CardValidationResult(valid = false, error = "رقم الكرت يجب أن لا يقل عن 4 خانات")
        }
        if (!Regex("^[0-9a-zA-Z_-]+$").matches(normalized)) {
            return CardValidationResult(valid = false, error = "يُسمح بالأرقام والحروف الإنجليزية فقط")
        }
        return CardValidationResult(valid = true, error = null)
    }

    fun buildUniformCardCredentials(rawCode: String): UniformCardCredentials {
        val clean = normalizeCardInput(
            rawCode,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim()
        return UniformCardCredentials(username = clean, password = clean)
    }

    fun formatCountdown(remainingMs: Long): String {
        val safeMs = max(0L, remainingMs)
        val minutes = (safeMs % 3_600_000L) / 60_000L
        val seconds = (safeMs % 60_000L) / 1_000L
        return "$minutes دقائق و $seconds ثانية"
    }

    fun parseDurationToSeconds(duration: String): Long {
        if (duration.isBlank()) return 0L
        val days = Regex("(\\d+)\\s*d").find(duration)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val hours = Regex("(\\d+)\\s*h").find(duration)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val mins = Regex("(\\d+)\\s*m").find(duration)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val secs = Regex("(\\d+)\\s*s").find(duration)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        return max(0L, days * 86400L + hours * 3600L + mins * 60L + secs)
    }

    fun formatSecondsToMikrotikDuration(totalSeconds: Long): String {
        val safe = max(0L, totalSeconds)
        val days = safe / 86400L
        val hours = (safe % 86400L) / 3600L
        val mins = (safe % 3600L) / 60L
        val secs = safe % 60L

        val out = StringBuilder()
        if (days > 0L) out.append("${days}d")
        if (hours > 0L || days > 0L) out.append("${hours}h")
        if (mins > 0L || hours > 0L || days > 0L) out.append("${mins}m")
        out.append("${secs}s")
        return out.toString()
    }

    fun tickDurationString(duration: String, deltaSeconds: Long): String {
        val current = parseDurationToSeconds(duration)
        val next = max(0L, current + deltaSeconds)
        return formatSecondsToMikrotikDuration(next)
    }

    fun parseVoucherFromQrPayload(rawPayload: String): String? {
        val trimmed = rawPayload.trim()
        if (trimmed.isEmpty()) return null
        var candidate = trimmed

        if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
            try {
                val json = JSONObject(trimmed)
                val keys = listOf("username", "user", "voucher", "code", "card")
                for (key in keys) {
                    val value = json.optString(key, "").trim()
                    if (value.isNotEmpty()) {
                        candidate = value
                        break
                    }
                }
            } catch (_: Exception) {
            }
        } else if (trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true) ||
            trimmed.contains("?")
        ) {
            try {
                val queryPart = trimmed.substringAfter("?", "")
                if (queryPart.isNotEmpty()) {
                    val params = queryPart.split("&").associate { pair ->
                        val kv = pair.split("=", limit = 2)
                        val k = java.net.URLDecoder.decode(kv[0], "UTF-8")
                        val v = if (kv.size > 1) java.net.URLDecoder.decode(kv[1], "UTF-8") else ""
                        k to v
                    }
                    val keys = listOf("username", "user", "voucher", "code", "card")
                    for (key in keys) {
                        val value = params[key]?.trim().orEmpty()
                        if (value.isNotEmpty()) {
                            candidate = value
                            break
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }

        val normalized = normalizeCardInput(
            candidate,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        )
        return if (validateCardCode(normalized).valid) normalized else null
    }
}
