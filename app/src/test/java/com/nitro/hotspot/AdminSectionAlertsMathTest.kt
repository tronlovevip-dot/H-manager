package com.nitro.hotspot

import com.nitro.hotspot.data.local.DbOperationLogEntity
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdminChatThread
import com.nitro.hotspot.data.model.AdminGameWinnerRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.utils.AdminSectionAlertsMath
import com.nitro.hotspot.utils.AdminSectionSnapshotInput
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AdminSectionAlertsMathTest {

    private fun baseInput(): AdminSectionSnapshotInput = AdminSectionSnapshotInput(
        customers = listOf(
            LocalCustomerRecord(
                uid = "c1",
                fullName = "أحمد",
                email = "ahmed@example.com",
                phone = "771111111"
            )
        ),
        winners = listOf(AdminGameWinnerRecord(id = "w1", userName = "سالم", prizeProfile = "1GB", wonAtMillis = 1000L)),
        prizes = listOf(
            PrizeVoucherRecord(
                id = "p1",
                codeEncrypted = "enc_p1",
                codeHash = "hash_p1",
                maskedCode = "12***90",
                speedProfile = "1GB",
                status = "AVAILABLE",
                createdAtMillis = 1000L
            )
        ),
        threads = listOf(
            AdminChatThread(
                uid = "t1",
                userName = "أحمد",
                userPhone = "771111111",
                lastMessage = "مرحباً",
                updatedAtMillis = 1000L,
                unreadByAdmin = 1L
            )
        ),
        ads = listOf(AdCampaign(id = "a1", title = "إعلان 1", updatedAtMillis = 1000L)),
        wheelUpdatedAtMillis = 1000L,
        dropdownUpdatedAtMillis = 1000L,
        dbOpsLogs = listOf(
            DbOperationLogEntity(
                id = "d1",
                operationType = "CLEANUP",
                reason = "manual",
                sizeBeforeBytes = 1024L,
                sizeAfterBytes = 1024L,
                freedBytes = 0L,
                deletedRecordsCount = 1,
                timestampMillis = 1000L,
                details = "تنظيف"
            )
        ),
        pendingSyncCount = 0,
        archivedWeekIds = listOf("2026-04-04")
    )

    @Test
    fun initialHydrationIsSilentWhilePreservingInboxUnreadCount() {
        val res = AdminSectionAlertsMath.diffActivity(
            prevBaseline = null,
            prevUnseenCounts = AdminSectionAlertsMath.emptyUnseenCounts(),
            input = baseInput(),
            activeTab = null,
            isAdminSectionOpen = false,
            nowMillis = 5000L
        )
        assertTrue(res.nextBaseline.initialized)
        assertTrue(res.notifications.isEmpty())
        assertEquals(1, res.nextUnseenCounts[AdminDashboardTab.INBOX])
        assertEquals(0, res.nextUnseenCounts[AdminDashboardTab.USERS])
        assertEquals(1, AdminSectionAlertsMath.totalUnseenCount(res.nextUnseenCounts))
    }

    @Test
    fun liveIncomingUpdatesAcrossSectionsIncrementCountersAndEmitNotifications() {
        val boot = AdminSectionAlertsMath.diffActivity(
            prevBaseline = null,
            prevUnseenCounts = AdminSectionAlertsMath.emptyUnseenCounts(),
            input = baseInput(),
            activeTab = null,
            isAdminSectionOpen = false,
            nowMillis = 5000L
        )

        val base = baseInput()
        val updated = base.copy(
            customers = base.customers + LocalCustomerRecord(
                uid = "c2",
                fullName = "محمد",
                email = "mohammed@example.com",
                phone = "772222222"
            ),
            winners = base.winners + AdminGameWinnerRecord(id = "w2", userName = "فهد", prizeProfile = "5GB", wonAtMillis = 7000L),
            prizes = base.prizes + listOf(
                PrizeVoucherRecord(
                    id = "p2",
                    codeEncrypted = "enc_p2",
                    codeHash = "hash_p2",
                    maskedCode = "22***88",
                    speedProfile = "5GB",
                    status = "AVAILABLE",
                    createdAtMillis = 7000L
                ),
                PrizeVoucherRecord(
                    id = "p3",
                    codeEncrypted = "enc_p3",
                    codeHash = "hash_p3",
                    maskedCode = "33***77",
                    speedProfile = "5GB",
                    status = "AVAILABLE",
                    createdAtMillis = 7100L
                )
            ),
            threads = listOf(
                AdminChatThread(
                    uid = "t1",
                    userName = "أحمد",
                    userPhone = "771111111",
                    lastMessage = "مشكلة بالكرت",
                    updatedAtMillis = 7500L,
                    unreadByAdmin = 2L
                )
            ),
            ads = base.ads + AdCampaign(id = "a2", title = "عرض رمضان", updatedAtMillis = 7600L),
            wheelUpdatedAtMillis = 7700L,
            dropdownUpdatedAtMillis = 7800L,
            dbOpsLogs = base.dbOpsLogs + DbOperationLogEntity(
                id = "d2",
                operationType = "BACKUP",
                reason = "manual",
                sizeBeforeBytes = 2048L,
                sizeAfterBytes = 1948L,
                freedBytes = 100L,
                deletedRecordsCount = 3,
                timestampMillis = 7900L,
                details = "نسخ احتياطي"
            ),
            pendingSyncCount = 2,
            archivedWeekIds = listOf("2026-04-04", "2026-04-11")
        )

        val step2 = AdminSectionAlertsMath.diffActivity(
            prevBaseline = boot.nextBaseline,
            prevUnseenCounts = boot.nextUnseenCounts,
            input = updated,
            activeTab = null,
            isAdminSectionOpen = false,
            nowMillis = 8000L
        )

        assertEquals(8, step2.notifications.size)
        assertTrue(step2.notifications.none { it.tab == AdminDashboardTab.DATABASE })
        assertEquals(2, step2.nextUnseenCounts[AdminDashboardTab.INBOX])
        assertEquals(1, step2.nextUnseenCounts[AdminDashboardTab.USERS])
        assertEquals(1, step2.nextUnseenCounts[AdminDashboardTab.WINNERS])
        assertEquals(2, step2.nextUnseenCounts[AdminDashboardTab.PRIZES])
        assertEquals(1, step2.nextUnseenCounts[AdminDashboardTab.ADS])
        assertEquals(1, step2.nextUnseenCounts[AdminDashboardTab.WHEEL_CONTROL])
        assertEquals(1, step2.nextUnseenCounts[AdminDashboardTab.DROPDOWN_CONTENT])
        assertEquals(0, step2.nextUnseenCounts[AdminDashboardTab.DATABASE])
        assertEquals(1, step2.nextUnseenCounts[AdminDashboardTab.TOP_CONSUMERS])

        val sanitizedCounts = AdminSectionAlertsMath.sanitizeUnseenCounts(
            mapOf("database-control" to 6, "customers" to 2)
        )
        assertEquals(0, sanitizedCounts[AdminDashboardTab.DATABASE])
        assertEquals(2, sanitizedCounts[AdminDashboardTab.USERS])
        assertEquals(2, AdminSectionAlertsMath.totalUnseenCount(sanitizedCounts))

        val afterOpenUsers = AdminSectionAlertsMath.clearSectionUnseenCount(
            step2.nextUnseenCounts,
            AdminDashboardTab.USERS
        )
        assertEquals(0, afterOpenUsers[AdminDashboardTab.USERS])
        assertEquals(2, afterOpenUsers[AdminDashboardTab.PRIZES])

        val log = AdminSectionAlertsMath.appendLogEntries(emptyList(), step2.notifications)
        assertEquals(8, log.size)
        assertEquals(8, AdminSectionAlertsMath.countUnreadLog(log))

        val afterSectionRead = AdminSectionAlertsMath.markSectionLogRead(log, AdminDashboardTab.USERS)
        assertEquals(7, AdminSectionAlertsMath.countUnreadLog(afterSectionRead))

        val afterAllRead = AdminSectionAlertsMath.markAllLogRead(afterSectionRead)
        assertEquals(0, AdminSectionAlertsMath.countUnreadLog(afterAllRead))

        val resetCounts = AdminSectionAlertsMath.resetAllUnseenCounts()
        assertEquals(0, AdminSectionAlertsMath.totalUnseenCount(resetCounts))
    }
}
