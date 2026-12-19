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
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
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
        if (voucherHash.length != 64) return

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
            val statusBody = httpGetOverNetwork(wifiNetwork, "http://10.0.0.1/api_status.html")
            if (statusBody.isNullOrBlank()) return

            val activeUser = extractActiveUsernameFromStatus(statusBody)
            if (activeUser.isBlank()) return

            val activeHash = sha256Hex(activeUser.trim().uppercase(Locale.ROOT))
            if (activeHash != voucherHash) {
                return
            }

            // Targeted logout: disconnect ONLY when active Wi-Fi voucher matches targeted voucherHash
            httpGetOverNetwork(wifiNetwork, "http://10.0.0.1/logout?erase-cookie=yes")
            NitroLiveConnectionService.stop(applicationContext, clearSession = true)
        }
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
        if (trimmed.startsWith("{")) {
            val jsonUser = runCatching {
                JSONObject(trimmed).optString("user", "").trim()
            }.getOrDefault("")
            if (jsonUser.isNotEmpty() && !jsonUser.startsWith("$(")) return jsonUser
        }
        val regex = Regex(""""(?:user|username)"\s*:\s*"([^"]+)"""")
        val match = regex.find(trimmed)?.groupValues?.getOrNull(1)?.trim().orEmpty()
        return if (match.startsWith("$(")) "" else match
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

        fun saveLocalVoucherBlock(
            context: Context,
            voucherHash: String,
            blockedByName: String,
            blockedUid: String,
            blockedDeviceHash: String
        ): Boolean {
            val cleanHash = voucherHash.trim().lowercase(Locale.ROOT)
            if (cleanHash.length != 64) return false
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
            if (cleanHash.length != 64) return false
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            prefs.edit().remove("block_$cleanHash").apply()
            return true
        }

        fun getLocalVoucherBlockJson(context: Context, voucherHash: String): String {
            val cleanHash = voucherHash.trim().lowercase(Locale.ROOT)
            if (cleanHash.length != 64) return "null"
            val prefs = context.applicationContext.getSharedPreferences(LOCAL_BLOCKS_PREFS, Context.MODE_PRIVATE)
            return prefs.getString("block_$cleanHash", "null") ?: "null"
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
