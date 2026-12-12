package com.nitro.hotspot.ota

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream

/**
 * Reference Android Kotlin Native OTA Updater Bridge (`window.NativeUpdater`).
 *
 * Attach to an Android Studio WebView shell via:
 * ```kotlin
 * val otaUpdater = WebViewUpdater(applicationContext, webView)
 * webView.addJavascriptInterface(otaUpdater, "NativeUpdater")
 * val startupPath = otaUpdater.resolveStartupBasePath() // handles automatic boot rollback
 * ```
 *
 * Security & Reliability Guarantees:
 * - Streaming HTTPS-only download bypassing WebView CORS restrictions.
 * - Strict 50MB compressed ZIP limit and 150MB uncompressed extraction limit (Zip Bomb defense).
 * - Streaming SHA-256 verification with constant-time comparison; temp ZIP deleted immediately on mismatch.
 * - Canonical path Zip Slip defense + rejection of absolute paths, dotfiles, and dangerous extensions.
 * - Isolated extraction into `${filesDir}/updates/v_<deploymentVersion>` with `index.html` integrity check.
 * - Boot Health Handshake (`pending_boot` -> `confirmBootHealth`) preserving the previous stable bundle
 *   until healthy startup is confirmed, with automatic rollback on failed boot.
 */
class WebViewUpdater(
    private val context: Context,
    private val webView: WebView,
    private val onBasePathReady: ((newBasePath: String) -> Unit)? = null
) {

    companion object {
        const val MAX_ZIP_BYTES: Long = 50L * 1024L * 1024L // 50 MB
        const val MAX_EXTRACTED_BYTES: Long = 150L * 1024L * 1024L // 150 MB
        const val MAX_ARCHIVE_ENTRIES: Int = 5_000
        const val MIN_INDEX_HTML_BYTES: Long = 32L
        const val MAX_INDEX_HTML_BYTES: Long = 2L * 1024L * 1024L
        private const val CONNECT_TIMEOUT_MS = 20_000
        private const val READ_TIMEOUT_MS = 60_000
        private const val BUFFER_SIZE = 16 * 1024

        private const val PREFS_NAME = "nitro_ota_webview_boot_prefs"
        private const val KEY_BOOT_STATUS = "boot_status"
        private const val KEY_CURRENT_VERSION = "current_deployment_version"
        private const val KEY_CURRENT_BASE_PATH = "current_base_path"
        private const val KEY_PREVIOUS_VERSION = "previous_deployment_version"
        private const val KEY_PREVIOUS_BASE_PATH = "previous_base_path"
        private const val KEY_BOOT_ATTEMPTS = "boot_attempts"
        private const val KEY_LAST_FAILED_VERSION = "last_failed_deployment_version"

        private const val STATUS_STABLE = "stable"
        private const val STATUS_PENDING_BOOT = "pending_boot"

        private val SHA256_REGEX = Regex("^[0-9a-f]{64}$")
        private val BLOCKED_EXTENSIONS = setOf(
            "apk", "dex", "so", "sh", "bash", "bat", "cmd", "exe",
            "dll", "msi", "jar", "class", "php", "py", "rb", "pl", "ps1", "vbs", "elf"
        )
        private val ALLOWED_EXTENSIONS = setOf(
            "html", "htm", "js", "mjs", "cjs", "css", "map", "json", "webmanifest",
            "svg", "png", "jpg", "jpeg", "webp", "gif", "ico", "avif",
            "woff", "woff2", "ttf", "otf", "eot",
            "mp3", "wav", "ogg", "m4a", "mp4", "webm", "txt", "xml", "wasm", "lottie"
        )
    }

    private val executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val isRunning = AtomicBoolean(false)
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val updatesRootDir: File = File(context.filesDir, "updates")

    /**
     * Call BEFORE loading the WebView URL on every app launch.
     *
     * - If a `pending_boot` release failed to call `confirmBootHealth()` on the previous launch,
     *   automatically restores `previous_base_path` (or `null` for built-in assets) and deletes
     *   the broken directory.
     * - If this is the first launch of a `pending_boot` release, increments `boot_attempts` to 1
     *   so a crash before confirmation triggers automatic rollback on the next launch.
     */
    fun resolveStartupBasePath(): String? {
        val status = prefs.getString(KEY_BOOT_STATUS, STATUS_STABLE) ?: STATUS_STABLE
        val currentBasePath = prefs.getString(KEY_CURRENT_BASE_PATH, null)

        if (status != STATUS_PENDING_BOOT) {
            return if (!currentBasePath.isNullOrBlank() && File(currentBasePath, "index.html").isFile) {
                currentBasePath
            } else {
                null
            }
        }

        val attempts = prefs.getInt(KEY_BOOT_ATTEMPTS, 0)
        if (attempts == 0) {
            prefs.edit().putInt(KEY_BOOT_ATTEMPTS, 1).apply()
            return if (!currentBasePath.isNullOrBlank() && File(currentBasePath, "index.html").isFile) {
                currentBasePath
            } else {
                performNativeRollback()
            }
        }

        // Previous boot into pending_boot did not confirm stability -> auto-rollback!
        return performNativeRollback()
    }

    @JavascriptInterface
    fun getNativeVersionCode(): Long {
        return try {
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageInfo(
                    context.packageName,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageInfo(context.packageName, 0)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                pkgInfo.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                pkgInfo.versionCode.toLong()
            }
        } catch (_: Exception) {
            1L
        }
    }

    @JavascriptInterface
    fun getCurrentBasePath(): String {
        return prefs.getString(KEY_CURRENT_BASE_PATH, "") ?: ""
    }

    @JavascriptInterface
    fun confirmBootHealth(deploymentVersion: Int) {
        val status = prefs.getString(KEY_BOOT_STATUS, STATUS_STABLE)
        val currentVersion = prefs.getInt(KEY_CURRENT_VERSION, 0)
        if (status != STATUS_PENDING_BOOT || currentVersion != deploymentVersion) {
            return
        }

        val previousBasePath = prefs.getString(KEY_PREVIOUS_BASE_PATH, null)
        val currentBasePath = prefs.getString(KEY_CURRENT_BASE_PATH, null)

        prefs.edit()
            .putString(KEY_BOOT_STATUS, STATUS_STABLE)
            .putInt(KEY_BOOT_ATTEMPTS, 0)
            .remove(KEY_PREVIOUS_BASE_PATH)
            .putInt(KEY_PREVIOUS_VERSION, currentVersion)
            .apply()

        // Delete previous stable bundle ONLY AFTER new version confirmed healthy boot
        if (!previousBasePath.isNullOrBlank() && previousBasePath != currentBasePath) {
            executor.execute {
                deleteConfinedUpdateDir(File(previousBasePath))
            }
        }
    }

    @JavascriptInterface
    fun rollbackToPrevious(previousBasePath: String, previousDeploymentVersion: Int): Boolean {
        val safePath = previousBasePath.trim()
        if (safePath.isNotEmpty()) {
            val target = File(safePath)
            if (!isConfinedInsideUpdatesRoot(target) || !File(target, "index.html").isFile) {
                return false
            }
        }

        val failedPath = prefs.getString(KEY_CURRENT_BASE_PATH, null)
        prefs.edit()
            .putString(KEY_BOOT_STATUS, STATUS_STABLE)
            .putInt(KEY_CURRENT_VERSION, previousDeploymentVersion.coerceAtLeast(0))
            .putString(KEY_CURRENT_BASE_PATH, safePath.ifEmpty { null })
            .putInt(KEY_BOOT_ATTEMPTS, 0)
            .remove(KEY_PREVIOUS_BASE_PATH)
            .apply()

        if (!failedPath.isNullOrBlank() && failedPath != safePath) {
            executor.execute {
                deleteConfinedUpdateDir(File(failedPath))
            }
        }
        if (safePath.isNotEmpty()) {
            onBasePathReady?.invoke(safePath)
        }
        return true
    }

    /**
     * Entry point called by JS `window.NativeUpdater.downloadAndApply(payloadJson)`.
     */
    @JavascriptInterface
    fun downloadAndApply(payloadJson: String) {
        if (!isRunning.compareAndSet(false, true)) {
            dispatchError("توجد عملية تحديث هوائي قيد التنفيذ بالفعل.")
            return
        }

        executor.execute {
            var tempZipFile: File? = null
            var isolatedDir: File? = null
            var createdIsolatedDir = false
            val currentActivePath = prefs.getString(KEY_CURRENT_BASE_PATH, null)

            try {
                val json = JSONObject(payloadJson)
                val zipUrl = json.optString("zipUrl", "").trim()
                val expectedSha256 = json.optString("sha256", "").trim().lowercase(Locale.US)
                val deploymentVersion = json.optInt("deploymentVersion", -1)
                val maxZipBytes = json.optLong("maxZipBytes", MAX_ZIP_BYTES)
                    .coerceIn(1024L, MAX_ZIP_BYTES)
                val maxExtractedBytes = json.optLong("maxExtractedBytes", MAX_EXTRACTED_BYTES)
                    .coerceIn(1024L, MAX_EXTRACTED_BYTES)

                require(deploymentVersion >= 1) {
                    "رقم نشر التحديث (deploymentVersion) غير صالح."
                }
                require(zipUrl.startsWith("https://", ignoreCase = true)) {
                    "رابط حزمة التحديث يجب أن يستخدم بروتوكول HTTPS الآمن فقط."
                }
                require(SHA256_REGEX.matches(expectedSha256)) {
                    "بصمة SHA-256 المطلوبة للتحقق غير صالحة."
                }

                if (!updatesRootDir.exists() && !updatesRootDir.mkdirs()) {
                    throw IllegalStateException("تعذر إنشاء مجلد التحديثات الداخلي.")
                }

                val targetDir = File(updatesRootDir, "v_$deploymentVersion")
                val tempZip = File(updatesRootDir, "tmp_v_$deploymentVersion.zip")
                isolatedDir = targetDir
                tempZipFile = tempZip

                if (tempZip.exists()) {
                    tempZip.delete()
                }

                // 1. Download streaming over HTTPS while calculating SHA-256 and enforcing 50MB cap
                dispatchProgress("downloading", 5, "جاري تنزيل حزمة التحديث...")
                val actualSha256 = downloadAndHashZip(zipUrl, tempZip, maxZipBytes)

                // 2. Verify SHA-256 digest in constant time
                dispatchProgress("verifying", 56, "جاري التحقق من بصمة SHA-256...")
                val expectedBytes = hexToBytes(expectedSha256)
                val actualBytes = hexToBytes(actualSha256)
                if (!MessageDigest.isEqual(actualBytes, expectedBytes)) {
                    tempZip.delete()
                    throw SecurityException(
                        "فشل التحقق الأمني: بصمة SHA-256 للحزمة المحمّلة لا تطابق البصمة المعتمدة."
                    )
                }

                // 3. Prepare isolated destination directory `updates/v_<deploymentVersion>`
                if (targetDir.exists() && targetDir.canonicalPath != currentActivePath) {
                    targetDir.deleteRecursively()
                }
                if (!targetDir.exists() && !targetDir.mkdirs()) {
                    throw IllegalStateException("تعذر تجهيز مجلد الإصدار المعزول.")
                }
                createdIsolatedDir = true

                // 4. Native ZipInputStream extraction with Zip Slip + 150MB Zip Bomb defense
                dispatchProgress("extracting", 64, "جاري فك ضغط الحزمة وفحص المسارات...")
                extractZipSecurely(tempZip, targetDir, maxExtractedBytes)

                // 5. Verify root index.html exists and is structurally intact
                dispatchProgress("validating", 93, "جاري التحقق من سلامة ملف index.html...")
                verifyExtractedIndexHtml(File(targetDir, "index.html"))

                // Delete temp ZIP after extraction & integrity passed
                tempZip.delete()

                // 6. Save pending_boot state while preserving previous stable bundle intact
                dispatchProgress("switching", 97, "جاري تفعيل النسخة الجديدة وتأمين الاستعادة...")
                val canonicalNewBasePath = targetDir.canonicalPath
                val previousStatus = prefs.getString(KEY_BOOT_STATUS, STATUS_STABLE)
                val previousCurrentVersion = prefs.getInt(KEY_CURRENT_VERSION, 0)
                val preserveCurrentAsPrevious = previousStatus == STATUS_STABLE

                val editor = prefs.edit()
                    .putString(KEY_BOOT_STATUS, STATUS_PENDING_BOOT)
                    .putInt(KEY_CURRENT_VERSION, deploymentVersion)
                    .putString(KEY_CURRENT_BASE_PATH, canonicalNewBasePath)
                    .putInt(KEY_BOOT_ATTEMPTS, 0)

                if (preserveCurrentAsPrevious) {
                    editor
                        .putInt(KEY_PREVIOUS_VERSION, previousCurrentVersion)
                        .putString(KEY_PREVIOUS_BASE_PATH, currentActivePath)
                }
                editor.apply()

                onBasePathReady?.invoke(canonicalNewBasePath)

                dispatchComplete(
                    deploymentVersion = deploymentVersion,
                    serverBasePath = canonicalNewBasePath,
                    bundleDir = "updates/v_$deploymentVersion"
                )
            } catch (ex: Exception) {
                tempZipFile?.delete()
                if (
                    createdIsolatedDir &&
                    isolatedDir != null &&
                    isolatedDir.canonicalPath != currentActivePath
                ) {
                    isolatedDir.deleteRecursively()
                }
                dispatchError(ex.message ?: "فشل تنزيل أو تطبيق حزمة التحديث.")
            } finally {
                isRunning.set(false)
            }
        }
    }

    private fun downloadAndHashZip(
        zipUrl: String,
        destinationZip: File,
        maxZipBytes: Long
    ): String {
        val connection = (URL(zipUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
        }

        try {
            val statusCode = connection.responseCode
            if (statusCode !in 200..299) {
                throw IllegalStateException("فشل تنزيل التحديث (رمز HTTP: $statusCode).")
            }
            if (!connection.url.protocol.equals("https", ignoreCase = true)) {
                throw SecurityException("تم رفض إعادة التوجيه إلى رابط غير آمن (غير HTTPS).")
            }

            val contentLength = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                connection.contentLengthLong
            } else {
                connection.contentLength.toLong()
            }
            if (contentLength > maxZipBytes) {
                throw SecurityException("حجم الملف المضغوط يتجاوز الحد الأقصى المسموح (50MB).")
            }

            val digest = MessageDigest.getInstance("SHA-256")
            var totalDownloaded = 0L
            var lastReportedPercent = 5

            BufferedInputStream(connection.inputStream, BUFFER_SIZE).use { input ->
                BufferedOutputStream(FileOutputStream(destinationZip), BUFFER_SIZE).use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        totalDownloaded += read
                        if (totalDownloaded > maxZipBytes) {
                            throw SecurityException(
                                "حجم الحزمة أثناء التنزيل تجاوز الحد الأقصى المسموح (50MB)."
                            )
                        }
                        digest.update(buffer, 0, read)
                        output.write(buffer, 0, read)

                        if (contentLength > 0) {
                            val pct = (5 + (totalDownloaded * 48L / contentLength)).toInt()
                                .coerceIn(5, 53)
                            if (pct > lastReportedPercent) {
                                lastReportedPercent = pct
                                dispatchProgress(
                                    stage = "downloading",
                                    percent = pct,
                                    messageAr = "جاري تنزيل حزمة التحديث...",
                                    bytesDownloaded = totalDownloaded,
                                    totalBytes = contentLength
                                )
                            }
                        }
                    }
                    output.flush()
                }
            }

            if (totalDownloaded <= 0L) {
                throw IllegalStateException("تم تنزيل ملف تحديث فارغ.")
            }

            return digest.digest().joinToString("") { byte ->
                "%02x".format(Locale.US, byte)
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun extractZipSecurely(
        zipFile: File,
        destDir: File,
        maxExtractedBytes: Long
    ) {
        val canonicalDestDir = destDir.canonicalPath
        val requiredPrefix = canonicalDestDir + File.separator
        var totalExtractedBytes = 0L
        var entryCount = 0

        ZipInputStream(BufferedInputStream(FileInputStream(zipFile), BUFFER_SIZE)).use { zis ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val entry = zis.nextEntry ?: break
                entryCount += 1
                if (entryCount > MAX_ARCHIVE_ENTRIES) {
                    throw SecurityException(
                        "عدد الملفات داخل الحزمة يتجاوز الحد الأقصى المسموح ($MAX_ARCHIVE_ENTRIES)."
                    )
                }

                val entryName = entry.name
                validateEntryName(entryName, entry.isDirectory)

                val outputFile = File(destDir, entryName)
                val canonicalOutputPath = outputFile.canonicalPath
                if (canonicalOutputPath != canonicalDestDir && !canonicalOutputPath.startsWith(requiredPrefix)) {
                    throw SecurityException("تم اكتشاف محاولة اجتياز مسار (Zip Slip): $entryName")
                }

                if (entry.isDirectory) {
                    if (!outputFile.exists() && !outputFile.mkdirs()) {
                        throw IllegalStateException("تعذر إنشاء مجلد داخل الحزمة: $entryName")
                    }
                } else {
                    val parent = outputFile.parentFile
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        throw IllegalStateException("تعذر إنشاء المجلد الأب للملف: $entryName")
                    }
                    BufferedOutputStream(FileOutputStream(outputFile), BUFFER_SIZE).use { fos ->
                        while (true) {
                            val read = zis.read(buffer)
                            if (read == -1) break
                            totalExtractedBytes += read
                            if (totalExtractedBytes > maxExtractedBytes) {
                                throw SecurityException(
                                    "حجم الملفات بعد فك الضغط تجاوز الحد الأقصى المسموح (150MB)."
                                )
                            }
                            fos.write(buffer, 0, read)
                        }
                        fos.flush()
                    }
                }

                if (entryCount % 15 == 0) {
                    val pct = (64 + (entryCount.coerceAtMost(250) * 26 / 250)).coerceIn(64, 90)
                    dispatchProgress("extracting", pct, "جاري فك ضغط الملفات ($entryCount)...")
                }

                zis.closeEntry()
            }
        }

        if (entryCount == 0) {
            throw IllegalStateException("حزمة التحديث فارغة تماماً.")
        }
    }

    private fun validateEntryName(rawName: String, isDirectory: Boolean) {
        if (rawName.isBlank()) {
            throw SecurityException("مسار فارغ داخل حزمة التحديث.")
        }
        if (rawName.contains('\\') || rawName.startsWith("/") || rawName.contains('\u0000')) {
            throw SecurityException("تم رفض مسار غير آمن داخل الحزمة (Zip Slip): $rawName")
        }
        if (rawName.length >= 2 && rawName[1] == ':') {
            throw SecurityException("تم رفض مسار مطلق داخل الحزمة: $rawName")
        }

        val cleaned = if (isDirectory) rawName.trimEnd('/') else rawName
        val segments = cleaned.split('/')
        for (segment in segments) {
            if (segment.isEmpty() || segment == "." || segment == "..") {
                throw SecurityException("تم اكتشاف محاولة اجتياز مسار (Zip Slip): $rawName")
            }
            if (segment.startsWith(".") || segment == "__MACOSX") {
                throw SecurityException("تم رفض ملف نظام أو ملف مخفي غير متوقع: $rawName")
            }
        }

        if (!isDirectory) {
            val fileName = segments.last()
            val dotIdx = fileName.lastIndexOf('.')
            if (dotIdx <= 0 || dotIdx == fileName.length - 1) {
                throw SecurityException("تم رفض ملف بدون امتداد صالح داخل الحزمة: $rawName")
            }
            val ext = fileName.substring(dotIdx + 1).lowercase(Locale.US)
            if (ext in BLOCKED_EXTENSIONS || ext !in ALLOWED_EXTENSIONS) {
                throw SecurityException("تم رفض امتداد ملف غير مسموح (.$ext): $rawName")
            }
        }
    }

    private fun verifyExtractedIndexHtml(indexFile: File) {
        if (!indexFile.exists() || !indexFile.isFile) {
            throw IllegalStateException("ملف index.html مفقود من جذر حزمة التحديث.")
        }
        val length = indexFile.length()
        if (length < MIN_INDEX_HTML_BYTES || length > MAX_INDEX_HTML_BYTES) {
            throw IllegalStateException("حجم ملف index.html غير صالح أو تالف.")
        }
        val content = indexFile.readText(Charsets.UTF_8).lowercase(Locale.US)
        val hasHtmlOpen = content.contains("<!doctype html") || content.contains("<html")
        val hasHtmlClose = content.contains("</html>")
        val hasBodyOrRoot =
            content.contains("<body") || content.contains("id=\"root\"") || content.contains("id='root'")
        if (!hasHtmlOpen || !hasHtmlClose || !hasBodyOrRoot) {
            throw IllegalStateException("بنية ملف index.html غير مكتملة؛ تم إلغاء التبديل.")
        }
    }

    private fun performNativeRollback(): String? {
        val failedVersion = prefs.getInt(KEY_CURRENT_VERSION, 0)
        val failedPath = prefs.getString(KEY_CURRENT_BASE_PATH, null)
        val previousVersion = prefs.getInt(KEY_PREVIOUS_VERSION, 0)
        val previousPath = prefs.getString(KEY_PREVIOUS_BASE_PATH, null)

        val validPreviousPath = if (
            !previousPath.isNullOrBlank() &&
            isConfinedInsideUpdatesRoot(File(previousPath)) &&
            File(previousPath, "index.html").isFile
        ) {
            previousPath
        } else {
            null
        }

        prefs.edit()
            .putString(KEY_BOOT_STATUS, STATUS_STABLE)
            .putInt(KEY_CURRENT_VERSION, if (validPreviousPath != null) previousVersion else 0)
            .putString(KEY_CURRENT_BASE_PATH, validPreviousPath)
            .putInt(KEY_BOOT_ATTEMPTS, 0)
            .putInt(KEY_LAST_FAILED_VERSION, failedVersion)
            .remove(KEY_PREVIOUS_BASE_PATH)
            .apply()

        if (!failedPath.isNullOrBlank() && failedPath != validPreviousPath) {
            executor.execute {
                deleteConfinedUpdateDir(File(failedPath))
            }
        }
        return validPreviousPath
    }

    private fun isConfinedInsideUpdatesRoot(target: File): Boolean {
        return try {
            val rootCanonical = updatesRootDir.canonicalPath
            val targetCanonical = target.canonicalPath
            targetCanonical.startsWith(rootCanonical + File.separator)
        } catch (_: Exception) {
            false
        }
    }

    private fun deleteConfinedUpdateDir(target: File) {
        if (isConfinedInsideUpdatesRoot(target) && target.exists()) {
            target.deleteRecursively()
        }
    }

    private fun hexToBytes(hex: String): ByteArray {
        val out = ByteArray(hex.length / 2)
        var i = 0
        while (i < hex.length) {
            out[i / 2] = ((Character.digit(hex[i], 16) shl 4) +
                Character.digit(hex[i + 1], 16)).toByte()
            i += 2
        }
        return out
    }

    private fun dispatchProgress(
        stage: String,
        percent: Int,
        messageAr: String,
        bytesDownloaded: Long? = null,
        totalBytes: Long? = null
    ) {
        val payload = JSONObject().apply {
            put("stage", stage)
            put("percent", percent)
            put("messageAr", messageAr)
            if (bytesDownloaded != null) put("bytesDownloaded", bytesDownloaded)
            if (totalBytes != null) put("totalBytes", totalBytes)
        }
        invokeJsCallback("__onNativeUpdaterProgress", payload)
    }

    private fun dispatchComplete(
        deploymentVersion: Int,
        serverBasePath: String,
        bundleDir: String
    ) {
        val payload = JSONObject().apply {
            put("deploymentVersion", deploymentVersion)
            put("serverBasePath", serverBasePath)
            put("bundleDir", bundleDir)
            put("requiresReload", true)
        }
        invokeJsCallback("__onNativeUpdaterComplete", payload)
    }

    private fun dispatchError(message: String) {
        val payload = JSONObject().apply {
            put("message", message)
        }
        invokeJsCallback("__onNativeUpdaterError", payload)
    }

    private fun invokeJsCallback(callbackName: String, payload: JSONObject) {
        // Double-encode JSON string via JSONObject.quote so no raw JS injection is possible
        val safeJsArg = JSONObject.quote(payload.toString())
        val script = "window.$callbackName && window.$callbackName($safeJsArg);"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    fun release() {
        executor.shutdownNow()
    }
}
