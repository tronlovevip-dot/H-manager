package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.MikrotikApiStatus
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

    fun calculateUsageStats(
        usedBytes: Long,
        remainingBytes: Long,
        hasDataQuota: Boolean? = null
    ): UsageStats {
        if (hasDataQuota == false) {
            return UsageStats(
                percentage = 100,
                sweepFraction = 1f,
                accentColorHex = 0xFF22C55EL
            )
        }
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
        remainBytesTotal: Long,
        hasDataQuota: Boolean? = null
    ): BalanceBreakdown {
        val uploadBytes = max(0L, bytesIn)
        val downloadBytes = max(0L, bytesOut)
        val remainingBytes = max(0L, remainBytesTotal)
        if (hasDataQuota == false) {
            return BalanceBreakdown(
                totalBytes = uploadBytes + downloadBytes,
                remainingBytes = 0L,
                downloadBytes = downloadBytes,
                uploadBytes = uploadBytes,
                remainingPercent = 100,
                downloadPercent = 0,
                uploadPercent = 0,
                tier = BalanceTier.OPTIMAL,
                tierLabel = "غير محدود",
                accentColorHex = 0xFF10B981L
            )
        }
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

    data class MikrotikStatusEvaluation(
        val verifiedLoggedIn: Boolean,
        val explicitLoggedIn: Boolean?,
        val routerError: String?,
        val hasLoginForm: Boolean,
        val hasLogoutIndicator: Boolean,
        val isRedirectStub: Boolean
    )

    private val PLACEHOLDER_REGEX = Regex("^\\$\\([^)]+\\)$")

    private fun cleanRouterValue(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty() || PLACEHOLDER_REGEX.matches(trimmed)) return null
        return trimmed
    }

    private fun parseLoggedInFlag(raw: Any?): Boolean? {
        return when (raw) {
            is Boolean -> raw
            is Number -> when (raw.toInt()) {
                1 -> true
                0 -> false
                else -> null
            }
            is String -> {
                val cleaned = cleanRouterValue(raw)?.lowercase() ?: return null
                when (cleaned) {
                    "true", "yes", "1", "on", "active" -> true
                    "false", "no", "0", "off" -> false
                    else -> null
                }
            }
            else -> null
        }
    }

    private fun extractNitroStatusJsonObject(rawBody: String): JSONObject? {
        val tagRegex = Regex(
            "<(?:script|div|span|pre)[^>]*id=[\"']?nitro-status-json[\"']?[^>]*>([\\s\\S]*?)</(?:script|div|span|pre)>",
            RegexOption.IGNORE_CASE
        )
        val match = tagRegex.find(rawBody)
        if (match != null) {
            val inner = match.groupValues[1].trim()
            val first = inner.indexOf('{')
            val last = inner.lastIndexOf('}')
            if (first != -1 && last > first) {
                runCatching { return JSONObject(inner.substring(first, last + 1)) }
            }
        }
        val trimmed = rawBody.trim()
        val first = trimmed.indexOf('{')
        val last = trimmed.lastIndexOf('}')
        if (first != -1 && last > first) {
            runCatching { return JSONObject(trimmed.substring(first, last + 1)) }
        }
        return null
    }

    fun extractMikrotikRouterError(rawBody: String?): String? {
        val body = rawBody?.trim().orEmpty()
        if (body.isEmpty()) return null

        // 1) JSON / #nitro-status-json errors
        extractNitroStatusJsonObject(body)?.let { json ->
            val errVal = cleanRouterValue(json.optString("error", ""))
                ?: cleanRouterValue(json.optString("error_orig", ""))
                ?: cleanRouterValue(json.optString("errorOrig", ""))
            if (errVal != null) {
                return toArabicError(errVal)
            }
            val action = json.optString("action", "").trim()
            if (action.equals("onLoginError", ignoreCase = true)) {
                val msg = cleanRouterValue(json.optString("message", "")) ?: "invalid username or password"
                return toArabicError(msg)
            }
        }

        // 2) HTML error containers: class="err", id="err", class="error", error-msg, alert-danger
        val htmlErrPatterns = listOf(
            Regex("<[^>]*class=[\"'][^\"']*\\b(?:err|error|error-msg|alert-danger)\\b[^\"']*[\"'][^>]*>([\\s\\S]*?)</", RegexOption.IGNORE_CASE),
            Regex("<[^>]*class=(?:err|error|error-msg)\\b[^>]*>([\\s\\S]*?)</", RegexOption.IGNORE_CASE),
            Regex("<[^>]*id=[\"']?(?:err|error|error-msg|errorMessage)\\b[\"']?[^>]*>([\\s\\S]*?)</", RegexOption.IGNORE_CASE)
        )
        for (regex in htmlErrPatterns) {
            val match = regex.find(body)
            if (match != null) {
                val text = match.groupValues[1]
                    .replace(Regex("<[^>]+>"), " ")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                val cleaned = cleanRouterValue(text)
                if (cleaned != null) {
                    return toArabicError(cleaned)
                }
            }
        }

        // 3) Inline JS error variable assignment (excluding template dictionaries)
        val isStaticLookupBundle = body.contains("simultaneous session limit reached|no more sessions") ||
            body.contains("ERROR_PATTERNS")
        if (!isStaticLookupBundle) {
            val jsErrMatch = Regex(
                "var\\s+(?:error|errMsg|loginError)\\s*=\\s*[\"']([^\"']+)[\"']",
                RegexOption.IGNORE_CASE
            ).find(body)
            val jsErr = cleanRouterValue(jsErrMatch?.groupValues?.getOrNull(1))
            if (jsErr != null) {
                return toArabicError(jsErr)
            }

            // 4) Direct RouterOS failure text in HTML/plain responses
            val lower = body.lowercase()
            val directPhrases = listOf(
                "invalid username or password",
                "simultaneous session limit reached",
                "no more sessions are allowed",
                "uptime limit reached",
                "no more online time",
                "traffic limit reached",
                "transfer limit reached",
                "no valid profile found",
                "invalid calling-station-id",
                "invalid password",
                "radius server is not responding",
                "web browser did not send challenge response"
            )
            for (phrase in directPhrases) {
                if (lower.contains(phrase)) {
                    return toArabicError(phrase)
                }
            }
            val userNotFoundMatch = Regex("user\\s+[^\\s<\"']+\\s+not\\s+found", RegexOption.IGNORE_CASE)
                .find(body)
            if (userNotFoundMatch != null) {
                return toArabicError(userNotFoundMatch.value)
            }
        }

        return null
    }

    fun hasMikrotikLoginForm(rawBody: String?): Boolean {
        val body = rawBody.orEmpty()
        if (body.isBlank()) return false
        val hasFormTag = Regex("<form\\b", RegexOption.IGNORE_CASE).containsMatchIn(body)
        if (!hasFormTag) return false
        val hasAuthInputs = Regex(
            "(?:name\\s*=\\s*[\"']?(?:username|password|login)\\b|action\\s*=\\s*[\"']?[^\"'\\s>]*(?:\\/|\\b)login\\b)",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(body)
        return hasAuthInputs
    }

    fun isNitroTemplateRedirectStub(rawBody: String?): Boolean {
        val body = rawBody?.trim().orEmpty()
        if (body.isEmpty()) return false
        if (extractNitroStatusJsonObject(body) != null) return false
        if (hasMikrotikLoginForm(body)) return false
        return body.contains("window.location.href", ignoreCase = true) &&
            body.contains("index.html", ignoreCase = true)
    }

    fun isExplicitUnlimitedValue(raw: String?): Boolean {
        val cleaned = cleanRouterValue(raw)?.lowercase() ?: return false
        return cleaned in setOf(
            "unlimited",
            "unlim",
            "inf",
            "infinity",
            "∞",
            "غير محدود",
            "مفتوح",
            "لا نهائي",
            "لانهائي",
            "غير محدودة",
            "لا يوجد حد",
            "بدون حد"
        )
    }

    private fun normalizeDigitsToAscii(raw: String): String {
        val sb = StringBuilder(raw.length)
        for (ch in raw) {
            when (ch) {
                in '٠'..'٩' -> sb.append(('0'.code + (ch.code - '٠'.code)).toChar())
                in '۰'..'۹' -> sb.append(('0'.code + (ch.code - '۰'.code)).toChar())
                '٫' -> sb.append('.')
                '٬' -> {}
                else -> sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun parseMikrotikByteValue(raw: Any?): Long? {
        if (raw == null || raw === JSONObject.NULL) return null
        if (raw is Number) {
            val d = raw.toDouble()
            return if (d.isFinite() && d >= 0.0) d.toLong() else null
        }
        val str = cleanRouterValue(raw.toString()) ?: return null
        if (isExplicitUnlimitedValue(str)) return null
        val normalized = normalizeDigitsToAscii(str).replace(",", "").trim()
        val lower = normalized.lowercase()
        if (lower in setOf("--", "n/a", "na", "none", "null", "undefined")) return null

        val plainNum = normalized.toDoubleOrNull()
        if (plainNum != null && plainNum.isFinite() && plainNum >= 0.0) {
            return plainNum.toLong()
        }

        val match = Regex(
            "^([0-9]+(?:\\.[0-9]+)?)\\s*(b|bytes|k|kb|kib|m|mb|mib|g|gb|gib|t|tb|tib|بايت|ك\\.?ب|كيلوبايت|م\\.?ب|ميجابايت|ميغابايت|ج\\.?ب|جيجابايت|غيغابايت)$",
            RegexOption.IGNORE_CASE
        ).find(normalized) ?: return null

        val amount = match.groupValues[1].toDoubleOrNull() ?: return null
        if (!amount.isFinite() || amount < 0.0) return null
        val unit = match.groupValues[2].lowercase()
        val multiplier = when {
            unit == "b" || unit == "bytes" || unit == "بايت" -> 1.0
            unit.startsWith("k") || unit.startsWith("ك") -> 1024.0
            unit.startsWith("m") || unit.startsWith("م") -> 1024.0 * 1024.0
            unit.startsWith("g") || unit.startsWith("ج") || unit.startsWith("غ") -> 1024.0 * 1024.0 * 1024.0
            unit.startsWith("t") -> 1024.0 * 1024.0 * 1024.0 * 1024.0
            else -> 1.0
        }
        return (amount * multiplier).toLong().coerceAtLeast(0L)
    }

    private fun stripHtmlTags(raw: String): String {
        return raw
            .replace(Regex("<[^>]+>"), " ")
            .replace("&nbsp;", " ", ignoreCase = true)
            .replace("&amp;", "&", ignoreCase = true)
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    fun parseMikrotikHtmlStatusSnapshot(rawBody: String?): MikrotikApiStatus? {
        val body = rawBody?.trim().orEmpty()
        if (body.isEmpty()) return null
        if (extractNitroStatusJsonObject(body) != null) return null
        if (isNitroTemplateRedirectStub(body)) return null
        if (hasMikrotikLoginForm(body)) return null
        if (extractMikrotikRouterError(body) != null) return null

        val tableCells = mutableListOf<Pair<String, String>>()
        val rowRegex = Regex("<tr\\b[^>]*>([\\s\\S]*?)</tr>", RegexOption.IGNORE_CASE)
        val cellRegex = Regex("<t[dh]\\b[^>]*>([\\s\\S]*?)</t[dh]>", RegexOption.IGNORE_CASE)
        for (rowMatch in rowRegex.findAll(body)) {
            val cells = cellRegex.findAll(rowMatch.groupValues[1])
                .map { stripHtmlTags(it.groupValues[1]) }
                .filter { it.isNotEmpty() }
                .toList()
            if (cells.size >= 2) {
                val label = cells[0].trimEnd(':', '：').trim().lowercase()
                val value = cells[1].trim()
                if (label.isNotEmpty() && value.isNotEmpty()) {
                    tableCells.add(label to value)
                }
            }
        }

        fun extractHtmlCell(vararg labels: String): String? {
            for ((cellLabel, cellVal) in tableCells) {
                for (lbl in labels) {
                    val target = lbl.lowercase()
                    if (cellLabel == target || cellLabel.startsWith(target) || cellLabel.contains(target)) {
                        cleanRouterValue(cellVal)?.let { return it }
                    }
                }
            }
            for (lbl in labels) {
                val escaped = Regex.escape(lbl)
                val regex = Regex(
                    "<t[dh][^>]*>[\\s\\S]{0,60}?$escaped\\s*:?[\\s\\S]{0,60}?</t[dh]>\\s*<t[dh][^>]*>([\\s\\S]*?)</t[dh]>",
                    RegexOption.IGNORE_CASE
                )
                val match = regex.find(body)
                if (match != null) {
                    val cleaned = cleanRouterValue(stripHtmlTags(match.groupValues[1]))
                    if (cleaned != null) return cleaned
                }
            }
            return null
        }

        fun extractJsVar(vararg names: String): String? {
            for (name in names) {
                val escaped = Regex.escape(name)
                val regex = Regex(
                    "(?:var|let|const)?\\s*\\b$escaped\\b\\s*[:=]\\s*(?:\"([^\"]*)\"|'([^']*)'|([0-9]+(?:\\.[0-9]+)?))",
                    RegexOption.IGNORE_CASE
                )
                val match = regex.find(body) ?: continue
                val candidate = match.groupValues[1].ifEmpty {
                    match.groupValues[2].ifEmpty { match.groupValues[3] }
                }
                cleanRouterValue(candidate)?.let { return it }
            }
            return null
        }

        val welcomeUser = Regex(
            "(?:Welcome|مرحباً|مرحبا|أهلاً(?:\\s+بك)?)\\s+([a-zA-Z0-9._-]{2,64})!?(?=\\s|<|\$)",
            RegexOption.IGNORE_CASE
        ).find(stripHtmlTags(body))?.groupValues?.getOrNull(1)

        val rawUsername = extractJsVar("username", "user_name", "userName", "user")
            ?: extractHtmlCell(
                "user name", "username", "user", "voucher", "card",
                "رقم الكرت", "اسم المستخدم", "الكرت", "البطاقة"
            )
            ?: cleanRouterValue(welcomeUser)
            ?: ""

        val username = if (rawUsername in setOf("متصل", "غير متوفر", "ACTIVE", "connected")) "" else rawUsername
        val mac = extractJsVar("mac", "macAddress", "mac_address")
            ?: extractHtmlCell("mac address", "mac", "عنوان mac")
            ?: ""

        var bytesIn = parseMikrotikByteValue(extractJsVar("bytes_in", "bytesIn", "bytes_in_nice", "bytesInNice"))
        var bytesOut = parseMikrotikByteValue(extractJsVar("bytes_out", "bytesOut", "bytes_out_nice", "bytesOutNice"))

        if (bytesIn == null || bytesOut == null) {
            val slashVal = extractHtmlCell("bytes up / down", "bytes up/down", "bytes in / out", "bytes in/out", "bytes_up_down")
            if (slashVal != null && slashVal.contains("/")) {
                val parts = slashVal.split("/", limit = 2)
                if (bytesIn == null) bytesIn = parseMikrotikByteValue(parts.getOrNull(0))
                if (bytesOut == null) bytesOut = parseMikrotikByteValue(parts.getOrNull(1))
            }
        }
        if (bytesIn == null) {
            bytesIn = parseMikrotikByteValue(extractHtmlCell("bytes up", "upload", "الرفع", "بيانات مرسلة"))
        }
        if (bytesOut == null) {
            bytesOut = parseMikrotikByteValue(extractHtmlCell("bytes down", "download", "التحميل", "بيانات مستلمة"))
        }

        val remainStr = extractJsVar(
            "remain_bytes_total", "remainBytesTotal",
            "remain_bytes", "remainBytes",
            "remain_bytes_total_nice", "remainBytesTotalNice",
            "remain_bytes_nice", "remainBytesNice",
            "bytes_remain", "remaining_bytes", "traffic_left"
        ) ?: extractHtmlCell(
            "bytes left", "remaining bytes", "remaining data", "traffic left",
            "quota left", "data left", "remain bytes",
            "الرصيد المتبقي", "المتبقي من الرصيد", "البيانات المتبقية",
            "الحصة المتبقية", "رصيد البيانات", "الرصيد"
        )
        val parsedRemain = parseMikrotikByteValue(remainStr)
        val hasUnlimitedDataExplicit = parsedRemain == null && isExplicitUnlimitedValue(remainStr)
        val remainBytesProvided = parsedRemain != null || hasUnlimitedDataExplicit

        val uptimeRaw = (extractJsVar("uptime", "session_uptime", "sessionUptime")
            ?: extractHtmlCell("connected", "uptime", "session uptime", "مدة الاتصال", "وقت الاتصال")
            ?: "").trim()

        val timeLeftRawCandidate = extractJsVar(
            "session_time_left", "sessionTimeLeft",
            "time_left", "timeLeft",
            "uptime_left", "remaining_time", "session_time_left_nice"
        ) ?: extractHtmlCell(
            "time left", "session time left", "remaining time",
            "الوقت المتبقي", "المدة المتبقية"
        )
        val hasUnlimitedTimeExplicit = isExplicitUnlimitedValue(timeLeftRawCandidate)
        val timeLeftRaw = if (hasUnlimitedTimeExplicit || timeLeftRawCandidate == null) {
            ""
        } else {
            timeLeftRawCandidate.trim()
        }
        val timeLeftProvided = timeLeftRaw.isNotBlank() || hasUnlimitedTimeExplicit

        val rawValidity = (extractJsVar(
            "validity", "card_validity", "cardValidity",
            "valid_until", "validUntil", "expires_at", "expiresAt", "expire_date", "expireDate"
        ) ?: extractHtmlCell(
            "validity", "valid until", "expires", "expiration",
            "صلاحية الكرت", "الصلاحية", "تاريخ الانتهاء", "صالح حتى"
        ) ?: "").trim()
        val validityRaw = if (rawValidity in setOf("غير محددة", "غير متوفر", "--")) "" else rawValidity

        val hasLogoutIndicator = Regex(
            "(?:\\blink-logout\\b|/logout\\b|openLogout\\s*\\()",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(body)

        val hasAnySignal = username.isNotBlank() ||
            hasLogoutIndicator ||
            remainBytesProvided ||
            timeLeftProvided ||
            uptimeRaw.isNotBlank()
        if (!hasAnySignal) return null

        val finalRemain = (parsedRemain ?: 0L).coerceAtLeast(0L)
        val uptimeSec = parseDurationToSeconds(uptimeRaw)
        val timeLeftSec = parseDurationToSeconds(timeLeftRaw)

        return MikrotikApiStatus(
            loggedIn = true,
            username = username,
            mac = mac,
            bytesIn = (bytesIn ?: 0L).coerceAtLeast(0L),
            bytesOut = (bytesOut ?: 0L).coerceAtLeast(0L),
            remainBytes = finalRemain,
            uptimeRaw = uptimeRaw,
            uptimeSeconds = uptimeSec,
            timeLeftRaw = timeLeftRaw,
            timeLeftSeconds = timeLeftSec,
            validityRaw = validityRaw,
            remainBytesProvided = remainBytesProvided,
            hasDataQuota = parsedRemain != null && parsedRemain > 0L,
            hasUnlimitedDataExplicit = hasUnlimitedDataExplicit,
            timeLeftProvided = timeLeftProvided,
            hasTimeLimit = timeLeftRaw.isNotBlank() || timeLeftSec > 0L,
            hasUnlimitedTimeExplicit = hasUnlimitedTimeExplicit,
            hasTelemetryPayload = remainBytesProvided || timeLeftProvided ||
                (bytesIn ?: 0L) > 0L || (bytesOut ?: 0L) > 0L ||
                uptimeRaw.isNotBlank() || validityRaw.isNotBlank()
        )
    }

    fun evaluateMikrotikStatusBody(
        rawBody: String?,
        httpCode: Int
    ): MikrotikStatusEvaluation {
        val body = rawBody.orEmpty()
        val routerError = extractMikrotikRouterError(body)
        val hasLoginForm = hasMikrotikLoginForm(body)
        val isStub = isNitroTemplateRedirectStub(body)

        val json = extractNitroStatusJsonObject(body)
        val explicitLoggedIn = json?.let { obj ->
            parseLoggedInFlag(obj.opt("loggedIn"))
                ?: parseLoggedInFlag(obj.opt("logged_in"))
                ?: parseLoggedInFlag(obj.opt("logged-in"))
        }

        val hasValidTelemetry = json?.let { obj ->
            val user = cleanRouterValue(obj.optString("username", ""))
                ?: cleanRouterValue(obj.optString("user", ""))
                ?: cleanRouterValue(obj.optString("user_name", ""))
                ?: cleanRouterValue(obj.optString("userName", ""))
            val ip = cleanRouterValue(obj.optString("ip", ""))
            val hasBytes = obj.has("remain_bytes_total") ||
                obj.has("remainBytesTotal") ||
                obj.has("remain_bytes") ||
                obj.has("remainBytes") ||
                obj.has("remain_bytes_nice") ||
                obj.has("remainBytesNice") ||
                obj.has("bytes_in") ||
                obj.has("bytesIn") ||
                obj.has("bytes_out") ||
                obj.has("bytesOut") ||
                obj.has("session_time_left") ||
                obj.has("sessionTimeLeft") ||
                obj.has("time_left") ||
                obj.has("timeLeft")
            user != null || ip != null || hasBytes
        } ?: (!hasLoginForm && !isStub && parseMikrotikHtmlStatusSnapshot(body)?.hasTelemetryPayload == true)

        val hasLogoutIndicator = Regex(
            "(?:\\blink-logout\\b|(?:href|action)\\s*=\\s*(?:[\"'][^\"']*(?:\\/|\\b)logout(?:\\b|\\?)|[^\\s\"'>]*(?:\\/|\\b)logout(?:\\b|\\?))|name\\s*=\\s*[\"']?logout\\b|on(?:click|submit)\\s*=\\s*[\"']?[^\"'>]*\\bopenLogout\\s*\\()",
            RegexOption.IGNORE_CASE
        ).containsMatchIn(body)

        val httpOk = httpCode in 200..399
        val verified = httpOk &&
            routerError == null &&
            explicitLoggedIn != false &&
            !isStub &&
            (
                explicitLoggedIn == true ||
                    (!hasLoginForm && (hasLogoutIndicator || hasValidTelemetry))
                )

        return MikrotikStatusEvaluation(
            verifiedLoggedIn = verified,
            explicitLoggedIn = explicitLoggedIn,
            routerError = routerError,
            hasLoginForm = hasLoginForm,
            hasLogoutIndicator = hasLogoutIndicator,
            isRedirectStub = isStub
        )
    }

    data class MikrotikChapChallenge(
        val chapId: String,
        val chapChallenge: String,
        val loginActionUrl: String? = null
    )

    private fun isRealRouterToken(value: String?): Boolean {
        val trimmed = value?.trim().orEmpty()
        if (trimmed.isEmpty()) return false
        if (PLACEHOLDER_REGEX.matches(trimmed)) return false
        if (trimmed.contains("$(")) return false
        return true
    }

    fun unescapeMikrotikOctal(raw: String): ByteArray {
        val out = java.io.ByteArrayOutputStream(raw.length)
        var i = 0
        while (i < raw.length) {
            val ch = raw[i]
            if (ch == '\\' && i + 1 < raw.length) {
                val next = raw[i + 1]
                if (next in '0'..'7') {
                    val oct = StringBuilder().append(next)
                    var step = 2
                    if (i + 2 < raw.length && raw[i + 2] in '0'..'7') {
                        oct.append(raw[i + 2])
                        step = 3
                        if (i + 3 < raw.length && raw[i + 3] in '0'..'7') {
                            oct.append(raw[i + 3])
                            step = 4
                        }
                    }
                    out.write(oct.toString().toInt(8) and 0xFF)
                    i += step
                    continue
                }
                if ((next == 'x' || next == 'X') && i + 3 < raw.length) {
                    val hex = raw.substring(i + 2, i + 4)
                    val parsed = hex.toIntOrNull(16)
                    if (parsed != null) {
                        out.write(parsed and 0xFF)
                        i += 4
                        continue
                    }
                }
                when (next) {
                    '\\' -> { out.write(0x5C); i += 2; continue }
                    '\'' -> { out.write(0x27); i += 2; continue }
                    '"' -> { out.write(0x22); i += 2; continue }
                    'n' -> { out.write(0x0A); i += 2; continue }
                    'r' -> { out.write(0x0D); i += 2; continue }
                    't' -> { out.write(0x09); i += 2; continue }
                }
            }
            out.write(ch.code and 0xFF)
            i += 1
        }
        return out.toByteArray()
    }

    fun computeMikrotikChapResponse(
        chapId: String,
        password: String,
        chapChallenge: String
    ): String {
        val md = java.security.MessageDigest.getInstance("MD5")
        md.update(unescapeMikrotikOctal(chapId))
        md.update(password.toByteArray(Charsets.UTF_8))
        md.update(unescapeMikrotikOctal(chapChallenge))
        return md.digest().joinToString("") { "%02x".format(it.toInt() and 0xFF) }
    }

    fun extractMikrotikChapChallenge(rawBody: String?): MikrotikChapChallenge? {
        val body = rawBody?.trim().orEmpty()
        if (body.isEmpty()) return null

        var chapId: String? = null
        var chapChallenge: String? = null

        val hexMd5Regex = Regex(
            "hexMD5\\s*\\(\\s*(['\"])((?:\\\\.|(?!\\1)[^\\\\])*)\\1\\s*\\+\\s*[^+]+?\\+\\s*(['\"])((?:\\\\.|(?!\\3)[^\\\\])*)\\3\\s*\\)",
            RegexOption.IGNORE_CASE
        )
        val hexMd5Match = hexMd5Regex.find(body)
        if (hexMd5Match != null) {
            val candidateId = hexMd5Match.groupValues[2]
            val candidateChallenge = hexMd5Match.groupValues[4]
            if (isRealRouterToken(candidateId) && isRealRouterToken(candidateChallenge)) {
                chapId = candidateId
                chapChallenge = candidateChallenge
            }
        }

        if (chapId == null || chapChallenge == null) {
            val idInput = Regex(
                "name\\s*=\\s*[\"']?chap[-_]id[\"']?[^>]*value\\s*=\\s*[\"']([^\"']+)[\"']",
                RegexOption.IGNORE_CASE
            ).find(body)?.groupValues?.getOrNull(1)
                ?: Regex(
                    "value\\s*=\\s*[\"']([^\"']+)[\"'][^>]*name\\s*=\\s*[\"']?chap[-_]id[\"']?",
                    RegexOption.IGNORE_CASE
                ).find(body)?.groupValues?.getOrNull(1)
                ?: Regex(
                    "(?:chap[-_]?id|chapId)\\s*[:=]\\s*[\"']((?:\\\\.|[^\"'\\\\])+)[\"']",
                    RegexOption.IGNORE_CASE
                ).find(body)?.groupValues?.getOrNull(1)

            val challengeInput = Regex(
                "name\\s*=\\s*[\"']?chap[-_]challenge[\"']?[^>]*value\\s*=\\s*[\"']([^\"']+)[\"']",
                RegexOption.IGNORE_CASE
            ).find(body)?.groupValues?.getOrNull(1)
                ?: Regex(
                    "value\\s*=\\s*[\"']([^\"']+)[\"'][^>]*name\\s*=\\s*[\"']?chap[-_]challenge[\"']?",
                    RegexOption.IGNORE_CASE
                ).find(body)?.groupValues?.getOrNull(1)
                ?: Regex(
                    "(?:chap[-_]?challenge|chapChallenge)\\s*[:=]\\s*[\"']((?:\\\\.|[^\"'\\\\])+)[\"']",
                    RegexOption.IGNORE_CASE
                ).find(body)?.groupValues?.getOrNull(1)

            if (isRealRouterToken(idInput) && isRealRouterToken(challengeInput)) {
                chapId = idInput
                chapChallenge = challengeInput
            }
        }

        if (!isRealRouterToken(chapId) || !isRealRouterToken(chapChallenge)) {
            return null
        }

        val rawAction = Regex(
            "<form[^>]*name\\s*=\\s*[\"']?(?:sendin|login)[\"']?[^>]*action\\s*=\\s*[\"']([^\"']+)[\"']",
            RegexOption.IGNORE_CASE
        ).find(body)?.groupValues?.getOrNull(1)
            ?: Regex(
                "<form[^>]*action\\s*=\\s*[\"']([^\"']*\\/login[^\"']*)[\"']",
                RegexOption.IGNORE_CASE
            ).find(body)?.groupValues?.getOrNull(1)

        val loginActionUrl = rawAction?.trim()?.takeIf {
            isRealRouterToken(it) &&
                (it.startsWith("http://", ignoreCase = true) || it.startsWith("https://", ignoreCase = true))
        }

        return MikrotikChapChallenge(
            chapId = chapId!!,
            chapChallenge = chapChallenge!!,
            loginActionUrl = loginActionUrl
        )
    }

    fun buildMikrotikDomainParam(
        speedValue: String,
        blockGoogleUpdates: Boolean? = null
    ): String {
        val cleanSpeed = speedValue.trim()
        if (blockGoogleUpdates == null) return cleanSpeed
        if (cleanSpeed.contains("|*")) return cleanSpeed
        val flag = if (blockGoogleUpdates) "*yes**" else "*no**"
        return if (cleanSpeed.isNotEmpty()) "$cleanSpeed|$flag" else flag
    }

    data class MikrotikGatewayProbeClassification(
        val isMikrotikGateway: Boolean,
        val isLoggedIn: Boolean
    )

    fun classifyMikrotikGatewayProbe(
        httpCode: Int,
        rawBody: String?,
        redirectLocation: String? = null
    ): MikrotikGatewayProbeClassification {
        val body = rawBody.orEmpty()
        val location = redirectLocation.orEmpty()
        if (httpCode <= 0) {
            return MikrotikGatewayProbeClassification(
                isMikrotikGateway = false,
                isLoggedIn = false
            )
        }

        val eval = evaluateMikrotikStatusBody(body, httpCode)
        val hasMikrotikMarkers = eval.verifiedLoggedIn ||
            eval.explicitLoggedIn != null ||
            eval.hasLoginForm ||
            eval.hasLogoutIndicator ||
            eval.isRedirectStub ||
            Regex(
                "link-login-only|chap[-_]id|chap[-_]challenge|nitro-top-header|nitrohotspot|document\\.login|/login\\?dst=|mikrotik",
                RegexOption.IGNORE_CASE
            ).containsMatchIn("$body\n$location")

        return MikrotikGatewayProbeClassification(
            isMikrotikGateway = hasMikrotikMarkers,
            isLoggedIn = eval.verifiedLoggedIn || eval.explicitLoggedIn == true
        )
    }
}
