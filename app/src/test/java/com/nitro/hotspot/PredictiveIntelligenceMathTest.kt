package com.nitro.hotspot

import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.utils.AdminControlHubMetrics
import com.nitro.hotspot.utils.AdminPrioritySeverity
import com.nitro.hotspot.utils.PredictiveIntelligenceMath
import com.nitro.hotspot.utils.SessionRunwayRisk
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PredictiveIntelligenceMathTest {

    @Test
    fun extractSmartVoucherCodeHandlesArabicDigitsAndNoisyMessages() {
        assertEquals(
            "88441122",
            PredictiveIntelligenceMath.extractSmartVoucherCode("مرحباً، كرت نيترو الخاص بك هو ٨٨٤٤-١١٢٢ صالح لمدة أسبوع")
        )
        assertEquals(
            "7755009911",
            PredictiveIntelligenceMath.extractSmartVoucherCode("Code: 7755 0099 11 (NITRO 5G)")
        )
        assertEquals(
            "12345678",
            PredictiveIntelligenceMath.extractSmartVoucherCode("۱۲۳۴۵۶۷۸")
        )
        assertEquals("", PredictiveIntelligenceMath.extractSmartVoucherCode("   "))
    }

    @Test
    fun computeSessionRunwayDetectsCriticalBurnAndRecommendsDataSaver() {
        val mb = 1024L * 1024L
        val critical = PredictiveIntelligenceMath.computeSessionRunway(
            bytesIn = 100L * mb,
            bytesOut = 400L * mb,
            remainBytesTotal = 60L * mb,
            uptimeRaw = "1h0m0s",
            blockGoogleUpdates = false
        )
        assertEquals(SessionRunwayRisk.CRITICAL, critical.risk)
        assertTrue(critical.recommendDataSaver)
        assertTrue(critical.burnRateMbPerHour >= 499.0)
        assertNotNull(critical.estimatedHoursRemaining)

        val healthyProtected = PredictiveIntelligenceMath.computeSessionRunway(
            bytesIn = 20L * mb,
            bytesOut = 40L * mb,
            remainBytesTotal = 2000L * mb,
            uptimeRaw = "2h0m0s",
            blockGoogleUpdates = true
        )
        assertEquals(SessionRunwayRisk.HEALTHY, healthyProtected.risk)
        assertFalse(healthyProtected.recommendDataSaver)
    }

    @Test
    fun parsePackageSizeAndComputeForecastMatchesBestCoveringPackage() {
        assertEquals(2048.0, PredictiveIntelligenceMath.parsePackageSizeToMb("2 جيجا") ?: 0.0, 0.1)
        assertEquals(500.0, PredictiveIntelligenceMath.parsePackageSizeToMb("٥٠٠ ميجا") ?: 0.0, 0.1)
        assertEquals(1536.0, PredictiveIntelligenceMath.parsePackageSizeToMb("1.5 GB") ?: 0.0, 0.1)
        assertNull(PredictiveIntelligenceMath.parsePackageSizeToMb("غير محدود"))

        val mb = 1024L * 1024L
        val records = listOf(
            DailyUsagePoint(date = "2026-12-01", voucherCode = "A1", bytesUsed = 200L * mb, secondsUsed = 3600L),
            DailyUsagePoint(date = "2026-12-01", voucherCode = "A2", bytesUsed = 100L * mb, secondsUsed = 1800L),
            DailyUsagePoint(date = "2026-12-02", voucherCode = "A1", bytesUsed = 500L * mb, secondsUsed = 7200L)
        )
        val packages = listOf(
            PackageItem(title = "فئة 200", time = "يومين", size = "1 جيجا", speed = "2M", price = "200 ريال"),
            PackageItem(title = "فئة 500", time = "أسبوع", size = "3 جيجا", speed = "4M", price = "500 ريال"),
            PackageItem(title = "فئة 1000", time = "شهر", size = "10 جيجا", speed = "8M", price = "1000 ريال")
        )

        val forecast = PredictiveIntelligenceMath.computeUsageForecastAndPackageMatch(records, packages)
        assertTrue(forecast.hasData)
        assertEquals(2, forecast.activeDaysCount)
        assertEquals(400.0, forecast.avgDailyMb, 0.5)
        assertEquals(2800.0, forecast.projected7DaysMb, 1.0)
        assertEquals("2026-12-02", forecast.peakDate)
        assertEquals("فئة 500", forecast.recommendedPackage?.title)
    }

    @Test
    fun computeAdminPriorityAlertsPrioritizesCriticalStockThenUnreadThenSync() {
        val metrics = AdminControlHubMetrics(
            customersCount = 25,
            winnersCount = 4,
            activeTiersCount = 3,
            availablePrizesCount = 2,
            unreadThreadsCount = 3,
            totalAdsCount = 1,
            dropdownItemsCount = 12,
            pendingSyncCount = 5,
            weeklyArchivedWeeksCount = 2
        )
        val prizes = listOf(
            PrizeVoucherRecord("1", "enc", "h1", "11**22", "فئة 500", "AVAILABLE"),
            PrizeVoucherRecord("2", "enc", "h2", "33**44", "فئة 500", "AVAILABLE"),
            PrizeVoucherRecord("3", "enc", "h3", "55**66", "فئة 1000", "ASSIGNED")
        )

        val alerts = PredictiveIntelligenceMath.computeAdminPriorityAlerts(metrics, prizes, lowStockThreshold = 3)
        assertEquals(3, alerts.size)
        assertEquals(AdminPrioritySeverity.CRITICAL, alerts[0].severity)
        assertEquals(AdminDashboardTab.PRIZES, alerts[0].targetTab)
        assertEquals(AdminPrioritySeverity.WARNING, alerts[1].severity)
        assertEquals(AdminDashboardTab.INBOX, alerts[1].targetTab)
        assertEquals(AdminPrioritySeverity.INFO, alerts[2].severity)
        assertEquals(AdminDashboardTab.DATABASE, alerts[2].targetTab)
    }
}
