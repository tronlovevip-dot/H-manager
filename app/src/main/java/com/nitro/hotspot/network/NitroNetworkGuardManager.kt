package com.nitro.hotspot.network

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.nitro.hotspot.alerts.NitroLiveConnectionService
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Event-driven Android Native coordinator for **NITRO Network Guard**.
 *
 * Responsibilities:
 * 1. Observes live Wi-Fi network transitions (`TRANSPORT_WIFI`, ignoring `TRANSPORT_VPN` and never
 *    inspecting cellular) using `NetworkCallback(FLAG_INCLUDE_LOCATION_INFO)` on Android 12+ and
 *    `NetworkCallback()` on Android 7–11 — zero fast polling.
 * 2. Observes OS location mode toggles (`LocationManager.MODE_CHANGED_ACTION`) and Wi-Fi radio state
 *    toggles (`WifiManager.WIFI_STATE_CHANGED_ACTION`) in real time.
 * 3. Never trusts a cached SSID after a network disconnect or handle change; tracks per-handle
 *    `WifiInfo` and purges stale entries immediately on `onLost`.
 * 4. Runs optional non-blocking gateway confirmation (`10.0.0.1` route & MikroTik portal probe)
 *    strictly to enrich metadata — NEVER blocks an authorized NITRO SSID if ICMP/gateway probe fails.
 * 5. Enforces fail-closed side effects immediately upon leaving a NITRO network (stops live hotspot
 *    notification service and cancels captive portal notifications).
 */
class NitroNetworkGuardManager(context: Context) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val observerStarted = AtomicBoolean(false)
    private val receiversRegistered = AtomicBoolean(false)
    private val listeners = CopyOnWriteArraySet<(NetworkGuardEvaluation) -> Unit>()

    private val trackedWifiNetworks = ConcurrentHashMap<Long, Network>()
    private val callbackWifiInfoByHandle = ConcurrentHashMap<Long, WifiInfo>()
    private val gatewayProbeByHandle = ConcurrentHashMap<Long, Boolean>()
    private val probeInFlightHandles = ConcurrentHashMap.newKeySet<Long>()

    @Volatile
    private var primaryWifiHandle: Long? = null

    @Volatile
    private var lastEvaluation: NetworkGuardEvaluation = evaluateNowInternal(scheduleGatewayProbe = false)

    @Volatile
    private var lastAuthorizedState: Boolean? = null

    @Volatile
    private var transientSsidConfirmJob: Job? = null

    private val systemSettingsReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.action ?: return
            if (action == LocationManager.MODE_CHANGED_ACTION ||
                action == WifiManager.WIFI_STATE_CHANGED_ACTION
            ) {
                recheckNow(asyncGatewayProbe = false)
            }
        }
    }

    fun addStateListener(listener: (NetworkGuardEvaluation) -> Unit) {
        listeners.add(listener)
    }

    fun removeStateListener(listener: (NetworkGuardEvaluation) -> Unit) {
        listeners.remove(listener)
    }

    fun startObserving() {
        registerSystemReceiversIfNeeded()

        if (!observerStarted.compareAndSet(false, true)) {
            recheckNow(asyncGatewayProbe = true)
            return
        }

        val callback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) {
                override fun onAvailable(network: Network) {
                    val caps = runCatching { connectivityManager.getNetworkCapabilities(network) }.getOrNull()
                    handleWifiUpdated(network, caps, fromCallbackCapabilities = false)
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    handleWifiUpdated(network, networkCapabilities, fromCallbackCapabilities = true)
                }

                override fun onLost(network: Network) {
                    handleWifiLost(network)
                }
            }
        } else {
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    val caps = runCatching { connectivityManager.getNetworkCapabilities(network) }.getOrNull()
                    handleWifiUpdated(network, caps, fromCallbackCapabilities = false)
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    handleWifiUpdated(network, networkCapabilities, fromCallbackCapabilities = true)
                }

                override fun onLost(network: Network) {
                    handleWifiLost(network)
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

        recheckNow(asyncGatewayProbe = true)
    }

    private fun registerSystemReceiversIfNeeded() {
        if (!receiversRegistered.compareAndSet(false, true)) return
        val filter = IntentFilter().apply {
            addAction(LocationManager.MODE_CHANGED_ACTION)
            addAction(WifiManager.WIFI_STATE_CHANGED_ACTION)
        }
        runCatching {
            ContextCompat.registerReceiver(
                appContext,
                systemSettingsReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
        }.onFailure {
            receiversRegistered.set(false)
        }
    }

    fun isAuthorizedNow(): Boolean {
        return evaluateNowInternal(scheduleGatewayProbe = false).authorized
    }

    fun getCurrentState(): NetworkGuardEvaluation {
        return evaluateNowInternal(scheduleGatewayProbe = false)
    }

    fun buildStateJson(): String {
        return getCurrentState().toJsonObject().toString()
    }

    fun recheckNow(asyncGatewayProbe: Boolean = true): NetworkGuardEvaluation {
        val evaluation = evaluateNowInternal(scheduleGatewayProbe = asyncGatewayProbe)
        publishEvaluation(evaluation)
        return evaluation
    }

    private fun handleWifiUpdated(
        network: Network,
        caps: NetworkCapabilities?,
        fromCallbackCapabilities: Boolean
    ) {
        if (caps != null && !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return
        if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return

        val handle = network.networkHandle
        val previousPrimary = primaryWifiHandle
        if (!fromCallbackCapabilities || (previousPrimary != null && previousPrimary != handle)) {
            // Never reuse stale gateway confirmations across distinct Wi-Fi network handles.
            gatewayProbeByHandle.remove(handle)
        }

        trackedWifiNetworks[handle] = network
        primaryWifiHandle = handle

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val info = caps?.transportInfo as? WifiInfo
            if (fromCallbackCapabilities) {
                if (info != null) {
                    callbackWifiInfoByHandle[handle] = info
                } else {
                    callbackWifiInfoByHandle.remove(handle)
                }
            } else if (info != null && NitroNetworkGuardMatcher.decodeRawSsid(info.ssid) != null) {
                callbackWifiInfoByHandle[handle] = info
            }
        }

        val evaluation = evaluateNowInternal(scheduleGatewayProbe = true)
        if (evaluation.authorized) {
            transientSsidConfirmJob?.cancel()
            transientSsidConfirmJob = null
            publishEvaluation(evaluation)
            return
        }

        // On Android 12+, NetworkCallback.onAvailable() frequently arrives 100–600ms before
        // onCapabilitiesChanged() populates WifiInfo/SSID. Do not kill the live notification FGS
        // on that brief handshake blip; wait briefly for capabilities to settle before confirming.
        if (!fromCallbackCapabilities &&
            lastAuthorizedState == true &&
            evaluation.wifiConnected &&
            evaluation.status == NetworkGuardStatus.SSID_HIDDEN_OR_UNAVAILABLE
        ) {
            transientSsidConfirmJob?.cancel()
            transientSsidConfirmJob = scope.launch {
                delay(1_600L)
                val confirmed = evaluateNowInternal(scheduleGatewayProbe = false)
                publishEvaluation(confirmed)
            }
            return
        }

        transientSsidConfirmJob?.cancel()
        transientSsidConfirmJob = null
        publishEvaluation(evaluation)
    }

    private fun handleWifiLost(network: Network) {
        val lostHandle = network.networkHandle
        trackedWifiNetworks.remove(lostHandle)
        callbackWifiInfoByHandle.remove(lostHandle)
        gatewayProbeByHandle.remove(lostHandle)
        probeInFlightHandles.remove(lostHandle)

        if (primaryWifiHandle == lostHandle) {
            primaryWifiHandle = trackedWifiNetworks.keys.firstOrNull()
        }

        val evaluation = evaluateNowInternal(scheduleGatewayProbe = false)
        publishEvaluation(evaluation)
    }

    private fun resolveActiveWifiNetwork(): Network? {
        val primary = primaryWifiHandle?.let { trackedWifiNetworks[it] }
        val resolvedPrimary = AndroidSystemBridge.findTargetWifiNetwork(appContext, primary)
        if (resolvedPrimary != null) {
            val handle = resolvedPrimary.networkHandle
            trackedWifiNetworks[handle] = resolvedPrimary
            primaryWifiHandle = handle
            return resolvedPrimary
        }

        // Prune any stale handles if the OS reports no active Wi-Fi network
        trackedWifiNetworks.clear()
        callbackWifiInfoByHandle.clear()
        gatewayProbeByHandle.clear()
        primaryWifiHandle = null
        return null
    }

    private fun evaluateNowInternal(scheduleGatewayProbe: Boolean): NetworkGuardEvaluation {
        val wifiNetwork = resolveActiveWifiNetwork()
        val handle = wifiNetwork?.networkHandle
        val canReadLiveSsid = AndroidSystemBridge.hasWifiLocationPermission(appContext) &&
            AndroidSystemBridge.isLocationServicesEnabled(appContext)
        val callbackInfo = if (canReadLiveSsid && handle != null) {
            callbackWifiInfoByHandle[handle]
        } else {
            null
        }

        val wifiSnap = AndroidSystemBridge.extractWifiSnapshot(
            context = appContext,
            callbackWifiInfo = callbackInfo,
            explicitWifiNetwork = wifiNetwork
        )

        val wifiConnected = wifiSnap.optBoolean("wifiConnected", false)
        val wifiEnabled = wifiSnap.optBoolean("wifiEnabled", wifiConnected)
        val rawSsid = if (wifiSnap.isNull("ssid")) null else wifiSnap.optString("ssid", "")
        val hiddenSsid = wifiSnap.optBoolean("hiddenSsid", false)
        val permGranted = wifiSnap.optBoolean("permissionGranted", false)
        val approxOnly = wifiSnap.optBoolean("approximateLocationOnly", false)
        val locationEnabled = wifiSnap.optBoolean("locationServicesEnabled", false)

        val gatewayIp = if (wifiConnected && wifiNetwork != null) {
            AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, wifiNetwork)
        } else {
            null
        }
        val mikrotikConfirmed = if (wifiConnected && handle != null) {
            gatewayProbeByHandle[handle] == true
        } else {
            false
        }

        val evaluation = NitroNetworkGuardMatcher.evaluateGuardState(
            wifiConnected = wifiConnected,
            wifiEnabled = wifiEnabled,
            rawSsid = rawSsid,
            hiddenSsid = hiddenSsid,
            locationPermissionGranted = permGranted,
            approximateLocationOnly = approxOnly,
            locationServicesEnabled = locationEnabled,
            gatewayIp = gatewayIp,
            mikrotikGatewayConfirmed = mikrotikConfirmed,
            sdkInt = Build.VERSION.SDK_INT,
            checkedAtMillis = System.currentTimeMillis()
        )

        lastEvaluation = evaluation

        // Optional non-blocking gateway confirmation to strengthen confidence when SSID is already NITRO.
        // Never delays or blocks `AUTHORIZED` if router drops ICMP/HTTP probes.
        if (scheduleGatewayProbe &&
            evaluation.authorized &&
            wifiNetwork != null &&
            handle != null &&
            !gatewayProbeByHandle.containsKey(handle) &&
            probeInFlightHandles.add(handle)
        ) {
            scope.launch {
                try {
                    val probe = AndroidSystemBridge.probeMikrotikCaptivePortalOverWifi(
                        context = appContext,
                        explicitNetwork = wifiNetwork
                    )
                    if (trackedWifiNetworks.containsKey(handle)) {
                        gatewayProbeByHandle[handle] = probe.isMikrotikGateway
                        if (probe.isMikrotikGateway) {
                            val updated = evaluateNowInternal(scheduleGatewayProbe = false)
                            publishEvaluation(updated)
                        }
                    }
                } finally {
                    probeInFlightHandles.remove(handle)
                }
            }
        }

        return evaluation
    }

    private fun publishEvaluation(evaluation: NetworkGuardEvaluation) {
        val previousAuthorized = lastAuthorizedState
        lastAuthorizedState = evaluation.authorized

        if (!evaluation.authorized) {
            // Fail-closed: immediately stop live hotspot monitoring & cancel captive portal alerts
            // when the device leaves an authorized NITRO Wi-Fi network.
            if (previousAuthorized != false) {
                NitroLiveConnectionService.stop(appContext, clearSession = false)
                NitroNotificationHelper.cancelCaptivePortalNotification(appContext)
            }
        } else {
            transientSsidConfirmJob?.cancel()
            transientSsidConfirmJob = null
            if (previousAuthorized != true) {
                // Automatically restore Smart Live Notification when returning to NITRO Wi-Fi
                // even while the app UI is in the background.
                NitroLiveConnectionService.onNetworkAuthorized(appContext)
            }
        }

        for (listener in listeners) {
            runCatching { listener(evaluation) }
        }
    }
}
