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
    const val CHANNEL_FIREWALL_VPN = "nitro_firewall_vpn"
    const val CHANNEL_BROADCAST_ALERTS = "high_importance_channel"

    const val NOTIFICATION_ID_USAGE_MONITOR = 4102
    const val NOTIFICATION_ID_FIREWALL_VPN = 4108

    const val EXTRA_OPEN_ROUTE = "nitro_open_route"
    const val EXTRA_OPEN_APP_PACKAGE = "nitro_open_app_package"
    private const val BROADCAST_DEDUPE_PREFS = "nitro_broadcast_notif_dedupe_v1"
    private const val KEY_SHOWN_IDS = "shown_broadcast_ids"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val broadcastChannel = NotificationChannel(
            CHANNEL_BROADCAST_ALERTS,
            "إشعارات نيترو الهامة",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "التنبيهات الجماعية والتحديثات الإجبارية وإشعارات الإدارة الفورية"
            enableVibration(true)
            enableLights(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }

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

        val firewallChannel = NotificationChannel(
            CHANNEL_FIREWALL_VPN,
            "إيقاف بيانات التطبيقات (VPN محلي)",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "تشغيل جدار الحماية المحلي لإيقاف الإنترنت عن التطبيقات المحددة"
            setShowBadge(false)
        }

        nm.createNotificationChannel(broadcastChannel)
        nm.createNotificationChannel(alertsChannel)
        nm.createNotificationChannel(monitorChannel)
        nm.createNotificationChannel(firewallChannel)
    }

    fun hasShownBroadcastNotification(context: Context, broadcastId: String): Boolean {
        val cleanId = broadcastId.trim()
        if (cleanId.isEmpty()) return false
        val prefs = context.applicationContext.getSharedPreferences(BROADCAST_DEDUPE_PREFS, Context.MODE_PRIVATE)
        val shown = prefs.getStringSet(KEY_SHOWN_IDS, emptySet()).orEmpty()
        return shown.contains(cleanId)
    }

    private fun markBroadcastNotificationShown(context: Context, broadcastId: String) {
        val cleanId = broadcastId.trim()
        if (cleanId.isEmpty()) return
        val prefs = context.applicationContext.getSharedPreferences(BROADCAST_DEDUPE_PREFS, Context.MODE_PRIVATE)
        val current = prefs.getStringSet(KEY_SHOWN_IDS, emptySet()).orEmpty().toMutableList()
        if (!current.contains(cleanId)) {
            current.add(cleanId)
            val trimmed = if (current.size > 40) current.takeLast(40) else current
            prefs.edit().putStringSet(KEY_SHOWN_IDS, trimmed.toSet()).apply()
        }
    }

    fun notifyBroadcastAlert(
        context: Context,
        broadcastId: String,
        title: String,
        body: String,
        targetRoute: String = "home"
    ): Boolean {
        val cleanId = broadcastId.trim()
        val cleanTitle = title.trim()
        val cleanBody = body.trim()
        if (cleanId.isEmpty() || cleanTitle.isEmpty() || cleanBody.isEmpty()) return false
        if (hasShownBroadcastNotification(context, cleanId)) return false

        ensureChannels(context)
        if (!AndroidSystemBridge.hasPostNotificationsPermission(context)) return false

        val safeRoute = targetRoute.trim().ifEmpty { "home" }
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, safeRoute)
        }
        val reqCode = cleanId.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            context,
            reqCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_BROADCAST_ALERTS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(cleanTitle)
            .setContentText(cleanBody)
            .setStyle(NotificationCompat.BigTextStyle().bigText(cleanBody))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        return runCatching {
            val notifId = 7000 + (kotlin.math.abs(cleanId.hashCode()) % 50_000)
            NotificationManagerCompat.from(context).notify(notifId, notification)
            markBroadcastNotificationShown(context, cleanId)
            true
        }.getOrDefault(false)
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

    fun buildFirewallForegroundNotification(context: Context, blockedCount: Int): Notification {
        ensureChannels(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, NitroRoutes.APP_DATA_USAGE)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            NOTIFICATION_ID_FIREWALL_VPN,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val countLabel = if (blockedCount == 1) "تطبيق واحد" else "$blockedCount تطبيقات"
        return NotificationCompat.Builder(context, CHANNEL_FIREWALL_VPN)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentTitle("جدار حماية بيانات NITRO نشط")
            .setContentText("تم إيقاف اتصال الإنترنت حالياً عن $countLabel عبر VPN محلي")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingIntent)
            .build()
    }
}
