package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import java.security.SecureRandom
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import org.json.JSONArray
import org.json.JSONObject

enum class WheelOddsMode {
    CUSTOM,
    UNIFIED
}

data class CardTierAttemptsRule(
    val tierId: String,
    val label: String,
    val priceLabel: String,
    val sizeLabel: String,
    val estimatedBytes: Long,
    val enabled: Boolean = true,
    val initialAttempts: Int = 1,
    val timeLabel: String = "",
    val estimatedSeconds: Long = 0L
)

data class WheelPrizeOddsRule(
    val tierId: String,
    val prizeProfile: String,
    val enabled: Boolean = true,
    val probabilityPercent: Double = 0.0
)

data class WheelGovernanceConfig(
    val gameEnabled: Boolean = true,
    val revealThresholdPercent: Int = 55,
    val cardTierRules: List<CardTierAttemptsRule> = emptyList(),
    val oddsMode: WheelOddsMode = WheelOddsMode.CUSTOM,
    val unifiedRatePercent: Double = 25.0,
    val selectedPrizeTierIds: List<String> = emptyList(),
    val prizeOddsRules: List<WheelPrizeOddsRule> = emptyList(),
    val updatedByUid: String = "",
    val updatedAtMillis: Long = System.currentTimeMillis()
)

data class WheelGovernanceValidationResult(
    val valid: Boolean,
    val totalWinProbability: Double,
    val loseProbability: Double,
    val errorsAr: List<String>
)

data class WheelOutcomeRoll(
    val isWinner: Boolean,
    val wonPrizeProfile: String?,
    val rollBps: Int
)

object WheelControlMath {
    const val DEFAULT_PRIZE_PROFILE_LABEL = "نيترو هدية 1 جيجا · 4M"
    const val DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT = 55
    const val MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT = 20
    const val MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT = 90
    private val secureRandom = SecureRandom()

    fun sanitizeGovernanceTierId(raw: String): String {
        val cleaned = raw
            .trim()
            .lowercase()
            .replace(Regex("\\s+"), "_")
            .replace(Regex("[^a-z0-9_\\u0600-\\u06ff-]"), "")

        var hash = 0x811c9dc5L
        for (ch in raw) {
            hash = hash xor ch.code.toLong()
            hash = (hash * 0x01000193L) and 0xFFFFFFFFL
        }
        val suffix = hash.toString(16).padStart(8, '0')
        val ascii = cleaned
            .replace(Regex("[^\\x00-\\x7F]"), "")
            .replace(Regex("_+"), "_")
            .trim('_')
        return if (ascii.isNotEmpty()) {
            "tier_${ascii.take(24)}_$suffix"
        } else {
            "tier_$suffix"
        }
    }

    fun parseArabicPackageBytes(sizeText: String): Long {
        val normalized = normalizeArabicDigits(sizeText)
        var totalBytes = 0.0
        Regex("(\\d+(?:\\.\\d+)?)\\s*(?:جيجا|gb|g)").findAll(normalized).forEach { m ->
            val v = m.groupValues[1].toDoubleOrNull() ?: 0.0
            totalBytes += v * 1024.0 * 1024.0 * 1024.0
        }
        Regex("(\\d+(?:\\.\\d+)?)\\s*(?:ميجا|mb|m)").findAll(normalized).forEach { m ->
            val v = m.groupValues[1].toDoubleOrNull() ?: 0.0
            totalBytes += v * 1024.0 * 1024.0
        }
        return totalBytes.roundToLong().coerceAtLeast(0L)
    }

    fun parseArabicPackageSeconds(timeText: String): Long {
        val normalized = normalizeArabicDigits(timeText)
            .replace("(", " ")
            .replace(")", " ")
        var totalSeconds = 0.0
        Regex("(\\d+(?:\\.\\d+)?)\\s*(?:أيام|ايام|يوم|days|day|d)(?=$|[\\s.,،/\\-])").findAll(normalized).forEach { m ->
            val v = m.groupValues[1].toDoubleOrNull() ?: 0.0
            totalSeconds += v * 86_400.0
        }
        Regex("(\\d+(?:\\.\\d+)?)\\s*(?:ساعات|ساعة|ساعه|hours|hour|hrs|hr|h)(?=$|[\\s.,،/\\-])").findAll(normalized).forEach { m ->
            val v = m.groupValues[1].toDoubleOrNull() ?: 0.0
            totalSeconds += v * 3_600.0
        }
        Regex("(\\d+(?:\\.\\d+)?)\\s*(?:دقائق|دقيقة|دقيقه|minutes|minute|mins|min)(?=$|[\\s.,،/\\-])").findAll(normalized).forEach { m ->
            val v = m.groupValues[1].toDoubleOrNull() ?: 0.0
            totalSeconds += v * 60.0
        }
        return totalSeconds.roundToLong().coerceAtLeast(0L)
    }

    private fun normalizeArabicDigits(raw: String): String = buildString {
        for (ch in raw) {
            when (ch) {
                in '٠'..'٩' -> append(('0'.code + (ch.code - '٠'.code)).toChar())
                in '۰'..'۹' -> append(('0'.code + (ch.code - '۰'.code)).toChar())
                ',' -> Unit
                else -> append(ch.lowercaseChar())
            }
        }
    }

    private fun resolveEffectiveTierBytes(tier: CardTierAttemptsRule): Long {
        val parsedFromSize = parseArabicPackageBytes(tier.sizeLabel)
        if (parsedFromSize > 0L) return parsedFromSize
        if (tier.estimatedBytes > 0L) return tier.estimatedBytes
        return parseArabicPackageBytes(tier.label)
    }

    private fun resolveEffectiveTierSeconds(tier: CardTierAttemptsRule): Long {
        val parsedFromTime = parseArabicPackageSeconds(tier.timeLabel)
        if (parsedFromTime > 0L) return parsedFromTime
        if (tier.estimatedSeconds > 0L) return tier.estimatedSeconds
        return parseArabicPackageSeconds(tier.label)
    }

    fun clampAttempts(value: Int, max: Int = 50): Int = value.coerceIn(0, max)

    fun clampRevealThresholdPercent(value: Int): Int =
        value.coerceIn(MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT, MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT)

    fun clampProbability(value: Double): Double {
        if (value.isNaN() || value.isInfinite()) return 0.0
        return (value.coerceIn(0.0, 100.0) * 100.0).roundToInt() / 100.0
    }

    fun buildDynamicCardTiersFromPortal(
        packages: List<PackageItem>,
        usedVoucherPackages: List<String> = emptyList(),
        existingRules: List<CardTierAttemptsRule> = emptyList()
    ): List<CardTierAttemptsRule> {
        val existingById = existingRules.associateBy { it.tierId }
        val existingByLabel = existingRules.associateBy { it.label.trim() }
        val out = mutableListOf<CardTierAttemptsRule>()
        val seenIds = mutableSetOf<String>()

        for (pkg in packages) {
            val priceClean = pkg.price.trim()
            val titleClean = pkg.title.trim()
            val sizeClean = pkg.size.trim()
            val timeClean = pkg.time.trim()
            val label = if (priceClean.isNotEmpty()) "كرت $priceClean · $titleClean" else titleClean
            val tierId = sanitizeGovernanceTierId("${priceClean}_${titleClean}_$sizeClean")
            val prev = existingById[tierId] ?: existingByLabel[label]
            val parsedSeconds = parseArabicPackageSeconds(timeClean).takeIf { it > 0L }
                ?: parseArabicPackageSeconds(titleClean)
            seenIds.add(tierId)
            out.add(
                CardTierAttemptsRule(
                    tierId = tierId,
                    label = label,
                    priceLabel = priceClean.ifEmpty { titleClean },
                    sizeLabel = sizeClean.ifEmpty { "غير محدد" },
                    estimatedBytes = parseArabicPackageBytes(sizeClean),
                    enabled = prev?.enabled ?: true,
                    initialAttempts = clampAttempts(prev?.initialAttempts ?: 1),
                    timeLabel = timeClean.ifEmpty { prev?.timeLabel.orEmpty() },
                    estimatedSeconds = parsedSeconds.takeIf { it > 0L } ?: (prev?.estimatedSeconds ?: 0L)
                )
            )
        }

        for (pkgNameRaw in usedVoucherPackages) {
            val pkgName = pkgNameRaw.trim()
            if (pkgName.isEmpty()) continue
            val tierId = sanitizeGovernanceTierId(pkgName)
            if (tierId in seenIds) continue
            val alreadyCovered = out.any { item ->
                item.label.contains(pkgName) || item.priceLabel == pkgName
            }
            if (alreadyCovered) continue
            val prev = existingById[tierId] ?: existingByLabel[pkgName]
            seenIds.add(tierId)
            out.add(
                CardTierAttemptsRule(
                    tierId = tierId,
                    label = pkgName,
                    priceLabel = pkgName,
                    sizeLabel = "باقة مخصصة",
                    estimatedBytes = parseArabicPackageBytes(pkgName),
                    enabled = prev?.enabled ?: true,
                    initialAttempts = clampAttempts(prev?.initialAttempts ?: 1),
                    timeLabel = prev?.timeLabel.orEmpty(),
                    estimatedSeconds = prev?.estimatedSeconds?.takeIf { it > 0L } ?: parseArabicPackageSeconds(pkgName)
                )
            )
        }

        for (prev in existingRules) {
            if (prev.tierId !in seenIds) {
                seenIds.add(prev.tierId)
                val repairedBytes = resolveEffectiveTierBytes(prev)
                val repairedSeconds = resolveEffectiveTierSeconds(prev)
                out.add(
                    prev.copy(
                        estimatedBytes = repairedBytes,
                        estimatedSeconds = repairedSeconds,
                        initialAttempts = clampAttempts(prev.initialAttempts)
                    )
                )
            }
        }

        return out
    }

    fun buildDynamicPrizeTiersFromPortal(
        prizes: List<PrizeVoucherRecord>,
        packages: List<PackageItem> = emptyList(),
        existingRules: List<WheelPrizeOddsRule> = emptyList()
    ): List<WheelPrizeOddsRule> {
        val existingByProfile = existingRules.associateBy { it.prizeProfile.trim() }
        val profileNames = mutableListOf<String>()
        val seen = mutableSetOf<String>()

        fun pushUnique(raw: String) {
            val clean = raw.trim()
            if (clean.isEmpty() || !seen.add(clean)) return
            profileNames.add(clean)
        }

        prizes.forEach { pushUnique(it.speedProfile) }
        existingRules.forEach { pushUnique(it.prizeProfile) }
        packages.forEach { pkg ->
            if (pkg.price.trim().isNotEmpty()) {
                pushUnique("هدية ${pkg.price.trim()} · ${pkg.size.trim()}")
            }
        }
        if (profileNames.isEmpty()) {
            pushUnique(DEFAULT_PRIZE_PROFILE_LABEL)
        }

        val defaultRate = if (profileNames.size == 1) 25.0 else maxOf(5, 40 / profileNames.size).toDouble()
        return profileNames.mapIndexed { idx, profileName ->
            val prev = existingByProfile[profileName]
            WheelPrizeOddsRule(
                tierId = prev?.tierId ?: sanitizeGovernanceTierId("prize_$profileName"),
                prizeProfile = profileName,
                enabled = prev?.enabled ?: (idx == 0),
                probabilityPercent = if (prev != null) {
                    clampProbability(prev.probabilityPercent)
                } else if (idx == 0) {
                    defaultRate
                } else {
                    0.0
                }
            )
        }
    }

    fun applyUnifiedRateToSelectedPrizeTiers(
        prizeOddsRules: List<WheelPrizeOddsRule>,
        selectedTierIds: List<String>,
        unifiedRatePercent: Double
    ): Pair<Boolean, Pair<String?, List<WheelPrizeOddsRule>>> {
        if (selectedTierIds.isEmpty()) {
            return false to ("يرجى تحديد فئة جائزة واحدة على الأقل لتطبيق الاحتمال الموحد." to prizeOddsRules)
        }
        if (unifiedRatePercent.isNaN() || unifiedRatePercent < 0.0 || unifiedRatePercent > 100.0) {
            return false to ("نسبة الاحتمال الموحد يجب أن تكون بين 0% و 100%." to prizeOddsRules)
        }
        val rate = clampProbability(unifiedRatePercent)
        val selectedSet = selectedTierIds.toSet()
        val nextRules = prizeOddsRules.map { rule ->
            if (rule.tierId in selectedSet) {
                rule.copy(enabled = rate > 0.0, probabilityPercent = rate)
            } else {
                rule
            }
        }
        val totalEnabledSum = nextRules.filter { it.enabled }.sumOf { it.probabilityPercent }
        if (totalEnabledSum > 100.001) {
            return false to ("مجموع احتمالات الفوز (${String.format("%.1f", totalEnabledSum)}%) يتجاوز 100%. خفّض النسبة أو قلّل الفئات المحددة." to prizeOddsRules)
        }
        return true to (null to nextRules)
    }

    fun validateWheelGovernanceConfig(config: WheelGovernanceConfig): WheelGovernanceValidationResult {
        val errors = mutableListOf<String>()
        for (tier in config.cardTierRules) {
            if (tier.initialAttempts < 0 || tier.initialAttempts > 50) {
                errors.add("عدد محاولات فئة \"${tier.label}\" يجب أن يكون بين 0 و 50.")
            }
        }
        if (config.oddsMode == WheelOddsMode.UNIFIED) {
            if (config.unifiedRatePercent.isNaN() || config.unifiedRatePercent < 0.0 || config.unifiedRatePercent > 100.0) {
                errors.add("نسبة الاحتمال الموحد يجب أن تكون بين 0% و 100%.")
            }
            if (config.selectedPrizeTierIds.isEmpty()) {
                errors.add("في الوضع الموحد يجب اختيار فئة جائزة واحدة على الأقل.")
            }
        }
        var totalWin = 0.0
        for (rule in config.prizeOddsRules) {
            if (rule.probabilityPercent.isNaN() || rule.probabilityPercent < 0.0 || rule.probabilityPercent > 100.0) {
                errors.add("احتمال جائزة \"${rule.prizeProfile}\" يجب أن يكون بين 0% و 100%.")
                continue
            }
            if (rule.enabled) {
                totalWin += rule.probabilityPercent
            }
        }
        totalWin = (totalWin * 100.0).roundToInt() / 100.0
        if (totalWin > 100.0) {
            errors.add("مجموع احتمالات الفوز المفعلة ($totalWin%) يتجاوز الحد الأقصى المسموح (100%).")
        }
        val loseProb = ((100.0 - totalWin.coerceAtMost(100.0)) * 100.0).roundToInt().coerceAtLeast(0) / 100.0
        return WheelGovernanceValidationResult(
            valid = errors.isEmpty(),
            totalWinProbability = totalWin,
            loseProbability = loseProb,
            errorsAr = errors
        )
    }

    fun matchCardTierBySessionUsage(
        totalCardBytes: Long,
        speedProfile: String?,
        cardTiers: List<CardTierAttemptsRule>,
        totalCardSeconds: Long = 0L,
        allowUnmatchedFallback: Boolean = true
    ): CardTierAttemptsRule? {
        if (cardTiers.isEmpty()) return null

        val sizedPairs = cardTiers.mapNotNull { tier ->
            val bytes = resolveEffectiveTierBytes(tier)
            if (bytes > 0L) tier to bytes else null
        }
        if (totalCardBytes > 0L && sizedPairs.isNotEmpty()) {
            var best: CardTierAttemptsRule? = null
            var bestDiff = Long.MAX_VALUE
            var bestTimeDiff = Long.MAX_VALUE
            for ((tier, effectiveBytes) in sizedPairs) {
                val diff = abs(effectiveBytes - totalCardBytes)
                val tierSecs = resolveEffectiveTierSeconds(tier)
                val timeDiff = if (totalCardSeconds > 0L && tierSecs > 0L) {
                    abs(tierSecs - totalCardSeconds)
                } else {
                    Long.MAX_VALUE
                }
                if (diff < bestDiff || (diff == bestDiff && timeDiff < bestTimeDiff)) {
                    bestDiff = diff
                    bestTimeDiff = timeDiff
                    best = tier
                }
            }
            if (best != null) return best
        }

        val timedPairs = cardTiers.mapNotNull { tier ->
            val secs = resolveEffectiveTierSeconds(tier)
            if (secs > 0L) tier to secs else null
        }
        if (totalCardSeconds > 0L && timedPairs.isNotEmpty()) {
            var best: CardTierAttemptsRule? = null
            var bestDiff = Long.MAX_VALUE
            for ((tier, effectiveSecs) in timedPairs) {
                val diff = abs(effectiveSecs - totalCardSeconds)
                if (diff < bestDiff) {
                    bestDiff = diff
                    best = tier
                }
            }
            if (best != null) return best
        }

        val profileLower = speedProfile.orEmpty().trim().lowercase()
        if (profileLower.isNotEmpty()) {
            val matched = cardTiers.firstOrNull { t ->
                t.label.lowercase().contains(profileLower) ||
                    t.priceLabel.lowercase().contains(profileLower)
            }
            if (matched != null) return matched
        }

        return if (allowUnmatchedFallback) cardTiers.firstOrNull() else null
    }

    fun rollOutcome(prizeOddsRules: List<WheelPrizeOddsRule>): WheelOutcomeRoll {
        val rollBps = secureRandom.nextInt(10_000) // 0..9999 -> 0.00% .. 99.99%
        val rollPercent = rollBps / 100.0
        var cumulative = 0.0
        for (rule in prizeOddsRules) {
            if (!rule.enabled || rule.probabilityPercent <= 0.0) continue
            cumulative += rule.probabilityPercent
            if (rollPercent < cumulative.coerceAtMost(100.0)) {
                return WheelOutcomeRoll(
                    isWinner = true,
                    wonPrizeProfile = rule.prizeProfile,
                    rollBps = rollBps
                )
            }
        }
        return WheelOutcomeRoll(
            isWinner = false,
            wonPrizeProfile = null,
            rollBps = rollBps
        )
    }

    fun createDefaultWheelGovernanceConfig(
        packages: List<PackageItem>,
        prizes: List<PrizeVoucherRecord> = emptyList(),
        usedVoucherPackages: List<String> = emptyList()
    ): WheelGovernanceConfig {
        val cardTiers = buildDynamicCardTiersFromPortal(
            packages = packages,
            usedVoucherPackages = usedVoucherPackages
        )
        val prizeTiers = buildDynamicPrizeTiersFromPortal(
            prizes = prizes,
            packages = packages
        )
        val firstEnabled = prizeTiers.firstOrNull { it.enabled } ?: prizeTiers.firstOrNull()
        return WheelGovernanceConfig(
            gameEnabled = true,
            revealThresholdPercent = DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT,
            cardTierRules = cardTiers,
            oddsMode = WheelOddsMode.CUSTOM,
            unifiedRatePercent = firstEnabled?.probabilityPercent ?: 25.0,
            selectedPrizeTierIds = if (firstEnabled != null) listOf(firstEnabled.tierId) else emptyList(),
            prizeOddsRules = prizeTiers,
            updatedByUid = "",
            updatedAtMillis = System.currentTimeMillis()
        )
    }

    fun toConfigJson(config: WheelGovernanceConfig): String {
        return JSONObject().apply {
            put("gameEnabled", config.gameEnabled)
            put("revealThresholdPercent", clampRevealThresholdPercent(config.revealThresholdPercent))
            put(
                "cardTierRules",
                JSONArray().apply {
                    config.cardTierRules.forEach { t ->
                        val effectiveBytes = resolveEffectiveTierBytes(t)
                        val effectiveSeconds = resolveEffectiveTierSeconds(t)
                        put(
                            JSONObject().apply {
                                put("tierId", t.tierId)
                                put("label", t.label)
                                put("priceLabel", t.priceLabel)
                                put("sizeLabel", t.sizeLabel)
                                put("estimatedBytes", effectiveBytes)
                                put("timeLabel", t.timeLabel)
                                put("estimatedSeconds", effectiveSeconds)
                                put("enabled", t.enabled)
                                put("initialAttempts", t.initialAttempts)
                            }
                        )
                    }
                }
            )
            put("oddsMode", config.oddsMode.name)
            put("unifiedRatePercent", config.unifiedRatePercent)
            put(
                "selectedPrizeTierIds",
                JSONArray().apply {
                    config.selectedPrizeTierIds.forEach { put(it) }
                }
            )
            put(
                "prizeOddsRules",
                JSONArray().apply {
                    config.prizeOddsRules.forEach { r ->
                        put(
                            JSONObject().apply {
                                put("tierId", r.tierId)
                                put("prizeProfile", r.prizeProfile)
                                put("enabled", r.enabled)
                                put("probabilityPercent", r.probabilityPercent)
                            }
                        )
                    }
                }
            )
            put("updatedAtMillis", config.updatedAtMillis)
        }.toString()
    }

    fun fromConfigJson(
        rawJson: String,
        updatedByUid: String = "",
        updatedAtMillis: Long = System.currentTimeMillis()
    ): WheelGovernanceConfig? {
        if (rawJson.isBlank()) return null
        return try {
            val obj = JSONObject(rawJson)
            val cardTiers = obj.optJSONArray("cardTierRules")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        val tierId = item.optString("tierId", "").trim()
                        val label = item.optString("label", "").trim()
                        if (tierId.isEmpty() || label.isEmpty()) continue
                        val sizeLabel = item.optString("sizeLabel", "")
                        val timeLabel = item.optString("timeLabel", "")
                        val rawBytes = item.optLong("estimatedBytes", 0L)
                        val parsedBytes = parseArabicPackageBytes(sizeLabel)
                        val safeBytes = if (parsedBytes > 0L) parsedBytes else rawBytes.coerceAtLeast(0L)
                        val rawSeconds = item.optLong("estimatedSeconds", 0L)
                        val parsedSeconds = parseArabicPackageSeconds(timeLabel).takeIf { it > 0L }
                            ?: parseArabicPackageSeconds(label)
                        val safeSeconds = if (parsedSeconds > 0L) parsedSeconds else rawSeconds.coerceAtLeast(0L)
                        add(
                            CardTierAttemptsRule(
                                tierId = tierId,
                                label = label,
                                priceLabel = item.optString("priceLabel", label),
                                sizeLabel = sizeLabel,
                                estimatedBytes = safeBytes,
                                enabled = item.optBoolean("enabled", true),
                                initialAttempts = clampAttempts(item.optInt("initialAttempts", 1)),
                                timeLabel = timeLabel,
                                estimatedSeconds = safeSeconds
                            )
                        )
                    }
                }
            } ?: emptyList()

            val oddsMode = if (obj.optString("oddsMode", "CUSTOM") == "UNIFIED") {
                WheelOddsMode.UNIFIED
            } else {
                WheelOddsMode.CUSTOM
            }

            val selectedIds = obj.optJSONArray("selectedPrizeTierIds")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val id = arr.optString(i, "").trim()
                        if (id.isNotEmpty()) add(id)
                    }
                }
            } ?: emptyList()

            val prizeRules = obj.optJSONArray("prizeOddsRules")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        val tierId = item.optString("tierId", "").trim()
                        val profile = item.optString("prizeProfile", "").trim()
                        if (tierId.isEmpty() || profile.isEmpty()) continue
                        add(
                            WheelPrizeOddsRule(
                                tierId = tierId,
                                prizeProfile = profile,
                                enabled = item.optBoolean("enabled", true),
                                probabilityPercent = clampProbability(item.optDouble("probabilityPercent", 0.0))
                            )
                        )
                    }
                }
            } ?: emptyList()

            val gameEnabled = if (obj.has("gameEnabled")) obj.optBoolean("gameEnabled", true) else true
            val threshold = clampRevealThresholdPercent(
                obj.optInt("revealThresholdPercent", DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT)
            )

            WheelGovernanceConfig(
                gameEnabled = gameEnabled,
                revealThresholdPercent = threshold,
                cardTierRules = cardTiers,
                oddsMode = oddsMode,
                unifiedRatePercent = clampProbability(obj.optDouble("unifiedRatePercent", 25.0)),
                selectedPrizeTierIds = selectedIds,
                prizeOddsRules = prizeRules,
                updatedByUid = updatedByUid,
                updatedAtMillis = obj.optLong("updatedAtMillis", updatedAtMillis)
            )
        } catch (_: Exception) {
            null
        }
    }
}
