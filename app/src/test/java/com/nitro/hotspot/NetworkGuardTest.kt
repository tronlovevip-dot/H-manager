package com.nitro.hotspot

import com.nitro.hotspot.network.NetworkGuard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkGuardTest {

    @Test
    fun probeConstantsMatchDomainOnlyMikrotikEndpointsAndTimeouts() {
        assertEquals("www.n.net", NetworkGuard.NITRO_DOMAIN_HOST)
        assertEquals("http://www.n.net/login", NetworkGuard.NITRO_LOGIN_PROBE_URL)
        assertEquals("http://www.n.net/login?var=callBack", NetworkGuard.NITRO_LOGIN_CALLBACK_PROBE_URL)
        assertEquals("http://www.n.net/index.html", NetworkGuard.NITRO_INDEX_PROBE_URL)
        assertEquals("link-login-only=\"http://www.n.net/login\"", NetworkGuard.NITRO_LOGIN_HTML_SIGNATURE)
        assertEquals(3000, NetworkGuard.PROBE_TIMEOUT_MS)
        assertTrue(NetworkGuard.NITRO_DOMAIN_PROBE_URLS.all { it.startsWith("http://www.n.net/") })
        assertFalse(NetworkGuard.NITRO_DOMAIN_PROBE_URLS.any { it.contains("10.0.0.1") })
    }

    @Test
    fun isAllowedNitroDomainHostAcceptsOnlyNitroDomain() {
        assertTrue(NetworkGuard.isAllowedNitroDomainHost("www.n.net"))
        assertTrue(NetworkGuard.isAllowedNitroDomainHost("WWW.N.NET"))
        assertTrue(NetworkGuard.isAllowedNitroDomainHost("n.net"))
        assertFalse(NetworkGuard.isAllowedNitroDomainHost("10.0.0.1"))
        assertFalse(NetworkGuard.isAllowedNitroDomainHost("evil.n.net.attacker.com"))
        assertFalse(NetworkGuard.isAllowedNitroDomainHost("google.com"))
        assertFalse(NetworkGuard.isAllowedNitroDomainHost(null))
    }

    @Test
    fun matchesNitroLoginSignatureDetectsQuotedUnquotedAndJsonCallbackResponses() {
        val exactQuotedHtml = """
            <html>
              <head><title>NITRO</title></head>
              <body data-portal="nitro" link-login-only="http://www.n.net/login">
                <form name="login" action="http://www.n.net/login"></form>
              </body>
            </html>
        """.trimIndent()
        assertTrue(NetworkGuard.matchesNitroLoginSignature(exactQuotedHtml))

        val mixedCaseHtml = "<div LINK-LOGIN-ONLY=\"HTTP://WWW.N.NET/LOGIN\"></div>"
        assertTrue(NetworkGuard.matchesNitroLoginSignature(mixedCaseHtml))

        // Actual index.html template served by the NITRO MikroTik router (unquoted attribute)
        val unquotedRouterIndexHtml =
            "<script src=js/main.min.js link-login-only=http://www.n.net/login></script>"
        assertTrue(NetworkGuard.matchesNitroLoginSignature(unquotedRouterIndexHtml))

        // Actual login?var=callBack JSON response served by the NITRO MikroTik router
        val routerCallbackJson = """
            {
              "logged_in": "no",
              "link_login_only": "http://www.n.net/login",
              "action": "onLoginStart"
            }
        """.trimIndent()
        assertTrue(NetworkGuard.matchesNitroLoginSignature(routerCallbackJson))
    }

    @Test
    fun matchesNitroLoginSignatureRejectsNonNitroIpOrEmptyHtml() {
        assertFalse(NetworkGuard.matchesNitroLoginSignature(null))
        assertFalse(NetworkGuard.matchesNitroLoginSignature(""))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("<html><body>Welcome to Coffee Shop Wi-Fi</body></html>"))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("link-login-only=\"http://other.net/login\""))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("link-login-only=\"https://www.n.net/login\""))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("link-login-only=http://10.0.0.1/login"))
        assertFalse(NetworkGuard.matchesNitroLoginSignature("{\"link_login_only\": \"http://10.0.0.1/login\"}"))
    }
}
