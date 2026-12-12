package com.nitro.hotspot.ui.screens.analytics

import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.MikrotikApiStatus
import com.nitro.hotspot.data.model.UsageComparisonMode
import com.nitro.hotspot.data.model.UsageComparisonResult
import com.nitro.hotspot.data.model.UsagePeriodFilter
import com.nitro.hotspot.data.model.UsedVoucherRecord
import com.nitro.hotspot.data.model.UsedVoucherSessionRecord
import com.nitro.hotspot.utils.UsageAnalyticsMath

data class UsageAnalyticsUiState(
    val siteName: String = "NiTRO",
    val selectedPeriod: UsagePeriodFilter = UsagePeriodFilter.DAILY,
    val liveStatus: MikrotikApiStatus? = null,
    val routerReachable: Boolean = false,
    val isRefreshing: Boolean = false,
    val periodRecords: List<DailyUsagePoint> = emptyList(),
    val consumedBytes: Long = 0L,
    val consumedSeconds: Long = 0L,
    val remainingBytes: Long = 0L,
    val remainingTimeSeconds: Long = 0L,
    val activeVoucherCode: String = "",
    val lastSyncMillis: Long = 0L,
    val feedbackMessage: String? = null,

    // 4-Mode Comparison State
    val comparisonMode: UsageComparisonMode = UsageComparisonMode.DAY_VS_DAY,
    val comparisonDayA: String = UsageAnalyticsMath.formatDateYmd(),
    val comparisonDayB: String = UsageAnalyticsMath.dateYmdDaysAgo(1),
    val comparisonMonthA: String = UsageAnalyticsMath.formatDateYmd().take(7),
    val comparisonMonthB: String = UsageAnalyticsMath.dateYmdDaysAgo(30).take(7),
    val comparisonCustomStartA: String = UsageAnalyticsMath.dateYmdDaysAgo(6),
    val comparisonCustomEndA: String = UsageAnalyticsMath.formatDateYmd(),
    val comparisonCustomStartB: String = UsageAnalyticsMath.dateYmdDaysAgo(13),
    val comparisonCustomEndB: String = UsageAnalyticsMath.dateYmdDaysAgo(7),
    val comparisonResult: UsageComparisonResult = UsageComparisonResult(),

    // Integrated Used Vouchers Locker
    val usedVouchers: List<UsedVoucherRecord> = emptyList(),
    val usedVoucherSessions: List<UsedVoucherSessionRecord> = emptyList(),
    val voucherSearchQuery: String = "",
    val revealedVoucherIds: Set<String> = emptySet(),
    val expandedVoucherCode: String? = null
)
