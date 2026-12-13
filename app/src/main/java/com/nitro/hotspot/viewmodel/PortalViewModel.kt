package com.nitro.hotspot.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.model.HotspotScreenMode
import com.nitro.hotspot.data.model.InfoSheetKind
import com.nitro.hotspot.data.model.SimulatedSession
import com.nitro.hotspot.data.model.SpeedTestPhase
import com.nitro.hotspot.data.model.SpeedTestProgress
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.data.repository.AdminRepository
import com.nitro.hotspot.data.repository.AuthRepository
import com.nitro.hotspot.data.repository.HotspotLoginResult
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.LuckGameRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.data.repository.NetworkMonitorRepository
import com.nitro.hotspot.data.repository.SpeedTestRepository
import com.nitro.hotspot.data.repository.UsageSessionRepository
import com.nitro.hotspot.data.repository.VoucherVaultRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.portal.PortalPopupState
import com.nitro.hotspot.ui.screens.portal.PortalUiState
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.NormalizeInputOptions
import com.nitro.hotspot.utils.UsageAnalyticsMath
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

@OptIn(ExperimentalCoroutinesApi::class)
class PortalViewModel(
    private val hotspotRepository: HotspotRepository,
    private val speedTestRepository: SpeedTestRepository,
    private val networkMonitorRepository: NetworkMonitorRepository,
    private val mikrotikUsageRepository: MikrotikUsageRepository,
    private val voucherVaultRepository: VoucherVaultRepository,
    private val usageSessionRepository: UsageSessionRepository,
    private val luckGameRepository: LuckGameRepository,
    private val adminRepository: AdminRepository,
    private val authRepository: AuthRepository
) : ViewModel() {

    private var lastAttemptClaimedVoucher: String? = null

    private val _uiState = MutableStateFlow(
        PortalUiState(
            config = hotspotRepository.config.value,
            themeMode = hotspotRepository.themeMode.value,
            isOnline = networkMonitorRepository.isCurrentlyConnected(),
            selectedSpeedValue = HotspotLogic.getDefaultSpeedOption(
                hotspotRepository.config.value.speedOptions
            )?.value.orEmpty(),
            blockGoogleUpdates = hotspotRepository.dataSaverEnabled.value,
            savedCards = hotspotRepository.savedCards.value,
            blockRemainingMs = hotspotRepository.config.value.blockTimeMinutes * 60_000L
        )
    )
    val uiState: StateFlow<PortalUiState> = _uiState.asStateFlow()

    private var speedTestJob: Job? = null
    private var sessionTimersJob: Job? = null
    private var blockTimerJob: Job? = null

    init {
        viewModelScope.launch {
            hotspotRepository.config.collect { cfg ->
                _uiState.update { state ->
                    val visible = cfg.speedOptions.filter { it.visible }
                    val validSpeed = visible.any { it.value == state.selectedSpeedValue }
                    val resolvedSpeed = if (validSpeed) {
                        state.selectedSpeedValue
                    } else {
                        HotspotLogic.getDefaultSpeedOption(cfg.speedOptions)?.value.orEmpty()
                    }
                    state.copy(config = cfg, selectedSpeedValue = resolvedSpeed)
                }
            }
        }

        viewModelScope.launch {
            hotspotRepository.themeMode.collect { mode ->
                _uiState.update { it.copy(themeMode = mode) }
            }
        }

        viewModelScope.launch {
            hotspotRepository.savedCards.collect { cards ->
                _uiState.update { it.copy(savedCards = cards) }
            }
        }

        viewModelScope.launch {
            hotspotRepository.dataSaverEnabled.collect { enabled ->
                _uiState.update { state ->
                    state.copy(
                        blockGoogleUpdates = enabled,
                        session = state.session.copy(blockGoogleUpdates = enabled)
                    )
                }
            }
        }

        viewModelScope.launch {
            networkMonitorRepository.isOnlineFlow.collect { online ->
                _uiState.update { it.copy(isOnline = online) }
            }
        }

        // Public Weekly Winner Home Showcase (guests & subscribers; zero PII)
        viewModelScope.launch {
            adminRepository.observeWeeklyWinnerShowcase().collect { showcase ->
                _uiState.update { it.copy(weeklyWinnerShowcase = showcase) }
            }
        }

        // Private Weekly Winner Prize Delivery Notice (verified non-admin subscriber only)
        viewModelScope.launch {
            combine(
                authRepository.currentUserProfile,
                authRepository.isVerifiedAdmin
            ) { profile, isAdmin ->
                if (profile != null && !isAdmin && profile.uid.isNotBlank()) profile.uid else null
            }.flatMapLatest { uid ->
                if (uid == null) flowOf(emptyList()) else adminRepository.observeUserWeeklyWinnerDeliveries(uid)
            }.collect { deliveries ->
                _uiState.update { it.copy(userWeeklyDeliveries = deliveries) }
            }
        }
    }

    fun useWeeklyPrizeCode(code: String) {
        val clean = code.trim()
        if (clean.isEmpty()) return
        _uiState.update {
            it.copy(
                cardInput = clean,
                cardTouched = true,
                popup = PortalPopupState(
                    open = true,
                    message = "تم لصق كود الجائزة ($clean) في خانة الكرت — اضغط دخول للاتصال.",
                    isError = false
                )
            )
        }
    }

    fun acknowledgeWeeklyPrizeDelivery(deliveryId: String) {
        viewModelScope.launch {
            adminRepository.acknowledgeWeeklyWinnerDelivery(deliveryId)
        }
    }

    fun toggleTheme() {
        hotspotRepository.toggleThemeMode()
    }

    fun onCardInputChange(raw: String) {
        val normalized = HotspotLogic.normalizeCardInput(
            raw,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        )
        _uiState.update {
            it.copy(
                cardInput = normalized,
                cardTouched = normalized.isNotEmpty()
            )
        }
    }

    fun onSelectSavedCard(username: String) {
        _uiState.update {
            it.copy(
                cardInput = username,
                cardTouched = true
            )
        }
    }

    fun onRemoveSavedCard(username: String) {
        hotspotRepository.removeRecentVoucher(username)
    }

    fun onSelectSpeed(value: String) {
        _uiState.update { it.copy(selectedSpeedValue = value) }
    }

    fun onToggleDataSaver(enabled: Boolean) {
        hotspotRepository.setDataSaverEnabled(enabled)
    }

    fun onToggleSessionDataSaver() {
        val next = !_uiState.value.session.blockGoogleUpdates
        hotspotRepository.setDataSaverEnabled(next)
    }

    fun onToggleSlider() {
        _uiState.update { it.copy(sliderHidden = !it.sliderHidden) }
    }

    fun openSheet(kind: InfoSheetKind) {
        _uiState.update { it.copy(activeSheet = kind) }
    }

    fun closeSheet() {
        _uiState.update { it.copy(activeSheet = null) }
    }

    fun openQrDialog() {
        _uiState.update { it.copy(qrDialogOpen = true) }
    }

    fun closeQrDialog() {
        _uiState.update { it.copy(qrDialogOpen = false) }
    }

    fun dismissPopup() {
        _uiState.update { it.copy(popup = PortalPopupState(open = false)) }
    }

    fun onQrVoucherDetected(voucherCode: String) {
        val isWin = UsageAnalyticsMath.isWinGiftVoucher(voucherCode)
        if (isWin) {
            viewModelScope.launch {
                voucherVaultRepository.autoSaveIfWinVoucher(
                    rawText = voucherCode,
                    speedProfile = _uiState.value.selectedSpeedValue
                )
            }
        }
        _uiState.update {
            it.copy(
                cardInput = voucherCode,
                cardTouched = true,
                qrDialogOpen = false,
                popup = PortalPopupState(
                    open = true,
                    message = if (isWin) {
                        "تم مسح كرت الهدية ($voucherCode) وحفظه تلقائياً في الخزنة!"
                    } else {
                        "تم مسح الكرت ($voucherCode) بنجاح — اضغط على البصمة لتسجيل الدخول"
                    },
                    isError = false
                )
            )
        }
    }

    fun submitLogin(onErrorHaptic: () -> Unit, onSuccessHaptic: () -> Unit) {
        val snapshot = _uiState.value
        if (snapshot.isConnecting) return

        val validation = HotspotLogic.validateCardCode(snapshot.cardInput)
        if (!validation.valid) {
            onErrorHaptic()
            val nextFailures = snapshot.failedAttempts + 1
            val shouldBlock = snapshot.config.tryCount > 0 && nextFailures >= snapshot.config.tryCount
            _uiState.update {
                it.copy(
                    cardTouched = true,
                    shakeTrigger = it.shakeTrigger + 1,
                    failedAttempts = nextFailures,
                    screenMode = if (shouldBlock) HotspotScreenMode.BLOCKED else it.screenMode,
                    blockRemainingMs = if (shouldBlock) {
                        snapshot.config.blockTimeMinutes * 60_000L
                    } else {
                        it.blockRemainingMs
                    }
                )
            }
            if (shouldBlock) {
                startBlockCountdown()
            }
            return
        }

        val creds = HotspotLogic.buildUniformCardCredentials(snapshot.cardInput)
        _uiState.update { it.copy(isConnecting = true, cardTouched = true) }

        viewModelScope.launch {
            when (
                val result = hotspotRepository.authenticateVoucher(
                    credentials = creds,
                    selectedSpeedValue = snapshot.selectedSpeedValue,
                    loginEndpoint = snapshot.config.loginEndpoint
                )
            ) {
                is HotspotLoginResult.RouterRejected -> {
                    onErrorHaptic()
                    val nextFailures = _uiState.value.failedAttempts + 1
                    val shouldBlock = snapshot.config.tryCount > 0 &&
                        nextFailures >= snapshot.config.tryCount
                    _uiState.update {
                        it.copy(
                            isConnecting = false,
                            failedAttempts = nextFailures,
                            screenMode = if (shouldBlock) HotspotScreenMode.BLOCKED else it.screenMode,
                            blockRemainingMs = snapshot.config.blockTimeMinutes * 60_000L,
                            popup = PortalPopupState(
                                open = true,
                                message = result.arabicMessage,
                                isError = true
                            )
                        )
                    }
                    if (shouldBlock) startBlockCountdown()
                }

                is HotspotLoginResult.Success -> {
                    hotspotRepository.saveRecentVoucher(creds.username, creds.password)
                    if (result.isLiveRouterSession && UsageAnalyticsMath.isWinGiftVoucher(creds.username)) {
                        voucherVaultRepository.autoSaveIfWinVoucher(
                            rawText = creds.username,
                            speedProfile = _uiState.value.selectedSpeedValue
                        )
                    }

                    val isLiveRouter = result.isLiveRouterSession
                    val stats = HotspotLogic.calculateUsageStats(0L, 0L)

                    _uiState.update { state ->
                        state.copy(
                            isConnecting = false,
                            failedAttempts = 0,
                            screenMode = HotspotScreenMode.STATUS,
                            session = SimulatedSession(
                                loggedIn = true,
                                username = creds.username,
                                ip = if (isLiveRouter) "10.0.0.1" else "معاينة محلية",
                                speedValue = state.selectedSpeedValue,
                                blockGoogleUpdates = state.blockGoogleUpdates,
                                bytesIn = 0L,
                                bytesOut = 0L,
                                remainBytesTotal = 0L,
                                sessionTimeLeft = "",
                                uptime = "0h0m1s"
                            ),
                            balanceSeries = listOf(stats.percentage, stats.percentage)
                        )
                    }
                    if (isLiveRouter) {
                        val loginSessionId = "sess_${System.currentTimeMillis()}_${java.util.UUID.randomUUID().toString().take(8)}"
                        mikrotikUsageRepository.recordVerifiedHotspotLogin(
                            voucherCode = creds.username,
                            speedProfile = _uiState.value.selectedSpeedValue,
                            mac = "",
                            sessionId = loginSessionId
                        )
                        mikrotikUsageRepository.startPolling()
                        val voucherToClaim = creds.username
                        val profileToClaim = _uiState.value.selectedSpeedValue
                        lastAttemptClaimedVoucher = null
                        viewModelScope.launch {
                            val liveSnap = runCatching { mikrotikUsageRepository.pollRouterStatusOnce() }.getOrNull()
                            if (liveSnap != null && liveSnap.loggedIn) {
                                val totalBytes = liveSnap.bytesIn + liveSnap.bytesOut + liveSnap.remainBytes
                                val totalSeconds = liveSnap.uptimeSeconds + liveSnap.timeLeftSeconds
                                if (totalBytes > 0L || totalSeconds > 0L) {
                                    lastAttemptClaimedVoucher = voucherToClaim
                                    luckGameRepository.claimFirstLoginCardAttempts(
                                        voucher = voucherToClaim,
                                        totalCardBytes = totalBytes,
                                        speedProfile = profileToClaim,
                                        totalCardSeconds = totalSeconds
                                    )
                                }
                            }
                        }
                    }
                    usageSessionRepository.startSession(
                        voucherCode = creds.username,
                        speedProfile = _uiState.value.selectedSpeedValue
                    )
                    onSuccessHaptic()
                    startSessionTimers()
                }
            }
        }
    }

    fun logout() {
        speedTestJob?.cancel()
        speedTestJob = null
        sessionTimersJob?.cancel()
        sessionTimersJob = null
        val endpoint = _uiState.value.config.loginEndpoint

        _uiState.update {
            it.copy(
                screenMode = HotspotScreenMode.LOGIN,
                session = it.session.copy(loggedIn = false),
                speedTest = SpeedTestProgress()
            )
        }

        viewModelScope.launch {
            runCatching { usageSessionRepository.endActiveSession() }
            hotspotRepository.logoutSession(endpoint)
        }
    }

    fun startOrStopSpeedTest() {
        val currentPhase = _uiState.value.speedTest.phase
        val isRunning = currentPhase == SpeedTestPhase.PING ||
            currentPhase == SpeedTestPhase.DOWNLOAD ||
            currentPhase == SpeedTestPhase.UPLOAD

        if (isRunning) {
            speedTestJob?.cancel()
            speedTestJob = null
            _uiState.update {
                it.copy(
                    speedTest = it.speedTest.copy(
                        phase = SpeedTestPhase.IDLE,
                        progressPercent = 0
                    )
                )
            }
            return
        }

        speedTestJob?.cancel()
        speedTestJob = viewModelScope.launch {
            try {
                speedTestRepository.runRealSpeedTest().collect { progress ->
                    _uiState.update { it.copy(speedTest = progress) }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _uiState.update {
                    it.copy(
                        speedTest = it.speedTest.copy(
                            phase = SpeedTestPhase.ERROR,
                            errorMessage = "تعذر الاتصال بخادم القياس، حاول مجدداً"
                        )
                    )
                }
            }
        }
    }

    private fun startSessionTimers() {
        sessionTimersJob?.cancel()
        sessionTimersJob = viewModelScope.launch {
            var tickCounter = 0
            while (isActive) {
                delay(1000L)
                tickCounter++
                _uiState.update { state ->
                    if (state.screenMode != HotspotScreenMode.STATUS || !state.session.loggedIn) {
                        return@update state
                    }

                    val nextUptime = HotspotLogic.tickDurationString(state.session.uptime, 1)
                    val nextTimeLeft = if (state.session.sessionTimeLeft.isNotEmpty()) {
                        HotspotLogic.tickDurationString(state.session.sessionTimeLeft, -1)
                    } else {
                        ""
                    }

                    state.copy(
                        session = state.session.copy(
                            uptime = nextUptime,
                            sessionTimeLeft = nextTimeLeft
                        )
                    )
                }

                if (tickCounter % 6 == 0) {
                    val live = runCatching { mikrotikUsageRepository.pollRouterStatusOnce() }.getOrNull()
                    if (live != null && live.loggedIn) {
                        val stats = HotspotLogic.calculateUsageStats(
                            live.bytesIn + live.bytesOut,
                            live.remainBytes
                        )
                        if (live.username.isNotBlank() && live.username != lastAttemptClaimedVoucher) {
                            val totalCardBytes = live.bytesIn + live.bytesOut + live.remainBytes
                            val totalCardSeconds = live.uptimeSeconds + live.timeLeftSeconds
                            if (totalCardBytes > 0L || totalCardSeconds > 0L) {
                                lastAttemptClaimedVoucher = live.username
                                val profileVal = _uiState.value.selectedSpeedValue
                                viewModelScope.launch {
                                    luckGameRepository.claimFirstLoginCardAttempts(
                                        voucher = live.username,
                                        totalCardBytes = totalCardBytes,
                                        speedProfile = profileVal,
                                        totalCardSeconds = totalCardSeconds
                                    )
                                }
                            }
                        }
                        _uiState.update { s ->
                            s.copy(
                                session = s.session.copy(
                                    bytesIn = live.bytesIn,
                                    bytesOut = live.bytesOut,
                                    remainBytesTotal = live.remainBytes,
                                    uptime = live.uptimeRaw.ifBlank { s.session.uptime },
                                    sessionTimeLeft = live.timeLeftRaw.ifBlank { s.session.sessionTimeLeft }
                                ),
                                balanceSeries = (s.balanceSeries + stats.percentage).takeLast(10)
                            )
                        }
                    }
                }
            }
        }
    }

    private fun startBlockCountdown() {
        blockTimerJob?.cancel()
        blockTimerJob = viewModelScope.launch {
            while (isActive) {
                delay(1000L)
                val curr = _uiState.value
                if (curr.screenMode != HotspotScreenMode.BLOCKED) break
                val nextMs = curr.blockRemainingMs - 1000L
                if (nextMs <= 0L) {
                    _uiState.update {
                        it.copy(
                            failedAttempts = 0,
                            screenMode = HotspotScreenMode.LOGIN,
                            blockRemainingMs = it.config.blockTimeMinutes * 60_000L
                        )
                    }
                    break
                } else {
                    _uiState.update { it.copy(blockRemainingMs = nextMs) }
                }
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        speedTestJob?.cancel()
        sessionTimersJob?.cancel()
        blockTimerJob?.cancel()
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return PortalViewModel(
                        hotspotRepository = container.hotspotRepository,
                        speedTestRepository = container.speedTestRepository,
                        networkMonitorRepository = container.networkMonitorRepository,
                        mikrotikUsageRepository = container.mikrotikUsageRepository,
                        voucherVaultRepository = container.voucherVaultRepository,
                        usageSessionRepository = container.usageSessionRepository,
                        luckGameRepository = container.luckGameRepository,
                        adminRepository = container.adminRepository,
                        authRepository = container.authRepository
                    ) as T
                }
            }
        }
    }
}
