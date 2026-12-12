package com.nitro.hotspot

import com.nitro.hotspot.utils.LuckGameLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LuckGameLogicTest {

    @Test
    fun parseCheckStatusResponse_extractsEligibilityProfileAndAttempts() {
        val raw = """
            {"eligible":true,"profile":"VIP-4M","total_attempts":5,"remaining_attempts":3,"message":"لديك 3 محاولات متاحة"}
        """.trimIndent()
        val parsed = LuckGameLogic.parseCheckStatusResponse(raw)
        assertNotNull(parsed)
        assertTrue(parsed!!.eligible)
        assertEquals("VIP-4M", parsed.profile)
        assertEquals(5, parsed.totalAttempts)
        assertEquals(3, parsed.remainingAttempts)
        assertEquals("لديك 3 محاولات متاحة", parsed.message)
    }

    @Test
    fun parsePlaySpinResponse_parsesWinAndLossOutcomesCleanly() {
        val winRaw = """
            {"is_winner":"true","free_voucher":"WIN998877","prize_profile":"1GB-GIFT","remaining_attempts":2,"message":"مبروك الفوز"}
        """.trimIndent()
        val winParsed = LuckGameLogic.parsePlaySpinResponse(winRaw)
        assertNotNull(winParsed)
        assertTrue(winParsed!!.isWinner)
        assertEquals("WIN998877", winParsed.freeVoucher)
        assertEquals("1GB-GIFT", winParsed.prizeProfile)
        assertEquals(2, winParsed.remainingAttempts)

        val loseRaw = """
            {"is_winner":false,"free_voucher":"","prize_profile":"","remaining_attempts":1,"message":"حظاً أوفر"}
        """.trimIndent()
        val loseParsed = LuckGameLogic.parsePlaySpinResponse(loseRaw)
        assertNotNull(loseParsed)
        assertFalse(loseParsed!!.isWinner)
        assertEquals("", loseParsed.freeVoucher)
        assertEquals(1, loseParsed.remainingAttempts)
    }

    @Test
    fun computeWheelTargetAngle_alwaysLandsOnMatchingWinOrLoseSlice() {
        var currentAngle = 17.5f
        for (seed in 0..15) {
            val winAngle = LuckGameLogic.computeWheelTargetAngle(
                currentAngleDeg = currentAngle,
                isWinner = true,
                extraSpins = 6,
                seed = seed
            )
            val winIdx = LuckGameLogic.pickWheelLandingSliceIndex(winAngle)
            assertTrue(
                "Expected winning slice for seed=$seed, got idx=$winIdx",
                LuckGameLogic.wheelSlices[winIdx].isWinSlice
            )
            currentAngle = winAngle

            val loseAngle = LuckGameLogic.computeWheelTargetAngle(
                currentAngleDeg = currentAngle,
                isWinner = false,
                extraSpins = 6,
                seed = seed
            )
            val loseIdx = LuckGameLogic.pickWheelLandingSliceIndex(loseAngle)
            assertFalse(
                "Expected losing slice for seed=$seed, got idx=$loseIdx",
                LuckGameLogic.wheelSlices[loseIdx].isWinSlice
            )
            currentAngle = loseAngle
        }
    }
}
