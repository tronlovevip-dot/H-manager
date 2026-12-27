package com.nitro.hotspot.ota

import android.content.Context
import android.util.Log
import com.nitro.hotspot.BuildConfig
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipInputStream
import kotlin.math.exp
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * Silent, zero-UI background Over-The-Air (OTA) web bundle updater for Android WebView.
 *
 * Lifecycle:
 * 1. Launched silently on [Dispatchers.IO] when the app starts (never blocks startup or shows dialogs).
 * 2. Fetches `version.json` from GitHub Releases (`ota-latest`) with a strict 3000ms timeout and cache disabled.
 * 3. Compares remote `version` against the locally committed version in [SharedPreferences].
 * 4. If newer, downloads `update.zip` silently, extracts it safely into a staging directory using
 *    [ZipInputStream] with strict Zip-Slip canonical-path validation, verifies `index.html`, and
 *    atomically swaps it into `filesDir/web_ota_current`.
 * 5. Persists the new version number ONLY AFTER atomic activation succeeds.
 * 6. On any network, integrity, or I/O failure, leaves the previous valid bundle (or APK bundled assets)
 *    completely untouched.
 */
object NitroOtaManager {

    private const val TAG = "NitroOtaManager"
    private const val PREFS_NAME = "nitro_ota_prefs"
    private const val KEY_INSTALLED_VERSION = "installed_ota_version"
    private const val KEY_INSTALLED_UPDATED_AT = "installed_ota_updated_at"
    private const val KEY_INSTALLED_FOR_APK_VERSION_CODE = "installed_for_apk_version_code"
    private const val KEY_INSTALLED_FOR_APK_UPDATE_TIME = "installed_for_apk_update_time"

    internal const val OTA_CURRENT_DIR = "web_ota_current"
    internal const val OTA_STAGING_DIR = "web_ota_staging"
    internal const val OTA_BACKUP_DIR = "web_ota_backup"
    private const val TEMP_ZIP_NAME = "nitro_ota_update.zip"

    internal const val VERSION_TIMEOUT_MS = 3_000
    private const val ZIP_CONNECT_TIMEOUT_MS = 5_000
    private const val ZIP_READ_TIMEOUT_MS = 20_000
    private const val MAX_ZIP_BYTES = 50L * 1024L * 1024L // 50 MB safety cap
    private const val MAX_EXTRACTED_BYTES = 100L * 1024L * 1024L // 100 MB zip-bomb cap
    private const val MAX_EXTRACTED_ENTRIES = 2_000

    private val isCheckRunning = AtomicBoolean(false)
    private val progressListeners = CopyOnWriteArraySet<(OtaProgressSnapshot) -> Unit>()

    @Volatile
    private var latestProgress: OtaProgressSnapshot = OtaProgressSnapshot()

    data class OtaVersionManifest(
        val version: Long,
        val zipUrl: String,
        val updatedAt: String,
        val buildNumber: Int = 0,
        val title: String = "",
        val summary: String = "",
        val changelog: List<String> = emptyList()
    )

    data class OtaProgressSnapshot(
        val stage: String = "IDLE",
        val percent: Int = 0,
        val version: Long = 0L,
        val buildNumber: Int = 0,
        val title: String = "",
        val summary: String = "",
        val changelog: List<String> = emptyList(),
        val downloadedBytes: Long = 0L,
        val totalBytes: Long = 0L,
        val updatedAt: String = "",
        val errorMessage: String? = null,
        val timestampMillis: Long = System.currentTimeMillis()
    ) {
        fun toJsonObject(): JSONObject {
            return JSONObject().apply {
                put("stage", stage)
                put("percent", percent.coerceIn(0, 100))
                if (version > 0L) put("version", version) else put("version", JSONObject.NULL)
                if (buildNumber > 0) put("buildNumber", buildNumber) else put("buildNumber", JSONObject.NULL)
                put("title", title)
                put("summary", summary)
                put("changelog", JSONArray().apply {
                    changelog.forEach { put(it) }
                })
                put("downloadedBytes", downloadedBytes.coerceAtLeast(0L))
                put("totalBytes", totalBytes.coerceAtLeast(0L))
                put("updatedAt", updatedAt)
                put("source", "android-ota")
                if (!errorMessage.isNullOrBlank()) {
                    put("errorMessage", errorMessage)
                } else {
                    put("errorMessage", JSONObject.NULL)
                }
                put("timestampMillis", timestampMillis)
            }
        }
    }

    fun addProgressListener(listener: (OtaProgressSnapshot) -> Unit) {
        progressListeners.add(listener)
    }

    fun removeProgressListener(listener: (OtaProgressSnapshot) -> Unit) {
        progressListeners.remove(listener)
    }

    fun getProgressStateJson(): String {
        return latestProgress.toJsonObject().toString()
    }

    private fun publishProgress(snapshot: OtaProgressSnapshot) {
        latestProgress = snapshot
        for (listener in progressListeners) {
            runCatching { listener(snapshot) }
        }
    }

    private fun computeDownloadPercent(downloadedBytes: Long, totalBytes: Long): Int {
        val safeDl = downloadedBytes.coerceAtLeast(0L)
        if (totalBytes <= 0L) {
            val mb = safeDl.toDouble() / (1024.0 * 1024.0)
            val ratio = 1.0 - exp(-mb / 1.5)
            return (12.0 + ratio * 58.0).roundToInt().coerceIn(12, 72)
        }
        val ratio = (safeDl.toDouble() / totalBytes.toDouble()).coerceIn(0.0, 1.0)
        return (12.0 + ratio * 62.0).roundToInt().coerceIn(12, 74)
    }

    fun buildVersionCheckUrls(githubRepo: String, cacheBuster: Long = System.currentTimeMillis()): List<String> {
        val cleanRepo = githubRepo.trim().trim('/')
        if (cleanRepo.isEmpty() || !cleanRepo.contains('/')) return emptyList()
        return listOf(
            "https://github.com/$cleanRepo/releases/download/ota-latest/version.json?t=$cacheBuster",
            "https://cdn.jsdelivr.net/gh/$cleanRepo@main/public/ota/version.json?t=$cacheBuster"
        )
    }

    internal fun shouldUseCachedOtaBundle(
        installedOtaVersion: Long,
        bundledWebEpochSec: Long,
        savedApkVersionCode: Int,
        currentApkVersionCode: Int,
        savedApkUpdateTimeMs: Long,
        currentApkUpdateTimeMs: Long
    ): Boolean {
        if (installedOtaVersion <= 0L) return false
        // A newer APK's bundled assets always supersede an older or equal OTA bundle.
        if (bundledWebEpochSec > 0L && installedOtaVersion <= bundledWebEpochSec) return false
        // Invalidate legacy OTA bundles (saved before APK stamp tracking) or bundles from an older APK install.
        if (savedApkVersionCode <= 0 || savedApkVersionCode != currentApkVersionCode) return false
        if (savedApkUpdateTimeMs <= 0L || savedApkUpdateTimeMs != currentApkUpdateTimeMs) return false
        return true
    }

    private fun readApkLastUpdateTimeMs(context: Context): Long {
        return runCatching {
            val appContext = context.applicationContext
            appContext.packageManager.getPackageInfo(appContext.packageName, 0).lastUpdateTime
        }.getOrDefault(0L)
    }

    /**
     * Returns `filesDir/web_ota_current` ONLY if it exists, contains a valid non-empty `index.html`,
     * and matches the currently installed APK build (preventing stale OTA bundles from overriding
     * a freshly installed APK). Otherwise purges stale OTA cache and returns `null` so
     * [com.nitro.hotspot.web.NitroWebAssetHandler] loads the APK-bundled `app/src/main/assets/`.
     */
    fun resolveActiveWebDir(context: Context): File? {
        return runCatching {
            val appContext = context.applicationContext
            val dir = File(appContext.filesDir, OTA_CURRENT_DIR)
            val indexFile = File(dir, "index.html")
            if (!dir.isDirectory || !indexFile.isFile || indexFile.length() <= 0L) {
                return@runCatching null
            }

            val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val installedVersion = prefs.getLong(KEY_INSTALLED_VERSION, 0L)
            val savedApkVersionCode = prefs.getInt(KEY_INSTALLED_FOR_APK_VERSION_CODE, 0)
            val savedApkUpdateTime = prefs.getLong(KEY_INSTALLED_FOR_APK_UPDATE_TIME, 0L)
            val currentApkUpdateTime = readApkLastUpdateTimeMs(appContext)

            if (
                !shouldUseCachedOtaBundle(
                    installedOtaVersion = installedVersion,
                    bundledWebEpochSec = BuildConfig.NITRO_BUNDLED_WEB_EPOCH_SEC,
                    savedApkVersionCode = savedApkVersionCode,
                    currentApkVersionCode = BuildConfig.VERSION_CODE,
                    savedApkUpdateTimeMs = savedApkUpdateTime,
                    currentApkUpdateTimeMs = currentApkUpdateTime
                )
            ) {
                Log.i(
                    TAG,
                    "Purging stale OTA bundle v$installedVersion because APK build/install changed (bundledEpoch=${BuildConfig.NITRO_BUNDLED_WEB_EPOCH_SEC})."
                )
                deleteRecursivelyQuietly(dir)
                prefs.edit()
                    .remove(KEY_INSTALLED_VERSION)
                    .remove(KEY_INSTALLED_UPDATED_AT)
                    .remove(KEY_INSTALLED_FOR_APK_VERSION_CODE)
                    .remove(KEY_INSTALLED_FOR_APK_UPDATE_TIME)
                    .apply()
                return@runCatching null
            }

            dir
        }.getOrNull()
    }

    fun getInstalledOtaVersion(context: Context): Long {
        if (resolveActiveWebDir(context) == null) return 0L
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val version = prefs.getLong(KEY_INSTALLED_VERSION, 0L)
        return if (version > 0L) version else 0L
    }

    fun getInstalledOtaVersionLabel(context: Context): String {
        val version = getInstalledOtaVersion(context)
        return if (version > 0L) "ota-$version" else "bundled"
    }

    /**
     * Runs a silent background OTA check & update on [Dispatchers.IO].
     * Never throws exceptions and never displays UI dialogs or notifications.
     */
    suspend fun checkAndUpdateSilently(
        context: Context,
        githubRepo: String = BuildConfig.NITRO_GITHUB_REPO
    ): Boolean = withContext(Dispatchers.IO) {
        if (!isCheckRunning.compareAndSet(false, true)) {
            return@withContext false
        }
        val appContext = context.applicationContext
        val tempZipFile = File(appContext.cacheDir, TEMP_ZIP_NAME)
        val stagingDir = File(appContext.filesDir, OTA_STAGING_DIR)
        val currentDir = File(appContext.filesDir, OTA_CURRENT_DIR)
        val backupDir = File(appContext.filesDir, OTA_BACKUP_DIR)

        try {
            val urls = buildVersionCheckUrls(githubRepo)
            if (urls.isEmpty()) return@withContext false

            publishProgress(
                OtaProgressSnapshot(
                    stage = "CHECKING",
                    percent = 5,
                    timestampMillis = System.currentTimeMillis()
                )
            )

            val manifest = fetchRemoteManifest(urls)
            if (manifest == null) {
                publishProgress(OtaProgressSnapshot(stage = "IDLE", percent = 0))
                return@withContext false
            }
            val localVersion = maxOf(
                getInstalledOtaVersion(appContext),
                BuildConfig.NITRO_BUNDLED_WEB_EPOCH_SEC
            )

            if (!isRemoteVersionNewer(remoteVersion = manifest.version, localVersion = localVersion)) {
                publishProgress(OtaProgressSnapshot(stage = "IDLE", percent = 0))
                return@withContext false
            }

            fun manifestSnapshot(
                stage: String,
                percent: Int,
                downloadedBytes: Long = 0L,
                totalBytes: Long = 0L,
                errorMessage: String? = null
            ) = OtaProgressSnapshot(
                stage = stage,
                percent = percent,
                version = manifest.version,
                buildNumber = manifest.buildNumber,
                title = manifest.title,
                summary = manifest.summary,
                changelog = manifest.changelog,
                downloadedBytes = downloadedBytes,
                totalBytes = totalBytes,
                updatedAt = manifest.updatedAt,
                errorMessage = errorMessage,
                timestampMillis = System.currentTimeMillis()
            )

            publishProgress(manifestSnapshot(stage = "AVAILABLE", percent = 10))
            publishProgress(manifestSnapshot(stage = "DOWNLOADING", percent = 12))

            var lastEmittedDownloadPct = 12
            var lastEmittedDownloadMs = 0L
            val downloadedOk = downloadZipSilently(manifest.zipUrl, tempZipFile) { dlBytes, totalBytes ->
                val pct = computeDownloadPercent(dlBytes, totalBytes)
                val now = System.currentTimeMillis()
                if (pct - lastEmittedDownloadPct >= 2 || now - lastEmittedDownloadMs >= 160L || (totalBytes > 0L && dlBytes >= totalBytes)) {
                    lastEmittedDownloadPct = pct
                    lastEmittedDownloadMs = now
                    publishProgress(
                        manifestSnapshot(
                            stage = "DOWNLOADING",
                            percent = pct,
                            downloadedBytes = dlBytes,
                            totalBytes = totalBytes
                        )
                    )
                }
            }
            if (!downloadedOk) {
                publishProgress(
                    manifestSnapshot(
                        stage = "ERROR",
                        percent = lastEmittedDownloadPct,
                        errorMessage = "تعذر تنزيل ملفات التحديث — تحقق من الاتصال وأعد المحاولة."
                    )
                )
                return@withContext false
            }

            publishProgress(manifestSnapshot(stage = "EXTRACTING", percent = 75))
            deleteRecursivelyQuietly(stagingDir)
            if (!stagingDir.mkdirs()) {
                publishProgress(
                    manifestSnapshot(
                        stage = "ERROR",
                        percent = 75,
                        errorMessage = "تعذر تجهيز مجلد تثبيت التحديث."
                    )
                )
                return@withContext false
            }

            var lastEmittedExtractPct = 75
            val extractedOk = extractZipSafely(tempZipFile, stagingDir) { entriesCount ->
                val pct = (75 + ((entriesCount.coerceAtMost(45) * 15) / 45)).coerceIn(75, 90)
                if (pct - lastEmittedExtractPct >= 3) {
                    lastEmittedExtractPct = pct
                    publishProgress(manifestSnapshot(stage = "EXTRACTING", percent = pct))
                }
            }

            publishProgress(manifestSnapshot(stage = "VERIFYING", percent = 93))
            val indexHtml = File(stagingDir, "index.html")
            if (!extractedOk || !indexHtml.isFile || indexHtml.length() <= 0L) {
                deleteRecursivelyQuietly(stagingDir)
                publishProgress(
                    manifestSnapshot(
                        stage = "ERROR",
                        percent = 93,
                        errorMessage = "فشل التحقق من سلامة حزمة التحديث."
                    )
                )
                return@withContext false
            }

            publishProgress(manifestSnapshot(stage = "ACTIVATING", percent = 97))
            val swappedOk = activateStagingBundleAtomically(
                stagingDir = stagingDir,
                currentDir = currentDir,
                backupDir = backupDir
            )
            if (!swappedOk) {
                deleteRecursivelyQuietly(stagingDir)
                publishProgress(
                    manifestSnapshot(
                        stage = "ERROR",
                        percent = 97,
                        errorMessage = "تعذر تفعيل الإصدار الجديد حالياً."
                    )
                )
                return@withContext false
            }

            // Persist version & APK build stamp ONLY after extraction & atomic swap succeed.
            appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putLong(KEY_INSTALLED_VERSION, manifest.version)
                .putString(KEY_INSTALLED_UPDATED_AT, manifest.updatedAt)
                .putInt(KEY_INSTALLED_FOR_APK_VERSION_CODE, BuildConfig.VERSION_CODE)
                .putLong(KEY_INSTALLED_FOR_APK_UPDATE_TIME, readApkLastUpdateTimeMs(appContext))
                .apply()

            publishProgress(manifestSnapshot(stage = "READY", percent = 100))
            Log.i(TAG, "Silent OTA bundle v${manifest.version} staged and ready for next launch.")
            true
        } catch (t: Throwable) {
            Log.w(TAG, "Silent OTA check skipped due to error: ${t.message}")
            if (latestProgress.stage == "CHECKING") {
                publishProgress(OtaProgressSnapshot(stage = "IDLE", percent = 0))
            }
            false
        } finally {
            runCatching { tempZipFile.delete() }
            deleteRecursivelyQuietly(stagingDir)
            deleteRecursivelyQuietly(backupDir)
            isCheckRunning.set(false)
        }
    }

    internal fun parseVersionManifest(rawJson: String): OtaVersionManifest? {
        if (rawJson.isBlank()) return null
        return runCatching {
            val obj = JSONObject(rawJson)
            val version = obj.optLong("version", -1L)
            val zipUrl = obj.optString("zipUrl", "").trim()
            val updatedAt = obj.optString("updatedAt", "").trim()
            val buildNumber = obj.optInt("buildNumber", 0).coerceAtLeast(0)
            val title = obj.optString("title", "").trim()
            val summary = obj.optString("summary", "").trim()
            val changelogList = mutableListOf<String>()
            val rawChangelog = obj.optJSONArray("changelog")
            if (rawChangelog != null) {
                for (i in 0 until rawChangelog.length()) {
                    val line = rawChangelog.optString(i, "").trim()
                    if (line.isNotEmpty() && changelogList.size < 6) {
                        changelogList.add(line)
                    }
                }
            }
            if (version <= 0L) return null
            if (!zipUrl.startsWith("https://", ignoreCase = true)) return null
            OtaVersionManifest(
                version = version,
                zipUrl = zipUrl,
                updatedAt = updatedAt,
                buildNumber = buildNumber,
                title = title,
                summary = summary,
                changelog = changelogList
            )
        }.getOrNull()
    }

    internal fun isRemoteVersionNewer(remoteVersion: Long, localVersion: Long): Boolean {
        return remoteVersion > 0L && remoteVersion > localVersion
    }

    internal fun extractZipSafely(
        zipFile: File,
        targetDir: File,
        onEntryExtracted: ((Int) -> Unit)? = null
    ): Boolean {
        if (!zipFile.isFile || zipFile.length() <= 0L) return false
        val targetCanonical = try {
            targetDir.canonicalPath
        } catch (_: IOException) {
            return false
        }
        val targetPrefix = if (targetCanonical.endsWith(File.separator)) {
            targetCanonical
        } else {
            targetCanonical + File.separator
        }

        var extractedEntries = 0
        var extractedTotalBytes = 0L
        val buffer = ByteArray(8192)

        return try {
            ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
                while (true) {
                    val entry = zis.nextEntry ?: break
                    extractedEntries += 1
                    if (extractedEntries > MAX_EXTRACTED_ENTRIES) {
                        return false
                    }

                    val entryName = entry.name?.trim()?.trimStart('/') ?: continue
                    if (entryName.isEmpty() || entryName.contains('\u0000')) {
                        zis.closeEntry()
                        continue
                    }

                    val outFile = File(targetDir, entryName)
                    val outCanonical = outFile.canonicalPath
                    if (!outCanonical.startsWith(targetPrefix)) {
                        // Strict Zip-Slip prevention
                        return false
                    }

                    if (entry.isDirectory) {
                        if (!outFile.exists() && !outFile.mkdirs()) {
                            return false
                        }
                    } else {
                        val parent = outFile.parentFile
                        if (parent != null && !parent.exists() && !parent.mkdirs()) {
                            return false
                        }
                        FileOutputStream(outFile).use { fos ->
                            while (true) {
                                val read = zis.read(buffer)
                                if (read == -1) break
                                extractedTotalBytes += read
                                if (extractedTotalBytes > MAX_EXTRACTED_BYTES) {
                                    return false
                                }
                                fos.write(buffer, 0, read)
                            }
                        }
                    }
                    zis.closeEntry()
                    onEntryExtracted?.invoke(extractedEntries)
                }
            }
            extractedEntries > 0
        } catch (_: Throwable) {
            false
        }
    }

    private fun fetchRemoteManifest(urls: List<String>): OtaVersionManifest? {
        for (urlString in urls) {
            var conn: HttpURLConnection? = null
            try {
                val url = URL(urlString)
                conn = (url.openConnection() as? HttpURLConnection) ?: continue
                conn.requestMethod = "GET"
                conn.connectTimeout = VERSION_TIMEOUT_MS
                conn.readTimeout = VERSION_TIMEOUT_MS
                conn.instanceFollowRedirects = true
                conn.useCaches = false
                conn.setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
                conn.setRequestProperty("Pragma", "no-cache")
                conn.setRequestProperty("Accept", "application/json")

                val code = conn.responseCode
                if (code !in 200..299) continue

                val body = conn.inputStream.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
                val parsed = parseVersionManifest(body)
                if (parsed != null) return parsed
            } catch (_: Throwable) {
                // Silent fail & try fallback URL
            } finally {
                runCatching { conn?.disconnect() }
            }
        }
        return null
    }

    private fun downloadZipSilently(
        zipUrl: String,
        destFile: File,
        onProgress: ((downloadedBytes: Long, totalBytes: Long) -> Unit)? = null
    ): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            if (destFile.exists()) destFile.delete()
            val url = URL(zipUrl)
            conn = (url.openConnection() as? HttpURLConnection) ?: return false
            conn.requestMethod = "GET"
            conn.connectTimeout = ZIP_CONNECT_TIMEOUT_MS
            conn.readTimeout = ZIP_READ_TIMEOUT_MS
            conn.instanceFollowRedirects = true
            conn.useCaches = false
            conn.setRequestProperty("Cache-Control", "no-cache, no-store")
            conn.setRequestProperty("Pragma", "no-cache")

            val code = conn.responseCode
            if (code !in 200..299) return false

            val contentLength = conn.contentLengthLong
            if (contentLength > MAX_ZIP_BYTES) return false

            var totalBytes = 0L
            val buffer = ByteArray(16 * 1024)
            BufferedInputStream(conn.inputStream).use { input ->
                FileOutputStream(destFile).use { output ->
                    while (true) {
                        val read = input.read(buffer)
                        if (read == -1) break
                        totalBytes += read
                        if (totalBytes > MAX_ZIP_BYTES) {
                            return false
                        }
                        output.write(buffer, 0, read)
                        onProgress?.invoke(totalBytes, contentLength)
                    }
                    output.flush()
                }
            }
            totalBytes > 0L
        } catch (_: Throwable) {
            runCatching { destFile.delete() }
            false
        } finally {
            runCatching { conn?.disconnect() }
        }
    }

    private fun activateStagingBundleAtomically(
        stagingDir: File,
        currentDir: File,
        backupDir: File
    ): Boolean {
        deleteRecursivelyQuietly(backupDir)
        var movedCurrentToBackup = false

        if (currentDir.exists()) {
            if (!currentDir.renameTo(backupDir)) {
                return false
            }
            movedCurrentToBackup = true
        }

        if (stagingDir.renameTo(currentDir)) {
            deleteRecursivelyQuietly(backupDir)
            return true
        }

        // Rollback cleanly to last known good copy on rename failure
        if (movedCurrentToBackup && backupDir.exists()) {
            backupDir.renameTo(currentDir)
        }
        return false
    }

    private fun deleteRecursivelyQuietly(file: File) {
        runCatching {
            if (file.exists()) {
                file.deleteRecursively()
            }
        }
    }
}
