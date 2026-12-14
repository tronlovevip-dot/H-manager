package com.nitro.hotspot.alerts

import android.content.Context
import android.content.SharedPreferences
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.firebase.firestore.FirebaseFirestore
import com.nitro.hotspot.NitroApplication
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.SmartAlertHistoryEntity
import com.nitro.hotspot.data.local.SmartAlertSettingsEntity
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.utils.AppIntelligenceMath
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

class UsageAlertWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        runCatching { checkAndNotifyActiveBroadcast(applicationContext) }
        runCatching { runEvaluationOnce(applicationContext) }
        Result.success()
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "nitro_smart_usage_alert_periodic"
        private const val ONE_TIME_WORK_NAME = "nitro_smart_usage_alert_once"
        private const val SNAPSHOT_PREFS = "nitro_smart_alert_prev_snapshot"
        private const val KEY_LAST_EVAL_AT = "last_eval_at"
        private const val KEY_LAST_QUOTA_ALERT_AT = "last_quota_alert_at"
        private const val KEY_LAST_TIME_ALERT_AT = "last_time_alert_at"
        private const val KEY_BYTES_PREFIX = "pkg_bytes_"

        fun schedulePeriodic(context: Context, enabled: Boolean) {
            val wm = WorkManager.getInstance(context.applicationContext)
            if (!enabled) {
                wm.cancelUniqueWork(PERIODIC_WORK_NAME)
                return
            }
            val request = PeriodicWorkRequestBuilder<UsageAlertWorker>(15, TimeUnit.MINUTES)
                .build()
            wm.enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }

        fun runImmediateOnce(context: Context) {
            val wm = WorkManager.getInstance(context.applicationContext)
            val request = OneTimeWorkRequestBuilder<UsageAlertWorker>().build()
            wm.enqueueUniqueWork(ONE_TIME_WORK_NAME, ExistingWorkPolicy.REPLACE, request)
        }

        suspend fun runEvaluationOnce(context: Context): List<SmartAlertTriggered> =
            withContext(Dispatchers.IO) {
                val app = context.applicationContext as? NitroApplication ?: return@withContext emptyList()
                val container = app.container
                val smartAlertDao = container.database.smartAlertDao()
                val settingsEntity = smartAlertDao.getSettings() ?: SmartAlertSettingsEntity().also {
                    smartAlertDao.upsertSettings(it)
                }
                if (!settingsEntity.enabled) return@withContext emptyList()

                if (!container.appDataUsageRepository.hasUsageAccess()) {
                    return@withContext emptyList()
                }

                val config = SmartAlertConfig(
                    enabled = settingsEntity.enabled,
                    thresholdMb = settingsEntity.thresholdMb,
                    windowMinutes = settingsEntity.windowMinutes,
                    sensitivity = settingsEntity.sensitivity,
                    quotaWarningPercent = settingsEntity.quotaWarningPercent,
                    timeAlertEnabled = settingsEntity.timeAlertEnabled,
                    timeWarningMinutes = settingsEntity.timeWarningMinutes,
                    soundAlertsEnabled = settingsEntity.soundAlertsEnabled,
                    cooldownMinutes = settingsEntity.cooldownMinutes,
                    foregroundMonitorEnabled = settingsEntity.foregroundMonitorEnabled,
                    excludedPackages = AppIntelligenceMath.parsePackageCsv(settingsEntity.excludedPackagesCsv),
                    monitoredPackages = AppIntelligenceMath.parsePackageCsv(settingsEntity.monitoredPackagesCsv)
                )

                val query = container.appDataUsageRepository.loadWifiUsageByApp(AppUsagePeriod.TODAY)
                if (!query.permissionGranted) return@withContext emptyList()

                val prefs: SharedPreferences =
                    context.applicationContext.getSharedPreferences(SNAPSHOT_PREFS, Context.MODE_PRIVATE)
                val now = System.currentTimeMillis()
                val lastEvalAt = prefs.getLong(KEY_LAST_EVAL_AT, 0L)
                val elapsedMinutes = if (lastEvalAt > 0L) {
                    ((now - lastEvalAt).toDouble() / 60_000.0).coerceIn(0.5, 180.0)
                } else {
                    settingsEntity.windowMinutes.toDouble()
                }

                val candidates = query.items.map { item ->
                    val prev = prefs.getLong("$KEY_BYTES_PREFIX${item.packageName}", item.totalBytes)
                    SmartAlertEvaluationCandidate(
                        packageName = item.packageName,
                        appName = item.appName,
                        currentBytes = item.totalBytes,
                        previousBytes = prev
                    )
                }

                val lastAlertByPkg = mutableMapOf<String, Long>()
                for (item in query.items) {
                    val last = smartAlertDao.getLatestAlertForPackage(item.packageName)
                    if (last != null) {
                        lastAlertByPkg[item.packageName] = last.createdAtMillis
                    }
                }

                val triggeredAlerts = SmartAlertEngine.evaluateRates(
                    candidates = candidates,
                    config = config,
                    elapsedMinutes = elapsedMinutes,
                    lastAlertTimestampByPackage = lastAlertByPkg,
                    nowMillis = now
                ).toMutableList()

                val liveStatus = container.mikrotikUsageRepository.liveRouterStatus.value
                if (liveStatus != null && liveStatus.loggedIn) {
                    if (liveStatus.remainBytes > 0L) {
                        val lastQuotaAt = prefs.getLong(KEY_LAST_QUOTA_ALERT_AT, 0L)
                        val quotaAlert = SmartAlertEngine.evaluateQuotaWarning(
                            remainBytes = liveStatus.remainBytes,
                            totalBytesUsedPlusRemain = liveStatus.remainBytes + liveStatus.totalSessionBytes,
                            quotaWarningPercent = config.quotaWarningPercent,
                            lastQuotaAlertAtMillis = lastQuotaAt,
                            cooldownMinutes = config.cooldownMinutes,
                            nowMillis = now
                        )
                        if (quotaAlert != null) {
                            triggeredAlerts += quotaAlert
                            prefs.edit().putLong(KEY_LAST_QUOTA_ALERT_AT, now).apply()
                        }
                    }
                    if (config.timeAlertEnabled && liveStatus.timeLeftSeconds > 0L) {
                        val lastTimeAt = prefs.getLong(KEY_LAST_TIME_ALERT_AT, 0L)
                        val timeAlert = SmartAlertEngine.evaluateTimeWarning(
                            timeLeftSeconds = liveStatus.timeLeftSeconds,
                            timeWarningMinutes = config.timeWarningMinutes,
                            lastTimeAlertAtMillis = lastTimeAt,
                            cooldownMinutes = config.cooldownMinutes,
                            nowMillis = now
                        )
                        if (timeAlert != null) {
                            triggeredAlerts += timeAlert
                            prefs.edit().putLong(KEY_LAST_TIME_ALERT_AT, now).apply()
                        }
                    }
                }

                // Persist new baseline snapshot
                val editor = prefs.edit().putLong(KEY_LAST_EVAL_AT, now)
                for (item in query.items) {
                    editor.putLong("$KEY_BYTES_PREFIX${item.packageName}", item.totalBytes)
                }
                editor.apply()

                // Record triggered alerts & fire local notifications
                for (alert in triggeredAlerts) {
                    smartAlertDao.insertAlert(
                        SmartAlertHistoryEntity(
                            packageName = alert.packageName,
                            appName = alert.appName,
                            severity = alert.severity.name,
                            title = alert.title,
                            message = alert.message,
                            deltaMb = alert.deltaMb,
                            rateMbPerMin = alert.rateMbPerMin,
                            createdAtMillis = alert.createdAtMillis
                        )
                    )
                    NitroNotificationHelper.notifyUsageAlert(context.applicationContext, alert)
                }

                // Snapshot active hotspot session if logged in
                runCatching {
                    container.usageSessionRepository.captureActiveSessionSnapshots()
                }

                triggeredAlerts
            }

        suspend fun checkAndNotifyActiveBroadcast(context: Context): Boolean =
            withContext(Dispatchers.IO) {
                val appContext = context.applicationContext
                if (!com.nitro.hotspot.utils.AndroidSystemBridge.hasPostNotificationsPermission(appContext)) {
                    return@withContext false
                }
                val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
                val db = if (dbId.isNotEmpty() && dbId != "(default)") {
                    FirebaseFirestore.getInstance(dbId)
                } else {
                    FirebaseFirestore.getInstance()
                }
                val snap = db.collection("config").document("active_broadcast").get().await()
                if (!snap.exists()) return@withContext false
                val isActive = snap.getBoolean("isActive") ?: false
                if (!isActive) return@withContext false

                val broadcastId = snap.getString("id")?.trim().orEmpty()
                val title = snap.getString("title")?.trim().orEmpty()
                val body = snap.getString("body")?.trim().orEmpty()
                val targetRoute = snap.getString("targetRoute")?.trim().orEmpty().ifEmpty { "home" }
                val targetAudience = snap.getString("targetAudience")?.trim().orEmpty()
                val expiresAtMillis = snap.getLong("expiresAtMillis") ?: 0L
                val now = System.currentTimeMillis()

                if (broadcastId.isEmpty() || title.isEmpty() || body.isEmpty()) return@withContext false
                if (targetAudience != "all" && targetAudience != "client") return@withContext false
                if (expiresAtMillis > 0L && expiresAtMillis <= now) return@withContext false

                NitroNotificationHelper.notifyBroadcastAlert(
                    context = appContext,
                    broadcastId = broadcastId,
                    title = title,
                    body = body,
                    targetRoute = targetRoute
                )
            }
    }
}
