package com.nitro.hotspot.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Live coordinator for NITRO Network Guard.
 *
 * Uses [NetworkGuard.probeNitroNetwork] (`http://www.n.net/login` over `TRANSPORT_WIFI`,
 * checking `link-login-only="http://www.n.net/login"` with `ignoreCase = true`) off the
 * main thread, observes Wi-Fi connectivity changes via [ConnectivityManager.NetworkCallback],
 * and pushes live authorization snapshots to `MainActivity`, `NitroWebBridge`,
 * `NitroLiveConnectionService`, and `UsageAlertWorker`.
 */
class NitroNetworkGuardManager(context: Context) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val listeners = CopyOnWriteArraySet<(NetworkGuardEvaluation) -> Unit>()
    private val guardScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val observing = AtomicBoolean(false)
    private val adminBypass = AtomicBoolean(false)

    @Volatile
    private var activeWifiNetwork: Network? = null

    @Volatile
    private var probeJob: Job? = null

    @Volatile
    private var currentEvaluation: NetworkGuardEvaluation = buildInitialEvaluation()

    private val wifiNetworkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val caps = runCatching { connectivityManager.getNetworkCapabilities(network) }.getOrNull()
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) return
            activeWifiNetwork = network
            scheduleProbe(
                preferredWifi = network,
                emitVerifying = !currentEvaluation.authorized,
                delayMs = 250L,
                retryOnceOnFailure = true
            )
        }

        override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
            if (!networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return
            if (networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return
            val switched = activeWifiNetwork?.networkHandle != network.networkHandle
            activeWifiNetwork = network
            val now = System.currentTimeMillis()
            val shouldReprobeUnauthorized =
                !currentEvaluation.authorized &&
                    currentEvaluation.status != NetworkGuardStatus.VERIFYING &&
                    (now - currentEvaluation.checkedAtMillis) >= 1500L
            if (switched || !currentEvaluation.wifiConnected || shouldReprobeUnauthorized) {
                scheduleProbe(
                    preferredWifi = network,
                    emitVerifying = !currentEvaluation.authorized,
                    delayMs = 200L,
                    retryOnceOnFailure = switched || !currentEvaluation.wifiConnected
                )
            }
        }

        override fun onLost(network: Network) {
            if (activeWifiNetwork != null && activeWifiNetwork?.networkHandle != network.networkHandle) {
                return
            }
            val replacement = NetworkGuard.findActiveWifiNetwork(connectivityManager, null)
            if (replacement != null && replacement.networkHandle != network.networkHandle) {
                activeWifiNetwork = replacement
                scheduleProbe(
                    preferredWifi = replacement,
                    emitVerifying = false,
                    delayMs = 250L,
                    retryOnceOnFailure = true
                )
                return
            }
            activeWifiNetwork = null
            probeJob?.cancel()
            val disconnected = buildEvaluation(
                status = NetworkGuardStatus.WIFI_DISCONNECTED,
                authorized = false,
                wifiConnected = false,
                gatewayIp = null,
                mikrotikConfirmed = false
            )
            updateAndPublish(disconnected)
        }
    }

    fun addStateListener(listener: (NetworkGuardEvaluation) -> Unit) {
        listeners.add(listener)
    }

    fun removeStateListener(listener: (NetworkGuardEvaluation) -> Unit) {
        listeners.remove(listener)
    }

    fun setAdminBypass(enabled: Boolean) {
        adminBypass.set(enabled)
    }

    fun isAdminBypassEnabled(): Boolean = adminBypass.get()

    fun isAuthorizedOrAdminBypass(): Boolean {
        return adminBypass.get() || isAuthorizedNow()
    }

    fun startObserving() {
        if (observing.compareAndSet(false, true)) {
            val request = NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .build()
            runCatching {
                connectivityManager.registerNetworkCallback(request, wifiNetworkCallback)
            }
        }
        recheckNow(asyncGatewayProbe = true)
    }

    fun stopObserving() {
        if (observing.compareAndSet(true, false)) {
            runCatching {
                connectivityManager.unregisterNetworkCallback(wifiNetworkCallback)
            }
        }
        probeJob?.cancel()
        probeJob = null
    }

    fun isAuthorizedNow(): Boolean {
        val wifi = NetworkGuard.findActiveWifiNetwork(connectivityManager, activeWifiNetwork)
        if (wifi == null) {
            if (currentEvaluation.authorized || currentEvaluation.wifiConnected) {
                val disconnected = buildEvaluation(
                    status = NetworkGuardStatus.WIFI_DISCONNECTED,
                    authorized = false,
                    wifiConnected = false,
                    gatewayIp = null,
                    mikrotikConfirmed = false
                )
                updateAndPublish(disconnected)
            }
            return false
        }
        return currentEvaluation.authorized
    }

    fun getCurrentState(): NetworkGuardEvaluation {
        val wifi = NetworkGuard.findActiveWifiNetwork(connectivityManager, activeWifiNetwork)
        if (wifi == null && (currentEvaluation.authorized || currentEvaluation.wifiConnected)) {
            val disconnected = buildEvaluation(
                status = NetworkGuardStatus.WIFI_DISCONNECTED,
                authorized = false,
                wifiConnected = false,
                gatewayIp = null,
                mikrotikConfirmed = false
            )
            currentEvaluation = disconnected
        }
        return currentEvaluation
    }

    fun buildStateJson(): String = getCurrentState().toJsonObject().toString()

    fun recheckNow(
        asyncGatewayProbe: Boolean = true,
        silentIfAlreadyAuthorized: Boolean = false
    ): NetworkGuardEvaluation {
        val wifi = NetworkGuard.findActiveWifiNetwork(connectivityManager, activeWifiNetwork)
        activeWifiNetwork = wifi
        if (wifi == null) {
            probeJob?.cancel()
            val disconnected = buildEvaluation(
                status = NetworkGuardStatus.WIFI_DISCONNECTED,
                authorized = false,
                wifiConnected = false,
                gatewayIp = null,
                mikrotikConfirmed = false
            )
            updateAndPublish(disconnected)
            return disconnected
        }

        val gatewayIp = runCatching {
            AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, wifi)
        }.getOrNull()

        if (asyncGatewayProbe) {
            val keepCurrentAuthorized = silentIfAlreadyAuthorized && currentEvaluation.authorized
            if (!keepCurrentAuthorized) {
                val verifying = buildEvaluation(
                    status = NetworkGuardStatus.VERIFYING,
                    authorized = false,
                    wifiConnected = true,
                    gatewayIp = gatewayIp,
                    mikrotikConfirmed = false
                )
                updateAndPublish(verifying)
            }
            scheduleProbe(
                preferredWifi = wifi,
                emitVerifying = false,
                delayMs = 0L,
                retryOnceOnFailure = !keepCurrentAuthorized
            )
            return currentEvaluation
        }

        val probe = NetworkGuard.probeNitroNetwork(appContext, wifi)
        val evaluation = mapProbeResultToEvaluation(probe)
        updateAndPublish(evaluation)
        return evaluation
    }

    /**
     * Performs a fresh Wi-Fi-only `http://www.n.net` domain signature check on `Dispatchers.IO`,
     * updates cached state + notifies listeners, and returns `true` iff connected to NITRO.
     */
    suspend fun verifyAuthorizedNow(): Boolean = withContext(Dispatchers.IO) {
        val wifi = NetworkGuard.findActiveWifiNetwork(connectivityManager, activeWifiNetwork)
        activeWifiNetwork = wifi
        if (wifi == null) {
            val disconnected = buildEvaluation(
                status = NetworkGuardStatus.WIFI_DISCONNECTED,
                authorized = false,
                wifiConnected = false,
                gatewayIp = null,
                mikrotikConfirmed = false
            )
            updateAndPublish(disconnected)
            return@withContext false
        }

        val probe = NetworkGuard.probeNitroNetwork(appContext, wifi)
        val evaluation = mapProbeResultToEvaluation(probe)
        updateAndPublish(evaluation)
        evaluation.authorized
    }

    private fun scheduleProbe(
        preferredWifi: Network?,
        emitVerifying: Boolean,
        delayMs: Long,
        retryOnceOnFailure: Boolean = false
    ) {
        probeJob?.cancel()
        probeJob = guardScope.launch {
            if (emitVerifying) {
                val gw = preferredWifi?.let {
                    runCatching { AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, it) }.getOrNull()
                }
                updateAndPublish(
                    buildEvaluation(
                        status = NetworkGuardStatus.VERIFYING,
                        authorized = false,
                        wifiConnected = true,
                        gatewayIp = gw,
                        mikrotikConfirmed = false
                    )
                )
            }
            if (delayMs > 0L) {
                delay(delayMs)
            }
            val targetWifi = preferredWifi ?: activeWifiNetwork
            var probe = NetworkGuard.probeNitroNetwork(appContext, targetWifi)
            if (retryOnceOnFailure && probe.wifiConnected && !probe.authorized) {
                delay(900L)
                probe = NetworkGuard.probeNitroNetwork(appContext, activeWifiNetwork ?: targetWifi)
            }
            val evaluation = mapProbeResultToEvaluation(probe)
            updateAndPublish(evaluation)
        }
    }

    private fun mapProbeResultToEvaluation(probe: NitroNetworkProbeResult): NetworkGuardEvaluation {
        val status = when {
            !probe.wifiConnected -> NetworkGuardStatus.WIFI_DISCONNECTED
            probe.authorized -> NetworkGuardStatus.AUTHORIZED
            else -> NetworkGuardStatus.UNAUTHORIZED_NETWORK
        }
        return buildEvaluation(
            status = status,
            authorized = probe.wifiConnected && probe.authorized,
            wifiConnected = probe.wifiConnected,
            gatewayIp = probe.gatewayIp,
            mikrotikConfirmed = probe.authorized
        )
    }

    private fun buildInitialEvaluation(): NetworkGuardEvaluation {
        val wifi = runCatching { NetworkGuard.findActiveWifiNetwork(connectivityManager, null) }.getOrNull()
        activeWifiNetwork = wifi
        return if (wifi == null) {
            buildEvaluation(
                status = NetworkGuardStatus.WIFI_DISCONNECTED,
                authorized = false,
                wifiConnected = false,
                gatewayIp = null,
                mikrotikConfirmed = false
            )
        } else {
            val gw = runCatching { AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, wifi) }.getOrNull()
            buildEvaluation(
                status = NetworkGuardStatus.VERIFYING,
                authorized = false,
                wifiConnected = true,
                gatewayIp = gw,
                mikrotikConfirmed = false
            )
        }
    }

    private fun buildEvaluation(
        status: NetworkGuardStatus,
        authorized: Boolean,
        wifiConnected: Boolean,
        gatewayIp: String?,
        mikrotikConfirmed: Boolean
    ): NetworkGuardEvaluation {
        val cleanGateway = gatewayIp?.trim()?.takeIf { it.isNotEmpty() }
        return NetworkGuardEvaluation(
            status = status,
            authorized = authorized,
            wifiConnected = wifiConnected,
            wifiEnabled = wifiConnected,
            ssid = if (authorized) "NITRO" else null,
            normalizedSsid = if (authorized) "nitro" else "",
            matchedKeyword = if (authorized) "nitro" else null,
            hiddenSsid = false,
            locationPermissionGranted = true,
            approximateLocationOnly = false,
            locationServicesEnabled = true,
            gatewayIp = cleanGateway,
            gatewayIsNitroSubnet = mikrotikConfirmed,
            mikrotikGatewayConfirmed = mikrotikConfirmed,
            sdkInt = Build.VERSION.SDK_INT,
            checkedAtMillis = System.currentTimeMillis()
        )
    }

    private fun updateAndPublish(evaluation: NetworkGuardEvaluation) {
        currentEvaluation = evaluation
        for (listener in listeners) {
            runCatching { listener(evaluation) }
        }
    }
}
