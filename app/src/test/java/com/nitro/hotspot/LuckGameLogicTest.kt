package com.nitro.hotspot

import com.nitro.hotspot.data.model.GiftBoxPrizeStatus
import com.nitro.hotspot.data.model.NitroCardOutcome
import com.nitro.hotspot.data.model.UserMyPrizeRecord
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
        assertEquals(NitroCardOutcome.WIN, winParsed.outcome)

        val loseRaw = """
            {"is_winner":false,"free_voucher":"","prize_profile":"","remaining_attempts":1,"message":"حظاً أوفر"}
        """.trimIndent()
        val loseParsed = LuckGameLogic.parsePlaySpinResponse(loseRaw)
        assertNotNull(loseParsed)
        assertFalse(loseParsed!!.isWinner)
        assertEquals("", loseParsed.freeVoucher)
        assertEquals(1, loseParsed.remainingAttempts)
        assertEquals(NitroCardOutcome.LOSS, loseParsed.outcome)
    }

    @Test
    fun buildUnrevealedDeck_capsAtSixCardsAndStartsUnrevealed() {
        val deck = LuckGameLogic.buildUnrevealedDeck(listOf("c1", "c2", "c3", "c4", "c5", "c6", "c7"))
        assertEquals(LuckGameLogic.NITRO_CARDS_COUNT, deck.size)
        assertTrue(deck.all { !it.revealed && it.outcome == NitroCardOutcome.UNREVEALED })
        assertEquals(0, deck.first().cardIndex)
        assertEquals(5, deck.last().cardIndex)
    }

    @Test
    fun giftBoxStatusAndSoftDelete_preserveVisibilityAndStatuses() {
        val available = UserMyPrizeRecord(
            prizeDeliveryId = "d1",
            uid = "u1",
            cardId = "card_1",
            roundId = "round_1",
            prizeProfile = "1GB",
            prizeCode = "WIN123456",
            maskedCode = "WIN***456",
            status = "DELIVERED",
            awardedAtMillis = 1000L
        )
        val redeemed = available.copy(prizeDeliveryId = "d2", cardId = "card_2", status = "REDEEMED")
        val expired = available.copy(prizeDeliveryId = "d3", cardId = "card_3", expiresAtMillis = 500L)

        assertEquals(GiftBoxPrizeStatus.AVAILABLE, LuckGameLogic.resolveGiftBoxStatus(available, nowMillis = 2000L).codeStatus)
        assertEquals(GiftBoxPrizeStatus.USED, LuckGameLogic.resolveGiftBoxStatus(redeemed, nowMillis = 2000L).codeStatus)
        assertEquals(GiftBoxPrizeStatus.EXPIRED, LuckGameLogic.resolveGiftBoxStatus(expired, nowMillis = 2000L).codeStatus)

        val hidden = LuckGameLogic.softDeleteCustomerGiftInList(listOf(available, redeemed), "u1", "d1", nowMillis = 3000L)
        assertEquals(1, LuckGameLogic.countVisibleCustomerGifts(hidden, targetUid = "u1"))
    }
}
