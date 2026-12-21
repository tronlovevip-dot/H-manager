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
import java.net.UnknownHostException
import java.nio.charset.StandardCharsets

data class NitroNetworkProbeResult(
    val wifiConnected: Boolean,
    val authorized: Boolean,
    val gatewayIp: String?,
    val httpStatusCode: Int = 0
)

/**
 * Verifies whether the device is actively connected to the real NITRO MikroTik Wi-Fi hotspot
 * strictly by probing the unique NITRO hotspot domain (`http://www.n.net`) over `TRANSPORT_WIFI`
 * (`wifiNetwork.openConnection`) — never falling back to generic LAN IP addresses.
 *
 * Supports both unauthenticated captive-portal state and active logged-in sessions:
 * 1. `http://www.n.net/login?var=callBack` (tiny MikroTik JSON containing `"link_login_only": "http://www.n.net/login"`).
 * 2. `http://www.n.net/index.html` (served both before and after login, containing `link-login-only=http://www.n.net/login` or quoted variant).
 * 3. `http://www.n.net/login` (fallback for custom direct HTML login pages).
 *
 * Requires zero location permissions and cannot be spoofed by arbitrary Wi-Fi SSIDs.
 */
object NetworkGuard {

    const val NITRO_DOMAIN_HOST = "www.n.net"
    const val NITRO_LOGIN_PROBE_URL = "http://www.n.net/login"
    const val NITRO_LOGIN_CALLBACK_PROBE_URL = "http://www.n.net/login?var=callBack"
    const val NITRO_INDEX_PROBE_URL = "http://www.n.net/index.html"
    const val NITRO_LOGIN_HTML_SIGNATURE = "link-login-only=\"http://www.n.net/login\""
    const val PROBE_TIMEOUT_MS = 3000
    private const val MAX_RESPONSE_CHARS = 262_144

    val NITRO_DOMAIN_PROBE_URLS: List<String> = listOf(
        NITRO_LOGIN_CALLBACK_PROBE_URL,
        NITRO_INDEX_PROBE_URL,
        NITRO_LOGIN_PROBE_URL
    )

    private val HTML_ATTR_SIGNATURE_REGEX = Regex(
        """link-login-only\s*=\s*["']?http://www\.n\.net/login["']?(?=[\s>/"']|$)""",
        RegexOption.IGNORE_CASE
    )

    private val JSON_CALLBACK_SIGNATURE_REGEX = Regex(
        """["']link_login_only["']\s*:\s*["']http://www\.n\.net/login["']""",
        RegexOption.IGNORE_CASE
    )

    fun isAllowedNitroDomainHost(host: String?): Boolean {
        val normalized = host?.trim()?.lowercase().orEmpty()
        return normalized == NITRO_DOMAIN_HOST || normalized == "n.net"
    }

    fun matchesNitroLoginSignature(html: String?): Boolean {
        if (html.isNullOrEmpty()) return false
        return html.contains(NITRO_LOGIN_HTML_SIGNATURE, ignoreCase = true) ||
            HTML_ATTR_SIGNATURE_REGEX.containsMatchIn(html) ||
            JSON_CALLBACK_SIGNATURE_REGEX.containsMatchIn(html)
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
     * network whose `http://www.n.net` hotspot response matches the NITRO signature.
     * Must be invoked off the Main Thread (e.g. `Dispatchers.IO`).
     */
    fun isConnectedToNitroNetwork(
        context: Context,
        preferredWifiNetwork: Network? = null
    ): Boolean {
        return probeNitroNetwork(context, preferredWifiNetwork).authorized
    }

    private data class SingleProbeOutcome(
        val authorized: Boolean,
        val httpStatusCode: Int,
        val dnsFailed: Boolean = false
    )

    private fun probeSingleDomainUrl(
        wifiNetwork: Network,
        probeUrl: String
    ): SingleProbeOutcome {
        var connection: HttpURLConnection? = null
        return try {
            val url = URL(probeUrl)
            val opened = wifiNetwork.openConnection(url) as? HttpURLConnection
                ?: return SingleProbeOutcome(authorized = false, httpStatusCode = 0)
            connection = opened
            opened.requestMethod = "GET"
            opened.connectTimeout = PROBE_TIMEOUT_MS
            opened.readTimeout = PROBE_TIMEOUT_MS
            opened.useCaches = false
            opened.instanceFollowRedirects = true
            opened.setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0")
            opened.setRequestProperty("Pragma", "no-cache")
            opened.setRequestProperty("Connection", "close")
            opened.setRequestProperty("Accept", "application/json,text/html,application/xhtml+xml,*/*")

            val statusCode = opened.responseCode
            val finalHost = opened.url?.host
            if (!isAllowedNitroDomainHost(finalHost)) {
                return SingleProbeOutcome(authorized = false, httpStatusCode = statusCode)
            }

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

            SingleProbeOutcome(
                authorized = matchesNitroLoginSignature(body),
                httpStatusCode = statusCode
            )
        } catch (_: UnknownHostException) {
            SingleProbeOutcome(authorized = false, httpStatusCode = 0, dnsFailed = true)
        } catch (_: Exception) {
            SingleProbeOutcome(authorized = false, httpStatusCode = 0)
        } finally {
            runCatching { connection?.disconnect() }
        }
    }

    /**
     * Executes the Wi-Fi-bound MikroTik domain signature probe strictly against `http://www.n.net`.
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

        var lastStatusCode = 0
        for (probeUrl in NITRO_DOMAIN_PROBE_URLS) {
            val outcome = probeSingleDomainUrl(wifiNetwork, probeUrl)
            if (outcome.httpStatusCode > 0) {
                lastStatusCode = outcome.httpStatusCode
            }
            if (outcome.authorized) {
                return NitroNetworkProbeResult(
                    wifiConnected = true,
                    authorized = true,
                    gatewayIp = gatewayIp,
                    httpStatusCode = outcome.httpStatusCode
                )
            }
            if (outcome.dnsFailed) {
                break
            }
        }

        return NitroNetworkProbeResult(
            wifiConnected = true,
            authorized = false,
            gatewayIp = gatewayIp,
            httpStatusCode = lastStatusCode
        )
    }
}
