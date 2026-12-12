package com.nitro.hotspot.viewmodel

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.alerts.AppUsageMonitorService
import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.alerts.SmartAlertEngine
import com.nitro.hotspot.alerts.SmartAlertTriggered
import com.nitro.hotspot.alerts.UsageAlertWorker
import com.nitro.hotspot.data.local.SmartAlertDao
import com.nitro.hotspot.data.local.SmartAlertSettingsEntity
import com.nitro.hotspot.data.model.AppNetworkFilter
import com.nitro.hotspot.data.model.AppSortMode
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.data.model.AppWifiUsageItem
import com.nitro.hotspot.data.model.CustomDateRange
import com.nitro.hotspot.data.model.SmartAlertSeverity
import com.nitro.hotspot.data.model.UsageSessionSummary
import com.nitro.hotspot.data.repository.AppDataUsageRepository
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.data.repository.UsageSessionRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.appusage.AppDataUsageUiState
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.AppIntelligenceMath
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class AppDataUsageViewModel(
    private val appContext: Context,
    private val appDataUsageRepository: AppDataUsageRepository,
    private val hotspotRepository: HotspotRepository,
    private val usageSessionRepository: UsageSessionRepository,
    private val smartAlertDao: SmartAlertDao,
    private val mikrotikUsageRepository: MikrotikUsageRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        AppDataUsageUiState(
            siteName = hotspotRepository.config.value.siteName,
            hasPermission = appDataUsageRepository.hasUsageAccess(),
            hasNotificationPermission = AndroidSystemBridge.hasPostNotificationsPermission(appContext)
        )
    )
    val uiState: StateFlow<AppDataUsageUiState> = _uiState.asStateFlow()

    init {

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
                _uiState.update { it.copy(alertConfig = cfg) }
                recomputeOverallSeverity()
            }
        }

        viewModelScope.launch {
            smartAlertDao.observeHistory().collect { history ->
                _uiState.update { it.copy(alertHistory = history) }
                recomputeOverallSeverity()
            }
        }

        viewModelScope.launch {
            usageSessionRepository.observeRecentSessions().collect { sessions ->
                _uiState.update { it.copy(sessions = sessions) }
            }
        }

        refreshUsage()
    }

    private fun recomputeOverallSeverity() {
        val state = _uiState.value
        val now = System.currentTimeMillis()
        val recentThreshold = now - 30L * 60_000L
        val recent = state.alertHistory
            .filter { it.createdAtMillis >= recentThreshold }
            .map { e ->
                val sev = runCatching { SmartAlertSeverity.valueOf(e.severity) }
                    .getOrDefault(SmartAlertSeverity.HIGH)
                SmartAlertTriggered(
                    packageName = e.packageName,
                    appName = e.appName,
                    severity = sev,
                    title = e.title,
                    message = e.message,
                    deltaMb = e.deltaMb,
                    rateMbPerMin = e.rateMbPerMin,
                    createdAtMillis = e.createdAtMillis
                )
            }
        val live = mikrotikUsageRepository.liveRouterStatus.value
        val remainPct = if (live != null && live.loggedIn && (live.remainBytes + live.totalSessionBytes) > 0L) {
            ((live.remainBytes.toDouble() / (live.remainBytes + live.totalSessionBytes).toDouble()) * 100.0).toInt()
        } else {
            null
        }
        val severity = SmartAlertEngine.computeOverallSeverity(
            recentAlerts = recent,
            remainingQuotaPercent = remainPct,
            quotaWarningPercent = state.alertConfig.quotaWarningPercent
        )
        _uiState.update { it.copy(overallSeverity = severity) }
    }

    fun onPeriodSelected(period: AppUsagePeriod) {
        if (_uiState.value.selectedPeriod == period && period != AppUsagePeriod.CUSTOM) return
        _uiState.update { it.copy(selectedPeriod = period) }
        refreshUsage()
    }

    fun onCustomRangeSelected(startMillis: Long, endMillis: Long) {
        _uiState.update {
            it.copy(
                selectedPeriod = AppUsagePeriod.CUSTOM,
                customRange = CustomDateRange(startMillis = startMillis, endMillis = endMillis)
            )
        }
        refreshUsage()
    }

    fun onFilterSelected(filter: AppNetworkFilter) {
        _uiState.update { it.copy(selectedFilter = filter) }
    }

    fun onSortSelected(sortMode: AppSortMode) {
        _uiState.update { it.copy(selectedSort = sortMode) }
    }

    fun onSearchQueryChange(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
    }

    fun toggleSessionsTab(showSessions: Boolean) {
        _uiState.update { it.copy(showSessionsTab = showSessions, selectedSession = null) }
        if (showSessions) {
            viewModelScope.launch {
                val enriched = usageSessionRepository.getRecentSessionsWithTopApp()
                _uiState.update { it.copy(sessions = enriched) }
            }
        }
    }

    fun openSessionDetails(session: UsageSessionSummary) {
        viewModelScope.launch {
            val snaps = usageSessionRepository.getSnapshotsForSession(session.id)
            _uiState.update {
                it.copy(selectedSession = session, selectedSessionSnapshots = snaps)
            }
        }
    }

    fun closeSessionDetails() {
        _uiState.update { it.copy(selectedSession = null, selectedSessionSnapshots = emptyList()) }
    }

    fun toggleAlertsPanel() {
        _uiState.update { it.copy(showAlertsPanel = !it.showAlertsPanel) }
    }

    fun saveAlertSettings(config: SmartAlertConfig) {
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

    fun togglePackageExcludedFromAlerts(packageName: String) {
        val cfg = _uiState.value.alertConfig
        val nextExcluded = cfg.excludedPackages.toMutableSet()
        if (!nextExcluded.add(packageName)) {
            nextExcluded.remove(packageName)
        }
        saveAlertSettings(cfg.copy(excludedPackages = nextExcluded))
    }

    fun clearAlertHistory() {
        viewModelScope.launch {
            smartAlertDao.clearHistory()
        }
    }

    fun openAppDetails(item: AppWifiUsageItem) {
        _uiState.update { it.copy(selectedAppForDetails = item) }
    }

    fun closeAppDetails() {
        _uiState.update { it.copy(selectedAppForDetails = null) }
    }

    fun selectPackageByDeepLink(packageName: String) {
        val found = _uiState.value.apps.firstOrNull { it.packageName == packageName }
        if (found != null) {
            _uiState.update { it.copy(selectedAppForDetails = found) }
        }
    }

    fun refreshNotificationPermission() {
        val granted = AndroidSystemBridge.hasPostNotificationsPermission(appContext)
        _uiState.update { it.copy(hasNotificationPermission = granted) }
    }

    fun refreshUsage() {
        viewModelScope.launch {
            refreshNotificationPermission()
            val granted = appDataUsageRepository.hasUsageAccess()
            if (!granted) {
                _uiState.update {
                    it.copy(
                        hasPermission = false,
                        isLoading = false,
                        apps = emptyList(),
                        totalWifiBytes = 0L,
                        totalMobileBytes = 0L,
                        totalRxBytes = 0L,
                        totalTxBytes = 0L,
                        totalBytes = 0L
                    )
                }
                return@launch
            }

            _uiState.update { it.copy(hasPermission = true, isLoading = true, errorMessage = null) }
            val result = appDataUsageRepository.loadWifiUsageByApp(
                period = _uiState.value.selectedPeriod,
                customRange = _uiState.value.customRange
            )
            _uiState.update { state ->
                val updatedSelected = state.selectedAppForDetails?.let { sel ->
                    result.items.firstOrNull { it.packageName == sel.packageName } ?: sel
                }
                state.copy(
                    hasPermission = result.permissionGranted,
                    isLoading = false,
                    apps = result.items,
                    totalWifiBytes = result.totalWifiBytes,
                    totalMobileBytes = result.totalMobileBytes,
                    totalRxBytes = result.totalRxBytes,
                    totalTxBytes = result.totalTxBytes,
                    totalBytes = result.totalBytes,
                    lastUpdatedMillis = result.lastUpdatedMillis,
                    isSystemEstimate = result.isSystemEstimate,
                    estimateNotice = result.estimateNotice,
                    errorMessage = result.errorMessage,
                    selectedAppForDetails = updatedSelected
                )
            }
            recomputeOverallSeverity()
        }
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AppDataUsageViewModel(
                        appContext = container.appContext,
                        appDataUsageRepository = container.appDataUsageRepository,
                        hotspotRepository = container.hotspotRepository,
                        usageSessionRepository = container.usageSessionRepository,
                        smartAlertDao = container.database.smartAlertDao(),
                        mikrotikUsageRepository = container.mikrotikUsageRepository
                    ) as T
                }
            }
        }
    }
}
