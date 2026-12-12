package com.nitro.hotspot.viewmodel

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.local.CustomerTombstoneEntity
import com.nitro.hotspot.data.local.DbOperationLogEntity
import com.nitro.hotspot.data.local.DbSizeHistoryEntity
import com.nitro.hotspot.data.model.AdAnalyticsPeriod
import com.nitro.hotspot.data.model.AdAnalyticsSummary
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdDailyStatRecord
import com.nitro.hotspot.data.model.AdRequirementMode
import com.nitro.hotspot.data.model.AdType
import com.nitro.hotspot.data.model.AdminChatThread
import com.nitro.hotspot.data.model.AdminCustomerFilter
import com.nitro.hotspot.data.model.AdminGameWinnerRecord
import com.nitro.hotspot.data.model.AdminWinnersSubTab
import com.nitro.hotspot.data.model.WheelWinnerDeliveryFilter
import com.nitro.hotspot.data.model.ChatMessage
import com.nitro.hotspot.data.model.ClientSyncReport
import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.DbSizeSummary
import com.nitro.hotspot.data.model.LegacyMigrationCounts
import com.nitro.hotspot.data.model.LegacyMigrationSummary
import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.MultiUseVoucherGroup
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.data.model.RelayMonitorSummary
import com.nitro.hotspot.data.model.UserProfile
import com.nitro.hotspot.data.repository.AdRepository
import com.nitro.hotspot.data.repository.AdminRepository
import com.nitro.hotspot.data.repository.AuthRepository
import com.nitro.hotspot.data.repository.DatabaseControlRepository
import com.nitro.hotspot.data.repository.DefaultHotspotConfig
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.HybridSyncRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.utils.AdSystemMath
import com.nitro.hotspot.utils.AdminControlHubMath
import com.nitro.hotspot.utils.AdminScreenNotification
import com.nitro.hotspot.utils.AdminSectionActivityBaseline
import com.nitro.hotspot.utils.AdminNotificationLogEntry
import com.nitro.hotspot.utils.AdminSectionAlertsMath
import com.nitro.hotspot.utils.AdminSectionSnapshotInput
import com.nitro.hotspot.utils.DropdownContentMath
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.PortalDropdownContentConfig
import com.nitro.hotspot.utils.TogglePinnedResultAction
import com.nitro.hotspot.utils.WeeklyPrizeCodeRecord
import com.nitro.hotspot.utils.WeeklyPrizeCodeStatus
import com.nitro.hotspot.utils.WeeklyTopConsumerArchiveRecord
import com.nitro.hotspot.utils.WeeklyWinnerDeliveryRecord
import com.nitro.hotspot.utils.WeeklyWinnerRewardConfig
import com.nitro.hotspot.utils.WeeklyWinnerRewardsMath
import com.nitro.hotspot.utils.WeeklyWinnerShowcaseConfig
import com.nitro.hotspot.utils.WheelControlMath
import com.nitro.hotspot.utils.WheelGovernanceConfig
import java.util.ArrayDeque
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AdminDashboardTab(val label: String) {
    NOTIFICATIONS("التنبيهات"),
    USERS("العملاء"),
    WINNERS("الفائزون"),
    PRIZES("الجوائز"),
    INBOX("الدعم"),
    ADS("التحكم بالإعلانات"),
    WHEEL_CONTROL("إعدادات بطائق نيترو"),
    DROPDOWN_CONTENT("القائمة المنسدلة"),
    DATABASE("القاعدة"),
    TOP_CONSUMERS("أفضل العملاء والفائز الأسبوعي")
}

data class AdminDashboardUiState(
    val isVerifiedAdmin: Boolean = false,
    val isControlHubVisible: Boolean = true,
    val selectedTab: AdminDashboardTab = AdminDashboardTab.USERS,
    val customerFilter: AdminCustomerFilter = AdminCustomerFilter.ALL,
    val searchQuery: String = "",
    val users: List<UserProfile> = emptyList(),
    val localCustomers: List<LocalCustomerRecord> = emptyList(),
    val customerVoucherUsages: List<CustomerVoucherUsageRecord> = emptyList(),
    val multiUseGroups: List<MultiUseVoucherGroup> = emptyList(),
    val tombstones: List<CustomerTombstoneEntity> = emptyList(),
    val chatThreads: List<AdminChatThread> = emptyList(),
    val selectedThread: AdminChatThread? = null,
    val selectedThreadMessages: List<ChatMessage> = emptyList(),
    val replyInput: String = "",
    val winnersSubTab: AdminWinnersSubTab = AdminWinnersSubTab.LIST,
    val winnerSearchQuery: String = "",
    val winnerFromDateYmd: String = "",
    val winnerToDateYmd: String = "",
    val winnerStatusFilter: WheelWinnerDeliveryFilter = WheelWinnerDeliveryFilter.ALL,
    val winners: List<AdminGameWinnerRecord> = emptyList(),
    val prizeVouchers: List<PrizeVoucherRecord> = emptyList(),
    val isSending: Boolean = false,
    val isBusy: Boolean = false,
    val feedbackMessage: String? = null,

    // Sync & Offline Transfer
    val syncReport: ClientSyncReport = ClientSyncReport(),
    val offlineBundleJson: String? = null,

    // NITRO DATABASE CONTROL
    val dbSizeSummary: DbSizeSummary = DbSizeSummary(),
    val dbOpsLogs: List<DbOperationLogEntity> = emptyList(),
    val dbSizeHistory: List<DbSizeHistoryEntity> = emptyList(),
    val relaySummary: RelayMonitorSummary = RelayMonitorSummary(),
    val exportedNitroBak: String? = null,
    val legacyInspection: LegacyMigrationCounts? = null,
    val legacyMigrationSummary: LegacyMigrationSummary? = null,

    // Ads & Rewards Management
    val ads: List<AdCampaign> = emptyList(),
    val adStats: List<AdDailyStatRecord> = emptyList(),
    val adAnalyticsPeriod: AdAnalyticsPeriod = AdAnalyticsPeriod.TODAY,
    val adAnalyticsSummary: AdAnalyticsSummary = AdAnalyticsSummary(),
    val adUploadProgress: Int? = null,

    // Wheel Odds & Card Tiers Governance
    val wheelGovernance: WheelGovernanceConfig = WheelControlMath.createDefaultWheelGovernanceConfig(
        packages = DefaultHotspotConfig.config.packages
    ),

    // Live Dropdown Menu Portal Content Config
    val portalConfig: HotspotConfig = DefaultHotspotConfig.config,

    // Control Hub Favorites & Live Incoming Section Counters/Notifications
    val pinnedTabs: List<AdminDashboardTab> = emptyList(),
    val sectionUnseenCounts: Map<AdminDashboardTab, Int> = AdminSectionAlertsMath.emptyUnseenCounts(),
    val notificationLog: List<AdminNotificationLogEntry> = emptyList(),
    val activeScreenNotification: AdminScreenNotification? = null,

    // Weekly Top 10 Consumers & Automatic Weekly Winner Archive
    val weeklyTopConsumerArchives: List<WeeklyTopConsumerArchiveRecord> = emptyList(),
    val topConsumersLastUpdatedAtMillis: Long = System.currentTimeMillis(),
    val weeklyWinnerShowcase: WeeklyWinnerShowcaseConfig = WeeklyWinnerRewardsMath.defaultShowcase(),
    val weeklyRewardConfig: WeeklyWinnerRewardConfig = WeeklyWinnerRewardsMath.defaultRewardConfig(),
    val weeklyPrizeCodes: List<WeeklyPrizeCodeRecord> = emptyList(),
    val weeklyDeliveries: List<WeeklyWinnerDeliveryRecord> = emptyList()
)

class AdminViewModel(
    private val adminRepository: AdminRepository,
    private val authRepository: AuthRepository,
    private val hybridSyncRepository: HybridSyncRepository,
    private val databaseControlRepository: DatabaseControlRepository,
    private val mikrotikUsageRepository: MikrotikUsageRepository,
    private val adRepository: AdRepository,
    private val hotspotRepository: HotspotRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        AdminDashboardUiState(
            isVerifiedAdmin = authRepository.isVerifiedAdmin.value,
            portalConfig = hotspotRepository.config.value
        )
    )
    val uiState: StateFlow<AdminDashboardUiState> = _uiState.asStateFlow()

    private var dataListenersJob: Job? = null
    private var threadMessagesJob: Job? = null
    private var activityBaseline: AdminSectionActivityBaseline? = null
    private var bootstrapSilentUntilMillis: Long = 0L
    private var lastPortalDropdownJson: String =
        DropdownContentMath.serializeContentJson(
            DropdownContentMath.extractFromConfig(hotspotRepository.config.value)
        )
    private var dropdownChangedAtMillis: Long = 0L
    private val notificationQueue = ArrayDeque<AdminScreenNotification>()

    init {
        viewModelScope.launch {
            authRepository.isVerifiedAdmin.collect { isAdmin ->
                _uiState.update { it.copy(isVerifiedAdmin = isAdmin) }
                if (isAdmin) {
                    val uid = adminRepository.currentVerifiedAdminUid().orEmpty()
                    bootstrapSilentUntilMillis = System.currentTimeMillis() + 1800L
                    activityBaseline = null
                    notificationQueue.clear()
                    _uiState.update {
                        it.copy(
                            pinnedTabs = adminRepository.loadLocalPinnedAdminTabs(uid),
                            sectionUnseenCounts = adminRepository.loadLocalSectionUnseenCounts(uid),
                            notificationLog = adminRepository.loadLocalNotificationLog(uid),
                            activeScreenNotification = null
                        )
                    }
                    startAdminListeners()
                    refreshDatabaseMetrics()
                } else {
                    stopAdminListeners()
                    activityBaseline = null
                    notificationQueue.clear()
                    _uiState.update {
                        it.copy(
                            users = emptyList(),
                            localCustomers = emptyList(),
                            customerVoucherUsages = emptyList(),
                            multiUseGroups = emptyList(),
                            tombstones = emptyList(),
                            chatThreads = emptyList(),
                            selectedThread = null,
                            selectedThreadMessages = emptyList(),
                            winners = emptyList(),
                            prizeVouchers = emptyList(),
                            offlineBundleJson = null,
                            exportedNitroBak = null,
                            ads = emptyList(),
                            adStats = emptyList(),
                            adAnalyticsSummary = AdAnalyticsSummary(),
                            adUploadProgress = null,
                            pinnedTabs = emptyList(),
                            sectionUnseenCounts = AdminSectionAlertsMath.emptyUnseenCounts(),
                            notificationLog = emptyList(),
                            activeScreenNotification = null,
                            weeklyTopConsumerArchives = emptyList()
                        )
                    }
                }
            }
        }
    }

    private fun evaluateSectionActivity() {
        val state = _uiState.value
        if (!state.isVerifiedAdmin) return
        val uid = adminRepository.currentVerifiedAdminUid().orEmpty()
        val now = System.currentTimeMillis()
        val isSectionOpen = !state.isControlHubVisible
        val activeTab = if (isSectionOpen) state.selectedTab else null
        val withinBootstrap = now < bootstrapSilentUntilMillis

        val diff = AdminSectionAlertsMath.diffActivity(
            prevBaseline = if (withinBootstrap) null else activityBaseline,
            prevUnseenCounts = state.sectionUnseenCounts,
            input = AdminSectionSnapshotInput(
                customers = state.localCustomers,
                winners = state.winners,
                prizes = state.prizeVouchers,
                threads = state.chatThreads,
                ads = state.ads,
                wheelUpdatedAtMillis = state.wheelGovernance.updatedAtMillis,
                dropdownUpdatedAtMillis = dropdownChangedAtMillis,
                dbOpsLogs = state.dbOpsLogs,
                pendingSyncCount = state.relaySummary.pendingCount,
                archivedWeekIds = state.weeklyTopConsumerArchives.map { it.weekId }
            ),
            activeTab = activeTab,
            isAdminSectionOpen = isSectionOpen,
            nowMillis = now
        )
        activityBaseline = diff.nextBaseline
        adminRepository.persistLocalSectionUnseenCounts(uid, diff.nextUnseenCounts)

        val updatedLog = if (diff.notifications.isNotEmpty()) {
            val merged = AdminSectionAlertsMath.appendLogEntries(state.notificationLog, diff.notifications)
            adminRepository.persistLocalNotificationLog(uid, merged)
            notificationQueue.addAll(diff.notifications)
            merged
        } else {
            state.notificationLog
        }
        val nextActive = state.activeScreenNotification ?: if (notificationQueue.isNotEmpty()) {
            notificationQueue.removeFirst()
        } else {
            null
        }
        _uiState.update {
            it.copy(
                sectionUnseenCounts = diff.nextUnseenCounts,
                notificationLog = updatedLog,
                activeScreenNotification = nextActive
            )
        }
    }

    private fun startAdminListeners() {
        dataListenersJob?.cancel()
        dataListenersJob = viewModelScope.launch {
            launch {
                adminRepository.observePinnedAdminTabs().collect { tabs ->
                    _uiState.update { it.copy(pinnedTabs = tabs) }
                }
            }
            launch {
                adminRepository.observeAllUsers().collect { users ->
                    _uiState.update { it.copy(users = users) }
                }
            }
            launch {
                adminRepository.observeLocalCustomers().collect { rows ->
                    _uiState.update { state ->
                        state.copy(
                            localCustomers = rows,
                            multiUseGroups = HybridSyncMath.computeMultiUseVouchers(
                                customers = rows,
                                customerVouchers = state.customerVoucherUsages,
                                searchQuery = state.searchQuery
                            )
                        )
                    }
                    evaluateSectionActivity()
                }
            }
            launch {
                adminRepository.observeCustomerVoucherUsages().collect { usages ->
                    _uiState.update { state ->
                        state.copy(
                            customerVoucherUsages = usages,
                            topConsumersLastUpdatedAtMillis = System.currentTimeMillis(),
                            multiUseGroups = HybridSyncMath.computeMultiUseVouchers(
                                customers = state.localCustomers,
                                customerVouchers = usages,
                                searchQuery = state.searchQuery
                            )
                        )
                    }
                    runWeeklyAutoFinalizeIfNeeded()
                }
            }
            launch {
                adminRepository.observeWeeklyTopConsumerArchives().collect { archives ->
                    _uiState.update {
                        it.copy(
                            weeklyTopConsumerArchives = archives,
                            topConsumersLastUpdatedAtMillis = System.currentTimeMillis()
                        )
                    }
                    evaluateSectionActivity()
                    tryAutoDeliverLatestWeeklyPrize()
                }
            }
            launch {
                adminRepository.observeWeeklyWinnerShowcase().collect { showcase ->
                    _uiState.update { it.copy(weeklyWinnerShowcase = showcase) }
                }
            }
            launch {
                adminRepository.observeWeeklyWinnerRewardConfig().collect { cfg ->
                    _uiState.update { it.copy(weeklyRewardConfig = cfg) }
                    tryAutoDeliverLatestWeeklyPrize()
                }
            }
            launch {
                adminRepository.observeWeeklyPrizeCodes().collect { codes ->
                    _uiState.update { it.copy(weeklyPrizeCodes = codes) }
                    tryAutoDeliverLatestWeeklyPrize()
                }
            }
            launch {
                adminRepository.observeAdminWeeklyWinnerDeliveries().collect { deliveries ->
                    _uiState.update { it.copy(weeklyDeliveries = deliveries) }
                }
            }
            launch {
                adminRepository.observeTombstones().collect { rows ->
                    _uiState.update { it.copy(tombstones = rows) }
                }
            }
            launch {
                adminRepository.observeChatThreads().collect { threads ->
                    _uiState.update { it.copy(chatThreads = threads) }
                    evaluateSectionActivity()
                }
            }
            launch {
                adminRepository.observeGameWinners().collect { winners ->
                    _uiState.update { it.copy(winners = winners) }
                    evaluateSectionActivity()
                }
            }
            launch {
                adminRepository.observePrizeVouchers().collect { prizes ->
                    _uiState.update { it.copy(prizeVouchers = prizes) }
                    evaluateSectionActivity()
                }
            }
            launch {
                hybridSyncRepository.syncReport.collect { report ->
                    _uiState.update { it.copy(syncReport = report) }
                }
            }
            launch {
                databaseControlRepository.opsLogsFlow.collect { logs ->
                    _uiState.update { it.copy(dbOpsLogs = logs) }
                    evaluateSectionActivity()
                }
            }
            launch {
                databaseControlRepository.sizeHistoryFlow.collect { hist ->
                    _uiState.update { it.copy(dbSizeHistory = hist) }
                }
            }
            launch {
                adRepository.observeAdminAds().collect { adsList ->
                    _uiState.update { state ->
                        state.copy(
                            ads = adsList,
                            adAnalyticsSummary = AdSystemMath.aggregateAnalytics(
                                ads = adsList,
                                stats = state.adStats,
                                period = state.adAnalyticsPeriod
                            )
                        )
                    }
                    evaluateSectionActivity()
                }
            }
            launch {
                hotspotRepository.config.collect { portalCfg ->
                    val serialized = DropdownContentMath.serializeContentJson(
                        DropdownContentMath.extractFromConfig(portalCfg)
                    )
                    if (serialized != lastPortalDropdownJson) {
                        lastPortalDropdownJson = serialized
                        dropdownChangedAtMillis = System.currentTimeMillis()
                    }
                    _uiState.update { it.copy(portalConfig = portalCfg) }
                    evaluateSectionActivity()
                }
            }
            launch {
                adRepository.observeAdDailyStats().collect { statsList ->
                    _uiState.update { state ->
                        state.copy(
                            adStats = statsList,
                            adAnalyticsSummary = AdSystemMath.aggregateAnalytics(
                                ads = state.ads,
                                stats = statsList,
                                period = state.adAnalyticsPeriod
                            )
                        )
                    }
                }
            }
            launch {
                combine(
                    adminRepository.observeWheelGovernance(),
                    hotspotRepository.config,
                    adminRepository.observePrizeVouchers(),
                    mikrotikUsageRepository.usedVouchersFlow
                ) { remoteGov, portalCfg, prizes, usedVouchers ->
                    val packages = portalCfg.packages
                    val usedPkgNames = usedVouchers.mapNotNull { it.packageName.takeIf { p -> p.isNotBlank() } }
                    val mergedCardTiers = WheelControlMath.buildDynamicCardTiersFromPortal(
                        packages = packages,
                        usedVoucherPackages = usedPkgNames,
                        existingRules = remoteGov?.cardTierRules.orEmpty()
                    )
                    val mergedPrizeTiers = WheelControlMath.buildDynamicPrizeTiersFromPortal(
                        prizes = prizes,
                        packages = packages,
                        existingRules = remoteGov?.prizeOddsRules.orEmpty()
                    )
                    val base = remoteGov ?: WheelControlMath.createDefaultWheelGovernanceConfig(
                        packages = packages,
                        prizes = prizes,
                        usedVoucherPackages = usedPkgNames
                    )
                    val validSelectedIds = base.selectedPrizeTierIds.filter { id ->
                        mergedPrizeTiers.any { it.tierId == id }
                    }.ifEmpty {
                        mergedPrizeTiers.firstOrNull()?.let { listOf(it.tierId) } ?: emptyList()
                    }
                    base.copy(
                        cardTierRules = mergedCardTiers,
                        prizeOddsRules = mergedPrizeTiers,
                        selectedPrizeTierIds = validSelectedIds
                    )
                }.collect { mergedGov ->
                    _uiState.update { it.copy(wheelGovernance = mergedGov) }
                    evaluateSectionActivity()
                }
            }
        }
    }

    private fun stopAdminListeners() {
        dataListenersJob?.cancel()
        dataListenersJob = null
        threadMessagesJob?.cancel()
        threadMessagesJob = null
    }

    fun openControlHub() {
        _uiState.update {
            it.copy(
                isControlHubVisible = true,
                selectedThread = null,
                feedbackMessage = null
            )
        }
    }

    fun selectTab(tab: AdminDashboardTab) {
        val uid = adminRepository.currentVerifiedAdminUid().orEmpty()
        notificationQueue.removeAll { it.tab == tab }
        _uiState.update { state ->
            val cleared = AdminSectionAlertsMath.clearSectionUnseenCount(state.sectionUnseenCounts, tab)
            adminRepository.persistLocalSectionUnseenCounts(uid, cleared)
            val nextLog = if (tab != AdminDashboardTab.NOTIFICATIONS) {
                val marked = AdminSectionAlertsMath.markSectionLogRead(state.notificationLog, tab)
                if (marked != state.notificationLog) {
                    adminRepository.persistLocalNotificationLog(uid, marked)
                }
                marked
            } else {
                state.notificationLog
            }
            val nextNotif = if (state.activeScreenNotification?.tab == tab) {
                if (notificationQueue.isNotEmpty()) notificationQueue.removeFirst() else null
            } else {
                state.activeScreenNotification
            }
            state.copy(
                selectedTab = tab,
                isControlHubVisible = false,
                feedbackMessage = null,
                sectionUnseenCounts = cleared,
                notificationLog = nextLog,
                activeScreenNotification = nextNotif
            )
        }
        if (tab == AdminDashboardTab.WINNERS) {
            viewModelScope.launch {
                runCatching {
                    hybridSyncRepository.pullRemoteWinnerTombstones()
                    hybridSyncRepository.processPendingWinnerCloudDeletions()
                }
            }
        } else if (tab == AdminDashboardTab.DATABASE) {
            refreshDatabaseMetrics()
            refreshAdAnalytics()
        }
    }

    fun markNotificationRead(entryId: String) {
        val uid = adminRepository.currentVerifiedAdminUid().orEmpty()
        _uiState.update { state ->
            val updated = AdminSectionAlertsMath.markLogEntryRead(state.notificationLog, entryId)
            adminRepository.persistLocalNotificationLog(uid, updated)
            state.copy(notificationLog = updated)
        }
    }

    fun markAllNotificationsRead() {
        val uid = adminRepository.currentVerifiedAdminUid().orEmpty()
        _uiState.update { state ->
            val updated = AdminSectionAlertsMath.markAllLogRead(state.notificationLog)
            adminRepository.persistLocalNotificationLog(uid, updated)
            state.copy(
                notificationLog = updated,
                feedbackMessage = "تم تحديد جميع التنبيهات كمقروءة"
            )
        }
    }

    fun resetAllNotifications() {
        val uid = adminRepository.currentVerifiedAdminUid().orEmpty()
        notificationQueue.clear()
        val clearedCounts = AdminSectionAlertsMath.resetAllUnseenCounts()
        adminRepository.persistLocalNotificationLog(uid, emptyList())
        adminRepository.persistLocalSectionUnseenCounts(uid, clearedCounts)
        _uiState.update { state ->
            state.copy(
                notificationLog = emptyList(),
                sectionUnseenCounts = clearedCounts,
                activeScreenNotification = null,
                feedbackMessage = "تم تصفير سجل التنبيهات والعدادات بنجاح"
            )
        }
    }

    fun togglePinnedTab(tab: AdminDashboardTab) {
        if (!_uiState.value.isVerifiedAdmin) return
        val res = AdminControlHubMath.togglePinnedTab(
            current = _uiState.value.pinnedTabs,
            target = tab,
            max = AdminControlHubMath.MAX_PINNED_SECTIONS
        )
        val meta = AdminControlHubMath.sectionMeta(tab)
        if (res.action == TogglePinnedResultAction.LIMIT_REACHED) {
            _uiState.update {
                it.copy(
                    feedbackMessage = "الحد الأقصى ${AdminControlHubMath.MAX_PINNED_SECTIONS} اختصارات مفضلة بالقائمة السفلية — أزل قسماً لتثبيت آخر"
                )
            }
            return
        }
        _uiState.update {
            it.copy(
                pinnedTabs = res.next,
                feedbackMessage = if (res.action == TogglePinnedResultAction.PINNED) {
                    "تم تثبيت «${meta.shortTitle}» في القائمة السفلية"
                } else {
                    "تمت إزالة «${meta.shortTitle}» من القائمة السفلية"
                }
            )
        }
        viewModelScope.launch {
            adminRepository.savePinnedAdminTabs(res.next)
        }
    }

    fun dismissScreenNotification() {
        _uiState.update {
            val next = if (notificationQueue.isNotEmpty()) notificationQueue.removeFirst() else null
            it.copy(activeScreenNotification = next)
        }
    }

    fun onSearchQueryChange(query: String) {
        _uiState.update { state ->
            state.copy(
                searchQuery = query,
                multiUseGroups = HybridSyncMath.computeMultiUseVouchers(
                    customers = state.localCustomers,
                    customerVouchers = state.customerVoucherUsages,
                    searchQuery = query
                )
            )
        }
    }

    fun selectCustomerFilter(filter: AdminCustomerFilter) {
        _uiState.update { it.copy(customerFilter = filter, feedbackMessage = null) }
    }

    fun selectWinnersSubTab(tab: AdminWinnersSubTab) {
        _uiState.update { it.copy(winnersSubTab = tab, feedbackMessage = null) }
    }

    fun onWinnerSearchQueryChange(query: String) {
        _uiState.update { it.copy(winnerSearchQuery = query) }
    }

    fun onWinnerFromDateChange(ymd: String) {
        _uiState.update { it.copy(winnerFromDateYmd = ymd) }
    }

    fun onWinnerToDateChange(ymd: String) {
        _uiState.update { it.copy(winnerToDateYmd = ymd) }
    }

    fun selectWinnerStatusFilter(filter: WheelWinnerDeliveryFilter) {
        _uiState.update { it.copy(winnerStatusFilter = filter) }
    }

    fun resetWinnerFilters() {
        _uiState.update {
            it.copy(
                winnerSearchQuery = "",
                winnerFromDateYmd = "",
                winnerToDateYmd = "",
                winnerStatusFilter = WheelWinnerDeliveryFilter.ALL
            )
        }
    }

    fun updateWinnerDeliveryStatus(winId: String, nextStatus: String) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adminRepository.updateWinnerDeliveryStatus(winId, nextStatus)
            if (res.isFailure) {
                _uiState.update {
                    it.copy(
                        feedbackMessage = res.exceptionOrNull()?.localizedMessage ?: "تعذر تحديث حالة تسليم الجائزة"
                    )
                }
            }
        }
    }

    fun deleteWheelWinners(winIds: List<String>) {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        val cleanIds = winIds.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        if (cleanIds.isEmpty()) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, feedbackMessage = null) }
            val res = adminRepository.deleteWheelWinners(cleanIds)
            refreshDatabaseMetrics()
            _uiState.update {
                it.copy(
                    isBusy = false,
                    feedbackMessage = res.fold(
                        onSuccess = { dualResult -> dualResult.messageAr },
                        onFailure = { err -> err.localizedMessage ?: "تعذر حذف سجلات الفائزين" }
                    )
                )
            }
        }
    }

    fun openChatWithCustomer(user: UserProfile) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adminRepository.ensureSupportThreadForCustomer(user)
            res.onSuccess { thread ->
                _uiState.update {
                    it.copy(
                        selectedTab = AdminDashboardTab.INBOX,
                        isControlHubVisible = false,
                        feedbackMessage = null
                    )
                }
                selectThread(thread)
            }.onFailure { err ->
                _uiState.update {
                    it.copy(feedbackMessage = err.localizedMessage ?: "تعذر فتح المحادثة مع العميل")
                }
            }
        }
    }

    fun dismissFeedback() {
        _uiState.update { it.copy(feedbackMessage = null) }
    }

    fun selectThread(thread: AdminChatThread?) {
        threadMessagesJob?.cancel()
        _uiState.update {
            it.copy(
                selectedThread = thread,
                selectedThreadMessages = emptyList(),
                replyInput = ""
            )
        }
        if (thread != null && _uiState.value.isVerifiedAdmin) {
            threadMessagesJob = viewModelScope.launch {
                adminRepository.observeThreadMessages(thread.uid).collect { msgs ->
                    _uiState.update { it.copy(selectedThreadMessages = msgs) }
                }
            }
        }
    }

    fun onReplyInputChange(text: String) {
        _uiState.update { it.copy(replyInput = text) }
    }

    fun sendReply() {
        val state = _uiState.value
        val thread = state.selectedThread ?: return
        val msg = state.replyInput.trim()
        if (msg.isEmpty() || state.isSending || !state.isVerifiedAdmin) return

        viewModelScope.launch {
            _uiState.update { it.copy(isSending = true, feedbackMessage = null) }
            val result = adminRepository.sendAdminReply(
                userUid = thread.uid,
                userName = thread.userName,
                userPhone = thread.userPhone,
                rawText = msg
            )
            _uiState.update {
                if (result.isSuccess) {
                    it.copy(isSending = false, replyInput = "")
                } else {
                    it.copy(
                        isSending = false,
                        feedbackMessage = result.exceptionOrNull()?.localizedMessage ?: "تعذر إرسال الرد"
                    )
                }
            }
        }
    }

    fun toggleUserSoftDelete(user: UserProfile) {
        if (!_uiState.value.isVerifiedAdmin || user.role == "admin") return
        viewModelScope.launch {
            val nextDeleted = !user.isDeleted
            val res = adminRepository.setUserSoftDeleted(user.uid, nextDeleted)
            _uiState.update {
                it.copy(
                    feedbackMessage = if (res.isSuccess) {
                        if (nextDeleted) "تم تعطيل حساب ${user.fullName} وإرسال Tombstone" else "تمت استعادة حساب ${user.fullName}"
                    } else {
                        "تعذر تحديث حالة الحساب"
                    }
                )
            }
        }
    }

    fun permanentlyDeleteUser(user: UserProfile) {
        if (!_uiState.value.isVerifiedAdmin || user.role == "admin") return
        viewModelScope.launch {
            val res = adminRepository.permanentlyDeleteCustomer(user)
            _uiState.update {
                it.copy(
                    feedbackMessage = res.fold(
                        onSuccess = {
                            "تم حذف حساب ${user.fullName} نهائياً وتحرير معرف الجهاز للسماح بإعادة التسجيل مستقبلاً دون حظر."
                        },
                        onFailure = { err ->
                            err.localizedMessage ?: "تعذر تنفيذ الحذف النهائي للعميل"
                        }
                    )
                )
            }
        }
    }

    fun adjustUserGameAttempts(user: UserProfile, delta: Int) {
        if (!_uiState.value.isVerifiedAdmin) return
        val current = user.remainingGameAttempts ?: 0
        val target = (current + delta).coerceIn(0, 999)
        viewModelScope.launch {
            val res = adminRepository.updateUserGameAttempts(user.uid, target)
            if (res.isFailure) {
                _uiState.update { it.copy(feedbackMessage = "تعذر تحديث محاولات بطائق نيترو") }
            }
        }
    }

    fun addPrizeVoucher(
        code: String,
        profile: String,
        notes: String,
        prizeCategory: String = "GAME_PRIZE"
    ) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adminRepository.addPrizeVoucher(code, profile, notes, prizeCategory)
            val poolLabel = if (prizeCategory == "NEW_USER_WELCOME") {
                "جوائز المستخدمين الجدد"
            } else {
                "جوائز اللعبة"
            }
            _uiState.update {
                it.copy(
                    feedbackMessage = res.fold(
                        onSuccess = { "تمت إضافة الكرت المشفر (${it.maskedCode}) إلى مخزون $poolLabel بنجاح" },
                        onFailure = { err -> err.localizedMessage ?: "تعذر إضافة كرت الجائزة" }
                    )
                )
            }
        }
    }

    fun togglePrizeStatus(prize: PrizeVoucherRecord) {
        if (!_uiState.value.isVerifiedAdmin) return
        val nextStatus = when (prize.status) {
            "AVAILABLE" -> "DISABLED"
            "DISABLED" -> "AVAILABLE"
            "ASSIGNED" -> "DELIVERED"
            else -> "AVAILABLE"
        }
        viewModelScope.launch {
            adminRepository.updatePrizeStatus(prize.id, nextStatus)
        }
    }

    fun deletePrizeVoucher(prizeId: String) {
        deletePrizeVouchers(listOf(prizeId))
    }

    fun deletePrizeVouchers(prizeIds: List<String>) {
        if (!_uiState.value.isVerifiedAdmin) return
        val cleanIds = prizeIds.filter { it.isNotBlank() }.distinct()
        if (cleanIds.isEmpty()) return
        viewModelScope.launch {
            val res = adminRepository.deletePrizeVouchers(cleanIds)
            refreshDatabaseMetrics()
            _uiState.update {
                it.copy(
                    feedbackMessage = res.fold(
                        onSuccess = { count -> "تم حذف $count كرت من مخزون الجوائز بنجاح" },
                        onFailure = { err -> err.localizedMessage ?: "تعذر حذف أكواد الجوائز" }
                    )
                )
            }
        }
    }

    fun syncCustomersNow() {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, feedbackMessage = null) }
            runCatching { hybridSyncRepository.runManualSync() }
            refreshDatabaseMetrics()
            _uiState.update {
                it.copy(
                    isBusy = false,
                    feedbackMessage = "تمت مزامنة العملاء ورسائل الوسيط (${it.syncReport.latestStatus.labelAr})"
                )
            }
        }
    }

    fun exportOfflineBundle() {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = runCatching { hybridSyncRepository.exportOfflineSyncBundle() }
            _uiState.update {
                res.fold(
                    onSuccess = { json -> it.copy(offlineBundleJson = json, feedbackMessage = "تم تجهيز حزمة المزامنة المحلية NITRO-SYNC-V1") },
                    onFailure = { e -> it.copy(feedbackMessage = e.localizedMessage ?: "فشل التصدير") }
                )
            }
        }
    }

    fun importOfflineBundle(rawJson: String) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = hybridSyncRepository.importOfflineSyncBundle(rawJson)
            refreshDatabaseMetrics()
            _uiState.update {
                res.fold(
                    onSuccess = { count -> it.copy(feedbackMessage = "تم استيراد ودمج $count سجل من الحزمة المحلية") },
                    onFailure = { e -> it.copy(feedbackMessage = e.localizedMessage ?: "فشل الاستيراد") }
                )
            }
        }
    }

    fun refreshDatabaseMetrics() {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val relay = runCatching { hybridSyncRepository.fetchRelayMonitorSummary() }.getOrDefault(RelayMonitorSummary())
            val size = databaseControlRepository.recordSizeSnapshot(relay.estimatedBytes)
            _uiState.update { it.copy(dbSizeSummary = size, relaySummary = relay) }
        }
    }

    fun runOldest25PercentCleanup() {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val activeVoucher = mikrotikUsageRepository.liveRouterStatus.value?.username
            val res = databaseControlRepository.cleanupOldest25Percent(activeVoucherCode = activeVoucher)
            val relay = runCatching { hybridSyncRepository.fetchRelayMonitorSummary() }.getOrDefault(_uiState.value.relaySummary)
            val size = databaseControlRepository.measureRealDatabaseSize()
            _uiState.update {
                it.copy(
                    isBusy = false,
                    dbSizeSummary = size,
                    relaySummary = relay,
                    feedbackMessage = "تم تنظيف ${res.deletedRecordsCount} سجل تاريخي وتقليص الحجم بمقدار ${res.freedBytes / 1024} KB"
                )
            }
        }
    }

    fun cleanupRelayQueue() {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val deleted = hybridSyncRepository.cleanupAckedAndExpiredRelayDocs(_uiState.value.dbSizeSummary.totalBytes)
            refreshDatabaseMetrics()
            _uiState.update {
                it.copy(isBusy = false, feedbackMessage = "تم حذف ${deleted.first} رسالة مؤكدة/منتهية من الوسيط السحابي")
            }
        }
    }

    fun updateRelayTtl(hours: Int) {
        viewModelScope.launch {
            hybridSyncRepository.setRelayTtlHours(hours)
            refreshDatabaseMetrics()
        }
    }

    fun exportNitroBak(password: String) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val res = databaseControlRepository.exportEncryptedMasterBackup(password)
            _uiState.update {
                res.fold(
                    onSuccess = { json -> it.copy(isBusy = false, exportedNitroBak = json, feedbackMessage = "تم إنشاء النسخة المشفرة .nitrobak بنجاح") },
                    onFailure = { e -> it.copy(isBusy = false, feedbackMessage = e.localizedMessage ?: "تعذر إنشاء النسخة") }
                )
            }
        }
    }

    fun clearExportedBlobs() {
        _uiState.update { it.copy(offlineBundleJson = null, exportedNitroBak = null) }
    }

    fun restoreNitroBak(encryptedJson: String, password: String) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val res = databaseControlRepository.restoreEncryptedMasterBackup(encryptedJson, password)
            refreshDatabaseMetrics()
            _uiState.update {
                res.fold(
                    onSuccess = { count -> it.copy(isBusy = false, feedbackMessage = "تمت استعادة $count سجل من النسخة المشفرة بنجاح") },
                    onFailure = { e -> it.copy(isBusy = false, feedbackMessage = e.localizedMessage ?: "كلمة المرور خاطئة أو الملف تالف") }
                )
            }
        }
    }

    fun resetMasterDatabase(mtPassword: String, typedPhrase: String, acknowledged: Boolean) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val res = databaseControlRepository.resetMasterDatabaseSafely(mtPassword, typedPhrase, acknowledged)
            refreshDatabaseMetrics()
            _uiState.update {
                res.fold(
                    onSuccess = { epoch -> it.copy(isBusy = false, feedbackMessage = "تم تصفير القاعدة بأمان وتحديث resetEpoch=$epoch") },
                    onFailure = { e -> it.copy(isBusy = false, feedbackMessage = e.localizedMessage ?: "فشل التحقق قبل التصفير") }
                )
            }
        }
    }

    fun inspectLegacyCloud() {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val counts = databaseControlRepository.inspectLegacyFirestoreCounts()
            _uiState.update {
                it.copy(
                    isBusy = false,
                    legacyInspection = counts,
                    feedbackMessage = "فحص السحابة: ${counts.users} مستخدم • ${counts.gameWinners} فائز • ${counts.chatThreads} محادثة"
                )
            }
        }
    }

    fun migrateLegacyCloudToLocal() {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val summary = databaseControlRepository.migrateLegacyFirestoreToLocalMaster()
            refreshDatabaseMetrics()
            _uiState.update {
                it.copy(
                    isBusy = false,
                    legacyMigrationSummary = summary,
                    feedbackMessage = if (summary.matched) {
                        "اكتمل الترحيل المحلي وتطابقت الأعداد (بدون حذف السجلات القديمة)"
                    } else {
                        "تم الترحيل مع ملاحظات: ${summary.errors.joinToString()}"
                    }
                )
            }
        }
    }

    fun cleanupLegacyCloudAfterVerification() {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true) }
            val res = databaseControlRepository.cleanupVerifiedLegacyFirestoreCollections()
            _uiState.update {
                res.fold(
                    onSuccess = { n -> it.copy(isBusy = false, feedbackMessage = "تم تنظيف $n وثيقة قديمة من السحابة بعد تأكيد الترحيل") },
                    onFailure = { e -> it.copy(isBusy = false, feedbackMessage = e.localizedMessage ?: "تعذر تنظيف السجلات القديمة") }
                )
            }
        }
    }

    fun selectAdAnalyticsPeriod(period: AdAnalyticsPeriod) {
        _uiState.update { state ->
            state.copy(
                adAnalyticsPeriod = period,
                adAnalyticsSummary = AdSystemMath.aggregateAnalytics(
                    ads = state.ads,
                    stats = state.adStats,
                    period = period
                )
            )
        }
    }

    fun refreshAdAnalytics() {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val freshStats = adRepository.fetchAdDailyStatsOnce()
            _uiState.update { state ->
                val resolvedStats = if (freshStats.isNotEmpty() || state.adStats.isEmpty()) freshStats else state.adStats
                state.copy(
                    adStats = resolvedStats,
                    adAnalyticsSummary = AdSystemMath.aggregateAnalytics(
                        ads = state.ads,
                        stats = resolvedStats,
                        period = state.adAnalyticsPeriod
                    )
                )
            }
        }
    }

    fun saveAdCampaign(
        existingAd: AdCampaign?,
        title: String,
        adType: AdType,
        textContent: String,
        requirementMode: AdRequirementMode,
        rewardAttempts: Int,
        showInWheel: Boolean,
        showInOverlay: Boolean,
        wheelDurationSeconds: Int,
        overlayDurationSeconds: Int,
        maxDailyClaimsPerUser: Int = 1,
        priorityOrder: Int,
        isEnabled: Boolean,
        mediaUri: Uri?,
        onSaved: () -> Unit = {}
    ) {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update {
                it.copy(
                    isBusy = true,
                    adUploadProgress = if (mediaUri != null) 0 else null,
                    feedbackMessage = null
                )
            }
            val result = adRepository.saveAdCampaign(
                existingAd = existingAd,
                title = title,
                adType = adType,
                textContent = textContent,
                requirementMode = requirementMode,
                rewardAttempts = rewardAttempts,
                showInWheel = showInWheel,
                showInOverlay = showInOverlay,
                wheelDurationSeconds = wheelDurationSeconds,
                overlayDurationSeconds = overlayDurationSeconds,
                maxDailyClaimsPerUser = maxDailyClaimsPerUser,
                priorityOrder = priorityOrder,
                isEnabled = isEnabled,
                mediaUri = mediaUri,
                onUploadProgress = { pct ->
                    _uiState.update { it.copy(adUploadProgress = pct) }
                }
            )
            _uiState.update { state ->
                result.fold(
                    onSuccess = { saved ->
                        onSaved()
                        state.copy(
                            isBusy = false,
                            adUploadProgress = null,
                            feedbackMessage = if (existingAd != null) {
                                "تم تحديث الإعلان (${saved.title}) بنجاح"
                            } else {
                                "تم نشر الإعلان (${saved.title}) بنجاح"
                            }
                        )
                    },
                    onFailure = { err ->
                        state.copy(
                            isBusy = false,
                            adUploadProgress = null,
                            feedbackMessage = err.localizedMessage ?: "تعذر حفظ الإعلان"
                        )
                    }
                )
            }
        }
    }

    fun toggleAdEnabled(ad: AdCampaign, isEnabled: Boolean) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adRepository.toggleAdEnabled(ad, isEnabled)
            if (res.isFailure) {
                _uiState.update {
                    it.copy(feedbackMessage = res.exceptionOrNull()?.localizedMessage ?: "تعذر تغيير حالة الإعلان")
                }
            }
        }
    }

    fun setAdArchived(ad: AdCampaign, archived: Boolean) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adRepository.setAdArchived(ad, archived)
            _uiState.update {
                it.copy(
                    feedbackMessage = res.fold(
                        onSuccess = { if (archived) "تمت أرشفة الإعلان مع حفظ الإحصائيات" else "تمت استعادة الإعلان من الأرشيف" },
                        onFailure = { err -> err.localizedMessage ?: "تعذر تحديث الأرشفة" }
                    )
                )
            }
        }
    }

    fun deleteAdCampaign(ad: AdCampaign) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adRepository.deleteAdCampaign(ad)
            _uiState.update {
                it.copy(
                    feedbackMessage = res.fold(
                        onSuccess = { "تم حذف الإعلان (${ad.title}) نهائياً" },
                        onFailure = { err -> err.localizedMessage ?: "تعذر حذف الإعلان" }
                    )
                )
            }
        }
    }

    fun saveWheelGovernance(config: WheelGovernanceConfig) {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, feedbackMessage = null) }
            val res = adminRepository.saveWheelGovernanceConfig(config)
            _uiState.update { state ->
                res.fold(
                    onSuccess = { saved ->
                        state.copy(
                            isBusy = false,
                            wheelGovernance = saved,
                            feedbackMessage = "تم حفظ إعدادات بطائق نيترو ونسب الجوائز بنجاح"
                        )
                    },
                    onFailure = { err ->
                        state.copy(
                            isBusy = false,
                            feedbackMessage = err.localizedMessage ?: "تعذر حفظ إعدادات بطائق نيترو"
                        )
                    }
                )
            }
        }
    }

    fun saveDropdownContent(content: PortalDropdownContentConfig, onDone: () -> Unit = {}) {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, feedbackMessage = null) }
            val currentCfg = hotspotRepository.config.value
            val fallback = DropdownContentMath.extractFromConfig(currentCfg)
            val res = adminRepository.savePortalDropdownContent(content, fallback)
            _uiState.update { state ->
                res.fold(
                    onSuccess = { saved ->
                        val nextCfg = DropdownContentMath.applyToConfig(currentCfg, saved)
                        hotspotRepository.updateConfig(nextCfg)
                        onDone()
                        state.copy(
                            isBusy = false,
                            portalConfig = nextCfg,
                            feedbackMessage = "تم حفظ تعديلات القائمة المنسدلة ومزامنتها عبر السحابة."
                        )
                    },
                    onFailure = { err ->
                        state.copy(
                            isBusy = false,
                            feedbackMessage = err.localizedMessage ?: "تعذر حفظ بيانات القائمة المنسدلة"
                        )
                    }
                )
            }
        }
    }

    fun resetDropdownContentToDefaults(onDone: () -> Unit = {}) {
        val defaults = DropdownContentMath.extractFromConfig(DefaultHotspotConfig.config)
        saveDropdownContent(defaults, onDone)
    }

    private var lastAutoFinalizeSig: String = ""

    private fun runWeeklyAutoFinalizeIfNeeded() {
        val state = _uiState.value
        if (!state.isVerifiedAdmin) return
        val sig = "${state.localCustomers.size}|${state.customerVoucherUsages.size}|${state.weeklyTopConsumerArchives.size}"
        if (sig == lastAutoFinalizeSig) return
        lastAutoFinalizeSig = sig

        viewModelScope.launch {
            val (newlyFinalized, merged) = adminRepository.autoFinalizeEndedWeeksIfNeeded(
                customers = state.localCustomers,
                voucherUsages = state.customerVoucherUsages,
                existingArchives = state.weeklyTopConsumerArchives
            )
            if (newlyFinalized.isNotEmpty()) {
                _uiState.update {
                    it.copy(
                        weeklyTopConsumerArchives = merged,
                        topConsumersLastUpdatedAtMillis = System.currentTimeMillis()
                    )
                }
                val latest = merged.firstOrNull { it.winners.isNotEmpty() }
                if (latest != null) {
                    adminRepository.saveWeeklyWinnerShowcase(
                        latestFinalizedArchive = latest,
                        isVisible = _uiState.value.weeklyWinnerShowcase.isVisible
                    )
                }
                evaluateSectionActivity()
                tryAutoDeliverLatestWeeklyPrize()
            }
        }
    }

    private var lastAutoDispatchSig: String = ""

    private fun tryAutoDeliverLatestWeeklyPrize() {
        val st = _uiState.value
        if (!st.isVerifiedAdmin || !st.weeklyRewardConfig.autoSendEnabled) return
        val latest = st.weeklyTopConsumerArchives.firstOrNull { it.winners.isNotEmpty() } ?: return
        val availableCount = st.weeklyPrizeCodes.count { it.status == WeeklyPrizeCodeStatus.AVAILABLE }
        if (availableCount == 0) return
        val deliveredIds = st.weeklyDeliveries.map { it.deliveryId }.toSet()
        val hasPending = latest.winners.any {
            WeeklyWinnerRewardsMath.buildWeeklyDeliveryId(latest.weekId, it.uid) !in deliveredIds
        }
        if (!hasPending) return
        val sig = "${latest.weekId}|$availableCount|${st.weeklyDeliveries.size}"
        if (lastAutoDispatchSig == sig) return
        lastAutoDispatchSig = sig

        viewModelScope.launch {
            val res = adminRepository.executeWeeklyWinnerPrizeDeliveries(
                archive = latest,
                existingDeliveries = st.weeklyDeliveries,
                prizeCodes = st.weeklyPrizeCodes,
                rewardConfig = st.weeklyRewardConfig,
                customers = st.localCustomers
            )
            res.onSuccess { (sent, _) ->
                if (sent > 0) {
                    _uiState.update {
                        it.copy(feedbackMessage = "تم إرسال كود جائزة الفائز الأسبوعي تلقائياً ($sent).")
                    }
                }
            }
        }
    }

    fun toggleHomeWinnerVisibility(nextVisible: Boolean) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val latest = _uiState.value.weeklyTopConsumerArchives.firstOrNull { it.winners.isNotEmpty() }
            val res = adminRepository.saveWeeklyWinnerShowcase(
                latestFinalizedArchive = latest,
                isVisible = nextVisible
            )
            _uiState.update { state ->
                res.fold(
                    onSuccess = { saved ->
                        state.copy(
                            weeklyWinnerShowcase = saved,
                            feedbackMessage = if (nextVisible) {
                                "تم إظهار اسم الفائز الأسبوعي في الصفحة الرئيسية."
                            } else {
                                "تم إخفاء اسم الفائز الأسبوعي من الصفحة الرئيسية."
                            }
                        )
                    },
                    onFailure = { err ->
                        state.copy(feedbackMessage = err.localizedMessage ?: "تعذر حفظ حالة العرض")
                    }
                )
            }
        }
    }

    fun saveWeeklyRewardConfig(
        autoSendEnabled: Boolean,
        giftLabel: String,
        messageTemplate: String
    ) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adminRepository.saveWeeklyWinnerRewardConfig(
                autoSendEnabled = autoSendEnabled,
                giftLabel = giftLabel,
                messageTemplate = messageTemplate
            )
            _uiState.update { state ->
                res.fold(
                    onSuccess = { saved ->
                        state.copy(
                            weeklyRewardConfig = saved,
                            feedbackMessage = if (saved.autoSendEnabled) {
                                "تم تفعيل الإرسال التلقائي لكود جائزة الفائز الأسبوعي."
                            } else {
                                "تم حفظ إعدادات جائزة الفائز الأسبوعي."
                            }
                        )
                    },
                    onFailure = { err ->
                        state.copy(feedbackMessage = err.localizedMessage ?: "تعذر حفظ الإعدادات")
                    }
                )
            }
            if (autoSendEnabled) {
                tryAutoDeliverLatestWeeklyPrize()
            }
        }
    }

    fun addBulkWeeklyPrizeCodes(rawText: String, label: String) {
        if (!_uiState.value.isVerifiedAdmin || rawText.isBlank()) return
        viewModelScope.launch {
            val res = adminRepository.addBulkWeeklyPrizeCodes(
                rawText = rawText,
                label = label,
                existingCodes = _uiState.value.weeklyPrizeCodes
            )
            _uiState.update { state ->
                res.fold(
                    onSuccess = { (added, dupes, invalid) ->
                        val parts = buildList {
                            if (added > 0) add("تمت إضافة $added كود")
                            if (dupes > 0) add("تجاهل $dupes مكرر")
                            if (invalid.isNotEmpty()) add("${invalid.size} سطر غير صالح")
                        }
                        state.copy(
                            feedbackMessage = parts.joinToString(" · ").ifBlank { "لم يتم العثور على أكواد صالحة." }
                        )
                    },
                    onFailure = { err ->
                        state.copy(feedbackMessage = err.localizedMessage ?: "تعذر إضافة الأكواد")
                    }
                )
            }
        }
    }

    fun deleteWeeklyPrizeCode(codeId: String) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val res = adminRepository.deleteWeeklyPrizeCode(codeId)
            res.onSuccess {
                _uiState.update { it.copy(feedbackMessage = "تم حذف الكود من صندوق الجوائز.") }
            }
        }
    }

    fun sendWeeklyPrizeNow(archive: WeeklyTopConsumerArchiveRecord) {
        if (!_uiState.value.isVerifiedAdmin) return
        viewModelScope.launch {
            val st = _uiState.value
            val res = adminRepository.executeWeeklyWinnerPrizeDeliveries(
                archive = archive,
                existingDeliveries = st.weeklyDeliveries,
                prizeCodes = st.weeklyPrizeCodes,
                rewardConfig = st.weeklyRewardConfig,
                customers = st.localCustomers,
                ignoreAutoSendFlag = true
            )
            _uiState.update { state ->
                res.fold(
                    onSuccess = { (sent, outOfStock) ->
                        val msg = when {
                            sent > 0 && outOfStock > 0 -> "تم إرسال $sent كود وبقي $outOfStock فائز بانتظار أكواد."
                            sent > 0 -> "تم إرسال كود الجائزة إلى $sent فائز بنجاح."
                            outOfStock > 0 -> "صندوق الأكواد فارغ حالياً — أضف كوداً أولاً."
                            else -> "تم تسليم الجائزة لجميع فائزي هذا الأسبوع مسبقاً."
                        }
                        state.copy(feedbackMessage = msg)
                    },
                    onFailure = { err ->
                        state.copy(feedbackMessage = err.localizedMessage ?: "تعذر إرسال الجائزة")
                    }
                )
            }
        }
    }

    fun refreshTopConsumersNow() {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, feedbackMessage = null) }
            runCatching {
                hybridSyncRepository.syncNow(manual = true)
            }
            val fetched = adminRepository.fetchWeeklyTopConsumerArchivesOnce()
            val stateNow = _uiState.value
            val (_, merged) = adminRepository.autoFinalizeEndedWeeksIfNeeded(
                customers = stateNow.localCustomers,
                voucherUsages = stateNow.customerVoucherUsages,
                existingArchives = fetched
            )
            val latest = merged.firstOrNull { it.winners.isNotEmpty() }
            if (latest != null) {
                adminRepository.saveWeeklyWinnerShowcase(
                    latestFinalizedArchive = latest,
                    isVisible = stateNow.weeklyWinnerShowcase.isVisible
                )
            }
            _uiState.update {
                it.copy(
                    isBusy = false,
                    weeklyTopConsumerArchives = merged,
                    topConsumersLastUpdatedAtMillis = System.currentTimeMillis(),
                    feedbackMessage = "تم تحديث ترتيب أفضل العملاء وأرشيف الفائزين الأسبوعي."
                )
            }
            evaluateSectionActivity()
            tryAutoDeliverLatestWeeklyPrize()
        }
    }

    fun applyAuditedWeeklyCorrection(weekId: String, reason: String) {
        if (!_uiState.value.isVerifiedAdmin || _uiState.value.isBusy) return
        val target = _uiState.value.weeklyTopConsumerArchives.firstOrNull { it.weekId == weekId }
            ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, feedbackMessage = null) }
            val stateNow = _uiState.value
            val res = adminRepository.commitAuditedWeeklyArchiveCorrection(
                archive = target,
                customers = stateNow.localCustomers,
                voucherUsages = stateNow.customerVoucherUsages,
                reason = reason
            )
            res.onSuccess { merged ->
                val latest = merged.firstOrNull { it.winners.isNotEmpty() }
                if (latest != null && latest.weekId == weekId) {
                    adminRepository.saveWeeklyWinnerShowcase(
                        latestFinalizedArchive = latest,
                        isVisible = stateNow.weeklyWinnerShowcase.isVisible
                    )
                }
            }
            _uiState.update { state ->
                res.fold(
                    onSuccess = { merged ->
                        state.copy(
                            isBusy = false,
                            weeklyTopConsumerArchives = merged,
                            topConsumersLastUpdatedAtMillis = System.currentTimeMillis(),
                            feedbackMessage = "تم اعتماد التصحيح الموثّق وحفظه في سجل الفائزين الأسبوعي."
                        )
                    },
                    onFailure = { err ->
                        state.copy(
                            isBusy = false,
                            feedbackMessage = err.localizedMessage ?: "تعذر حفظ التصحيح الموثّق"
                        )
                    }
                )
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        stopAdminListeners()
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AdminViewModel(
                        adminRepository = container.adminRepository,
                        authRepository = container.authRepository,
                        hybridSyncRepository = container.hybridSyncRepository,
                        databaseControlRepository = container.databaseControlRepository,
                        mikrotikUsageRepository = container.mikrotikUsageRepository,
                        adRepository = container.adRepository,
                        hotspotRepository = container.hotspotRepository
                    ) as T
                }
            }
        }
    }
}
