package com.nitro.hotspot.alerts

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.nitro.hotspot.NitroApplication
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.concurrent.TimeUnit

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
        NitroLiveConnectionRestoreWorker.enqueue(context)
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
        val wifi = AndroidSystemBridge.findTargetWifiNetwork(applicationContext)
        if (wifi == null) {
            // Wi-Fi often associates 5–25s after BOOT_COMPLETED; retry cleanly instead of abandoning.
            return if (runAttemptCount < MAX_RETRY_ATTEMPTS) Result.retry() else Result.success()
        }
        val container = (applicationContext as? NitroApplication)?.container ?: return Result.success()
        val polled = runCatching { container.mikrotikUsageRepository.pollRouterStatusOnce() }.getOrNull()
        if (polled != null && polled.loggedIn) {
            val polledUsed = (polled.bytesIn + polled.bytesOut).coerceAtLeast(0L)
            NitroLiveConnectionService.onHotspotTelemetrySynced(
                context = applicationContext,
                loggedIn = true,
                username = polled.username,
                remainBytes = if (polled.remainBytesProvided) polled.remainBytes else null,
                usedBytes = if (polledUsed > 0L || polled.remainBytesProvided) polledUsed else null,
                hasDataQuota = polled.hasDataQuota,
                timeLeftSeconds = if (polled.timeLeftProvided && polled.hasTimeLimit) polled.timeLeftSeconds else null,
                hasTimeLimit = polled.hasTimeLimit,
                telemetryKnown = polled.remainBytesProvided || polled.timeLeftProvided || polled.hasTelemetryPayload,
                validityRaw = polled.validityRaw.ifBlank { null }
            )
            return Result.success()
        }
        if (container.mikrotikUsageRepository.wasLastPollExplicitLogout()) {
            NitroLiveNotificationPrefs.clearActiveSession(applicationContext)
            return Result.success()
        }
        if (runAttemptCount < MAX_RETRY_ATTEMPTS) {
            return Result.retry()
        }
        return Result.success()
    }

    companion object {
        const val UNIQUE_WORK_NAME = "nitro_live_connection_restore_v1"
        private const val MAX_RETRY_ATTEMPTS = 4

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val work = OneTimeWorkRequestBuilder<NitroLiveConnectionRestoreWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()
            runCatching {
                WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                    UNIQUE_WORK_NAME,
                    ExistingWorkPolicy.REPLACE,
                    work
                )
            }
        }
    }
}
