package com.nitro.hotspot.network

import java.nio.charset.StandardCharsets
import java.text.Normalizer
import java.util.Locale
import org.json.JSONObject

enum class NetworkGuardStatus(val key: String) {
    VERIFYING("VERIFYING"),
    AUTHORIZED("AUTHORIZED"),
    UNAUTHORIZED_NETWORK("UNAUTHORIZED_NETWORK"),
    WIFI_DISCONNECTED("WIFI_DISCONNECTED"),
    LOCATION_PERMISSION_REQUIRED("LOCATION_PERMISSION_REQUIRED"),
    LOCATION_SERVICES_DISABLED("LOCATION_SERVICES_DISABLED"),
    SSID_HIDDEN_OR_UNAVAILABLE("SSID_HIDDEN_OR_UNAVAILABLE")
}

data class SsidMatchResult(
    val matched: Boolean,
    val cleanSsid: String?,
    val normalizedSsid: String,
    val matchedKeyword: String?
)

data class NetworkGuardEvaluation(
    val status: NetworkGuardStatus,
    val authorized: Boolean,
    val wifiConnected: Boolean,
    val wifiEnabled: Boolean,
    val ssid: String?,
    val normalizedSsid: String,
    val matchedKeyword: String?,
    val hiddenSsid: Boolean,
    val locationPermissionGranted: Boolean,
    val approximateLocationOnly: Boolean,
    val locationServicesEnabled: Boolean,
    val gatewayIp: String?,
    val gatewayIsNitroSubnet: Boolean,
    val mikrotikGatewayConfirmed: Boolean,
    val sdkInt: Int,
    val checkedAtMillis: Long
) {
    fun toJsonObject(): JSONObject {
        return JSONObject().apply {
            put("supported", true)
            put("status", status.key)
            put("authorized", authorized)
            put("wifiConnected", wifiConnected)
            put("wifiEnabled", wifiEnabled)
            put("ssid", ssid ?: JSONObject.NULL)
            put("normalizedSsid", normalizedSsid)
            put("matchedKeyword", matchedKeyword ?: JSONObject.NULL)
            put("hiddenSsid", hiddenSsid)
            put("locationPermissionGranted", locationPermissionGranted)
            put("approximateLocationOnly", approximateLocationOnly)
            put("locationServicesEnabled", locationServicesEnabled)
            put("gatewayIp", gatewayIp ?: JSONObject.NULL)
            put("gatewayIsNitroSubnet", gatewayIsNitroSubnet)
            put("mikrotikGatewayConfirmed", mikrotikGatewayConfirmed)
            put("sdkInt", sdkInt)
            put("checkedAtMillis", checkedAtMillis)
        }
    }
}

/**
 * Pure Unicode-safe SSID decoder, normalizer, matcher, and fail-closed evaluator
 * for NITRO Network Guard.
 *
 * Parity-aligned with `src/utils/networkGuardLogic.ts`.
 */
object NitroNetworkGuardMatcher {

    const val EXPECTED_GATEWAY_IP = "10.0.0.1"

    private val INVALID_SSID_MARKERS = setOf(
        "<unknown ssid>",
        "unknown ssid",
        "<unknown>",
        "unknown",
        "0x",
        "null",
        "none"
    )

    private val COMBINING_MARKS_REGEX = Regex("\\p{Mn}+")
    private val INVISIBLE_AND_TATWEEL_REGEX = Regex(
        "[\u00AD\u034F\u061C\u0640\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]"
    )
    private val NON_ALNUM_REGEX = Regex("[^\\p{L}\\p{N}]+")
    private val HEX_ONLY_REGEX = Regex("^[0-9a-fA-F]+$")

    private val STYLISTIC_CHAR_FOLD_MAP: Map<Char, Char> = mapOf(
        // Latin Small Caps
        '\u1D00' to 'a',
        '\u0299' to 'b',
        '\u1D04' to 'c',
        '\u1D05' to 'd',
        '\u1D07' to 'e',
        '\uA730' to 'f',
        '\u0262' to 'g',
        '\u029C' to 'h',
        '\u026A' to 'i',
        '\u1D0A' to 'j',
        '\u1D0B' to 'k',
        '\u029F' to 'l',
        '\u1D0D' to 'm',
        '\u0274' to 'n',
        '\u1D0F' to 'o',
        '\u1D18' to 'p',
        '\u0280' to 'r',
        '\uA731' to 's',
        '\u1D1B' to 't',
        '\u1D1C' to 'u',
        '\u1D20' to 'v',
        '\u1D21' to 'w',
        '\u028F' to 'y',
        '\u1D22' to 'z',
        // Slashed / stroked Latin
        '\u00D8' to 'o',
        '\u00F8' to 'o',
        '\u0131' to 'i',
        '\u0130' to 'i',
        // Common Cyrillic & Greek lookalikes
        '\u0410' to 'a',
        '\u0430' to 'a',
        '\u0412' to 'b',
        '\u0415' to 'e',
        '\u0435' to 'e',
        '\u0406' to 'i',
        '\u0456' to 'i',
        '\u041A' to 'k',
        '\u043A' to 'k',
        '\u041C' to 'm',
        '\u041D' to 'h',
        '\u041E' to 'o',
        '\u043E' to 'o',
        '\u0420' to 'p',
        '\u0440' to 'p',
        '\u0421' to 'c',
        '\u0441' to 'c',
        '\u0422' to 't',
        '\u0442' to 't',
        '\u0425' to 'x',
        '\u0445' to 'x',
        '\u039D' to 'n',
        '\u0399' to 'i',
        '\u03B9' to 'i',
        '\u03A4' to 't',
        '\u03A1' to 'p',
        '\u039F' to 'o',
        '\u03BF' to 'o'
    )

    private fun foldExtendedCodePoint(cp: Int): Char? {
        return when (cp) {
            in 0x1F150..0x1F169 -> ('a'.code + (cp - 0x1F150)).toChar()
            in 0x1F170..0x1F189 -> ('a'.code + (cp - 0x1F170)).toChar()
            in 0x1F130..0x1F149 -> ('a'.code + (cp - 0x1F130)).toChar()
            in 0x1F1E6..0x1F1FF -> ('a'.code + (cp - 0x1F1E6)).toChar()
            else -> null
        }
    }

    private fun tryDecodeHexUtf8Ssid(candidate: String): String? {
        val hadPrefix = candidate.startsWith("0x", ignoreCase = true)
        val hex = if (hadPrefix) candidate.substring(2) else candidate
        if (hex.length < 4 || hex.length % 2 != 0) return null
        if (!HEX_ONLY_REGEX.matches(hex)) return null

        val bytes = ByteArray(hex.length / 2)
        var hasHighBit = false
        for (i in bytes.indices) {
            val byteVal = hex.substring(i * 2, i * 2 + 2).toIntOrNull(16) ?: return null
            if (byteVal >= 0x80) hasHighBit = true
            bytes[i] = byteVal.toByte()
        }
        if (!hadPrefix && !hasHighBit) return null

        val decoded = runCatching {
            String(bytes, StandardCharsets.UTF_8).trim()
        }.getOrNull() ?: return null

        if (decoded.isEmpty() || decoded.contains('\uFFFD')) return null
        if (decoded.any { it.code < 0x20 || it.code == 0x7F }) return null
        return decoded
    }

    fun decodeRawSsid(rawSsid: String?): String? {
        if (rawSsid.isNullOrBlank()) return null
        var cleaned = rawSsid.trim()
        if (cleaned.isEmpty()) return null

        val wasQuoted = cleaned.length >= 2 && cleaned.startsWith("\"") && cleaned.endsWith("\"")
        if (wasQuoted) {
            cleaned = cleaned.substring(1, cleaned.length - 1).trim()
        }
        if (cleaned.isEmpty()) return null

        if (INVALID_SSID_MARKERS.contains(cleaned.lowercase(Locale.ROOT))) {
            return null
        }

        if (!wasQuoted) {
            tryDecodeHexUtf8Ssid(cleaned)?.let { decoded ->
                cleaned = decoded
            }
        }

        val finalSsid = cleaned.trim()
        if (finalSsid.isEmpty() || INVALID_SSID_MARKERS.contains(finalSsid.lowercase(Locale.ROOT))) {
            return null
        }
        return finalSsid.take(128)
    }

    fun normalizeSsid(rawSsid: String): String {
        if (rawSsid.isEmpty()) return ""

        // 1. Unicode NFKC compatibility normalization (handles 𝗡𝗜𝗧𝗥𝗢, fullwidth, circled, etc.)
        val nfkc = Normalizer.normalize(rawSsid, Normalizer.Form.NFKC)

        // 2. Extended stylistic & confusable folding (surrogate-pair safe)
        val folded = StringBuilder(nfkc.length)
        var idx = 0
        while (idx < nfkc.length) {
            val cp = nfkc.codePointAt(idx)
            val charCount = Character.charCount(cp)
            val ext = foldExtendedCodePoint(cp)
            if (ext != null) {
                folded.append(ext)
            } else if (charCount == 1) {
                val ch = nfkc[idx]
                folded.append(STYLISTIC_CHAR_FOLD_MAP[ch] ?: ch)
            } else {
                folded.appendCodePoint(cp)
            }
            idx += charCount
        }

        // 3. NFD + strip combining diacritics (removes Latin accents and Arabic harakat/tashkeel)
        var text = COMBINING_MARKS_REGEX.replace(
            Normalizer.normalize(folded.toString(), Normalizer.Form.NFD),
            ""
        )

        // 4. Strip invisible Unicode format characters & Arabic Tatweel (U+0640)
        text = INVISIBLE_AND_TATWEEL_REGEX.replace(text, "")

        // 5. Arabic & Persian letter unification
        val unified = StringBuilder(text.length)
        for (ch in text) {
            val mapped = when (ch) {
                '\u0622', '\u0623', '\u0625', '\u0671' -> '\u0627' // آ أ إ ٱ -> ا
                '\u0649', '\u0626', '\u06CC', '\u06CE', '\u06D0', '\u06D2' -> '\u064A' // ى ئ ی ێ ې ے -> ي
                '\u0624' -> '\u0648' // ؤ -> و
                '\u0629', '\u06C1', '\u06BE', '\u06D5' -> '\u0647' // ة ہ ھ ە -> ه
                '\u06A9' -> '\u0643' // ک -> ك
                else -> ch
            }
            unified.append(mapped)
        }

        // 6. Lowercase English + 7. Strip spaces, dashes, punctuation, symbols, and emojis
        return NON_ALNUM_REGEX.replace(unified.toString().lowercase(Locale.ROOT), "")
    }

    fun matchSsid(rawSsid: String?): SsidMatchResult {
        val clean = decodeRawSsid(rawSsid)
            ?: return SsidMatchResult(
                matched = false,
                cleanSsid = null,
                normalizedSsid = "",
                matchedKeyword = null
            )

        val normalized = normalizeSsid(clean)
        return when {
            normalized.contains("nitro") -> SsidMatchResult(
                matched = true,
                cleanSsid = clean,
                normalizedSsid = normalized,
                matchedKeyword = "nitro"
            )
            normalized.contains("نيترو") -> SsidMatchResult(
                matched = true,
                cleanSsid = clean,
                normalizedSsid = normalized,
                matchedKeyword = "نيترو"
            )
            else -> SsidMatchResult(
                matched = false,
                cleanSsid = clean,
                normalizedSsid = normalized,
                matchedKeyword = null
            )
        }
    }

    fun evaluateGuardState(
        wifiConnected: Boolean,
        wifiEnabled: Boolean,
        rawSsid: String?,
        hiddenSsid: Boolean,
        locationPermissionGranted: Boolean,
        approximateLocationOnly: Boolean,
        locationServicesEnabled: Boolean,
        gatewayIp: String?,
        mikrotikGatewayConfirmed: Boolean,
        sdkInt: Int,
        checkedAtMillis: Long = System.currentTimeMillis()
    ): NetworkGuardEvaluation {
        val cleanGateway = gatewayIp?.trim()?.takeIf { it.isNotEmpty() }
        val isNitroSubnet = cleanGateway == EXPECTED_GATEWAY_IP

        if (!wifiConnected) {
            return NetworkGuardEvaluation(
                status = NetworkGuardStatus.WIFI_DISCONNECTED,
                authorized = false,
                wifiConnected = false,
                wifiEnabled = wifiEnabled,
                ssid = null,
                normalizedSsid = "",
                matchedKeyword = null,
                hiddenSsid = false,
                locationPermissionGranted = locationPermissionGranted,
                approximateLocationOnly = approximateLocationOnly,
                locationServicesEnabled = locationServicesEnabled,
                gatewayIp = null,
                gatewayIsNitroSubnet = false,
                mikrotikGatewayConfirmed = false,
                sdkInt = sdkInt,
                checkedAtMillis = checkedAtMillis
            )
        }

        val match = matchSsid(rawSsid)
        if (match.matched) {
            return NetworkGuardEvaluation(
                status = NetworkGuardStatus.AUTHORIZED,
                authorized = true,
                wifiConnected = true,
                wifiEnabled = true,
                ssid = match.cleanSsid,
                normalizedSsid = match.normalizedSsid,
                matchedKeyword = match.matchedKeyword,
                hiddenSsid = false,
                locationPermissionGranted = locationPermissionGranted,
                approximateLocationOnly = approximateLocationOnly,
                locationServicesEnabled = locationServicesEnabled,
                gatewayIp = cleanGateway,
                gatewayIsNitroSubnet = isNitroSubnet,
                mikrotikGatewayConfirmed = mikrotikGatewayConfirmed,
                sdkInt = sdkInt,
                checkedAtMillis = checkedAtMillis
            )
        }

        if (match.cleanSsid != null) {
            return NetworkGuardEvaluation(
                status = NetworkGuardStatus.UNAUTHORIZED_NETWORK,
                authorized = false,
                wifiConnected = true,
                wifiEnabled = true,
                ssid = match.cleanSsid,
                normalizedSsid = match.normalizedSsid,
                matchedKeyword = null,
                hiddenSsid = false,
                locationPermissionGranted = locationPermissionGranted,
                approximateLocationOnly = approximateLocationOnly,
                locationServicesEnabled = locationServicesEnabled,
                gatewayIp = cleanGateway,
                gatewayIsNitroSubnet = isNitroSubnet,
                mikrotikGatewayConfirmed = mikrotikGatewayConfirmed,
                sdkInt = sdkInt,
                checkedAtMillis = checkedAtMillis
            )
        }

        val failureStatus = when {
            !locationPermissionGranted -> NetworkGuardStatus.LOCATION_PERMISSION_REQUIRED
            !locationServicesEnabled -> NetworkGuardStatus.LOCATION_SERVICES_DISABLED
            else -> NetworkGuardStatus.SSID_HIDDEN_OR_UNAVAILABLE
        }

        return NetworkGuardEvaluation(
            status = failureStatus,
            authorized = false,
            wifiConnected = true,
            wifiEnabled = true,
            ssid = null,
            normalizedSsid = "",
            matchedKeyword = null,
            hiddenSsid = hiddenSsid,
            locationPermissionGranted = locationPermissionGranted,
            approximateLocationOnly = approximateLocationOnly,
            locationServicesEnabled = locationServicesEnabled,
            gatewayIp = cleanGateway,
            gatewayIsNitroSubnet = isNitroSubnet,
            mikrotikGatewayConfirmed = mikrotikGatewayConfirmed,
            sdkInt = sdkInt,
            checkedAtMillis = checkedAtMillis
        )
    }
}
