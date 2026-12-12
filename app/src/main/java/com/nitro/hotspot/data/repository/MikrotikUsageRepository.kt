package com.nitro.hotspot.data.repository

import android.content.Context
import android.content.SharedPreferences
import com.google.firebase.auth.FirebaseAuth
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
    private var hybridSyncRepository: HybridSyncRepository? = null
    @Volatile
    private var lastRelayPushAtMillis: Long = 0L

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
        hybridSyncRepository = repo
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

    suspend fun pollRouterStatusOnce(): MikrotikApiStatus? = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(MIKROTIK_STATUS_URL)
            .get()
            .build()

        val parsed: MikrotikApiStatus? = try {
            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    null
                } else {
                    val raw = response.body?.string().orEmpty()
                    UsageAnalyticsMath.parseMikrotikApiStatusJson(raw)
                }
            }
        } catch (_: Exception) {
            null
        }

        if (parsed == null) {
            _routerReachable.value = false
            return@withContext null
        }

        _routerReachable.value = true
        _liveRouterStatus.value = parsed

        if (parsed.loggedIn && parsed.username.isNotBlank()) {
            applyStatusAndPersist(parsed)
        }

        parsed
    }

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
        val nextStatus = if (status.remainBytes == 0L && delta.deltaBytes > 0L) {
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
            enqueueDailyUsageRelay(entity)
        }
    }

    suspend fun syncTodayToCloud() = withContext(Dispatchers.IO) {
        val today = UsageAnalyticsMath.formatDateYmd()
        val local = dailyUsageDao.getByDate(today) ?: return@withContext
        enqueueDailyUsageRelay(local)
        hybridSyncRepository?.runManualSync()
    }

    private suspend fun enqueueDailyUsageRelay(entity: DailyUsageEntity) {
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
    }
}
