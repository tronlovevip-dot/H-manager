package com.nitro.hotspot

import com.nitro.hotspot.alerts.SmartAlertConfig
import com.nitro.hotspot.alerts.SmartAlertEngine
import com.nitro.hotspot.alerts.SmartAlertEvaluationCandidate
import com.nitro.hotspot.data.model.SmartAlertSeverity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SmartAlertEngineTest {

    @Test
    fun evaluateRates_triggersRapidDrainWhenExceedingSpikeMultiplier() {
        val config = SmartAlertConfig(
            enabled = true,
            thresholdMb = 200.0,
            windowMinutes = 15,
            sensitivity = "medium",
            cooldownMinutes = 15
        )
        val alerts = SmartAlertEngine.evaluateRates(
            candidates = listOf(
                SmartAlertEvaluationCandidate(
                    packageName = "com.google.android.youtube",
                    appName = "YouTube",
                    currentBytes = 500L * 1024L * 1024L,
                    previousBytes = 100L * 1024L * 1024L
                )
            ),
            config = config,
            elapsedMinutes = 5.0,
            lastAlertTimestampByPackage = emptyMap(),
            nowMillis = 1_000_000L
        )
        assertEquals(1, alerts.size)
        assertEquals(SmartAlertSeverity.RAPID_DRAIN, alerts.first().severity)
    }

    @Test
    fun evaluateRates_respectsCooldownAndExclusions() {
        val now = 2_000_000L
        val config = SmartAlertConfig(
            enabled = true,
            thresholdMb = 100.0,
            windowMinutes = 15,
            sensitivity = "medium",
            cooldownMinutes = 20,
            excludedPackages = setOf("com.excluded.app")
        )
        val alerts = SmartAlertEngine.evaluateRates(
            candidates = listOf(
                SmartAlertEvaluationCandidate("com.excluded.app", "Excluded", 500L * 1048576L, 0L),
                SmartAlertEvaluationCandidate("com.cooled.down", "Cooled", 500L * 1048576L, 0L)
            ),
            config = config,
            elapsedMinutes = 5.0,
            lastAlertTimestampByPackage = mapOf("com.cooled.down" to (now - 5L * 60_000L)),
            nowMillis = now
        )
        assertTrue(alerts.isEmpty())
    }

    @Test
    fun evaluateQuotaWarning_triggersWhenBelowThresholdAndSuppressesWithinCooldown() {
        val now = 5_000_000L
        val triggered = SmartAlertEngine.evaluateQuotaWarning(
            remainBytes = 150L * 1048576L,
            totalBytesUsedPlusRemain = 1000L * 1048576L,
            quotaWarningPercent = 20,
            lastQuotaAlertAtMillis = 0L,
            cooldownMinutes = 15,
            nowMillis = now
        )
        assertNotNull(triggered)
        assertEquals(SmartAlertSeverity.QUOTA_LOW, triggered?.severity)

        val suppressed = SmartAlertEngine.evaluateQuotaWarning(
            remainBytes = 150L * 1048576L,
            totalBytesUsedPlusRemain = 1000L * 1048576L,
            quotaWarningPercent = 20,
            lastQuotaAlertAtMillis = now - 5L * 60_000L,
            cooldownMinutes = 15,
            nowMillis = now
        )
        assertNull(suppressed)
    }

    @Test
    fun evaluateUnexpectedDisconnectExpiration_returnsNullForUnlimitedWithoutHint() {
        val alert = SmartAlertEngine.evaluateUnexpectedDisconnectExpiration(
            voucherCode = "OPEN88",
            consumedBytes = 350L * 1024L * 1024L,
            remainBytes = 0L,
            hasDataQuota = false,
            hasTimeLimit = false,
            timeLeftSeconds = 0L,
            expirationHint = null,
            nowMillis = 6_000_000L
        )
        assertNull(alert)
    }
}
