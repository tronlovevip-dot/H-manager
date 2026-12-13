package com.nitro.hotspot

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.webkit.JavascriptInterface
import android.webkit.WebView
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Native Android MikroTik Hotspot Bridge (`window.MikrotikBridge`).
 *
 * Binds HTTP communication strictly to the active `NetworkCapabilities.TRANSPORT_WIFI`
 * network via `wifiNetwork.openConnection(url)` (with safe synchronized fallback to
 * `ConnectivityManager.bindProcessToNetwork`) so captive MikroTik router requests
 * (`http://10.0.0.1/login`, `/api_status.html`, `/status`, `/logout`) go directly
 * to the hotspot router instead of failing on cellular 4G/3G or WebView CORS/Mixed-Content.
 */
class MikrotikBridgePlugin(
    context: Context,
    private val webViewProvider: () -> WebView?
) {

    private val appContext = context.applicationContext
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @JavascriptInterface
    fun isWifiConnected(): Boolean {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return false
        return findActiveWifiNetwork(cm) != null
    }

    @JavascriptInterface
    fun login(
        loginUrl: String,
        username: String,
        password: String,
        domain: String,
        timeoutMs: Int
    ): String {
        val safeUrl = normalizeGatewayUrl(loginUrl, "http://10.0.0.1/login")
        val formBody = buildFormEncodedBody(
            mapOf(
                "username" to username,
                "password" to password,
                "domain" to domain,
                "dst" to "",
                "popup" to "true"
            )
        )
        return executeOverWifi(
            method = "POST",
            targetUrl = safeUrl,
            formBody = formBody,
            timeoutMs = timeoutMs.coerceIn(1500, 15000)
        ).toString()
    }

    @JavascriptInterface
    fun status(statusUrl: String, timeoutMs: Int): String {
        val safeUrl = normalizeGatewayUrl(statusUrl, "http://10.0.0.1/api_status.html")
        return executeOverWifi(
            method = "GET",
            targetUrl = safeUrl,
            formBody = null,
            timeoutMs = timeoutMs.coerceIn(1200, 12000)
        ).toString()
    }

    @JavascriptInterface
    fun logout(logoutUrl: String, timeoutMs: Int): String {
        val safeUrl = normalizeGatewayUrl(logoutUrl, "http://10.0.0.1/logout")
        return executeOverWifi(
            method = "GET",
            targetUrl = safeUrl,
            formBody = null,
            timeoutMs = timeoutMs.coerceIn(1200, 10000)
        ).toString()
    }

    @JavascriptInterface
    fun executeAsync(requestId: String, action: String, payloadJson: String) {
        val cleanId = requestId.trim()
        if (cleanId.isEmpty()) return

        bridgeScope.launch {
            val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: JSONObject()
            val responseJson = when (action.trim().lowercase()) {
                "login" -> {
                    val url = payload.optString("url", "http://10.0.0.1/login")
                    val username = payload.optString("username", "")
                    val password = payload.optString("password", "")
                    val domain = payload.optString("domain", "")
                    val timeoutMs = payload.optInt("timeoutMs", 6000)
                    executeOverWifi(
                        method = "POST",
                        targetUrl = normalizeGatewayUrl(url, "http://10.0.0.1/login"),
                        formBody = buildFormEncodedBody(
                            mapOf(
                                "username" to username,
                                "password" to password,
                                "domain" to domain,
                                "dst" to "",
                                "popup" to "true"
                            )
                        ),
                        timeoutMs = timeoutMs.coerceIn(1500, 15000)
                    )
                }
                "status" -> {
                    val url = payload.optString("url", "http://10.0.0.1/api_status.html")
                    val timeoutMs = payload.optInt("timeoutMs", 4000)
                    executeOverWifi(
                        method = "GET",
                        targetUrl = normalizeGatewayUrl(url, "http://10.0.0.1/api_status.html"),
                        formBody = null,
                        timeoutMs = timeoutMs.coerceIn(1200, 12000)
                    )
                }
                "logout" -> {
                    val url = payload.optString("url", "http://10.0.0.1/logout")
                    val timeoutMs = payload.optInt("timeoutMs", 3500)
                    executeOverWifi(
                        method = "GET",
                        targetUrl = normalizeGatewayUrl(url, "http://10.0.0.1/logout"),
                        formBody = null,
                        timeoutMs = timeoutMs.coerceIn(1200, 10000)
                    )
                }
                else -> JSONObject().apply {
                    put("ok", false)
                    put("wifiConnected", isWifiConnected())
                    put("statusCode", 0)
                    put("body", "")
                    put("errorCode", "UNSUPPORTED_ACTION")
                    put("errorMessage", "إجراء غير مدعوم في جسر الميكروتيك.")
                }
            }

            responseJson.put("requestId", cleanId)
            dispatchResultToWebView(responseJson)
        }
    }

    fun destroy() {
        bridgeScope.cancel()
    }

    private fun dispatchResultToWebView(detail: JSONObject) {
        val targetWebView = webViewProvider() ?: return
        val script =
            "window.dispatchEvent(new CustomEvent('$EVENT_BRIDGE_RESULT', { detail: $detail }));"
        targetWebView.post {
            targetWebView.evaluateJavascript(script, null)
        }
    }

    private fun executeOverWifi(
        method: String,
        targetUrl: String,
        formBody: String?,
        timeoutMs: Int
    ): JSONObject {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        if (cm == null) {
            return errorJson(
                wifiConnected = false,
                errorCode = "NO_WIFI",
                errorMessage = MSG_CONNECT_WIFI_FIRST
            )
        }

        val wifiNetwork = findActiveWifiNetwork(cm)
        if (wifiNetwork == null) {
            return errorJson(
                wifiConnected = false,
                errorCode = "NO_WIFI",
                errorMessage = MSG_CONNECT_WIFI_FIRST
            )
        }

        val primaryAttempt = runCatching {
            performHttpWithNetwork(
                wifiNetwork = wifiNetwork,
                method = method,
                targetUrl = targetUrl,
                formBody = formBody,
                timeoutMs = timeoutMs
            )
        }

        primaryAttempt.getOrNull()?.let { return it }

        // OEM fallback: briefly bind process to Wi-Fi network for this single request and restore immediately.
        val fallbackAttempt = runCatching {
            synchronized(PROCESS_BIND_LOCK) {
                val previous = cm.boundNetworkForProcess
                try {
                    cm.bindProcessToNetwork(wifiNetwork)
                    performHttpWithNetwork(
                        wifiNetwork = wifiNetwork,
                        method = method,
                        targetUrl = targetUrl,
                        formBody = formBody,
                        timeoutMs = timeoutMs
                    )
                } finally {
                    cm.bindProcessToNetwork(previous)
                }
            }
        }

        return fallbackAttempt.getOrElse { err ->
            val host = runCatching { URL(targetUrl).host }.getOrDefault("10.0.0.1")
            errorJson(
                wifiConnected = true,
                errorCode = "GATEWAY_UNREACHABLE",
                errorMessage = "تعذر الوصول إلى بوابة الشبكة ($host) عبر الواي فاي. تأكد من اتصالك بشبكة نيترو (${err.message ?: "network error"})."
            )
        }
    }

    private fun performHttpWithNetwork(
        wifiNetwork: Network,
        method: String,
        targetUrl: String,
        formBody: String?,
        timeoutMs: Int
    ): JSONObject {
        var currentUrl = URL(targetUrl)
        var currentMethod = method.uppercase()
        var currentBody = formBody
        val originHost = currentUrl.host.orEmpty()

        for (hop in 0..MAX_REDIRECTS) {
            val conn = (wifiNetwork.openConnection(currentUrl) as HttpURLConnection).apply {
                requestMethod = currentMethod
                connectTimeout = timeoutMs
                readTimeout = timeoutMs + 1500
                useCaches = false
                instanceFollowRedirects = false
                setRequestProperty("Connection", "close")
                setRequestProperty("Cache-Control", "no-cache, no-store")
                setRequestProperty("User-Agent", "NitroHotspotAndroid/1.0")
                if (currentMethod == "POST") {
                    doOutput = true
                    setRequestProperty(
                        "Content-Type",
                        "application/x-www-form-urlencoded; charset=UTF-8"
                    )
                }
            }

            try {
                if (currentMethod == "POST" && currentBody != null) {
                    val bytes = currentBody.toByteArray(StandardCharsets.UTF_8)
                    conn.setFixedLengthStreamingMode(bytes.size)
                    conn.outputStream.use { stream ->
                        stream.write(bytes)
                        stream.flush()
                    }
                }

                val code = conn.responseCode
                if (code in 300..399) {
                    val location = conn.getHeaderField("Location")?.trim().orEmpty()
                    if (location.isNotEmpty() && hop < MAX_REDIRECTS) {
                        val nextUrl = URL(currentUrl, location)
                        val nextHost = nextUrl.host.orEmpty()
                        // If the MikroTik gateway itself issued a redirect to an external URL (e.g. dst),
                        // login succeeded on the router without needing to fetch external pages.
                        if (nextHost.isNotEmpty() &&
                            !nextHost.equals(originHost, ignoreCase = true) &&
                            !isPrivateLanHost(nextHost)
                        ) {
                            return JSONObject().apply {
                                put("ok", true)
                                put("wifiConnected", true)
                                put("statusCode", 200)
                                put("body", "")
                                put("finalUrl", nextUrl.toString())
                                put("redirectedExternal", true)
                            }
                        }
                        currentUrl = nextUrl
                        currentMethod = "GET"
                        currentBody = null
                        continue
                    }
                }

                val stream = if (code >= 400) conn.errorStream ?: conn.inputStream else conn.inputStream
                val body = stream?.let { input ->
                    BufferedReader(InputStreamReader(input, StandardCharsets.UTF_8)).use { reader ->
                        val sb = StringBuilder()
                        val buffer = CharArray(4096)
                        var total = 0
                        while (total < MAX_BODY_CHARS) {
                            val read = reader.read(buffer)
                            if (read <= 0) break
                            sb.append(buffer, 0, read)
                            total += read
                        }
                        sb.toString()
                    }
                }.orEmpty()

                return JSONObject().apply {
                    put("ok", code in 200..399)
                    put("wifiConnected", true)
                    put("statusCode", code)
                    put("body", body)
                    put("finalUrl", currentUrl.toString())
                }
            } finally {
                conn.disconnect()
            }
        }

        return errorJson(
            wifiConnected = true,
            errorCode = "TOO_MANY_REDIRECTS",
            errorMessage = "تجاوزت بوابة الشبكة عدد التحويلات المسموح به."
        )
    }

    @Suppress("DEPRECATION")
    private fun findActiveWifiNetwork(cm: ConnectivityManager): Network? {
        val all = cm.allNetworks
        var fallbackWifi: Network? = null
        for (network in all) {
            val caps = cm.getNetworkCapabilities(network) ?: continue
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
            val caps = cm.getNetworkCapabilities(active)
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                return active
            }
        }
        return fallbackWifi
    }

    private fun buildFormEncodedBody(fields: Map<String, String>): String {
        return fields.entries.joinToString("&") { (k, v) ->
            "${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(v, "UTF-8")}"
        }
    }

    private fun normalizeGatewayUrl(rawUrl: String, fallback: String): String {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return fallback
        return if (trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        ) {
            trimmed
        } else {
            "http://${trimmed.trimStart('/')}"
        }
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

    private fun errorJson(
        wifiConnected: Boolean,
        errorCode: String,
        errorMessage: String
    ): JSONObject {
        return JSONObject().apply {
            put("ok", false)
            put("wifiConnected", wifiConnected)
            put("statusCode", 0)
            put("body", "")
            put("finalUrl", "")
            put("errorCode", errorCode)
            put("errorMessage", errorMessage)
        }
    }

    companion object {
        const val INTERFACE_NAME = "MikrotikBridge"
        private const val EVENT_BRIDGE_RESULT = "nitro:mikrotik-bridge-result"
        private const val MAX_REDIRECTS = 4
        private const val MAX_BODY_CHARS = 262_144
        private const val MSG_CONNECT_WIFI_FIRST =
            "يرجى الاتصال بشبكة الواي فاي الخاصة بالشبكة أولاً قبل إدخال الكرت"
        private val PROCESS_BIND_LOCK = Any()
    }
}
