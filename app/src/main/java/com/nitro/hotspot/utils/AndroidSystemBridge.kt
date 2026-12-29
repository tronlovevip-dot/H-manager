package com.nitro.hotspot.utils

import android.Manifest
import android.annotation.SuppressLint
import android.app.AppOpsManager
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.CaptivePortal
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.network.NitroNetworkGuardMatcher
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import org.json.JSONObject

object AndroidSystemBridge {

    fun triggerHaptic(context: Context, style: HapticStyle = HapticStyle.LIGHT) {
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }

        if (vibrator == null || !vibrator.hasVibrator()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val effect = when (style) {
                HapticStyle.LIGHT -> VibrationEffect.createOneShot(14L, 90)
                HapticStyle.MEDIUM -> VibrationEffect.createOneShot(24L, 140)
                HapticStyle.SUCCESS -> VibrationEffect.createWaveform(
                    longArrayOf(0L, 16L, 45L, 28L),
                    intArrayOf(0, 120, 0, 180),
                    -1
                )
                HapticStyle.ERROR -> VibrationEffect.createWaveform(
                    longArrayOf(0L, 35L, 40L, 35L, 40L, 50L),
                    intArrayOf(0, 180, 0, 180, 0, 220),
                    -1
                )
            }
            vibrator.vibrate(effect)
        } else {
            val durationMs = when (style) {
                HapticStyle.LIGHT -> 14L
                HapticStyle.MEDIUM -> 24L
                HapticStyle.SUCCESS -> 36L
                HapticStyle.ERROR -> 65L
            }
            @Suppress("DEPRECATION")
            vibrator.vibrate(durationMs)
        }
    }

    fun copyToClipboard(context: Context, label: String, text: String): Boolean {
        return try {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            clipboard?.setPrimaryClip(ClipData.newPlainText(label, text))
            true
        } catch (_: Exception) {
            false
        }
    }

    fun readFromClipboard(context: Context): String {
        return try {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                ?: return ""
            val clip = clipboard.primaryClip ?: return ""
            if (clip.itemCount <= 0) return ""
            clip.getItemAt(0)?.coerceToText(context)?.toString()?.trim().orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    fun openExternalUrl(context: Context, url: String) {
        val safeUrl = url.trim()
        if (safeUrl.isEmpty()) return
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(safeUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    fun openWhatsApp(context: Context, phoneNumber: String) {
        val digits = phoneNumber.replace(Regex("[^0-9+]"), "")
        openExternalUrl(context, "https://wa.me/${digits.removePrefix("+")}")
    }

    fun openDialer(context: Context, phoneNumber: String) {
        try {
            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phoneNumber")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    fun openSmsErrorReport(context: Context, smsNumber: String, messageBody: String) {
        val cleanNumber = smsNumber.trim()
        if (cleanNumber.isEmpty()) return
        try {
            val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$cleanNumber")).apply {
                if (messageBody.isNotEmpty()) {
                    putExtra("sms_body", messageBody)
                }
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            return
        } catch (err: Exception) {
            android.util.Log.w("AndroidSystemBridge", "ACTION_SENDTO SMS failed, falling back to ACTION_VIEW", err)
        }
        try {
            val encodedBody = Uri.encode(messageBody)
            val fallbackUri = if (messageBody.isNotEmpty()) {
                Uri.parse("sms:$cleanNumber?body=$encodedBody")
            } else {
                Uri.parse("sms:$cleanNumber")
            }
            val fallbackIntent = Intent(Intent.ACTION_VIEW, fallbackUri).apply {
                if (messageBody.isNotEmpty()) {
                    putExtra("sms_body", messageBody)
                }
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallbackIntent)
        } catch (err: Exception) {
            android.util.Log.w("AndroidSystemBridge", "Fallback SMS launch failed", err)
        }
    }

    enum class WifiCaptiveCheckResult {
        CLEARED,
        STILL_CAPTIVE,
        UNREACHABLE,
        NO_WIFI
    }

    data class MikrotikCaptiveProbeSnapshot(
        val wifiConnected: Boolean,
        val isValidatedByOs: Boolean,
        val isMikrotikGateway: Boolean,
        val isLoggedIn: Boolean,
        val gatewayIp: String?
    )

    @Suppress("DEPRECATION")
    fun findTargetWifiNetwork(
        context: Context,
        explicitNetwork: Network? = null
    ): Network? {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return null

        if (explicitNetwork != null) {
            val explicitCaps = runCatching { cm.getNetworkCapabilities(explicitNetwork) }.getOrNull()
            if (explicitCaps != null && explicitCaps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                return explicitNetwork
            }
        }

        val allNetworks = runCatching { cm.allNetworks }.getOrDefault(emptyArray())
        var fallbackWifi: Network? = null
        for (network in allNetworks) {
            val caps = runCatching { cm.getNetworkCapabilities(network) }.getOrNull() ?: continue
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                    return network
                }
                if (fallbackWifi == null) {
                    fallbackWifi = network
                }
            }
        }

        val active = cm.activeNetwork
        if (active != null) {
            val activeCaps = runCatching { cm.getNetworkCapabilities(active) }.getOrNull()
            if (activeCaps != null && activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                return active
            }
        }
        return fallbackWifi
    }

    fun detectWifiGatewayIp(cm: ConnectivityManager, wifiNetwork: Network): String? {
        return runCatching {
            val linkProps = cm.getLinkProperties(wifiNetwork) ?: return@runCatching null
            for (route in linkProps.routes) {
                val gw = route.gateway
                if (route.isDefaultRoute && gw is Inet4Address) {
                    val ip = gw.hostAddress?.trim().orEmpty()
                    if (ip.isNotEmpty() && ip != "0.0.0.0" && isPrivateLanHost(ip)) {
                        return@runCatching ip
                    }
                }
            }
            for (route in linkProps.routes) {
                val gw = route.gateway
                if (gw is Inet4Address) {
                    val ip = gw.hostAddress?.trim().orEmpty()
                    if (ip.isNotEmpty() && ip != "0.0.0.0" && isPrivateLanHost(ip)) {
                        return@runCatching ip
                    }
                }
            }
            null
        }.getOrNull()
    }

    private fun isPrivateLanHost(host: String): Boolean {
        val lower = host.lowercase()
        return lower.startsWith("10.") ||
            lower.startsWith("192.168.") ||
            lower == "localhost" ||
            lower == "127.0.0.1" ||
            lower.endsWith(".local") ||
            Regex("^172\\.(1[6-9]|2\\d|3[0-1])\\.").containsMatchIn(lower)
    }

    fun checkWifiCaptivePortalStatus(
        context: Context,
        explicitNetwork: Network? = null
    ): WifiCaptiveCheckResult {
        val wifiNetwork = findTargetWifiNetwork(context, explicitNetwork)
            ?: return WifiCaptiveCheckResult.NO_WIFI

        return runCatching {
            val url = URL("http://connectivitycheck.gstatic.com/generate_204")
            val conn = (wifiNetwork.openConnection(url) as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 1800
                readTimeout = 1800
                useCaches = false
                instanceFollowRedirects = false
                setRequestProperty("Connection", "close")
                setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0")
                setRequestProperty("User-Agent", "NitroHotspotAndroid/1.0")
            }
            try {
                val code = conn.responseCode
                when {
                    code == 204 -> WifiCaptiveCheckResult.CLEARED
                    code in 300..399 -> WifiCaptiveCheckResult.STILL_CAPTIVE
                    code == 200 -> {
                        val contentLen = conn.contentLength
                        if (contentLen == 0) WifiCaptiveCheckResult.CLEARED else WifiCaptiveCheckResult.STILL_CAPTIVE
                    }
                    else -> WifiCaptiveCheckResult.UNREACHABLE
                }
            } finally {
                conn.disconnect()
            }
        }.getOrElse {
            WifiCaptiveCheckResult.UNREACHABLE
        }
    }

    fun probeMikrotikCaptivePortalOverWifi(
        context: Context,
        explicitNetwork: Network? = null
    ): MikrotikCaptiveProbeSnapshot {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return MikrotikCaptiveProbeSnapshot(false, false, false, false, null)
        val wifiNetwork = findTargetWifiNetwork(context, explicitNetwork)
            ?: return MikrotikCaptiveProbeSnapshot(false, false, false, false, null)
        val caps = runCatching { cm.getNetworkCapabilities(wifiNetwork) }.getOrNull()
        val isValidated = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        val gatewayIp = detectWifiGatewayIp(cm, wifiNetwork) ?: "10.0.0.1"

        val candidates = listOf(
            "http://$gatewayIp/api_status.html",
            "http://$gatewayIp/login",
            "http://$gatewayIp/status?var=callBack"
        )
        for (targetUrl in candidates) {
            val probe = runCatching {
                val conn = (wifiNetwork.openConnection(URL(targetUrl)) as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 1300
                    readTimeout = 1400
                    useCaches = false
                    instanceFollowRedirects = false
                    setRequestProperty("Connection", "close")
                    setRequestProperty("User-Agent", "NitroHotspotAndroid/1.0")
                }
                try {
                    val code = conn.responseCode
                    val location = conn.getHeaderField("Location")
                    val stream = if (code >= 400) conn.errorStream ?: conn.inputStream else conn.inputStream
                    val body = stream?.let { input ->
                        BufferedReader(InputStreamReader(input, StandardCharsets.UTF_8)).use { reader ->
                            val sb = StringBuilder()
                            val buf = CharArray(2048)
                            var total = 0
                            while (total < 32_768) {
                                val read = reader.read(buf)
                                if (read <= 0) break
                                sb.append(buf, 0, read)
                                total += read
                            }
                            sb.toString()
                        }
                    }.orEmpty()
                    HotspotLogic.classifyMikrotikGatewayProbe(code, body, location)
                } finally {
                    conn.disconnect()
                }
            }.getOrNull()

            if (probe != null && probe.isMikrotikGateway) {
                return MikrotikCaptiveProbeSnapshot(
                    wifiConnected = true,
                    isValidatedByOs = isValidated,
                    isMikrotikGateway = true,
                    isLoggedIn = probe.isLoggedIn,
                    gatewayIp = gatewayIp
                )
            }
        }

        return MikrotikCaptiveProbeSnapshot(
            wifiConnected = true,
            isValidatedByOs = isValidated,
            isMikrotikGateway = false,
            isLoggedIn = false,
            gatewayIp = gatewayIp
        )
    }

    fun reportCaptivePortalValidated(
        context: Context,
        explicitNetwork: Network? = null,
        captivePortal: CaptivePortal? = null,
        verifyInternet: Boolean = true
    ): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val wifiNetwork = findTargetWifiNetwork(context, explicitNetwork) ?: return false

            if (verifyInternet) {
                var probe = checkWifiCaptivePortalStatus(context, wifiNetwork)
                if (probe == WifiCaptiveCheckResult.STILL_CAPTIVE) {
                    runCatching { Thread.sleep(550L) }
                    probe = checkWifiCaptivePortalStatus(context, wifiNetwork)
                }
                if (probe == WifiCaptiveCheckResult.STILL_CAPTIVE || probe == WifiCaptiveCheckResult.NO_WIFI) {
                    return false
                }
                if (probe == WifiCaptiveCheckResult.UNREACHABLE) {
                    val routerCheck = probeMikrotikCaptivePortalOverWifi(context, wifiNetwork)
                    if (!routerCheck.wifiConnected || !routerCheck.isLoggedIn) {
                        return false
                    }
                }
            }

            if (captivePortal != null) {
                runCatching { captivePortal.reportCaptivePortalDismissed() }
            }
            cm.reportNetworkConnectivity(wifiNetwork, true)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun hasUsageStatsPermission(context: Context): Boolean {
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
                ?: return false
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            }
            mode == AppOpsManager.MODE_ALLOWED
        } catch (_: Exception) {
            false
        }
    }

    fun hasPostNotificationsPermission(context: Context): Boolean {
        val osEnabled = runCatching {
            NotificationManagerCompat.from(context).areNotificationsEnabled()
        }.getOrDefault(true)
        if (!osEnabled) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun isLiveNotificationChannelEnabled(context: Context): Boolean {
        if (!hasPostNotificationsPermission(context)) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return true
        val channel = nm.getNotificationChannel(NitroNotificationHelper.CHANNEL_LIVE_CONNECTION)
            ?: return true
        return channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    fun hasCameraPermission(context: Context): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun hasWifiLocationPermission(context: Context): Boolean {
        val fineGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (fineGranted) return true
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        }
        return false
    }

    fun isApproximateLocationOnly(context: Context): Boolean {
        val fineGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (fineGranted) return false
        val coarseGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return coarseGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    }

    fun isLocationServicesEnabled(context: Context): Boolean {
        return runCatching {
            val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                ?: return@runCatching false
            LocationManagerCompat.isLocationEnabled(lm)
        }.getOrDefault(false)
    }

    fun isWifiRadioEnabled(context: Context): Boolean {
        return runCatching {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                ?: return@runCatching false
            wm.isWifiEnabled
        }.getOrDefault(false)
    }

    fun sanitizeWifiSsid(rawSsid: String?): String? {
        return NitroNetworkGuardMatcher.decodeRawSsid(rawSsid)
    }

    fun sanitizeWifiBssid(rawBssid: String?): String? {
        if (rawBssid.isNullOrBlank()) return null
        val cleaned = rawBssid.trim().lowercase()
        if (!WIFI_BSSID_REGEX.matches(cleaned)) return null
        if (cleaned == "02:00:00:00:00:00" ||
            cleaned == "00:00:00:00:00:00" ||
            cleaned == "ff:ff:ff:ff:ff:ff"
        ) {
            return null
        }
        return cleaned
    }

    private fun hasAnyForegroundLocationPermission(context: Context): Boolean {
        val fineGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (fineGranted) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun isValidForegroundLocation(location: Location?): Boolean {
        if (location == null) return false
        val lat = location.latitude
        val lng = location.longitude
        if (lat.isNaN() || lng.isNaN() || !lat.isFinite() || !lng.isFinite()) return false
        if (lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0) return false
        if (kotlin.math.abs(lat) < 1e-6 && kotlin.math.abs(lng) < 1e-6) return false
        return true
    }

    @Volatile
    private var cachedForegroundLocation: Location? = null

    @Volatile
    private var lastLiveLocationRequestMillis: Long = 0L

    private fun isBetterLocationCandidate(candidate: Location, currentBest: Location?): Boolean {
        if (!isValidForegroundLocation(candidate)) return false
        if (currentBest == null) return true
        val bestAcc = if (currentBest.hasAccuracy()) currentBest.accuracy else Float.MAX_VALUE
        val candAcc = if (candidate.hasAccuracy()) candidate.accuracy else Float.MAX_VALUE
        val timeDelta = candidate.time - currentBest.time
        val significantlyNewer = timeDelta > 2L * 60L * 1000L
        val significantlyOlder = timeDelta < -2L * 60L * 1000L
        return significantlyNewer || (!significantlyOlder && candAcc < bestAcc)
    }

    /**
     * Triggers a single non-blocking foreground location refresh (throttled to 25s) so
     * devices whose `getLastKnownLocation` cache is empty still obtain a fresh GPS/network fix.
     */
    @SuppressLint("MissingPermission")
    fun requestFreshForegroundLocationAsync(
        context: Context,
        force: Boolean = false,
        onLocationReady: ((Location) -> Unit)? = null
    ) {
        val appCtx = context.applicationContext
        if (!hasAnyForegroundLocationPermission(appCtx)) return
        if (!isLocationServicesEnabled(appCtx)) return

        val now = System.currentTimeMillis()
        val cached = cachedForegroundLocation
        if (!force && cached != null && isValidForegroundLocation(cached) &&
            cached.time > 0L && (now - cached.time) < 2L * 60L * 1000L
        ) {
            return
        }
        if (!force && (now - lastLiveLocationRequestMillis) < 25_000L) {
            return
        }
        lastLiveLocationRequestMillis = now

        runCatching {
            val lm = appCtx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                ?: return
            val candidateProviders = mutableListOf<String>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                candidateProviders.add(LocationManager.FUSED_PROVIDER)
            }
            candidateProviders.add(LocationManager.GPS_PROVIDER)
            candidateProviders.add(LocationManager.NETWORK_PROVIDER)

            val selectedProvider = candidateProviders.firstOrNull { provider ->
                runCatching { lm.isProviderEnabled(provider) }.getOrDefault(false)
            } ?: return

            val executor = ContextCompat.getMainExecutor(appCtx)
            val cancellationSignal = androidx.core.os.CancellationSignal()
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(
                { runCatching { cancellationSignal.cancel() } },
                10_000L
            )
            LocationManagerCompat.getCurrentLocation(
                lm,
                selectedProvider,
                cancellationSignal,
                executor
            ) { location ->
                if (location != null && isValidForegroundLocation(location)) {
                    if (isBetterLocationCandidate(location, cachedForegroundLocation)) {
                        cachedForegroundLocation = location
                    }
                    onLocationReady?.invoke(location)
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun extractLastKnownForegroundLocation(context: Context): Location? {
        if (!hasAnyForegroundLocationPermission(context)) return null
        if (!isLocationServicesEnabled(context)) return null
        return runCatching {
            val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
                ?: return@runCatching cachedForegroundLocation?.takeIf { isValidForegroundLocation(it) }
            val providers = mutableListOf<String>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                providers.add(LocationManager.FUSED_PROVIDER)
            }
            providers.add(LocationManager.GPS_PROVIDER)
            providers.add(LocationManager.NETWORK_PROVIDER)
            providers.add(LocationManager.PASSIVE_PROVIDER)

            val now = System.currentTimeMillis()
            val maxFixAgeMs = 24L * 60L * 60L * 1000L
            var best: Location? = cachedForegroundLocation?.takeIf {
                isValidForegroundLocation(it) && (it.time <= 0L || (now - it.time) <= maxFixAgeMs)
            }
            for (provider in providers) {
                val candidate = runCatching { lm.getLastKnownLocation(provider) }.getOrNull()
                if (candidate == null || !isValidForegroundLocation(candidate)) continue
                if (candidate.time > 0L && (now - candidate.time) > maxFixAgeMs) continue
                if (isBetterLocationCandidate(candidate, best)) {
                    best = candidate
                }
            }
            if (best != null) {
                cachedForegroundLocation = best
            }
            // If no fix or fix is stale (>3 min), warm up a fresh single-shot fix in background
            if (best == null || (best.time > 0L && (now - best.time) > 3L * 60L * 1000L)) {
                requestFreshForegroundLocationAsync(context, force = false, onLocationReady = null)
            }
            best
        }.getOrNull()
    }

    private fun formatUtcIsoTimestamp(millis: Long): String {
        val safeMillis = if (millis > 0L) millis else System.currentTimeMillis()
        val formatter = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        return formatter.format(Date(safeMillis))
    }

    fun extractWifiSnapshot(
        context: Context,
        callbackWifiInfo: WifiInfo? = null,
        explicitWifiNetwork: Network? = null
    ): JSONObject {
        val now = System.currentTimeMillis()
        val permGranted = hasWifiLocationPermission(context)
        val approxOnly = isApproximateLocationOnly(context)
        val locationEnabled = isLocationServicesEnabled(context)
        val wifiEnabled = isWifiRadioEnabled(context)
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val wifiNetwork = findTargetWifiNetwork(context, explicitWifiNetwork)
        val caps = if (wifiNetwork != null && cm != null) {
            runCatching { cm.getNetworkCapabilities(wifiNetwork) }.getOrNull()
        } else {
            null
        }
        val wifiConnected = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true

        if (!wifiConnected) {
            return JSONObject().apply {
                put("supported", true)
                put("wifiConnected", false)
                put("wifiEnabled", wifiEnabled)
                put("ssid", JSONObject.NULL)
                put("bssid", JSONObject.NULL)
                put("hiddenSsid", false)
                put("permissionGranted", permGranted)
                put("approximateLocationOnly", approxOnly)
                put("locationServicesEnabled", locationEnabled)
                put("timestampMillis", now)
                put("lat", JSONObject.NULL)
                put("lng", JSONObject.NULL)
                put("accuracy", JSONObject.NULL)
                put("capturedAt", formatUtcIsoTimestamp(now))
            }
        }

        val syncTransportWifiInfo: WifiInfo? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            caps?.transportInfo as? WifiInfo
        } else {
            null
        }

        @Suppress("DEPRECATION")
        val legacyWifiInfo: WifiInfo? = runCatching {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            wm?.connectionInfo
        }.getOrNull()

        // Android 12-15 critical fix:
        // Synchronous `cm.getNetworkCapabilities(net)?.transportInfo` returns a non-null REDACTED
        // WifiInfo (`"<unknown ssid>"`), whereas `callbackWifiInfo` obtained via
        // `NetworkCallback(FLAG_INCLUDE_LOCATION_INFO)` carries the unredacted SSID.
        // Always prioritize unredacted `callbackWifiInfo` first!
        val cleanSsid = sanitizeWifiSsid(callbackWifiInfo?.ssid)
            ?: sanitizeWifiSsid(syncTransportWifiInfo?.ssid)
            ?: sanitizeWifiSsid(legacyWifiInfo?.ssid)

        val cleanBssid = sanitizeWifiBssid(callbackWifiInfo?.bssid)
            ?: sanitizeWifiBssid(syncTransportWifiInfo?.bssid)
            ?: sanitizeWifiBssid(legacyWifiInfo?.bssid)

        val hiddenSsid = (callbackWifiInfo?.hiddenSSID == true) ||
            (syncTransportWifiInfo?.hiddenSSID == true) ||
            (legacyWifiInfo?.hiddenSSID == true)

        val foregroundFix = extractLastKnownForegroundLocation(context)
        val fixAccuracy: Double? = if (
            foregroundFix != null &&
            foregroundFix.hasAccuracy() &&
            foregroundFix.accuracy.isFinite() &&
            foregroundFix.accuracy >= 0f &&
            foregroundFix.accuracy <= 50_000f
        ) {
            foregroundFix.accuracy.toDouble()
        } else {
            null
        }
        val capturedMillis = if (foregroundFix != null && foregroundFix.time > 0L) {
            foregroundFix.time
        } else {
            now
        }

        return JSONObject().apply {
            put("supported", true)
            put("wifiConnected", true)
            put("wifiEnabled", true)
            put("ssid", cleanSsid ?: JSONObject.NULL)
            put("bssid", cleanBssid ?: JSONObject.NULL)
            put("hiddenSsid", hiddenSsid)
            put("permissionGranted", permGranted)
            put("approximateLocationOnly", approxOnly)
            put("locationServicesEnabled", locationEnabled)
            put("timestampMillis", now)
            put("lat", foregroundFix?.latitude ?: JSONObject.NULL)
            put("lng", foregroundFix?.longitude ?: JSONObject.NULL)
            put("accuracy", fixAccuracy ?: JSONObject.NULL)
            put("capturedAt", formatUtcIsoTimestamp(capturedMillis))
        }
    }

    private val WIFI_BSSID_REGEX = Regex("^([0-9a-f]{2}:){5}[0-9a-f]{2}$")

    fun isIgnoringBatteryOptimizations(context: Context): Boolean {
        return try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                ?: return true
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } catch (_: Exception) {
            false
        }
    }

    fun buildPermissionsSnapshotJson(context: Context): String {
        val notificationsGranted = hasPostNotificationsPermission(context)
        val batteryDisabled = isIgnoringBatteryOptimizations(context)
        val usageAccessGranted = hasUsageStatsPermission(context)
        val cameraGranted = hasCameraPermission(context)
        return JSONObject().apply {
            put("supported", true)
            put("sdkInt", Build.VERSION.SDK_INT)
            put("notificationsGranted", notificationsGranted)
            put("batteryOptimizationDisabled", batteryDisabled)
            put("usageAccessGranted", usageAccessGranted)
            put("cameraGranted", cameraGranted)
            put("allCriticalGranted", notificationsGranted && batteryDisabled && usageAccessGranted)
            put("allGranted", notificationsGranted && batteryDisabled && usageAccessGranted && cameraGranted)
        }.toString()
    }

    fun getRestrictBackgroundStatusCompat(context: Context): Int {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                cm.restrictBackgroundStatus
            } else {
                ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED
            }
        } catch (_: Exception) {
            ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED
        }
    }

    fun isThirdPartyVpnActive(context: Context, ownVpnRunning: Boolean): Boolean {
        if (ownVpnRunning) return false
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            @Suppress("DEPRECATION")
            cm.allNetworks.any { network ->
                val caps = cm.getNetworkCapabilities(network) ?: return@any false
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            }
        } catch (_: Exception) {
            false
        }
    }

    fun openUsageAccessSettings(context: Context) {
        try {
            val packageIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (packageIntent.resolveActivity(context.packageManager) != null) {
                context.startActivity(packageIntent)
                return
            }
        } catch (_: Exception) {
        }
        try {
            val fallbackIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallbackIntent)
        } catch (_: Exception) {
        }
    }

    fun openAppDetailsSettings(context: Context, packageName: String) {
        val cleanPkg = packageName.trim()
        if (cleanPkg.isEmpty()) return
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", cleanPkg, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_MANAGE_ALL_APPLICATIONS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallback)
            } catch (_: Exception) {
            }
        }
    }

    fun openAppNotificationSettings(context: Context) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                }
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    fun openWifiSettings(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val panelIntent = Intent(Settings.Panel.ACTION_WIFI).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (panelIntent.resolveActivity(context.packageManager) != null) {
                    context.startActivity(panelIntent)
                    return true
                }
            } catch (_: Exception) {
            }
        }
        return try {
            val wifiIntent = Intent(Settings.ACTION_WIFI_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(wifiIntent)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openLocationSourceSettings(context: Context): Boolean {
        return try {
            val locIntent = Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(locIntent)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openBatteryOptimizationSettings(context: Context): Boolean {
        if (isIgnoringBatteryOptimizations(context)) {
            return openIgnoreBatteryOptimizationListOrDetails(context)
        }
        try {
            val directIntent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (directIntent.resolveActivity(context.packageManager) != null) {
                context.startActivity(directIntent)
                return true
            }
        } catch (_: Exception) {
        }
        return openIgnoreBatteryOptimizationListOrDetails(context)
    }

    private fun openIgnoreBatteryOptimizationListOrDetails(context: Context): Boolean {
        try {
            val listIntent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (listIntent.resolveActivity(context.packageManager) != null) {
                context.startActivity(listIntent)
                return true
            }
        } catch (_: Exception) {
        }
        openAppDetailsSettings(context, context.packageName)
        return true
    }

    /**
     * Generates a stable, privacy-preserving 64-char SHA-256 device hash
     * derived from Settings.Secure.ANDROID_ID + a persistent local anchor.
     */
    fun getStableDeviceHash(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences(
            "nitro_device_guard_prefs",
            Context.MODE_PRIVATE
        )
        val androidId = runCatching {
            Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ANDROID_ID
            )?.trim().orEmpty()
        }.getOrDefault("")

        var anchor = prefs.getString("device_anchor_v1", null).orEmpty()
        if (anchor.isBlank()) {
            anchor = java.util.UUID.randomUUID().toString()
            prefs.edit().putString("device_anchor_v1", anchor).apply()
        }

        val rawIdentity = if (androidId.isNotBlank()) {
            "nitro_android_v1|$androidId|${Build.BOARD}|${Build.BRAND}|${Build.MODEL}"
        } else {
            "nitro_android_fallback_v1|$anchor|${Build.BOARD}|${Build.BRAND}|${Build.MODEL}"
        }

        val digest = java.security.MessageDigest.getInstance("SHA-256")
            .digest(rawIdentity.toByteArray(java.nio.charset.StandardCharsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}

