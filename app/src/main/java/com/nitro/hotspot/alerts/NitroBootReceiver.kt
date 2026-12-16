package com.nitro.hotspot.alerts

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.nitro.hotspot.NitroApplication
import com.nitro.hotspot.utils.AndroidSystemBridge

/**
 * Restores NITRO Smart Live Notification cleanly after device reboot if:
 * 1) User enabled the feature and granted notification permission, AND
 * 2) MikroTik confirms an active session on the connected Wi-Fi network.
 *
 * Uses a one-time WorkManager task rather than directly starting an FGS from BOOT_COMPLETED
 * to stay strictly compliant with Android 14/15 background FGS restrictions.
 */
class NitroBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }
        val settings = NitroLiveNotificationPrefs.loadSettings(context)
        if (!settings.enabled || !NitroLiveNotificationPrefs.hasPersistedActiveSession(context)) {
            return
        }
        val work = OneTimeWorkRequestBuilder<NitroLiveConnectionRestoreWorker>().build()
        runCatching {
            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                NitroLiveConnectionRestoreWorker.UNIQUE_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                work
            )
        }
    }
}

class NitroLiveConnectionRestoreWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
        if (!settings.enabled || !AndroidSystemBridge.hasPostNotificationsPermission(applicationContext)) {
            return Result.success()
        }
        if (!NitroLiveNotificationPrefs.hasPersistedActiveSession(applicationContext)) {
            return Result.success()
        }
        val wifi = AndroidSystemBridge.findTargetWifiNetwork(applicationContext) ?: return Result.success()
        val container = (applicationContext as? NitroApplication)?.container ?: return Result.success()
        val polled = runCatching { container.mikrotikUsageRepository.pollRouterStatusOnce() }.getOrNull()
        if (polled != null && polled.loggedIn) {
            NitroLiveConnectionService.onHotspotTelemetrySynced(
                context = applicationContext,
                loggedIn = true,
                username = polled.username,
                remainBytes = if (polled.remainBytesProvided) polled.remainBytes else null,
                hasDataQuota = polled.hasDataQuota,
                timeLeftSeconds = if (polled.timeLeftProvided && polled.hasTimeLimit) polled.timeLeftSeconds else null,
                hasTimeLimit = polled.hasTimeLimit,
                telemetryKnown = polled.remainBytesProvided || polled.timeLeftProvided || polled.hasTelemetryPayload,
                validityRaw = polled.validityRaw.ifBlank { null }
            )
        } else if (container.mikrotikUsageRepository.wasLastPollExplicitLogout()) {
            NitroLiveNotificationPrefs.clearActiveSession(applicationContext)
        } else {
            // Wi-Fi is connected to a non-MikroTik or unreachable network right after boot;
            // avoid starting FGS until user opens app or reconnects.
            @Suppress("UNUSED_VARIABLE")
            val ignoredWifi = wifi
        }
        return Result.success()
    }

    companion object {
        const val UNIQUE_WORK_NAME = "nitro_live_connection_restore_v1"
    }
}
