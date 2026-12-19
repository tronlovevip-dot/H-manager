package com.nitro.hotspot.web

import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.os.Build
import android.util.Base64
import android.webkit.JavascriptInterface
import androidx.core.graphics.drawable.toBitmap
import com.nitro.hotspot.BuildConfig
import com.nitro.hotspot.alerts.NitroFirebaseMessagingService
import com.nitro.hotspot.alerts.NitroLiveConnectionService
import com.nitro.hotspot.alerts.NitroLiveNotificationMath
import com.nitro.hotspot.alerts.NitroLiveNotificationPrefs
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.alerts.UsageAlertWorker
import com.nitro.hotspot.data.local.SmartAlertHistoryEntity
import com.nitro.hotspot.data.local.SmartAlertSettingsEntity
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.data.model.CustomDateRange
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.UsageAnalyticsMath
import java.io.ByteArrayOutputStream
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/**
 * Native JavaScript bridge exposed on `window.AndroidBridge` so the single-source-of-truth
 * Web frontend accesses real Android OS capabilities (haptics, NetworkStatsManager Wi-Fi usage,
 * Room session/alert persistence, native external URLs, notifications, and system bar theming)
 * without altering any Web UI or business logic.
 */
class NitroWebBridge(
    private val context: Context,
    private val container: AppContainer,
    private val onRequestNotificationsPermission: () -> Unit,
    private val onApplySystemBarTheme: (String) -> Unit,
    private val onStartGoogleSignIn: (String, String) -> Boolean = { _, _ -> false },
    private val onSyncGoogleCredential: (String, String) -> Unit = { _, _ -> },
    private val onRequestCameraPermission: () -> Unit = {},
    private val onRequestFcmTokenRefresh: () -> Unit = {},
    private val onRequestWifiLocationPermission: () -> Unit = {},
    private val onRequestFirewallVpnConsent: (String?) -> Unit = {},
    private val onFirewallStateChanged: () -> Unit = {}
) {

    private val appContext = context.applicationContext
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val iconBase64Cache = ConcurrentHashMap<String, String>()

    fun destroy() {
        bridgeScope.cancel()
    }

    @JavascriptInterface
    fun getApiBaseUrl(): String {
        return BuildConfig.NITRO_API_BASE_URL.trim().trimEnd('/')
    }

    @JavascriptInterface
    fun setSystemBarTheme(themeMode: String) {
        val normalized = if (themeMode.trim().lowercase(Locale.ROOT) == "light") "light" else "dark"
        onApplySystemBarTheme(normalized)
    }

    @JavascriptInterface
    fun vibrate(durationMs: Long) {
        val style = when {
            durationMs >= 50L -> HapticStyle.ERROR
            durationMs >= 30L -> HapticStyle.SUCCESS
            durationMs >= 18L -> HapticStyle.MEDIUM
            else -> HapticStyle.LIGHT
        }
        AndroidSystemBridge.triggerHaptic(appContext, style)
    }

    @JavascriptInterface
    fun hapticFeedback(style: String) {
        val mapped = when (style.trim().lowercase(Locale.ROOT)) {
            "error" -> HapticStyle.ERROR
            "success" -> HapticStyle.SUCCESS
            "heavy", "medium" -> HapticStyle.MEDIUM
            else -> HapticStyle.LIGHT
        }
        AndroidSystemBridge.triggerHaptic(appContext, mapped)
    }

    @JavascriptInterface
    fun setDataSaverEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_DATA_SAVER, enabled).apply()
    }

    @JavascriptInterface
    fun setLocalVpnDataSaver(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_DATA_SAVER, enabled).apply()
    }

    @JavascriptInterface
    fun onLoginSuccess(username: String, speedValue: String) {
        val cleanCode = NitroLiveNotificationMath.sanitizeVoucherCode(username)
        val cleanSpeed = speedValue.trim()
        container.mikrotikUsageRepository.resetExplicitLogoutFlag()
        NitroLiveConnectionService.onHotspotLoginSuccess(appContext, cleanCode, cleanSpeed)
        bridgeScope.launch {
            runCatching {
                container.captivePortalManager.completeValidationAfterAuth()
            }
            if (cleanCode.isNotEmpty()) {
                runCatching {
                    container.usageSessionRepository.startSession(cleanCode, cleanSpeed)
                }
            }
        }
    }

    @JavascriptInterface
    fun onLogout() {
        container.mikrotikUsageRepository.clearLiveStatus(manualLogout = true)
        NitroLiveConnectionService.stop(appContext, clearSession = true)
        bridgeScope.launch {
            runCatching {
                container.usageSessionRepository.endActiveSession()
            }
        }
    }

    @JavascriptInterface
    fun triggerHybridSync(): Boolean {
        bridgeScope.launch {
            runCatching {
                container.hybridSyncRepository.runManualSync()
            }
        }
        return true
    }

    @JavascriptInterface
    fun getNetworkStatusJson(): String {
        return runCatching {
            JSONObject().apply {
                put("connected", container.networkMonitorRepository.isCurrentlyConnected())
                put("anotherVpnActive", AndroidSystemBridge.isThirdPartyVpnActive(appContext, com.nitro.hotspot.firewall.NitroAppFirewallVpnService.isRunning))
                put("apiBaseUrl", getApiBaseUrl())
                put("timestampMillis", System.currentTimeMillis())
            }.toString()
        }.getOrElse {
            JSONObject().apply {
                put("connected", false)
                put("anotherVpnActive", false)
                put("apiBaseUrl", getApiBaseUrl())
                put("timestampMillis", System.currentTimeMillis())
            }.toString()
        }
    }

    @JavascriptInterface
    fun getNativeAppInfoJson(): String {
        return JSONObject().apply {
            put("applicationId", BuildConfig.APPLICATION_ID)
            put("versionName", BuildConfig.VERSION_NAME)
            put("versionCode", BuildConfig.VERSION_CODE)
            put("sdkInt", Build.VERSION.SDK_INT)
            put("apiBaseUrl", getApiBaseUrl())
        }.toString()
    }

    @JavascriptInterface
    fun getConnectedWifiInfoJson(): String {
        return runCatching {
            container.networkMonitorRepository.getCurrentWifiSnapshotJson()
        }.getOrElse {
            JSONObject().apply {
                put("supported", true)
                put("wifiConnected", false)
                put("ssid", JSONObject.NULL)
                put("bssid", JSONObject.NULL)
                put("permissionGranted", AndroidSystemBridge.hasWifiLocationPermission(appContext))
                put("timestampMillis", System.currentTimeMillis())
            }.toString()
        }
    }

    @JavascriptInterface
    fun requestWifiLocationPermission(): Boolean {
        onRequestWifiLocationPermission()
        return true
    }

    @JavascriptInterface
    fun getNetworkGuardStateJson(): String {
        return runCatching {
            container.networkGuardManager.buildStateJson()
        }.getOrElse {
            JSONObject().apply {
                put("supported", true)
                put("status", "WIFI_DISCONNECTED")
                put("authorized", false)
                put("wifiConnected", false)
                put("wifiEnabled", false)
                put("checkedAtMillis", System.currentTimeMillis())
            }.toString()
        }
    }

    @JavascriptInterface
    fun recheckNetworkGuard(): String {
        return runCatching {
            container.networkGuardManager.recheckNow(asyncGatewayProbe = true)
                .toJsonObject()
                .toString()
        }.getOrElse {
            getNetworkGuardStateJson()
        }
    }

    @JavascriptInterface
    fun isNetworkGuardAuthorized(): Boolean {
        return runCatching {
            container.networkGuardManager.isAuthorizedNow()
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun openWifiSettings(): Boolean {
        return AndroidSystemBridge.openWifiSettings(appContext)
    }

    @JavascriptInterface
    fun openLocationSettings(): Boolean {
        return AndroidSystemBridge.openLocationSourceSettings(appContext)
    }

    @JavascriptInterface
    fun closeCaptivePortal() {
        bridgeScope.launch {
            runCatching {
                container.captivePortalManager.completeValidationAfterAuth()
            }
        }
    }

    @JavascriptInterface
    fun getCaptivePortalStateJson(): String {
        return runCatching {
            container.captivePortalManager.buildStateJson()
        }.getOrElse {
            JSONObject().apply {
                put("supported", true)
                put("wifiConnected", false)
                put("captivePortalActive", false)
                put("launchedFromSystemPortal", false)
                put("hasSystemToken", false)
                put("validatedByOs", false)
                put("gatewayIp", JSONObject.NULL)
                put("ssid", JSONObject.NULL)
                put("lastValidationFailedReason", JSONObject.NULL)
                put("timestampMillis", System.currentTimeMillis())
            }.toString()
        }
    }

    @JavascriptInterface
    fun recheckCaptivePortal(): Boolean {
        bridgeScope.launch {
            runCatching {
                container.captivePortalManager.completeValidationAfterAuth()
            }
        }
        return true
    }

    @JavascriptInterface
    fun cancelCaptivePortalSession(ignoreNetwork: Boolean): Boolean {
        container.captivePortalManager.cancelActivePortalSession(ignoreNetwork)
        return true
    }

    @JavascriptInterface
    fun readClipboardText(): String {
        return AndroidSystemBridge.readFromClipboard(appContext)
    }

    @JavascriptInterface
    fun openExternalUrl(url: String) {
        val trimmed = url.trim()
        if (trimmed.isEmpty()) return
        val lower = trimmed.lowercase(Locale.ROOT)
        when {
            lower.startsWith("tel:") -> {
                AndroidSystemBridge.openDialer(appContext, trimmed.removePrefix("tel:"))
            }
            lower.startsWith("http://") ||
                lower.startsWith("https://") ||
                lower.startsWith("sms:") ||
                lower.startsWith("smsto:") ||
                lower.startsWith("mailto:") -> {
                AndroidSystemBridge.openExternalUrl(appContext, trimmed)
            }
        }
    }

    @JavascriptInterface
    fun getAppIntelligenceJson(
        period: String,
        customStartMillis: Long,
        customEndMillis: Long
    ): String {
        val resolvedPeriod = mapPeriod(period)
        val customRange = if (
            resolvedPeriod == AppUsagePeriod.CUSTOM &&
            customStartMillis > 0L &&
            customEndMillis >= customStartMillis
        ) {
            CustomDateRange(startMillis = customStartMillis, endMillis = customEndMillis)
        } else {
            null
        }

        return runCatching {
            val result = runBlocking(Dispatchers.IO) {
                container.appDataUsageRepository.loadWifiUsageByApp(resolvedPeriod, customRange)
            }

            val appsArray = JSONArray()
            for (item in result.items) {
                val iconData = encodeAppIconBase64(item.packageName)
                val obj = JSONObject().apply {
                    put("uid", item.uid)
                    put("packageName", item.packageName)
                    put("appName", item.appName)
                    put("wifiRxBytes", item.wifiRxBytes)
                    put("wifiTxBytes", item.wifiTxBytes)
                    put("mobileRxBytes", item.mobileRxBytes)
                    put("mobileTxBytes", item.mobileTxBytes)
                    put("rxBytes", item.rxBytes)
                    put("txBytes", item.txBytes)
                    put("totalBytes", item.totalBytes)
                    put("previousPeriodBytes", item.previousPeriodBytes)
                    if (item.growthPercent != null) {
                        put("growthPercent", item.growthPercent.toDouble())
                    } else {
                        put("growthPercent", JSONObject.NULL)
                    }
                    put("percentOfTotal", item.percentOfTotal.toDouble())
                    put("isBlocked", item.isBlocked)
                    put("isBackgroundRestricted", item.isBackgroundRestricted)
                    put("isSystemApp", item.isSystemApp)
                    put("lastUpdatedMillis", item.lastUpdatedMillis)
                    if (iconData != null) {
                        put("iconBase64", iconData)
                    } else {
                        put("iconBase64", JSONObject.NULL)
                    }
                }
                appsArray.put(obj)
            }

            JSONObject().apply {
                put("supported", true)
                put("permissionGranted", result.permissionGranted)
                put("period", period)
                put("periodStartMillis", customRange?.startMillis ?: 0L)
                put("periodEndMillis", customRange?.endMillis ?: result.lastUpdatedMillis)
                put("lastUpdatedMillis", result.lastUpdatedMillis)
                put("isSystemEstimate", result.isSystemEstimate)
                put("estimateNoticeAr", result.estimateNotice)
                put("totalWifiBytes", result.totalWifiBytes)
                put("totalMobileBytes", result.totalMobileBytes)
                put("totalBytes", result.totalBytes)
                put("apps", appsArray)
                if (result.errorMessage != null) {
                    put("errorMessage", result.errorMessage)
                } else {
                    put("errorMessage", JSONObject.NULL)
                }
            }.toString()
        }.getOrElse { err ->
            JSONObject().apply {
                put("supported", true)
                put("permissionGranted", container.appDataUsageRepository.hasUsageAccess())
                put("period", period)
                put("lastUpdatedMillis", System.currentTimeMillis())
                put("totalWifiBytes", 0L)
                put("totalMobileBytes", 0L)
                put("totalBytes", 0L)
                put("apps", JSONArray())
                put("errorMessage", err.message ?: "تعذر قراءة بيانات استهلاك التطبيقات حالياً.")
            }.toString()
        }
    }

    @JavascriptInterface
    fun getUsageSessionsJson(): String {
        return runCatching {
            val sessions = runBlocking(Dispatchers.IO) {
                container.usageSessionRepository.getRecentSessionsWithTopApp(25)
            }
            val arr = JSONArray()
            for (s in sessions) {
                arr.put(
                    JSONObject().apply {
                        put("id", s.id)
                        put("voucherCode", s.voucherCode)
                        put("speedProfile", s.speedProfile)
                        put("startTimeMillis", s.startTimeMillis)
                        if (s.endTimeMillis != null) {
                            put("endTimeMillis", s.endTimeMillis)
                        } else {
                            put("endTimeMillis", JSONObject.NULL)
                        }
                        put("totalRxBytes", s.totalRxBytes)
                        put("totalTxBytes", s.totalTxBytes)
                        put("wifiBytes", s.wifiBytes)
                        put("mobileBytes", s.mobileBytes)
                        put("isActive", s.isActive)
                        put("topAppName", s.topAppName)
                    }
                )
            }
            arr.toString()
        }.getOrDefault("[]")
    }

    @JavascriptInterface
    fun getSmartAlertSettingsJson(): String {
        return runCatching {
            val entity = runBlocking(Dispatchers.IO) {
                container.database.smartAlertDao().getSettings() ?: SmartAlertSettingsEntity()
            }
            val quotaEnabled = UsageAlertWorker.isQuotaAlertEnabled(appContext)
            JSONObject().apply {
                put("enabled", entity.enabled)
                put("thresholdMb", entity.thresholdMb)
                put("minThresholdMb", entity.thresholdMb.toInt())
                put("windowMinutes", entity.windowMinutes)
                put("sensitivity", entity.sensitivity)
                put("quotaAlertEnabled", quotaEnabled)
                put("quotaWarningPercent", entity.quotaWarningPercent)
                put("timeAlertEnabled", entity.timeAlertEnabled)
                put("timeWarningMinutes", entity.timeWarningMinutes)
                put("soundAlertsEnabled", entity.soundAlertsEnabled)
                put("cooldownMinutes", entity.cooldownMinutes)
                put("foregroundMonitorEnabled", entity.foregroundMonitorEnabled)
                put("excludedPackages", csvToJsonArray(entity.excludedPackagesCsv))
                put("monitoredPackages", csvToJsonArray(entity.monitoredPackagesCsv))
                put("updatedAtMillis", entity.updatedAtMillis)
            }.toString()
        }.getOrDefault("{}")
    }

    @JavascriptInterface
    fun saveSmartAlertSettingsJson(json: String): Boolean {
        return runCatching {
            val obj = JSONObject(json)
            val resolvedThresholdMb = when {
                obj.has("minThresholdMb") -> obj.optDouble("minThresholdMb", 120.0)
                else -> obj.optDouble("thresholdMb", 250.0)
            }.coerceIn(10.0, 50_000.0)
            val quotaAlertEnabled = obj.optBoolean("quotaAlertEnabled", true)
            val entity = SmartAlertSettingsEntity(
                id = 1,
                enabled = obj.optBoolean("enabled", true),
                thresholdMb = resolvedThresholdMb,
                windowMinutes = obj.optInt("windowMinutes", 15).coerceIn(1, 1440),
                sensitivity = obj.optString("sensitivity", "medium").ifBlank { "medium" },
                quotaWarningPercent = obj.optInt("quotaWarningPercent", 20).coerceIn(5, 80),
                timeAlertEnabled = obj.optBoolean("timeAlertEnabled", true),
                timeWarningMinutes = obj.optInt("timeWarningMinutes", 15).coerceIn(1, 180),
                soundAlertsEnabled = obj.optBoolean("soundAlertsEnabled", true),
                cooldownMinutes = obj.optInt("cooldownMinutes", 15).coerceIn(1, 240),
                foregroundMonitorEnabled = obj.optBoolean("foregroundMonitorEnabled", false),
                excludedPackagesCsv = jsonArrayToCsv(obj.optJSONArray("excludedPackages")),
                monitoredPackagesCsv = jsonArrayToCsv(obj.optJSONArray("monitoredPackages")),
                updatedAtMillis = System.currentTimeMillis()
            )
            UsageAlertWorker.setQuotaAlertEnabled(appContext, quotaAlertEnabled)
            runBlocking(Dispatchers.IO) {
                container.database.smartAlertDao().upsertSettings(entity)
            }
            UsageAlertWorker.schedulePeriodic(
                appContext,
                enabled = entity.enabled || quotaAlertEnabled || entity.timeAlertEnabled
            )
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getSmartAlertHistoryJson(): String {
        return runCatching {
            val history = runBlocking(Dispatchers.IO) {
                container.database.smartAlertDao().getHistory(50)
            }
            val arr = JSONArray()
            for (item in history) {
                arr.put(
                    JSONObject().apply {
                        put("id", item.id)
                        put("packageName", item.packageName)
                        put("appName", item.appName)
                        put("severity", item.severity)
                        put("title", item.title)
                        put("message", item.message)
                        put("deltaMb", item.deltaMb)
                        put("rateMbPerMin", item.rateMbPerMin)
                        put("createdAtMillis", item.createdAtMillis)
                    }
                )
            }
            arr.toString()
        }.getOrDefault("[]")
    }

    @JavascriptInterface
    fun getFirewallStateJson(): String {
        return runCatching {
            container.firewallRepository.buildStateJson()
        }.getOrElse {
            JSONObject().apply {
                put("supported", false)
                put("vpnPermissionGranted", false)
                put("vpnActive", false)
                put("anotherVpnActive", AndroidSystemBridge.isThirdPartyVpnActive(appContext, false))
                put("blockedPackages", JSONArray())
                put("blockedCount", 0)
                put("lastUpdatedMillis", System.currentTimeMillis())
                put("osBackgroundRestrictionSupported", true)
            }.toString()
        }
    }

    @JavascriptInterface
    fun setPackageInternetBlocked(packageName: String, blocked: Boolean): Boolean {
        val cleanPkg = packageName.trim()
        if (cleanPkg.isEmpty()) return false
        return when (container.firewallRepository.setPackageBlocked(cleanPkg, blocked)) {
            com.nitro.hotspot.data.repository.FirewallRepository.ToggleOutcome.BLOCKED,
            com.nitro.hotspot.data.repository.FirewallRepository.ToggleOutcome.UNBLOCKED -> {
                onFirewallStateChanged()
                true
            }
            com.nitro.hotspot.data.repository.FirewallRepository.ToggleOutcome.NEEDS_VPN_CONSENT -> {
                onRequestFirewallVpnConsent(cleanPkg)
                false
            }
            com.nitro.hotspot.data.repository.FirewallRepository.ToggleOutcome.INVALID_PACKAGE -> false
        }
    }

    @JavascriptInterface
    fun requestFirewallVpnPermission() {
        onRequestFirewallVpnConsent(null)
    }

    @JavascriptInterface
    fun stopFirewallVpnService(): Boolean {
        val stopped = container.firewallRepository.stopFirewallAndClearAll()
        onFirewallStateChanged()
        return stopped
    }

    @JavascriptInterface
    fun openAppBackgroundDataSettings(packageName: String) {
        AndroidSystemBridge.openAppDetailsSettings(appContext, packageName)
    }

    @JavascriptInterface
    fun openUsageAccessSettings() {
        AndroidSystemBridge.openUsageAccessSettings(appContext)
    }

    @JavascriptInterface
    fun requestNotificationsPermission() {
        onRequestNotificationsPermission()
    }

    @JavascriptInterface
    fun openAppNotificationSettings() {
        AndroidSystemBridge.openAppNotificationSettings(appContext)
    }

    @JavascriptInterface
    fun getPermissionsStatusJson(): String {
        return AndroidSystemBridge.buildPermissionsSnapshotJson(appContext)
    }

    @JavascriptInterface
    fun requestBatteryOptimizationExemption(): Boolean {
        return AndroidSystemBridge.openBatteryOptimizationSettings(appContext)
    }

    @JavascriptInterface
    fun requestCameraPermission(): Boolean {
        onRequestCameraPermission()
        return true
    }

    @JavascriptInterface
    fun openAppSystemSettings(): Boolean {
        AndroidSystemBridge.openAppDetailsSettings(appContext, appContext.packageName)
        return true
    }

    @JavascriptInterface
    fun getFcmToken(): String {
        return NitroFirebaseMessagingService.getCachedFcmToken(appContext)
    }

    @JavascriptInterface
    fun requestFcmTokenRefresh(): Boolean {
        onRequestFcmTokenRefresh()
        return true
    }

    @JavascriptInterface
    fun setPushDeviceRole(role: String): Boolean {
        NitroFirebaseMessagingService.saveCachedDeviceRole(appContext, role)
        return true
    }

    @JavascriptInterface
    fun getNotificationSnoozeUntilMillis(): Long {
        return NitroNotificationHelper.getNotificationSnoozeUntilMillis(appContext)
    }

    @JavascriptInterface
    fun snoozeNotificationsForHours(hours: Int): Long {
        return NitroNotificationHelper.snoozeAllNotificationsForHours(appContext, hours)
    }

    @JavascriptInterface
    fun clearNotificationSnooze(): Boolean {
        return NitroNotificationHelper.clearNotificationSnooze(appContext)
    }

    @JavascriptInterface
    fun showBroadcastNotification(
        broadcastId: String,
        title: String,
        body: String,
        targetRoute: String
    ): Boolean {
        return NitroNotificationHelper.notifyBroadcastAlert(
            context = appContext,
            broadcastId = broadcastId,
            title = title,
            body = body,
            targetRoute = targetRoute
        )
    }

    @JavascriptInterface
    fun showSessionAlertNotification(
        alertType: String,
        title: String,
        message: String,
        severity: String,
        soundEnabled: Boolean
    ): Boolean {
        val posted = NitroNotificationHelper.notifySessionAlert(
            context = appContext,
            alertType = alertType,
            title = title,
            body = message,
            severity = severity,
            soundEnabled = soundEnabled
        )
        val cleanType = alertType.trim().lowercase()
        val pkg = when (cleanType) {
            "quota_exhausted" -> "__nitro_quota_exhausted__"
            "time_expired" -> "__nitro_time_expired__"
            else -> if (cleanType.startsWith("time")) "__nitro_time__" else "__nitro_quota__"
        }
        val appLabel = if (cleanType.startsWith("time")) "وقت الكرت" else "رصيد الباقة"
        bridgeScope.launch {
            runCatching {
                container.database.smartAlertDao().insertAlert(
                    SmartAlertHistoryEntity(
                        packageName = pkg,
                        appName = appLabel,
                        severity = "QUOTA_LOW",
                        title = title.trim(),
                        message = message.trim(),
                        deltaMb = 0.0,
                        rateMbPerMin = 0.0,
                        createdAtMillis = System.currentTimeMillis()
                    )
                )
            }
        }
        return posted
    }

    @JavascriptInterface
    fun syncLiveHotspotTelemetryJson(json: String): Boolean {
        return runCatching {
            val obj = JSONObject(json)
            val loggedIn = obj.optBoolean("loggedIn", false)
            val username = NitroLiveNotificationMath.sanitizeVoucherCode(obj.optString("username", ""))
            val bytesIn = obj.optLong("bytesIn", 0L).coerceAtLeast(0L)
            val bytesOut = obj.optLong("bytesOut", 0L).coerceAtLeast(0L)
            val remainProvided = obj.has("remainBytes") && !obj.isNull("remainBytes")
            val remainBytes: Long? = if (remainProvided) obj.optLong("remainBytes", 0L).coerceAtLeast(0L) else null
            val uptimeRaw = obj.optString("uptime", "")
            val timeLeftRaw = obj.optString("timeLeft", "").trim()
            val validityRaw = obj.optString("validity", "").trim()
            val expiresAtMillis = obj.optLong("expiresAtMillis", 0L).takeIf { it > 0L }
            val speedProfile = NitroLiveNotificationMath.sanitizeSpeedProfile(obj.optString("speedProfile", ""))
            val usedBytes: Long? = if (bytesIn > 0L || bytesOut > 0L || remainProvided) {
                (bytesIn + bytesOut).coerceAtLeast(0L)
            } else {
                null
            }
            val hasDataQuota = obj.optBoolean("hasDataQuota", (remainBytes ?: 0L) > 0L)
            val timeLeftSec = UsageAnalyticsMath.parseFlexibleDuration(timeLeftRaw)
            val hasTimeLimit = if (obj.has("hasTimeLimit")) {
                obj.optBoolean("hasTimeLimit", timeLeftRaw.isNotBlank() || timeLeftSec > 0L)
            } else {
                timeLeftRaw.isNotBlank() || timeLeftSec > 0L
            }
            val telemetryKnown = if (obj.has("telemetryKnown")) {
                obj.optBoolean("telemetryKnown", false)
            } else {
                remainProvided || hasDataQuota || hasTimeLimit || timeLeftRaw.isNotBlank()
            }

            container.mikrotikUsageRepository.updateLiveStatusFromWeb(
                loggedIn = loggedIn,
                username = username,
                bytesIn = bytesIn,
                bytesOut = bytesOut,
                remainBytes = remainBytes,
                uptimeRaw = uptimeRaw,
                timeLeftRaw = timeLeftRaw,
                validityRaw = validityRaw,
                hasDataQuota = hasDataQuota,
                hasTimeLimit = hasTimeLimit,
                telemetryKnown = telemetryKnown
            )
            NitroLiveConnectionService.onHotspotTelemetrySynced(
                context = appContext,
                loggedIn = loggedIn,
                username = username,
                remainBytes = remainBytes,
                usedBytes = usedBytes,
                hasDataQuota = hasDataQuota,
                timeLeftSeconds = if (hasTimeLimit) timeLeftSec else null,
                hasTimeLimit = hasTimeLimit,
                telemetryKnown = telemetryKnown,
                validityRaw = validityRaw.ifBlank { null },
                expiresAtMillis = expiresAtMillis,
                speedProfile = speedProfile.ifEmpty { null }
            )
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getLiveNotificationSettingsJson(): String {
        return runCatching {
            val current = NitroLiveNotificationPrefs.loadSettings(appContext)
            NitroLiveNotificationPrefs.settingsToJson(current).toString()
        }.getOrDefault("{}")
    }

    @JavascriptInterface
    fun saveLiveNotificationSettingsJson(json: String): Boolean {
        return runCatching {
            val current = NitroLiveNotificationPrefs.loadSettings(appContext)
            val parsed = NitroLiveNotificationPrefs.parseSettingsFromJson(json, current)
            val saved = NitroLiveNotificationPrefs.saveSettings(appContext, parsed)
            NitroLiveConnectionService.onSettingsChanged(appContext, saved)
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getLiveNotificationStateJson(): String {
        return runCatching {
            NitroLiveConnectionService.buildRuntimeStateJson(appContext)
        }.getOrDefault("{}")
    }

    @JavascriptInterface
    fun refreshLiveNotificationNow(): Boolean {
        return runCatching {
            NitroLiveConnectionService.triggerRefresh(appContext)
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun startGoogleSignIn(state: String, authBaseUrl: String): Boolean {
        return onStartGoogleSignIn(state, authBaseUrl)
    }

    @JavascriptInterface
    fun syncGoogleCredential(idToken: String, accessToken: String) {
        onSyncGoogleCredential(idToken, accessToken)
    }

    @JavascriptInterface
    fun signOutNativeAccount() {
        bridgeScope.launch {
            runCatching {
                container.authRepository.signOut()
            }
        }
    }

    private fun mapPeriod(raw: String): AppUsagePeriod {
        return when (raw.trim().lowercase(Locale.ROOT)) {
            "session", "current_session", "current-session" -> AppUsagePeriod.CURRENT_SESSION
            "week", "7d" -> AppUsagePeriod.WEEK
            "month", "30d" -> AppUsagePeriod.MONTH
            "custom" -> AppUsagePeriod.CUSTOM
            else -> AppUsagePeriod.TODAY
        }
    }

    private fun encodeAppIconBase64(packageName: String): String? {
        if (packageName.isBlank() || packageName.startsWith("uid.") || packageName.startsWith("android.")) {
            return null
        }
        iconBase64Cache[packageName]?.let { return it }
        return runCatching {
            val drawable = appContext.packageManager.getApplicationIcon(packageName)
            val bitmap = drawable.toBitmap(width = 64, height = 64, config = Bitmap.Config.ARGB_8888)
            val stream = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 85, stream)
            val encoded = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
            if (iconBase64Cache.size < 120) {
                iconBase64Cache[packageName] = encoded
            }
            encoded
        }.getOrNull()
    }

    private fun csvToJsonArray(csv: String): JSONArray {
        val arr = JSONArray()
        csv.split(',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .forEach { arr.put(it) }
        return arr
    }

    private fun jsonArrayToCsv(array: JSONArray?): String {
        if (array == null) return ""
        val items = mutableListOf<String>()
        for (i in 0 until array.length()) {
            val value = array.optString(i, "").trim()
            if (value.isNotEmpty()) items += value
        }
        return items.joinToString(",")
    }

    companion object {
        const val INTERFACE_NAME = "AndroidBridge"
        private const val PREFS_NAME = "nitro_web_bridge_prefs"
        private const val KEY_DATA_SAVER = "data_saver_enabled"
    }
}
