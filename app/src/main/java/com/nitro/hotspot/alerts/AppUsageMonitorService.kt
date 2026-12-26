package com.nitro.hotspot.alerts

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import com.nitro.hotspot.NitroApplication
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class AppUsageMonitorService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var monitorJob: Job? = null
    private var foregroundStarted = false

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val thresholdMb = intent?.getIntExtra(EXTRA_THRESHOLD_MB, 250) ?: 250
        if (intent?.action == ACTION_STOP) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !foregroundStarted) {
                startMonitorForeground(thresholdMb)
            }
            stopMonitor()
            return START_NOT_STICKY
        }

        if (!startMonitorForeground(thresholdMb)) {
            stopSelf()
            return START_NOT_STICKY
        }
        runCatching {
            (application as? NitroApplication)?.container?.captivePortalManager?.startObserving()
        }

        if (monitorJob?.isActive != true) {
            monitorJob = serviceScope.launch {
                while (isActive) {
                    runCatching { UsageAlertWorker.runEvaluationOnce(applicationContext) }
                    delay(POLL_INTERVAL_MS)
                }
            }
        }

        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Android 15 (API 35+) enforces a 6-hour limit on FOREGROUND_SERVICE_TYPE_DATA_SYNC.
        // Hand monitoring off to WorkManager so quota/usage alerts keep working silently
        // instead of dying until the user manually reopens the app.
        runCatching {
            UsageAlertWorker.schedulePeriodic(applicationContext, enabled = true)
            UsageAlertWorker.runImmediateOnce(applicationContext)
        }
        stopMonitor()
    }

    private fun startMonitorForeground(thresholdMb: Int): Boolean {
        return runCatching {
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            } else {
                0
            }
            ServiceCompat.startForeground(
                this,
                NitroNotificationHelper.NOTIFICATION_ID_USAGE_MONITOR,
                NitroNotificationHelper.buildMonitorForegroundNotification(this, thresholdMb),
                fgType
            )
            foregroundStarted = true
            true
        }.getOrDefault(false)
    }

    private fun stopMonitor() {
        monitorJob?.cancel()
        monitorJob = null
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        }
        foregroundStarted = false
        stopSelf()
    }

    override fun onDestroy() {
        if (activeInstance === this) {
            activeInstance = null
        }
        monitorJob?.cancel()
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val ACTION_STOP = "com.nitro.hotspot.alerts.STOP_MONITOR"
        private const val EXTRA_THRESHOLD_MB = "extra_threshold_mb"
        private const val POLL_INTERVAL_MS = 180_000L

        @Volatile
        private var activeInstance: AppUsageMonitorService? = null

        fun start(context: Context, thresholdMb: Int = 250) {
            val intent = Intent(context.applicationContext, AppUsageMonitorService::class.java).apply {
                putExtra(EXTRA_THRESHOLD_MB, thresholdMb)
            }
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.applicationContext.startForegroundService(intent)
                } else {
                    context.applicationContext.startService(intent)
                }
            }
        }

        fun stop(context: Context) {
            val instance = activeInstance
            if (instance != null) {
                instance.stopMonitor()
                return
            }
            val intent = Intent(context.applicationContext, AppUsageMonitorService::class.java).apply {
                action = ACTION_STOP
            }
            runCatching { context.applicationContext.startService(intent) }
        }
    }
}
