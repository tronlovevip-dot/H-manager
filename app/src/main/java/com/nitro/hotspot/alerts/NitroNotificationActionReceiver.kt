package com.nitro.hotspot.alerts

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat

/**
 * Handles background notification action taps without violating Android 12+ trampoline restrictions.
 *
 * - ACTION_SNOOZE_12H: silences all drop-down Nitro notifications for 12 hours, dismisses the
 *   notification immediately, shows a concise native Toast, and notifies MainActivity if active.
 */
class NitroNotificationActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_SNOOZE_12H = "com.nitro.hotspot.ACTION_NOTIFICATION_SNOOZE_12H"
        const val ACTION_SNOOZE_STATE_CHANGED = "com.nitro.hotspot.ACTION_NOTIFICATION_SNOOZE_CHANGED"
        const val ACTION_REFRESH_LIVE_CONNECTION = "com.nitro.hotspot.ACTION_REFRESH_LIVE_CONNECTION"
        const val ACTION_REPOST_LIVE_CONNECTION = "com.nitro.hotspot.ACTION_REPOST_LIVE_CONNECTION"
        const val EXTRA_SNOOZE_UNTIL_MILLIS = "nitro_snooze_until_millis"
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        val notifId = intent.getIntExtra(NitroNotificationHelper.EXTRA_NOTIFICATION_ID, -1)

        if (action == ACTION_REFRESH_LIVE_CONNECTION) {
            NitroLiveConnectionService.triggerRefresh(context.applicationContext)
            return
        }

        if (action == ACTION_REPOST_LIVE_CONNECTION) {
            NitroLiveConnectionService.repostIfActive(context.applicationContext)
            return
        }

        if (action == ACTION_SNOOZE_12H) {
            val snoozeUntilMillis = NitroNotificationHelper.snoozeAllNotificationsForHours(
                context = context,
                hours = NitroNotificationHelper.SNOOZE_DURATION_HOURS
            )
            if (notifId > 0) {
                runCatching {
                    NotificationManagerCompat.from(context).cancel(notifId)
                }
            }
            runCatching {
                Toast.makeText(
                    context.applicationContext,
                    "تم إيقاف إشعارات شبكة نيترو مؤقتاً لمدة 12 ساعة",
                    Toast.LENGTH_LONG
                ).show()
            }
            val syncIntent = Intent(ACTION_SNOOZE_STATE_CHANGED).apply {
                setPackage(context.packageName)
                putExtra(EXTRA_SNOOZE_UNTIL_MILLIS, snoozeUntilMillis)
            }
            runCatching {
                context.sendBroadcast(syncIntent)
            }
        }
    }
}
