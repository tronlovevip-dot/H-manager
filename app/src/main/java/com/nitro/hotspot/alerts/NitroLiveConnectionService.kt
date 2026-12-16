package com.nitro.hotspot.alerts

import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.nitro.hotspot.NitroApplication
import com.nitro.hotspot.data.model.MikrotikApiStatus
import com.nitro.hotspot.utils.AndroidSystemBridge
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.random.Random
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * NITRO Smart Live Notification Foreground Service.
 *
 * Maintains a persistent, silent, Android 13/14/15-compliant notification displaying
 * real-time hotspot connection health, Wi-Fi-bound gateway Ping (10.0.0.1), remaining data,
 * remaining session time, and card validity.
 *
 * Designed for commercial hotspots with 150+ concurrent clients:
 * - Deterministic per-device stagger + random jitter around the 10-second Ping interval.
 * - Single-flight probes with <= 1000ms hard timeout and exponential backoff on failures.
 * - Automatic screen-off power throttling (30s) and immediate pause when Wi-Fi disconnects.
 * - Reuses `MikrotikUsageRepository` as single source of truth (zero duplicate polling).
 */
class NitroLiveConnectionService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var pinger: NitroGatewayPinger
    private lateinit var connectivityManager: ConnectivityManager
    private lateinit var powerManager: PowerManager

    private var pingLoopJob: Job? = null
    private var routerObserveJob: Job? = null
    private var wifiCallbackRegistered = false
    private var screenReceiverRegistered = false
    private var foregroundStarted = false

    @Volatile
    private var activeWifiNetwork: Network? = null

    @Volatile
    private var lastNotificationRenderedAtMillis: Long = 0L

    private val refreshRequested = AtomicBoolean(false)

    private val wifiCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val caps = runCatching { connectivityManager.getNetworkCapabilities(network) }.getOrNull()
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) return
            activeWifiNetwork = network
            onWifiConnectivityChanged(connected = true)
        }

        override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
            if (!networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return
            if (networkCapabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return
            activeWifiNetwork = network
            if (!currentSnapshot.value.wifiConnected) {
                onWifiConnectivityChanged(connected = true)
            }
        }

        override fun onLost(network: Network) {
            if (activeWifiNetwork != null && activeWifiNetwork?.networkHandle != network.networkHandle) {
                return
            }
            val fallback = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, null)
            if (fallback != null && fallback.networkHandle != network.networkHandle) {
                activeWifiNetwork = fallback
                return
            }
            activeWifiNetwork = null
            onWifiConnectivityChanged(connected = false)
        }
    }

    private val screenStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_ON) {
                triggerImmediateRefresh()
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        pinger = NitroGatewayPinger(applicationContext)
        connectivityManager =
            applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        powerManager =
            applicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager

        registerWifiObserver()
        registerScreenObserver()
        observeMikrotikRepository()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action.orEmpty()
        if (action == ACTION_STOP) {
            stopMonitoringAndDismiss(clearSession = intent?.getBooleanExtra(EXTRA_CLEAR_SESSION, false) == true)
            return START_NOT_STICKY
        }

        val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
        val hasPerm = AndroidSystemBridge.hasPostNotificationsPermission(applicationContext)
        if (!settings.enabled || !hasPerm) {
            stopMonitoringAndDismiss(clearSession = false)
            return START_NOT_STICKY
        }

        // Hydrate snapshot from memory or persisted active session if restarted by OS
        if (!currentSnapshot.value.hotspotLoggedIn) {
            val persisted = NitroLiveNotificationPrefs.loadPersistedSessionSnapshot(applicationContext)
            if (persisted != null) {
                val wifi = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork)
                activeWifiNetwork = wifi
                _currentSnapshot.value = persisted.copy(wifiConnected = wifi != null)
            } else {
                stopMonitoringAndDismiss(clearSession = false)
                return START_NOT_STICKY
            }
        } else {
            val wifi = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork)
            activeWifiNetwork = wifi
            if (currentSnapshot.value.wifiConnected != (wifi != null)) {
                _currentSnapshot.value = currentSnapshot.value.copy(
                    wifiConnected = wifi != null,
                    lastUpdatedAtMillis = System.currentTimeMillis()
                )
            }
        }

        if (!ensureForegroundNotification(settings)) {
            stopSelf()
            return START_NOT_STICKY
        }

        _serviceRunning.value = true
        broadcastRuntimeState(applicationContext)

        if (action == ACTION_REFRESH_NOW) {
            triggerImmediateRefresh()
        } else if (action == ACTION_SETTINGS_UPDATED) {
            renderAndPostNotification(settings, force = true)
            restartPingLoopIfNeeded()
        } else {
            renderAndPostNotification(settings, force = true)
            startPingLoopIfNeeded()
        }

        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Android 15 (API 35+) safety callback: cleanly wind down without throwing
        stopMonitoringAndDismiss(clearSession = false)
    }

    private fun ensureForegroundNotification(settings: SmartLiveNotificationSettings): Boolean {
        val snap = currentSnapshot.value
        val health = computeHealth(settings, snap)
        val notification = NitroNotificationHelper.buildSmartLiveConnectionNotification(
            context = applicationContext,
            settings = settings,
            snapshot = snap,
            health = health
        )
        return runCatching {
            val fgType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            } else {
                0
            }
            ServiceCompat.startForeground(
                this,
                NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION,
                notification,
                fgType
            )
            foregroundStarted = true
            lastNotificationRenderedAtMillis = System.currentTimeMillis()
            true
        }.getOrDefault(false)
    }

    private fun registerWifiObserver() {
        if (wifiCallbackRegistered) return
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()
        runCatching {
            connectivityManager.registerNetworkCallback(request, wifiCallback)
            wifiCallbackRegistered = true
        }
    }

    private fun registerScreenObserver() {
        if (screenReceiverRegistered) return
        val filter = IntentFilter(Intent.ACTION_SCREEN_ON)
        runCatching {
            ContextCompat.registerReceiver(
                this,
                screenStateReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            screenReceiverRegistered = true
        }
    }

    private fun applyPolledStatusToSnapshot(status: MikrotikApiStatus): Boolean {
        val prev = currentSnapshot.value
        val cleanUser = NitroLiveNotificationMath.sanitizeVoucherCode(status.username)
        val sameVoucher = cleanUser.isEmpty() || prev.voucherCode.isEmpty() || cleanUser == prev.voucherCode

        val finalVoucher = if (sameVoucher) {
            cleanUser.ifBlank { prev.voucherCode }
        } else {
            cleanUser
        }

        val resolvedRemain = when {
            status.remainBytesProvided -> status.remainBytes.coerceAtLeast(0L)
            sameVoucher -> prev.remainBytes
            else -> null
        }
        val resolvedHasQuota = when {
            status.hasUnlimitedDataExplicit -> false
            status.remainBytesProvided -> status.hasDataQuota ||
                status.remainBytes > 0L ||
                (sameVoucher && prev.hasDataQuota)
            sameVoucher -> prev.hasDataQuota
            else -> false
        }
        val resolvedTimeLeft: Long? = when {
            status.timeLeftProvided && status.hasTimeLimit -> status.timeLeftSeconds.coerceAtLeast(0L)
            status.timeLeftProvided && !status.hasTimeLimit -> null
            sameVoucher -> prev.timeLeftSeconds
            else -> null
        }
        val resolvedHasTime = when {
            status.timeLeftProvided -> status.hasTimeLimit
            sameVoucher -> prev.hasTimeLimit
            else -> false
        }
        val resolvedTelemetryKnown = status.remainBytesProvided ||
            status.timeLeftProvided ||
            status.hasTelemetryPayload ||
            (sameVoucher && prev.telemetryKnown)

        val cleanIncomingValidity = status.validityRaw.trim().takeIf {
            it.isNotEmpty() && it !in setOf("غير محددة", "غير متوفر", "--")
        }
        val resolvedValidity = cleanIncomingValidity ?: if (sameVoucher) prev.validityRaw else null
        val resolvedExpires = if (sameVoucher) prev.expiresAtMillis else null

        val wifiNow = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork) != null
        val now = System.currentTimeMillis()
        val updated = prev.copy(
            wifiConnected = wifiNow,
            hotspotLoggedIn = true,
            voucherCode = finalVoucher,
            remainBytes = resolvedRemain,
            hasDataQuota = resolvedHasQuota,
            timeLeftSeconds = resolvedTimeLeft,
            hasTimeLimit = resolvedHasTime,
            telemetryKnown = resolvedTelemetryKnown,
            validityRaw = resolvedValidity,
            expiresAtMillis = resolvedExpires,
            lastTelemetrySyncAtMillis = if (resolvedTelemetryKnown) now else prev.lastTelemetrySyncAtMillis,
            lastUpdatedAtMillis = now
        )
        _currentSnapshot.value = updated
        NitroLiveNotificationPrefs.persistActiveSession(
            context = applicationContext,
            voucherCode = updated.voucherCode,
            remainBytes = updated.remainBytes,
            hasDataQuota = updated.hasDataQuota,
            timeLeftSeconds = updated.timeLeftSeconds,
            hasTimeLimit = updated.hasTimeLimit,
            telemetryKnown = updated.telemetryKnown,
            validityRaw = updated.validityRaw,
            expiresAtMillis = updated.expiresAtMillis
        )
        return prev.voucherCode != updated.voucherCode ||
            prev.remainBytes != updated.remainBytes ||
            prev.hasDataQuota != updated.hasDataQuota ||
            prev.hasTimeLimit != updated.hasTimeLimit ||
            prev.timeLeftSeconds != updated.timeLeftSeconds ||
            prev.telemetryKnown != updated.telemetryKnown ||
            prev.validityRaw != updated.validityRaw ||
            prev.wifiConnected != updated.wifiConnected
    }

    private fun observeMikrotikRepository() {
        val container = (application as? NitroApplication)?.container ?: return
        routerObserveJob?.cancel()
        routerObserveJob = serviceScope.launch {
            var isInitialEmission = true
            container.mikrotikUsageRepository.liveRouterStatus.collect { status ->
                val firstEmission = isInitialEmission
                isInitialEmission = false
                if (status == null) {
                    // Ignore the initial null StateFlow value right after login/boot before first telemetry sync
                    if (firstEmission && NitroLiveNotificationPrefs.hasPersistedActiveSession(applicationContext)) {
                        return@collect
                    }
                    if (container.mikrotikUsageRepository.wasLastPollExplicitLogout() ||
                        !NitroLiveNotificationPrefs.hasPersistedActiveSession(applicationContext)
                    ) {
                        stopMonitoringAndDismiss(clearSession = true)
                    }
                    return@collect
                }
                if (!status.loggedIn) {
                    stopMonitoringAndDismiss(clearSession = true)
                    return@collect
                }

                val changed = applyPolledStatusToSnapshot(status)
                val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
                renderAndPostNotification(settings, force = changed)
                broadcastRuntimeState(applicationContext)
            }
        }
    }

    private fun onWifiConnectivityChanged(connected: Boolean) {
        val now = System.currentTimeMillis()
        val prev = currentSnapshot.value
        val next = if (!connected) {
            prev.copy(
                wifiConnected = false,
                pingMs = null,
                isChecking = false,
                lastUpdatedAtMillis = now
            )
        } else {
            prev.copy(
                wifiConnected = true,
                consecutivePingFailures = 0,
                isChecking = true,
                lastUpdatedAtMillis = now
            )
        }
        _currentSnapshot.value = next
        val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
        renderAndPostNotification(settings, force = true)
        broadcastRuntimeState(applicationContext)
        if (connected) {
            triggerImmediateRefresh()
        }
    }

    private fun restartPingLoopIfNeeded() {
        pingLoopJob?.cancel()
        pingLoopJob = null
        startPingLoopIfNeeded()
    }

    private fun triggerImmediateRefresh() {
        refreshRequested.set(true)
        pingLoopJob?.cancel()
        pingLoopJob = null
        startPingLoopIfNeeded(skipInitialStagger = true)
    }

    private fun startPingLoopIfNeeded(skipInitialStagger: Boolean = false) {
        if (pingLoopJob?.isActive == true) return
        pingLoopJob = serviceScope.launch {
            if (!skipInitialStagger) {
                val deviceSeed = runCatching {
                    AndroidSystemBridge.getStableDeviceHash(applicationContext)
                }.getOrDefault(packageName)
                val staggerMs = NitroLiveNotificationMath.computeInitialStaggerDelayMs(deviceSeed)
                delay(staggerMs)
            }

            var lastBackgroundRouterSyncAt = currentSnapshot.value.lastTelemetrySyncAtMillis

            while (isActive) {
                val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
                val hasPerm = AndroidSystemBridge.hasPostNotificationsPermission(applicationContext)
                if (!settings.enabled || !hasPerm || !currentSnapshot.value.hotspotLoggedIn) {
                    stopMonitoringAndDismiss(clearSession = !currentSnapshot.value.hotspotLoggedIn)
                    break
                }

                val wifiNet = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork)
                activeWifiNetwork = wifiNet

                if (wifiNet == null) {
                    if (currentSnapshot.value.wifiConnected) {
                        _currentSnapshot.value = currentSnapshot.value.copy(
                            wifiConnected = false,
                            pingMs = null,
                            isChecking = false,
                            lastUpdatedAtMillis = System.currentTimeMillis()
                        )
                        renderAndPostNotification(settings, force = true)
                        broadcastRuntimeState(applicationContext)
                    }
                    delay(12_000L)
                    continue
                }

                val now = System.currentTimeMillis()

                // 1) Measure gateway Ping over Wi-Fi if enabled
                if (settings.pingEnabled) {
                    val result = pinger.measureOnce(
                        gatewayHost = settings.gatewayHost,
                        preferredWifiNetwork = wifiNet,
                        timeoutMs = NitroLiveNotificationMath.PING_TIMEOUT_MS
                    )
                    if (!result.skippedInFlight) {
                        val prev = currentSnapshot.value
                        val nextFailures = if (result.reachable) 0 else (prev.consecutivePingFailures + 1).coerceAtMost(99)
                        val updatedTimeLeft = interpolateTimeLeft(prev, now)
                        _currentSnapshot.value = prev.copy(
                            wifiConnected = result.wifiConnected,
                            pingMs = if (result.reachable) result.latencyMs else null,
                            consecutivePingFailures = nextFailures,
                            isChecking = false,
                            timeLeftSeconds = updatedTimeLeft,
                            lastPingAtMillis = result.measuredAtMillis,
                            lastUpdatedAtMillis = now
                        )
                    }
                } else {
                    val prev = currentSnapshot.value
                    _currentSnapshot.value = prev.copy(
                        wifiConnected = true,
                        pingMs = null,
                        consecutivePingFailures = 0,
                        isChecking = false,
                        timeLeftSeconds = interpolateTimeLeft(prev, now),
                        lastUpdatedAtMillis = now
                    )
                }

                // 2) Lightweight background MikroTik session refresh when telemetry is still incomplete,
                // manual/login refresh was requested, or Web hasn't synced in >= 60s.
                val container = (application as? NitroApplication)?.container
                val snapNow = currentSnapshot.value
                val needsMissingTelemetryRetry = !snapNow.telemetryKnown &&
                    (now - lastBackgroundRouterSyncAt) >= MISSING_TELEMETRY_RETRY_INTERVAL_MS
                val shouldRefreshRouter = container != null && (
                    refreshRequested.getAndSet(false) ||
                        needsMissingTelemetryRetry ||
                        (now - lastBackgroundRouterSyncAt) >= BACKGROUND_ROUTER_SYNC_INTERVAL_MS
                    )
                if (shouldRefreshRouter && container != null) {
                    lastBackgroundRouterSyncAt = now
                    val polled = runCatching { container.mikrotikUsageRepository.pollRouterStatusOnce() }.getOrNull()
                    if (polled == null && container.mikrotikUsageRepository.wasLastPollExplicitLogout()) {
                        stopMonitoringAndDismiss(clearSession = true)
                        break
                    }
                    if (polled != null) {
                        if (!polled.loggedIn) {
                            stopMonitoringAndDismiss(clearSession = true)
                            break
                        }
                        applyPolledStatusToSnapshot(polled)
                    }
                }

                renderAndPostNotification(settings, force = true)
                broadcastRuntimeState(applicationContext)

                val screenOn = runCatching { powerManager.isInteractive }.getOrDefault(true)
                val powerSave = runCatching { powerManager.isPowerSaveMode }.getOrDefault(false)
                val jitterUnit = (Random.nextDouble() * 2.0) - 1.0
                val nextDelay = NitroLiveNotificationMath.computeNextPingDelayMs(
                    consecutiveFailures = currentSnapshot.value.consecutivePingFailures,
                    screenInteractive = screenOn,
                    powerSaveMode = powerSave,
                    jitterUnit = jitterUnit
                )
                delay(nextDelay)
            }
        }
    }

    private fun interpolateTimeLeft(prev: LiveTelemetrySnapshot, nowMillis: Long): Long? {
        if (!prev.hasTimeLimit || prev.timeLeftSeconds == null) return prev.timeLeftSeconds
        val reference = prev.lastUpdatedAtMillis.takeIf { it > 0L } ?: return prev.timeLeftSeconds
        val elapsedSec = ((nowMillis - reference) / 1000L).coerceIn(0L, 120L)
        return (prev.timeLeftSeconds - elapsedSec).coerceAtLeast(0L)
    }

    private fun computeHealth(
        settings: SmartLiveNotificationSettings,
        snap: LiveTelemetrySnapshot
    ): LiveConnectionHealth {
        return NitroLiveNotificationMath.evaluateConnectionHealth(
            wifiConnected = snap.wifiConnected,
            hotspotLoggedIn = snap.hotspotLoggedIn,
            pingEnabled = settings.pingEnabled,
            pingMs = snap.pingMs,
            consecutivePingFailures = snap.consecutivePingFailures,
            isChecking = snap.isChecking
        )
    }

    private fun renderAndPostNotification(
        settings: SmartLiveNotificationSettings,
        force: Boolean
    ) {
        if (!foregroundStarted) return
        if (!AndroidSystemBridge.hasPostNotificationsPermission(applicationContext)) return
        val now = System.currentTimeMillis()
        if (!force && (now - lastNotificationRenderedAtMillis) < MIN_RENDER_DEBOUNCE_MS) return

        val snap = currentSnapshot.value
        val health = computeHealth(settings, snap)
        val notification = NitroNotificationHelper.buildSmartLiveConnectionNotification(
            context = applicationContext,
            settings = settings,
            snapshot = snap,
            health = health
        )
        runCatching {
            NotificationManagerCompat.from(applicationContext).notify(
                NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION,
                notification
            )
            lastNotificationRenderedAtMillis = now
        }
    }

    private fun stopMonitoringAndDismiss(clearSession: Boolean) {
        pingLoopJob?.cancel()
        pingLoopJob = null
        _serviceRunning.value = false
        if (clearSession) {
            NitroLiveNotificationPrefs.clearActiveSession(applicationContext)
            _currentSnapshot.value = LiveTelemetrySnapshot(
                wifiConnected = AndroidSystemBridge.findTargetWifiNetwork(applicationContext) != null,
                hotspotLoggedIn = false,
                lastUpdatedAtMillis = System.currentTimeMillis()
            )
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        }
        runCatching {
            NotificationManagerCompat.from(applicationContext)
                .cancel(NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION)
        }
        foregroundStarted = false
        broadcastRuntimeState(applicationContext)
        stopSelf()
    }

    override fun onDestroy() {
        pingLoopJob?.cancel()
        routerObserveJob?.cancel()
        _serviceRunning.value = false
        if (wifiCallbackRegistered) {
            runCatching { connectivityManager.unregisterNetworkCallback(wifiCallback) }
            wifiCallbackRegistered = false
        }
        if (screenReceiverRegistered) {
            runCatching { unregisterReceiver(screenStateReceiver) }
            screenReceiverRegistered = false
        }
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START_OR_UPDATE = "com.nitro.hotspot.alerts.LIVE_CONN_START_OR_UPDATE"
        const val ACTION_STOP = "com.nitro.hotspot.alerts.LIVE_CONN_STOP"
        const val ACTION_REFRESH_NOW = "com.nitro.hotspot.alerts.LIVE_CONN_REFRESH_NOW"
        const val ACTION_SETTINGS_UPDATED = "com.nitro.hotspot.alerts.LIVE_CONN_SETTINGS_UPDATED"
        const val ACTION_STATE_CHANGED = "com.nitro.hotspot.alerts.LIVE_CONN_STATE_CHANGED"
        const val EXTRA_CLEAR_SESSION = "extra_clear_session"

        private const val BACKGROUND_ROUTER_SYNC_INTERVAL_MS = 60_000L
        private const val MISSING_TELEMETRY_RETRY_INTERVAL_MS = 8_000L
        private const val MIN_RENDER_DEBOUNCE_MS = 1_500L
        private const val REPOST_COOLDOWN_MS = 1_500L

        @Volatile
        private var lastRepostAtMillis: Long = 0L

        private val _serviceRunning = MutableStateFlow(false)
        val serviceRunning: StateFlow<Boolean> = _serviceRunning.asStateFlow()

        private val _currentSnapshot = MutableStateFlow(LiveTelemetrySnapshot())
        val currentSnapshot: StateFlow<LiveTelemetrySnapshot> = _currentSnapshot.asStateFlow()

        fun onHotspotTelemetrySynced(
            context: Context,
            loggedIn: Boolean,
            username: String,
            remainBytes: Long?,
            hasDataQuota: Boolean,
            timeLeftSeconds: Long?,
            hasTimeLimit: Boolean,
            telemetryKnown: Boolean = remainBytes != null || hasDataQuota || timeLeftSeconds != null || hasTimeLimit,
            validityRaw: String? = null,
            expiresAtMillis: Long? = null
        ) {
            val appCtx = context.applicationContext
            if (!loggedIn) {
                stop(appCtx, clearSession = true)
                return
            }

            val wifiConnected = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null
            val prev = _currentSnapshot.value
            val now = System.currentTimeMillis()
            val incomingVoucher = NitroLiveNotificationMath.sanitizeVoucherCode(username)
            val voucherChanged = incomingVoucher.isNotEmpty() && prev.voucherCode.isNotEmpty() && incomingVoucher != prev.voucherCode
            val cleanVoucher = if (voucherChanged) incomingVoucher else incomingVoucher.ifBlank { prev.voucherCode }
            val sameVoucher = !voucherChanged

            val resolvedRemain: Long? = when {
                remainBytes != null -> remainBytes.coerceAtLeast(0L)
                sameVoucher -> prev.remainBytes
                else -> null
            }
            val resolvedHasQuota = when {
                telemetryKnown && !hasDataQuota && (remainBytes == null || remainBytes == 0L) -> false
                remainBytes != null -> hasDataQuota || remainBytes > 0L || (sameVoucher && prev.hasDataQuota)
                sameVoucher -> prev.hasDataQuota
                else -> false
            }
            val resolvedTimeLeft: Long? = when {
                hasTimeLimit && timeLeftSeconds != null -> timeLeftSeconds.coerceAtLeast(0L)
                telemetryKnown && !hasTimeLimit -> null
                sameVoucher -> prev.timeLeftSeconds
                else -> null
            }
            val resolvedHasTime = when {
                hasTimeLimit -> true
                telemetryKnown -> false
                sameVoucher -> prev.hasTimeLimit
                else -> false
            }
            val resolvedTelemetryKnown = telemetryKnown ||
                resolvedRemain != null ||
                resolvedTimeLeft != null ||
                resolvedHasTime ||
                resolvedHasQuota ||
                (sameVoucher && prev.telemetryKnown)

            val cleanValidity = validityRaw?.trim()?.takeIf {
                it.isNotEmpty() && it !in setOf("غير محددة", "غير متوفر", "--")
            }
            val resolvedValidity = cleanValidity ?: if (sameVoucher) prev.validityRaw else null
            val resolvedExpires = expiresAtMillis?.takeIf { it > 0L } ?: if (sameVoucher) prev.expiresAtMillis else null

            val updated = prev.copy(
                wifiConnected = wifiConnected,
                hotspotLoggedIn = true,
                voucherCode = cleanVoucher,
                remainBytes = resolvedRemain,
                hasDataQuota = resolvedHasQuota,
                timeLeftSeconds = resolvedTimeLeft,
                hasTimeLimit = resolvedHasTime,
                telemetryKnown = resolvedTelemetryKnown,
                validityRaw = resolvedValidity,
                expiresAtMillis = resolvedExpires,
                isChecking = prev.lastPingAtMillis == null && wifiConnected,
                lastTelemetrySyncAtMillis = if (resolvedTelemetryKnown) now else 0L,
                lastUpdatedAtMillis = now
            )
            _currentSnapshot.value = updated

            NitroLiveNotificationPrefs.persistActiveSession(
                context = appCtx,
                voucherCode = updated.voucherCode,
                remainBytes = updated.remainBytes,
                hasDataQuota = updated.hasDataQuota,
                timeLeftSeconds = updated.timeLeftSeconds,
                hasTimeLimit = updated.hasTimeLimit,
                telemetryKnown = updated.telemetryKnown,
                validityRaw = updated.validityRaw,
                expiresAtMillis = updated.expiresAtMillis
            )

            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (settings.enabled && AndroidSystemBridge.hasPostNotificationsPermission(appCtx)) {
                startOrUpdate(appCtx, if (!resolvedTelemetryKnown) ACTION_REFRESH_NOW else ACTION_START_OR_UPDATE)
            } else {
                broadcastRuntimeState(appCtx)
            }
        }

        fun onHotspotLoginSuccess(context: Context, username: String) {
            val appCtx = context.applicationContext
            val wifiConnected = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null
            val prev = _currentSnapshot.value
            val now = System.currentTimeMillis()
            val incomingVoucher = NitroLiveNotificationMath.sanitizeVoucherCode(username)
            val voucherChanged = incomingVoucher.isNotEmpty() && prev.voucherCode.isNotEmpty() && incomingVoucher != prev.voucherCode
            val updated = if (voucherChanged) {
                LiveTelemetrySnapshot(
                    wifiConnected = wifiConnected,
                    hotspotLoggedIn = true,
                    voucherCode = incomingVoucher,
                    consecutivePingFailures = 0,
                    isChecking = wifiConnected,
                    lastUpdatedAtMillis = now
                )
            } else {
                prev.copy(
                    wifiConnected = wifiConnected,
                    hotspotLoggedIn = true,
                    voucherCode = incomingVoucher.ifBlank { prev.voucherCode },
                    consecutivePingFailures = 0,
                    isChecking = wifiConnected,
                    lastUpdatedAtMillis = now
                )
            }
            _currentSnapshot.value = updated
            NitroLiveNotificationPrefs.persistActiveSession(
                context = appCtx,
                voucherCode = updated.voucherCode,
                remainBytes = updated.remainBytes,
                hasDataQuota = updated.hasDataQuota,
                timeLeftSeconds = updated.timeLeftSeconds,
                hasTimeLimit = updated.hasTimeLimit,
                telemetryKnown = updated.telemetryKnown,
                validityRaw = updated.validityRaw,
                expiresAtMillis = updated.expiresAtMillis
            )
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (settings.enabled && AndroidSystemBridge.hasPostNotificationsPermission(appCtx)) {
                startOrUpdate(appCtx, if (!updated.telemetryKnown) ACTION_REFRESH_NOW else ACTION_START_OR_UPDATE)
            } else {
                broadcastRuntimeState(appCtx)
            }
        }

        fun onSettingsChanged(context: Context, settings: SmartLiveNotificationSettings) {
            val appCtx = context.applicationContext
            val hasPerm = AndroidSystemBridge.hasPostNotificationsPermission(appCtx)
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)

            if (!settings.enabled || !hasPerm) {
                stop(appCtx, clearSession = false)
                return
            }

            if (isLoggedIn) {
                startOrUpdate(appCtx, ACTION_SETTINGS_UPDATED)
            } else {
                broadcastRuntimeState(appCtx)
            }
        }

        /**
         * Called when the app returns to foreground (e.g. after returning from Notification Settings
         * or after a reboot fallback notification) to ensure the live Foreground Service is running.
         */
        fun promoteToForegroundIfNeeded(context: Context) {
            val appCtx = context.applicationContext
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            val hasPerm = AndroidSystemBridge.hasPostNotificationsPermission(appCtx)
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)
            if (!settings.enabled || !hasPerm || !isLoggedIn) {
                if ((!settings.enabled || !hasPerm) && _serviceRunning.value) {
                    stop(appCtx, clearSession = false)
                }
                return
            }
            if (!_serviceRunning.value) {
                startOrUpdate(appCtx, ACTION_START_OR_UPDATE)
            }
        }

        /**
         * Handles Android 14/15 swipe-away of an ongoing FGS notification by re-posting silently
         * ONLY while the user still has the feature enabled, permission granted, and an active session.
         */
        fun repostIfActive(context: Context) {
            val appCtx = context.applicationContext
            val now = System.currentTimeMillis()
            if ((now - lastRepostAtMillis) < REPOST_COOLDOWN_MS) return
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (!settings.enabled || !AndroidSystemBridge.hasPostNotificationsPermission(appCtx)) {
                return
            }
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)
            if (!isLoggedIn) return
            lastRepostAtMillis = now
            postFallbackNotificationIfEligible(appCtx, settings)
        }

        fun triggerRefresh(context: Context) {
            val appCtx = context.applicationContext
            if (_serviceRunning.value) {
                startOrUpdate(appCtx, ACTION_REFRESH_NOW)
                return
            }
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            val hasPerm = AndroidSystemBridge.hasPostNotificationsPermission(appCtx)
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)
            if (settings.enabled && hasPerm && isLoggedIn) {
                startOrUpdate(appCtx, ACTION_REFRESH_NOW)
            }
        }

        fun stop(context: Context, clearSession: Boolean = true) {
            val appCtx = context.applicationContext
            if (clearSession) {
                NitroLiveNotificationPrefs.clearActiveSession(appCtx)
                _currentSnapshot.value = LiveTelemetrySnapshot(
                    wifiConnected = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null,
                    hotspotLoggedIn = false,
                    lastUpdatedAtMillis = System.currentTimeMillis()
                )
            }
            if (_serviceRunning.value) {
                val intent = Intent(appCtx, NitroLiveConnectionService::class.java).apply {
                    action = ACTION_STOP
                    putExtra(EXTRA_CLEAR_SESSION, clearSession)
                }
                runCatching { appCtx.startService(intent) }
            } else {
                runCatching {
                    NotificationManagerCompat.from(appCtx)
                        .cancel(NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION)
                }
            }
            broadcastRuntimeState(appCtx)
        }

        fun startOrUpdate(context: Context, action: String = ACTION_START_OR_UPDATE) {
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, NitroLiveConnectionService::class.java).apply {
                this.action = action
            }
            val started = runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    appCtx.startForegroundService(intent)
                } else {
                    appCtx.startService(intent)
                }
                true
            }.getOrDefault(false)

            // Android 14/15 background start fallback (e.g. post-boot WorkManager restore):
            // if ForegroundServiceStartNotAllowedException prevents FGS start in background,
            // still show the silent ongoing notification and promote to full FGS on next app resume.
            if (!started) {
                val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
                postFallbackNotificationIfEligible(appCtx, settings)
                broadcastRuntimeState(appCtx)
            }
        }

        private fun postFallbackNotificationIfEligible(
            appCtx: Context,
            settings: SmartLiveNotificationSettings
        ) {
            if (!settings.enabled || !AndroidSystemBridge.hasPostNotificationsPermission(appCtx)) {
                return
            }
            val wifiNow = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null
            val rawSnap = _currentSnapshot.value
            val snap = if (!rawSnap.hotspotLoggedIn) {
                (NitroLiveNotificationPrefs.loadPersistedSessionSnapshot(appCtx) ?: return)
                    .copy(wifiConnected = wifiNow)
            } else {
                rawSnap.copy(wifiConnected = wifiNow)
            }
            if (!snap.hotspotLoggedIn) return
            val health = NitroLiveNotificationMath.evaluateConnectionHealth(
                wifiConnected = snap.wifiConnected,
                hotspotLoggedIn = snap.hotspotLoggedIn,
                pingEnabled = settings.pingEnabled,
                pingMs = snap.pingMs,
                consecutivePingFailures = snap.consecutivePingFailures,
                isChecking = snap.isChecking
            )
            val notification = NitroNotificationHelper.buildSmartLiveConnectionNotification(
                context = appCtx,
                settings = settings,
                snapshot = snap,
                health = health
            )
            runCatching {
                NotificationManagerCompat.from(appCtx).notify(
                    NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION,
                    notification
                )
            }
        }

        fun buildRuntimeStateJson(context: Context): String {
            val appCtx = context.applicationContext
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            val permGranted = AndroidSystemBridge.hasPostNotificationsPermission(appCtx)
            val wifiNow = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null
            val rawSnap = _currentSnapshot.value
            val snap = if (!rawSnap.hotspotLoggedIn && NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)) {
                (NitroLiveNotificationPrefs.loadPersistedSessionSnapshot(appCtx) ?: rawSnap).copy(wifiConnected = wifiNow)
            } else {
                rawSnap.copy(wifiConnected = wifiNow)
            }
            val runtimeState = NitroLiveNotificationMath.resolveRuntimeState(
                enabled = settings.enabled,
                permissionGranted = permGranted,
                wifiConnected = snap.wifiConnected,
                hotspotLoggedIn = snap.hotspotLoggedIn
            )
            val health = NitroLiveNotificationMath.evaluateConnectionHealth(
                wifiConnected = snap.wifiConnected,
                hotspotLoggedIn = snap.hotspotLoggedIn,
                pingEnabled = settings.pingEnabled,
                pingMs = snap.pingMs,
                consecutivePingFailures = snap.consecutivePingFailures,
                isChecking = snap.isChecking
            )
            val validityLabel = NitroLiveNotificationMath.resolveValidityLabel(
                explicitValidityRaw = snap.validityRaw,
                expiresAtMillis = snap.expiresAtMillis,
                timeLeftSeconds = snap.timeLeftSeconds,
                hasTimeLimit = snap.hasTimeLimit,
                telemetryKnown = snap.telemetryKnown
            )

            return JSONObject().apply {
                put("supported", true)
                put("permissionGranted", permGranted)
                put("serviceRunning", _serviceRunning.value && permGranted && settings.enabled)
                put("runtimeState", runtimeState.key)
                put("connectionHealth", health.key)
                put("gatewayHost", settings.gatewayHost)
                if (snap.pingMs != null) put("pingMs", snap.pingMs) else put("pingMs", JSONObject.NULL)
                put("consecutivePingFailures", snap.consecutivePingFailures)
                put("wifiConnected", snap.wifiConnected)
                put("hotspotLoggedIn", snap.hotspotLoggedIn)
                put("voucherCode", NitroLiveNotificationMath.sanitizeVoucherCode(snap.voucherCode))
                if (snap.remainBytes != null) put("remainBytes", snap.remainBytes) else put("remainBytes", JSONObject.NULL)
                put("hasDataQuota", snap.hasDataQuota)
                if (snap.timeLeftSeconds != null) put("timeLeftSeconds", snap.timeLeftSeconds) else put("timeLeftSeconds", JSONObject.NULL)
                put("hasTimeLimit", snap.hasTimeLimit)
                put("telemetryKnown", snap.telemetryKnown)
                put("validityLabelAr", validityLabel)
                if (snap.lastPingAtMillis != null) put("lastPingAtMillis", snap.lastPingAtMillis) else put("lastPingAtMillis", JSONObject.NULL)
                put("lastUpdatedAtMillis", snap.lastUpdatedAtMillis.takeIf { it > 0L } ?: System.currentTimeMillis())
                put("settings", NitroLiveNotificationPrefs.settingsToJson(settings))
            }.toString()
        }

        fun broadcastRuntimeState(context: Context) {
            val appCtx = context.applicationContext
            val intent = Intent(ACTION_STATE_CHANGED).apply {
                setPackage(appCtx.packageName)
            }
            runCatching { appCtx.sendBroadcast(intent) }
        }
    }
}
