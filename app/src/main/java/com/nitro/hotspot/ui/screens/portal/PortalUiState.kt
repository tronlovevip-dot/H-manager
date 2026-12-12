package com.nitro.hotspot.ui.screens.portal

import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.HotspotScreenMode
import com.nitro.hotspot.data.model.InfoSheetKind
import com.nitro.hotspot.data.model.SavedCard
import com.nitro.hotspot.data.model.SimulatedSession
import com.nitro.hotspot.data.model.SpeedTestProgress
import com.nitro.hotspot.data.model.ThemeMode
import com.nitro.hotspot.data.repository.DefaultHotspotConfig
import com.nitro.hotspot.utils.WeeklyWinnerDeliveryRecord
import com.nitro.hotspot.utils.WeeklyWinnerRewardsMath
import com.nitro.hotspot.utils.WeeklyWinnerShowcaseConfig

data class PortalPopupState(
    val open: Boolean = false,
    val message: String = "",
    val isError: Boolean = false
)

data class PortalUiState(
    val config: HotspotConfig = DefaultHotspotConfig.config,
    val themeMode: ThemeMode = ThemeMode.DARK,
    val isOnline: Boolean = true,
    val screenMode: HotspotScreenMode = HotspotScreenMode.LOGIN,
    val cardInput: String = "",
    val cardTouched: Boolean = false,
    val shakeTrigger: Int = 0,
    val failedAttempts: Int = 0,
    val selectedSpeedValue: String = "1M/2M",
    val blockGoogleUpdates: Boolean = false,
    val sliderHidden: Boolean = false,
    val savedCards: List<SavedCard> = emptyList(),
    val session: SimulatedSession = SimulatedSession(),
    val balanceSeries: List<Int> = listOf(96, 92, 89, 85, 82, 80),
    val speedTest: SpeedTestProgress = SpeedTestProgress(),
    val activeSheet: InfoSheetKind? = null,
    val qrDialogOpen: Boolean = false,
    val isConnecting: Boolean = false,
    val blockRemainingMs: Long = 120_000L,
    val popup: PortalPopupState = PortalPopupState(),
    val weeklyWinnerShowcase: WeeklyWinnerShowcaseConfig = WeeklyWinnerRewardsMath.defaultShowcase(),
    val userWeeklyDeliveries: List<WeeklyWinnerDeliveryRecord> = emptyList()
)
