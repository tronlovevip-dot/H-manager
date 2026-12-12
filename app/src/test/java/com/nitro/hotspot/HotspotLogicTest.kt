package com.nitro.hotspot

import com.nitro.hotspot.utils.BalanceTier
import com.nitro.hotspot.utils.HotspotLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HotspotLogicTest {

    @Test
    fun normalizeArabicNumeralsAndSpaces() {
        val result = HotspotLogic.normalizeCardInput(" ٧٧٤ ١٠٢ ٩٣ ")
        assertEquals("77410293", result)
    }

    @Test
    fun validateCardCodeRejectsShortOrInvalidInput() {
        assertFalse(HotspotLogic.validateCardCode("").valid)
        assertFalse(HotspotLogic.validateCardCode("123").valid)
        assertFalse(HotspotLogic.validateCardCode("كود غير صالح").valid)
        assertTrue(HotspotLogic.validateCardCode("99551122").valid)
        assertTrue(HotspotLogic.validateCardCode("٩٩٥٥١١٢٢").valid)
    }

    @Test
    fun buildUniformCardCredentialsMirrorsUsernameAndPassword() {
        val creds = HotspotLogic.buildUniformCardCredentials(" ٧٧٤١-٠٢٩٣ ")
        assertEquals("7741-0293", creds.username)
        assertEquals("7741-0293", creds.password)
    }

    @Test
    fun hideHalfCardMasksSuffix() {
        assertEquals("7741**", HotspotLogic.hideHalfCard("77410293"))
        assertEquals("", HotspotLogic.hideHalfCard(""))
    }

    @Test
    fun arabicTimeAndBytesFormatting() {
        assertEquals("6 يوم 18 ساعة 42 دقيقة 15 ثانية", HotspotLogic.toArabicTime("6d18h42m15s"))
        assertEquals("512 كيلوبايت", HotspotLogic.toArabicBytes(512L * 1024L))
        assertEquals("2.00 جيجابايت", HotspotLogic.toArabicBytes(2L * 1024L * 1024L * 1024L))
    }

    @Test
    fun balanceBreakdownComputesTierAndPercentages() {
        val breakdown = HotspotLogic.calculateBalanceBreakdown(
            bytesIn = 100L * 1024L * 1024L,
            bytesOut = 200L * 1024L * 1024L,
            remainBytesTotal = 700L * 1024L * 1024L
        )
        assertEquals(70, breakdown.remainingPercent)
        assertEquals(BalanceTier.OPTIMAL, breakdown.tier)
        assertEquals(100, breakdown.remainingPercent + breakdown.downloadPercent + breakdown.uploadPercent)
    }

    @Test
    fun parseVoucherFromQrSupportsPlainAndUrlPayloads() {
        assertEquals("99551122", HotspotLogic.parseVoucherFromQrPayload("٩٩٥٥١١٢٢"))
        assertEquals(
            "77410293",
            HotspotLogic.parseVoucherFromQrPayload("http://www.n.net/login?username=77410293&dst=")
        )
        assertNull(HotspotLogic.parseVoucherFromQrPayload("12"))
    }
}
