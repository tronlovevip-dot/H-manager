package com.nitro.hotspot.data.model

enum class LuckGameType(val arabicTitle: String) {
    NITRO_CARDS("بطائق نيترو"),
    WHEEL("بطائق نيترو");

    companion object {
        fun fromRaw(raw: String): LuckGameType =
            if (raw.equals("WHEEL", ignoreCase = true)) WHEEL else NITRO_CARDS

        fun displayHistoryLabel(raw: String): String {
            return when {
                raw.equals("NITRO_CARDS", ignoreCase = true) -> "بطائق نيترو"
                raw.equals("WHEEL", ignoreCase = true) -> "سجل سابق (عجلة الحظ)"
                raw.equals("ARROW", ignoreCase = true) -> "سجل تاريخي"
                else -> "بطائق نيترو"
            }
        }
    }
}

enum class NitroCardOutcome {
    UNREVEALED,
    WIN,
    LOSS,
    PENDING_STOCK
}

data class NitroScratchCardSlot(
    val cardId: String,
    val cardIndex: Int,
    val revealed: Boolean = false,
    val outcome: NitroCardOutcome = NitroCardOutcome.UNREVEALED,
    val prizeCode: String = "",
    val prizeProfile: String = "",
    val statusMessageAr: String = "",
    val revealedAtMillis: Long? = null
)

data class NitroScratchRoundState(
    val roundId: String,
    val uid: String,
    val cards: List<NitroScratchCardSlot>,
    val sealedOutcomesJson: String = "",
    val revealedCount: Int = 0,
    val createdAtMillis: Long = System.currentTimeMillis(),
    val completedAtMillis: Long? = null
) {
    val isCompleted: Boolean
        get() = cards.size == 6 && cards.all { it.revealed }
}

enum class GiftBoxPrizeStatus {
    AVAILABLE,
    USED,
    EXPIRED
}

data class UserMyPrizeRecord(
    val prizeDeliveryId: String,
    val uid: String,
    val cardId: String,
    val roundId: String,
    val prizeId: String = "",
    val prizeProfile: String,
    val prizeCode: String,
    val maskedCode: String,
    val sourceGame: String = "NITRO_CARDS",
    val status: String = "DELIVERED", // DELIVERED, ACKNOWLEDGED, REDEEMED
    val awardedAtMillis: Long,
    val deliveredAtMillis: Long = awardedAtMillis,
    val acknowledgedAtMillis: Long? = null,
    val expiresAtMillis: Long? = null,
    val fulfilledFromBackorder: Boolean = false,
    val hiddenByCustomer: Boolean = false,
    val hiddenAtMillis: Long? = null
)

data class LuckGameStatusResponse(
    val eligible: Boolean,
    val profile: String,
    val totalAttempts: Int,
    val remainingAttempts: Int,
    val message: String,
    val gameEnabled: Boolean = true,
    val revealThresholdPercent: Int = 55
)

data class LuckGamePlayResponse(
    val isWinner: Boolean,
    val freeVoucher: String,
    val prizeProfile: String,
    val remainingAttempts: Int,
    val message: String,
    val outcome: NitroCardOutcome = if (isWinner) NitroCardOutcome.WIN else NitroCardOutcome.LOSS,
    val cardId: String = "",
    val roundId: String = ""
)
