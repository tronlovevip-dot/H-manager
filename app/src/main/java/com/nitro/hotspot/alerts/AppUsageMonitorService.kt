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

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopMonitor()
            return START_NOT_STICKY
        }

        val thresholdMb = intent?.getIntExtra(EXTRA_THRESHOLD_MB, 250) ?: 250
        val fgStarted = runCatching {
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
        }.isSuccess
        if (!fgStarted) {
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

    private fun stopMonitor() {
        monitorJob?.cancel()
        monitorJob = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    override fun onDestroy() {
        super.onDestroy()
        serviceScope.cancel()
    }

    companion object {
        private const val ACTION_STOP = "com.nitro.hotspot.alerts.STOP_MONITOR"
        private const val EXTRA_THRESHOLD_MB = "extra_threshold_mb"
        private const val POLL_INTERVAL_MS = 180_000L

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
            val intent = Intent(context.applicationContext, AppUsageMonitorService::class.java).apply {
                action = ACTION_STOP
            }
            runCatching { context.applicationContext.startService(intent) }
        }
    }
}
