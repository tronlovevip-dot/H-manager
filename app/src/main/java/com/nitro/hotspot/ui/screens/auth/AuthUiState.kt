package com.nitro.hotspot.ui.screens.auth

import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.data.model.AuthSessionState
import com.nitro.hotspot.data.model.ClientSyncReport
import com.nitro.hotspot.data.model.ThemeMode
import com.nitro.hotspot.data.model.UserMyPrizeRecord
import com.nitro.hotspot.data.model.UserProfile

data class AuthUiState(
    val sessionState: AuthSessionState = AuthSessionState.LOADING,
    val currentUserProfile: UserProfile? = null,
    val verifiedAccountEmail: String = "",
    val isVerifiedAdmin: Boolean = false,
    val siteName: String = "NiTRO",
    val networkBannerTitle: String = "نترو 5G-NET",
    val liveBroadcastUrl: String = "",
    val isOnline: Boolean = true,
    val themeMode: ThemeMode = ThemeMode.DARK,

    // Login form
    val loginEmail: String = "",
    val loginPassword: String = "",

    // Register form
    val registerFullName: String = "",
    val registerEmail: String = "",
    val registerPhone: String = "",
    val registerPassword: String = "",

    // Forgot password form
    val resetEmail: String = "",

    // Validation & status feedback
    val fullNameError: String? = null,
    val emailError: String? = null,
    val phoneError: String? = null,
    val passwordError: String? = null,
    val generalError: String? = null,
    val infoMessage: String? = null,
    val adminDeletionNotice: String? = null,

    val isSubmitting: Boolean = false,
    val resendCooldownSeconds: Int = 0,

    // Hybrid Sync & Specialized Smart Alerts
    val syncReport: ClientSyncReport = ClientSyncReport(),
    val isManualSyncing: Boolean = false,
    val smartAlertConfig: SmartAlertConfig = SmartAlertConfig(),

    // Customer Gift Box («صندوق الهدايا»)
    val customerGifts: List<UserMyPrizeRecord> = emptyList(),
    val visibleGiftsCount: Int = 0,

    // First-Time Welcome Onboarding Guide
    val shouldShowFirstTimeOnboarding: Boolean = false,
    val firstTimeWelcomeName: String = ""
)
