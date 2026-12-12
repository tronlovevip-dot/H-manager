package com.nitro.hotspot.utils

import com.nitro.hotspot.data.local.DbOperationLogEntity
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdminChatThread
import com.nitro.hotspot.data.model.AdminGameWinnerRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.viewmodel.AdminDashboardTab

data class AdminScreenNotification(
    val id: String,
    val tab: AdminDashboardTab,
    val sectionTitle: String,
    val headline: String,
    val summary: String,
    val deltaCount: Int,
    val createdAtMillis: Long
)

data class AdminNotificationLogEntry(
    val id: String,
    val tab: AdminDashboardTab,
    val sectionTitle: String,
    val headline: String,
    val summary: String,
    val deltaCount: Int,
    val createdAtMillis: Long,
    val isRead: Boolean = false
)

data class AdminThreadSummaryBaseline(
    val unreadByAdmin: Int,
    val updatedAtMillis: Long
)

data class AdminSectionActivityBaseline(
    val initialized: Boolean,
    val knownCustomerUids: Set<String>,
    val knownWinnerIds: Set<String>,
    val knownPrizeIds: Set<String>,
    val knownAdIds: Set<String>,
    val knownDbLogIds: Set<String>,
    val knownArchivedWeekIds: Set<String> = emptySet(),
    val lastPendingSyncCount: Int,
    val lastWheelUpdatedAtMillis: Long,
    val lastDropdownUpdatedAtMillis: Long,
    val threadStates: Map<String, AdminThreadSummaryBaseline>
)

data class AdminSectionSnapshotInput(
    val customers: List<LocalCustomerRecord>,
    val winners: List<AdminGameWinnerRecord>,
    val prizes: List<PrizeVoucherRecord>,
    val threads: List<AdminChatThread>,
    val ads: List<AdCampaign>,
    val wheelUpdatedAtMillis: Long,
    val dropdownUpdatedAtMillis: Long,
    val dbOpsLogs: List<DbOperationLogEntity>,
    val pendingSyncCount: Int,
    val archivedWeekIds: List<String> = emptyList()
)

data class AdminSectionActivityDiffResult(
    val nextBaseline: AdminSectionActivityBaseline,
    val nextUnseenCounts: Map<AdminDashboardTab, Int>,
    val notifications: List<AdminScreenNotification>
)

object AdminSectionAlertsMath {

    fun emptyUnseenCounts(): Map<AdminDashboardTab, Int> =
        AdminDashboardTab.entries.associateWith { 0 }

    fun sanitizeUnseenCounts(raw: Map<String, Int>): Map<AdminDashboardTab, Int> {
        val base = emptyUnseenCounts().toMutableMap()
        raw.forEach { (key, value) ->
            val tab = AdminControlHubMath.wireIdToTab(key) ?: return@forEach
            if (value > 0) {
                base[tab] = value.coerceIn(0, 9999)
            }
        }
        return base
    }

    const val MAX_LOG_ENTRIES = 150

    fun totalUnseenCount(counts: Map<AdminDashboardTab, Int>): Int =
        counts.entries
            .filter { it.key != AdminDashboardTab.NOTIFICATIONS }
            .sumOf { it.value.coerceAtLeast(0) }

    fun clearSectionUnseenCount(
        counts: Map<AdminDashboardTab, Int>,
        tab: AdminDashboardTab
    ): Map<AdminDashboardTab, Int> {
        if (tab == AdminDashboardTab.INBOX) {
            return counts
        }
        if ((counts[tab] ?: 0) == 0) return counts
        return counts.toMutableMap().apply { put(tab, 0) }
    }

    fun resetAllUnseenCounts(): Map<AdminDashboardTab, Int> = emptyUnseenCounts()

    fun appendLogEntries(
        existing: List<AdminNotificationLogEntry>,
        incoming: List<AdminScreenNotification>,
        maxEntries: Int = MAX_LOG_ENTRIES
    ): List<AdminNotificationLogEntry> {
        if (incoming.isEmpty()) return existing
        val cap = maxEntries.coerceIn(1, 500)
        val incomingEntries = incoming.map { n ->
            AdminNotificationLogEntry(
                id = n.id,
                tab = n.tab,
                sectionTitle = n.sectionTitle,
                headline = n.headline,
                summary = n.summary,
                deltaCount = n.deltaCount.coerceAtLeast(1),
                createdAtMillis = n.createdAtMillis,
                isRead = false
            )
        }
        val seen = LinkedHashSet<String>()
        val merged = mutableListOf<AdminNotificationLogEntry>()
        for (item in incomingEntries + existing) {
            if (item.id.isBlank() || !seen.add(item.id)) continue
            merged.add(item)
        }
        return merged.sortedByDescending { it.createdAtMillis }.take(cap)
    }

    fun countUnreadLog(entries: List<AdminNotificationLogEntry>): Int =
        entries.count { !it.isRead }

    fun markLogEntryRead(
        entries: List<AdminNotificationLogEntry>,
        entryId: String
    ): List<AdminNotificationLogEntry> =
        entries.map { item -> if (item.id == entryId && !item.isRead) item.copy(isRead = true) else item }

    fun markSectionLogRead(
        entries: List<AdminNotificationLogEntry>,
        tab: AdminDashboardTab
    ): List<AdminNotificationLogEntry> =
        entries.map { item -> if (item.tab == tab && !item.isRead) item.copy(isRead = true) else item }

    fun markAllLogRead(
        entries: List<AdminNotificationLogEntry>
    ): List<AdminNotificationLogEntry> =
        entries.map { item -> if (!item.isRead) item.copy(isRead = true) else item }

    private fun buildBaseline(input: AdminSectionSnapshotInput): AdminSectionActivityBaseline {
        val threadsMap = input.threads.associate { t ->
            t.uid to AdminThreadSummaryBaseline(
                unreadByAdmin = t.unreadByAdmin.toInt().coerceAtLeast(0),
                updatedAtMillis = t.updatedAtMillis.coerceAtLeast(0L)
            )
        }
        return AdminSectionActivityBaseline(
            initialized = true,
            knownCustomerUids = input.customers.map { it.uid }.toSet(),
            knownWinnerIds = input.winners.map { it.id }.toSet(),
            knownPrizeIds = input.prizes.map { it.id }.toSet(),
            knownAdIds = input.ads.map { it.id }.toSet(),
            knownDbLogIds = input.dbOpsLogs.map { it.id }.toSet(),
            knownArchivedWeekIds = input.archivedWeekIds.toSet(),
            lastPendingSyncCount = input.pendingSyncCount.coerceAtLeast(0),
            lastWheelUpdatedAtMillis = input.wheelUpdatedAtMillis.coerceAtLeast(0L),
            lastDropdownUpdatedAtMillis = input.dropdownUpdatedAtMillis.coerceAtLeast(0L),
            threadStates = threadsMap
        )
    }

    fun diffActivity(
        prevBaseline: AdminSectionActivityBaseline?,
        prevUnseenCounts: Map<AdminDashboardTab, Int>,
        input: AdminSectionSnapshotInput,
        activeTab: AdminDashboardTab?,
        isAdminSectionOpen: Boolean,
        nowMillis: Long = System.currentTimeMillis()
    ): AdminSectionActivityDiffResult {
        val nextBaseline = buildBaseline(input)
        val unreadInboxTotal = input.threads.sumOf { it.unreadByAdmin.toInt().coerceAtLeast(0) }
        val nextCounts = emptyUnseenCounts().toMutableMap().apply {
            prevUnseenCounts.forEach { (tab, count) ->
                put(tab, count.coerceAtLeast(0))
            }
            put(AdminDashboardTab.INBOX, unreadInboxTotal)
        }

        if (isAdminSectionOpen && activeTab != null && activeTab != AdminDashboardTab.INBOX) {
            nextCounts[activeTab] = 0
        }

        if (prevBaseline == null || !prevBaseline.initialized) {
            return AdminSectionActivityDiffResult(
                nextBaseline = nextBaseline,
                nextUnseenCounts = nextCounts,
                notifications = emptyList()
            )
        }

        val notifications = mutableListOf<AdminScreenNotification>()

        fun isViewing(tab: AdminDashboardTab): Boolean =
            isAdminSectionOpen && activeTab == tab

        fun pushNotification(
            tab: AdminDashboardTab,
            headline: String,
            summary: String,
            deltaCount: Int
        ) {
            val meta = AdminControlHubMath.sectionMeta(tab)
            notifications.add(
                AdminScreenNotification(
                    id = "${meta.wireId}_${nowMillis}_$deltaCount",
                    tab = tab,
                    sectionTitle = meta.shortTitle,
                    headline = headline,
                    summary = summary,
                    deltaCount = deltaCount,
                    createdAtMillis = nowMillis
                )
            )
        }

        // 1. Inbox support threads
        val incomingThreads = input.threads.filter { t ->
            val unread = t.unreadByAdmin.toInt().coerceAtLeast(0)
            if (unread <= 0) return@filter false
            val oldState = prevBaseline.threadStates[t.uid]
                ?: return@filter true
            unread > oldState.unreadByAdmin || t.updatedAtMillis > oldState.updatedAtMillis
        }
        if (incomingThreads.isNotEmpty() && !isViewing(AdminDashboardTab.INBOX)) {
            val newest = incomingThreads.maxByOrNull { it.updatedAtMillis } ?: incomingThreads.first()
            val extraSuffix = if (incomingThreads.size > 1) " (+${incomingThreads.size - 1} محادثات أخرى)" else ""
            val msgSnippet = newest.lastMessage.ifBlank { "رسالة دعم جديدة" }.take(56)
            pushNotification(
                tab = AdminDashboardTab.INBOX,
                headline = "رسالة جديدة في صندوق الدعم",
                summary = "${newest.userName.ifBlank { "عميل" }}: $msgSnippet$extraSuffix",
                deltaCount = incomingThreads.size
            )
        }

        // 2. Customers
        val newCustomers = input.customers.filter { it.uid !in prevBaseline.knownCustomerUids }
        if (newCustomers.isNotEmpty() && !isViewing(AdminDashboardTab.USERS)) {
            nextCounts[AdminDashboardTab.USERS] = (nextCounts[AdminDashboardTab.USERS] ?: 0) + newCustomers.size
            val latest = newCustomers.first()
            pushNotification(
                tab = AdminDashboardTab.USERS,
                headline = if (newCustomers.size > 1) "${newCustomers.size} عملاء جدد" else "عميل جديد مسجّل",
                summary = latest.fullName.ifBlank { latest.phone.ifBlank { "انضمام عميل جديد للشبكة" } },
                deltaCount = newCustomers.size
            )
        }

        // 3. Wheel Winners
        val newWinners = input.winners.filter { it.id !in prevBaseline.knownWinnerIds }
        if (newWinners.isNotEmpty() && !isViewing(AdminDashboardTab.WINNERS)) {
            nextCounts[AdminDashboardTab.WINNERS] = (nextCounts[AdminDashboardTab.WINNERS] ?: 0) + newWinners.size
            val latest = newWinners.first()
            pushNotification(
                tab = AdminDashboardTab.WINNERS,
                headline = if (newWinners.size > 1) "${newWinners.size} فائزين جدد في بطائق نيترو" else "فائز جديد في بطائق نيترو",
                summary = "${latest.userName.ifBlank { "مشترك" }} • ${latest.prizeProfile}",
                deltaCount = newWinners.size
            )
        }

        // 4. Wheel Control Governance
        if (
            input.wheelUpdatedAtMillis > 0L &&
            input.wheelUpdatedAtMillis > prevBaseline.lastWheelUpdatedAtMillis &&
            !isViewing(AdminDashboardTab.WHEEL_CONTROL)
        ) {
            nextCounts[AdminDashboardTab.WHEEL_CONTROL] = (nextCounts[AdminDashboardTab.WHEEL_CONTROL] ?: 0) + 1
            pushNotification(
                tab = AdminDashboardTab.WHEEL_CONTROL,
                headline = "تحديث في إعدادات بطائق نيترو",
                summary = "تم تعديل نسب الفوز أو شرائح الكروت أو نسبة الخدش",
                deltaCount = 1
            )
        }

        // 5. Prize Inventory
        val newPrizes = input.prizes.filter { it.id !in prevBaseline.knownPrizeIds }
        if (newPrizes.isNotEmpty() && !isViewing(AdminDashboardTab.PRIZES)) {
            nextCounts[AdminDashboardTab.PRIZES] = (nextCounts[AdminDashboardTab.PRIZES] ?: 0) + newPrizes.size
            pushNotification(
                tab = AdminDashboardTab.PRIZES,
                headline = "تحديث في مخزون الجوائز",
                summary = "تمت إضافة ${newPrizes.size} كرت جائزة جديد",
                deltaCount = newPrizes.size
            )
        }

        // 6. Ads Control
        val newAds = input.ads.filter { it.id !in prevBaseline.knownAdIds }
        if (newAds.isNotEmpty() && !isViewing(AdminDashboardTab.ADS)) {
            nextCounts[AdminDashboardTab.ADS] = (nextCounts[AdminDashboardTab.ADS] ?: 0) + newAds.size
            pushNotification(
                tab = AdminDashboardTab.ADS,
                headline = "حملة جديدة في الإعلانات",
                summary = newAds.first().title.ifBlank { "تمت إضافة حملة إعلانية جديدة" },
                deltaCount = newAds.size
            )
        }

        // 7. Dropdown Content
        if (
            input.dropdownUpdatedAtMillis > 0L &&
            input.dropdownUpdatedAtMillis > prevBaseline.lastDropdownUpdatedAtMillis &&
            !isViewing(AdminDashboardTab.DROPDOWN_CONTENT)
        ) {
            nextCounts[AdminDashboardTab.DROPDOWN_CONTENT] = (nextCounts[AdminDashboardTab.DROPDOWN_CONTENT] ?: 0) + 1
            pushNotification(
                tab = AdminDashboardTab.DROPDOWN_CONTENT,
                headline = "تحديث بيانات القائمة المنسدلة",
                summary = "تم تحديث الأسعار أو أماكن البيع أو معلومات الشبكة",
                deltaCount = 1
            )
        }

        // 8. Database & Sync Control
        val newDbLogs = input.dbOpsLogs.filter { it.id !in prevBaseline.knownDbLogIds }
        val pendingIncrease = (input.pendingSyncCount - prevBaseline.lastPendingSyncCount).coerceAtLeast(0)
        val dbDelta = newDbLogs.size + pendingIncrease
        if (dbDelta > 0 && !isViewing(AdminDashboardTab.DATABASE)) {
            nextCounts[AdminDashboardTab.DATABASE] = (nextCounts[AdminDashboardTab.DATABASE] ?: 0) + dbDelta
            pushNotification(
                tab = AdminDashboardTab.DATABASE,
                headline = "نشاط جديد في القاعدة والمزامنة",
                summary = newDbLogs.firstOrNull()?.details?.ifBlank { null }
                    ?: "يوجد ${input.pendingSyncCount} عنصر بانتظار المزامنة",
                deltaCount = dbDelta
            )
        }

        // 9. Weekly Top Consumers Archive
        val newArchivedWeeks = input.archivedWeekIds.filter { it !in prevBaseline.knownArchivedWeekIds }
        if (newArchivedWeeks.isNotEmpty() && !isViewing(AdminDashboardTab.TOP_CONSUMERS)) {
            nextCounts[AdminDashboardTab.TOP_CONSUMERS] =
                (nextCounts[AdminDashboardTab.TOP_CONSUMERS] ?: 0) + newArchivedWeeks.size
            pushNotification(
                tab = AdminDashboardTab.TOP_CONSUMERS,
                headline = if (newArchivedWeeks.size > 1) {
                    "اعتماد ${newArchivedWeeks.size} أسابيع لأفضل العملاء"
                } else {
                    "تم اعتماد الفائز الأسبوعي الجديد"
                },
                summary = "أسبوع ${newArchivedWeeks.first()} محفوظ في السجل التاريخي",
                deltaCount = newArchivedWeeks.size
            )
        }

        return AdminSectionActivityDiffResult(
            nextBaseline = nextBaseline,
            nextUnseenCounts = nextCounts,
            notifications = notifications
        )
    }
}
