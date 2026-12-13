package com.nitro.hotspot

import com.nitro.hotspot.data.repository.DefaultHotspotConfig
import com.nitro.hotspot.utils.WheelControlMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WheelControlMathTest {

    @Test
    fun parseArabicPackageBytes_handlesPackagesLargerThan2GbWithoutIntOverflow() {
        val gb = 1024L * 1024L * 1024L
        val mb = 1024L * 1024L

        assertEquals(700L * mb, WheelControlMath.parseArabicPackageBytes("700 ميجا"))
        assertEquals(1L * gb + 800L * mb, WheelControlMath.parseArabicPackageBytes("1 جيجا و 800 ميجا"))
        assertEquals(3L * gb + 700L * mb, WheelControlMath.parseArabicPackageBytes("3 جيجا و 700 ميجا"))
        assertEquals(9L * gb, WheelControlMath.parseArabicPackageBytes("9 جيجا"))
        assertEquals(37L * gb, WheelControlMath.parseArabicPackageBytes("37 جيجا"))
    }

    @Test
    fun parseArabicPackageSeconds_parsesHoursAndDaysAccurately() {
        assertEquals(7L * 3600L, WheelControlMath.parseArabicPackageSeconds("7 ساعات"))
        assertEquals(24L * 3600L, WheelControlMath.parseArabicPackageSeconds("24 ساعة"))
        assertEquals(360L * 3600L, WheelControlMath.parseArabicPackageSeconds("360 ساعة"))
        assertEquals(15L * 86_400L, WheelControlMath.parseArabicPackageSeconds("باقة ( 15 ) يوم"))
        assertEquals(30L * 86_400L, WheelControlMath.parseArabicPackageSeconds("باقة ( 30 ) يوم"))
    }

    @Test
    fun matchCardTierBySessionUsage_matchesLargePackagesSelfHealsIntMaxAndGuardsZeroTelemetry() {
        val tiers = WheelControlMath.buildDynamicCardTiersFromPortal(
            packages = DefaultHotspotConfig.config.packages
        )
        val gb = 1024L * 1024L * 1024L

        // Simulate corrupted Int.MAX_VALUE saved by older Android builds
        val corruptedTiers = tiers.map { tier ->
            if (tier.estimatedBytes > Int.MAX_VALUE.toLong()) {
                tier.copy(estimatedBytes = Int.MAX_VALUE.toLong())
            } else {
                tier
            }
        }

        val matched9Gb = WheelControlMath.matchCardTierBySessionUsage(
            totalCardBytes = 9L * gb,
            speedProfile = "2M/4M",
            cardTiers = corruptedTiers,
            allowUnmatchedFallback = false
        )
        assertNotNull(matched9Gb)
        assertTrue(matched9Gb!!.sizeLabel.contains("9 جيجا"))

        val matched37Gb = WheelControlMath.matchCardTierBySessionUsage(
            totalCardBytes = 37L * gb,
            speedProfile = "4M/8M",
            cardTiers = corruptedTiers,
            allowUnmatchedFallback = false
        )
        assertNotNull(matched37Gb)
        assertTrue(matched37Gb!!.sizeLabel.contains("37 جيجا"))

        // Time-only / unlimited-bytes card matches by duration (360 hours -> 2,500 riyal package)
        val matchedByTime = WheelControlMath.matchCardTierBySessionUsage(
            totalCardBytes = 0L,
            speedProfile = "2M/4M",
            cardTiers = tiers,
            totalCardSeconds = 360L * 3600L,
            allowUnmatchedFallback = false
        )
        assertNotNull(matchedByTime)
        assertTrue(matchedByTime!!.priceLabel.contains("2,500"))

        // Missing telemetry (0 bytes & 0 seconds) must NOT fall back to cheapest tier when guarded
        val noTelemetry = WheelControlMath.matchCardTierBySessionUsage(
            totalCardBytes = 0L,
            speedProfile = "1M/2M",
            cardTiers = tiers,
            totalCardSeconds = 0L,
            allowUnmatchedFallback = false
        )
        assertNull(noTelemetry)
    }
}
