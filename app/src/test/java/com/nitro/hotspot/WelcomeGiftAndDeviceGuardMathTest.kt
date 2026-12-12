package com.nitro.hotspot

import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.utils.DeviceRegistrySnapshot
import com.nitro.hotspot.utils.WelcomeGiftAndDeviceGuardMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WelcomeGiftAndDeviceGuardMathTest {

    @Test
    fun deviceGate_blocksActiveDuplicate_andAllowsReleasedAfterPermanentDelete() {
        val fresh = WelcomeGiftAndDeviceGuardMath.evaluateDeviceRegistrationGate(null)
        assertTrue(fresh.allowed)
        assertFalse(fresh.isMultiAccount)

        val blocked = WelcomeGiftAndDeviceGuardMath.evaluateDeviceRegistrationGate(
            DeviceRegistrySnapshot(
                deviceHash = "a".repeat(64),
                activeUid = "uid_active_1",
                status = "ACTIVE",
                welcomeGiftClaimed = true
            )
        )
        assertFalse(blocked.allowed)
        assertTrue(blocked.isMultiAccount)

        val releasedPatch = WelcomeGiftAndDeviceGuardMath.buildReleasedDeviceRegistryMap(
            deviceHash = "a".repeat(64),
            deletedUid = "uid_active_1",
            existingWelcomeGiftClaimed = true
        )
        assertEquals("RELEASED", releasedPatch["status"])
        assertEquals("", releasedPatch["active_uid"])
        assertEquals(true, releasedPatch["welcome_gift_claimed"])

        val reRegister = WelcomeGiftAndDeviceGuardMath.evaluateDeviceRegistrationGate(
            DeviceRegistrySnapshot(
                deviceHash = "a".repeat(64),
                activeUid = "",
                status = "RELEASED",
                welcomeGiftClaimed = true,
                lastDeletedUid = "uid_active_1"
            )
        )
        assertTrue(reRegister.allowed)
        assertFalse(reRegister.isMultiAccount)
    }

    @Test
    fun prizePools_countGameAndWelcomeSeparately() {
        val prizes = listOf(
            PrizeVoucherRecord("g1", "e1", "h1", "****1111", "2M", "AVAILABLE", prizeCategory = "GAME_PRIZE"),
            PrizeVoucherRecord("g2", "e2", "h2", "****2222", "2M", "DELIVERED", prizeCategory = "GAME_PRIZE"),
            PrizeVoucherRecord("w1", "e3", "h3", "****3333", "ترحيب", "AVAILABLE", prizeCategory = "NEW_USER_WELCOME"),
            PrizeVoucherRecord("w2", "e4", "h4", "****4444", "ترحيب", "AVAILABLE", prizeCategory = "NEW_USER_WELCOME")
        )
        val counts = WelcomeGiftAndDeviceGuardMath.countByCategory(prizes)
        assertEquals(4, counts.total)
        assertEquals(2, counts.gameTotal)
        assertEquals(1, counts.gameAvailable)
        assertEquals(2, counts.welcomeTotal)
        assertEquals(2, counts.welcomeAvailable)
    }

    @Test
    fun welcomeMessage_includesCodeWhenAvailable() {
        val withCode = WelcomeGiftAndDeviceGuardMath.buildWelcomeSupportMessageText(
            userName = "أحمد",
            prizeCode = "WEL998877",
            prizeProfile = "هدية مستخدم جديد"
        )
        assertTrue(withCode.contains("WEL998877"))
        assertTrue(withCode.contains("أحمد"))
    }
}
