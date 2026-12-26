package com.nitro.hotspot.firewall

import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.data.local.NitroDatabase
import com.nitro.hotspot.data.repository.FirewallRepository
import java.io.FileInputStream
import java.nio.ByteBuffer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Real Android local VPN firewall service.
 *
 * Uses [VpnService.Builder.addAllowedApplication] so ONLY the user-blocked packages
 * enter this local TUN interface; all other apps and NITRO itself bypass the VPN
 * completely with zero speed impact. Packets read from blocked apps on the TUN
 * descriptor are immediately dropped (blackholed) without forwarding.
 */
class NitroAppFirewallVpnService : VpnService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var tunnelInterface: ParcelFileDescriptor? = null
    private var drainJob: Job? = null
    private var foregroundStarted = false

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action == ACTION_STOP_FIREWALL) {
            ensureBootstrapForegroundBeforeStop(intent != null)
            stopFirewallInternal()
            return START_NOT_STICKY
        }

        val dao = NitroDatabase.getInstance(applicationContext).blockedAppDao()
        val repo = FirewallRepository(applicationContext, dao)
        val blockedPackages = repo.getBlockedPackages()

        if (blockedPackages.isEmpty() || !repo.hasVpnPermission()) {
            ensureBootstrapForegroundBeforeStop(intent != null)
            stopFirewallInternal()
            return START_NOT_STICKY
        }

        val fgStarted = startFirewallForeground(blockedPackages.size)
        if (!fgStarted) {
            stopFirewallInternal()
            return START_NOT_STICKY
        }

        val established = establishBlackholeTunnel(blockedPackages)
        if (!established) {
            stopFirewallInternal()
            return START_NOT_STICKY
        }

        isRunning = true
        NitroNotificationHelper.cancelFirewallRevokedNotification(applicationContext)
        notifyStateChanged()
        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        stopFirewallInternal()
    }

    private fun startFirewallForeground(blockedCount: Int): Boolean {
        val notification = NitroNotificationHelper.buildFirewallForegroundNotification(
            applicationContext,
            blockedCount.coerceAtLeast(1)
        )
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NitroNotificationHelper.NOTIFICATION_ID_FIREWALL_VPN,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(
                    NitroNotificationHelper.NOTIFICATION_ID_FIREWALL_VPN,
                    notification
                )
            }
            foregroundStarted = true
            true
        }.getOrDefault(false)
    }

    private fun ensureBootstrapForegroundBeforeStop(hasIncomingIntent: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || foregroundStarted || !hasIncomingIntent) {
            return
        }
        startFirewallForeground(blockedCount = 1)
    }

    private fun establishBlackholeTunnel(blockedPackages: List<String>): Boolean {
        val builder = Builder()
            .setSession("NITRO App Firewall")
            .setMtu(1500)
            .addAddress("10.111.0.2", 32)
            .addRoute("0.0.0.0", 0)
            .addAddress("fd00:111::2", 128)
            .addRoute("::", 0)
            .setBlocking(true)

        var addedCount = 0
        for (pkg in blockedPackages) {
            if (pkg == packageName) continue
            runCatching {
                builder.addAllowedApplication(pkg)
                addedCount += 1
            }
        }

        if (addedCount == 0) {
            return false
        }

        val newInterface = runCatching { builder.establish() }.getOrNull() ?: return false

        drainJob?.cancel()
        drainJob = null
        runCatching { tunnelInterface?.close() }
        tunnelInterface = newInterface

        drainJob = serviceScope.launch {
            val buffer = ByteArray(32_768)
            runCatching {
                FileInputStream(newInterface.fileDescriptor).use { input ->
                    val byteBuffer = ByteBuffer.wrap(buffer)
                    while (isActive) {
                        val readBytes = input.read(buffer)
                        if (readBytes < 0) break
                        byteBuffer.clear()
                    }
                }
            }
        }
        return true
    }

    private fun stopFirewallInternal() {
        isRunning = false
        drainJob?.cancel()
        drainJob = null
        runCatching { tunnelInterface?.close() }
        tunnelInterface = null

        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        }
        foregroundStarted = false
        notifyStateChanged()
        stopSelf()
    }

    override fun onRevoke() {
        val hadActiveRules = isRunning
        stopFirewallInternal()
        if (hadActiveRules) {
            runCatching {
                NitroNotificationHelper.notifyFirewallRevoked(applicationContext)
            }
        }
        super.onRevoke()
    }

    override fun onDestroy() {
        if (activeInstance === this) {
            activeInstance = null
        }
        isRunning = false
        foregroundStarted = false
        drainJob?.cancel()
        runCatching { tunnelInterface?.close() }
        tunnelInterface = null
        serviceScope.cancel()
        notifyStateChanged()
        super.onDestroy()
    }

    private fun notifyStateChanged() {
        runCatching {
            val intent = Intent(ACTION_FIREWALL_STATE_CHANGED).apply {
                setPackage(packageName)
            }
            sendBroadcast(intent)
        }
    }

    companion object {
        const val ACTION_SYNC_RULES = "com.nitro.hotspot.firewall.ACTION_SYNC_RULES"
        const val ACTION_STOP_FIREWALL = "com.nitro.hotspot.firewall.ACTION_STOP_FIREWALL"
        const val ACTION_FIREWALL_STATE_CHANGED = "com.nitro.hotspot.firewall.STATE_CHANGED"

        @Volatile
        private var activeInstance: NitroAppFirewallVpnService? = null

        @Volatile
        var isRunning: Boolean = false
            private set

        fun sync(context: Context) {
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, NitroAppFirewallVpnService::class.java).apply {
                action = ACTION_SYNC_RULES
            }
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    appCtx.startForegroundService(intent)
                } else {
                    appCtx.startService(intent)
                }
            }
        }

        fun stop(context: Context) {
            val appCtx = context.applicationContext
            val instance = activeInstance
            if (instance != null) {
                instance.stopFirewallInternal()
                return
            }
            if (!isRunning) {
                isRunning = false
                runCatching {
                    appCtx.sendBroadcast(Intent(ACTION_FIREWALL_STATE_CHANGED).apply {
                        setPackage(appCtx.packageName)
                    })
                }
                return
            }
            val intent = Intent(appCtx, NitroAppFirewallVpnService::class.java).apply {
                action = ACTION_STOP_FIREWALL
            }
            val sent = runCatching { appCtx.startService(intent); true }.getOrDefault(false)
            if (!sent) {
                isRunning = false
                runCatching {
                    appCtx.sendBroadcast(Intent(ACTION_FIREWALL_STATE_CHANGED).apply {
                        setPackage(appCtx.packageName)
                    })
                }
            }
        }
    }
}
