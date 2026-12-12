package com.nitro.hotspot

import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.UsageComparisonMode
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.utils.HybridSyncMath
import java.util.Calendar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UsageAnalyticsComparisonTest {

    @Test
    fun recordVerifiedLoginVoucher_deduplicatesSameSessionIdAndMasksCode() {
        val first = HybridSyncMath.recordVerifiedLoginVoucher(
            existingVouchers = emptyList(),
            existingSessions = emptyList(),
            voucherCode = "7712344812",
            speedProfile = "4M",
            sessionId = "sess_abc",
            bytesIn = 1_000L,
            bytesOut = 4_000L,
            remainBytes = 50_000L,
            nowMillis = 10_000L
        )
        assertFalse(first.isDuplicateSession)
        assertEquals("•••• 4812", first.recordedVoucher.maskedCode)
        assertEquals(UsedVoucherStatus.ACTIVE, first.recordedVoucher.status)
        assertEquals(1, first.recordedVoucher.sessionsCount)

        // Duplicate retry with exact same sessionId must NOT double count
        val retry = HybridSyncMath.recordVerifiedLoginVoucher(
            existingVouchers = first.updatedVouchers,
            existingSessions = first.updatedSessions,
            voucherCode = "7712344812",
            speedProfile = "4M",
            sessionId = "sess_abc",
            bytesIn = 1_000L,
            bytesOut = 4_000L,
            remainBytes = 50_000L,
            nowMillis = 10_500L
        )
        assertTrue(retry.isDuplicateSession)
        assertEquals(1, retry.updatedSessions.size)
        assertEquals(1, retry.updatedVouchers.first().sessionsCount)
    }

    @Test
    fun computeUnifiedUsageComparison_coversAll4ComparisonModes() {
        val cal = Calendar.getInstance().apply {
            set(2026, Calendar.MAY, 15, 12, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        val nowMs = cal.timeInMillis

        val records = listOf(
            DailyUsagePoint("2026-05-15", "V1", 1000L, 100L, downloadBytes = 800L, uploadBytes = 200L),
            DailyUsagePoint("2026-05-14", "V1", 2000L, 200L, downloadBytes = 1500L, uploadBytes = 500L),
            DailyUsagePoint("2026-05-06", "V1", 4000L, 300L, downloadBytes = 3000L, uploadBytes = 1000L),
            DailyUsagePoint("2026-04-10", "V1", 6000L, 500L, downloadBytes = 5000L, uploadBytes = 1000L)
        )

        val dayCmp = HybridSyncMath.computeUnifiedUsageComparison(
            records = records,
            mode = UsageComparisonMode.DAY_VS_DAY,
            dayA = "2026-05-15",
            dayB = "2026-05-14",
            nowMillis = nowMs
        )
        assertEquals(1000L, dayCmp.bytesA)
        assertEquals(2000L, dayCmp.bytesB)
        assertEquals(-1000L, dayCmp.deltaBytes)
        assertTrue(dayCmp.isSavingBytes)

        val weekCmp = HybridSyncMath.computeUnifiedUsageComparison(
            records = records,
            mode = UsageComparisonMode.WEEK_VS_WEEK,
            nowMillis = nowMs
        )
        assertEquals(3000L, weekCmp.bytesA)
        assertEquals(4000L, weekCmp.bytesB)

        val monthCmp = HybridSyncMath.computeUnifiedUsageComparison(
            records = records,
            mode = UsageComparisonMode.MONTH_VS_MONTH,
            monthA = "2026-05",
            monthB = "2026-04",
            nowMillis = nowMs
        )
        assertEquals(7000L, monthCmp.bytesA)
        assertEquals(6000L, monthCmp.bytesB)

        val customCmp = HybridSyncMath.computeUnifiedUsageComparison(
            records = records,
            mode = UsageComparisonMode.CUSTOM,
            customRangeA = "2026-05-14" to "2026-05-15",
            customRangeB = "2026-05-01" to "2026-05-10",
            nowMillis = nowMs
        )
        assertEquals(3000L, customCmp.bytesA)
        assertEquals(4000L, customCmp.bytesB)
    }
}
