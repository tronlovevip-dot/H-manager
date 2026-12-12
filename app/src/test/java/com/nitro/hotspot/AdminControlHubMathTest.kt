package com.nitro.hotspot

import com.nitro.hotspot.utils.AdminBackStep
import com.nitro.hotspot.utils.AdminControlHubMath
import com.nitro.hotspot.utils.AdminControlHubMetrics
import com.nitro.hotspot.utils.TogglePinnedResultAction
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AdminControlHubMathTest {

    @Test
    fun orderedSectionsCoverAllAdminTabsWithoutDuplicates() {
        val tabs = AdminControlHubMath.orderedSections.map { it.tab }
        assertEquals(AdminDashboardTab.entries.size, tabs.size)
        assertEquals(tabs.size, tabs.toSet().size)
        assertTrue(tabs.containsAll(AdminDashboardTab.entries))
        AdminControlHubMath.orderedSections.forEach { sec ->
            assertTrue(sec.title.isNotBlank())
            assertTrue(sec.shortTitle.isNotBlank())
            assertTrue(sec.wireId.isNotBlank())
            assertTrue(sec.subtitle.length > 8)
            assertEquals(sec.tab, AdminControlHubMath.wireIdToTab(sec.wireId))
        }
    }

    @Test
    fun sanitizeAndTogglePinnedTabsRespectMaxLimitOfThree() {
        val sanitized = AdminControlHubMath.sanitizePinnedTabs(
            listOf("inbox", "invalid-id", "customers", "inbox", "ads-control", "database-control")
        )
        assertEquals(
            listOf(AdminDashboardTab.INBOX, AdminDashboardTab.USERS, AdminDashboardTab.ADS),
            sanitized
        )

        val afterUnpin = AdminControlHubMath.togglePinnedTab(sanitized, AdminDashboardTab.USERS)
        assertTrue(afterUnpin.changed)
        assertEquals(TogglePinnedResultAction.UNPINNED, afterUnpin.action)
        assertEquals(listOf(AdminDashboardTab.INBOX, AdminDashboardTab.ADS), afterUnpin.next)

        val afterPin = AdminControlHubMath.togglePinnedTab(afterUnpin.next, AdminDashboardTab.WINNERS)
        assertTrue(afterPin.changed)
        assertEquals(TogglePinnedResultAction.PINNED, afterPin.action)
        assertEquals(3, afterPin.next.size)

        val blocked = AdminControlHubMath.togglePinnedTab(afterPin.next, AdminDashboardTab.DATABASE)
        assertFalse(blocked.changed)
        assertEquals(TogglePinnedResultAction.LIMIT_REACHED, blocked.action)
        assertEquals(afterPin.next, blocked.next)
    }

    @Test
    fun metricLabelFormatsEachMovedSectionAccurately() {
        val metrics = AdminControlHubMetrics(
            customersCount = 12,
            winnersCount = 5,
            activeTiersCount = 3,
            availablePrizesCount = 18,
            unreadThreadsCount = 4,
            totalAdsCount = 2,
            dropdownItemsCount = 27,
            pendingSyncCount = 0,
            weeklyArchivedWeeksCount = 4,
            unreadNotificationsCount = 3,
            totalNotificationsCount = 9
        )
        assertEquals("3 تنبيه جديد", AdminControlHubMath.metricLabel(AdminDashboardTab.NOTIFICATIONS, metrics))
        assertEquals(
            "9 سجل محفوظ",
            AdminControlHubMath.metricLabel(
                AdminDashboardTab.NOTIFICATIONS,
                metrics.copy(unreadNotificationsCount = 0)
            )
        )
        assertEquals(
            "لا توجد تنبيهات",
            AdminControlHubMath.metricLabel(
                AdminDashboardTab.NOTIFICATIONS,
                metrics.copy(unreadNotificationsCount = 0, totalNotificationsCount = 0)
            )
        )
        assertEquals("12 عميل", AdminControlHubMath.metricLabel(AdminDashboardTab.USERS, metrics))
        assertEquals("5 فائز", AdminControlHubMath.metricLabel(AdminDashboardTab.WINNERS, metrics))
        assertEquals("3 شرائح مفعّلة", AdminControlHubMath.metricLabel(AdminDashboardTab.WHEEL_CONTROL, metrics))
        assertEquals("18 كرت متاح", AdminControlHubMath.metricLabel(AdminDashboardTab.PRIZES, metrics))
        assertEquals("4 غير مقروءة", AdminControlHubMath.metricLabel(AdminDashboardTab.INBOX, metrics))
        assertEquals("2 حملة", AdminControlHubMath.metricLabel(AdminDashboardTab.ADS, metrics))
        assertEquals("27 عنصر", AdminControlHubMath.metricLabel(AdminDashboardTab.DROPDOWN_CONTENT, metrics))
        assertEquals("متصل ومتزامن", AdminControlHubMath.metricLabel(AdminDashboardTab.DATABASE, metrics))
        assertEquals("4 أسبوع مؤرشف", AdminControlHubMath.metricLabel(AdminDashboardTab.TOP_CONSUMERS, metrics))
    }

    @Test
    fun resolveBackStepFollowsThreadThenHubThenHomeOrder() {
        assertEquals(
            AdminBackStep.CLEAR_THREAD,
            AdminControlHubMath.resolveBackStep(hasSelectedThread = true, isControlHubVisible = false)
        )
        assertEquals(
            AdminBackStep.RETURN_TO_HUB,
            AdminControlHubMath.resolveBackStep(hasSelectedThread = false, isControlHubVisible = false)
        )
        assertEquals(
            AdminBackStep.EXIT_TO_HOME,
            AdminControlHubMath.resolveBackStep(hasSelectedThread = false, isControlHubVisible = true)
        )
    }
}
