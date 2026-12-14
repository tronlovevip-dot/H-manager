package com.nitro.hotspot.alerts

import android.content.Context
import android.content.Intent
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.nitro.hotspot.R

/**
 * Native Android Firebase Cloud Messaging receiver for NITRO 5G-NET.
 *
 * Persists refreshed FCM tokens locally + in Firestore `device_tokens/{token}`,
 * notifies MainActivity if active, and displays high-importance heads-up broadcast
 * notifications even when the WebView is backgrounded or closed.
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
    }

    companion object {
        const val ACTION_FCM_TOKEN_UPDATED = "com.nitro.hotspot.ACTION_FCM_TOKEN_UPDATED"
        const val EXTRA_FCM_TOKEN = "extra_fcm_token"
        private const val PREFS_NAME = "nitro_fcm_token_prefs"
        private const val KEY_CACHED_TOKEN = "cached_fcm_token"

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

        fun syncTokenToFirestore(context: Context, token: String) {
            val clean = token.trim()
            if (clean.length < 20 || clean.length > 512 || clean.contains('/') || clean.contains("..")) {
                return
            }
            runCatching {
                val appContext = context.applicationContext
                val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
                val db = if (dbId.isNotEmpty() && dbId != "(default)") {
                    FirebaseFirestore.getInstance(dbId)
                } else {
                    FirebaseFirestore.getInstance()
                }
                val uid = runCatching { FirebaseAuth.getInstance().currentUser?.uid }.getOrNull()
                val payload = hashMapOf<String, Any?>(
                    "token" to clean,
                    "role" to "client",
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
