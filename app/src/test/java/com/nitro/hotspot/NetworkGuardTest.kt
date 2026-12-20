package com.nitro.hotspot

import com.nitro.hotspot.network.NetworkGuard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkGuardTest {

    @Test
    fun probeConstantsMatchRequiredMikrotikLoginEndpointAndTimeouts() {
        assertEquals("http://www.n.net/login", NetworkGuard.NITRO_LOGIN_PROBE_URL)
        assertEquals("link-login-only=\"http://www.n.net/login\"", NetworkGuard.NITRO_LOGIN_HTML_SIGNATURE)
        assertEquals(2000, NetworkGuard.PROBE_TIMEOUT_MS)
    }

    @Test
    fun matchesNitroLoginSignatureDetectsExactAndCaseInsensitiveHtml() {
        val exactHtml = """
            <html>
              <head><title>NITRO</title></head>
              <body data-portal="nitro" link-login-only="http://www.n.net/login">
                <form name="login" action="http://www.n.net/login"></form>
              </body>
            </html>
        """.trimIndent()
        assertTrue(NetworkGuard.matchesNitroLoginSignature(exactHtml))

        val mixedCaseHtml = "<div LINK-LOGIN-ONLY=\"HTTP://WWW.N.NET/LOGIN\"></div>"
        assertTrue(NetworkGuard.matchesNitroLoginSignature(mixedCaseHtml))
    }

    @Test
    fun matchesNitroLoginSignatureRejectsNonNitroOrEmptyHtml() {
        assertFalse(NetworkGuard.matchesNitroLoginSignature(null))
        assertFalse(NetworkGuard.matchesNitroLoginSignature(""))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("<html><body>Welcome to Coffee Shop Wi-Fi</body></html>"))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("link-login-only=\"http://other.net/login\""))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("link-login-only=\"https://www.n.net/login\""))
    }
}
