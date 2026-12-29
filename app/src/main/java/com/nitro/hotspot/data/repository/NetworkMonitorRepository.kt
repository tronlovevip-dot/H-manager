package com.nitro.hotspot.data.repository

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.os.Build
import com.nitro.hotspot.utils.AndroidSystemBridge
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import org.json.JSONObject

data class WifiConnectionEventSnapshot(
    val wifiConnected: Boolean,
    val ssid: String?,
    val bssid: String?,
    val permissionGranted: Boolean,
    val lat: Double? = null,
    val lng: Double? = null,
    val accuracy: Double? = null,
    val capturedAt: String? = null
) {
    fun toJsonObject(): JSONObject {
        return JSONObject().apply {
            put("supported", true)
            put("wifiConnected", wifiConnected)
            put("ssid", ssid ?: JSONObject.NULL)
            put("bssid", bssid ?: JSONObject.NULL)
            put("permissionGranted", permissionGranted)
            put("timestampMillis", System.currentTimeMillis())
            put("lat", lat ?: JSONObject.NULL)
            put("lng", lng ?: JSONObject.NULL)
            put("accuracy", accuracy ?: JSONObject.NULL)
            put("capturedAt", capturedAt ?: JSONObject.NULL)
        }
    }
}

class NetworkMonitorRepository(private val context: Context) {

    private val appContext = context.applicationContext
    private val connectivityManager =
        appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    @Volatile
    private var latestCallbackWifiInfo: WifiInfo? = null

    private fun hasUsableInternet(capabilities: NetworkCapabilities): Boolean {
        if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
            return false
        }
        return capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
            (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
                capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
    }

    fun isCurrentlyConnected(): Boolean {
        val activeNetwork = connectivityManager.activeNetwork
        if (activeNetwork != null) {
            val capabilities = connectivityManager.getNetworkCapabilities(activeNetwork)
            if (capabilities != null && hasUsableInternet(capabilities)) {
                return true
            }
        }
        // When a local VPN (such as NitroAppFirewallVpnService) or third-party VPN is active,
        // some Android ROMs report only TRANSPORT_VPN on activeNetwork without propagating the
        // underlying Wi-Fi/Cellular transport flag. Fall back to scanning all available networks.
        return try {
            @Suppress("DEPRECATION")
            connectivityManager.allNetworks.any { network ->
                val caps = connectivityManager.getNetworkCapabilities(network) ?: return@any false
                hasUsableInternet(caps)
            }
        } catch (_: Exception) {
            false
        }
    }

    fun getCurrentWifiSnapshot(): WifiConnectionEventSnapshot {
        val json = AndroidSystemBridge.extractWifiSnapshot(appContext, latestCallbackWifiInfo)
        val rawSsid = if (json.isNull("ssid")) null else json.optString("ssid").takeIf { it.isNotBlank() }
        val rawBssid = if (json.isNull("bssid")) null else json.optString("bssid").takeIf { it.isNotBlank() }
        val lat = if (json.isNull("lat")) null else json.optDouble("lat").takeIf { it.isFinite() }
        val lng = if (json.isNull("lng")) null else json.optDouble("lng").takeIf { it.isFinite() }
        val accuracy = if (json.isNull("accuracy")) null else json.optDouble("accuracy").takeIf { it.isFinite() }
        val capturedAt = if (json.isNull("capturedAt")) null else json.optString("capturedAt").takeIf { it.isNotBlank() }
        return WifiConnectionEventSnapshot(
            wifiConnected = json.optBoolean("wifiConnected", false),
            ssid = rawSsid,
            bssid = rawBssid,
            permissionGranted = json.optBoolean("permissionGranted", false),
            lat = lat,
            lng = lng,
            accuracy = accuracy,
            capturedAt = capturedAt
        )
    }

    fun getCurrentWifiSnapshotJson(): String {
        return AndroidSystemBridge.extractWifiSnapshot(appContext, latestCallbackWifiInfo).toString()
    }

    val isOnlineFlow: Flow<Boolean> = callbackFlow {
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                trySend(true)
            }

            override fun onCapabilitiesChanged(
                network: Network,
                networkCapabilities: NetworkCapabilities
            ) {
                trySend(hasUsableInternet(networkCapabilities) || isCurrentlyConnected())
            }

            override fun onLost(network: Network) {
                trySend(isCurrentlyConnected())
            }

            override fun onUnavailable() {
                trySend(isCurrentlyConnected())
            }
        }

        trySend(isCurrentlyConnected())

        val request = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        try {
            connectivityManager.registerNetworkCallback(request, callback)
        } catch (_: Exception) {
            trySend(isCurrentlyConnected())
        }

        awaitClose {
            try {
                connectivityManager.unregisterNetworkCallback(callback)
            } catch (_: Exception) {
            }
        }
    }.distinctUntilChanged()

    /**
     * Event-driven Wi-Fi transport observer (zero polling / zero battery drain).
     * Uses FLAG_INCLUDE_LOCATION_INFO on Android 12+ so transportInfo includes WifiInfo.
     */
    val wifiStateFlow: Flow<WifiConnectionEventSnapshot> = callbackFlow {
        val callback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) {
                override fun onAvailable(network: Network) {
                    trySend(getCurrentWifiSnapshot())
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    (networkCapabilities.transportInfo as? WifiInfo)?.let {
                        latestCallbackWifiInfo = it
                    }
                    trySend(getCurrentWifiSnapshot())
                }

                override fun onLost(network: Network) {
                    latestCallbackWifiInfo = null
                    trySend(getCurrentWifiSnapshot())
                }
            }
        } else {
            object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    trySend(getCurrentWifiSnapshot())
                }

                override fun onCapabilitiesChanged(
                    network: Network,
                    networkCapabilities: NetworkCapabilities
                ) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        (networkCapabilities.transportInfo as? WifiInfo)?.let {
                            latestCallbackWifiInfo = it
                        }
                    }
                    trySend(getCurrentWifiSnapshot())
                }

                override fun onLost(network: Network) {
                    latestCallbackWifiInfo = null
                    trySend(getCurrentWifiSnapshot())
                }
            }
        }

        trySend(getCurrentWifiSnapshot())

        val wifiRequest = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()

        try {
            connectivityManager.registerNetworkCallback(wifiRequest, callback)
        } catch (_: Exception) {
            trySend(getCurrentWifiSnapshot())
        }

        awaitClose {
            try {
                connectivityManager.unregisterNetworkCallback(callback)
            } catch (_: Exception) {
            }
        }
    }.distinctUntilChanged()
}
