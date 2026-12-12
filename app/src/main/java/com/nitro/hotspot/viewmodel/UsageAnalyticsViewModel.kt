package com.nitro.hotspot.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.UsageComparisonMode
import com.nitro.hotspot.data.model.UsagePeriodFilter
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.data.repository.VoucherVaultRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.analytics.UsageAnalyticsUiState
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.UsageAnalyticsMath
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class UsageAnalyticsViewModel(
    private val mikrotikUsageRepository: MikrotikUsageRepository,
    private val voucherVaultRepository: VoucherVaultRepository,
    private val hotspotRepository: HotspotRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        UsageAnalyticsUiState(siteName = hotspotRepository.config.value.siteName)
    )
    val uiState: StateFlow<UsageAnalyticsUiState> = _uiState.asStateFlow()

    private var allRecords: List<DailyUsagePoint> = emptyList()

    init {
        mikrotikUsageRepository.startPolling()

        viewModelScope.launch {
            mikrotikUsageRepository.usageHistoryFlow.collect { rows ->
                allRecords = rows
                recomputePeriodStats()
            }
        }

        viewModelScope.launch {
            mikrotikUsageRepository.usedVouchersFlow.collect { vouchers ->
                _uiState.update { it.copy(usedVouchers = vouchers) }
            }
        }

        viewModelScope.launch {
            mikrotikUsageRepository.usedVoucherSessionsFlow.collect { sessions ->
                _uiState.update { it.copy(usedVoucherSessions = sessions) }
            }
        }

        viewModelScope.launch {
            mikrotikUsageRepository.liveRouterStatus.collect { status ->
                _uiState.update { state ->
                    state.copy(
                        liveStatus = status,
                        activeVoucherCode = status?.username?.takeIf { it.isNotBlank() }
                            ?: state.activeVoucherCode,
                        remainingBytes = status?.remainBytes ?: state.remainingBytes,
                        remainingTimeSeconds = status?.timeLeftSeconds ?: state.remainingTimeSeconds
                    )
                }
            }
        }

        viewModelScope.launch {
            mikrotikUsageRepository.routerReachable.collect { reachable ->
                _uiState.update { it.copy(routerReachable = reachable) }
            }
        }

        viewModelScope.launch {
            mikrotikUsageRepository.lastSyncMillis.collect { syncMs ->
                _uiState.update { it.copy(lastSyncMillis = syncMs) }
            }
        }
    }

    fun selectPeriod(period: UsagePeriodFilter) {
        _uiState.update { it.copy(selectedPeriod = period) }
        recomputePeriodStats()
    }

    fun selectComparisonMode(mode: UsageComparisonMode) {
        _uiState.update { it.copy(comparisonMode = mode) }
        recomputeComparison()
    }

    fun updateComparisonDays(dayA: String, dayB: String) {
        _uiState.update { it.copy(comparisonDayA = dayA, comparisonDayB = dayB) }
        recomputeComparison()
    }

    fun updateComparisonMonths(monthA: String, monthB: String) {
        _uiState.update { it.copy(comparisonMonthA = monthA, comparisonMonthB = monthB) }
        recomputeComparison()
    }

    fun updateComparisonCustomRanges(
        startA: String,
        endA: String,
        startB: String,
        endB: String
    ) {
        _uiState.update {
            it.copy(
                comparisonMode = UsageComparisonMode.CUSTOM,
                comparisonCustomStartA = startA,
                comparisonCustomEndA = endA,
                comparisonCustomStartB = startB,
                comparisonCustomEndB = endB
            )
        }
        recomputeComparison()
    }

    fun onVoucherSearchQueryChange(query: String) {
        _uiState.update { it.copy(voucherSearchQuery = query) }
    }

    fun toggleVoucherReveal(voucherId: String) {
        _uiState.update { state ->
            val next = state.revealedVoucherIds.toMutableSet()
            if (!next.add(voucherId)) next.remove(voucherId)
            state.copy(revealedVoucherIds = next)
        }
    }

    fun toggleVoucherExpand(voucherCode: String) {
        _uiState.update { state ->
            val next = if (state.expandedVoucherCode == voucherCode) null else voucherCode
            state.copy(expandedVoucherCode = next)
        }
    }

    fun refreshNow() {
        if (_uiState.value.isRefreshing) return
        viewModelScope.launch {
            _uiState.update { it.copy(isRefreshing = true, feedbackMessage = null) }
            val result = mikrotikUsageRepository.pollRouterStatusOnce()
            mikrotikUsageRepository.syncTodayToCloud()
            _uiState.update {
                it.copy(
                    isRefreshing = false,
                    feedbackMessage = if (result != null) {
                        "تم تحديث بيانات الراوتر والمزامنة محلياً وعبر الوسيط"
                    } else {
                        "تعذر الوصول إلى 10.0.0.1 — يتم عرض البيانات المحفوظة محلياً"
                    }
                )
            }
        }
    }

    fun saveActiveVoucherToVault() {
        val voucher = _uiState.value.activeVoucherCode.trim()
        if (voucher.isEmpty()) {
            _uiState.update { it.copy(feedbackMessage = "لا يوجد كرت نشط حالياً لحفظه") }
            return
        }
        viewModelScope.launch {
            val res = voucherVaultRepository.saveVoucher(
                rawCode = voucher,
                source = if (UsageAnalyticsMath.isWinGiftVoucher(voucher)) {
                    VaultVoucherSource.GIFT_WIN
                } else {
                    VaultVoucherSource.CONNECTED
                },
                status = VaultVoucherStatus.ACTIVE,
                remainBytes = _uiState.value.remainingBytes,
                timeLeft = UsageAnalyticsMath.formatCompactArabicDuration(_uiState.value.remainingTimeSeconds)
            )
            if (res.isSuccess) {
                _uiState.update { it.copy(feedbackMessage = "تم حفظ الكرت ($voucher) في الخزنة") }
                delay(2800)
                _uiState.update { it.copy(feedbackMessage = null) }
            }
        }
    }

    fun dismissFeedback() {
        _uiState.update { it.copy(feedbackMessage = null) }
    }

    private fun recomputePeriodStats() {
        val stateSnapshot = _uiState.value
        val period = stateSnapshot.selectedPeriod
        val filtered = UsageAnalyticsMath.filterRecordsByPeriod(allRecords, period)
        val totalBytes = filtered.sumOf { it.bytesUsed }
        val totalSeconds = filtered.sumOf { it.secondsUsed }
        val latest = filtered.lastOrNull() ?: allRecords.lastOrNull()
        val live = stateSnapshot.liveStatus
        val comparison = computeComparisonFromState(stateSnapshot)

        _uiState.update { state ->
            state.copy(
                periodRecords = filtered,
                consumedBytes = totalBytes,
                consumedSeconds = totalSeconds,
                remainingBytes = live?.remainBytes ?: (latest?.remainBytes ?: state.remainingBytes),
                remainingTimeSeconds = live?.timeLeftSeconds
                    ?: (latest?.timeLeftSeconds ?: state.remainingTimeSeconds),
                activeVoucherCode = live?.username?.ifBlank { latest?.voucherCode.orEmpty() }
                    ?: latest?.voucherCode.orEmpty(),
                comparisonResult = comparison
            )
        }
    }

    private fun recomputeComparison() {
        _uiState.update { state ->
            state.copy(comparisonResult = computeComparisonFromState(state))
        }
    }

    private fun computeComparisonFromState(state: UsageAnalyticsUiState) =
        HybridSyncMath.computeUnifiedUsageComparison(
            records = allRecords,
            mode = state.comparisonMode,
            dayA = state.comparisonDayA,
            dayB = state.comparisonDayB,
            monthA = state.comparisonMonthA,
            monthB = state.comparisonMonthB,
            customRangeA = state.comparisonCustomStartA to state.comparisonCustomEndA,
            customRangeB = state.comparisonCustomStartB to state.comparisonCustomEndB
        )

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return UsageAnalyticsViewModel(
                        mikrotikUsageRepository = container.mikrotikUsageRepository,
                        voucherVaultRepository = container.voucherVaultRepository,
                        hotspotRepository = container.hotspotRepository
                    ) as T
                }
            }
        }
    }
}
