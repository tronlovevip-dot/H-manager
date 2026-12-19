package com.nitro.hotspot.network

import android.content.Context
import android.net.CaptivePortal
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.os.Build
import com.nitro.hotspot.alerts.NitroLiveConnectionService
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Coordinates Android Captive Portal detection, OS handoff tokens (`CaptivePortal` / `Network`),
 * proactive MikroTik Wi-Fi drop-down notifications, and post-authentication validation reporting
 * strictly against the target `TRANSPORT_WIFI` network.
 */
class NitroCaptivePortalManager(
    context: Context,
    private val isNetworkAuthorizedProvider: () -> Boolean = { true }
) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val observerStarted = AtomicBoolean(false)
    private val validationInFlight = AtomicBoolean(false)
    private val listeners = CopyOnWriteArraySet<(String) -> Unit>()

    @Volatile
    private var targetWifiNetwork: Network? = null

    @Volatile
    private var systemCaptivePortal: CaptivePortal? = null

    @Volatile
    private var launchedFromSystemPortal: Boolean = false

    @Volatile
    private var captivePortalDetected: Boolean = false

    @Volatile
    private var validatedByOs: Boolean = false

    @Volatile
    private var lastGatewayIp: String? = null

    @Volatile
    private var lastSsid: String? = null

    @Volatile
    private var lastCallbackWifiInfo: WifiInfo? = null

    @Volatile
    private var lastValidationFailedReason: String? = null

    @Volatile
    private var notifiedNetworkHandle: Long? = null

    @Volatile
    private var lastProbedHandle: Long? = null

    @Volatile
    private var lastProbeAtMillis: Long = 0L

    fun addStateListener(listener: (String) -> Unit) {
        listeners.add(listener)
    }

    fun removeStateListener(listener: (String) -> Unit) {
        listeners.remove(listener)
    }

    fun startObserving() {
        if (!observerStarted.compareAndSet(false, true)) {
            refreshCurrentWifiPortalStateAsync()
            return
        }

        val callback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) {
                override fun onAvailable(network: Network) {
                    handleWifiNetworkEvent(network, connectivityManager.getNetworkCapabilities(network))
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    (networkCapabilities.transportInfo as? WifiInfo)?.let {
                        lastCallbackWifiInfo = it
                    }
                    handleWifiNetworkEvent(network, networkCapabilities)
                }

                override fun onLost(network: Network) {
                    handleWifiNetworkLost(network)
                }
            }
        } else {
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    handleWifiNetworkEvent(network, connectivityManager.getNetworkCapabilities(network))
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        (networkCapabilities.transportInfo as? WifiInfo)?.let {
                            lastCallbackWifiInfo = it
                        }
                    }
                    handleWifiNetworkEvent(network, networkCapabilities)
                }

                override fun onLost(network: Network) {
                    handleWifiNetworkLost(network)
                }
            }
        }

        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()

        runCatching {
            connectivityManager.registerNetworkCallback(request, callback)
        }.onFailure {
            observerStarted.set(false)
        }

        refreshCurrentWifiPortalStateAsync()
    }

    fun getTargetWifiNetwork(): Network? {
        return AndroidSystemBridge.findTargetWifiNetwork(appContext, targetWifiNetwork)
    }

    fun refreshCurrentWifiPortalStateAsync() {
        val currentWifi = AndroidSystemBridge.findTargetWifiNetwork(appContext, targetWifiNetwork)
        if (currentWifi != null) {
            val caps = runCatching { connectivityManager.getNetworkCapabilities(currentWifi) }.getOrNull()
            handleWifiNetworkEvent(currentWifi, caps)
        } else {
            notifyListeners()
        }
    }

    private fun handleWifiNetworkEvent(network: Network, caps: NetworkCapabilities?) {
        if (caps != null && !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return
        if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return

        val previousHandle = targetWifiNetwork?.networkHandle
        val currentHandle = network.networkHandle
        if (previousHandle != null && previousHandle != currentHandle) {
            systemCaptivePortal = null
            launchedFromSystemPortal = false
            notifiedNetworkHandle = null
            lastValidationFailedReason = null
        }
        targetWifiNetwork = network

        val detectedGateway = AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, network)
        if (!detectedGateway.isNullOrBlank()) {
            lastGatewayIp = detectedGateway
        }
        val wifiSnapshot = AndroidSystemBridge.extractWifiSnapshot(
            context = appContext,
            callbackWifiInfo = lastCallbackWifiInfo,
            explicitWifiNetwork = network
        )
        val ssid = if (wifiSnapshot.isNull("ssid")) null else wifiSnapshot.optString("ssid").takeIf { it.isNotBlank() }
        if (!ssid.isNullOrBlank()) {
            lastSsid = ssid
        }

        val osValidated = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        if (osValidated) {
            validatedByOs = true
            captivePortalDetected = false
            lastValidationFailedReason = null
            systemCaptivePortal = null
            launchedFromSystemPortal = false
            NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
            notifyListeners()
            return
        }

        validatedByOs = false
        if (!isNetworkAuthorizedProvider()) {
            captivePortalDetected = false
            NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
            notifyListeners()
            return
        }

        val now = System.currentTimeMillis()
        val alreadyNotified = notifiedNetworkHandle == currentHandle
        val recentlyProbed = lastProbedHandle == currentHandle && (now - lastProbeAtMillis) < PROBE_COOLDOWN_MS
        if (alreadyNotified || recentlyProbed) {
            notifyListeners()
            return
        }

        lastProbedHandle = currentHandle
        lastProbeAtMillis = now

        scope.launch {
            if (!isNetworkAuthorizedProvider()) return@launch
            val probe = AndroidSystemBridge.probeMikrotikCaptivePortalOverWifi(appContext, network)
            if (!probe.wifiConnected) return@launch
            if (!probe.gatewayIp.isNullOrBlank()) {
                lastGatewayIp = probe.gatewayIp
            }

            if (probe.isMikrotikGateway && !probe.isLoggedIn) {
                captivePortalDetected = true
                lastValidationFailedReason = null
                if (notifiedNetworkHandle != currentHandle) {
                    val posted = NitroNotificationHelper.notifyCaptivePortalSignIn(
                        context = appContext,
                        ssid = lastSsid,
                        gatewayIp = lastGatewayIp
                    )
                    if (posted) {
                        notifiedNetworkHandle = currentHandle
                    }
                }
            } else if (probe.isMikrotikGateway && probe.isLoggedIn) {
                captivePortalDetected = false
                NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
                NitroLiveConnectionService.onNetworkAuthorized(appContext)
            }
            notifyListeners()
        }
    }

    private fun handleWifiNetworkLost(lostNetwork: Network) {
        val currentTarget = targetWifiNetwork
        if (currentTarget != null && currentTarget.networkHandle != lostNetwork.networkHandle) {
            return
        }
        val replacement = AndroidSystemBridge.findTargetWifiNetwork(appContext, null)
        if (replacement != null && replacement.networkHandle != lostNetwork.networkHandle) {
            handleWifiNetworkEvent(
                replacement,
                runCatching { connectivityManager.getNetworkCapabilities(replacement) }.getOrNull()
            )
            return
        }

        NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
        targetWifiNetwork = null
        systemCaptivePortal = null
        launchedFromSystemPortal = false
        captivePortalDetected = false
        validatedByOs = false
        lastGatewayIp = null
        lastSsid = null
        lastCallbackWifiInfo = null
        lastValidationFailedReason = null
        notifiedNetworkHandle = null
        lastProbedHandle = null
        clearStuckProcessBinding()
        notifyListeners()
    }

    fun attachIncomingPortalIntent(
        network: Network?,
        captivePortal: CaptivePortal?,
        gatewayHint: String?
    ) {
        val resolvedWifi = AndroidSystemBridge.findTargetWifiNetwork(appContext, network)
        if (resolvedWifi != null) {
            targetWifiNetwork = resolvedWifi
            val detected = AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, resolvedWifi)
            if (!detected.isNullOrBlank()) {
                lastGatewayIp = detected
            }
        }
        if (!gatewayHint.isNullOrBlank()) {
            lastGatewayIp = gatewayHint.trim()
        }
        if (captivePortal != null) {
            systemCaptivePortal = captivePortal
            launchedFromSystemPortal = true
        }
        captivePortalDetected = true
        validatedByOs = false
        lastValidationFailedReason = null
        NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
        notifyListeners()
    }

    fun completeValidationAfterAuth(): Boolean {
        if (!validationInFlight.compareAndSet(false, true)) {
            return validatedByOs
        }
        try {
            val wifi = AndroidSystemBridge.findTargetWifiNetwork(appContext, targetWifiNetwork)
            if (wifi == null) {
                validatedByOs = false
                lastValidationFailedReason = "NO_WIFI"
                clearStuckProcessBinding()
                notifyListeners()
                return false
            }

            targetWifiNetwork = wifi
            val token = systemCaptivePortal
            val reported = AndroidSystemBridge.reportCaptivePortalValidated(
                context = appContext,
                explicitNetwork = wifi,
                captivePortal = token,
                verifyInternet = true
            )

            if (reported) {
                validatedByOs = true
                captivePortalDetected = false
                lastValidationFailedReason = null
                systemCaptivePortal = null
                launchedFromSystemPortal = false
                NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
                clearStuckProcessBinding()
            } else {
                validatedByOs = false
                lastValidationFailedReason = "CAPTIVE_STILL_ACTIVE"
            }
            notifyListeners()
            return reported
        } finally {
            validationInFlight.set(false)
        }
    }

    fun cancelActivePortalSession(ignoreNetworkInOs: Boolean = false) {
        if (ignoreNetworkInOs) {
            runCatching { systemCaptivePortal?.ignoreNetwork() }
        }
        systemCaptivePortal = null
        launchedFromSystemPortal = false
        lastValidationFailedReason = if (ignoreNetworkInOs) "USER_CANCELLED" else null
        clearStuckProcessBinding()
        notifyListeners()
    }

    private fun clearStuckProcessBinding() {
        runCatching {
            if (connectivityManager.boundNetworkForProcess != null) {
                connectivityManager.bindProcessToNetwork(null)
            }
        }
    }

    fun buildStateJson(): String {
        val wifi = AndroidSystemBridge.findTargetWifiNetwork(appContext, targetWifiNetwork)
        val caps = if (wifi != null) {
            runCatching { connectivityManager.getNetworkCapabilities(wifi) }.getOrNull()
        } else {
            null
        }
        val wifiConnected = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
        val osValidatedNow = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        val effectiveValidated = wifiConnected && (osValidatedNow || validatedByOs)
        val gateway = if (wifi != null) {
            AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, wifi) ?: lastGatewayIp
        } else {
            lastGatewayIp
        }

        return JSONObject().apply {
            put("supported", true)
            put("wifiConnected", wifiConnected)
            put("captivePortalActive", wifiConnected && !effectiveValidated && (captivePortalDetected || launchedFromSystemPortal))
            put("launchedFromSystemPortal", launchedFromSystemPortal)
            put("hasSystemToken", systemCaptivePortal != null)
            put("validatedByOs", effectiveValidated)
            put("gatewayIp", gateway ?: JSONObject.NULL)
            put("ssid", lastSsid ?: JSONObject.NULL)
            put("lastValidationFailedReason", lastValidationFailedReason ?: JSONObject.NULL)
            put("timestampMillis", System.currentTimeMillis())
        }.toString()
    }

    private fun notifyListeners() {
        val json = buildStateJson()
        for (listener in listeners) {
            runCatching { listener(json) }
        }
    }

    companion object {
        private const val PROBE_COOLDOWN_MS = 8_000L
    }
}
