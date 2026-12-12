package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.GiftBoxPrizeStatus
import com.nitro.hotspot.data.model.LuckGamePlayResponse
import com.nitro.hotspot.data.model.LuckGameStatusResponse
import com.nitro.hotspot.data.model.NitroCardOutcome
import com.nitro.hotspot.data.model.NitroScratchCardSlot
import com.nitro.hotspot.data.model.UserMyPrizeRecord
import org.json.JSONObject

data class GiftBoxStatusMeta(
    val codeStatus: GiftBoxPrizeStatus,
    val labelAr: String,
    val hintAr: String,
    val canCopyNormally: Boolean
)

object LuckGameLogic {

    const val NITRO_CARDS_COUNT = 6

    const val GIFT_BOX_SOFT_DELETE_NOTICE_AR =
        "سيتم إخفاء هذه الهدية من صندوق الهدايا في حسابك فقط، ولن يتم إلغاء كود الجائزة الأصلي أو حذفه من سجلات الفائزين لدى الإدارة."

    fun buildUnrevealedDeck(cardIds: List<String>): List<NitroScratchCardSlot> {
        return cardIds.take(NITRO_CARDS_COUNT).mapIndexed { index, cardId ->
            NitroScratchCardSlot(
                cardId = cardId,
                cardIndex = index,
                revealed = false,
                outcome = NitroCardOutcome.UNREVEALED
            )
        }
    }

    fun resolveGiftBoxStatus(
        gift: UserMyPrizeRecord,
        nowMillis: Long = System.currentTimeMillis()
    ): GiftBoxStatusMeta {
        val exp = gift.expiresAtMillis
        if (exp != null && exp > 0L && nowMillis >= exp) {
            return GiftBoxStatusMeta(
                codeStatus = GiftBoxPrizeStatus.EXPIRED,
                labelAr = "منتهي الصلاحية",
                hintAr = "انتهت صلاحية هذا الكود، يمكنك نسخه للمراجعة لكن قد لا يعمل عند تسجيل الدخول في الشبكة.",
                canCopyNormally = false
            )
        }
        if (gift.status.equals("REDEEMED", ignoreCase = true)) {
            return GiftBoxStatusMeta(
                codeStatus = GiftBoxPrizeStatus.USED,
                labelAr = "تم التفعيل / مستخدم",
                hintAr = "تم تسجيل تفعيل هذا الكود مسبقاً. إذا قمت باستخدامه في الشبكة فلن يعمل مرة أخرى.",
                canCopyNormally = false
            )
        }
        return GiftBoxStatusMeta(
            codeStatus = GiftBoxPrizeStatus.AVAILABLE,
            labelAr = "متاح للاستخدام",
            hintAr = "هذا الكود متاح وجاهز للاستخدام في تسجيل الدخول بشبكة نيترو.",
            canCopyNormally = true
        )
    }

    fun dedupeCustomerGifts(
        records: List<UserMyPrizeRecord>,
        targetUid: String? = null
    ): List<UserMyPrizeRecord> {
        val byKey = LinkedHashMap<String, UserMyPrizeRecord>()
        for (item in records) {
            if (item.prizeCode.isBlank()) continue
            if (!targetUid.isNullOrBlank() && item.uid != targetUid) continue

            val key = item.cardId.trim()
                .ifBlank { item.prizeDeliveryId.trim() }
                .ifBlank { "${item.uid}:${item.prizeCode.trim().uppercase()}" }

            val prev = byKey[key]
            if (prev == null) {
                byKey[key] = item
                continue
            }

            val mergedStatus = when {
                prev.status.equals("REDEEMED", ignoreCase = true) ||
                    item.status.equals("REDEEMED", ignoreCase = true) -> "REDEEMED"
                prev.status.equals("ACKNOWLEDGED", ignoreCase = true) ||
                    item.status.equals("ACKNOWLEDGED", ignoreCase = true) -> "ACKNOWLEDGED"
                else -> "DELIVERED"
            }

            val isHidden = prev.hiddenByCustomer || item.hiddenByCustomer
            val hiddenAt = if (isHidden) {
                val maxHidden = maxOf(prev.hiddenAtMillis ?: 0L, item.hiddenAtMillis ?: 0L)
                if (maxHidden > 0L) maxHidden else System.currentTimeMillis()
            } else {
                null
            }

            byKey[key] = item.copy(
                status = mergedStatus,
                awardedAtMillis = minOf(prev.awardedAtMillis, item.awardedAtMillis),
                deliveredAtMillis = maxOf(prev.deliveredAtMillis, item.deliveredAtMillis),
                acknowledgedAtMillis = when {
                    prev.acknowledgedAtMillis != null && item.acknowledgedAtMillis != null ->
                        minOf(prev.acknowledgedAtMillis, item.acknowledgedAtMillis)
                    else -> prev.acknowledgedAtMillis ?: item.acknowledgedAtMillis
                },
                fulfilledFromBackorder = prev.fulfilledFromBackorder || item.fulfilledFromBackorder,
                hiddenByCustomer = isHidden,
                hiddenAtMillis = hiddenAt
            )
        }

        return byKey.values.sortedByDescending { maxOf(it.awardedAtMillis, it.deliveredAtMillis) }
    }

    fun filterVisibleCustomerGifts(
        records: List<UserMyPrizeRecord>,
        targetUid: String? = null
    ): List<UserMyPrizeRecord> =
        dedupeCustomerGifts(records, targetUid).filterNot { it.hiddenByCustomer }

    fun countVisibleCustomerGifts(
        records: List<UserMyPrizeRecord>,
        targetUid: String? = null
    ): Int = filterVisibleCustomerGifts(records, targetUid).size

    fun softDeleteCustomerGiftInList(
        records: List<UserMyPrizeRecord>,
        uid: String,
        prizeDeliveryId: String,
        nowMillis: Long = System.currentTimeMillis()
    ): List<UserMyPrizeRecord> {
        return records.map { item ->
            if (item.uid == uid && item.prizeDeliveryId == prizeDeliveryId) {
                item.copy(
                    hiddenByCustomer = true,
                    hiddenAtMillis = item.hiddenAtMillis ?: nowMillis
                )
            } else {
                item
            }
        }
    }

    fun buildCheckStatusPayload(
        secret: String,
        voucher: String
    ): String {
        return JSONObject().apply {
            put("action", "check_status")
            put("secret", secret)
            put("voucher", voucher.trim())
        }.toString()
    }

    fun buildPlaySpinPayload(
        secret: String,
        voucher: String,
        mac: String
    ): String {
        return JSONObject().apply {
            put("action", "play_spin")
            put("secret", secret)
            put("voucher", voucher.trim())
            put("mac", mac.trim())
        }.toString()
    }

    fun parseCheckStatusResponse(rawJson: String): LuckGameStatusResponse? {
        val candidate = extractJsonObject(rawJson) ?: return null
        return try {
            val obj = JSONObject(candidate)
            LuckGameStatusResponse(
                eligible = parseFlexibleBoolean(obj.opt("eligible")),
                profile = obj.optString("profile", "").trim(),
                totalAttempts = obj.optInt("total_attempts", 0).coerceAtLeast(0),
                remainingAttempts = obj.optInt("remaining_attempts", 0).coerceAtLeast(0),
                message = obj.optString("message", "").trim(),
                gameEnabled = if (obj.has("game_enabled")) parseFlexibleBoolean(obj.opt("game_enabled")) else true,
                revealThresholdPercent = WheelControlMath.clampRevealThresholdPercent(
                    obj.optInt("reveal_threshold_percent", WheelControlMath.DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT)
                )
            )
        } catch (_: Exception) {
            null
        }
    }

    fun parsePlaySpinResponse(rawJson: String): LuckGamePlayResponse? {
        val candidate = extractJsonObject(rawJson) ?: return null
        return try {
            val obj = JSONObject(candidate)
            val isWinner = parseFlexibleBoolean(obj.opt("is_winner"))
            val freeVoucher = obj.optString("free_voucher", "").trim()
            val outcome = when {
                !isWinner -> NitroCardOutcome.LOSS
                freeVoucher.isNotBlank() -> NitroCardOutcome.WIN
                else -> NitroCardOutcome.PENDING_STOCK
            }
            LuckGamePlayResponse(
                isWinner = isWinner,
                freeVoucher = freeVoucher,
                prizeProfile = obj.optString("prize_profile", "").trim(),
                remainingAttempts = obj.optInt("remaining_attempts", 0).coerceAtLeast(0),
                message = obj.optString("message", "").trim(),
                outcome = outcome,
                cardId = obj.optString("card_id", "").trim(),
                roundId = obj.optString("round_id", "").trim()
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun parseFlexibleBoolean(raw: Any?): Boolean {
        return when (raw) {
            is Boolean -> raw
            is Number -> raw.toInt() != 0
            is String -> raw.equals("true", ignoreCase = true) ||
                raw.equals("yes", ignoreCase = true) ||
                raw == "1"
            else -> false
        }
    }

    private fun extractJsonObject(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed
        val start = trimmed.indexOf('{')
        val end = trimmed.lastIndexOf('}')
        return if (start in 0 until end) trimmed.substring(start, end + 1) else null
    }
}
