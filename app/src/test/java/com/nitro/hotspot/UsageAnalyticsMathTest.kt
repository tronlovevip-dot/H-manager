package com.nitro.hotspot

import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.UsagePeriodFilter
import com.nitro.hotspot.utils.UsageAnalyticsMath
import com.nitro.hotspot.utils.UsageDeltaCheckpoint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UsageAnalyticsMathTest {

    @Test
    fun `parseMikrotikApiStatusJson parses api_status payload reliably`() {
        val raw = """
            <html><body>
            {"logged_in": true, "username": "WIN2026GIFT", "mac": "AA:BB:CC:11:22:33",
             "bytes_in": 1048576, "bytes_out": 5242880, "remain_bytes": 1073741824,
             "uptime": "1h15m10s", "time_left": "2d4h0m0s"}
            </body></html>
        """.trimIndent()

        val status = UsageAnalyticsMath.parseMikrotikApiStatusJson(raw)
        assertNotNull(status)
        status!!
        assertTrue(status.loggedIn)
        assertEquals("WIN2026GIFT", status.username)
        assertEquals("AA:BB:CC:11:22:33", status.mac)
        assertEquals(6291456L, status.totalSessionBytes)
        assertEquals(1073741824L, status.remainBytes)
        assertEquals(4510L, status.uptimeSeconds)
        assertEquals(187200L, status.timeLeftSeconds)
        assertTrue(status.remainBytesProvided)
        assertTrue(status.timeLeftProvided)
    }

    @Test
    fun `parseMikrotikStatusPayload supports camelCase nice bytes unlimited values and nested html tables`() {
        val camelRaw = """
            {"loggedIn": true, "userName": "99887766", "remain_bytes_nice": "2.0 GiB", "timeLeft": "3h0m0s", "validity": "7 أيام"}
        """.trimIndent()
        val camel = UsageAnalyticsMath.parseMikrotikStatusPayload(camelRaw)
        assertNotNull(camel)
        camel!!
        assertEquals("99887766", camel.username)
        assertEquals(2L * 1024L * 1024L * 1024L, camel.remainBytes)
        assertEquals(10800L, camel.timeLeftSeconds)
        assertEquals("7 أيام", camel.validityRaw)
        assertTrue(camel.remainBytesProvided)
        assertTrue(camel.hasDataQuota)

        val unlimRaw = """
            {"logged_in": "yes", "username": "VIP100", "remain_bytes_total": "unlimited", "time_left": "غير محدود"}
        """.trimIndent()
        val unlim = UsageAnalyticsMath.parseMikrotikStatusPayload(unlimRaw)
        assertNotNull(unlim)
        unlim!!
        assertTrue(unlim.remainBytesProvided)
        assertFalse(unlim.hasDataQuota)
        assertTrue(unlim.hasUnlimitedDataExplicit)
        assertTrue(unlim.hasUnlimitedTimeExplicit)

        val htmlRaw = """
            <html><body>
              <table>
                <tr><td><span><b>رقم الكرت:</b></span></td><td>11223344</td></tr>
                <tr><td><span>الرصيد المتبقي</span></td><td>512 MiB</td></tr>
                <tr><td><span>الوقت المتبقي</span></td><td>1h30m</td></tr>
              </table>
              <a href="/logout">out</a>
            </body></html>
        """.trimIndent()
        val htmlParsed = UsageAnalyticsMath.parseMikrotikStatusPayload(htmlRaw)
        assertNotNull(htmlParsed)
        htmlParsed!!
        assertTrue(htmlParsed.loggedIn)
        assertEquals("11223344", htmlParsed.username)
        assertEquals(512L * 1024L * 1024L, htmlParsed.remainBytes)
        assertEquals(5400L, htmlParsed.timeLeftSeconds)
        assertTrue(htmlParsed.remainBytesProvided)
        assertTrue(htmlParsed.timeLeftProvided)
    }

    @Test
    fun `computeUsageDelta handles normal increments, counter resets, and voucher switches`() {
        val prev = UsageDeltaCheckpoint(
            voucherCode = "CARD1001",
            lastTotalBytes = 5_000_000L,
            lastUptimeSeconds = 600L
        )

        // Normal poll growth
        val normal = UsageAnalyticsMath.computeUsageDelta(
            previous = prev,
            currentVoucher = "CARD1001",
            currentTotalBytes = 7_500_000L,
            currentUptimeSeconds = 630L
        )
        assertEquals(2_500_000L, normal.deltaBytes)
        assertEquals(30L, normal.deltaSeconds)
        assertFalse(normal.counterWasReset)
        assertFalse(normal.voucherSwitched)

        // Counter reset (router reboot / reconnect resets session counters below previous)
        val reset = UsageAnalyticsMath.computeUsageDelta(
            previous = normal.nextCheckpoint,
            currentVoucher = "CARD1001",
            currentTotalBytes = 120_000L,
            currentUptimeSeconds = 12L
        )
        assertEquals(120_000L, reset.deltaBytes)
        assertEquals(12L, reset.deltaSeconds)
        assertTrue(reset.counterWasReset)
        assertFalse(reset.voucherSwitched)

        // Voucher switched mid-day to a fresh card
        val switchedFresh = UsageAnalyticsMath.computeUsageDelta(
            previous = normal.nextCheckpoint,
            currentVoucher = "CARD2002",
            currentTotalBytes = 50_000L,
            currentUptimeSeconds = 10L
        )
        assertEquals(50_000L, switchedFresh.deltaBytes)
        assertEquals(10L, switchedFresh.deltaSeconds)
        assertTrue(switchedFresh.voucherSwitched)

        // Voucher switched to a previously used card (already has high uptime > 30s) -> sync baseline cleanly
        val switchedUsed = UsageAnalyticsMath.computeUsageDelta(
            previous = normal.nextCheckpoint,
            currentVoucher = "CARD9999",
            currentTotalBytes = 90_000_000L,
            currentUptimeSeconds = 3600L
        )
        assertEquals(0L, switchedUsed.deltaBytes)
        assertEquals(0L, switchedUsed.deltaSeconds)
        assertTrue(switchedUsed.voucherSwitched)
    }

    @Test
    fun `win voucher detector identifies WIN codes cleanly`() {
        assertTrue(UsageAnalyticsMath.isWinGiftVoucher("WIN554433"))
        assertTrue(UsageAnalyticsMath.isWinGiftVoucher("win_ramadan2026"))
        assertFalse(UsageAnalyticsMath.isWinGiftVoucher("WIN"))
        assertFalse(UsageAnalyticsMath.isWinGiftVoucher("77410293"))

        val extracted = UsageAnalyticsMath.extractWinVoucherCodes(
            "مبروك ربحت كرت هدية WIN998877 مجاناً"
        )
        assertEquals(listOf("WIN998877"), extracted)
    }

    @Test
    fun `filterRecordsByPeriod slices daily, weekly, and monthly windows`() {
        val now = 1795000000000L // Deterministic anchor timestamp
        val today = UsageAnalyticsMath.formatDateYmd(now)
        val threeDaysAgo = UsageAnalyticsMath.dateYmdDaysAgo(3, now)
        val fifteenDaysAgo = UsageAnalyticsMath.dateYmdDaysAgo(15, now)
        val fortyDaysAgo = UsageAnalyticsMath.dateYmdDaysAgo(40, now)

        val rows = listOf(
            DailyUsagePoint(fortyDaysAgo, "OLD", 100, 10),
            DailyUsagePoint(fifteenDaysAgo, "MID", 200, 20),
            DailyUsagePoint(threeDaysAgo, "WEEK", 300, 30),
            DailyUsagePoint(today, "TODAY", 400, 40)
        )

        val daily = UsageAnalyticsMath.filterRecordsByPeriod(rows, UsagePeriodFilter.DAILY, now)
        assertEquals(listOf(today), daily.map { it.date })

        val weekly = UsageAnalyticsMath.filterRecordsByPeriod(rows, UsagePeriodFilter.WEEKLY, now)
        assertEquals(listOf(threeDaysAgo, today), weekly.map { it.date })

        val monthly = UsageAnalyticsMath.filterRecordsByPeriod(rows, UsagePeriodFilter.MONTHLY, now)
        assertEquals(listOf(fifteenDaysAgo, threeDaysAgo, today), monthly.map { it.date })
    }
}
