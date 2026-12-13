package com.nitro.hotspot

import com.nitro.hotspot.web.NitroWebAssetHandler
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NitroWebAssetHandlerTest {

    @Test
    fun sanitizeAssetPath_blocksDirectoryTraversalAndBackslashes() {
        assertNull(NitroWebAssetHandler.sanitizeAssetPath("../secret.txt"))
        assertNull(NitroWebAssetHandler.sanitizeAssetPath("assets/../../etc/passwd"))
        assertNull(NitroWebAssetHandler.sanitizeAssetPath("assets\\index.js"))
        assertNull(NitroWebAssetHandler.sanitizeAssetPath("index.html\u0000.png"))
        assertEquals("", NitroWebAssetHandler.sanitizeAssetPath("/"))
        assertEquals("index.html", NitroWebAssetHandler.sanitizeAssetPath("/index.html"))
        assertEquals("assets/index-abc.js", NitroWebAssetHandler.sanitizeAssetPath("/assets/index-abc.js"))
    }

    @Test
    fun resolveMimeType_mapsWebBundleExtensionsAccurately() {
        assertEquals("text/html", NitroWebAssetHandler.resolveMimeType("index.html"))
        assertEquals("application/javascript", NitroWebAssetHandler.resolveMimeType("assets/app.js"))
        assertEquals("text/css", NitroWebAssetHandler.resolveMimeType("assets/style.css"))
        assertEquals("application/json", NitroWebAssetHandler.resolveMimeType("manifest.webmanifest"))
        assertEquals("image/svg+xml", NitroWebAssetHandler.resolveMimeType("logo.svg"))
        assertEquals("image/png", NitroWebAssetHandler.resolveMimeType("icon.png"))
        assertEquals("font/woff2", NitroWebAssetHandler.resolveMimeType("cairo.woff2"))
    }
}
