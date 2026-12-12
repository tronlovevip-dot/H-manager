package com.nitro.hotspot.alerts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.nitro.hotspot.MainActivity
import com.nitro.hotspot.navigation.NitroRoutes
import com.nitro.hotspot.utils.AndroidSystemBridge

object NitroNotificationHelper {

    const val CHANNEL_USAGE_ALERTS = "nitro_usage_alerts"
    const val CHANNEL_USAGE_MONITOR = "nitro_usage_monitor"

    const val NOTIFICATION_ID_USAGE_MONITOR = 4102

    const val EXTRA_OPEN_ROUTE = "nitro_open_route"
    const val EXTRA_OPEN_APP_PACKAGE = "nitro_open_app_package"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val alertsChannel = NotificationChannel(
            CHANNEL_USAGE_ALERTS,
            "تنبيهات استهلاك التطبيقات والرصيد",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "إشعارات ذكية عند ارتفاع استهلاك أحد التطبيقات أو اقتراب نفاد الرصيد أو الوقت"
        }

        val monitorChannel = NotificationChannel(
            CHANNEL_USAGE_MONITOR,
            "المراقب المستمر للاستهلاك",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "تشغيل مراقبة استهلاك الشبكة في الخلفية"
        }

        nm.createNotificationChannel(alertsChannel)
        nm.createNotificationChannel(monitorChannel)
    }

    fun notifyUsageAlert(context: Context, alert: SmartAlertTriggered) {
        ensureChannels(context)
        if (!AndroidSystemBridge.hasPostNotificationsPermission(context)) return

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, NitroRoutes.APP_DATA_USAGE)
            if (!alert.packageName.startsWith("__nitro_")) {
                putExtra(EXTRA_OPEN_APP_PACKAGE, alert.packageName)
            }
        }
        val reqCode = alert.packageName.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            context,
            reqCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_USAGE_ALERTS)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(alert.title)
            .setContentText(alert.message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(alert.message))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(
                (System.currentTimeMillis() % 100_000L).toInt() + 5000,
                notification
            )
        }
    }

    fun buildMonitorForegroundNotification(context: Context, thresholdMb: Int): Notification {
        ensureChannels(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, NitroRoutes.APP_DATA_USAGE)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            NOTIFICATION_ID_USAGE_MONITOR,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, CHANNEL_USAGE_MONITOR)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("المراقبة الذكية لاستهلاك NITRO")
            .setContentText("تعمل المراقبة المستمرة للتنبيه عند تجاوز $thresholdMb ميجابايت")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingIntent)
            .build()
    }
}
