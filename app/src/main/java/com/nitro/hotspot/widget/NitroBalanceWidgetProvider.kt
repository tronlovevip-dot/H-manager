package com.nitro.hotspot.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews
import com.nitro.hotspot.MainActivity
import com.nitro.hotspot.R
import com.nitro.hotspot.alerts.NitroLiveNotificationMath
import com.nitro.hotspot.alerts.NitroLiveNotificationPrefs
import com.nitro.hotspot.alerts.NitroNotificationHelper

/**
 * Compact Home-Screen Balance Widget for NITRO 5G Net.
 * Reads directly from NitroLiveNotificationPrefs persisted snapshot with zero extra background polling.
 */
class NitroBalanceWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        const val ALERT_TYPE_BACKUP_SWITCH = "backup_switch"

        fun requestRefreshAll(context: Context) {
            runCatching {
                val appContext = context.applicationContext
                val manager = AppWidgetManager.getInstance(appContext)
                val ids = manager.getAppWidgetIds(
                    ComponentName(appContext, NitroBalanceWidgetProvider::class.java)
                )
                if (ids.isEmpty()) return
                for (id in ids) {
                    updateWidget(appContext, manager, id)
                }
            }
        }

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int
        ) {
            val snapshot = NitroLiveNotificationPrefs.loadPersistedSessionSnapshot(context)
            val views = RemoteViews(context.packageName, R.layout.widget_nitro_balance)

            if (snapshot != null && snapshot.hotspotLoggedIn) {
                val balanceText = NitroLiveNotificationMath.formatRemainBytesLabel(
                    remainBytes = snapshot.remainBytes,
                    hasDataQuota = snapshot.hasDataQuota
                )
                val timeText = NitroLiveNotificationMath.formatSessionTimeLeftLabel(
                    timeLeftSeconds = snapshot.timeLeftSeconds,
                    hasTimeLimit = snapshot.hasTimeLimit,
                    telemetryKnown = snapshot.telemetryKnown
                )
                val maskedVoucher = NitroLiveNotificationMath.maskVoucherForNotification(
                    snapshot.voucherCode
                )
                views.setTextViewText(R.id.nitro_widget_status, "متصل")
                views.setTextColor(R.id.nitro_widget_status, Color.parseColor("#2FE3A7"))
                views.setTextViewText(R.id.nitro_widget_balance, balanceText)
                views.setTextViewText(R.id.nitro_widget_time, timeText)
                views.setTextViewText(
                    R.id.nitro_widget_voucher,
                    if (maskedVoucher.isNotEmpty()) "كرت \u200E$maskedVoucher\u200E" else "جلسة نيترو نشطة"
                )
            } else {
                views.setTextViewText(R.id.nitro_widget_status, "غير متصل")
                views.setTextColor(R.id.nitro_widget_status, Color.parseColor("#9AA3B5"))
                views.setTextViewText(R.id.nitro_widget_balance, "—")
                views.setTextViewText(R.id.nitro_widget_time, "—")
                views.setTextViewText(R.id.nitro_widget_voucher, "اضغط لتسجيل الدخول بكرتك")
            }

            // Root tap opens MainActivity home
            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(NitroNotificationHelper.EXTRA_OPEN_ROUTE, "home")
            }
            val openPending = PendingIntent.getActivity(
                context,
                40100 + appWidgetId,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.nitro_widget_root, openPending)

            // 1-tap backup voucher switch button opens Backup Vouchers Tray directly
            val switchIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(NitroNotificationHelper.EXTRA_OPEN_ROUTE, "home")
                putExtra(NitroNotificationHelper.EXTRA_ALERT_TYPE, ALERT_TYPE_BACKUP_SWITCH)
            }
            val switchPending = PendingIntent.getActivity(
                context,
                40500 + appWidgetId,
                switchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.nitro_widget_switch_btn, switchPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
