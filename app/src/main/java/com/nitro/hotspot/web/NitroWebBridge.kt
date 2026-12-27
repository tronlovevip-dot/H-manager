package com.nitro.hotspot.web

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.util.LruCache
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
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
import com.nitro.hotspot.ota.NitroOtaManager
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.UsageAnalyticsMath
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale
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
 * Room session/alert persistence, native external URLs, notifications, system bar theming, and
 * Wi-Fi-bound MikroTik hotspot HTTP GET requests) without altering any Web UI or business logic.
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
    private val onFirewallStateChanged: () -> Unit = {},
    private val webViewProvider: () -> WebView? = { null }
) {

    private val appContext = context.applicationContext
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val iconBase64Cache = LruCache<String, String>(ICON_CACHE_MAX_ENTRIES)
    private val hotspotCookieManager = CookieManager(null, CookiePolicy.ACCEPT_ORIGINAL_SERVER)
    private val cookieLock = Any()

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
        applyDataSaverUpdateBlocking(enabled)
    }

    @JavascriptInterface
    fun setLocalVpnDataSaver(enabled: Boolean) {
        applyDataSaverUpdateBlocking(enabled)
    }

    @JavascriptInterface
    fun isDataSaverVpnEnforced(): Boolean {
        return runCatching {
            val enabled = prefs.getBoolean(KEY_DATA_SAVER, false)
            if (!enabled) return@runCatching false
            val vpnRunning = com.nitro.hotspot.firewall.NitroAppFirewallVpnService.isRunning
            val hasPermission = container.firewallRepository.hasVpnPermission()
            val blocked = container.firewallRepository.getBlockedPackages()
            vpnRunning && hasPermission && blocked.contains(PLAY_STORE_PACKAGE)
        }.getOrDefault(false)
    }

    private fun applyDataSaverUpdateBlocking(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_DATA_SAVER, enabled).apply()
        runCatching {
            container.hotspotRepository.setDataSaverEnabled(enabled)
        }
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                if (enabled) {
                    if (container.firewallRepository.hasVpnPermission() &&
                        container.firewallRepository.isPackageBlockable(PLAY_STORE_PACKAGE)
                    ) {
                        val outcome = container.firewallRepository.setPackageBlocked(PLAY_STORE_PACKAGE, true)
                        if (outcome == com.nitro.hotspot.data.repository.FirewallRepository.ToggleOutcome.BLOCKED) {
                            prefs.edit().putBoolean(KEY_DATA_SAVER_PLAY_BLOCK_OWNED, true).apply()
                            onFirewallStateChanged()
                        }
                    }
                } else if (prefs.getBoolean(KEY_DATA_SAVER_PLAY_BLOCK_OWNED, false)) {
                    container.firewallRepository.setPackageBlocked(PLAY_STORE_PACKAGE, false)
                    prefs.edit().putBoolean(KEY_DATA_SAVER_PLAY_BLOCK_OWNED, false).apply()
                    onFirewallStateChanged()
                }
            }.onFailure { err ->
                Log.w(TAG, "applyDataSaverUpdateBlocking failed", err)
            }
        }
    }

    @JavascriptInterface
    fun onLoginSuccess(username: String, speedValue: String) {
        if (!container.networkGuardManager.isAuthorizedOrAdminBypass()) return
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

    /**
     * Async Wi-Fi-bound HTTP GET for MikroTik hotspot endpoints (`/login`, `/logout`, `/status`).
     *
     * Runs strictly on `Dispatchers.IO` (never Main Thread), enforces strict SSRF host/scheme/path
     * allowlisting (`10.0.0.1`, `www.n.net`, or verified active Wi-Fi local gateway IP), binds directly
     * to the active non-VPN Wi-Fi [Network] via `wifiNetwork.openConnection(url)` (with safe fallback
     * to `url.openConnection()`), preserves session cookies via [hotspotCookieManager], and delivers
     * escaped JSON back to the WebView via `webView.post { webView.evaluateJavascript(...) }`.
     */
    @JavascriptInterface
    fun hotspotHttpGet(url: String, callbackId: String) {
        val cleanCallbackId = callbackId.trim()
        if (cleanCallbackId.isEmpty() || cleanCallbackId.length > 128) return

        bridgeScope.launch(Dispatchers.IO) {
            val resultJson = executeHotspotHttpGet(url.trim())
            deliverHotspotHttpResult(cleanCallbackId, resultJson)
        }
    }

    private fun executeHotspotHttpGet(rawUrl: String): JSONObject {
        if (!container.networkGuardManager.isAuthorizedOrAdminBypass()) {
            return JSONObject().apply {
                put("ok", false)
                put("statusCode", 0)
                put("body", "")
                put("errorCode", "NETWORK_GUARD_BLOCKED")
                put("errorMessage", "أنت غير متصل بشبكة نيترو. يرجى الاتصال بشبكة نيترو أولاً.")
            }
        }
        val activeWifiNetwork = findActiveWifiNetwork()
        val activeGatewayIp = detectActiveWifiGatewayIp(activeWifiNetwork)
        val effectiveRawUrl = if (
            !activeGatewayIp.isNullOrBlank() &&
            !activeGatewayIp.equals("10.0.0.1", ignoreCase = true) &&
            isPrivateIpv4(activeGatewayIp)
        ) {
            runCatching {
                val parsed = URL(rawUrl)
                if (parsed.host.equals("10.0.0.1", ignoreCase = true)) {
                    val pathPart = if (parsed.path.isNullOrBlank()) "/login" else parsed.path
                    val queryPart = if (parsed.query.isNullOrBlank()) "" else "?${parsed.query}"
                    "${parsed.protocol}://$activeGatewayIp$pathPart$queryPart"
                } else {
                    rawUrl
                }
            }.getOrDefault(rawUrl)
        } else {
            rawUrl
        }
        val initialUrl = validateAllowedHotspotUrl(effectiveRawUrl, activeGatewayIp)
            ?: validateAllowedHotspotUrl(rawUrl, activeGatewayIp)
            ?: return JSONObject().apply {
                put("ok", false)
                put("statusCode", 0)
                put("body", "")
                put("errorMessage", "Blocked by hotspot URL allowlist")
            }

        var currentUrl = initialUrl
        var redirectsRemaining = MAX_HOTSPOT_REDIRECTS

        while (true) {
            var connection: HttpURLConnection? = null
            try {
                val rawConn = if (activeWifiNetwork != null) {
                    runCatching { activeWifiNetwork.openConnection(currentUrl) }
                        .getOrElse { currentUrl.openConnection() }
                } else {
                    currentUrl.openConnection()
                }
                val httpConn = rawConn as? HttpURLConnection
                    ?: return JSONObject().apply {
                        put("ok", false)
                        put("statusCode", 0)
                        put("body", "")
                        put("errorMessage", "Unsupported connection type")
                    }
                connection = httpConn
                httpConn.requestMethod = "GET"
                httpConn.connectTimeout = HOTSPOT_HTTP_TIMEOUT_MS
                httpConn.readTimeout = HOTSPOT_HTTP_TIMEOUT_MS
                httpConn.instanceFollowRedirects = false
                httpConn.useCaches = false
                httpConn.setRequestProperty("Cache-Control", "no-cache")
                httpConn.setRequestProperty("Pragma", "no-cache")
                httpConn.setRequestProperty("Accept", "application/json, text/javascript, text/html, */*")

                applyStoredCookies(currentUrl, httpConn)

                val statusCode = httpConn.responseCode
                storeResponseCookies(currentUrl, httpConn)

                if (statusCode in 300..399 && redirectsRemaining > 0) {
                    val location = httpConn.getHeaderField("Location")?.trim().orEmpty()
                    if (location.isNotEmpty()) {
                        val resolved = runCatching { URL(currentUrl, location) }.getOrNull()
                        val validatedNext = resolved?.let {
                            validateAllowedHotspotUrl(it.toString(), activeGatewayIp)
                        }
                        if (validatedNext != null) {
                            currentUrl = validatedNext
                            redirectsRemaining -= 1
                            continue
                        }
                    }
                }

                val stream = if (statusCode in 200..399) {
                    runCatching { httpConn.inputStream }.getOrNull()
                } else {
                    httpConn.errorStream ?: runCatching { httpConn.inputStream }.getOrNull()
                }
                val bodyText = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { reader ->
                    val sb = StringBuilder()
                    val buf = CharArray(4096)
                    var total = 0
                    while (true) {
                        val read = reader.read(buf)
                        if (read <= 0) break
                        val allowed = minOf(read, MAX_HOTSPOT_BODY_CHARS - total)
                        if (allowed > 0) {
                            sb.append(buf, 0, allowed)
                            total += allowed
                        }
                        if (total >= MAX_HOTSPOT_BODY_CHARS) break
                    }
                    sb.toString()
                }.orEmpty()

                return JSONObject().apply {
                    put("ok", statusCode in 200..399)
                    put("statusCode", statusCode)
                    put("body", bodyText)
                    put("finalUrl", currentUrl.toString())
                }
            } catch (e: Exception) {
                return JSONObject().apply {
                    put("ok", false)
                    put("statusCode", 0)
                    put("body", "")
                    put("finalUrl", currentUrl.toString())
                    put("errorMessage", e.message ?: "Hotspot HTTP GET failed")
                }
            } finally {
                runCatching { connection?.disconnect() }
            }
        }
    }

    private fun validateAllowedHotspotUrl(rawUrl: String, activeGatewayIp: String?): URL? {
        if (rawUrl.isBlank() || rawUrl.length > 2048) return null
        val parsed = runCatching { URL(rawUrl) }.getOrNull() ?: return null
        val protocol = parsed.protocol.lowercase(Locale.ROOT)
        if (protocol != "http" && protocol != "https") return null

        val host = parsed.host.lowercase(Locale.ROOT)
        if (host.isEmpty()) return null
        val hostAllowed =
            host == "10.0.0.1" ||
                host == "www.n.net" ||
                (activeGatewayIp != null && host == activeGatewayIp.lowercase(Locale.ROOT) && isPrivateIpv4(host))
        if (!hostAllowed) return null

        val normalizedPath = (parsed.path ?: "").trimEnd('/')
        val pathAllowed =
            normalizedPath == "/login" ||
                normalizedPath == "/logout" ||
                normalizedPath == "/status"
        if (!pathAllowed) return null

        return parsed
    }

    private fun isPrivateIpv4(host: String): Boolean {
        val parts = host.split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it < 0 || it > 255 }) return false
        return octets[0] == 10 ||
            (octets[0] == 192 && octets[1] == 168) ||
            (octets[0] == 172 && octets[1] in 16..31)
    }

    private fun findActiveWifiNetwork(): Network? {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return null

        val preferred = runCatching { container.captivePortalManager.getTargetWifiNetwork() }.getOrNull()
        if (preferred != null) {
            val caps = runCatching { cm.getNetworkCapabilities(preferred) }.getOrNull()
            if (caps != null &&
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            ) {
                return preferred
            }
        }

        val active = cm.activeNetwork
        if (active != null) {
            val caps = runCatching { cm.getNetworkCapabilities(active) }.getOrNull()
            if (caps != null &&
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            ) {
                return active
            }
        }

        @Suppress("DEPRECATION")
        val allNetworks = runCatching { cm.allNetworks }.getOrNull() ?: emptyArray()
        for (network in allNetworks) {
            val caps = runCatching { cm.getNetworkCapabilities(network) }.getOrNull() ?: continue
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
            ) {
                return network
            }
        }
        return null
    }

    private fun detectActiveWifiGatewayIp(wifiNetwork: Network?): String? {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        if (cm != null && wifiNetwork != null) {
            val linkProps = runCatching { cm.getLinkProperties(wifiNetwork) }.getOrNull()
            if (linkProps != null) {
                for (route in linkProps.routes) {
                    val gw = route.gateway
                    if (route.isDefaultRoute && gw is Inet4Address) {
                        val ip = gw.hostAddress?.trim().orEmpty()
                        if (isPrivateIpv4(ip)) return ip
                    }
                }
            }
        }

        return runCatching {
            val wifiManager = appContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                ?: return@runCatching null
            @Suppress("DEPRECATION")
            val gwInt = wifiManager.dhcpInfo?.gateway ?: 0
            if (gwInt == 0) return@runCatching null
            val ip = String.format(
                Locale.US,
                "%d.%d.%d.%d",
                gwInt and 0xff,
                (gwInt shr 8) and 0xff,
                (gwInt shr 16) and 0xff,
                (gwInt shr 24) and 0xff
            )
            if (isPrivateIpv4(ip)) ip else null
        }.getOrNull()
    }

    private fun applyStoredCookies(url: URL, connection: HttpURLConnection) {
        val uri = runCatching { URI(url.protocol, url.userInfo, url.host, url.port, url.path, null, null) }
            .getOrNull() ?: return
        synchronized(cookieLock) {
            val headers = runCatching {
                hotspotCookieManager.get(uri, emptyMap())
            }.getOrNull() ?: return
            val cookieValues = headers["Cookie"] ?: headers["cookie"] ?: return
            val merged = cookieValues.filter { it.isNotBlank() }.joinToString("; ")
            if (merged.isNotEmpty()) {
                connection.setRequestProperty("Cookie", merged)
            }
        }
    }

    private fun storeResponseCookies(url: URL, connection: HttpURLConnection) {
        val uri = runCatching { URI(url.protocol, url.userInfo, url.host, url.port, url.path, null, null) }
            .getOrNull() ?: return
        val headerFields = runCatching { connection.headerFields }.getOrNull() ?: return
        synchronized(cookieLock) {
            runCatching { hotspotCookieManager.put(uri, headerFields) }
        }
    }

    private fun deliverHotspotHttpResult(callbackId: String, resultJson: JSONObject) {
        val webView = webViewProvider() ?: return
        val quotedId = JSONObject.quote(callbackId)
        val quotedPayload = JSONObject.quote(resultJson.toString())
        val js = """
            (function(){
              var id = $quotedId;
              var payload = $quotedPayload;
              if (typeof window.__onAndroidHotspotHttpResult === 'function') {
                window.__onAndroidHotspotHttpResult(id, payload);
              } else {
                window.dispatchEvent(new CustomEvent('nitro:hotspot-http-result', {
                  detail: { callbackId: id, payload: payload }
                }));
              }
            })();
        """.trimIndent()
        webView.post {
            runCatching { webView.evaluateJavascript(js, null) }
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
    fun getOtaVersion(): String {
        return NitroOtaManager.getInstalledOtaVersionLabel(appContext)
    }

    @JavascriptInterface
    fun getOtaProgressJson(): String {
        return runCatching {
            NitroOtaManager.getProgressStateJson()
        }.getOrElse {
            """{"stage":"IDLE","percent":0,"source":"android-ota"}"""
        }
    }

    @JavascriptInterface
    fun triggerOtaCheckNow(): Boolean {
        return runCatching {
            bridgeScope.launch(Dispatchers.IO) {
                NitroOtaManager.checkAndUpdateSilently(appContext)
            }
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun applyReadyOtaUpdateNow(): Boolean {
        return runCatching {
            val view = webViewProvider() ?: return false
            view.post {
                runCatching {
                    view.clearCache(true)
                    view.reload()
                }
            }
            true
        }.getOrDefault(false)
    }

    @JavascriptInterface
    fun getNativeAppInfoJson(): String {
        return JSONObject().apply {
            put("applicationId", BuildConfig.APPLICATION_ID)
            put("versionName", BuildConfig.VERSION_NAME)
            put("versionCode", BuildConfig.VERSION_CODE)
            put("otaVersion", NitroOtaManager.getInstalledOtaVersionLabel(appContext))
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
    fun setAdminNetworkBypass(enabled: Boolean): Boolean {
        return runCatching {
            container.networkGuardManager.setAdminBypass(enabled)
            true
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
            lower.startsWith("sms:") || lower.startsWith("smsto:") -> {
                val withoutScheme = trimmed.substringAfter(':')
                val recipient = withoutScheme.substringBefore('?').trim()
                val queryPart = withoutScheme.substringAfter('?', "")
                val bodyParam = queryPart
                    .split('&')
                    .firstOrNull { it.startsWith("body=", ignoreCase = true) }
                    ?.substringAfter('=')
                    ?.let { raw ->
                        runCatching { URLDecoder.decode(raw, StandardCharsets.UTF_8.name()) }
                            .getOrDefault(raw)
                    }
                    .orEmpty()
                if (recipient.isNotEmpty()) {
                    AndroidSystemBridge.openSmsErrorReport(appContext, recipient, bodyParam)
                } else {
                    AndroidSystemBridge.openExternalUrl(appContext, trimmed)
                }
            }
            lower.startsWith("http://") ||
                lower.startsWith("https://") ||
                lower.startsWith("mailto:") -> {
                AndroidSystemBridge.openExternalUrl(appContext, trimmed)
            }
        }
    }

    @JavascriptInterface
    fun saveAndShareTextFile(fileName: String, content: String, mimeType: String): Boolean {
        if (content.isEmpty()) return false
        val payloadBytes = content.toByteArray(StandardCharsets.UTF_8)
        if (payloadBytes.size > MAX_EXPORT_FILE_BYTES) {
            Log.w(TAG, "saveAndShareTextFile rejected oversized payload: ${payloadBytes.size} bytes")
            return false
        }

        val rawBaseName = fileName.trim().substringAfterLast('/').substringAfterLast('\\')
        val safeFileName = rawBaseName
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .trim('_')
            .take(96)
            .ifBlank { "nitro_backup.nitrobak" }
        val safeMimeType = mimeType.trim().ifBlank { "application/octet-stream" }

        var savedToDownloads = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeFileName)
                    put(MediaStore.Downloads.MIME_TYPE, safeMimeType)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = appContext.contentResolver
                val downloadUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                if (downloadUri != null) {
                    resolver.openOutputStream(downloadUri)?.use { out ->
                        out.write(payloadBytes)
                        out.flush()
                    }
                    val finalizeValues = ContentValues().apply {
                        put(MediaStore.Downloads.IS_PENDING, 0)
                    }
                    resolver.update(downloadUri, finalizeValues, null, null)
                    savedToDownloads = true
                }
            } catch (err: Exception) {
                Log.w(TAG, "MediaStore.Downloads write failed; continuing with FileProvider share", err)
            }
        }

        var shared = false
        try {
            val exportDir = File(appContext.cacheDir, "shared_exports").apply { mkdirs() }
            val canonicalDir = exportDir.canonicalPath
            val targetFile = File(exportDir, safeFileName)
            if (!targetFile.canonicalPath.startsWith(canonicalDir + File.separator)) {
                Log.w(TAG, "Blocked unsafe export path: ${targetFile.canonicalPath}")
                return savedToDownloads
            }
            targetFile.writeBytes(payloadBytes)

            val shareUri: Uri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                targetFile
            )
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = safeMimeType
                putExtra(Intent.EXTRA_STREAM, shareUri)
                putExtra(Intent.EXTRA_SUBJECT, safeFileName)
                clipData = ClipData.newRawUri(safeFileName, shareUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(shareIntent, safeFileName).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            appContext.startActivity(chooser)
            shared = true
        } catch (err: Exception) {
            Log.w(TAG, "FileProvider share failed for $safeFileName", err)
        }

        return savedToDownloads || shared
    }

    @JavascriptInterface
    fun getAppIntelligenceJson(
        period: String,
        customStartMillis: Long,
        customEndMillis: Long
    ): String {
        return buildAppIntelligenceJson(
            period = period,
            customStartMillis = customStartMillis,
            customEndMillis = customEndMillis,
            includeIcons = true
        )
    }

    @JavascriptInterface
    fun getAppIntelligenceJsonNoIcons(
        period: String,
        customStartMillis: Long,
        customEndMillis: Long
    ): String {
        return buildAppIntelligenceJson(
            period = period,
            customStartMillis = customStartMillis,
            customEndMillis = customEndMillis,
            includeIcons = false
        )
    }

    private fun buildAppIntelligenceJson(
        period: String,
        customStartMillis: Long,
        customEndMillis: Long,
        includeIcons: Boolean
    ): String {
        if (!container.networkGuardManager.isAuthorizedOrAdminBypass()) {
            return JSONObject().apply {
                put("supported", true)
                put("permissionGranted", container.appDataUsageRepository.hasUsageAccess())
                put("period", period)
                put("lastUpdatedMillis", System.currentTimeMillis())
                put("totalWifiBytes", 0L)
                put("totalMobileBytes", 0L)
                put("totalBytes", 0L)
                put("apps", JSONArray())
                put("errorMessage", "أنت غير متصل بشبكة نيترو. يرجى الاتصال بشبكة نيترو لعرض الاستهلاك.")
            }.toString()
        }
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
                val iconData = if (includeIcons) encodeAppIconBase64(item.packageName) else null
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
        if (!container.networkGuardManager.isAuthorizedOrAdminBypass()) {
            return false
        }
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
    fun showSupportMessageNotification(
        messageId: String,
        title: String,
        body: String,
        actorName: String
    ): Boolean {
        return NitroNotificationHelper.notifySupportMessage(
            context = appContext,
            messageId = messageId,
            title = title,
            body = body,
            actorName = actorName
        )
    }

    @JavascriptInterface
    fun clearSupportNotifications(): Boolean {
        return NitroNotificationHelper.cancelSupportNotifications(appContext)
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
        if (!container.networkGuardManager.isAuthorizedOrAdminBypass()) {
            return false
        }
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
        if (!container.networkGuardManager.isAuthorizedOrAdminBypass()) {
            return false
        }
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

    @JavascriptInterface
    fun getLocalVoucherBlocksJson(): String {
        return runCatching {
            NitroFirebaseMessagingService.getAllLocalVoucherBlocksJson(appContext)
        }.getOrDefault("[]")
    }

    @JavascriptInterface
    fun clearExpiredLocalVoucherBlocks(): Int {
        return runCatching {
            NitroFirebaseMessagingService.clearExpiredLocalVoucherBlocks(appContext)
        }.getOrDefault(0)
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
        iconBase64Cache.get(packageName)?.let { return it }
        return runCatching {
            val drawable = appContext.packageManager.getApplicationIcon(packageName)
            val bitmap = drawable.toBitmap(width = 64, height = 64, config = Bitmap.Config.ARGB_8888)
            val stream = ByteArrayOutputStream()
            try {
                bitmap.compress(Bitmap.CompressFormat.PNG, 85, stream)
            } finally {
                if (!bitmap.isRecycled) {
                    bitmap.recycle()
                }
            }
            val encoded = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
            iconBase64Cache.put(packageName, encoded)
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
        private const val TAG = "NitroWebBridge"
        private const val PREFS_NAME = "nitro_web_bridge_prefs"
        private const val KEY_DATA_SAVER = "data_saver_enabled"
        private const val KEY_DATA_SAVER_PLAY_BLOCK_OWNED = "data_saver_play_block_owned"
        private const val PLAY_STORE_PACKAGE = "com.android.vending"
        private const val HOTSPOT_HTTP_TIMEOUT_MS = 3500
        private const val MAX_HOTSPOT_REDIRECTS = 4
        private const val MAX_HOTSPOT_BODY_CHARS = 131_072
        private const val MAX_EXPORT_FILE_BYTES = 20 * 1024 * 1024
        private const val ICON_CACHE_MAX_ENTRIES = 96
    }
}
