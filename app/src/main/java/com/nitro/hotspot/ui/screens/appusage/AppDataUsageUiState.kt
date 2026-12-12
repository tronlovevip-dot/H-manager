package com.nitro.hotspot.ui.screens.appusage

import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.data.local.SmartAlertHistoryEntity
import com.nitro.hotspot.data.local.UsageSessionAppSnapshotEntity
import com.nitro.hotspot.data.model.AppNetworkFilter
import com.nitro.hotspot.data.model.AppSortMode
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.data.model.AppWifiUsageItem
import com.nitro.hotspot.data.model.CustomDateRange
import com.nitro.hotspot.data.model.SmartAlertSeverity
import com.nitro.hotspot.data.model.UsageSessionSummary

data class AppDataUsageUiState(
    val siteName: String = "NiTRO",
    val selectedPeriod: AppUsagePeriod = AppUsagePeriod.TODAY,
    val customRange: CustomDateRange? = null,
    val selectedFilter: AppNetworkFilter = AppNetworkFilter.ALL,
    val selectedSort: AppSortMode = AppSortMode.TOTAL_DESC,
    val searchQuery: String = "",
    val hasPermission: Boolean = false,
    val hasNotificationPermission: Boolean = true,
    val isLoading: Boolean = true,
    val apps: List<AppWifiUsageItem> = emptyList(),
    val totalWifiBytes: Long = 0L,
    val totalMobileBytes: Long = 0L,
    val totalRxBytes: Long = 0L,
    val totalTxBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val lastUpdatedMillis: Long = 0L,
    val isSystemEstimate: Boolean = true,
    val estimateNotice: String = "",
    val errorMessage: String? = null,

    // Sessions Tab
    val showSessionsTab: Boolean = false,
    val sessions: List<UsageSessionSummary> = emptyList(),
    val selectedSession: UsageSessionSummary? = null,
    val selectedSessionSnapshots: List<UsageSessionAppSnapshotEntity> = emptyList(),

    // Smart Alerts
    val showAlertsPanel: Boolean = false,
    val alertConfig: SmartAlertConfig = SmartAlertConfig(),
    val alertHistory: List<SmartAlertHistoryEntity> = emptyList(),
    val overallSeverity: SmartAlertSeverity = SmartAlertSeverity.NORMAL,

    // App Details
    val selectedAppForDetails: AppWifiUsageItem? = null
)
