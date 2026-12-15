package com.nitro.hotspot.alerts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.nitro.hotspot.MainActivity
import com.nitro.hotspot.R
import com.nitro.hotspot.navigation.NitroRoutes
import com.nitro.hotspot.utils.AndroidSystemBridge

object NitroNotificationHelper {

    const val BRAND_TITLE_AR = "شبكة نيترو"
    const val ACTION_LABEL_DISABLE_AR = "إيقاف التنبيهات"
    const val ACTION_LABEL_SNOOZE_AR = "إيقاف مؤقت"
    const val ROUTE_DISABLE_NOTIFICATIONS_GUIDE = "disable_notifications_guide"
    const val ROUTE_QUICK_LOGIN = "quick_login"
    const val ROUTE_PORTAL_LOGIN = "portal_login"
    const val SNOOZE_DURATION_HOURS = 12

    const val CHANNEL_USAGE_ALERTS = "nitro_usage_alerts"
    const val CHANNEL_USAGE_MONITOR = "nitro_usage_monitor"
    const val CHANNEL_FIREWALL_VPN = "nitro_firewall_vpn"
    const val CHANNEL_BROADCAST_ALERTS = "high_importance_channel"
    const val CHANNEL_CAPTIVE_PORTAL = "nitro_captive_portal"

    const val NOTIFICATION_ID_USAGE_MONITOR = 4102
    const val NOTIFICATION_ID_FIREWALL_VPN = 4108
    const val NOTIFICATION_ID_CAPTIVE_PORTAL = 5210

    const val EXTRA_OPEN_ROUTE = "nitro_open_route"
    const val EXTRA_OPEN_APP_PACKAGE = "nitro_open_app_package"
    const val EXTRA_NOTIFICATION_ID = "nitro_notification_id"
    const val EXTRA_ALERT_TYPE = "nitro_alert_type"
    const val EXTRA_CAPTIVE_GATEWAY_IP = "nitro_captive_gateway_ip"

    private const val BROADCAST_DEDUPE_PREFS = "nitro_broadcast_notif_dedupe_v1"
    private const val KEY_SHOWN_IDS = "shown_broadcast_ids"

    private const val SNOOZE_PREFS = "nitro_notifications_snooze_prefs_v1"
    private const val KEY_SNOOZE_UNTIL_MILLIS = "snooze_until_millis"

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
            enableVibration(true)
            enableLights(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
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

        val captivePortalChannel = NotificationChannel(
            CHANNEL_CAPTIVE_PORTAL,
            "تسجيل دخول شبكة الواي فاي",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "إشعار فوري عند الاتصال بشبكة نيترو لفتح شاشة إدخال الكرت مباشرة"
            enableVibration(true)
            enableLights(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }

        nm.createNotificationChannel(broadcastChannel)
        nm.createNotificationChannel(alertsChannel)
        nm.createNotificationChannel(captivePortalChannel)
        nm.createNotificationChannel(monitorChannel)
        nm.createNotificationChannel(firewallChannel)
    }

    fun getNotificationSnoozeUntilMillis(context: Context): Long {
        val prefs = context.applicationContext.getSharedPreferences(SNOOZE_PREFS, Context.MODE_PRIVATE)
        val until = prefs.getLong(KEY_SNOOZE_UNTIL_MILLIS, 0L)
        if (until <= System.currentTimeMillis()) {
            if (until > 0L) {
                prefs.edit().remove(KEY_SNOOZE_UNTIL_MILLIS).apply()
            }
            return 0L
        }
        return until
    }

    fun isNotificationsSnoozed(context: Context): Boolean {
        return getNotificationSnoozeUntilMillis(context) > System.currentTimeMillis()
    }

    fun snoozeAllNotificationsForHours(context: Context, hours: Int = SNOOZE_DURATION_HOURS): Long {
        val safeHours = hours.coerceIn(1, 168)
        val snoozeUntil = System.currentTimeMillis() + safeHours.toLong() * 60L * 60L * 1000L
        val prefs = context.applicationContext.getSharedPreferences(SNOOZE_PREFS, Context.MODE_PRIVATE)
        prefs.edit().putLong(KEY_SNOOZE_UNTIL_MILLIS, snoozeUntil).apply()
        return snoozeUntil
    }

    fun clearNotificationSnooze(context: Context): Boolean {
        val prefs = context.applicationContext.getSharedPreferences(SNOOZE_PREFS, Context.MODE_PRIVATE)
        prefs.edit().remove(KEY_SNOOZE_UNTIL_MILLIS).apply()
        return true
    }

    private fun applyBrandedLayoutAndActions(
        context: Context,
        builder: NotificationCompat.Builder,
        notifId: Int,
        alertTitle: String,
        alertBody: String
    ): NotificationCompat.Builder {
        val cleanTitle = alertTitle.trim()
        val cleanBody = alertBody.trim()
        val summaryLine = when {
            cleanTitle.isNotEmpty() && cleanBody.isNotEmpty() && cleanTitle != BRAND_TITLE_AR ->
                "$cleanTitle — $cleanBody"
            cleanBody.isNotEmpty() -> cleanBody
            else -> cleanTitle
        }

        // Fallback & accessibility fields always keep brand header + alert details
        builder
            .setContentTitle(BRAND_TITLE_AR)
            .setContentText(summaryLine)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())

        runCatching {
            val collapsedViews = RemoteViews(context.packageName, R.layout.notification_nitro_collapsed).apply {
                setTextViewText(R.id.nitro_notif_brand_header, BRAND_TITLE_AR)
                setTextViewText(R.id.nitro_notif_collapsed_summary, summaryLine)
            }
            val expandedViews = RemoteViews(context.packageName, R.layout.notification_nitro_expanded).apply {
                setTextViewText(R.id.nitro_notif_brand_header, BRAND_TITLE_AR)
                setTextViewText(
                    R.id.nitro_notif_alert_title,
                    cleanTitle.ifEmpty { BRAND_TITLE_AR }
                )
                setTextViewText(R.id.nitro_notif_alert_body, cleanBody)
            }
            builder
                .setCustomContentView(collapsedViews)
                .setCustomBigContentView(expandedViews)
                .setCustomHeadsUpContentView(expandedViews)
        }

        // Action 1: إيقاف التنبيهات -> launches MainActivity directly (Android 12+ trampoline compliant)
        val disableGuideIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, ROUTE_DISABLE_NOTIFICATIONS_GUIDE)
            putExtra(EXTRA_NOTIFICATION_ID, notifId)
        }
        val disablePendingIntent = PendingIntent.getActivity(
            context,
            (notifId * 31) + 11,
            disableGuideIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // Action 2: إيقاف مؤقت -> silences all drop-down alerts for 12 hours in background
        val snoozeIntent = Intent(context, NitroNotificationActionReceiver::class.java).apply {
            action = NitroNotificationActionReceiver.ACTION_SNOOZE_12H
            putExtra(EXTRA_NOTIFICATION_ID, notifId)
        }
        val snoozePendingIntent = PendingIntent.getBroadcast(
            context,
            (notifId * 31) + 17,
            snoozeIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        builder.addAction(
            android.R.drawable.ic_lock_silent_mode,
            ACTION_LABEL_DISABLE_AR,
            disablePendingIntent
        )
        builder.addAction(
            android.R.drawable.ic_menu_recent_history,
            ACTION_LABEL_SNOOZE_AR,
            snoozePendingIntent
        )
        return builder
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
        if (isNotificationsSnoozed(context)) return false
        if (hasShownBroadcastNotification(context, cleanId)) return false

        ensureChannels(context)
        if (!AndroidSystemBridge.hasPostNotificationsPermission(context)) return false

        val safeRoute = targetRoute.trim().ifEmpty { "home" }
        val notifId = 7000 + (kotlin.math.abs(cleanId.hashCode()) % 50_000)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, safeRoute)
            putExtra(EXTRA_NOTIFICATION_ID, notifId)
        }
        val reqCode = cleanId.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            context,
            reqCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_BROADCAST_ALERTS)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        applyBrandedLayoutAndActions(
            context = context,
            builder = builder,
            notifId = notifId,
            alertTitle = cleanTitle,
            alertBody = cleanBody
        )

        return runCatching {
            NotificationManagerCompat.from(context).notify(notifId, builder.build())
            markBroadcastNotificationShown(context, cleanId)
            true
        }.getOrDefault(false)
    }

    fun notifySessionAlert(
        context: Context,
        alertType: String,
        title: String,
        body: String,
        severity: String = "warning",
        soundEnabled: Boolean = true
    ): Boolean {
        val cleanTitle = title.trim()
        val cleanBody = body.trim()
        if (cleanTitle.isEmpty() || cleanBody.isEmpty()) return false
        if (isNotificationsSnoozed(context)) return false

        ensureChannels(context)
        if (!AndroidSystemBridge.hasPostNotificationsPermission(context)) return false

        val normalizedType = alertType.trim().lowercase()
        val isCritical = severity.equals("critical", ignoreCase = true) ||
            normalizedType == "quota_exhausted" ||
            normalizedType == "time_expired"

        val targetRoute = when (normalizedType) {
            "quota_exhausted", "time_expired" -> ROUTE_QUICK_LOGIN
            "quota_low" -> NitroRoutes.APP_DATA_USAGE
            "time_expiring" -> "usage_analytics"
            else -> "home"
        }
        val notifId = when (normalizedType) {
            "quota_low" -> 5201
            "quota_exhausted" -> 5202
            "time_expiring" -> 5203
            "time_expired" -> 5204
            else -> 5205
        }
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, targetRoute)
            putExtra(EXTRA_NOTIFICATION_ID, notifId)
            putExtra(EXTRA_ALERT_TYPE, normalizedType)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_USAGE_ALERTS)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(if (isCritical) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        applyBrandedLayoutAndActions(
            context = context,
            builder = builder,
            notifId = notifId,
            alertTitle = cleanTitle,
            alertBody = cleanBody
        )

        if (soundEnabled) {
            builder.setDefaults(NotificationCompat.DEFAULT_ALL)
        } else {
            builder.setSilent(true)
        }

        return runCatching {
            NotificationManagerCompat.from(context).notify(notifId, builder.build())
            true
        }.getOrDefault(false)
    }

    fun notifyUsageAlert(
        context: Context,
        alert: SmartAlertTriggered,
        soundEnabled: Boolean = true
    ) {
        if (isNotificationsSnoozed(context)) return
        ensureChannels(context)
        if (!AndroidSystemBridge.hasPostNotificationsPermission(context)) return

        val isQuotaExhausted = alert.packageName == "__nitro_quota_exhausted__"
        val isTimeExpired = alert.packageName == "__nitro_time_expired__"
        val isSessionQuota = alert.packageName == "__nitro_quota__" || isQuotaExhausted
        val isSessionTime = alert.packageName == "__nitro_time__" || isTimeExpired
        val isSessionQuotaOrTime = isSessionQuota || isSessionTime
        val isExpiration = isQuotaExhausted || isTimeExpired

        val targetRoute = when {
            isExpiration -> ROUTE_QUICK_LOGIN
            isSessionTime -> "usage_analytics"
            else -> NitroRoutes.APP_DATA_USAGE
        }
        val alertType = when (alert.packageName) {
            "__nitro_quota_exhausted__" -> "quota_exhausted"
            "__nitro_time_expired__" -> "time_expired"
            "__nitro_quota__" -> "quota_low"
            "__nitro_time__" -> "time_expiring"
            else -> "app_data_usage"
        }

        val notifId = when (alert.packageName) {
            "__nitro_quota__" -> 5201
            "__nitro_quota_exhausted__" -> 5202
            "__nitro_time__" -> 5203
            "__nitro_time_expired__" -> 5204
            else -> 5300 + (kotlin.math.abs(alert.packageName.hashCode()) % 4000)
        }
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, targetRoute)
            putExtra(EXTRA_NOTIFICATION_ID, notifId)
            putExtra(EXTRA_ALERT_TYPE, alertType)
            if (!alert.packageName.startsWith("__nitro_")) {
                putExtra(EXTRA_OPEN_APP_PACKAGE, alert.packageName)
            }
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_USAGE_ALERTS)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setCategory(if (isSessionQuotaOrTime) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_STATUS)
            .setPriority(if (isExpiration) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        applyBrandedLayoutAndActions(
            context = context,
            builder = builder,
            notifId = notifId,
            alertTitle = alert.title,
            alertBody = alert.message
        )

        if (soundEnabled) {
            builder.setDefaults(NotificationCompat.DEFAULT_ALL)
        } else {
            builder.setSilent(true)
        }

        runCatching {
            NotificationManagerCompat.from(context).notify(notifId, builder.build())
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

    fun notifyCaptivePortalSignIn(
        context: Context,
        ssid: String?,
        gatewayIp: String?
    ): Boolean {
        if (isNotificationsSnoozed(context)) return false
        ensureChannels(context)
        if (!AndroidSystemBridge.hasPostNotificationsPermission(context)) return false

        val cleanSsid = ssid?.trim()?.takeIf { it.isNotEmpty() }
        val cleanGateway = gatewayIp?.trim()?.takeIf { it.isNotEmpty() } ?: "10.0.0.1"
        val alertTitle = if (cleanSsid != null) {
            "تسجيل الدخول إلى $cleanSsid"
        } else {
            "تسجيل الدخول إلى شبكة نيترو"
        }
        val alertBody = "اضغط لفتح واجهة الكروت الذكية وإتمام الدخول ($cleanGateway)"

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_OPEN_ROUTE, ROUTE_PORTAL_LOGIN)
            putExtra(EXTRA_NOTIFICATION_ID, NOTIFICATION_ID_CAPTIVE_PORTAL)
            putExtra(EXTRA_ALERT_TYPE, "captive_portal")
            putExtra(EXTRA_CAPTIVE_GATEWAY_IP, cleanGateway)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            NOTIFICATION_ID_CAPTIVE_PORTAL,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_CAPTIVE_PORTAL)
            .setSmallIcon(android.R.drawable.stat_notify_sync_noanim)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        applyBrandedLayoutAndActions(
            context = context,
            builder = builder,
            notifId = NOTIFICATION_ID_CAPTIVE_PORTAL,
            alertTitle = alertTitle,
            alertBody = alertBody
        )

        return runCatching {
            NotificationManagerCompat.from(context).notify(
                NOTIFICATION_ID_CAPTIVE_PORTAL,
                builder.build()
            )
            true
        }.getOrDefault(false)
    }

    fun cancelCaptivePortalNotification(context: Context) {
        runCatching {
            NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID_CAPTIVE_PORTAL)
        }
    }
}
