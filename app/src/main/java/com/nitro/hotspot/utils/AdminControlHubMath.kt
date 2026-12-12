package com.nitro.hotspot.utils

import com.nitro.hotspot.viewmodel.AdminDashboardTab

data class AdminControlSectionMeta(
    val tab: AdminDashboardTab,
    val wireId: String,
    val title: String,
    val shortTitle: String,
    val subtitle: String
)

data class AdminControlHubMetrics(
    val customersCount: Int,
    val winnersCount: Int,
    val activeTiersCount: Int,
    val availablePrizesCount: Int,
    val unreadThreadsCount: Int,
    val totalAdsCount: Int,
    val dropdownItemsCount: Int = 0,
    val pendingSyncCount: Int,
    val weeklyArchivedWeeksCount: Int = 0,
    val unreadNotificationsCount: Int = 0,
    val totalNotificationsCount: Int = 0
)

enum class AdminBackStep {
    CLEAR_THREAD,
    RETURN_TO_HUB,
    EXIT_TO_HOME
}

enum class TogglePinnedResultAction {
    PINNED,
    UNPINNED,
    LIMIT_REACHED
}

data class TogglePinnedTabResult(
    val next: List<AdminDashboardTab>,
    val changed: Boolean,
    val action: TogglePinnedResultAction
)

object AdminControlHubMath {

    const val MAX_PINNED_SECTIONS = 3

    val orderedSections: List<AdminControlSectionMeta> = listOf(
        AdminControlSectionMeta(
            tab = AdminDashboardTab.NOTIFICATIONS,
            wireId = "notifications",
            title = "التنبيهات والأحداث",
            shortTitle = "التنبيهات",
            subtitle = "سجل دائم لجميع التنبيهات والأحداث الجديدة بالأقسام مع زر التصفير"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.USERS,
            wireId = "customers",
            title = "العملاء",
            shortTitle = "العملاء",
            subtitle = "إدارة حسابات العملاء، التعديل، التعطيل، واستهلاك الكروت المشترك"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.WINNERS,
            wireId = "wheel-winners",
            title = "الفائزون وبطائق نيترو",
            shortTitle = "الفائزون",
            subtitle = "متابعة الفائزين، حالات تسليم الهدايا، وتصفية وتنظيف السجلات"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.WHEEL_CONTROL,
            wireId = "wheel-control",
            title = "إعدادات بطائق نيترو",
            shortTitle = "بطائق نيترو",
            subtitle = "تخصيص نسب الفوز، شرائح الكروت، ونسبة الخدش لبطائق نيترو"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.PRIZES,
            wireId = "prize-inventory",
            title = "مخزون الجوائز",
            shortTitle = "الجوائز",
            subtitle = "إضافة كروت الجوائز المشفرة وتتبع الكروت المتاحة والمصروفة"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.INBOX,
            wireId = "inbox",
            title = "صندوق الدعم",
            shortTitle = "الدعم",
            subtitle = "مراسلة العملاء والرد المباشر على تذاكر الدعم الفني"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.ADS,
            wireId = "ads-control",
            title = "الإعلانات والوسائط",
            shortTitle = "الإعلانات",
            subtitle = "إدارة الحملات الإعلانية، السلايدر، والتطبيقات المرفوعة للبوابة"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.DROPDOWN_CONTENT,
            wireId = "dropdown-content",
            title = "القائمة المنسدلة",
            shortTitle = "المنسدلة",
            subtitle = "تعديل أسعار الكروت، العروض، أماكن البيع، وإرشادات الشبكة والتواصل"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.DATABASE,
            wireId = "database-control",
            title = "إدارة القاعدة والمزامنة",
            shortTitle = "القاعدة",
            subtitle = "مراقبة التخزين المحلي، المزامنة الهجينة، النسخ الاحتياطي، والتنظيف"
        ),
        AdminControlSectionMeta(
            tab = AdminDashboardTab.TOP_CONSUMERS,
            wireId = "top-consumers",
            title = "أفضل العملاء والفائز الأسبوعي",
            shortTitle = "أفضل العملاء",
            subtitle = "ترتيب أكثر 10 عملاء استهلاكاً للإنترنت والفائز الأسبوعي التلقائي وسجل الأسابيع"
        )
    )

    private val metaByTab: Map<AdminDashboardTab, AdminControlSectionMeta> =
        orderedSections.associateBy { it.tab }

    private val tabByWireId: Map<String, AdminDashboardTab> =
        orderedSections.associate { it.wireId to it.tab }

    fun sectionMeta(tab: AdminDashboardTab): AdminControlSectionMeta =
        metaByTab[tab] ?: orderedSections.first()

    fun tabToWireId(tab: AdminDashboardTab): String = sectionMeta(tab).wireId

    fun wireIdToTab(raw: String): AdminDashboardTab? {
        val clean = raw.trim()
        return tabByWireId[clean]
            ?: AdminDashboardTab.entries.firstOrNull { it.name == clean }
    }

    fun sanitizePinnedTabs(
        rawIds: Iterable<String>,
        max: Int = MAX_PINNED_SECTIONS
    ): List<AdminDashboardTab> {
        val cap = max.coerceIn(0, MAX_PINNED_SECTIONS)
        val out = mutableListOf<AdminDashboardTab>()
        for (raw in rawIds) {
            val tab = wireIdToTab(raw) ?: continue
            if (tab !in out) {
                out.add(tab)
                if (out.size >= cap) break
            }
        }
        return out
    }

    fun sanitizePinnedTabList(
        tabs: List<AdminDashboardTab>,
        max: Int = MAX_PINNED_SECTIONS
    ): List<AdminDashboardTab> {
        val cap = max.coerceIn(0, MAX_PINNED_SECTIONS)
        return tabs.distinct().take(cap)
    }

    fun togglePinnedTab(
        current: List<AdminDashboardTab>,
        target: AdminDashboardTab,
        max: Int = MAX_PINNED_SECTIONS
    ): TogglePinnedTabResult {
        val cap = max.coerceIn(0, MAX_PINNED_SECTIONS)
        val sanitized = sanitizePinnedTabList(current, cap)
        if (target in sanitized) {
            return TogglePinnedTabResult(
                next = sanitized.filterNot { it == target },
                changed = true,
                action = TogglePinnedResultAction.UNPINNED
            )
        }
        if (sanitized.size >= cap) {
            return TogglePinnedTabResult(
                next = sanitized,
                changed = false,
                action = TogglePinnedResultAction.LIMIT_REACHED
            )
        }
        return TogglePinnedTabResult(
            next = sanitized + target,
            changed = true,
            action = TogglePinnedResultAction.PINNED
        )
    }

    fun metricLabel(tab: AdminDashboardTab, metrics: AdminControlHubMetrics): String = when (tab) {
        AdminDashboardTab.NOTIFICATIONS -> when {
            metrics.unreadNotificationsCount > 0 -> "${metrics.unreadNotificationsCount} تنبيه جديد"
            metrics.totalNotificationsCount > 0 -> "${metrics.totalNotificationsCount} سجل محفوظ"
            else -> "لا توجد تنبيهات"
        }
        AdminDashboardTab.USERS -> "${metrics.customersCount} عميل"
        AdminDashboardTab.WINNERS -> "${metrics.winnersCount} فائز"
        AdminDashboardTab.WHEEL_CONTROL -> "${metrics.activeTiersCount} شرائح مفعّلة"
        AdminDashboardTab.PRIZES -> "${metrics.availablePrizesCount} كرت متاح"
        AdminDashboardTab.INBOX -> if (metrics.unreadThreadsCount > 0) {
            "${metrics.unreadThreadsCount} غير مقروءة"
        } else {
            "محدّث"
        }
        AdminDashboardTab.ADS -> "${metrics.totalAdsCount} حملة"
        AdminDashboardTab.DROPDOWN_CONTENT -> "${metrics.dropdownItemsCount} عنصر"
        AdminDashboardTab.DATABASE -> if (metrics.pendingSyncCount > 0) {
            "${metrics.pendingSyncCount} معلق"
        } else {
            "متصل ومتزامن"
        }
        AdminDashboardTab.TOP_CONSUMERS -> if (metrics.weeklyArchivedWeeksCount > 0) {
            "${metrics.weeklyArchivedWeeksCount} أسبوع مؤرشف"
        } else {
            "ترتيب حي"
        }
    }

    fun resolveBackStep(
        hasSelectedThread: Boolean,
        isControlHubVisible: Boolean
    ): AdminBackStep = when {
        hasSelectedThread -> AdminBackStep.CLEAR_THREAD
        !isControlHubVisible -> AdminBackStep.RETURN_TO_HUB
        else -> AdminBackStep.EXIT_TO_HOME
    }
}
