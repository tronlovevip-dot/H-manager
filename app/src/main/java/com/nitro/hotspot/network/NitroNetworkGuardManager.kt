package com.nitro.hotspot.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Wi-Fi SSID network guard verification has been disabled per user requirement.
 * This coordinator preserves the public API surface consumed by `MainActivity`,
 * `NitroWebBridge`, and `AppContainer` while always returning an authorized state
 * without checking Wi-Fi SSID or requiring location permissions.
 */
class NitroNetworkGuardManager(context: Context) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val listeners = CopyOnWriteArraySet<(NetworkGuardEvaluation) -> Unit>()

    fun addStateListener(listener: (NetworkGuardEvaluation) -> Unit) {
        listeners.add(listener)
    }

    fun removeStateListener(listener: (NetworkGuardEvaluation) -> Unit) {
        listeners.remove(listener)
    }

    fun startObserving() {
        publishEvaluation(buildAlwaysAuthorizedEvaluation())
    }

    fun isAuthorizedNow(): Boolean = true

    fun getCurrentState(): NetworkGuardEvaluation = buildAlwaysAuthorizedEvaluation()

    fun buildStateJson(): String = getCurrentState().toJsonObject().toString()

    fun recheckNow(asyncGatewayProbe: Boolean = true): NetworkGuardEvaluation {
        val evaluation = buildAlwaysAuthorizedEvaluation()
        publishEvaluation(evaluation)
        return evaluation
    }

    private fun resolveActiveWifiNetwork(): Network? {
        return runCatching {
            AndroidSystemBridge.findTargetWifiNetwork(appContext, null)
        }.getOrNull()
    }

    private fun buildAlwaysAuthorizedEvaluation(): NetworkGuardEvaluation {
        val wifiNetwork = resolveActiveWifiNetwork()
        val wifiConnected = wifiNetwork != null
        val gatewayIp = if (wifiConnected && wifiNetwork != null) {
            runCatching {
                AndroidSystemBridge.detectWifiGatewayIp(connectivityManager, wifiNetwork)
            }.getOrNull()
        } else {
            null
        }
        return NetworkGuardEvaluation(
            status = NetworkGuardStatus.AUTHORIZED,
            authorized = true,
            wifiConnected = wifiConnected,
            wifiEnabled = wifiConnected,
            ssid = null,
            normalizedSsid = "",
            matchedKeyword = null,
            hiddenSsid = false,
            locationPermissionGranted = true,
            approximateLocationOnly = false,
            locationServicesEnabled = true,
            gatewayIp = gatewayIp,
            gatewayIsNitroSubnet = true,
            mikrotikGatewayConfirmed = false,
            sdkInt = Build.VERSION.SDK_INT,
            checkedAtMillis = System.currentTimeMillis()
        )
    }

    private fun publishEvaluation(evaluation: NetworkGuardEvaluation) {
        for (listener in listeners) {
            runCatching { listener(evaluation) }
        }
    }
}
