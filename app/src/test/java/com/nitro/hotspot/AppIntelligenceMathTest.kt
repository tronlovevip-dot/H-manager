package com.nitro.hotspot

import com.nitro.hotspot.utils.AppIntelligenceMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppIntelligenceMathTest {

    @Test
    fun computeGrowthPercent_computesPositiveAndNegativeDelta() {
        assertEquals(50f, AppIntelligenceMath.computeGrowthPercent(150L, 100L)!!, 0.01f)
        assertEquals(-25f, AppIntelligenceMath.computeGrowthPercent(75L, 100L)!!, 0.01f)
        assertEquals(100f, AppIntelligenceMath.computeGrowthPercent(500L, 0L)!!, 0.01f)
        assertEquals(0f, AppIntelligenceMath.computeGrowthPercent(0L, 0L)!!, 0.01f)
    }

    @Test
    fun resolvePreviousWindowBounds_matchesDuration() {
        val start = 1_000_000_000L
        val end = 1_086_400_000L // +24h
        val (prevStart, prevEnd) = AppIntelligenceMath.resolvePreviousWindowBounds(start, end)
        assertEquals(start, prevEnd)
        assertEquals(end - start, prevEnd - prevStart)
    }

    @Test
    fun normalizeCustomRangeBounds_clampsStartAfterEndOrFuture() {
        val now = 2_000_000L
        val (s, e) = AppIntelligenceMath.normalizeCustomRangeBounds(
            startMillis = 2_500_000L,
            endMillis = 3_000_000L,
            nowMillis = now
        )
        assertEquals(now, e)
        assertTrue(s <= e)
    }

    @Test
    fun parseAndSerializePackageCsv_deduplicatesAndTrims() {
        val parsed = AppIntelligenceMath.parsePackageCsv(" com.whatsapp , com.youtube , com.whatsapp ")
        assertEquals(setOf("com.whatsapp", "com.youtube"), parsed)
        val csv = AppIntelligenceMath.toPackageCsv(listOf("a.b", " a.b ", "c.d"))
        assertEquals("a.b,c.d", csv)
    }
}
