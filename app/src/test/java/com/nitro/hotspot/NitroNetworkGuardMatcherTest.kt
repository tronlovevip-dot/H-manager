package com.nitro.hotspot

import com.nitro.hotspot.network.NetworkGuardStatus
import com.nitro.hotspot.network.NitroNetworkGuardMatcher
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NitroNetworkGuardMatcherTest {

    @Test
    fun matchesEnglishCaseAndUnicodeDecorativeSsids() {
        val valid = listOf(
            "NITRO",
            "Nitro",
            "nitro",
            "\"NITRO_5G\"",
            "𝗡𝗜𝗧𝗥𝗢",
            "𝐍𝐈𝐓𝐑𝐎_VIP",
            "ＮＩＴＲＯ",
            "ⓝⓘⓣⓡⓞ",
            "🅝🅘🅣🅡🅞",
            "ɴɪᴛʀᴏ",
            "N-I.T_R/O",
            "N\u200BI\u200CT\u200DR\uFEFFO",
            "0x4e4954524f"
        )
        for (ssid in valid) {
            val res = NitroNetworkGuardMatcher.matchSsid(ssid)
            assertTrue("Expected match for $ssid", res.matched)
            assertEquals("nitro", res.matchedKeyword)
        }
    }

    @Test
    fun matchesArabicTashkeelTatweelAndPersianYehSsids() {
        val valid = listOf(
            "نيترو",
            "شبكة نيترو بلس",
            "نِيــتْرو",
            "نِـيـتْـرُو",
            "نیترو",
            "ن ي ت ر و",
            "d986d98ad8aad8b1d988"
        )
        for (ssid in valid) {
            val res = NitroNetworkGuardMatcher.matchSsid(ssid)
            assertTrue("Expected Arabic match for $ssid", res.matched)
            assertEquals("نيترو", res.matchedKeyword)
        }
    }

    @Test
    fun rejectsOtherNetworksAndUnknownMarkers() {
        val rejected = listOf(
            "Home_WiFi",
            "TP-Link_1234",
            "NTR_Net",
            "نيتر",
            "<unknown ssid>",
            "\"<unknown ssid>\"",
            "0x",
            "",
            null
        )
        for (ssid in rejected) {
            val res = NitroNetworkGuardMatcher.matchSsid(ssid)
            assertFalse("Expected rejection for $ssid", res.matched)
            assertNull(res.matchedKeyword)
        }
    }

    @Test
    fun evaluatesFailClosedStatesAndAllowsValidNitroSsidWhenGatewayUnreachable() {
        val disconnected = NitroNetworkGuardMatcher.evaluateGuardState(
            wifiConnected = false,
            wifiEnabled = true,
            rawSsid = null,
            hiddenSsid = false,
            locationPermissionGranted = true,
            approximateLocationOnly = false,
            locationServicesEnabled = true,
            gatewayIp = null,
            mikrotikGatewayConfirmed = false,
            sdkInt = 34
        )
        assertEquals(NetworkGuardStatus.WIFI_DISCONNECTED, disconnected.status)
        assertFalse(disconnected.authorized)

        val missingPerm = NitroNetworkGuardMatcher.evaluateGuardState(
            wifiConnected = true,
            wifiEnabled = true,
            rawSsid = "<unknown ssid>",
            hiddenSsid = false,
            locationPermissionGranted = false,
            approximateLocationOnly = true,
            locationServicesEnabled = true,
            gatewayIp = "10.0.0.1",
            mikrotikGatewayConfirmed = false,
            sdkInt = 34
        )
        assertEquals(NetworkGuardStatus.LOCATION_PERMISSION_REQUIRED, missingPerm.status)
        assertFalse(missingPerm.authorized)

        val locationOff = NitroNetworkGuardMatcher.evaluateGuardState(
            wifiConnected = true,
            wifiEnabled = true,
            rawSsid = "<unknown ssid>",
            hiddenSsid = false,
            locationPermissionGranted = true,
            approximateLocationOnly = false,
            locationServicesEnabled = false,
            gatewayIp = "10.0.0.1",
            mikrotikGatewayConfirmed = false,
            sdkInt = 34
        )
        assertEquals(NetworkGuardStatus.LOCATION_SERVICES_DISABLED, locationOff.status)
        assertFalse(locationOff.authorized)

        val validWithoutGateway = NitroNetworkGuardMatcher.evaluateGuardState(
            wifiConnected = true,
            wifiEnabled = true,
            rawSsid = "\"𝗡𝗜𝗧𝗥𝗢_Guest\"",
            hiddenSsid = false,
            locationPermissionGranted = true,
            approximateLocationOnly = false,
            locationServicesEnabled = true,
            gatewayIp = null,
            mikrotikGatewayConfirmed = false,
            sdkInt = 35
        )
        assertEquals(NetworkGuardStatus.AUTHORIZED, validWithoutGateway.status)
        assertTrue(validWithoutGateway.authorized)
    }
}
