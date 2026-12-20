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
        private const val KEY_LAST_EXHAUSTED_VOUCHER = "last_exhausted_voucher"
        private const val KEY_LAST_EXPIRED_VOUCHER = "last_expired_voucher"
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

        private const val PREFS_ALERT_EXTRAS = "nitro_smart_alert_extras_v1"
        private const val KEY_QUOTA_ALERT_ENABLED = "quota_alert_enabled"

        fun isQuotaAlertEnabled(context: Context): Boolean {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_ALERT_EXTRAS, Context.MODE_PRIVATE)
            return prefs.getBoolean(KEY_QUOTA_ALERT_ENABLED, true)
        }

        fun setQuotaAlertEnabled(context: Context, enabled: Boolean) {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_ALERT_EXTRAS, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(KEY_QUOTA_ALERT_ENABLED, enabled).apply()
        }

        suspend fun runEvaluationOnce(context: Context): List<SmartAlertTriggered> =
            withContext(Dispatchers.IO) {
                val app = context.applicationContext as? NitroApplication ?: return@withContext emptyList()
                val container = app.container
                if (!container.networkGuardManager.verifyAuthorizedNow()) {
                    return@withContext emptyList()
                }
                val smartAlertDao = container.database.smartAlertDao()
                val settingsEntity = smartAlertDao.getSettings() ?: SmartAlertSettingsEntity().also {
                    smartAlertDao.upsertSettings(it)
                }
                val quotaAlertEnabled = isQuotaAlertEnabled(context)
                val anyAlertEnabled = settingsEntity.enabled || quotaAlertEnabled || settingsEntity.timeAlertEnabled
                if (!anyAlertEnabled) return@withContext emptyList()

                val config = SmartAlertConfig(
                    enabled = settingsEntity.enabled,
                    thresholdMb = settingsEntity.thresholdMb,
                    windowMinutes = settingsEntity.windowMinutes,
                    sensitivity = settingsEntity.sensitivity,
                    quotaAlertEnabled = quotaAlertEnabled,
                    quotaWarningPercent = settingsEntity.quotaWarningPercent,
                    timeAlertEnabled = settingsEntity.timeAlertEnabled,
                    timeWarningMinutes = settingsEntity.timeWarningMinutes,
                    soundAlertsEnabled = settingsEntity.soundAlertsEnabled,
                    cooldownMinutes = settingsEntity.cooldownMinutes,
                    foregroundMonitorEnabled = settingsEntity.foregroundMonitorEnabled,
                    excludedPackages = AppIntelligenceMath.parsePackageCsv(settingsEntity.excludedPackagesCsv),
                    monitoredPackages = AppIntelligenceMath.parsePackageCsv(settingsEntity.monitoredPackagesCsv)
                )

                val prefs: SharedPreferences =
                    context.applicationContext.getSharedPreferences(SNAPSHOT_PREFS, Context.MODE_PRIVATE)
                val now = System.currentTimeMillis()
                val triggeredAlerts = mutableListOf<SmartAlertTriggered>()

                // 1. App consumption spike evaluation (only when app alerts enabled AND Usage Access granted)
                if (config.enabled && container.appDataUsageRepository.hasUsageAccess()) {
                    val query = container.appDataUsageRepository.loadWifiUsageByApp(AppUsagePeriod.TODAY)
                    if (query.permissionGranted) {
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

                        triggeredAlerts += SmartAlertEngine.evaluateRates(
                            candidates = candidates,
                            config = config,
                            elapsedMinutes = elapsedMinutes,
                            lastAlertTimestampByPackage = lastAlertByPkg,
                            nowMillis = now
                        )

                        val editor = prefs.edit().putLong(KEY_LAST_EVAL_AT, now)
                        for (item in query.items) {
                            editor.putLong("$KEY_BYTES_PREFIX${item.packageName}", item.totalBytes)
                        }
                        editor.apply()
                    }
                }

                // 2. Balance & Time expiration alerts (independent of Usage Access; actively polls router over Wi-Fi)
                if (config.quotaAlertEnabled || config.timeAlertEnabled) {
                    val repo = container.mikrotikUsageRepository
                    val liveStatus = runCatching {
                        repo.pollRouterStatusOnce()
                    }.getOrNull() ?: repo.liveRouterStatus.value

                    if (liveStatus != null && liveStatus.loggedIn) {
                        val voucherKey = liveStatus.username.trim().ifEmpty { "ACTIVE" }
                        // Clear stale exhaustion/expiration dedupe markers if this voucher now has fresh balance/time
                        if (liveStatus.remainBytes > 0L && prefs.getString(KEY_LAST_EXHAUSTED_VOUCHER, "") == voucherKey) {
                            prefs.edit().remove(KEY_LAST_EXHAUSTED_VOUCHER).apply()
                        }
                        if (liveStatus.timeLeftSeconds > 60L && prefs.getString(KEY_LAST_EXPIRED_VOUCHER, "") == voucherKey) {
                            prefs.edit().remove(KEY_LAST_EXPIRED_VOUCHER).apply()
                        }
                        val hasFiniteQuota = liveStatus.hasDataQuota && !liveStatus.hasUnlimitedDataExplicit
                        val totalQuotaBytes = liveStatus.remainBytes + liveStatus.totalSessionBytes
                        if (config.quotaAlertEnabled && hasFiniteQuota && totalQuotaBytes > 0L) {
                            val lastQuotaAt = prefs.getLong(KEY_LAST_QUOTA_ALERT_AT, 0L)
                            val quotaAlert = SmartAlertEngine.evaluateQuotaWarning(
                                remainBytes = liveStatus.remainBytes,
                                totalBytesUsedPlusRemain = totalQuotaBytes,
                                quotaWarningPercent = config.quotaWarningPercent,
                                lastQuotaAlertAtMillis = lastQuotaAt,
                                cooldownMinutes = config.cooldownMinutes,
                                nowMillis = now,
                                hasFiniteQuota = true,
                                consumedBytes = liveStatus.totalSessionBytes
                            )
                            if (quotaAlert != null) {
                                val isExhausted = quotaAlert.packageName == "__nitro_quota_exhausted__"
                                val alreadyNotifiedExhausted =
                                    isExhausted && prefs.getString(KEY_LAST_EXHAUSTED_VOUCHER, "") == voucherKey
                                if (!alreadyNotifiedExhausted) {
                                    triggeredAlerts += quotaAlert
                                    val ed = prefs.edit().putLong(KEY_LAST_QUOTA_ALERT_AT, now)
                                    if (isExhausted) {
                                        ed.putString(KEY_LAST_EXHAUSTED_VOUCHER, voucherKey)
                                    }
                                    ed.apply()
                                }
                            }
                        }
                        val hasFiniteTime = liveStatus.hasTimeLimit &&
                            !liveStatus.hasUnlimitedTimeExplicit &&
                            liveStatus.timeLeftRaw.isNotBlank()
                        if (config.timeAlertEnabled && hasFiniteTime) {
                            val lastTimeAt = prefs.getLong(KEY_LAST_TIME_ALERT_AT, 0L)
                            val timeAlert = SmartAlertEngine.evaluateTimeWarning(
                                timeLeftSeconds = liveStatus.timeLeftSeconds,
                                timeWarningMinutes = config.timeWarningMinutes,
                                lastTimeAlertAtMillis = lastTimeAt,
                                cooldownMinutes = config.cooldownMinutes,
                                nowMillis = now,
                                hasTimeLimit = true,
                                consumedBytes = liveStatus.totalSessionBytes
                            )
                            if (timeAlert != null) {
                                val isExpired = timeAlert.packageName == "__nitro_time_expired__"
                                val alreadyNotifiedExpired =
                                    isExpired && prefs.getString(KEY_LAST_EXPIRED_VOUCHER, "") == voucherKey
                                if (!alreadyNotifiedExpired) {
                                    triggeredAlerts += timeAlert
                                    val ed = prefs.edit().putLong(KEY_LAST_TIME_ALERT_AT, now)
                                    if (isExpired) {
                                        ed.putString(KEY_LAST_EXPIRED_VOUCHER, voucherKey)
                                    }
                                    ed.apply()
                                }
                            }
                        }
                    } else if (repo.wasLastPollExplicitLogout()) {
                        val lastSnap = repo.getLastActiveVoucherSnapshot()
                        if (lastSnap != null) {
                            val hint = repo.getLastPollExpirationHint()
                            val disconnectAlert = SmartAlertEngine.evaluateUnexpectedDisconnectExpiration(
                                voucherCode = lastSnap.voucherCode,
                                consumedBytes = lastSnap.consumedBytes,
                                remainBytes = lastSnap.remainBytes,
                                hasDataQuota = lastSnap.hasDataQuota,
                                hasTimeLimit = lastSnap.hasTimeLimit,
                                timeLeftSeconds = lastSnap.timeLeftSeconds,
                                expirationHint = hint,
                                nowMillis = now
                            )
                            if (disconnectAlert != null) {
                                val isTime = disconnectAlert.packageName == "__nitro_time_expired__"
                                val allowAlert = if (isTime) config.timeAlertEnabled else config.quotaAlertEnabled
                                val dedupeKey = if (isTime) KEY_LAST_EXPIRED_VOUCHER else KEY_LAST_EXHAUSTED_VOUCHER
                                if (allowAlert && prefs.getString(dedupeKey, "") != lastSnap.voucherCode) {
                                    triggeredAlerts += disconnectAlert
                                    prefs.edit().putString(dedupeKey, lastSnap.voucherCode).apply()
                                }
                            }
                            repo.markUnexpectedDisconnectHandled()
                        }
                    }
                }

                // Record triggered alerts & fire local Android notifications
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
                    NitroNotificationHelper.notifyUsageAlert(
                        context = context.applicationContext,
                        alert = alert,
                        soundEnabled = config.soundAlertsEnabled
                    )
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
                val deviceRole = NitroFirebaseMessagingService.getCachedDeviceRole(appContext)
                val audienceMatches = when (targetAudience) {
                    "all" -> true
                    "admin" -> deviceRole == "admin"
                    "client" -> deviceRole != "admin"
                    else -> false
                }
                if (!audienceMatches) return@withContext false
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
