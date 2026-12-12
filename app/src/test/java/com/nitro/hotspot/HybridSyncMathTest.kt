package com.nitro.hotspot

import com.nitro.hotspot.data.model.AdminGameWinnerRecord
import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.LegacyMigrationCounts
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.data.model.SyncRelayEnvelope
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.UsedVoucherRecord
import com.nitro.hotspot.data.model.UsedVoucherSessionRecord
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.data.model.WheelWinnerDeliveryFilter
import com.nitro.hotspot.data.model.WinnerCloudDeleteStatus
import com.nitro.hotspot.data.model.WinnerDualDeleteOutcome
import com.nitro.hotspot.data.model.WinnerTombstoneRecord
import com.nitro.hotspot.utils.HybridSyncMath
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HybridSyncMathTest {

    @Test
    fun computeDbCapEvaluation_flagsNearLimitAndOverLimitAt900Mb() {
        val near = HybridSyncMath.computeDbCapEvaluation((800L * 1024L * 1024L))
        assertTrue(near.nearLimit)
        assertFalse(near.overLimit)

        val over = HybridSyncMath.computeDbCapEvaluation(HybridSyncMath.LOCAL_DB_MAX_BYTES + 1024L)
        assertTrue(over.nearLimit)
        assertTrue(over.overLimit)
        assertEquals(100f, over.percentUsed, 0.01f)
    }

    @Test
    fun buildOldest25PercentCleanupPlan_preservesActiveVoucherAndOpenSession() {
        val daily = listOf(
            DailyUsagePoint("2026-01-01", "OLD1111", 500_000L, 1200L),
            DailyUsagePoint("2026-01-02", "OLD1111", 600_000L, 1500L),
            DailyUsagePoint("2026-01-05", "ACT9999", 900_000L, 2000L)
        )
        val vouchers = listOf(
            UsedVoucherRecord(
                id = "uv_old",
                voucherCode = "OLD1111",
                maskedCode = "•••• 1111",
                status = UsedVoucherStatus.ENDED,
                firstLoginAtMillis = 1_000L,
                lastUsedAtMillis = 2_000L,
                totalBytesUsed = 1_100_000L
            ),
            UsedVoucherRecord(
                id = "uv_active",
                voucherCode = "ACT9999",
                maskedCode = "•••• 9999",
                status = UsedVoucherStatus.ACTIVE,
                firstLoginAtMillis = 3_000L,
                lastUsedAtMillis = 4_000L,
                totalBytesUsed = 900_000L
            )
        )
        val sessions = listOf(
            UsedVoucherSessionRecord(
                sessionId = "s_closed",
                voucherCode = "OLD1111",
                loginAtMillis = 1_500L,
                endedAtMillis = 2_000L,
                bytesUsed = 100_000L
            ),
            UsedVoucherSessionRecord(
                sessionId = "s_open",
                voucherCode = "ACT9999",
                loginAtMillis = 3_500L,
                endedAtMillis = null,
                bytesUsed = 200_000L
            )
        )

        val plan = HybridSyncMath.buildOldest25PercentCleanupPlan(
            totalDbBytes = 2_000L,
            activeVoucherCode = "ACT9999",
            dailyUsage = daily,
            usedVouchers = vouchers,
            voucherSessions = sessions,
            forceAtLeastOneIfEligible = true
        )

        assertTrue(plan.deletedRecordsCount >= 1)
        assertFalse("uv_active" in plan.usedVoucherIdsToDelete)
        assertFalse("s_open" in plan.sessionIdsToDelete)
        assertTrue(plan.aggregatedTotalBytes >= 500_000L)
    }

    @Test
    fun shouldAcceptIncomingRelayEvent_blocksDuplicatesStaleEpochAndExpired() {
        val base = SyncRelayEnvelope(
            eventId = "evt_1",
            senderUid = "u1",
            senderDeviceId = "d1",
            recipientUid = "MT_ADMIN",
            eventType = SyncRelayEventType.CUSTOMER_UPSERT,
            entityId = "u1",
            sequenceNumber = 1L,
            resetEpoch = 2L,
            payloadJson = "{}",
            createdAtMillis = 1_000L,
            expiresAtMillis = 5_000L
        )

        assertFalse(
            HybridSyncMath.shouldAcceptIncomingRelayEvent(
                event = base,
                activeResetEpoch = 2L,
                processedEventIds = setOf("evt_1"),
                nowMillis = 2_000L
            ).accept
        )
        assertEquals(
            "stale_epoch",
            HybridSyncMath.shouldAcceptIncomingRelayEvent(
                event = base.copy(eventId = "evt_2", resetEpoch = 1L),
                activeResetEpoch = 2L,
                processedEventIds = emptySet(),
                nowMillis = 2_000L
            ).reason
        )
        assertEquals(
            "expired",
            HybridSyncMath.shouldAcceptIncomingRelayEvent(
                event = base.copy(eventId = "evt_3"),
                activeResetEpoch = 2L,
                processedEventIds = emptySet(),
                nowMillis = 6_000L
            ).reason
        )
        assertTrue(
            HybridSyncMath.shouldAcceptIncomingRelayEvent(
                event = base.copy(eventId = "evt_4"),
                activeResetEpoch = 2L,
                processedEventIds = emptySet(),
                nowMillis = 2_000L
            ).accept
        )
    }

    @Test
    fun validateResetConfirmation_andLegacyIntegrityChecks() {
        assertFalse(HybridSyncMath.validateResetConfirmation("RESET", true, true).valid)
        assertFalse(HybridSyncMath.validateResetConfirmation("RESET NITRO DATABASE", false, true).valid)
        assertFalse(HybridSyncMath.validateResetConfirmation("RESET NITRO DATABASE", true, false).valid)
        assertTrue(HybridSyncMath.validateResetConfirmation("RESET NITRO DATABASE", true, true).valid)

        val pre = LegacyMigrationCounts(users = 5, gameWinners = 2, chatThreads = 3, chatMessages = 10)
        val badPost = LegacyMigrationCounts(users = 4, gameWinners = 2, chatThreads = 3, chatMessages = 10)
        val okPost = LegacyMigrationCounts(users = 5, gameWinners = 2, chatThreads = 3, chatMessages = 10)

        assertFalse(HybridSyncMath.verifyLegacyMigrationIntegrity(pre, badPost).matched)
        assertTrue(HybridSyncMath.verifyLegacyMigrationIntegrity(pre, okPost).matched)
    }

    @Test
    fun filterWheelOnlyWinners_andStatusCounts_respectLocalTzDateAndDeliveryStatus() {
        val tzPlus3 = TimeZone.getTimeZone("GMT+03:00")
        val dec2 = 1_733_133_600_000L // 2024-12-02 10:00 UTC
        val earlyLocalDec4 = 1_733_259_900_000L // 2024-12-03 21:05 UTC == 2024-12-04 00:05 GMT+3
        val dec5 = 1_733_395_200_000L // 2024-12-05 UTC

        val winners = listOf(
            AdminGameWinnerRecord(
                id = "w1",
                uid = "u1",
                userName = "أحمد",
                freeVoucher = "AA11",
                prizeProfile = "1GB",
                gameType = "WHEEL",
                wonAtMillis = dec2,
                deliveryStatus = "DELIVERED"
            ),
            AdminGameWinnerRecord(
                id = "w2",
                uid = "u1",
                userName = "أحمد",
                freeVoucher = "BB22",
                prizeProfile = "1GB",
                gameType = "WHEEL",
                wonAtMillis = earlyLocalDec4,
                deliveryStatus = "ASSIGNED"
            ),
            AdminGameWinnerRecord(
                id = "w3",
                uid = "u2",
                userName = "خالد",
                freeVoucher = "",
                prizeProfile = "1GB",
                gameType = "WHEEL",
                wonAtMillis = dec5,
                deliveryStatus = ""
            ),
            AdminGameWinnerRecord(
                id = "w4",
                uid = "u3",
                userName = "سهم",
                freeVoucher = "CC33",
                gameType = "ARROW",
                wonAtMillis = dec5,
                deliveryStatus = "DELIVERED"
            )
        )

        val counts = HybridSyncMath.computeWheelWinnerStatusCounts(
            winners = winners,
            timeZone = tzPlus3
        )
        assertEquals(3, counts.all)
        assertEquals(1, counts.delivered)
        assertEquals(1, counts.assigned)
        assertEquals(1, counts.outOfStock)

        val rangedCounts = HybridSyncMath.computeWheelWinnerStatusCounts(
            winners = winners,
            fromDateYmd = "2024-12-04",
            toDateYmd = "2024-12-05",
            timeZone = tzPlus3
        )
        assertEquals(2, rangedCounts.all)
        assertEquals(0, rangedCounts.delivered)
        assertEquals(1, rangedCounts.assigned)
        assertEquals(1, rangedCounts.outOfStock)

        val deliveredOnly = HybridSyncMath.filterWheelOnlyWinners(
            winners = winners,
            statusFilter = WheelWinnerDeliveryFilter.DELIVERED,
            timeZone = tzPlus3
        )
        assertEquals(1, deliveredOnly.size)
        assertEquals("w1", deliveredOnly[0].winner.id)
        assertEquals(1, deliveredOnly[0].priorWinsCount)
    }

    @Test
    fun mergeWinnerTombstones_dedupeSelection_andDualDeleteEvaluation_preventResurrection() {
        val doneTomb = WinnerTombstoneRecord(
            winId = "w1",
            deletedAtMillis = 2000L,
            deletedByUid = "mt-admin",
            cloudDeleteStatus = WinnerCloudDeleteStatus.DONE,
            attempts = 1
        )
        val stalePendingTomb = WinnerTombstoneRecord(
            winId = "w1",
            deletedAtMillis = 1000L,
            deletedByUid = "mt-admin",
            cloudDeleteStatus = WinnerCloudDeleteStatus.PENDING,
            attempts = 0,
            lastError = "offline"
        )
        val merged = HybridSyncMath.mergeWinnerTombstones(
            existing = listOf(doneTomb),
            incoming = listOf(stalePendingTomb)
        )
        assertEquals(1, merged.size)
        assertEquals(WinnerCloudDeleteStatus.DONE, merged[0].cloudDeleteStatus)

        val deduped = HybridSyncMath.dedupeWinnersById(
            winners = listOf(
                AdminGameWinnerRecord(id = "w1", userName = "محذوف", gameType = "WHEEL", wonAtMillis = 100L),
                AdminGameWinnerRecord(id = "w2", userName = "مكرر", gameType = "WHEEL", wonAtMillis = 200L),
                AdminGameWinnerRecord(id = "w2", userName = "مكرر", gameType = "WHEEL", wonAtMillis = 200L)
            ),
            tombstoneIds = merged.map { it.winId }.toSet()
        )
        assertEquals(listOf("w2"), deduped.map { it.id })

        val scoped = HybridSyncMath.reconcileVisibleWinnerSelection(
            selectedIds = setOf("w1", "w2", "w3"),
            visibleIds = listOf("w2", "w4")
        )
        assertEquals(setOf("w2"), scoped)

        val confirmed = HybridSyncMath.evaluateWinnerDualDeleteResult(2, true, 2, true, 2, 0, 0)
        assertEquals(WinnerDualDeleteOutcome.BOTH_CONFIRMED, confirmed.outcome)
        assertTrue(confirmed.messageAr.contains("القاعدة المحلية والسحابة معاً"))

        val offlinePending = HybridSyncMath.evaluateWinnerDualDeleteResult(2, true, 2, false, 0, 2, 0)
        assertEquals(WinnerDualDeleteOutcome.LOCAL_DONE_CLOUD_PENDING, offlinePending.outcome)
        assertFalse(offlinePending.messageAr.contains("القاعدة المحلية والسحابة معاً"))

        val cloudFail = HybridSyncMath.evaluateWinnerDualDeleteResult(2, true, 2, true, 1, 0, 1)
        assertEquals(WinnerDualDeleteOutcome.LOCAL_DONE_CLOUD_PENDING, cloudFail.outcome)

        val localFail = HybridSyncMath.evaluateWinnerDualDeleteResult(1, false, 0, true, 1, 0, 0)
        assertEquals(WinnerDualDeleteOutcome.CLOUD_DONE_LOCAL_FAILED, localFail.outcome)
    }

    @Test
    fun computeMultiUseVouchers_andSummarizePrizeDeletionTargets_computeSharesAccurately() {
        val customers = listOf(
            LocalCustomerRecord(uid = "u1", fullName = "الأول", email = "a@b.c", phone = "771"),
            LocalCustomerRecord(uid = "u2", fullName = "الثاني", email = "d@e.f", phone = "772")
        )
        val usages = listOf(
            CustomerVoucherUsageRecord(
                id = "u1__556677",
                uid = "u1",
                customerName = "الأول",
                voucherCode = "556677",
                maskedCode = "55••77",
                packageName = "باقة 4M",
                bytesUsed = 750L,
                secondsUsed = 300L
            ),
            CustomerVoucherUsageRecord(
                id = "u2__556677",
                uid = "u2",
                customerName = "الثاني",
                voucherCode = "556677",
                maskedCode = "55••77",
                packageName = "باقة 4M",
                bytesUsed = 250L,
                secondsUsed = 100L
            )
        )
        val groups = HybridSyncMath.computeMultiUseVouchers(customers, usages)
        assertEquals(1, groups.size)
        assertEquals(2, groups[0].participantsCount)
        assertEquals(75.0, groups[0].participants[0].bytesPercent, 0.1)
        assertEquals(75.0, groups[0].participants[0].secondsPercent, 0.1)
        assertEquals(25.0, groups[0].participants[1].bytesPercent, 0.1)

        val prizes = listOf(
            PrizeVoucherRecord(id = "p1", codeEncrypted = "e1", codeHash = "h1", maskedCode = "11", speedProfile = "2M", status = "AVAILABLE"),
            PrizeVoucherRecord(id = "p2", codeEncrypted = "e2", codeHash = "h2", maskedCode = "22", speedProfile = "2M", status = "ASSIGNED")
        )
        val summary = HybridSyncMath.summarizePrizeDeletionTargets(prizes, listOf("p1", "p2"))
        assertEquals(2, summary.total)
        assertEquals(1, summary.availableOrDisabled)
        assertEquals(1, summary.distributed)
    }
}
