package com.nitro.hotspot

import com.nitro.hotspot.ota.NitroOtaManager
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NitroOtaManagerTest {

    @Test
    fun parseVersionManifest_acceptsValidHttpsManifestAndRejectsInvalid() {
        val validJson = """
            {
              "version": 1770001234,
              "buildNumber": 42,
              "zipUrl": "https://github.com/H-manager/H-manager/releases/download/ota-latest/update.zip",
              "updatedAt": "2026-12-22T12:00:00Z",
              "title": "تحديث نيترو #42",
              "summary": "شريط تقدم التحديث وتوحيد تبويب الدعم",
              "changelog": ["شريط تعبئة مئوي للتحديثات", "توحيد تبويب الدعم"]
            }
        """.trimIndent()
        val parsed = NitroOtaManager.parseVersionManifest(validJson)
        assertNotNull(parsed)
        assertEquals(1770001234L, parsed!!.version)
        assertEquals(42, parsed.buildNumber)
        assertEquals("تحديث نيترو #42", parsed.title)
        assertEquals("شريط تقدم التحديث وتوحيد تبويب الدعم", parsed.summary)
        assertEquals(2, parsed.changelog.size)
        assertTrue(parsed.zipUrl.endsWith("/update.zip"))
        assertEquals("2026-12-22T12:00:00Z", parsed.updatedAt)

        // Reject insecure HTTP URLs or non-positive versions
        assertNull(
            NitroOtaManager.parseVersionManifest(
                """{"version": 5, "zipUrl": "http://example.com/update.zip", "updatedAt": "2026-12-22T12:00:00Z"}"""
            )
        )
        assertNull(
            NitroOtaManager.parseVersionManifest(
                """{"version": 0, "zipUrl": "https://github.com/a/b/releases/download/ota-latest/update.zip"}"""
            )
        )
    }

    @Test
    fun isRemoteVersionNewer_comparesStrictly() {
        assertTrue(NitroOtaManager.isRemoteVersionNewer(10L, 0L))
        assertTrue(NitroOtaManager.isRemoteVersionNewer(11L, 10L))
        assertFalse(NitroOtaManager.isRemoteVersionNewer(10L, 10L))
        assertFalse(NitroOtaManager.isRemoteVersionNewer(9L, 10L))
    }

    @Test
    fun extractZipSafely_extractsValidWebBundle() {
        val tempRoot = Files.createTempDirectory("nitro_ota_valid_test").toFile()
        try {
            val zipFile = File(tempRoot, "update.zip")
            ZipOutputStream(FileOutputStream(zipFile)).use { zos ->
                zos.putNextEntry(ZipEntry("index.html"))
                zos.write("<html><body>Nitro OTA</body></html>".toByteArray(StandardCharsets.UTF_8))
                zos.closeEntry()

                zos.putNextEntry(ZipEntry("assets/app.js"))
                zos.write("console.log('ok');".toByteArray(StandardCharsets.UTF_8))
                zos.closeEntry()
            }

            val outDir = File(tempRoot, "staging").apply { mkdirs() }
            assertTrue(NitroOtaManager.extractZipSafely(zipFile, outDir))
            assertTrue(File(outDir, "index.html").isFile)
            assertTrue(File(outDir, "assets/app.js").isFile)
        } finally {
            tempRoot.deleteRecursively()
        }
    }

    @Test
    fun extractZipSafely_blocksZipSlipTraversal() {
        val tempRoot = Files.createTempDirectory("nitro_ota_zipslip_test").toFile()
        try {
            val zipFile = File(tempRoot, "malicious.zip")
            ZipOutputStream(FileOutputStream(zipFile)).use { zos ->
                zos.putNextEntry(ZipEntry("../evil.txt"))
                zos.write("pwned".toByteArray(StandardCharsets.UTF_8))
                zos.closeEntry()
            }

            val outDir = File(tempRoot, "staging").apply { mkdirs() }
            assertFalse(NitroOtaManager.extractZipSafely(zipFile, outDir))
            assertFalse(File(tempRoot, "evil.txt").exists())
        } finally {
            tempRoot.deleteRecursively()
        }
    }

    @Test
    fun shouldUseCachedOtaBundle_invalidatesStaleOrLegacyOtaWhenApkUpdates() {
        // Valid newer OTA installed for the exact same APK build & install timestamp
        assertTrue(
            NitroOtaManager.shouldUseCachedOtaBundle(
                installedOtaVersion = 1800000200L,
                bundledWebEpochSec = 1800000100L,
                savedApkVersionCode = 5,
                currentApkVersionCode = 5,
                savedApkUpdateTimeMs = 1800000150000L,
                currentApkUpdateTimeMs = 1800000150000L
            )
        )

        // Legacy OTA cached without APK version stamp must be purged so new APK assets take effect
        assertFalse(
            NitroOtaManager.shouldUseCachedOtaBundle(
                installedOtaVersion = 1800000200L,
                bundledWebEpochSec = 1800000100L,
                savedApkVersionCode = 0,
                currentApkVersionCode = 5,
                savedApkUpdateTimeMs = 0L,
                currentApkUpdateTimeMs = 1800000150000L
            )
        )

        // OTA older than or equal to the APK's bundled web epoch must never override fresh APK assets
        assertFalse(
            NitroOtaManager.shouldUseCachedOtaBundle(
                installedOtaVersion = 1800000100L,
                bundledWebEpochSec = 1800000100L,
                savedApkVersionCode = 5,
                currentApkVersionCode = 5,
                savedApkUpdateTimeMs = 1800000150000L,
                currentApkUpdateTimeMs = 1800000150000L
            )
        )

        // Reinstalled/upgraded APK (changed lastUpdateTime or versionCode) invalidates old OTA cache
        assertFalse(
            NitroOtaManager.shouldUseCachedOtaBundle(
                installedOtaVersion = 1800000200L,
                bundledWebEpochSec = 1800000100L,
                savedApkVersionCode = 4,
                currentApkVersionCode = 5,
                savedApkUpdateTimeMs = 1800000150000L,
                currentApkUpdateTimeMs = 1800000150000L
            )
        )
        assertFalse(
            NitroOtaManager.shouldUseCachedOtaBundle(
                installedOtaVersion = 1800000200L,
                bundledWebEpochSec = 1800000100L,
                savedApkVersionCode = 5,
                currentApkVersionCode = 5,
                savedApkUpdateTimeMs = 1800000150000L,
                currentApkUpdateTimeMs = 1800000300000L
            )
        )
    }
}
