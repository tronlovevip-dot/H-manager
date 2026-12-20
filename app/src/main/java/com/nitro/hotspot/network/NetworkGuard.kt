package com.nitro.hotspot.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

data class NitroNetworkProbeResult(
    val wifiConnected: Boolean,
    val authorized: Boolean,
    val gatewayIp: String?,
    val httpStatusCode: Int = 0
)

/**
 * Verifies whether the device is actively connected to the real NITRO MikroTik Wi-Fi hotspot
 * by fetching `http://www.n.net/login` strictly over `TRANSPORT_WIFI` (`wifiNetwork.openConnection`)
 * and checking for the exact MikroTik login page signature:
 * `link-login-only="http://www.n.net/login"` (case-insensitive).
 *
 * Requires zero location permissions and cannot be spoofed by arbitrary Wi-Fi SSIDs.
 */
object NetworkGuard {

    const val NITRO_LOGIN_PROBE_URL = "http://www.n.net/login"
    const val NITRO_LOGIN_HTML_SIGNATURE = "link-login-only=\"http://www.n.net/login\""
    const val PROBE_TIMEOUT_MS = 2000
    private const val MAX_RESPONSE_CHARS = 131_072

    fun matchesNitroLoginSignature(html: String?): Boolean {
        if (html.isNullOrEmpty()) return false
        return html.contains(NITRO_LOGIN_HTML_SIGNATURE, ignoreCase = true)
    }

    @Suppress("DEPRECATION")
    fun findActiveWifiNetwork(
        connectivityManager: ConnectivityManager,
        preferredWifiNetwork: Network? = null
    ): Network? {
        if (preferredWifiNetwork != null) {
            val caps = runCatching {
                connectivityManager.getNetworkCapabilities(preferredWifiNetwork)
            }.getOrNull()
            if (caps != null &&
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            ) {
                return preferredWifiNetwork
            }
        }

        val active = connectivityManager.activeNetwork
        if (active != null) {
            val activeCaps = runCatching {
                connectivityManager.getNetworkCapabilities(active)
            }.getOrNull()
            if (activeCaps != null &&
                activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                !activeCaps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            ) {
                return active
            }
        }

        var vpnWrappedWifi: Network? = null
        val allNetworks = runCatching { connectivityManager.allNetworks }.getOrDefault(emptyArray())
        for (network in allNetworks) {
            val caps = runCatching { connectivityManager.getNetworkCapabilities(network) }.getOrNull()
                ?: continue
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                    return network
                }
                if (vpnWrappedWifi == null) {
                    vpnWrappedWifi = network
                }
            }
        }

        return vpnWrappedWifi
    }

    /**
     * Convenience boolean wrapper returning `true` ONLY when connected to a `TRANSPORT_WIFI`
     * network whose `http://www.n.net/login` HTML contains `link-login-only="http://www.n.net/login"`.
     * Must be invoked off the Main Thread (e.g. `Dispatchers.IO`).
     */
    fun isConnectedToNitroNetwork(
        context: Context,
        preferredWifiNetwork: Network? = null
    ): Boolean {
        return probeNitroNetwork(context, preferredWifiNetwork).authorized
    }

    /**
     * Executes the Wi-Fi-bound MikroTik HTML signature probe against `http://www.n.net/login`.
     * Must be invoked off the Main Thread (e.g. `Dispatchers.IO`).
     */
    fun probeNitroNetwork(
        context: Context,
        preferredWifiNetwork: Network? = null
    ): NitroNetworkProbeResult {
        val appContext = context.applicationContext
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return NitroNetworkProbeResult(
                wifiConnected = false,
                authorized = false,
                gatewayIp = null,
                httpStatusCode = 0
            )

        val wifiNetwork = findActiveWifiNetwork(cm, preferredWifiNetwork)
            ?: return NitroNetworkProbeResult(
                wifiConnected = false,
                authorized = false,
                gatewayIp = null,
                httpStatusCode = 0
            )

        val gatewayIp = runCatching {
            AndroidSystemBridge.detectWifiGatewayIp(cm, wifiNetwork)
        }.getOrNull()

        var connection: HttpURLConnection? = null
        return try {
            val url = URL(NITRO_LOGIN_PROBE_URL)
            val opened = wifiNetwork.openConnection(url) as? HttpURLConnection
                ?: return NitroNetworkProbeResult(
                    wifiConnected = true,
                    authorized = false,
                    gatewayIp = gatewayIp,
                    httpStatusCode = 0
                )
            connection = opened
            opened.requestMethod = "GET"
            opened.connectTimeout = PROBE_TIMEOUT_MS
            opened.readTimeout = PROBE_TIMEOUT_MS
            opened.useCaches = false
            opened.instanceFollowRedirects = true
            opened.setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0")
            opened.setRequestProperty("Pragma", "no-cache")
            opened.setRequestProperty("Connection", "close")
            opened.setRequestProperty("Accept", "text/html,application/xhtml+xml,*/*")

            val statusCode = opened.responseCode
            val stream = if (statusCode >= 400) {
                opened.errorStream ?: opened.inputStream
            } else {
                opened.inputStream
            }

            val body = stream?.let { input ->
                BufferedReader(InputStreamReader(input, StandardCharsets.UTF_8)).use { reader ->
                    val sb = StringBuilder()
                    val buffer = CharArray(4096)
                    var total = 0
                    while (total < MAX_RESPONSE_CHARS) {
                        val read = reader.read(buffer)
                        if (read <= 0) break
                        sb.append(buffer, 0, read)
                        total += read
                    }
                    sb.toString()
                }
            }.orEmpty()

            NitroNetworkProbeResult(
                wifiConnected = true,
                authorized = matchesNitroLoginSignature(body),
                gatewayIp = gatewayIp,
                httpStatusCode = statusCode
            )
        } catch (_: Exception) {
            NitroNetworkProbeResult(
                wifiConnected = true,
                authorized = false,
                gatewayIp = gatewayIp,
                httpStatusCode = 0
            )
        } finally {
            runCatching { connection?.disconnect() }
        }
    }
}
