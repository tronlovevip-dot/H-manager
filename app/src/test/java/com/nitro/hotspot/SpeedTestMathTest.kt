package com.nitro.hotspot

import com.nitro.hotspot.data.model.SpeedQualityTier
import com.nitro.hotspot.utils.SpeedTestMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SpeedTestMathTest {

    @Test
    fun calculateMbpsComputesExpectedThroughput() {
        // 1,250,000 bytes in 1000ms = 10,000,000 bits / 1s = 10.0 Mbps
        val mbps = SpeedTestMath.calculateMbps(bytes = 1_250_000L, durationMs = 1000L)
        assertEquals(10.0, mbps, 0.01)
    }

    @Test
    fun calculateJitterComputesMeanAdjacentDifference() {
        val jitter = SpeedTestMath.calculateJitterMs(listOf(10.0, 20.0, 15.0, 25.0))
        // diffs: |20-10|=10, |15-20|=5, |25-15|=10 -> avg = 25/3 = 8.3
        assertEquals(8.3, jitter, 0.1)
    }

    @Test
    fun mapMbpsToGaugeRatioIsMonotonicAndClamped() {
        val zero = SpeedTestMath.mapMbpsToGaugeRatio(0.0)
        val mid = SpeedTestMath.mapMbpsToGaugeRatio(10.0)
        val high = SpeedTestMath.mapMbpsToGaugeRatio(100.0)
        val over = SpeedTestMath.mapMbpsToGaugeRatio(500.0)

        assertEquals(0f, zero, 0.001f)
        assertTrue(mid in 0.4f..0.7f)
        assertEquals(1f, high, 0.001f)
        assertEquals(1f, over, 0.001f)
    }

    @Test
    fun classifySpeedQualityAssignsExpectedTiers() {
        assertEquals(
            SpeedQualityTier.ULTRA,
            SpeedTestMath.classifySpeedQuality(45.0, 22).tier
        )
        assertEquals(
            SpeedQualityTier.EXCELLENT,
            SpeedTestMath.classifySpeedQuality(16.0, 50).tier
        )
        assertEquals(
            SpeedQualityTier.SLOW,
            SpeedTestMath.classifySpeedQuality(0.8, 120).tier
        )
    }
}
