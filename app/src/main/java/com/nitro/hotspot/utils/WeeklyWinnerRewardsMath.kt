package com.nitro.hotspot.utils

import java.security.MessageDigest
import java.util.Locale
import kotlin.math.max
import org.json.JSONArray
import org.json.JSONObject

data class PublicWeeklyWinnerItem(
    val customerName: String,
    val totalBytes: Long
)

data class WeeklyWinnerShowcaseConfig(
    val isVisible: Boolean = true,
    val weekId: String = "",
    val startYmd: String = "",
    val endYmd: String = "",
    val isJointTie: Boolean = false,
    val winners: List<PublicWeeklyWinnerItem> = emptyList(),
    val updatedAtMillis: Long = 0L,
    val updatedByUid: String = ""
)

data class WeeklyWinnerRewardConfig(
    val autoSendEnabled: Boolean = false,
    val giftLabel: String = WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL,
    val messageTemplate: String = WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
    val updatedAtMillis: Long = 0L,
    val updatedByUid: String = ""
)

enum class WeeklyPrizeCodeStatus {
    AVAILABLE,
    SENT,
    DISABLED
}

data class WeeklyPrizeCodeRecord(
    val id: String,
    val code: String,
    val codeHash: String,
    val maskedCode: String,
    val label: String,
    val status: WeeklyPrizeCodeStatus,
    val assignedWeekId: String? = null,
    val assignedWinnerUid: String? = null,
    val assignedWinnerName: String? = null,
    val sentAtMillis: Long? = null,
    val createdAtMillis: Long = 0L,
    val createdByUid: String = ""
)

data class WeeklyWinnerDeliveryRecord(
    val deliveryId: String,
    val weekId: String,
    val startYmd: String,
    val endYmd: String,
    val winnerUid: String,
    val winnerName: String,
    val prizeCode: String,
    val maskedCode: String,
    val giftLabel: String,
    val sentAtMillis: Long,
    val sentByUid: String,
    val acknowledgedAtMillis: Long? = null
)

data class ParsedBulkWeeklyCodes(
    val validCodes: List<String>,
    val duplicateCount: Int,
    val invalidLines: List<String>
)

data class WeeklyWinnerPrizeAllocationItem(
    val winner: WeeklyWinnerEntry,
    val updatedPrizeCodeRecord: WeeklyPrizeCodeRecord,
    val deliveryRecord: WeeklyWinnerDeliveryRecord,
    val chatMessageText: String
)

data class WeeklyWinnerPrizePlan(
    val allocations: List<WeeklyWinnerPrizeAllocationItem>,
    val alreadyDeliveredUids: List<String>,
    val outOfStockWinners: List<WeeklyWinnerEntry>
)

/**
 * Pure deterministic Weekly Winner Home Showcase & Automatic Prize Code Delivery engine.
 * 1:1 parity with Web `weeklyWinnerRewardsLogic.ts`:
 * - Strips all PII from public `weekly_winner_showcase` payload
 * - Normalizes Arabic/Persian digits and deduplicates bulk prize code paste
 * - Deterministic FIFO allocation with idempotent key `${weekId}__${winnerUid}`
 */
object WeeklyWinnerRewardsMath {

    const val DEFAULT_WEEKLY_GIFT_LABEL = "جائزة الفائز الأسبوعي"
    const val DEFAULT_WEEKLY_CONGRATS_TEMPLATE =
        "🎉 تهانينا! لقد فزت بلقب الفائز الأسبوعي لأعلى استهلاك في شبكة نيترو.\nكود جائزتك هو: {CODE}\nيمكنك نسخ الكود واستخدامه مباشرة من الصفحة الرئيسية."

    private val VALID_CODE_REGEX = Regex("^[A-Za-z0-9._-]{4,48}$")

    fun defaultShowcase(): WeeklyWinnerShowcaseConfig = WeeklyWinnerShowcaseConfig()

    fun defaultRewardConfig(): WeeklyWinnerRewardConfig = WeeklyWinnerRewardConfig()

    fun normalizeWeeklyPrizeCode(raw: String): String {
        val sb = StringBuilder(raw.length)
        for (ch in raw.trim()) {
            when (ch) {
                in '\u0660'..'\u0669' -> sb.append(('0'.code + (ch.code - '\u0660'.code)).toChar())
                in '\u06F0'..'\u06F9' -> sb.append(('0'.code + (ch.code - '\u06F0'.code)).toChar())
                else -> if (!ch.isWhitespace()) sb.append(ch)
            }
        }
        return sb.toString().uppercase(Locale.US)
    }

    fun maskWeeklyPrizeCode(code: String): String {
        val clean = normalizeWeeklyPrizeCode(code)
        if (clean.length <= 4) return "****"
        return "${clean.take(2)}••••${clean.takeLast(2)}"
    }

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(Locale.US, it) }
    }

    fun buildWeeklyDeliveryId(weekId: String, winnerUid: String): String =
        "${weekId.trim()}__${winnerUid.trim()}"

    fun parseBulkWeeklyPrizeCodes(
        rawText: String,
        existingCodes: Set<String> = emptySet()
    ): ParsedBulkWeeklyCodes {
        val existingNormalized = existingCodes.map { normalizeWeeklyPrizeCode(it) }.toMutableSet()
        val seenInBatch = mutableSetOf<String>()
        val validCodes = mutableListOf<String>()
        val invalidLines = mutableListOf<String>()
        var duplicateCount = 0

        val lines = rawText.split(Regex("[\\r\\n,،;]+"))
        for (rawLine in lines) {
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty()) continue
            val normalized = normalizeWeeklyPrizeCode(trimmed)
            if (!VALID_CODE_REGEX.matches(normalized)) {
                invalidLines.add(trimmed)
                continue
            }
            if (normalized in existingNormalized || normalized in seenInBatch) {
                duplicateCount += 1
                continue
            }
            seenInBatch.add(normalized)
            validCodes.add(normalized)
        }

        return ParsedBulkWeeklyCodes(
            validCodes = validCodes,
            duplicateCount = duplicateCount,
            invalidLines = invalidLines
        )
    }

    /**
     * Builds the strict public-safe Home screen showcase object.
     * Strips all private fields (UIDs, phones, emails, card codes).
     */
    fun buildPublicWeeklyWinnerShowcase(
        latestFinalizedArchive: WeeklyTopConsumerArchiveRecord?,
        isVisible: Boolean,
        actorUid: String = "",
        nowMillis: Long = System.currentTimeMillis()
    ): WeeklyWinnerShowcaseConfig {
        if (
            latestFinalizedArchive == null ||
            latestFinalizedArchive.status != WeeklyArchiveStatus.FINALIZED ||
            latestFinalizedArchive.winners.isEmpty()
        ) {
            return WeeklyWinnerShowcaseConfig(
                isVisible = isVisible,
                weekId = "",
                startYmd = "",
                endYmd = "",
                isJointTie = false,
                winners = emptyList(),
                updatedAtMillis = nowMillis,
                updatedByUid = actorUid
            )
        }

        val publicWinners = latestFinalizedArchive.winners.map { w ->
            PublicWeeklyWinnerItem(
                customerName = w.customerName.trim().ifBlank { "مشترك نيترو" }.take(80),
                totalBytes = max(0L, w.totalBytes)
            )
        }

        return WeeklyWinnerShowcaseConfig(
            isVisible = isVisible,
            weekId = latestFinalizedArchive.weekId,
            startYmd = latestFinalizedArchive.startYmd,
            endYmd = latestFinalizedArchive.endYmd,
            isJointTie = latestFinalizedArchive.isJointTie || publicWinners.size > 1,
            winners = publicWinners,
            updatedAtMillis = nowMillis,
            updatedByUid = actorUid
        )
    }

    fun shouldDisplayWeeklyWinnerOnHome(showcase: WeeklyWinnerShowcaseConfig?): Boolean {
        if (showcase == null) return false
        if (!showcase.isVisible) return false
        if (showcase.weekId.isBlank() || showcase.winners.isEmpty()) return false
        return showcase.winners.any { it.customerName.trim().isNotEmpty() }
    }

    fun formatWeeklyWinnerCongratsMessage(
        template: String,
        winnerName: String,
        prizeCode: String,
        giftLabel: String,
        startYmd: String,
        endYmd: String
    ): String {
        val cleanTemplate = template.trim().ifBlank { DEFAULT_WEEKLY_CONGRATS_TEMPLATE }
        val weekLabel = if (startYmd.isNotBlank() && endYmd.isNotBlank()) {
            TopConsumersMath.formatWeekLabelAr(startYmd, endYmd)
        } else {
            ""
        }
        val withCode = if (cleanTemplate.contains("{CODE}")) {
            cleanTemplate.replace("{CODE}", prizeCode)
        } else {
            "$cleanTemplate\nكود الجائزة: $prizeCode"
        }
        return withCode
            .replace("{NAME}", winnerName.trim().ifBlank { "مشترك نيترو" })
            .replace("{GIFT}", giftLabel.trim().ifBlank { DEFAULT_WEEKLY_GIFT_LABEL })
            .replace("{WEEK}", weekLabel)
    }

    fun planWeeklyWinnerPrizeAllocations(
        archive: WeeklyTopConsumerArchiveRecord,
        existingDeliveries: List<WeeklyWinnerDeliveryRecord>,
        prizeCodes: List<WeeklyPrizeCodeRecord>,
        rewardConfig: WeeklyWinnerRewardConfig,
        actorUid: String,
        nowMillis: Long = System.currentTimeMillis(),
        ignoreAutoSendFlag: Boolean = false
    ): WeeklyWinnerPrizePlan {
        if (archive.status != WeeklyArchiveStatus.FINALIZED || archive.winners.isEmpty()) {
            return WeeklyWinnerPrizePlan(emptyList(), emptyList(), emptyList())
        }
        if (!ignoreAutoSendFlag && !rewardConfig.autoSendEnabled) {
            return WeeklyWinnerPrizePlan(emptyList(), emptyList(), emptyList())
        }

        val deliveredIds = existingDeliveries.map { it.deliveryId }.toSet()
        val availableQueue = prizeCodes
            .filter { it.status == WeeklyPrizeCodeStatus.AVAILABLE && it.code.trim().isNotEmpty() }
            .sortedWith(compareBy<WeeklyPrizeCodeRecord> { it.createdAtMillis }.thenBy { it.id })
            .toMutableList()

        val allocations = mutableListOf<WeeklyWinnerPrizeAllocationItem>()
        val alreadyDeliveredUids = mutableListOf<String>()
        val outOfStockWinners = mutableListOf<WeeklyWinnerEntry>()

        for (winner in archive.winners) {
            val deliveryId = buildWeeklyDeliveryId(archive.weekId, winner.uid)
            if (deliveryId in deliveredIds) {
                alreadyDeliveredUids.add(winner.uid)
                continue
            }
            if (availableQueue.isEmpty()) {
                outOfStockWinners.add(winner)
                continue
            }
            val codeRecord = availableQueue.removeAt(0)
            val giftLabel = codeRecord.label.trim()
                .ifBlank { rewardConfig.giftLabel.trim() }
                .ifBlank { DEFAULT_WEEKLY_GIFT_LABEL }
            val updatedPrizeCodeRecord = codeRecord.copy(
                status = WeeklyPrizeCodeStatus.SENT,
                assignedWeekId = archive.weekId,
                assignedWinnerUid = winner.uid,
                assignedWinnerName = winner.customerName,
                sentAtMillis = nowMillis
            )
            val deliveryRecord = WeeklyWinnerDeliveryRecord(
                deliveryId = deliveryId,
                weekId = archive.weekId,
                startYmd = archive.startYmd,
                endYmd = archive.endYmd,
                winnerUid = winner.uid,
                winnerName = winner.customerName,
                prizeCode = codeRecord.code,
                maskedCode = codeRecord.maskedCode.ifBlank { maskWeeklyPrizeCode(codeRecord.code) },
                giftLabel = giftLabel,
                sentAtMillis = nowMillis,
                sentByUid = actorUid,
                acknowledgedAtMillis = null
            )
            val chatMessageText = formatWeeklyWinnerCongratsMessage(
                template = rewardConfig.messageTemplate,
                winnerName = winner.customerName,
                prizeCode = codeRecord.code,
                giftLabel = giftLabel,
                startYmd = archive.startYmd,
                endYmd = archive.endYmd
            )
            allocations.add(
                WeeklyWinnerPrizeAllocationItem(
                    winner = winner,
                    updatedPrizeCodeRecord = updatedPrizeCodeRecord,
                    deliveryRecord = deliveryRecord,
                    chatMessageText = chatMessageText
                )
            )
        }

        return WeeklyWinnerPrizePlan(
            allocations = allocations,
            alreadyDeliveredUids = alreadyDeliveredUids,
            outOfStockWinners = outOfStockWinners
        )
    }

    // ─── Compact JSON Helpers for Firestore & Room Cache ───

    fun serializePublicWinnersJson(winners: List<PublicWeeklyWinnerItem>): String {
        val arr = JSONArray()
        for (w in winners) {
            arr.put(
                JSONObject().apply {
                    put("customerName", w.customerName.take(80))
                    put("totalBytes", max(0L, w.totalBytes))
                }
            )
        }
        return arr.toString()
    }

    fun deserializePublicWinnersJson(raw: String): List<PublicWeeklyWinnerItem> {
        if (raw.isBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            val list = mutableListOf<PublicWeeklyWinnerItem>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val name = obj.optString("customerName").trim()
                if (name.isNotEmpty()) {
                    list.add(
                        PublicWeeklyWinnerItem(
                            customerName = name.take(80),
                            totalBytes = max(0L, obj.optLong("totalBytes", 0L))
                        )
                    )
                }
            }
            list
        }.getOrDefault(emptyList())
    }

    fun serializeShowcaseToJson(cfg: WeeklyWinnerShowcaseConfig): String =
        JSONObject().apply {
            put("isVisible", cfg.isVisible)
            put("weekId", cfg.weekId)
            put("startYmd", cfg.startYmd)
            put("endYmd", cfg.endYmd)
            put("isJointTie", cfg.isJointTie)
            put("winnersJson", serializePublicWinnersJson(cfg.winners))
            put("updatedAtMillis", cfg.updatedAtMillis)
            put("updatedByUid", cfg.updatedByUid)
        }.toString()

    fun deserializeShowcaseFromJson(raw: String): WeeklyWinnerShowcaseConfig {
        if (raw.isBlank()) return defaultShowcase()
        return runCatching {
            val obj = JSONObject(raw)
            WeeklyWinnerShowcaseConfig(
                isVisible = obj.optBoolean("isVisible", true),
                weekId = obj.optString("weekId"),
                startYmd = obj.optString("startYmd"),
                endYmd = obj.optString("endYmd"),
                isJointTie = obj.optBoolean("isJointTie", false),
                winners = deserializePublicWinnersJson(obj.optString("winnersJson")),
                updatedAtMillis = obj.optLong("updatedAtMillis", 0L),
                updatedByUid = obj.optString("updatedByUid")
            )
        }.getOrDefault(defaultShowcase())
    }

    fun serializeRewardConfigToJson(cfg: WeeklyWinnerRewardConfig): String =
        JSONObject().apply {
            put("autoSendEnabled", cfg.autoSendEnabled)
            put("giftLabel", cfg.giftLabel)
            put("messageTemplate", cfg.messageTemplate)
            put("updatedAtMillis", cfg.updatedAtMillis)
            put("updatedByUid", cfg.updatedByUid)
        }.toString()

    fun deserializeRewardConfigFromJson(raw: String): WeeklyWinnerRewardConfig {
        if (raw.isBlank()) return defaultRewardConfig()
        return runCatching {
            val obj = JSONObject(raw)
            WeeklyWinnerRewardConfig(
                autoSendEnabled = obj.optBoolean("autoSendEnabled", false),
                giftLabel = obj.optString("giftLabel").ifBlank { DEFAULT_WEEKLY_GIFT_LABEL },
                messageTemplate = obj.optString("messageTemplate").ifBlank { DEFAULT_WEEKLY_CONGRATS_TEMPLATE },
                updatedAtMillis = obj.optLong("updatedAtMillis", 0L),
                updatedByUid = obj.optString("updatedByUid")
            )
        }.getOrDefault(defaultRewardConfig())
    }
}
