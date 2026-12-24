package com.nitro.hotspot.alerts

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.nitro.hotspot.R
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL
import java.security.MessageDigest
import java.util.Locale

/**
 * Native Android Firebase Cloud Messaging receiver for NITRO 5G-NET.
 *
 * Handles:
 * 1. `support_message` -> Posts deduplicated `NITRO SUPPORT` notification opening Support Chat.
 * 2. `multi_use_alert` -> Posts owner multi-use security alert opening More -> Multi-Use section.
 * 3. `multi_use_force_logout` -> Executes targeted Wi-Fi MikroTik `/logout` in background ONLY if
 *    active session voucher matches `voucherHash`, and persists local block on `FORCE_BLOCK`.
 * 4. Standard broadcast / OTA notifications via `NitroNotificationHelper.notifyBroadcastAlert`.
 */
class NitroFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val cleanToken = token.trim()
        if (cleanToken.length < 20) return

        saveCachedFcmToken(applicationContext, cleanToken)
        syncTokenToFirestore(applicationContext, cleanToken)

        val broadcast = Intent(ACTION_FCM_TOKEN_UPDATED).apply {
            setPackage(packageName)
            putExtra(EXTRA_FCM_TOKEN, cleanToken)
        }
        sendBroadcast(broadcast)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        val msgType = data["type"]?.trim()?.lowercase(Locale.ROOT).orEmpty()

        when (msgType) {
            "support_message" -> {
                val messageId = data["messageId"]?.trim()
                    ?.takeIf { it.isNotEmpty() }
                    ?: message.messageId
                    ?: "support_${System.currentTimeMillis()}"
                val title = data["title"]?.trim()?.takeIf { it.isNotEmpty() } ?: "NITRO SUPPORT"
                val body = data["body"]?.trim().orEmpty()
                val actorName = data["actorName"]?.trim().orEmpty()
                if (body.isNotEmpty()) {
                    NitroNotificationHelper.notifySupportMessage(
                        context = applicationContext,
                        messageId = messageId,
                        title = title,
                        body = body,
                        actorName = actorName
                    )
                    broadcastForegroundFcmMessage(messageId, title, body, data)
                }
                return
            }

            "multi_use_alert" -> {
                val incidentId = data["incidentId"]?.trim()
                    ?.takeIf { it.isNotEmpty() }
                    ?: message.messageId
                    ?: "multi_use_${System.currentTimeMillis()}"
                val actorName = data["actorName"]?.trim().orEmpty()
                val voucherMasked = data["voucherMasked"]?.trim().orEmpty()
                NitroNotificationHelper.notifyMultiUseOwnerAlert(
                    context = applicationContext,
                    incidentId = incidentId,
                    actorName = actorName,
                    voucherMasked = voucherMasked
                )
                val title = data["title"]?.trim()?.takeIf { it.isNotEmpty() }
                    ?: "تنبيه استخدام متعدد لبطاقتك"
                val body = data["body"]?.trim()?.takeIf { it.isNotEmpty() }
                    ?: "يوجد استخدام آخر لبطاقتك ($voucherMasked) الآن."
                broadcastForegroundFcmMessage(incidentId, title, body, data)
                return
            }

            "multi_use_force_logout" -> {
                handleBackgroundForceLogout(data)
                return
            }
        }

        val title = message.notification?.title?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: data["title"]?.trim()?.takeIf { it.isNotEmpty() }
            ?: "تنبيه من شبكة نيترو"
        val body = message.notification?.body?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: data["body"]?.trim().orEmpty()
        if (body.isEmpty()) return

        val notificationId = data["notificationId"]?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: message.messageId
            ?: "fcm_${System.currentTimeMillis()}"
        val route = data["route"]?.trim()?.takeIf { it.isNotEmpty() } ?: "home"

        NitroNotificationHelper.notifyBroadcastAlert(
            context = applicationContext,
            broadcastId = notificationId,
            title = title,
            body = body,
            targetRoute = route
        )
        broadcastForegroundFcmMessage(notificationId, title, body, data)
    }

    private fun broadcastForegroundFcmMessage(
        messageId: String,
        title: String,
        body: String,
        data: Map<String, String>
    ) {
        val dataJson = JSONObject().apply {
            for ((k, v) in data) {
                put(k, v)
            }
        }.toString()
        val intent = Intent(ACTION_FCM_MESSAGE_RECEIVED).apply {
            setPackage(packageName)
            putExtra(EXTRA_FCM_MESSAGE_ID, messageId)
            putExtra(EXTRA_FCM_TITLE, title)
            putExtra(EXTRA_FCM_BODY, body)
            putExtra(EXTRA_FCM_DATA_JSON, dataJson)
        }
        runCatching { sendBroadcast(intent) }
    }

    private fun handleBackgroundForceLogout(data: Map<String, String>) {
        val voucherHash = data["voucherHash"]?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val command = data["command"]?.trim()?.uppercase(Locale.ROOT).orEmpty()
        val targetUid = data["targetUid"]?.trim().orEmpty()
        val ownerName = data["ownerName"]?.trim()?.ifEmpty { "صاحب البطاقة" } ?: "صاحب البطاقة"
        if (!isValidVoucherHash(voucherHash)) return

        // Verify current Firebase user matches targetUid when available (never touch another user!)
        val currentUid = runCatching { FirebaseAuth.getInstance().currentUser?.uid }.getOrNull().orEmpty()
        if (currentUid.isNotEmpty() && targetUid.isNotEmpty() && currentUid != targetUid) {
            return
        }

        // Persist local block immediately in SharedPreferences so restarts remain blocked even offline
        if (command == "FORCE_BLOCK") {
            saveLocalVoucherBlock(
                context = applicationContext,
                voucherHash = voucherHash,
                blockedByName = ownerName,
                blockedUid = targetUid.ifEmpty { currentUid },
                blockedDeviceHash = ""
            )
        }

        // Verify active MikroTik session matches voucherHash before calling /logout
        runCatching {
            val wifiNetwork = resolveWifiNetwork(applicationContext) ?: return
            val gateways = resolveHotspotGatewayCandidates(applicationContext, wifiNetwork)
            val statusPaths = listOf("/api_status.html", "/status")

            for (gatewayHost in gateways) {
                val baseUrl = if (gatewayHost.startsWith("http://") || gatewayHost.startsWith("https://")) {
                    gatewayHost.trimEnd('/')
                } else {
                    "http://$gatewayHost"
                }

                var activeUser = ""
                for (statusPath in statusPaths) {
                    val statusBody = httpGetOverNetwork(wifiNetwork, "$baseUrl$statusPath")
                    if (!statusBody.isNullOrBlank()) {
                        activeUser = extractActiveUsernameFromStatus(statusBody)
                        if (activeUser.isNotBlank()) break
                    }
                }
                if (activeUser.isBlank()) continue

                val activeHash = sha256Hex(activeUser.trim().uppercase(Locale.ROOT))
                if (!matchesVoucherHash(activeHash, voucherHash)) {
                    return
                }

                // Targeted logout on the exact resolved gateway when active Wi-Fi voucher matches
                httpGetOverNetwork(wifiNetwork, "$baseUrl/logout?erase-cookie=yes")
                NitroLiveConnectionService.stop(applicationContext, clearSession = true)
                return
            }
        }
    }

    private fun resolveHotspotGatewayCandidates(context: Context, wifiNetwork: Network): List<String> {
        val candidates = LinkedHashSet<String>()
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        runCatching {
            val linkProps = cm?.getLinkProperties(wifiNetwork)
            linkProps?.routes?.forEach { route ->
                val gw = route.gateway
                if (gw is Inet4Address && !gw.isAnyLocalAddress && !gw.isLoopbackAddress) {
                    val ip = gw.hostAddress?.trim().orEmpty()
                    if (ip.isNotEmpty()) candidates.add(ip)
                }
            }
        }
        runCatching {
            val savedGateway = NitroLiveNotificationPrefs.loadSettings(context).gatewayHost.trim()
            if (savedGateway.isNotEmpty()) candidates.add(savedGateway)
        }
        candidates.add("10.0.0.1")
        candidates.add("n.net")
        candidates.add("192.168.88.1")
        return candidates.toList()
    }

    private fun resolveWifiNetwork(context: Context): Network? {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
        return cm.allNetworks.firstOrNull { net ->
            val caps = cm.getNetworkCapabilities(net)
            caps != null &&
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
                !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        }
    }

    private fun httpGetOverNetwork(network: Network, urlString: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (network.openConnection(URL(urlString)) as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 3500
                readTimeout = 3500
                instanceFollowRedirects = true
                useCaches = false
            }
            val code = conn.responseCode
            if (code in 200..399) {
                BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
            } else {
                null
            }
        } catch (_: Throwable) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    private fun extractActiveUsernameFromStatus(body: String): String {
        val trimmed = body.trim()
        if (trimmed.isEmpty()) return ""

        // 1) Pure JSON status response (e.g. api_status.html)
        if (trimmed.startsWith("{")) {
            val jsonUser = runCatching {
                val obj = JSONObject(trimmed)
                obj.optString("user", "").ifBlank { obj.optString("username", "") }.trim()
            }.getOrDefault("")
            if (isUsableHotspotUsername(jsonUser)) return jsonUser
        }

        // 2) JSON key-value inside embedded script or partial payload
        val patterns = listOf(
            Regex("""["'](?:user|username)["']\s*:\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE),
            Regex("""(?:var|let|const)?\s*(?:username|user)\s*=\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE),
            Regex("""data-username\s*=\s*["']([^"']+)["']""", RegexOption.IGNORE_CASE),
            Regex("""(?:username|user|المستخدم|رقم الكرت)[^<]{0,40}</t[hd]>\s*<td[^>]*>\s*([^<\s][^<]{0,64}?)\s*</td>""", RegexOption.IGNORE_CASE)
        )
        for (pattern in patterns) {
            val match = pattern.find(trimmed)?.groupValues?.getOrNull(1)?.trim().orEmpty()
            if (isUsableHotspotUsername(match)) return match
        }
        return ""
    }

    private fun isUsableHotspotUsername(candidate: String): Boolean {
        val clean = candidate.trim()
        if (clean.isEmpty() || clean.length > 64) return false
        if (clean.startsWith("$(") || clean.contains("$(")) return false
        if (clean.equals("null", ignoreCase = true) || clean.equals("undefined", ignoreCase = true)) {
            return false
        }
        return true
    }

    private fun sha256Hex(input: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    companion object {
        const val ACTION_FCM_TOKEN_UPDATED = "com.nitro.hotspot.ACTION_FCM_TOKEN_UPDATED"
        const val ACTION_FCM_MESSAGE_RECEIVED = "com.nitro.hotspot.ACTION_FCM_MESSAGE_RECEIVED"
        const val EXTRA_FCM_TOKEN = "extra_fcm_token"
        const val EXTRA_FCM_MESSAGE_ID = "extra_fcm_message_id"
        const val EXTRA_FCM_TITLE = "extra_fcm_title"
        const val EXTRA_FCM_BODY = "extra_fcm_body"
        const val EXTRA_FCM_DATA_JSON = "extra_fcm_data_json"
        private const val PREFS_NAME = "nitro_fcm_token_prefs"
        private const val KEY_CACHED_TOKEN = "cached_fcm_token"
        private const val KEY_CACHED_ROLE = "cached_device_role"
        const val LOCAL_BLOCKS_PREFS = "nitro_multi_use_blocks_v1"
        private const val DEFAULT_LOCAL_BLOCK_MAX_AGE_MILLIS = 30L * 24L * 60L * 60L * 1000L
        private val VOUCHER_HASH_REGEX = Regex("^[a-f0-9]{16}([a-f0-9]{48})?$")

        fun isValidVoucherHash(rawHash: String): Boolean {
            return VOUCHER_HASH_REGEX.matches(rawHash.trim().lowercase(Locale.ROOT))
        }

        fun matchesVoucherHash(activeFullSha256: String, targetHash: String): Boolean {
            val full = activeFullSha256.trim().lowercase(Locale.ROOT)
            val target = targetHash.trim().lowercase(Locale.ROOT)
            if (full.length != 64 || !isValidVoucherHash(target)) return false
            return full == target || (target.length == 16 && full.startsWith(target))
        }

        fun saveLocalVoucherBlock(
            context: Context,
            voucherHash: String,
            blockedByName: String,
            blockedUid: String,
            blockedDeviceHash: String
        ): Boolean {
            val cleanHash = voucherHash.trim().lowercase(Locale.ROOT)
            if (!isValidVoucherHash(cleanHash)) return false
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            val payload = JSONObject().apply {
                put("voucherHash", cleanHash)
                put("blockedByName", blockedByName.trim().ifEmpty { "صاحب البطاقة" })
                put("blockedUid", blockedUid.trim())
                put("blockedDeviceHash", blockedDeviceHash.trim().lowercase(Locale.ROOT))
                put("blockedAtMillis", System.currentTimeMillis())
            }.toString()
            prefs.edit().putString("block_$cleanHash", payload).apply()
            return true
        }

        fun removeLocalVoucherBlock(context: Context, voucherHash: String): Boolean {
            val cleanHash = voucherHash.trim().lowercase(Locale.ROOT)
            if (!isValidVoucherHash(cleanHash)) return false
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            prefs.edit().remove("block_$cleanHash").apply()
            return true
        }

        fun getLocalVoucherBlockJson(context: Context, voucherHash: String): String {
            val cleanHash = voucherHash.trim().lowercase(Locale.ROOT)
            if (!isValidVoucherHash(cleanHash)) return "null"
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            return prefs.getString("block_$cleanHash", "null") ?: "null"
        }

        fun getAllLocalVoucherBlocksJson(context: Context): String {
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            val result = JSONArray()
            val allEntries = prefs.all
            for ((key, value) in allEntries) {
                if (!key.startsWith("block_")) continue
                val rawJson = value as? String ?: continue
                runCatching {
                    val obj = JSONObject(rawJson)
                    val hash = obj.optString("voucherHash", "").trim().lowercase(Locale.ROOT)
                    if (isValidVoucherHash(hash)) {
                        result.put(obj)
                    }
                }
            }
            return result.toString()
        }

        fun clearExpiredLocalVoucherBlocks(
            context: Context,
            maxAgeMillis: Long = DEFAULT_LOCAL_BLOCK_MAX_AGE_MILLIS
        ): Int {
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            val now = System.currentTimeMillis()
            val editor = prefs.edit()
            var removedCount = 0
            for ((key, value) in prefs.all) {
                if (!key.startsWith("block_")) continue
                val rawJson = value as? String
                val shouldRemove = if (rawJson.isNullOrBlank()) {
                    true
                } else {
                    runCatching {
                        val obj = JSONObject(rawJson)
                        val blockedAt = obj.optLong("blockedAtMillis", 0L)
                        val hash = obj.optString("voucherHash", "").trim().lowercase(Locale.ROOT)
                        !isValidVoucherHash(hash) || (blockedAt > 0L && now - blockedAt > maxAgeMillis)
                    }.getOrDefault(true)
                }
                if (shouldRemove) {
                    editor.remove(key)
                    removedCount += 1
                }
            }
            if (removedCount > 0) {
                editor.apply()
            }
            return removedCount
        }

        fun getCachedFcmToken(context: Context): String {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getString(KEY_CACHED_TOKEN, "")?.trim().orEmpty()
        }

        fun saveCachedFcmToken(context: Context, token: String) {
            val clean = token.trim()
            if (clean.length < 20) return
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_CACHED_TOKEN, clean).apply()
        }

        fun saveCachedDeviceRole(context: Context, role: String) {
            val safeRole = if (role.trim().lowercase(Locale.ROOT) == "admin") "admin" else "client"
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_CACHED_ROLE, safeRole).apply()
        }

        fun getCachedDeviceRole(context: Context): String {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_CACHED_ROLE, "client")?.trim()?.lowercase(Locale.ROOT)
            return if (raw == "admin") "admin" else "client"
        }

        fun syncTokenToFirestore(context: Context, token: String) {
            val clean = token.trim()
            if (clean.length < 20 || clean.length > 512 || clean.contains('/') || clean.contains("..")) {
                return
            }
            runCatching {
                val appContext = context.applicationContext
                val cachedRole = getCachedDeviceRole(appContext)
                val uid = runCatching { FirebaseAuth.getInstance().currentUser?.uid }.getOrNull()
                // If this device belongs to an admin whose Firebase session lives in WebView,
                // never overwrite `role: "admin"` with `"client"` or attempt an unauthorized native write.
                if (cachedRole == "admin" && uid.isNullOrBlank()) {
                    return
                }
                val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
                val db = if (dbId.isNotEmpty() && dbId != "(default)") {
                    FirebaseFirestore.getInstance(dbId)
                } else {
                    FirebaseFirestore.getInstance()
                }
                val payload = hashMapOf<String, Any?>(
                    "token" to clean,
                    "role" to cachedRole,
                    "platform" to "android",
                    "channelId" to NitroNotificationHelper.CHANNEL_BROADCAST_ALERTS,
                    "uid" to uid,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                db.collection("device_tokens")
                    .document(clean)
                    .set(payload, SetOptions.merge())
            }
        }
    }
}
