package com.nitro.hotspot

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.UsageAnalyticsMath
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Inet4Address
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
    private val webViewProvider: () -> WebView?,
    private val preferredNetworkProvider: () -> Network? = { null },
    private val networkGuardAllowedProvider: () -> Boolean = { true }
) {

    private val appContext = context.applicationContext
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun isNetworkGuardAllowed(): Boolean {
        return runCatching { networkGuardAllowedProvider() }.getOrDefault(false)
    }

    private fun networkGuardBlockedJson(): JSONObject {
        return errorJson(
            wifiConnected = isWifiConnected(),
            errorCode = "NETWORK_GUARD_BLOCKED",
            errorMessage = "أنت غير متصل بشبكة NITRO المعتمدة. يرجى الاتصال بشبكة NITRO Wi-Fi أولاً."
        )
    }

    @JavascriptInterface
    fun isWifiConnected(): Boolean {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return false
        return findActiveWifiNetwork(cm) != null
    }

    @JavascriptInterface
    fun getWifiGatewayIp(): String {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return ""
        val wifiNetwork = findActiveWifiNetwork(cm) ?: return ""
        return detectWifiGatewayIp(cm, wifiNetwork).orEmpty()
    }

    @JavascriptInterface
    fun login(
        loginUrl: String,
        username: String,
        password: String,
        domain: String,
        timeoutMs: Int
    ): String {
        if (!isNetworkGuardAllowed()) {
            return networkGuardBlockedJson().toString()
        }
        return executeVerifiedLoginOverWifi(
            loginUrl = loginUrl,
            username = username,
            password = password,
            domain = domain,
            timeoutMs = timeoutMs
        ).toString()
    }

    @JavascriptInterface
    fun status(statusUrl: String, timeoutMs: Int): String {
        if (!isNetworkGuardAllowed()) {
            return networkGuardBlockedJson().toString()
        }
        return executeGetOverWifiWithGatewayFallback(
            rawUrl = statusUrl,
            fallbackUrl = "http://10.0.0.1/status?var=callBack",
            timeoutMs = timeoutMs.coerceIn(1200, 12000)
        ).toString()
    }

    @JavascriptInterface
    fun logout(logoutUrl: String, timeoutMs: Int): String {
        if (!isNetworkGuardAllowed()) {
            return networkGuardBlockedJson().toString()
        }
        return executeGetOverWifiWithGatewayFallback(
            rawUrl = logoutUrl,
            fallbackUrl = "http://10.0.0.1/logout",
            timeoutMs = timeoutMs.coerceIn(1200, 10000)
        ).toString()
    }

    @JavascriptInterface
    fun executeAsync(requestId: String, action: String, payloadJson: String) {
        val cleanId = requestId.trim()
        if (cleanId.isEmpty()) return

        bridgeScope.launch {
            if (!isNetworkGuardAllowed()) {
                val blocked = networkGuardBlockedJson()
                blocked.put("requestId", cleanId)
                dispatchResultToWebView(blocked)
                return@launch
            }
            val payload = runCatching { JSONObject(payloadJson) }.getOrNull() ?: JSONObject()
            val responseJson = when (action.trim().lowercase()) {
                "login" -> {
                    val url = payload.optString("url", "http://10.0.0.1/login")
                    val username = payload.optString("username", "")
                    val password = payload.optString("password", "")
                    val domain = payload.optString("domain", "")
                    val timeoutMs = payload.optInt("timeoutMs", 6000)
                    executeVerifiedLoginOverWifi(
                        loginUrl = url,
                        username = username,
                        password = password,
                        domain = domain,
                        timeoutMs = timeoutMs
                    )
                }
                "status" -> {
                    val url = payload.optString("url", "http://10.0.0.1/status?var=callBack")
                    val timeoutMs = payload.optInt("timeoutMs", 4000)
                    executeGetOverWifiWithGatewayFallback(
                        rawUrl = url,
                        fallbackUrl = "http://10.0.0.1/status?var=callBack",
                        timeoutMs = timeoutMs.coerceIn(1200, 12000)
                    )
                }
                "logout" -> {
                    val url = payload.optString("url", "http://10.0.0.1/logout")
                    val timeoutMs = payload.optInt("timeoutMs", 3500)
                    executeGetOverWifiWithGatewayFallback(
                        rawUrl = url,
                        fallbackUrl = "http://10.0.0.1/logout",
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

    private fun executeVerifiedLoginOverWifi(
        loginUrl: String,
        username: String,
        password: String,
        domain: String,
        timeoutMs: Int
    ): JSONObject {
        val requestedLoginUrl = normalizeGatewayUrl(loginUrl, "http://10.0.0.1/login")
        val clampedTimeout = timeoutMs.coerceIn(1500, 15000)

        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val activeWifi = cm?.let { findActiveWifiNetwork(it) }
        val detectedGatewayIp = if (cm != null && activeWifi != null) {
            detectWifiGatewayIp(cm, activeWifi)
        } else {
            null
        }
        val safeLoginUrl = resolveEffectiveGatewayUrl(requestedLoginUrl, detectedGatewayIp)
        val effectiveGatewayHost = runCatching { URL(safeLoginUrl).host }.getOrDefault("10.0.0.1")

        // Step 1: Probe GET /login to auto-negotiate RouterOS HTTP CHAP vs PAP
        var authMode = "PAP"
        var effectivePostUrl = safeLoginUrl
        var effectivePassword = password

        val probeResp = executeOverWifi(
            method = "GET",
            targetUrl = safeLoginUrl,
            formBody = null,
            timeoutMs = clampedTimeout.coerceIn(1500, 5000)
        )
        if (!probeResp.optBoolean("wifiConnected", false) || probeResp.optInt("statusCode", 0) == 0) {
            // If dynamically detected gateway failed and differs from explicit requested URL, retry requested URL once.
            if (safeLoginUrl != requestedLoginUrl && probeResp.optBoolean("wifiConnected", false)) {
                return executeVerifiedLoginOverWifiDirect(
                    safeLoginUrl = requestedLoginUrl,
                    effectiveGatewayHost = runCatching { URL(requestedLoginUrl).host }.getOrDefault("10.0.0.1"),
                    username = username,
                    password = password,
                    domain = domain,
                    clampedTimeout = clampedTimeout
                )
            }
            probeResp.put("ok", false)
            probeResp.put("loggedIn", false)
            probeResp.put("gatewayIp", effectiveGatewayHost)
            return probeResp
        }

        val probeBody = probeResp.optString("body", "")
        val probeChap = HotspotLogic.extractMikrotikChapChallenge(probeBody)
        if (probeChap != null) {
            authMode = "CHAP"
            effectivePassword = HotspotLogic.computeMikrotikChapResponse(
                chapId = probeChap.chapId,
                password = password,
                chapChallenge = probeChap.chapChallenge
            )
            if (!probeChap.loginActionUrl.isNullOrBlank()) {
                effectivePostUrl = probeChap.loginActionUrl
            }
        }

        val formBody = buildFormEncodedBody(
            mapOf(
                "username" to username,
                "password" to effectivePassword,
                "domain" to domain,
                "dst" to "",
                "popup" to "true",
                "var" to "callBack"
            )
        )

        var loginResp = executeOverWifi(
            method = "POST",
            targetUrl = effectivePostUrl,
            formBody = formBody,
            timeoutMs = clampedTimeout
        )

        val wifiConnected = loginResp.optBoolean("wifiConnected", false)
        var loginStatusCode = loginResp.optInt("statusCode", 0)
        if (!wifiConnected || loginStatusCode == 0) {
            loginResp.put("ok", false)
            loginResp.put("loggedIn", false)
            loginResp.put("authMode", authMode)
            loginResp.put("gatewayIp", effectiveGatewayHost)
            return loginResp
        }

        var loginBody = loginResp.optString("body", "")
        // Step 2b: If router issued a CHAP challenge in response to PAP POST, upgrade and retry once
        if (authMode == "PAP") {
            val postChap = HotspotLogic.extractMikrotikChapChallenge(loginBody)
            if (postChap != null) {
                authMode = "CHAP"
                val chapHashed = HotspotLogic.computeMikrotikChapResponse(
                    chapId = postChap.chapId,
                    password = password,
                    chapChallenge = postChap.chapChallenge
                )
                val chapFormBody = buildFormEncodedBody(
                    mapOf(
                        "username" to username,
                        "password" to chapHashed,
                        "domain" to domain,
                        "dst" to "",
                        "popup" to "true",
                        "var" to "callBack"
                    )
                )
                loginResp = executeOverWifi(
                    method = "POST",
                    targetUrl = postChap.loginActionUrl ?: effectivePostUrl,
                    formBody = chapFormBody,
                    timeoutMs = clampedTimeout
                )
                loginStatusCode = loginResp.optInt("statusCode", 0)
                loginBody = loginResp.optString("body", "")
                if (!loginResp.optBoolean("wifiConnected", false) || loginStatusCode == 0) {
                    loginResp.put("ok", false)
                    loginResp.put("loggedIn", false)
                    loginResp.put("authMode", authMode)
                    loginResp.put("gatewayIp", effectiveGatewayHost)
                    return loginResp
                }
            }
        }

        val loginError = HotspotLogic.extractMikrotikRouterError(loginBody)
        if (!loginError.isNullOrBlank()) {
            return JSONObject().apply {
                put("ok", false)
                put("wifiConnected", true)
                put("statusCode", loginStatusCode)
                put("body", loginBody)
                put("finalUrl", loginResp.optString("finalUrl", effectivePostUrl))
                put("loggedIn", false)
                put("rejectedByRouter", true)
                put("routerError", loginError)
                put("errorCode", "ROUTER_REJECTED")
                put("errorMessage", loginError)
                put("authMode", authMode)
                put("gatewayIp", effectiveGatewayHost)
            }
        }

        val baseUrl = deriveGatewayBaseUrl(effectivePostUrl)
        val directStatusUrl = "$baseUrl/status"
        val statusTimeout = clampedTimeout.coerceIn(1500, 6000)

        val confirmed = confirmGatewayStatusAfterLogin(baseUrl, statusTimeout)
        val statusResp = confirmed.resp
        val statusHttpCode = confirmed.httpCode
        val statusBody = confirmed.body
        val statusEval = confirmed.eval

        if (!statusResp.optBoolean("wifiConnected", true) || statusHttpCode == 0) {
            return JSONObject().apply {
                put("ok", false)
                put("wifiConnected", statusResp.optBoolean("wifiConnected", true))
                put("statusCode", 0)
                put("body", loginBody)
                put("statusBody", "")
                put("loggedIn", false)
                put("rejectedByRouter", false)
                put("errorCode", statusResp.optString("errorCode", "STATUS_CONFIRMATION_FAILED"))
                put(
                    "errorMessage",
                    statusResp.optString(
                        "errorMessage",
                        "تعذر تأكيد حالة الكرت من بوابة الشبكة (10.0.0.1)."
                    )
                )
            }
        }

        val finalError = loginError ?: statusEval.routerError
        val verified = finalError.isNullOrBlank() && statusEval.verifiedLoggedIn

        return JSONObject().apply {
            put("ok", verified)
            put("wifiConnected", true)
            put("statusCode", statusHttpCode)
            put("loginStatusCode", loginStatusCode)
            put("body", loginBody)
            put("statusBody", statusBody)
            put("finalUrl", statusResp.optString("finalUrl", directStatusUrl))
            put("redirectedExternal", loginResp.optBoolean("redirectedExternal", false))
            put("loggedIn", verified)
            put("rejectedByRouter", !verified)
            put("authMode", authMode)
            put("gatewayIp", effectiveGatewayHost)
            if (!finalError.isNullOrBlank()) {
                put("routerError", finalError)
                put("errorCode", "ROUTER_REJECTED")
                put("errorMessage", finalError)
            } else if (!verified) {
                val rejectMsg =
                    "رفضت بوابة الهوتسبوت ($effectiveGatewayHost) تأكيد تسجيل الدخول. تأكد من صلاحية الكرت وعدم انتهاء رصيده."
                put("routerError", rejectMsg)
                put("errorCode", "ROUTER_NOT_LOGGED_IN")
                put("errorMessage", rejectMsg)
            }
        }
    }

    private data class ConfirmedGatewayStatus(
        val resp: JSONObject,
        val httpCode: Int,
        val body: String,
        val eval: HotspotLogic.MikrotikStatusEvaluation
    )

    private fun telemetryRichnessScore(body: String): Int {
        val parsed = UsageAnalyticsMath.parseMikrotikStatusPayload(body) ?: return 0
        var score = 1
        if (parsed.username.isNotBlank()) score += 1
        if (parsed.remainBytesProvided) score += 2
        if (parsed.timeLeftProvided) score += 2
        if (parsed.validityRaw.isNotBlank()) score += 1
        return score
    }

    private fun confirmGatewayStatusAfterLogin(
        baseUrl: String,
        statusTimeout: Int
    ): ConfirmedGatewayStatus {
        val ts = System.currentTimeMillis()
        var statusResp = executeOverWifi(
            method = "GET",
            targetUrl = "$baseUrl/status?t=$ts",
            formBody = null,
            timeoutMs = statusTimeout
        )
        var statusHttpCode = statusResp.optInt("statusCode", 0)
        var statusBody = statusResp.optString("body", "")
        var statusEval = HotspotLogic.evaluateMikrotikStatusBody(statusBody, statusHttpCode)
        var bestScore = telemetryRichnessScore(statusBody)

        val needsEnrichment = statusEval.isRedirectStub ||
            (statusEval.routerError == null && !statusEval.hasLoginForm && (!statusEval.verifiedLoggedIn || bestScore < 5))

        if (needsEnrichment) {
            val extraPaths = listOf(
                "$baseUrl/status?var=callBack&t=${System.currentTimeMillis()}",
                "$baseUrl/api_status.html?t=${System.currentTimeMillis()}"
            )
            for (extraUrl in extraPaths) {
                val extraResp = executeOverWifi(
                    method = "GET",
                    targetUrl = extraUrl,
                    formBody = null,
                    timeoutMs = statusTimeout
                )
                val extraCode = extraResp.optInt("statusCode", 0)
                if (extraCode !in 200..399) continue
                val extraBody = extraResp.optString("body", "")
                val extraEval = HotspotLogic.evaluateMikrotikStatusBody(extraBody, extraCode)
                if (extraEval.routerError != null) {
                    statusResp = extraResp
                    statusHttpCode = extraCode
                    statusBody = extraBody
                    statusEval = extraEval
                    break
                }
                val extraScore = telemetryRichnessScore(extraBody)
                val shouldAdopt = (statusEval.isRedirectStub && !extraEval.isRedirectStub) ||
                    (!statusEval.verifiedLoggedIn && extraEval.verifiedLoggedIn) ||
                    (extraEval.verifiedLoggedIn && extraScore > bestScore)
                if (shouldAdopt) {
                    statusResp = extraResp
                    statusHttpCode = extraCode
                    statusBody = extraBody
                    statusEval = extraEval
                    bestScore = extraScore
                }
                if (statusEval.verifiedLoggedIn && bestScore >= 5) {
                    break
                }
            }
        }

        return ConfirmedGatewayStatus(
            resp = statusResp,
            httpCode = statusHttpCode,
            body = statusBody,
            eval = statusEval
        )
    }

    private fun executeVerifiedLoginOverWifiDirect(
        safeLoginUrl: String,
        effectiveGatewayHost: String,
        username: String,
        password: String,
        domain: String,
        clampedTimeout: Int
    ): JSONObject {
        val formBody = buildFormEncodedBody(
            mapOf(
                "username" to username,
                "password" to password,
                "domain" to domain,
                "dst" to "",
                "popup" to "true",
                "var" to "callBack"
            )
        )
        val loginResp = executeOverWifi(
            method = "POST",
            targetUrl = safeLoginUrl,
            formBody = formBody,
            timeoutMs = clampedTimeout
        )
        val wifiConnected = loginResp.optBoolean("wifiConnected", false)
        val loginStatusCode = loginResp.optInt("statusCode", 0)
        if (!wifiConnected || loginStatusCode == 0) {
            loginResp.put("ok", false)
            loginResp.put("loggedIn", false)
            loginResp.put("gatewayIp", effectiveGatewayHost)
            return loginResp
        }
        val loginBody = loginResp.optString("body", "")
        val loginError = HotspotLogic.extractMikrotikRouterError(loginBody)
        if (!loginError.isNullOrBlank()) {
            return JSONObject().apply {
                put("ok", false)
                put("wifiConnected", true)
                put("statusCode", loginStatusCode)
                put("body", loginBody)
                put("loggedIn", false)
                put("rejectedByRouter", true)
                put("routerError", loginError)
                put("errorCode", "ROUTER_REJECTED")
                put("errorMessage", loginError)
                put("gatewayIp", effectiveGatewayHost)
            }
        }
        val baseUrl = deriveGatewayBaseUrl(safeLoginUrl)
        val confirmed = confirmGatewayStatusAfterLogin(baseUrl, clampedTimeout.coerceIn(1500, 6000))
        val statusResp = confirmed.resp
        val statusCode = confirmed.httpCode
        val statusBody = confirmed.body
        val statusEval = confirmed.eval
        val verified = statusEval.routerError.isNullOrBlank() && statusEval.verifiedLoggedIn
        return JSONObject().apply {
            put("ok", verified)
            put("wifiConnected", statusResp.optBoolean("wifiConnected", true))
            put("statusCode", statusCode)
            put("body", loginBody)
            put("statusBody", statusBody)
            put("loggedIn", verified)
            put("rejectedByRouter", !verified)
            put("gatewayIp", effectiveGatewayHost)
            if (!statusEval.routerError.isNullOrBlank()) {
                put("routerError", statusEval.routerError)
                put("errorCode", "ROUTER_REJECTED")
                put("errorMessage", statusEval.routerError)
            } else if (!verified) {
                val rejectMsg =
                    "رفضت بوابة الهوتسبوت ($effectiveGatewayHost) تأكيد تسجيل الدخول. تأكد من صلاحية الكرت وعدم انتهاء رصيده."
                put("routerError", rejectMsg)
                put("errorCode", "ROUTER_NOT_LOGGED_IN")
                put("errorMessage", rejectMsg)
            }
        }
    }

    private fun detectWifiGatewayIp(cm: ConnectivityManager, wifiNetwork: Network): String? {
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

    private fun resolveEffectiveGatewayUrl(requestedUrl: String, detectedGatewayIp: String?): String {
        if (detectedGatewayIp.isNullOrBlank()) return requestedUrl
        return runCatching {
            val parsed = URL(requestedUrl)
            if (parsed.host.equals("10.0.0.1", ignoreCase = true) &&
                !detectedGatewayIp.equals("10.0.0.1", ignoreCase = true)
            ) {
                val pathPart = if (parsed.path.isNullOrBlank()) "/login" else parsed.path
                val queryPart = if (parsed.query.isNullOrBlank()) "" else "?${parsed.query}"
                "${parsed.protocol}://$detectedGatewayIp$pathPart$queryPart"
            } else {
                requestedUrl
            }
        }.getOrDefault(requestedUrl)
    }

    private fun deriveGatewayBaseUrl(loginUrl: String): String {
        return runCatching {
            val parsed = URL(loginUrl)
            val portPart = if (parsed.port != -1 && parsed.port != parsed.defaultPort) ":${parsed.port}" else ""
            "${parsed.protocol}://${parsed.host}$portPart"
        }.getOrDefault("http://10.0.0.1")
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

    private fun replaceUrlHostPreservingPath(rawUrl: String, newHost: String): String? {
        if (newHost.isBlank()) return null
        return runCatching {
            val parsed = URL(rawUrl)
            val pathPart = if (parsed.path.isNullOrBlank()) "/" else parsed.path
            val queryPart = if (parsed.query.isNullOrBlank()) "" else "?${parsed.query}"
            val portPart = if (parsed.port != -1 && parsed.port != parsed.defaultPort) ":${parsed.port}" else ""
            "${parsed.protocol}://$newHost$portPart$pathPart$queryPart"
        }.getOrNull()
    }

    private fun isMikrotikPortalStatusResponse(resp: JSONObject): Boolean {
        val code = resp.optInt("statusCode", 0)
        if (code !in 200..399) return false
        val body = resp.optString("body", "")
        val eval = HotspotLogic.evaluateMikrotikStatusBody(body, code)
        return eval.verifiedLoggedIn ||
            eval.explicitLoggedIn != null ||
            eval.hasLoginForm ||
            eval.hasLogoutIndicator ||
            eval.routerError != null ||
            eval.isRedirectStub
    }

    private fun executeGetOverWifiWithGatewayFallback(
        rawUrl: String,
        fallbackUrl: String,
        timeoutMs: Int
    ): JSONObject {
        val requestedUrl = normalizeGatewayUrl(rawUrl, fallbackUrl)
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val activeWifi = cm?.let { findActiveWifiNetwork(it) }
        val detectedGatewayIp = if (cm != null && activeWifi != null) {
            detectWifiGatewayIp(cm, activeWifi)
        } else {
            null
        }
        val effectiveUrl = resolveEffectiveGatewayUrl(requestedUrl, detectedGatewayIp)

        val candidateUrls = LinkedHashSet<String>()
        candidateUrls.add(effectiveUrl)
        candidateUrls.add(requestedUrl)
        if (!detectedGatewayIp.isNullOrBlank()) {
            replaceUrlHostPreservingPath(requestedUrl, detectedGatewayIp)?.let { candidateUrls.add(it) }
        }
        replaceUrlHostPreservingPath(requestedUrl, "10.0.0.1")?.let { candidateUrls.add(it) }

        var firstResponse: JSONObject? = null
        var bestHttpResponse: JSONObject? = null
        for (candidate in candidateUrls) {
            val resp = executeOverWifi(
                method = "GET",
                targetUrl = candidate,
                formBody = null,
                timeoutMs = timeoutMs
            )
            if (!resp.optBoolean("wifiConnected", false)) {
                return resp
            }
            if (firstResponse == null) {
                firstResponse = resp
            }
            if (isMikrotikPortalStatusResponse(resp)) {
                return resp
            }
            if (bestHttpResponse == null && resp.optInt("statusCode", 0) > 0) {
                bestHttpResponse = resp
            }
        }
        return bestHttpResponse ?: firstResponse ?: errorJson(
            wifiConnected = false,
            errorCode = "NO_WIFI",
            errorMessage = MSG_CONNECT_WIFI_FIRST
        )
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
                setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0")
                setRequestProperty("Pragma", "no-cache")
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
        val preferred = runCatching { preferredNetworkProvider() }.getOrNull()
        if (preferred != null) {
            val preferredCaps = runCatching { cm.getNetworkCapabilities(preferred) }.getOrNull()
            if (preferredCaps != null &&
                preferredCaps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                !preferredCaps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            ) {
                return preferred
            }
        }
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
