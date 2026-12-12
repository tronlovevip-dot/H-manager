package com.nitro.hotspot.ui.screens.games

import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.LuckGameType
import com.nitro.hotspot.data.model.NitroCardOutcome
import com.nitro.hotspot.data.model.NitroScratchCardSlot
import com.nitro.hotspot.data.model.NitroScratchRoundState

data class LuckGamesUiState(
    val siteName: String = "NiTRO",
    val activeVoucher: String = "",
    val manualVoucherInput: String = "",
    val deviceMac: String = "",
    val profile: String = "",
    val eligible: Boolean = false,
    val totalAttempts: Int = 0,
    val remainingAttempts: Int = 0,
    val gameEnabled: Boolean = true,
    val revealThresholdPercent: Int = 55,
    val selectedGame: LuckGameType = LuckGameType.NITRO_CARDS,
    val activeRound: NitroScratchRoundState? = null,
    val selectedCardForZoom: NitroScratchCardSlot? = null,
    val isCheckingStatus: Boolean = false,
    val isCreatingRound: Boolean = false,
    val isRequestingPlay: Boolean = false,
    val lastRevealedOutcome: NitroCardOutcome? = null,
    val revealedFreeVoucher: String = "",
    val prizeProfile: String = "",
    val serverMessage: String = "",
    val errorMessage: String? = null,
    val activeWheelAd: AdCampaign? = null,
    val wheelAdSessionId: String = "",
    val eligibleWheelAdsCount: Int = 0,
    val hasWheelAdsInConfig: Boolean = false,
    val adRewardNotice: String? = null
) {
    val allSixRevealed: Boolean
        get() = activeRound?.isCompleted == true

    val revealedCountInRound: Int
        get() = activeRound?.revealedCount ?: 0

    val canPlay: Boolean
        get() = gameEnabled &&
            eligible &&
            remainingAttempts > 0 &&
            !isCheckingStatus &&
            !isRequestingPlay &&
            !isCreatingRound
}
