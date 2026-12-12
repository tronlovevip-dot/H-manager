package com.nitro.hotspot.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdPlacement
import com.nitro.hotspot.data.model.AdRewardClaimResult
import com.nitro.hotspot.data.model.NitroCardOutcome
import com.nitro.hotspot.data.model.NitroScratchCardSlot
import com.nitro.hotspot.data.repository.AdRepository
import com.nitro.hotspot.data.repository.AuthRepository
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.LuckGameRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.games.LuckGamesUiState
import com.nitro.hotspot.utils.AdSystemMath
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.NormalizeInputOptions
import java.util.UUID
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class LuckGameViewModel(
    private val luckGameRepository: LuckGameRepository,
    private val mikrotikUsageRepository: MikrotikUsageRepository,
    private val hotspotRepository: HotspotRepository,
    private val adRepository: AdRepository,
    private val authRepository: AuthRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        LuckGamesUiState(siteName = hotspotRepository.config.value.siteName)
    )
    val uiState: StateFlow<LuckGamesUiState> = _uiState.asStateFlow()

    private var wheelAdsPool: List<AdCampaign> = emptyList()
    private var wheelRotationIndex: Int = 0

    init {
        viewModelScope.launch {
            luckGameRepository.observeWheelGovernance().collect { gov ->
                _uiState.update { state ->
                    state.copy(
                        gameEnabled = gov.gameEnabled,
                        revealThresholdPercent = gov.revealThresholdPercent,
                        eligible = gov.gameEnabled && state.remainingAttempts > 0
                    )
                }
            }
        }

        viewModelScope.launch {
            mikrotikUsageRepository.liveRouterStatus.collect { live ->
                val liveCode = live?.username?.trim().orEmpty()
                val fallbackCard = hotspotRepository.savedCards.value.firstOrNull()?.username.orEmpty()
                val resolvedVoucher = liveCode.ifBlank {
                    _uiState.value.activeVoucher.ifBlank { fallbackCard }
                }
                val resolvedMac = live?.mac?.ifBlank { _uiState.value.deviceMac }
                    ?: _uiState.value.deviceMac

                val changedVoucher = resolvedVoucher.isNotBlank() &&
                    resolvedVoucher != _uiState.value.activeVoucher

                _uiState.update {
                    it.copy(
                        activeVoucher = resolvedVoucher,
                        manualVoucherInput = it.manualVoucherInput.ifBlank { resolvedVoucher },
                        deviceMac = resolvedMac
                    )
                }

                if (changedVoucher) {
                    checkEligibility(resolvedVoucher)
                }
            }
        }

        viewModelScope.launch {
            authRepository.currentUserProfile.collect { profile ->
                val uid = profile?.uid.orEmpty()
                val bonus = profile?.remainingGameAttempts
                if (bonus != null) {
                    _uiState.update { state ->
                        state.copy(
                            remainingAttempts = bonus,
                            totalAttempts = maxOf(state.totalAttempts, bonus),
                            eligible = state.gameEnabled && bonus > 0
                        )
                    }
                }
                if (
                    uid.isNotBlank() &&
                    _uiState.value.activeRound?.uid != uid &&
                    !_uiState.value.isCreatingRound
                ) {
                    loadActiveRound(forceNew = false)
                }
            }
        }

        viewModelScope.launch {
            @OptIn(ExperimentalCoroutinesApi::class)
            val dailyCapsFlow = authRepository.currentUserProfile
                .map { it?.uid.orEmpty() }
                .distinctUntilChanged()
                .flatMapLatest { uid ->
                    if (uid.isBlank()) flowOf(emptyMap()) else adRepository.observeUserDailyAdCaps(uid)
                }

            combine(
                adRepository.observeClientEligibleAds(),
                dailyCapsFlow,
                authRepository.isVerifiedAdmin
            ) { ads, todayCaps, isAdmin ->
                Triple(ads, todayCaps, isAdmin)
            }.collect { (ads, todayCaps, isAdmin) ->
                if (isAdmin) {
                    wheelAdsPool = emptyList()
                    _uiState.update {
                        it.copy(
                            eligibleWheelAdsCount = 0,
                            hasWheelAdsInConfig = false,
                            activeWheelAd = null
                        )
                    }
                    return@collect
                }
                val hasConfiguredWheelAds = ads.any { it.isEnabled && !it.isArchived && it.showInWheel }
                val filteredPool = AdSystemMath.getEligibleAdsForPlacement(ads, AdPlacement.WHEEL, todayCaps)
                wheelAdsPool = filteredPool
                _uiState.update { state ->
                    val stillEligible = state.activeWheelAd?.let { active ->
                        filteredPool.any { it.id == active.id }
                    } ?: false
                    state.copy(
                        eligibleWheelAdsCount = filteredPool.size,
                        hasWheelAdsInConfig = hasConfiguredWheelAds,
                        activeWheelAd = if (stillEligible) state.activeWheelAd else null
                    )
                }
            }
        }

        loadActiveRound(forceNew = false)
    }

    fun loadActiveRound(forceNew: Boolean = false) {
        val uid = authRepository.currentUserProfile.value?.uid.orEmpty()
        viewModelScope.launch {
            _uiState.update { it.copy(isCreatingRound = true) }
            val res = luckGameRepository.getOrCreateActiveRound(uid = uid, forceNew = forceNew)
            res.onSuccess { round ->
                _uiState.update { state ->
                    state.copy(
                        activeRound = round,
                        isCreatingRound = false,
                        errorMessage = if (forceNew) null else state.errorMessage
                    )
                }
            }.onFailure { err ->
                _uiState.update { state ->
                    state.copy(
                        isCreatingRound = false,
                        errorMessage = if (forceNew) err.message else state.errorMessage
                    )
                }
            }
        }
    }

    fun requestNextSixCardsRound(onErrorHaptic: () -> Unit) {
        val state = _uiState.value
        if (!state.gameEnabled) {
            onErrorHaptic()
            _uiState.update { it.copy(errorMessage = "لعبة بطائق نيترو متوقفة حالياً من الإدارة") }
            return
        }
        if (state.remainingAttempts <= 0) {
            onErrorHaptic()
            _uiState.update {
                it.copy(errorMessage = "نفذت المحاولات المتاحة — شاهد إعلاناً للحصول على محاولات إضافية")
            }
            return
        }
        _uiState.update {
            it.copy(
                selectedCardForZoom = null,
                lastRevealedOutcome = null,
                revealedFreeVoucher = "",
                prizeProfile = "",
                errorMessage = null
            )
        }
        loadActiveRound(forceNew = true)
    }

    fun openCardForScratch(card: NitroScratchCardSlot, onErrorHaptic: () -> Unit) {
        val state = _uiState.value
        if (!state.gameEnabled) {
            onErrorHaptic()
            _uiState.update { it.copy(errorMessage = "لعبة بطائق نيترو متوقفة حالياً من الإدارة") }
            return
        }
        if (card.revealed) {
            // Revealed cards can be viewed again safely without consuming any attempt
            _uiState.update {
                it.copy(
                    selectedCardForZoom = card,
                    lastRevealedOutcome = card.outcome,
                    revealedFreeVoucher = card.prizeCode,
                    prizeProfile = card.prizeProfile,
                    serverMessage = card.statusMessageAr
                )
            }
            return
        }
        if (state.remainingAttempts <= 0) {
            onErrorHaptic()
            _uiState.update {
                it.copy(errorMessage = "لا توجد محاولات متاحة — شاهد إعلاناً للحصول على محاولات إضافية")
            }
            return
        }
        _uiState.update {
            it.copy(
                selectedCardForZoom = card,
                errorMessage = null
            )
        }
    }

    fun dismissZoomModal() {
        if (_uiState.value.isRequestingPlay) return
        _uiState.update { it.copy(selectedCardForZoom = null) }
    }

    fun revealScratchedCard(
        card: NitroScratchCardSlot,
        onWinHaptic: () -> Unit,
        onLoseHaptic: () -> Unit,
        onErrorHaptic: () -> Unit
    ) {
        val snapshot = _uiState.value
        val roundId = snapshot.activeRound?.roundId.orEmpty()
        if (roundId.isBlank() || snapshot.isRequestingPlay) return
        if (!snapshot.gameEnabled) {
            onErrorHaptic()
            _uiState.update {
                it.copy(
                    selectedCardForZoom = null,
                    errorMessage = "تم إيقاف لعبة بطائق نيترو مؤقتاً من الإدارة"
                )
            }
            return
        }
        if (card.revealed) return

        val voucher = snapshot.activeVoucher.ifBlank { snapshot.manualVoucherInput }.trim()
            .ifBlank { "NITRO_ACCOUNT" }

        viewModelScope.launch {
            _uiState.update { it.copy(isRequestingPlay = true, errorMessage = null) }
            val result = luckGameRepository.revealNitroCard(
                roundId = roundId,
                cardId = card.cardId,
                cardIndex = card.cardIndex,
                voucher = voucher,
                mac = snapshot.deviceMac,
                sourceProfile = snapshot.profile
            )
            result.onSuccess { outcome ->
                val uid = authRepository.currentUserProfile.value?.uid.orEmpty()
                val updatedRound = luckGameRepository.getOrCreateActiveRound(uid, forceNew = false).getOrNull()
                val updatedCard = updatedRound?.cards?.firstOrNull { it.cardId == card.cardId }
                    ?: card.copy(
                        revealed = true,
                        outcome = outcome.outcome,
                        prizeCode = outcome.freeVoucher,
                        prizeProfile = outcome.prizeProfile,
                        statusMessageAr = outcome.message
                    )

                if (outcome.isWinner) onWinHaptic() else onLoseHaptic()

                _uiState.update { state ->
                    state.copy(
                        isRequestingPlay = false,
                        activeRound = updatedRound ?: state.activeRound,
                        selectedCardForZoom = updatedCard,
                        remainingAttempts = outcome.remainingAttempts,
                        eligible = state.gameEnabled && outcome.remainingAttempts > 0,
                        lastRevealedOutcome = outcome.outcome,
                        revealedFreeVoucher = outcome.freeVoucher,
                        prizeProfile = outcome.prizeProfile,
                        serverMessage = outcome.message
                    )
                }
            }.onFailure { err ->
                onErrorHaptic()
                _uiState.update {
                    it.copy(
                        isRequestingPlay = false,
                        errorMessage = err.message ?: "تعذر كشف نتيجة البطاقة"
                    )
                }
            }
        }
    }

    fun requestNextWheelAd() {
        val (ad, nextIdx) = AdSystemMath.pickNextRotatedAd(wheelAdsPool, wheelRotationIndex)
        if (ad != null) {
            wheelRotationIndex = nextIdx
            _uiState.update {
                it.copy(
                    activeWheelAd = ad,
                    wheelAdSessionId = "whl_${ad.id}_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(4)}"
                )
            }
        }
    }

    fun dismissWheelAd() {
        _uiState.update { it.copy(activeWheelAd = null) }
    }

    fun onWheelAdRewardClaimed(result: AdRewardClaimResult) {
        if (result.dailyLimitReached) {
            _uiState.update {
                it.copy(
                    activeWheelAd = null,
                    adRewardNotice = result.messageAr
                )
            }
            return
        }
        if (!result.claimed) return
        _uiState.update { state ->
            val updatedRemaining = maxOf(state.remainingAttempts + result.grantedAttempts, result.nextRemainingAttempts)
            state.copy(
                remainingAttempts = updatedRemaining,
                totalAttempts = maxOf(state.totalAttempts, updatedRemaining),
                eligible = state.gameEnabled && updatedRemaining > 0,
                adRewardNotice = result.messageAr
            )
        }
    }

    fun dismissAdRewardNotice() {
        _uiState.update { it.copy(adRewardNotice = null) }
    }

    fun onManualVoucherChange(raw: String) {
        val normalized = HotspotLogic.normalizeCardInput(
            raw,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        )
        _uiState.update { it.copy(manualVoucherInput = normalized, errorMessage = null) }
    }

    fun checkVoucherEligibility() {
        val voucher = _uiState.value.manualVoucherInput.trim()
            .ifBlank { _uiState.value.activeVoucher.trim() }
        if (voucher.length < 3) {
            _uiState.update { it.copy(errorMessage = "يرجى إدخال رقم كرت صالح لا يقل عن 3 خانات") }
            return
        }
        _uiState.update { it.copy(activeVoucher = voucher) }
        checkEligibility(voucher)
    }

    fun checkEligibility(voucher: String = _uiState.value.activeVoucher) {
        val target = voucher.trim()
        if (target.isEmpty() || _uiState.value.isCheckingStatus) return

        viewModelScope.launch {
            _uiState.update { it.copy(isCheckingStatus = true, errorMessage = null) }
            val result = luckGameRepository.checkStatus(target)
            result.onSuccess { status ->
                val profile = authRepository.currentUserProfile.value
                val mergedRemaining = profile?.remainingGameAttempts ?: status.remainingAttempts
                _uiState.update {
                    it.copy(
                        isCheckingStatus = false,
                        gameEnabled = status.gameEnabled,
                        revealThresholdPercent = status.revealThresholdPercent,
                        eligible = status.gameEnabled && mergedRemaining > 0,
                        profile = status.profile,
                        totalAttempts = maxOf(status.totalAttempts, mergedRemaining),
                        remainingAttempts = mergedRemaining,
                        serverMessage = status.message
                    )
                }
            }.onFailure { err ->
                _uiState.update {
                    it.copy(
                        isCheckingStatus = false,
                        errorMessage = err.message ?: "تعذر التحقق من المحاولات"
                    )
                }
            }
        }
    }

    fun dismissError() {
        _uiState.update { it.copy(errorMessage = null) }
    }

    companion object {

        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return LuckGameViewModel(
                        luckGameRepository = container.luckGameRepository,
                        mikrotikUsageRepository = container.mikrotikUsageRepository,
                        hotspotRepository = container.hotspotRepository,
                        adRepository = container.adRepository,
                        authRepository = container.authRepository
                    ) as T
                }
            }
        }
    }
}
