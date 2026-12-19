package com.nitro.hotspot

import com.nitro.hotspot.alerts.LiveConnectionHealth
import com.nitro.hotspot.alerts.LiveMonitorRuntimeState
import com.nitro.hotspot.alerts.LiveTelemetrySnapshot
import com.nitro.hotspot.alerts.NitroLiveNotificationMath
import com.nitro.hotspot.alerts.SmartLiveNotificationSettings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NitroLiveNotificationMathTest {

    @Test
    fun pingTimeoutNeverMarksSessionDisconnected() {
        val singleFailure = NitroLiveNotificationMath.evaluateConnectionHealth(
            wifiConnected = true,
            hotspotLoggedIn = true,
            pingEnabled = true,
            pingMs = null,
            consecutivePingFailures = 1
        )
        assertEquals(LiveConnectionHealth.UNSTABLE, singleFailure)

        val repeatedFailures = NitroLiveNotificationMath.evaluateConnectionHealth(
            wifiConnected = true,
            hotspotLoggedIn = true,
            pingEnabled = true,
            pingMs = null,
            consecutivePingFailures = 4
        )
        assertEquals(LiveConnectionHealth.GATEWAY_UNREACHABLE, repeatedFailures)

        val wifiLost = NitroLiveNotificationMath.evaluateConnectionHealth(
            wifiConnected = false,
            hotspotLoggedIn = true,
            pingEnabled = true,
            pingMs = 12,
            consecutivePingFailures = 0
        )
        assertEquals(LiveConnectionHealth.DISCONNECTED, wifiLost)
    }

    @Test
    fun runtimeStateNeverShowsActiveWhenPermissionDenied() {
        val denied = NitroLiveNotificationMath.resolveRuntimeState(
            enabled = true,
            permissionGranted = false,
            wifiConnected = true,
            hotspotLoggedIn = true
        )
        assertEquals(LiveMonitorRuntimeState.PERMISSION_DENIED, denied)

        val active = NitroLiveNotificationMath.resolveRuntimeState(
            enabled = true,
            permissionGranted = true,
            wifiConnected = true,
            hotspotLoggedIn = true
        )
        assertEquals(LiveMonitorRuntimeState.ACTIVE, active)
    }

    @Test
    fun initialStaggerDistributes150ClientsAcrossWindow() {
        val buckets = IntArray(4)
        for (i in 1..150) {
            val stagger = NitroLiveNotificationMath.computeInitialStaggerDelayMs("device-$i")
            assertTrue(stagger in 0L until NitroLiveNotificationMath.INITIAL_STAGGER_MAX_MS)
            buckets[(stagger / 1000L).toInt()]++
        }
        buckets.forEach { count ->
            assertTrue("Expected even stagger distribution", count >= 15)
        }
    }

    @Test
    fun backoffAndScreenOffThrottlingWorkAsExpected() {
        assertEquals(
            10_000L,
            NitroLiveNotificationMath.computeNextPingDelayMs(
                consecutiveFailures = 0,
                screenInteractive = true,
                jitterUnit = 0.0
            )
        )
        assertEquals(
            18_000L,
            NitroLiveNotificationMath.computeNextPingDelayMs(
                consecutiveFailures = 2,
                screenInteractive = true,
                jitterUnit = 0.0
            )
        )
        assertEquals(
            30_000L,
            NitroLiveNotificationMath.computeNextPingDelayMs(
                consecutiveFailures = 0,
                screenInteractive = false,
                jitterUnit = 0.0
            )
        )
    }

    @Test
    fun validityIgnoresMikrotikPlaceholdersAndDefaultsToUnspecified() {
        assertEquals(
            "غير محددة",
            NitroLiveNotificationMath.resolveValidityLabel(
                explicitValidityRaw = "\$(validity)",
                expiresAtMillis = null,
                timeLeftSeconds = null,
                hasTimeLimit = false
            )
        )
        assertEquals(
            "30 يوماً",
            NitroLiveNotificationMath.resolveValidityLabel(
                explicitValidityRaw = "30 يوماً",
                expiresAtMillis = null,
                timeLeftSeconds = null,
                hasTimeLimit = false
            )
        )
    }

    @Test
    fun collapsedSummaryHonorsToggles() {
        val settings = SmartLiveNotificationSettings(
            enabled = true,
            pingEnabled = true,
            showBalance = true,
            showTimeLeft = false,
            showValidity = false
        )
        val snapshot = LiveTelemetrySnapshot(
            wifiConnected = true,
            hotspotLoggedIn = true,
            remainBytes = 1024L * 1024L * 512L,
            hasDataQuota = true,
            pingMs = 15,
            consecutivePingFailures = 0
        )
        val line = NitroLiveNotificationMath.buildCollapsedSummaryLine(
            settings = settings,
            snapshot = snapshot,
            health = LiveConnectionHealth.CONNECTED
        )
        assertEquals("15 ms  •  512 MB", line)
    }

    @Test
    fun pendingTelemetryShowsUnavailableInsteadOfUnlimitedAndFiltersPlaceholderVouchers() {
        assertEquals("", NitroLiveNotificationMath.sanitizeVoucherCode("متصل"))
        assertEquals("", NitroLiveNotificationMath.sanitizeVoucherCode("\$(username)"))
        assertEquals("", NitroLiveNotificationMath.maskVoucherForNotification("متصل"))
        assertEquals("1234••", NitroLiveNotificationMath.maskVoucherForNotification("12345678"))

        assertEquals(
            "غير متوفر",
            NitroLiveNotificationMath.formatSessionTimeLeftLabel(
                timeLeftSeconds = null,
                hasTimeLimit = false,
                telemetryKnown = false
            )
        )
        assertEquals(
            "مفتوح",
            NitroLiveNotificationMath.formatSessionTimeLeftLabel(
                timeLeftSeconds = null,
                hasTimeLimit = false,
                telemetryKnown = true
            )
        )
        assertEquals(
            "غير متوفر",
            NitroLiveNotificationMath.resolveValidityLabel(
                explicitValidityRaw = "غير محددة",
                expiresAtMillis = null,
                timeLeftSeconds = null,
                hasTimeLimit = false,
                telemetryKnown = false
            )
        )
    }

    @Test
    fun formatSpeedProfileLabelReturnsSelectedArabicSpeedName() {
        assertEquals("سرعة افتراضية", NitroLiveNotificationMath.formatSpeedProfileLabel(""))
        assertEquals("سرعة اقتصادية", NitroLiveNotificationMath.formatSpeedProfileLabel("1M/1M"))
        assertEquals("سرعة بطيئة", NitroLiveNotificationMath.formatSpeedProfileLabel("بطيئ/Slow Speed/1M-2M"))
        assertEquals("سرعة متوسطة", NitroLiveNotificationMath.formatSpeedProfileLabel("2M/4M"))
        assertEquals("سرعة عالية", NitroLiveNotificationMath.formatSpeedProfileLabel("عالي/High Speed/4M-8M"))
        assertEquals("سرعة بلا حدود", NitroLiveNotificationMath.formatSpeedProfileLabel("0M/0M"))
        assertEquals("خاص بالإدارة", NitroLiveNotificationMath.formatSpeedProfileLabel("خاص بالأدارة/Manager"))
    }
}
