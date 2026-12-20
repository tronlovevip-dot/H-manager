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
    private var logoutConfirmJob: Job? = null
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
        activeInstance = this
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
        val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
        if (action == ACTION_STOP) {
            ensureBootstrapForegroundBeforeStop(settings, intent != null)
            stopMonitoringAndDismiss(clearSession = intent?.getBooleanExtra(EXTRA_CLEAR_SESSION, false) == true)
            return START_NOT_STICKY
        }

        val hasPerm = AndroidSystemBridge.isLiveNotificationChannelEnabled(applicationContext)
        if (!settings.enabled || !hasPerm || !isNitroNetworkAuthorized(applicationContext)) {
            ensureBootstrapForegroundBeforeStop(settings, intent != null)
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
                ensureBootstrapForegroundBeforeStop(settings, intent != null)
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
            // If Android 14/15 transiently rejects FGS promotion, keep the silent fallback
            // notification visible so the Smart Info Notification never disappears into thin air.
            postFallbackNotificationIfEligible(applicationContext, settings)
            _serviceRunning.value = false
            broadcastRuntimeState(applicationContext)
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
        // Android 15 (API 35+) safety callback: wind down FGS cleanly without throwing,
        // while keeping the silent fallback notification visible until the next app resume.
        val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
        pingLoopJob?.cancel()
        pingLoopJob = null
        _serviceRunning.value = false
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(false)
            }
        }
        foregroundStarted = false
        postFallbackNotificationIfEligible(applicationContext, settings)
        broadcastRuntimeState(applicationContext)
        stopSelf()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Keep the Smart Info Notification alive when the user clears the app from Recents.
        val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
        val hasPerm = AndroidSystemBridge.isLiveNotificationChannelEnabled(applicationContext)
        val isLoggedIn = currentSnapshot.value.hotspotLoggedIn ||
            NitroLiveNotificationPrefs.hasPersistedActiveSession(applicationContext)
        if (settings.enabled && hasPerm && isLoggedIn) {
            if (foregroundStarted) {
                renderAndPostNotification(settings, force = true)
            } else {
                postFallbackNotificationIfEligible(applicationContext, settings)
            }
        }
        super.onTaskRemoved(rootIntent)
    }

    private fun ensureBootstrapForegroundBeforeStop(
        settings: SmartLiveNotificationSettings,
        hasIncomingIntent: Boolean
    ) {
        // Android O+ throws ForegroundServiceDidNotStartInTimeException (crashing the entire process)
        // if startForegroundService() was called and the service stops without calling startForeground().
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || foregroundStarted || !hasIncomingIntent) {
            return
        }
        ensureForegroundNotification(settings)
    }

    private fun reattachForegroundNotification(settings: SmartLiveNotificationSettings): Boolean {
        if (!AndroidSystemBridge.isLiveNotificationChannelEnabled(applicationContext)) return false
        return ensureForegroundNotification(settings)
    }

    private fun requestStopFromCompanion(clearSession: Boolean) {
        stopMonitoringAndDismiss(clearSession = clearSession)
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
        val incomingUsed = (status.bytesIn + status.bytesOut).coerceAtLeast(0L)
        val resolvedUsed: Long? = when {
            incomingUsed > 0L -> incomingUsed
            status.remainBytesProvided -> if (sameVoucher && (prev.usedBytes ?: 0L) > 0L) prev.usedBytes else 0L
            sameVoucher -> prev.usedBytes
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
        val resolvedSpeed = prev.speedProfile.ifBlank {
            NitroLiveNotificationPrefs.loadPersistedSessionSnapshot(applicationContext)?.speedProfile.orEmpty()
        }

        val wifiNow = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork) != null
        val now = System.currentTimeMillis()
        val updated = prev.copy(
            wifiConnected = wifiNow,
            hotspotLoggedIn = true,
            voucherCode = finalVoucher,
            remainBytes = resolvedRemain,
            usedBytes = resolvedUsed,
            hasDataQuota = resolvedHasQuota,
            timeLeftSeconds = resolvedTimeLeft,
            hasTimeLimit = resolvedHasTime,
            telemetryKnown = resolvedTelemetryKnown,
            validityRaw = resolvedValidity,
            expiresAtMillis = resolvedExpires,
            speedProfile = resolvedSpeed,
            lastTelemetrySyncAtMillis = if (resolvedTelemetryKnown) now else prev.lastTelemetrySyncAtMillis,
            lastUpdatedAtMillis = now
        )
        _currentSnapshot.value = updated
        NitroLiveNotificationPrefs.persistActiveSession(
            context = applicationContext,
            voucherCode = updated.voucherCode,
            remainBytes = updated.remainBytes,
            usedBytes = updated.usedBytes,
            hasDataQuota = updated.hasDataQuota,
            timeLeftSeconds = updated.timeLeftSeconds,
            hasTimeLimit = updated.hasTimeLimit,
            telemetryKnown = updated.telemetryKnown,
            validityRaw = updated.validityRaw,
            expiresAtMillis = updated.expiresAtMillis,
            speedProfile = updated.speedProfile
        )
        return prev.voucherCode != updated.voucherCode ||
            prev.remainBytes != updated.remainBytes ||
            prev.usedBytes != updated.usedBytes ||
            prev.hasDataQuota != updated.hasDataQuota ||
            prev.hasTimeLimit != updated.hasTimeLimit ||
            prev.timeLeftSeconds != updated.timeLeftSeconds ||
            prev.telemetryKnown != updated.telemetryKnown ||
            prev.validityRaw != updated.validityRaw ||
            prev.speedProfile != updated.speedProfile ||
            prev.wifiConnected != updated.wifiConnected
    }

    private fun scheduleLogoutConfirmationIfNeeded() {
        if (logoutConfirmJob?.isActive == true) return
        val container = (application as? NitroApplication)?.container ?: return
        logoutConfirmJob = serviceScope.launch {
            delay(LOGOUT_CONFIRM_DELAY_MS)
            val withinGrace = (System.currentTimeMillis() - lastLoginSyncAtMillis) < POST_LOGIN_GRACE_MS
            if (withinGrace) return@launch
            val stillOnWifi = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork) != null
            if (!stillOnWifi) return@launch
            val confirmed = runCatching { container.mikrotikUsageRepository.pollRouterStatusOnce() }.getOrNull()
            val confirmedLoggedOut =
                (confirmed == null && container.mikrotikUsageRepository.wasLastPollExplicitLogout()) ||
                    (confirmed != null && !confirmed.loggedIn)
            if (confirmedLoggedOut && (System.currentTimeMillis() - lastLoginSyncAtMillis) >= POST_LOGIN_GRACE_MS) {
                stopMonitoringAndDismiss(clearSession = true)
            } else if (confirmed != null && confirmed.loggedIn) {
                val changed = applyPolledStatusToSnapshot(confirmed)
                val settings = NitroLiveNotificationPrefs.loadSettings(applicationContext)
                renderAndPostNotification(settings, force = changed)
                broadcastRuntimeState(applicationContext)
            }
        }
    }

    private fun observeMikrotikRepository() {
        val container = (application as? NitroApplication)?.container ?: return
        routerObserveJob?.cancel()
        routerObserveJob = serviceScope.launch {
            var isInitialEmission = true
            container.mikrotikUsageRepository.liveRouterStatus.collect { status ->
                val firstEmission = isInitialEmission
                isInitialEmission = false
                val hasPersisted = NitroLiveNotificationPrefs.hasPersistedActiveSession(applicationContext)
                val withinPostLoginGrace =
                    (System.currentTimeMillis() - lastLoginSyncAtMillis) < POST_LOGIN_GRACE_MS

                if (status == null) {
                    // Ignore initial null or post-login transition null while session is active
                    if ((firstEmission || withinPostLoginGrace) && hasPersisted) {
                        return@collect
                    }
                    if (!hasPersisted) {
                        stopMonitoringAndDismiss(clearSession = true)
                    } else if (container.mikrotikUsageRepository.wasLastPollExplicitLogout()) {
                        scheduleLogoutConfirmationIfNeeded()
                    }
                    return@collect
                }
                if (!status.loggedIn) {
                    // Ignore stale pre-login `loggedIn = false` StateFlow snapshot emitted right after login
                    if ((firstEmission || withinPostLoginGrace) && hasPersisted) {
                        return@collect
                    }
                    if (!hasPersisted) {
                        stopMonitoringAndDismiss(clearSession = true)
                    } else {
                        scheduleLogoutConfirmationIfNeeded()
                    }
                    return@collect
                }

                logoutConfirmJob?.cancel()
                logoutConfirmJob = null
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
                val hasPerm = AndroidSystemBridge.isLiveNotificationChannelEnabled(applicationContext)
                if (!settings.enabled || !hasPerm || !currentSnapshot.value.hotspotLoggedIn || !isNitroNetworkAuthorized(applicationContext)) {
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
                        if (result.reachable) {
                            NitroLiveNotificationPrefs.touchPersistedSessionTimestamp(applicationContext)
                        }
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
                    val firstPollIndicatesLogout =
                        (polled == null && container.mikrotikUsageRepository.wasLastPollExplicitLogout()) ||
                            (polled != null && !polled.loggedIn)
                    if (firstPollIndicatesLogout) {
                        val withinGrace = (System.currentTimeMillis() - lastLoginSyncAtMillis) < POST_LOGIN_GRACE_MS
                        if (!withinGrace) {
                            // Require a confirmation re-poll before permanently dismissing the notification
                            // so transient MikroTik redirect / DHCP hiccups never erase an active session.
                            delay(LOGOUT_CONFIRM_DELAY_MS)
                            val stillOnWifi = AndroidSystemBridge.findTargetWifiNetwork(applicationContext, activeWifiNetwork) != null
                            if (stillOnWifi) {
                                val confirmed = runCatching {
                                    container.mikrotikUsageRepository.pollRouterStatusOnce()
                                }.getOrNull()
                                val confirmedLoggedOut =
                                    (confirmed == null && container.mikrotikUsageRepository.wasLastPollExplicitLogout()) ||
                                        (confirmed != null && !confirmed.loggedIn)
                                if (confirmedLoggedOut) {
                                    stopMonitoringAndDismiss(clearSession = true)
                                    break
                                } else if (confirmed != null && confirmed.loggedIn) {
                                    applyPolledStatusToSnapshot(confirmed)
                                }
                            }
                        }
                    } else if (polled != null) {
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
        if (!AndroidSystemBridge.isLiveNotificationChannelEnabled(applicationContext)) return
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
        logoutConfirmJob?.cancel()
        logoutConfirmJob = null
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
        if (activeInstance === this) {
            activeInstance = null
        }
        pingLoopJob?.cancel()
        routerObserveJob?.cancel()
        logoutConfirmJob?.cancel()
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
        private const val POST_LOGIN_GRACE_MS = 15_000L
        private const val LOGOUT_CONFIRM_DELAY_MS = 2_500L

        @Volatile
        private var activeInstance: NitroLiveConnectionService? = null

        @Volatile
        private var lastRepostAtMillis: Long = 0L

        @Volatile
        private var lastLoginSyncAtMillis: Long = 0L

        private val _serviceRunning = MutableStateFlow(false)
        val serviceRunning: StateFlow<Boolean> = _serviceRunning.asStateFlow()

        private val _currentSnapshot = MutableStateFlow(LiveTelemetrySnapshot())
        val currentSnapshot: StateFlow<LiveTelemetrySnapshot> = _currentSnapshot.asStateFlow()

        fun onHotspotTelemetrySynced(
            context: Context,
            loggedIn: Boolean,
            username: String,
            remainBytes: Long?,
            usedBytes: Long? = null,
            hasDataQuota: Boolean,
            timeLeftSeconds: Long?,
            hasTimeLimit: Boolean,
            telemetryKnown: Boolean = remainBytes != null || hasDataQuota || timeLeftSeconds != null || hasTimeLimit,
            validityRaw: String? = null,
            expiresAtMillis: Long? = null,
            speedProfile: String? = null
        ) {
            val appCtx = context.applicationContext
            if (!loggedIn) {
                stop(appCtx, clearSession = true)
                return
            }

            val wifiConnected = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null
            val prev = _currentSnapshot.value
            val now = System.currentTimeMillis()
            lastLoginSyncAtMillis = now
            val incomingVoucher = NitroLiveNotificationMath.sanitizeVoucherCode(username)
            val voucherChanged = incomingVoucher.isNotEmpty() && prev.voucherCode.isNotEmpty() && incomingVoucher != prev.voucherCode
            val cleanVoucher = if (voucherChanged) incomingVoucher else incomingVoucher.ifBlank { prev.voucherCode }
            val sameVoucher = !voucherChanged

            val resolvedRemain: Long? = when {
                remainBytes != null -> remainBytes.coerceAtLeast(0L)
                sameVoucher -> prev.remainBytes
                else -> null
            }
            val resolvedUsed: Long? = when {
                usedBytes != null -> usedBytes.coerceAtLeast(0L)
                sameVoucher -> prev.usedBytes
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
            val cleanSpeed = NitroLiveNotificationMath.sanitizeSpeedProfile(speedProfile)
            val resolvedSpeed = when {
                cleanSpeed.isNotEmpty() -> cleanSpeed
                sameVoucher -> prev.speedProfile
                else -> ""
            }

            val updated = prev.copy(
                wifiConnected = wifiConnected,
                hotspotLoggedIn = true,
                voucherCode = cleanVoucher,
                remainBytes = resolvedRemain,
                usedBytes = resolvedUsed,
                hasDataQuota = resolvedHasQuota,
                timeLeftSeconds = resolvedTimeLeft,
                hasTimeLimit = resolvedHasTime,
                telemetryKnown = resolvedTelemetryKnown,
                validityRaw = resolvedValidity,
                expiresAtMillis = resolvedExpires,
                speedProfile = resolvedSpeed,
                isChecking = prev.lastPingAtMillis == null && wifiConnected,
                lastTelemetrySyncAtMillis = if (resolvedTelemetryKnown) now else 0L,
                lastUpdatedAtMillis = now
            )
            _currentSnapshot.value = updated

            NitroLiveNotificationPrefs.persistActiveSession(
                context = appCtx,
                voucherCode = updated.voucherCode,
                remainBytes = updated.remainBytes,
                usedBytes = updated.usedBytes,
                hasDataQuota = updated.hasDataQuota,
                timeLeftSeconds = updated.timeLeftSeconds,
                hasTimeLimit = updated.hasTimeLimit,
                telemetryKnown = updated.telemetryKnown,
                validityRaw = updated.validityRaw,
                expiresAtMillis = updated.expiresAtMillis,
                speedProfile = updated.speedProfile
            )

            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (settings.enabled &&
                AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx) &&
                isNitroNetworkAuthorized(appCtx)
            ) {
                startOrUpdate(appCtx, if (!resolvedTelemetryKnown) ACTION_REFRESH_NOW else ACTION_START_OR_UPDATE)
            } else {
                broadcastRuntimeState(appCtx)
            }
        }

        fun onHotspotLoginSuccess(
            context: Context,
            username: String,
            speedProfile: String = ""
        ) {
            val appCtx = context.applicationContext
            val wifiConnected = AndroidSystemBridge.findTargetWifiNetwork(appCtx) != null
            val prev = _currentSnapshot.value
            val now = System.currentTimeMillis()
            lastLoginSyncAtMillis = now
            val incomingVoucher = NitroLiveNotificationMath.sanitizeVoucherCode(username)
            val incomingSpeed = NitroLiveNotificationMath.sanitizeSpeedProfile(speedProfile)
            val voucherChanged = incomingVoucher.isNotEmpty() && prev.voucherCode.isNotEmpty() && incomingVoucher != prev.voucherCode
            val updated = if (voucherChanged) {
                LiveTelemetrySnapshot(
                    wifiConnected = wifiConnected,
                    hotspotLoggedIn = true,
                    voucherCode = incomingVoucher,
                    speedProfile = incomingSpeed,
                    consecutivePingFailures = 0,
                    isChecking = wifiConnected,
                    lastUpdatedAtMillis = now
                )
            } else {
                prev.copy(
                    wifiConnected = wifiConnected,
                    hotspotLoggedIn = true,
                    voucherCode = incomingVoucher.ifBlank { prev.voucherCode },
                    speedProfile = incomingSpeed.ifBlank { prev.speedProfile },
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
                usedBytes = updated.usedBytes,
                hasDataQuota = updated.hasDataQuota,
                timeLeftSeconds = updated.timeLeftSeconds,
                hasTimeLimit = updated.hasTimeLimit,
                telemetryKnown = updated.telemetryKnown,
                validityRaw = updated.validityRaw,
                expiresAtMillis = updated.expiresAtMillis,
                speedProfile = updated.speedProfile
            )
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (settings.enabled &&
                AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx) &&
                isNitroNetworkAuthorized(appCtx)
            ) {
                startOrUpdate(appCtx, if (!updated.telemetryKnown) ACTION_REFRESH_NOW else ACTION_START_OR_UPDATE)
            } else {
                broadcastRuntimeState(appCtx)
            }
        }

        fun onSettingsChanged(context: Context, settings: SmartLiveNotificationSettings) {
            val appCtx = context.applicationContext
            val hasPerm = AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx)
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)

            if (!settings.enabled || !hasPerm || !isNitroNetworkAuthorized(appCtx)) {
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
            val hasPerm = AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx)
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)
            if (!settings.enabled || !hasPerm || !isLoggedIn || !isNitroNetworkAuthorized(appCtx)) {
                if ((!settings.enabled || !hasPerm || !isNitroNetworkAuthorized(appCtx)) && _serviceRunning.value) {
                    stop(appCtx, clearSession = false)
                }
                return
            }
            if (!_serviceRunning.value) {
                startOrUpdate(appCtx, ACTION_START_OR_UPDATE)
            }
        }

        /**
         * Restores the Smart Live Notification automatically when the device reconnects to an
         * authorized NITRO Wi-Fi network — even when the app UI is in the background.
         */
        fun onNetworkAuthorized(context: Context) {
            val appCtx = context.applicationContext
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (!settings.enabled ||
                !AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx) ||
                !isNitroNetworkAuthorized(appCtx)
            ) {
                return
            }
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)
            if (!isLoggedIn) return
            if (!_serviceRunning.value) {
                startOrUpdate(appCtx, ACTION_REFRESH_NOW)
            } else {
                activeInstance?.triggerImmediateRefresh()
            }
        }

        /**
         * Immediately pauses and dismisses the Smart Live Notification Foreground Service
         * whenever the device is no longer verified on the NITRO Wi-Fi network.
         */
        fun onNetworkUnauthorized(context: Context) {
            stop(context.applicationContext, clearSession = false)
        }

        private fun isNitroNetworkAuthorized(context: Context): Boolean {
            val app = context.applicationContext as? NitroApplication ?: return false
            return app.container.networkGuardManager.isAuthorizedNow()
        }

        /**
         * Handles Android 14/15 swipe-away of an ongoing FGS notification by re-attaching it to
         * the active Foreground Service (or re-posting silently) ONLY while enabled and logged in.
         */
        fun repostIfActive(context: Context) {
            val appCtx = context.applicationContext
            val now = System.currentTimeMillis()
            if ((now - lastRepostAtMillis) < REPOST_COOLDOWN_MS) return
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            if (!settings.enabled ||
                !AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx) ||
                !isNitroNetworkAuthorized(appCtx)
            ) {
                return
            }
            val isLoggedIn = _currentSnapshot.value.hotspotLoggedIn ||
                NitroLiveNotificationPrefs.hasPersistedActiveSession(appCtx)
            if (!isLoggedIn) return
            lastRepostAtMillis = now
            val instance = activeInstance
            if (instance != null && _serviceRunning.value) {
                val reattached = runCatching { instance.reattachForegroundNotification(settings) }
                    .getOrDefault(false)
                if (reattached) return
            }
            postFallbackNotificationIfEligible(appCtx, settings)
        }

        fun triggerRefresh(context: Context) {
            val appCtx = context.applicationContext
            if (!isNitroNetworkAuthorized(appCtx)) {
                stop(appCtx, clearSession = false)
                return
            }
            val instance = activeInstance
            if (instance != null && _serviceRunning.value) {
                instance.triggerImmediateRefresh()
                return
            }
            if (_serviceRunning.value) {
                startOrUpdate(appCtx, ACTION_REFRESH_NOW)
                return
            }
            val settings = NitroLiveNotificationPrefs.loadSettings(appCtx)
            val hasPerm = AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx)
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
            val instance = activeInstance
            if (instance != null) {
                instance.requestStopFromCompanion(clearSession)
                return
            }
            if (_serviceRunning.value) {
                val intent = Intent(appCtx, NitroLiveConnectionService::class.java).apply {
                    action = ACTION_STOP
                    putExtra(EXTRA_CLEAR_SESSION, clearSession)
                }
                val sent = runCatching { appCtx.startService(intent); true }.getOrDefault(false)
                if (!sent) {
                    _serviceRunning.value = false
                    runCatching {
                        NotificationManagerCompat.from(appCtx)
                            .cancel(NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION)
                    }
                }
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
            if (!settings.enabled ||
                !AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx) ||
                !isNitroNetworkAuthorized(appCtx)
            ) {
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
            val permGranted = AndroidSystemBridge.isLiveNotificationChannelEnabled(appCtx)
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
            val consumedPercent = NitroLiveNotificationMath.computeConsumedPercent(
                usedBytes = snap.usedBytes,
                remainBytes = snap.remainBytes,
                hasDataQuota = snap.hasDataQuota
            )
            val consumedPercentLabel = NitroLiveNotificationMath.formatConsumedPercentLabel(
                usedBytes = snap.usedBytes,
                remainBytes = snap.remainBytes,
                hasDataQuota = snap.hasDataQuota
            )
            val speedProfileLabel = NitroLiveNotificationMath.formatSpeedProfileLabel(snap.speedProfile)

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
                if (snap.usedBytes != null) put("usedBytes", snap.usedBytes) else put("usedBytes", JSONObject.NULL)
                if (consumedPercent != null) put("consumedPercent", consumedPercent) else put("consumedPercent", JSONObject.NULL)
                put("consumedPercentLabelAr", consumedPercentLabel)
                put("speedProfile", NitroLiveNotificationMath.sanitizeSpeedProfile(snap.speedProfile))
                put("speedProfileLabelAr", speedProfileLabel)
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
