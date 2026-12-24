package com.nitro.hotspot.data.repository

import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.google.firebase.auth.FirebaseAuth
import com.nitro.hotspot.alerts.NitroLiveNotificationMath
import com.nitro.hotspot.alerts.NitroLiveNotificationPrefs
import com.nitro.hotspot.data.local.CustomerVoucherUsageEntity
import com.nitro.hotspot.data.local.DailyUsageDao
import com.nitro.hotspot.data.local.DailyUsageEntity
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.local.UsedVoucherEntity
import com.nitro.hotspot.data.local.UsedVoucherSessionEntity
import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.MikrotikApiStatus
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.UsedVoucherRecord
import com.nitro.hotspot.data.model.UsedVoucherSessionRecord
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.NormalizeInputOptions
import com.nitro.hotspot.utils.UsageAnalyticsMath
import com.nitro.hotspot.utils.UsageDeltaCheckpoint
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

class MikrotikUsageRepository(
    context: Context,
    private val dailyUsageDao: DailyUsageDao,
    private val voucherVaultRepository: VoucherVaultRepository,
    private val syncDao: NitroLocalSyncDao
) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val prefs: SharedPreferences =
        appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(2000, TimeUnit.MILLISECONDS)
        .readTimeout(2500, TimeUnit.MILLISECONDS)
        .followRedirects(true)
        .build()

    private val firebaseAuth: FirebaseAuth by lazy { FirebaseAuth.getInstance() }
    @Volatile
    private var hybridSyncProvider: (() -> HybridSyncRepository)? = null

    private val hybridSyncRepository: HybridSyncRepository?
        get() = hybridSyncProvider?.invoke()
    @Volatile
    private var lastRelayPushAtMillis: Long = 0L
    @Volatile
    private var lastPollExplicitLogout: Boolean = false
    @Volatile
    private var lastPollExpirationHint: String? = null
    @Volatile
    private var preferredStatusPath: String? = null

    private val _liveRouterStatus = MutableStateFlow<MikrotikApiStatus?>(null)
    val liveRouterStatus: StateFlow<MikrotikApiStatus?> = _liveRouterStatus.asStateFlow()

    private val _routerReachable = MutableStateFlow(false)
    val routerReachable: StateFlow<Boolean> = _routerReachable.asStateFlow()

    private val _lastSyncMillis = MutableStateFlow(0L)
    val lastSyncMillis: StateFlow<Long> = _lastSyncMillis.asStateFlow()

    private var pollingJob: Job? = null

    val usageHistoryFlow: Flow<List<DailyUsagePoint>> =
        dailyUsageDao.observeUsageSince(UsageAnalyticsMath.dateYmdDaysAgo(59))
            .map { list -> list.map { it.toDomain() } }

    val usedVouchersFlow: Flow<List<UsedVoucherRecord>> =
        syncDao.observeUsedVouchers().map { list -> list.map { it.toDomain() } }

    val usedVoucherSessionsFlow: Flow<List<UsedVoucherSessionRecord>> =
        syncDao.observeUsedVoucherSessions().map { list -> list.map { it.toDomain() } }

    fun attachHybridSync(repo: HybridSyncRepository) {
        hybridSyncProvider = { repo }
    }

    fun attachHybridSyncLazy(provider: () -> HybridSyncRepository) {
        hybridSyncProvider = provider
    }

    fun startPolling(intervalMs: Long = DEFAULT_POLL_INTERVAL_MS) {
        if (pollingJob?.isActive == true) return
        pollingJob = scope.launch {
            while (isActive) {
                pollRouterStatusOnce()
                delay(intervalMs)
            }
        }
    }

    fun stopPolling() {
        pollingJob?.cancel()
        pollingJob = null
    }

    fun updateLiveStatusFromWeb(
        loggedIn: Boolean,
        username: String,
        bytesIn: Long,
        bytesOut: Long,
        remainBytes: Long?,
        uptimeRaw: String,
        timeLeftRaw: String,
        validityRaw: String = "",
        hasDataQuota: Boolean = (remainBytes ?: 0L) > 0L,
        hasTimeLimit: Boolean = timeLeftRaw.isNotBlank(),
        telemetryKnown: Boolean = remainBytes != null || hasDataQuota || hasTimeLimit
    ) {
        if (!loggedIn) {
            _liveRouterStatus.value = null
            return
        }
        lastPollExplicitLogout = false
        lastPollExpirationHint = null
        val prev = _liveRouterStatus.value
        val cleanVoucher = NitroLiveNotificationMath.sanitizeVoucherCode(username)
        val finalVoucher = cleanVoucher.ifBlank { prev?.username.orEmpty() }
        val sameVoucher = prev != null &&
            (cleanVoucher.isEmpty() || prev.username.isEmpty() || prev.username == finalVoucher)

        val resolvedRemainBytes: Long
        val resolvedRemainProvided: Boolean
        val resolvedHasDataQuota: Boolean
        val resolvedUnlimitedData: Boolean
        if (remainBytes != null) {
            resolvedRemainBytes = remainBytes.coerceAtLeast(0L)
            resolvedRemainProvided = true
            resolvedHasDataQuota = hasDataQuota || resolvedRemainBytes > 0L ||
                (sameVoucher && prev?.hasDataQuota == true)
            resolvedUnlimitedData = resolvedRemainBytes == 0L && !resolvedHasDataQuota && telemetryKnown
        } else if (sameVoucher && prev != null && prev.remainBytesProvided) {
            resolvedRemainBytes = prev.remainBytes
            resolvedRemainProvided = true
            resolvedHasDataQuota = prev.hasDataQuota
            resolvedUnlimitedData = prev.hasUnlimitedDataExplicit
        } else {
            resolvedRemainBytes = 0L
            resolvedRemainProvided = false
            resolvedHasDataQuota = false
            resolvedUnlimitedData = false
        }

        val cleanTimeLeft = timeLeftRaw.trim()
        val resolvedTimeLeftRaw: String
        val resolvedTimeLeftSec: Long
        val resolvedTimeProvided: Boolean
        val resolvedHasTimeLimit: Boolean
        val resolvedUnlimitedTime: Boolean
        if (cleanTimeLeft.isNotEmpty()) {
            resolvedTimeLeftRaw = cleanTimeLeft
            resolvedTimeLeftSec = UsageAnalyticsMath.parseFlexibleDuration(cleanTimeLeft)
            resolvedTimeProvided = true
            resolvedHasTimeLimit = true
            resolvedUnlimitedTime = false
        } else if (telemetryKnown && !hasTimeLimit) {
            resolvedTimeLeftRaw = ""
            resolvedTimeLeftSec = 0L
            resolvedTimeProvided = true
            resolvedHasTimeLimit = false
            resolvedUnlimitedTime = true
        } else if (sameVoucher && prev != null && prev.timeLeftProvided) {
            resolvedTimeLeftRaw = prev.timeLeftRaw
            resolvedTimeLeftSec = prev.timeLeftSeconds
            resolvedTimeProvided = true
            resolvedHasTimeLimit = prev.hasTimeLimit
            resolvedUnlimitedTime = prev.hasUnlimitedTimeExplicit
        } else {
            resolvedTimeLeftRaw = ""
            resolvedTimeLeftSec = 0L
            resolvedTimeProvided = false
            resolvedHasTimeLimit = false
            resolvedUnlimitedTime = false
        }

        val cleanValidity = validityRaw.trim().takeIf {
            it.isNotEmpty() && it !in setOf("غير محددة", "غير متوفر", "--")
        }.orEmpty()
        val finalValidity = cleanValidity.ifBlank {
            if (sameVoucher) prev?.validityRaw.orEmpty() else ""
        }

        val status = MikrotikApiStatus(
            loggedIn = true,
            username = finalVoucher,
            mac = prev?.mac.orEmpty(),
            bytesIn = bytesIn.coerceAtLeast(0L),
            bytesOut = bytesOut.coerceAtLeast(0L),
            remainBytes = resolvedRemainBytes,
            uptimeRaw = uptimeRaw.trim().ifBlank { if (sameVoucher) prev?.uptimeRaw.orEmpty() else "" },
            uptimeSeconds = UsageAnalyticsMath.parseFlexibleDuration(uptimeRaw).takeIf { it > 0L }
                ?: (if (sameVoucher) prev?.uptimeSeconds ?: 0L else 0L),
            timeLeftRaw = resolvedTimeLeftRaw,
            timeLeftSeconds = resolvedTimeLeftSec,
            validityRaw = finalValidity,
            remainBytesProvided = resolvedRemainProvided,
            hasDataQuota = resolvedHasDataQuota,
            hasUnlimitedDataExplicit = resolvedUnlimitedData,
            timeLeftProvided = resolvedTimeProvided,
            hasTimeLimit = resolvedHasTimeLimit,
            hasUnlimitedTimeExplicit = resolvedUnlimitedTime,
            hasTelemetryPayload = resolvedRemainProvided || resolvedTimeProvided ||
                bytesIn > 0L || bytesOut > 0L || finalValidity.isNotEmpty()
        )
        _routerReachable.value = true
        _liveRouterStatus.value = status
        if (status.username.isNotBlank()) {
            persistActiveVoucherSnapshot(status)
        }
    }

    fun resetExplicitLogoutFlag() {
        lastPollExplicitLogout = false
        lastPollExpirationHint = null
        if (_liveRouterStatus.value?.loggedIn == false) {
            _liveRouterStatus.value = null
        }
    }

    fun clearLiveStatus(manualLogout: Boolean = true) {
        _liveRouterStatus.value = null
        if (manualLogout) {
            clearActiveVoucherSnapshot(explicitManualLogout = true)
        }
    }

    private fun findActiveWifiNetwork(cm: ConnectivityManager): Network? {
        return runCatching {
            val active = cm.activeNetwork
            if (active != null && cm.getNetworkCapabilities(active)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true) {
                return@runCatching active
            }
            cm.allNetworks.firstOrNull { net ->
                cm.getNetworkCapabilities(net)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            }
        }.getOrNull()
    }

    private fun detectWifiGatewayHost(cm: ConnectivityManager, wifiNetwork: Network): String? {
        return runCatching {
            val linkProps = cm.getLinkProperties(wifiNetwork) ?: return@runCatching null
            linkProps.routes
                .firstOrNull { it.isDefaultRoute && it.gateway is Inet4Address }
                ?.gateway?.hostAddress
                ?.takeIf { it.isNotBlank() && it != "0.0.0.0" }
        }.getOrNull()
    }

    private fun mergeMikrotikStatuses(
        base: MikrotikApiStatus?,
        incoming: MikrotikApiStatus
    ): MikrotikApiStatus {
        if (base == null) return incoming
        if (!incoming.loggedIn) return incoming

        val incomingUser = NitroLiveNotificationMath.sanitizeVoucherCode(incoming.username)
        val baseUser = NitroLiveNotificationMath.sanitizeVoucherCode(base.username)
        val sameVoucher = incomingUser.isEmpty() || baseUser.isEmpty() || incomingUser == baseUser
        if (!sameVoucher) return incoming

        val mergedRemainProvided = incoming.remainBytesProvided || base.remainBytesProvided
        val mergedRemainBytes = when {
            incoming.remainBytesProvided -> incoming.remainBytes
            else -> base.remainBytes
        }
        val mergedHasQuota = when {
            incoming.remainBytesProvided -> incoming.hasDataQuota ||
                (incoming.remainBytes > 0L) ||
                (base.hasDataQuota && incoming.remainBytes == 0L && !incoming.hasUnlimitedDataExplicit)
            else -> base.hasDataQuota
        }
        val mergedUnlimitedData = when {
            incoming.remainBytesProvided -> incoming.hasUnlimitedDataExplicit
            else -> base.hasUnlimitedDataExplicit
        }

        val mergedTimeProvided = incoming.timeLeftProvided || base.timeLeftProvided
        val mergedTimeRaw = when {
            incoming.timeLeftProvided -> incoming.timeLeftRaw
            else -> base.timeLeftRaw
        }
        val mergedTimeSec = when {
            incoming.timeLeftProvided -> incoming.timeLeftSeconds
            else -> base.timeLeftSeconds
        }
        val mergedHasTime = when {
            incoming.timeLeftProvided -> incoming.hasTimeLimit
            else -> base.hasTimeLimit
        }
        val mergedUnlimitedTime = when {
            incoming.timeLeftProvided -> incoming.hasUnlimitedTimeExplicit
            else -> base.hasUnlimitedTimeExplicit
        }

        return MikrotikApiStatus(
            loggedIn = true,
            username = incomingUser.ifBlank { baseUser },
            mac = incoming.mac.ifBlank { base.mac },
            bytesIn = if (incoming.bytesIn > 0L) incoming.bytesIn else base.bytesIn,
            bytesOut = if (incoming.bytesOut > 0L) incoming.bytesOut else base.bytesOut,
            remainBytes = mergedRemainBytes,
            uptimeRaw = incoming.uptimeRaw.ifBlank { base.uptimeRaw },
            uptimeSeconds = if (incoming.uptimeSeconds > 0L) incoming.uptimeSeconds else base.uptimeSeconds,
            timeLeftRaw = mergedTimeRaw,
            timeLeftSeconds = mergedTimeSec,
            validityRaw = incoming.validityRaw.ifBlank { base.validityRaw },
            remainBytesProvided = mergedRemainProvided,
            hasDataQuota = mergedHasQuota,
            hasUnlimitedDataExplicit = mergedUnlimitedData,
            timeLeftProvided = mergedTimeProvided,
            hasTimeLimit = mergedHasTime,
            hasUnlimitedTimeExplicit = mergedUnlimitedTime,
            hasTelemetryPayload = incoming.hasTelemetryPayload || base.hasTelemetryPayload
        )
    }

    private fun fetchUrlOverWifi(wifiNetwork: Network, urlStr: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (wifiNetwork.openConnection(URL(urlStr)) as? HttpURLConnection) ?: return null
            conn.requestMethod = "GET"
            conn.connectTimeout = 2200
            conn.readTimeout = 2500
            conn.instanceFollowRedirects = true
            conn.useCaches = false
            conn.setRequestProperty("Cache-Control", "no-cache")
            conn.setRequestProperty("Pragma", "no-cache")
            if (conn.responseCode !in 200..299) return null
            BufferedReader(InputStreamReader(conn.inputStream, StandardCharsets.UTF_8)).use { it.readText() }
        } catch (_: Exception) {
            null
        } finally {
            runCatching { conn?.disconnect() }
        }
    }

    suspend fun pollRouterStatusOnce(): MikrotikApiStatus? = withContext(Dispatchers.IO) {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val wifiNetwork = cm?.let { findActiveWifiNetwork(it) }
        val gatewayHost = if (cm != null && wifiNetwork != null) {
            detectWifiGatewayHost(cm, wifiNetwork)
        } else {
            null
        }
        val configuredHost = NitroLiveNotificationPrefs.loadSettings(appContext).gatewayHost

        val hostCandidates = linkedSetOf<String>().apply {
            if (!gatewayHost.isNullOrBlank()) add(gatewayHost)
            if (configuredHost.isNotBlank()) add(configuredHost)
            add("10.0.0.1")
        }
        val defaultPaths = listOf("/status?var=callBack", "/api_status.html", "/status")
        val pathCandidates = linkedSetOf<String>().apply {
            preferredStatusPath?.let { add(it) }
            addAll(defaultPaths)
        }.toList()

        lastPollExplicitLogout = false
        lastPollExpirationHint = null

        var parsed: MikrotikApiStatus? = null
        var sawHtmlLogout = false
        var detectedHint: String? = null

        for (host in hostCandidates) {
            var hostLoggedInMerged: MikrotikApiStatus? = null
            var hostSawLogout = false
            for (path in pathCandidates) {
                val sep = if (path.contains("?")) "&" else "?"
                val url = "http://$host$path${sep}t=${System.currentTimeMillis()}"
                val raw = if (wifiNetwork != null) {
                    fetchUrlOverWifi(wifiNetwork, url)
                } else {
                    try {
                        val request = Request.Builder()
                            .url(url)
                            .header("Cache-Control", "no-cache")
                            .header("Pragma", "no-cache")
                            .get()
                            .build()
                        httpClient.newCall(request).execute().use { response ->
                            if (response.isSuccessful) response.body?.string().orEmpty() else null
                        }
                    } catch (_: Exception) {
                        null
                    }
                }
                if (!raw.isNullOrBlank()) {
                    val lower = raw.lowercase()
                    val routerErr = HotspotLogic.extractMikrotikRouterError(raw)
                    if (detectedHint == null) {
                        detectedHint = detectExpirationHint(lower, routerErr)
                    }
                    if (HotspotLogic.isNitroTemplateRedirectStub(raw)) {
                        continue
                    }
                    val candidate = UsageAnalyticsMath.parseMikrotikStatusPayload(raw)
                    if (candidate != null) {
                        if (!candidate.loggedIn) {
                            hostSawLogout = true
                            if (hostLoggedInMerged == null) {
                                hostLoggedInMerged = candidate
                            }
                            continue
                        }
                        hostLoggedInMerged = mergeMikrotikStatuses(hostLoggedInMerged, candidate)
                        if (candidate.remainBytesProvided || candidate.timeLeftProvided) {
                            preferredStatusPath = path
                        }
                        if (hostLoggedInMerged.remainBytesProvided &&
                            hostLoggedInMerged.timeLeftProvided &&
                            hostLoggedInMerged.username.isNotBlank()
                        ) {
                            break
                        }
                    } else if (HotspotLogic.hasMikrotikLoginForm(raw) || routerErr != null) {
                        hostSawLogout = true
                    }
                }
            }
            if (hostLoggedInMerged != null) {
                parsed = hostLoggedInMerged
                if (!hostLoggedInMerged.loggedIn) {
                    sawHtmlLogout = true
                }
                break
            }
            if (hostSawLogout) {
                sawHtmlLogout = true
                break
            }
        }

        if (parsed == null) {
            if (sawHtmlLogout) {
                lastPollExplicitLogout = true
                lastPollExpirationHint = detectedHint
                _routerReachable.value = true
                _liveRouterStatus.value = null
            } else {
                _routerReachable.value = false
            }
            return@withContext null
        }

        val finalStatus = if (parsed.loggedIn) {
            mergeMikrotikStatuses(_liveRouterStatus.value, parsed)
        } else {
            parsed
        }

        _routerReachable.value = true
        _liveRouterStatus.value = finalStatus

        if (finalStatus.loggedIn && finalStatus.username.isNotBlank()) {
            persistActiveVoucherSnapshot(finalStatus)
            applyStatusAndPersist(finalStatus)
        } else if (!finalStatus.loggedIn) {
            lastPollExplicitLogout = true
            lastPollExpirationHint = detectedHint
        }

        finalStatus
    }

    private fun detectExpirationHint(lowerRaw: String, arabicError: String?): String? {
        val err = arabicError.orEmpty()
        return when {
            lowerRaw.contains("uptime limit") ||
                lowerRaw.contains("no more online time") ||
                err.contains("انتهى الوقت") -> "time"
            lowerRaw.contains("traffic limit") ||
                lowerRaw.contains("transfer limit") ||
                err.contains("انتهى رصيد") -> "quota"
            else -> null
        }
    }

    private fun persistActiveVoucherSnapshot(status: MikrotikApiStatus) {
        val code = NitroLiveNotificationMath.sanitizeVoucherCode(status.username)
        if (code.isEmpty()) return
        val prevCode = prefs.getString(KEY_ACTIVE_VOUCHER_CODE, "").orEmpty()
        val prevSame = prevCode == code
        val prevHadQuota = prevSame && prefs.getBoolean(KEY_ACTIVE_HAS_QUOTA, false)
        val hasQuota = if (status.remainBytesProvided) {
            status.hasDataQuota || status.remainBytes > 0L || (prevHadQuota && !status.hasUnlimitedDataExplicit)
        } else {
            prevHadQuota
        }
        val remainToStore = if (status.remainBytesProvided) {
            status.remainBytes.coerceAtLeast(0L)
        } else if (prevSame) {
            prefs.getLong(KEY_ACTIVE_REMAIN_BYTES, 0L).coerceAtLeast(0L)
        } else {
            0L
        }
        val hasTime = if (status.timeLeftProvided) {
            status.hasTimeLimit || status.timeLeftRaw.isNotBlank() || status.timeLeftSeconds > 0L
        } else {
            prevSame && prefs.getBoolean(KEY_ACTIVE_HAS_TIME, false)
        }
        val timeSecsToStore = if (status.timeLeftProvided) {
            status.timeLeftSeconds.coerceAtLeast(0L)
        } else if (prevSame) {
            prefs.getLong(KEY_ACTIVE_TIME_LEFT_SECS, 0L).coerceAtLeast(0L)
        } else {
            0L
        }
        prefs.edit()
            .putString(KEY_ACTIVE_VOUCHER_CODE, code)
            .putLong(KEY_ACTIVE_CONSUMED_BYTES, status.totalSessionBytes.coerceAtLeast(0L))
            .putLong(KEY_ACTIVE_REMAIN_BYTES, remainToStore)
            .putBoolean(KEY_ACTIVE_HAS_QUOTA, hasQuota)
            .putBoolean(KEY_ACTIVE_HAS_TIME, hasTime)
            .putLong(KEY_ACTIVE_TIME_LEFT_SECS, timeSecsToStore)
            .putLong(KEY_ACTIVE_UPDATED_AT, System.currentTimeMillis())
            .putBoolean(KEY_EXPLICIT_MANUAL_LOGOUT, false)
            .putBoolean(KEY_UNEXPECTED_DISCONNECT_HANDLED, false)
            .apply()
    }

    private fun clearActiveVoucherSnapshot(explicitManualLogout: Boolean) {
        prefs.edit()
            .remove(KEY_ACTIVE_VOUCHER_CODE)
            .remove(KEY_ACTIVE_CONSUMED_BYTES)
            .remove(KEY_ACTIVE_REMAIN_BYTES)
            .remove(KEY_ACTIVE_HAS_QUOTA)
            .remove(KEY_ACTIVE_HAS_TIME)
            .remove(KEY_ACTIVE_TIME_LEFT_SECS)
            .remove(KEY_ACTIVE_UPDATED_AT)
            .putBoolean(KEY_EXPLICIT_MANUAL_LOGOUT, explicitManualLogout)
            .putBoolean(KEY_UNEXPECTED_DISCONNECT_HANDLED, explicitManualLogout)
            .apply()
    }

    fun getLastActiveVoucherSnapshot(): ActiveVoucherSnapshot? {
        if (prefs.getBoolean(KEY_EXPLICIT_MANUAL_LOGOUT, false)) return null
        if (prefs.getBoolean(KEY_UNEXPECTED_DISCONNECT_HANDLED, false)) return null
        val code = prefs.getString(KEY_ACTIVE_VOUCHER_CODE, null)?.trim().orEmpty()
        if (code.isEmpty()) return null
        val updatedAt = prefs.getLong(KEY_ACTIVE_UPDATED_AT, 0L)
        if (updatedAt <= 0L) return null
        return ActiveVoucherSnapshot(
            voucherCode = code,
            consumedBytes = prefs.getLong(KEY_ACTIVE_CONSUMED_BYTES, 0L).coerceAtLeast(0L),
            remainBytes = prefs.getLong(KEY_ACTIVE_REMAIN_BYTES, 0L).coerceAtLeast(0L),
            hasDataQuota = prefs.getBoolean(KEY_ACTIVE_HAS_QUOTA, false),
            hasTimeLimit = prefs.getBoolean(KEY_ACTIVE_HAS_TIME, false),
            timeLeftSeconds = prefs.getLong(KEY_ACTIVE_TIME_LEFT_SECS, 0L).coerceAtLeast(0L),
            updatedAtMillis = updatedAt
        )
    }

    fun wasLastPollExplicitLogout(): Boolean = lastPollExplicitLogout

    fun getLastPollExpirationHint(): String? = lastPollExpirationHint

    fun markUnexpectedDisconnectHandled() {
        prefs.edit().putBoolean(KEY_UNEXPECTED_DISCONNECT_HANDLED, true).apply()
    }

    data class ActiveVoucherSnapshot(
        val voucherCode: String,
        val consumedBytes: Long,
        val remainBytes: Long,
        val hasDataQuota: Boolean,
        val hasTimeLimit: Boolean,
        val timeLeftSeconds: Long,
        val updatedAtMillis: Long
    )

    /**
     * Records a voucher inside Room `used_vouchers` and `used_voucher_sessions` ONLY after
     * hotspot authentication succeeds (`10.0.0.1`), deduplicated strictly by `sessionId`.
     */
    suspend fun recordVerifiedHotspotLogin(
        voucherCode: String,
        speedProfile: String,
        mac: String,
        sessionId: String
    ) = withContext(Dispatchers.IO) {
        val cleanCode = voucherCode.trim()
        val cleanSession = sessionId.trim()
        if (cleanCode.isEmpty() || cleanSession.isEmpty()) return@withContext

        if (syncDao.getUsedVoucherSessionById(cleanSession) != null) {
            return@withContext
        }

        val now = System.currentTimeMillis()
        val id = "uv_${UsageAnalyticsMath.sanitizeVoucherDocId(cleanCode)}"
        val existing = syncDao.getUsedVoucher(id)

        val updatedVoucher = if (existing == null) {
            UsedVoucherEntity(
                id = id,
                voucherCode = cleanCode,
                maskedCode = HybridSyncMath.maskUsedVoucherCode(cleanCode),
                packageName = speedProfile.ifBlank { "باقة نيترو" },
                speedProfile = speedProfile.ifBlank { "افتراضي" },
                status = UsedVoucherStatus.ACTIVE.name,
                firstLoginAtMillis = now,
                lastUsedAtMillis = now,
                totalBytesUsed = 0L,
                downloadBytesUsed = 0L,
                uploadBytesUsed = 0L,
                remainBytes = 0L,
                sessionsCount = 1
            )
        } else {
            existing.copy(
                speedProfile = speedProfile.ifBlank { existing.speedProfile },
                status = UsedVoucherStatus.ACTIVE.name,
                lastUsedAtMillis = now,
                sessionsCount = existing.sessionsCount + 1
            )
        }
        syncDao.upsertUsedVoucher(updatedVoucher)

        val sessionEntity = UsedVoucherSessionEntity(
            sessionId = cleanSession,
            voucherCode = cleanCode,
            speedProfile = speedProfile.ifBlank { "افتراضي" },
            loginAtMillis = now,
            endedAtMillis = null,
            bytesUsed = 0L,
            downloadBytes = 0L,
            uploadBytes = 0L,
            durationSeconds = 0L
        )
        syncDao.upsertUsedVoucherSession(sessionEntity)

        val uid = firebaseAuth.currentUser?.uid
        var customerName = ""
        if (uid != null) {
            val cust = syncDao.getLocalCustomer(uid)
            if (cust != null) {
                customerName = cust.fullName
                syncDao.upsertLocalCustomer(
                    cust.copy(
                        activeVoucher = cleanCode,
                        usedVouchersCount = syncDao.getUsedVouchers().size,
                        lastSyncedAtMillis = now
                    )
                )
            }
            val cleanLookup = HotspotLogic.normalizeCardInput(
                cleanCode,
                NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
            ).trim().uppercase()
            if (cleanLookup.isNotEmpty()) {
                val cKey = "${uid}__$cleanLookup"
                val prevCvu = syncDao.getCustomerVoucherUsage(cKey)
                syncDao.upsertCustomerVoucherUsage(
                    CustomerVoucherUsageEntity(
                        id = cKey,
                        uid = uid,
                        customerName = customerName,
                        voucherCode = cleanLookup,
                        maskedCode = prevCvu?.maskedCode?.ifBlank { null } ?: updatedVoucher.maskedCode,
                        packageName = updatedVoucher.packageName,
                        speedProfile = updatedVoucher.speedProfile,
                        status = updatedVoucher.status,
                        bytesUsed = maxOf(prevCvu?.bytesUsed ?: 0L, updatedVoucher.totalBytesUsed),
                        downloadBytes = maxOf(prevCvu?.downloadBytes ?: 0L, updatedVoucher.downloadBytesUsed),
                        uploadBytes = maxOf(prevCvu?.uploadBytes ?: 0L, updatedVoucher.uploadBytesUsed),
                        secondsUsed = prevCvu?.secondsUsed ?: 0L,
                        remainBytes = updatedVoucher.remainBytes,
                        sessionsCount = maxOf(prevCvu?.sessionsCount ?: 1, updatedVoucher.sessionsCount),
                        firstLoginAtMillis = prevCvu?.firstLoginAtMillis?.takeIf { it > 0L } ?: updatedVoucher.firstLoginAtMillis,
                        lastUsedAtMillis = now,
                        dailyBreakdownJson = prevCvu?.dailyBreakdownJson ?: "{}"
                    )
                )
            }
        }

        val payload = JSONObject().apply {
            if (!uid.isNullOrBlank()) put("uid", uid)
            if (customerName.isNotBlank()) put("customerName", customerName)
            put("voucher", JSONObject().apply {
                put("id", updatedVoucher.id)
                put("voucherCode", updatedVoucher.voucherCode)
                put("maskedCode", updatedVoucher.maskedCode)
                put("packageName", updatedVoucher.packageName)
                put("speedProfile", updatedVoucher.speedProfile)
                put("status", updatedVoucher.status)
                put("firstLoginAtMillis", updatedVoucher.firstLoginAtMillis)
                put("lastUsedAtMillis", updatedVoucher.lastUsedAtMillis)
                put("totalBytesUsed", updatedVoucher.totalBytesUsed)
                put("downloadBytesUsed", updatedVoucher.downloadBytesUsed)
                put("uploadBytesUsed", updatedVoucher.uploadBytesUsed)
                put("remainBytes", updatedVoucher.remainBytes)
                put("sessionsCount", updatedVoucher.sessionsCount)
            })
            put("session", JSONObject().apply {
                put("sessionId", sessionEntity.sessionId)
                put("voucherCode", sessionEntity.voucherCode)
                put("speedProfile", sessionEntity.speedProfile)
                put("loginAtMillis", sessionEntity.loginAtMillis)
                put("bytesUsed", sessionEntity.bytesUsed)
                put("durationSeconds", sessionEntity.durationSeconds)
            })
            if (mac.isNotBlank()) put("mac", mac)
        }
        hybridSyncRepository?.enqueueSyncEvent(
            eventType = SyncRelayEventType.VOUCHER_LOGIN_RECORDED,
            entityId = cleanSession,
            recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
            payload = payload
        )
    }

    suspend fun recordSessionTelemetry(
        voucherCode: String,
        bytesIn: Long,
        bytesOut: Long,
        remainBytes: Long,
        uptimeDuration: String,
        timeLeftDuration: String,
        mac: String = ""
    ) = withContext(Dispatchers.IO) {
        if (voucherCode.isBlank()) return@withContext
        val status = MikrotikApiStatus(
            loggedIn = true,
            username = voucherCode.trim(),
            mac = mac,
            bytesIn = bytesIn,
            bytesOut = bytesOut,
            remainBytes = remainBytes,
            uptimeRaw = uptimeDuration,
            uptimeSeconds = UsageAnalyticsMath.parseFlexibleDuration(uptimeDuration),
            timeLeftRaw = timeLeftDuration,
            timeLeftSeconds = UsageAnalyticsMath.parseFlexibleDuration(timeLeftDuration)
        )
        _liveRouterStatus.value = status
        applyStatusAndPersist(status)
    }

    private suspend fun applyStatusAndPersist(status: MikrotikApiStatus) {
        val previousCheckpoint = loadCheckpoint()
        val delta = UsageAnalyticsMath.computeUsageDelta(
            previous = previousCheckpoint,
            currentVoucher = status.username,
            currentTotalBytes = status.totalSessionBytes,
            currentUptimeSeconds = status.uptimeSeconds
        )
        saveCheckpoint(delta.nextCheckpoint)

        val today = UsageAnalyticsMath.formatDateYmd()
        val existingToday = dailyUsageDao.getByDate(today)
        val nextBytes = (existingToday?.bytesUsed ?: 0L) + delta.deltaBytes
        val nextSeconds = (existingToday?.secondsUsed ?: 0L) + delta.deltaSeconds
        val totalDl = status.bytesIn.coerceAtLeast(0L)
        val totalUl = status.bytesOut.coerceAtLeast(0L)
        val existingDl = existingToday?.downloadBytes ?: 0L
        val existingUl = existingToday?.uploadBytes ?: 0L
        val ratioDl = if (totalDl + totalUl > 0L) {
            (delta.deltaBytes * totalDl) / (totalDl + totalUl)
        } else {
            delta.deltaBytes
        }
        val ratioUl = (delta.deltaBytes - ratioDl).coerceAtLeast(0L)

        val now = System.currentTimeMillis()
        val entity = DailyUsageEntity(
            date = today,
            voucherCode = status.username,
            bytesUsed = nextBytes,
            secondsUsed = nextSeconds,
            downloadBytes = existingDl + ratioDl,
            uploadBytes = existingUl + ratioUl,
            remainBytes = status.remainBytes,
            timeLeftSeconds = status.timeLeftSeconds,
            mac = status.mac.ifBlank { existingToday?.mac.orEmpty() },
            updatedAtMillis = now
        )
        dailyUsageDao.upsert(entity)

        // Update verified used voucher usage in Room
        val uvId = "uv_${UsageAnalyticsMath.sanitizeVoucherDocId(status.username)}"
        val existingUv = syncDao.getUsedVoucher(uvId)
        val hasFiniteQuota = status.hasDataQuota && !status.hasUnlimitedDataExplicit
        val nextStatus = if (hasFiniteQuota && status.remainBytes == 0L && delta.deltaBytes > 0L) {
            UsedVoucherStatus.EXHAUSTED.name
        } else {
            UsedVoucherStatus.ACTIVE.name
        }
        existingUv?.let { uv ->
            syncDao.upsertUsedVoucher(
                uv.copy(
                    status = nextStatus,
                    lastUsedAtMillis = now,
                    totalBytesUsed = uv.totalBytesUsed + delta.deltaBytes,
                    downloadBytesUsed = uv.downloadBytesUsed + ratioDl,
                    uploadBytesUsed = uv.uploadBytesUsed + ratioUl,
                    remainBytes = status.remainBytes
                )
            )
        }

        val currentUid = firebaseAuth.currentUser?.uid
        val cleanLookup = HotspotLogic.normalizeCardInput(
            status.username,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim().uppercase()
        if (!currentUid.isNullOrBlank() && cleanLookup.isNotEmpty()) {
            val cKey = "${currentUid}__$cleanLookup"
            val prevCvu = syncDao.getCustomerVoucherUsage(cKey)
            val cust = syncDao.getLocalCustomer(currentUid)
            val merged = HybridSyncMath.mergeDailyBreakdownJson(
                existingJson = prevCvu?.dailyBreakdownJson.orEmpty(),
                dateKey = today,
                bytesUsed = entity.bytesUsed,
                secondsUsed = entity.secondsUsed,
                downloadBytes = entity.downloadBytes,
                uploadBytes = entity.uploadBytes
            )
            syncDao.upsertCustomerVoucherUsage(
                CustomerVoucherUsageEntity(
                    id = cKey,
                    uid = currentUid,
                    customerName = cust?.fullName ?: prevCvu?.customerName.orEmpty(),
                    voucherCode = cleanLookup,
                    maskedCode = prevCvu?.maskedCode?.ifBlank { null } ?: HybridSyncMath.maskUsedVoucherCode(cleanLookup),
                    packageName = prevCvu?.packageName?.ifBlank { null } ?: existingUv?.packageName ?: "باقة نيترو",
                    speedProfile = prevCvu?.speedProfile?.ifBlank { null } ?: existingUv?.speedProfile ?: "—",
                    status = nextStatus,
                    bytesUsed = merged.bytesUsed,
                    downloadBytes = merged.downloadBytes,
                    uploadBytes = merged.uploadBytes,
                    secondsUsed = merged.secondsUsed,
                    remainBytes = status.remainBytes,
                    sessionsCount = maxOf(prevCvu?.sessionsCount ?: 1, existingUv?.sessionsCount ?: 1),
                    firstLoginAtMillis = prevCvu?.firstLoginAtMillis?.takeIf { it > 0L } ?: now,
                    lastUsedAtMillis = now,
                    dailyBreakdownJson = merged.json
                )
            )
        }

        // Automatically detect and save WIN... gift vouchers in local Voucher Vault
        if (UsageAnalyticsMath.isWinGiftVoucher(status.username)) {
            voucherVaultRepository.autoSaveIfWinVoucher(
                rawText = status.username,
                remainBytes = status.remainBytes,
                timeLeft = status.timeLeftRaw
            )
        }

        if (delta.voucherSwitched || delta.deltaBytes >= 65_536L || (now - lastRelayPushAtMillis) >= 60_000L) {
            lastRelayPushAtMillis = now
            enqueueDailyUsageRelay(entity, hasFiniteQuota)
        }
    }

    suspend fun syncTodayToCloud() = withContext(Dispatchers.IO) {
        val today = UsageAnalyticsMath.formatDateYmd()
        val local = dailyUsageDao.getByDate(today) ?: return@withContext
        enqueueDailyUsageRelay(local)
        hybridSyncRepository?.runManualSync()
    }

    private suspend fun enqueueDailyUsageRelay(
        entity: DailyUsageEntity,
        hasDataQuota: Boolean = (liveRouterStatus.value?.let {
            it.hasDataQuota && !it.hasUnlimitedDataExplicit
        } ?: (entity.remainBytes > 0L))
    ) {
        val user = firebaseAuth.currentUser ?: return
        if (!user.isEmailVerified) return
        val custName = syncDao.getLocalCustomer(user.uid)?.fullName.orEmpty()
        val payload = JSONObject().apply {
            put("uid", user.uid)
            if (custName.isNotBlank()) put("customerName", custName)
            put("date", entity.date)
            put("voucherCode", entity.voucherCode.take(64))
            put("bytesUsed", entity.bytesUsed.coerceAtLeast(0L))
            put("secondsUsed", entity.secondsUsed.coerceAtLeast(0L))
            put("downloadBytes", entity.downloadBytes.coerceAtLeast(0L))
            put("uploadBytes", entity.uploadBytes.coerceAtLeast(0L))
            put("remainBytes", entity.remainBytes.coerceAtLeast(0L))
            put("hasDataQuota", hasDataQuota)
            put("timeLeftSeconds", entity.timeLeftSeconds.coerceAtLeast(0L))
            put("mac", entity.mac.take(64))
        }
        hybridSyncRepository?.enqueueSyncEvent(
            eventType = SyncRelayEventType.DAILY_USAGE_DELTA,
            entityId = "${user.uid}_${entity.date}",
            recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
            payload = payload
        )
        _lastSyncMillis.value = System.currentTimeMillis()
    }

    private fun loadCheckpoint(): UsageDeltaCheckpoint? {
        val voucher = prefs.getString(KEY_LAST_VOUCHER, null)?.trim().orEmpty()
        if (voucher.isEmpty()) return null
        val bytes = prefs.getLong(KEY_LAST_BYTES, 0L)
        val secs = prefs.getLong(KEY_LAST_SECONDS, 0L)
        return UsageDeltaCheckpoint(
            voucherCode = voucher,
            lastTotalBytes = bytes,
            lastUptimeSeconds = secs
        )
    }

    private fun saveCheckpoint(checkpoint: UsageDeltaCheckpoint) {
        prefs.edit()
            .putString(KEY_LAST_VOUCHER, checkpoint.voucherCode)
            .putLong(KEY_LAST_BYTES, checkpoint.lastTotalBytes)
            .putLong(KEY_LAST_SECONDS, checkpoint.lastUptimeSeconds)
            .apply()
    }

    companion object {
        private const val MIKROTIK_STATUS_URL = "http://10.0.0.1/api_status.html"
        private const val DEFAULT_POLL_INTERVAL_MS = 5_000L
        private const val PREFS_NAME = "nitro_mikrotik_usage_checkpoint"
        private const val KEY_LAST_VOUCHER = "last_voucher"
        private const val KEY_LAST_BYTES = "last_total_bytes"
        private const val KEY_LAST_SECONDS = "last_uptime_seconds"
        private const val KEY_ACTIVE_VOUCHER_CODE = "active_snap_voucher_code"
        private const val KEY_ACTIVE_CONSUMED_BYTES = "active_snap_consumed_bytes"
        private const val KEY_ACTIVE_REMAIN_BYTES = "active_snap_remain_bytes"
        private const val KEY_ACTIVE_HAS_QUOTA = "active_snap_has_quota"
        private const val KEY_ACTIVE_HAS_TIME = "active_snap_has_time"
        private const val KEY_ACTIVE_TIME_LEFT_SECS = "active_snap_time_left_secs"
        private const val KEY_ACTIVE_UPDATED_AT = "active_snap_updated_at"
        private const val KEY_EXPLICIT_MANUAL_LOGOUT = "active_snap_explicit_manual_logout"
        private const val KEY_UNEXPECTED_DISCONNECT_HANDLED = "active_snap_disconnect_handled"
    }
}
