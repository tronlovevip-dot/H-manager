package com.nitro.hotspot.viewmodel

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.alerts.AppUsageMonitorService
import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.alerts.UsageAlertWorker
import com.nitro.hotspot.data.local.SmartAlertDao
import com.nitro.hotspot.data.local.SmartAlertSettingsEntity
import com.nitro.hotspot.data.model.AuthActionResult
import com.nitro.hotspot.data.model.AuthErrorField
import com.nitro.hotspot.data.repository.AuthRepository
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.HybridSyncRepository
import com.nitro.hotspot.data.repository.LuckGameRepository
import com.nitro.hotspot.data.repository.NetworkMonitorRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.auth.AuthUiState
import com.nitro.hotspot.utils.AppIntelligenceMath
import com.nitro.hotspot.utils.AuthValidator
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class AuthViewModel(
    private val appContext: Context,
    private val authRepository: AuthRepository,
    private val hotspotRepository: HotspotRepository,
    private val networkMonitorRepository: NetworkMonitorRepository,
    private val hybridSyncRepository: HybridSyncRepository,
    private val luckGameRepository: LuckGameRepository,
    private val smartAlertDao: SmartAlertDao
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        AuthUiState(
            siteName = hotspotRepository.config.value.siteName,
            networkBannerTitle = hotspotRepository.config.value.networkBannerTitle,
            liveBroadcastUrl = hotspotRepository.config.value.liveBroadcastUrl,
            themeMode = hotspotRepository.themeMode.value
        )
    )
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()

    private var cooldownJob: Job? = null
    private val onboardingPrefs by lazy {
        appContext.getSharedPreferences("nitro_onboarding_prefs", Context.MODE_PRIVATE)
    }

    init {
        viewModelScope.launch {
            authRepository.sessionState.collect { session ->
                _uiState.update { it.copy(sessionState = session) }
            }
        }
        viewModelScope.launch {
            authRepository.currentUserProfile.collect { profile ->
                _uiState.update { it.copy(currentUserProfile = profile) }
            }
        }
        viewModelScope.launch {
            authRepository.currentEmail.collect { email ->
                _uiState.update { it.copy(verifiedAccountEmail = email) }
            }
        }
        viewModelScope.launch {
            authRepository.adminDeletionNotice.collect { notice ->
                _uiState.update { it.copy(adminDeletionNotice = notice) }
            }
        }
        viewModelScope.launch {
            authRepository.isVerifiedAdmin.collect { isAdmin ->
                _uiState.update { it.copy(isVerifiedAdmin = isAdmin) }
            }
        }
        viewModelScope.launch {
            networkMonitorRepository.isOnlineFlow.collect { online ->
                _uiState.update { it.copy(isOnline = online) }
            }
        }
        viewModelScope.launch {
            hotspotRepository.themeMode.collect { mode ->
                _uiState.update { it.copy(themeMode = mode) }
            }
        }
        viewModelScope.launch {
            hotspotRepository.config.collect { cfg ->
                _uiState.update {
                    it.copy(
                        siteName = cfg.siteName,
                        networkBannerTitle = cfg.networkBannerTitle,
                        liveBroadcastUrl = cfg.liveBroadcastUrl
                    )
                }
            }
        }
        viewModelScope.launch {
            hybridSyncRepository.syncReport.collect { report ->
                _uiState.update { it.copy(syncReport = report) }
            }
        }
        viewModelScope.launch {
            smartAlertDao.observeSettings().collect { entity ->
                val cfg = if (entity == null) {
                    SmartAlertConfig()
                } else {
                    SmartAlertConfig(
                        enabled = entity.enabled,
                        thresholdMb = entity.thresholdMb,
                        windowMinutes = entity.windowMinutes,
                        sensitivity = entity.sensitivity,
                        quotaWarningPercent = entity.quotaWarningPercent,
                        timeAlertEnabled = entity.timeAlertEnabled,
                        timeWarningMinutes = entity.timeWarningMinutes,
                        soundAlertsEnabled = entity.soundAlertsEnabled,
                        cooldownMinutes = entity.cooldownMinutes,
                        foregroundMonitorEnabled = entity.foregroundMonitorEnabled,
                        excludedPackages = AppIntelligenceMath.parsePackageCsv(entity.excludedPackagesCsv),
                        monitoredPackages = AppIntelligenceMath.parsePackageCsv(entity.monitoredPackagesCsv)
                    )
                }
                _uiState.update { it.copy(smartAlertConfig = cfg) }
            }
        }
        viewModelScope.launch {
            @OptIn(ExperimentalCoroutinesApi::class)
            authRepository.currentUserProfile
                .map { it?.uid.orEmpty() }
                .distinctUntilChanged()
                .flatMapLatest { uid ->
                    if (uid.isBlank()) {
                        flowOf(emptyList())
                    } else {
                        launch { luckGameRepository.syncCustomerGiftsFromCloud(uid) }
                        luckGameRepository.observeCustomerGifts(uid)
                    }
                }
                .collect { gifts ->
                    _uiState.update {
                        it.copy(
                            customerGifts = gifts,
                            visibleGiftsCount = gifts.size
                        )
                    }
                }
        }
    }

    fun toggleTheme() {
        hotspotRepository.toggleThemeMode()
    }

    fun clearFeedback() {
        _uiState.update {
            it.copy(
                fullNameError = null,
                emailError = null,
                phoneError = null,
                passwordError = null,
                generalError = null,
                infoMessage = null
            )
        }
    }

    fun dismissAdminDeletionNotice() {
        authRepository.clearAdminDeletionNotice()
    }

    fun onLoginEmailChange(value: String) {
        _uiState.update {
            it.copy(loginEmail = value, emailError = null, generalError = null)
        }
    }

    fun onLoginPasswordChange(value: String) {
        _uiState.update {
            it.copy(loginPassword = value, passwordError = null, generalError = null)
        }
    }

    fun onRegisterFullNameChange(value: String) {
        _uiState.update {
            it.copy(registerFullName = value, fullNameError = null, generalError = null)
        }
    }

    fun onRegisterEmailChange(value: String) {
        _uiState.update {
            it.copy(registerEmail = value, emailError = null, generalError = null)
        }
    }

    fun onRegisterPhoneChange(value: String) {
        val asciiDigitsAndPlus = AuthValidator.toAsciiDigits(value)
            .filter { it.isDigit() || it == '+' || it == ' ' || it == '-' }
        _uiState.update {
            it.copy(registerPhone = asciiDigitsAndPlus, phoneError = null, generalError = null)
        }
    }

    fun onRegisterPasswordChange(value: String) {
        _uiState.update {
            it.copy(registerPassword = value, passwordError = null, generalError = null)
        }
    }

    fun onResetEmailChange(value: String) {
        _uiState.update {
            it.copy(resetEmail = value, emailError = null, generalError = null, infoMessage = null)
        }
    }

    fun submitLogin() {
        val snapshot = _uiState.value
        if (snapshot.isSubmitting) return

        val emailCheck = AuthValidator.validateEmail(snapshot.loginEmail)
        if (!emailCheck.valid) {
            _uiState.update { it.copy(emailError = emailCheck.error, generalError = null) }
            return
        }
        if (snapshot.loginPassword.isEmpty()) {
            _uiState.update { it.copy(passwordError = "يرجى إدخال كلمة المرور", generalError = null) }
            return
        }

        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isSubmitting = true,
                    emailError = null,
                    passwordError = null,
                    generalError = null,
                    infoMessage = null
                )
            }
            when (val result = authRepository.login(snapshot.loginEmail, snapshot.loginPassword)) {
                is AuthActionResult.Success -> {
                    _uiState.update { it.copy(isSubmitting = false, loginPassword = "") }
                }
                is AuthActionResult.Failure -> applyFailure(result)
            }
        }
    }

    fun submitRegister() {
        val snapshot = _uiState.value
        if (snapshot.isSubmitting) return

        val nameCheck = AuthValidator.validateFullName(snapshot.registerFullName)
        val emailCheck = AuthValidator.validateEmail(snapshot.registerEmail)
        val phoneCheck = AuthValidator.validateYemenMobile(snapshot.registerPhone)
        val passwordCheck = AuthValidator.validatePassword(snapshot.registerPassword)

        if (!nameCheck.valid || !emailCheck.valid || !phoneCheck.valid || !passwordCheck.valid) {
            _uiState.update {
                it.copy(
                    fullNameError = nameCheck.error,
                    emailError = emailCheck.error,
                    phoneError = phoneCheck.error,
                    passwordError = passwordCheck.error,
                    generalError = null
                )
            }
            return
        }

        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isSubmitting = true,
                    registerPhone = phoneCheck.normalized,
                    fullNameError = null,
                    emailError = null,
                    phoneError = null,
                    passwordError = null,
                    generalError = null,
                    infoMessage = null
                )
            }

            val result = authRepository.register(
                fullNameRaw = snapshot.registerFullName,
                emailRaw = snapshot.registerEmail,
                phoneRaw = snapshot.registerPhone,
                passwordRaw = snapshot.registerPassword
            )

            when (result) {
                is AuthActionResult.Success -> {
                    startResendCooldown(60)
                    val welcomeName = snapshot.registerFullName.trim()
                    val accountKey = snapshot.registerEmail.trim().lowercase()
                    val alreadySeen = onboardingPrefs.getBoolean("seen_$accountKey", false)
                    if (!alreadySeen) {
                        onboardingPrefs.edit().putBoolean("pending_$accountKey", true).apply()
                    }
                    _uiState.update {
                        it.copy(
                            isSubmitting = false,
                            registerPassword = "",
                            infoMessage = result.message,
                            shouldShowFirstTimeOnboarding = !alreadySeen,
                            firstTimeWelcomeName = welcomeName
                        )
                    }
                }
                is AuthActionResult.Failure -> applyFailure(result)
            }
        }
    }

    fun dismissFirstTimeOnboarding() {
        val snapshot = _uiState.value
        val accountKey = snapshot.currentUserProfile?.email
            ?.trim()
            ?.lowercase()
            ?.takeIf { it.isNotEmpty() }
            ?: snapshot.verifiedAccountEmail.trim().lowercase().takeIf { it.isNotEmpty() }
            ?: snapshot.registerEmail.trim().lowercase()
        if (accountKey.isNotEmpty()) {
            onboardingPrefs.edit()
                .putBoolean("seen_$accountKey", true)
                .remove("pending_$accountKey")
                .apply()
        }
        _uiState.update { it.copy(shouldShowFirstTimeOnboarding = false) }
    }

    fun checkEmailVerification() {
        if (_uiState.value.isSubmitting) return
        viewModelScope.launch {
            _uiState.update {
                it.copy(isSubmitting = true, generalError = null, infoMessage = null)
            }
            when (val result = authRepository.checkEmailVerification()) {
                is AuthActionResult.Success -> {
                    _uiState.update { it.copy(isSubmitting = false, infoMessage = result.message) }
                }
                is AuthActionResult.Failure -> applyFailure(result)
            }
        }
    }

    fun resendVerificationEmail() {
        val snapshot = _uiState.value
        if (snapshot.isSubmitting || snapshot.resendCooldownSeconds > 0) return

        viewModelScope.launch {
            _uiState.update {
                it.copy(isSubmitting = true, generalError = null, infoMessage = null)
            }
            when (val result = authRepository.resendVerificationEmail()) {
                is AuthActionResult.Success -> {
                    startResendCooldown(60)
                    _uiState.update { it.copy(isSubmitting = false, infoMessage = result.message) }
                }
                is AuthActionResult.Failure -> applyFailure(result)
            }
        }
    }

    fun submitForgotPassword() {
        val snapshot = _uiState.value
        if (snapshot.isSubmitting) return

        val emailCheck = AuthValidator.validateEmail(snapshot.resetEmail)
        if (!emailCheck.valid) {
            _uiState.update { it.copy(emailError = emailCheck.error, generalError = null) }
            return
        }

        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isSubmitting = true,
                    emailError = null,
                    generalError = null,
                    infoMessage = null
                )
            }
            when (val result = authRepository.sendPasswordResetEmail(snapshot.resetEmail)) {
                is AuthActionResult.Success -> {
                    _uiState.update {
                        it.copy(isSubmitting = false, infoMessage = result.message)
                    }
                }
                is AuthActionResult.Failure -> applyFailure(result)
            }
        }
    }

    fun updateProfileDetails(
        fullNameRaw: String,
        phoneRaw: String,
        avatarData: String,
        onResult: (Boolean, String) -> Unit = { _, _ -> }
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(isSubmitting = true, generalError = null, infoMessage = null) }
            when (val res = authRepository.updateUserProfileDetails(fullNameRaw, phoneRaw, avatarData)) {
                is AuthActionResult.Success -> {
                    val msg = res.message?.takeIf { it.isNotBlank() } ?: "تم حفظ بيانات الحساب بنجاح"
                    _uiState.update { it.copy(isSubmitting = false, infoMessage = msg) }
                    onResult(true, msg)
                }
                is AuthActionResult.Failure -> {
                    _uiState.update { it.copy(isSubmitting = false, generalError = res.message) }
                    onResult(false, res.message)
                }
            }
        }
    }

    fun changePassword(
        currentPassword: String,
        newPassword: String,
        onResult: (Boolean, String) -> Unit = { _, _ -> }
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(isSubmitting = true, generalError = null, infoMessage = null) }
            when (val res = authRepository.changePassword(currentPassword, newPassword)) {
                is AuthActionResult.Success -> {
                    val msg = res.message?.takeIf { it.isNotBlank() } ?: "تم تحديث كلمة المرور بنجاح"
                    _uiState.update { it.copy(isSubmitting = false, infoMessage = msg) }
                    onResult(true, msg)
                }
                is AuthActionResult.Failure -> {
                    _uiState.update { it.copy(isSubmitting = false, generalError = res.message) }
                    onResult(false, res.message)
                }
            }
        }
    }

    fun runManualSync() {
        if (_uiState.value.isManualSyncing) return
        viewModelScope.launch {
            _uiState.update { it.copy(isManualSyncing = true) }
            runCatching { hybridSyncRepository.runManualSync() }
            val uid = authRepository.currentUserProfile.value?.uid.orEmpty()
            if (uid.isNotBlank()) {
                runCatching { luckGameRepository.syncCustomerGiftsFromCloud(uid) }
            }
            _uiState.update { it.copy(isManualSyncing = false) }
        }
    }

    fun refreshCustomerGifts() {
        val uid = authRepository.currentUserProfile.value?.uid.orEmpty()
        if (uid.isBlank()) return
        viewModelScope.launch {
            runCatching { luckGameRepository.syncCustomerGiftsFromCloud(uid) }
        }
    }

    fun softDeleteCustomerGift(prizeDeliveryId: String) {
        val uid = authRepository.currentUserProfile.value?.uid.orEmpty()
        if (uid.isBlank()) return
        viewModelScope.launch {
            luckGameRepository.softDeleteCustomerGift(uid, prizeDeliveryId)
        }
    }

    fun saveSmartAlertConfig(config: SmartAlertConfig) {
        viewModelScope.launch {
            smartAlertDao.upsertSettings(
                SmartAlertSettingsEntity(
                    id = 1,
                    enabled = config.enabled,
                    thresholdMb = config.thresholdMb.coerceIn(10.0, 20000.0),
                    windowMinutes = config.windowMinutes.coerceIn(1, 120),
                    sensitivity = config.sensitivity,
                    quotaWarningPercent = config.quotaWarningPercent.coerceIn(5, 80),
                    timeAlertEnabled = config.timeAlertEnabled,
                    timeWarningMinutes = config.timeWarningMinutes.coerceIn(5, 180),
                    soundAlertsEnabled = config.soundAlertsEnabled,
                    cooldownMinutes = config.cooldownMinutes.coerceIn(1, 180),
                    foregroundMonitorEnabled = config.foregroundMonitorEnabled,
                    excludedPackagesCsv = AppIntelligenceMath.toPackageCsv(config.excludedPackages),
                    monitoredPackagesCsv = AppIntelligenceMath.toPackageCsv(config.monitoredPackages),
                    updatedAtMillis = System.currentTimeMillis()
                )
            )
            UsageAlertWorker.schedulePeriodic(appContext, enabled = config.enabled)
            if (config.enabled && config.foregroundMonitorEnabled) {
                AppUsageMonitorService.start(appContext, config.thresholdMb.toInt())
            } else {
                AppUsageMonitorService.stop(appContext)
            }
            if (config.enabled) {
                UsageAlertWorker.runImmediateOnce(appContext)
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            cooldownJob?.cancel()
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    resendCooldownSeconds = 0,
                    generalError = null,
                    infoMessage = null
                )
            }
            authRepository.signOut()
        }
    }

    private fun applyFailure(failure: AuthActionResult.Failure) {
        _uiState.update { state ->
            state.copy(
                isSubmitting = false,
                fullNameError = if (failure.field == AuthErrorField.FULL_NAME) failure.message else state.fullNameError,
                emailError = if (failure.field == AuthErrorField.EMAIL) failure.message else state.emailError,
                phoneError = if (failure.field == AuthErrorField.PHONE) failure.message else state.phoneError,
                passwordError = if (failure.field == AuthErrorField.PASSWORD) failure.message else state.passwordError,
                generalError = if (failure.field == AuthErrorField.GENERAL) failure.message else null
            )
        }
    }

    private fun startResendCooldown(seconds: Int) {
        cooldownJob?.cancel()
        cooldownJob = viewModelScope.launch {
            for (remaining in seconds downTo 0) {
                _uiState.update { it.copy(resendCooldownSeconds = remaining) }
                if (remaining > 0) delay(1_000L)
            }
        }
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AuthViewModel(
                        appContext = container.appContext,
                        authRepository = container.authRepository,
                        hotspotRepository = container.hotspotRepository,
                        networkMonitorRepository = container.networkMonitorRepository,
                        hybridSyncRepository = container.hybridSyncRepository,
                        luckGameRepository = container.luckGameRepository,
                        smartAlertDao = container.database.smartAlertDao()
                    ) as T
                }
            }
        }
    }
}
