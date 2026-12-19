package com.nitro.hotspot.data.repository

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Source
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.AggregatedUsageSummaryEntity
import com.nitro.hotspot.data.local.CustomerTombstoneEntity
import com.nitro.hotspot.data.local.CustomerVoucherUsageEntity
import com.nitro.hotspot.data.local.DailyUsageDao
import com.nitro.hotspot.data.local.DailyUsageEntity
import com.nitro.hotspot.data.local.DbOperationLogEntity
import com.nitro.hotspot.data.local.LocalCustomerEntity
import com.nitro.hotspot.data.local.LocalSupportMessageEntity
import com.nitro.hotspot.data.local.LocalSupportThreadEntity
import com.nitro.hotspot.data.local.NitroLocalSettingEntity
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.local.ProcessedSyncEventEntity
import com.nitro.hotspot.data.local.SyncOutboxEntity
import com.nitro.hotspot.data.local.UsedVoucherEntity
import com.nitro.hotspot.data.local.UsedVoucherSessionEntity
import com.nitro.hotspot.data.local.UserMyPrizeEntity
import com.nitro.hotspot.data.local.WheelWinnerEntity
import com.nitro.hotspot.data.local.WinnerTombstoneEntity
import com.nitro.hotspot.data.model.ClientSyncReport
import com.nitro.hotspot.data.model.RelayMonitorSummary
import com.nitro.hotspot.data.model.SyncRelayEnvelope
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.SyncRelayLifecycleStatus
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.data.model.WinnerCloudDeleteStatus
import com.nitro.hotspot.data.model.WinnerTombstoneRecord
import com.nitro.hotspot.security.NitroKeystoreManager
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.NormalizeInputOptions
import com.nitro.hotspot.utils.UsageAnalyticsMath
import java.nio.charset.StandardCharsets
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

data class CloudWinnerDeleteReport(
    val deletedDocsCount: Int,
    val confirmedIdsCount: Int,
    val pendingIdsCount: Int,
    val failedIdsCount: Int,
    val isOnline: Boolean
)

/**
 * Hybrid Real-Time Sync Repository:
 * - Room (local DB) is the permanent store on MT's device (Master DB) and subscriber's own device.
 * - Cloud Firestore `/sync_relay/{eventId}` is strictly a temporary transport buffer deleted immediately upon ACK_SAVED.
 * - Zero raw hotspot passwords, zero unencrypted prize codes, zero admin secrets leave the device in `sync_relay`.
 */
class HybridSyncRepository(
    context: Context,
    private val syncDao: NitroLocalSyncDao,
    private val dailyUsageDao: DailyUsageDao,
    private val authRepository: AuthRepository,
    private val networkMonitorRepository: NetworkMonitorRepository,
    private val voucherVaultRepository: VoucherVaultRepository
) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val firebaseAuth: FirebaseAuth by lazy { FirebaseAuth.getInstance() }
    private val firestore: FirebaseFirestore by lazy {
        val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
        val app = FirebaseApp.getInstance()
        if (dbId.isNotEmpty() && dbId != "(default)") {
            FirebaseFirestore.getInstance(app, dbId)
        } else {
            FirebaseFirestore.getInstance(app)
        }
    }

    private var incomingRelayListener: ListenerRegistration? = null
    private var outgoingAckListener: ListenerRegistration? = null
    private val pullMutex = Mutex()
    private val pushMutex = Mutex()

    private val _syncReport = MutableStateFlow(ClientSyncReport())
    val syncReport: StateFlow<ClientSyncReport> = _syncReport.asStateFlow()

    val pendingOutboxCountFlow: Flow<Int> =
        syncDao.observeOutbox().map { items -> items.count { !it.synced } }

    init {
        firebaseAuth.addAuthStateListener { auth ->
            val user = auth.currentUser
            if (user != null && user.isEmailVerified) {
                startLiveRelayListeners()
            } else {
                stopLiveRelayListeners()
            }
        }
        scope.launch {
            // Re-subscribe live relay listeners whenever verified admin privilege resolves asynchronously
            authRepository.isVerifiedAdmin
                .drop(1)
                .distinctUntilChanged()
                .collect {
                    val user = firebaseAuth.currentUser
                    if (user != null && user.isEmailVerified) {
                        startLiveRelayListeners()
                        if (networkMonitorRepository.isCurrentlyConnected()) {
                            runManualSync()
                        }
                    }
                }
        }
        scope.launch {
            refreshReportFromLocal()
            networkMonitorRepository.isOnlineFlow.collect { online ->
                _syncReport.value = _syncReport.value.copy(isOnline = online)
                if (online && firebaseAuth.currentUser?.isEmailVerified == true) {
                    runManualSync()
                }
            }
        }
    }

    suspend fun getActiveResetEpoch(): Long =
        syncDao.getSetting(KEY_RESET_EPOCH)?.toLongOrNull() ?: 0L

    suspend fun setActiveResetEpoch(epoch: Long) {
        syncDao.setSetting(NitroLocalSettingEntity(KEY_RESET_EPOCH, epoch.coerceAtLeast(0L).toString()))
    }

    suspend fun getRelayTtlHours(): Int =
        syncDao.getSetting(KEY_RELAY_TTL_HOURS)?.toIntOrNull()?.coerceIn(1, 168)
            ?: HybridSyncMath.DEFAULT_RELAY_TTL_HOURS

    suspend fun setRelayTtlHours(hours: Int) {
        syncDao.setSetting(
            NitroLocalSettingEntity(KEY_RELAY_TTL_HOURS, hours.coerceIn(1, 168).toString())
        )
    }

    private suspend fun nextSequenceNumber(): Long {
        val prev = syncDao.getSetting(KEY_SYNC_SEQ)?.toLongOrNull() ?: 0L
        val next = prev + 1L
        syncDao.setSetting(NitroLocalSettingEntity(KEY_SYNC_SEQ, next.toString()))
        return next
    }

    suspend fun enqueueSyncEvent(
        eventType: SyncRelayEventType,
        entityId: String,
        recipientUid: String,
        payload: JSONObject
    ) = withContext(Dispatchers.IO) {
        // Strip sensitive secrets before persisting outbox payload
        payload.remove("password")
        if (eventType != SyncRelayEventType.PRIZE_ASSIGNMENT &&
            eventType != SyncRelayEventType.MY_PRIZE_DELIVERED
        ) {
            payload.remove("freeVoucher")
            payload.remove("prizeCode")
        }
        payload.remove("encryptedCode")
        payload.remove("codeEncrypted")

        val eventId = "evt_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}"
        val safeTarget = recipientUid.ifBlank { MT_ADMIN_RECIPIENT }
        val safePayloadJson = compactRelayJson(payload)
        syncDao.upsertOutboxItem(
            SyncOutboxEntity(
                eventId = eventId,
                eventType = eventType.name,
                entityId = entityId.take(120),
                recipientUid = safeTarget,
                payloadJson = safePayloadJson,
                createdAtMillis = System.currentTimeMillis(),
                synced = false,
                attempts = 0,
                lastError = null
            )
        )
        refreshReportFromLocal(SyncRelayLifecycleStatus.LOCAL_SAVED)

        if (networkMonitorRepository.isCurrentlyConnected() &&
            firebaseAuth.currentUser?.isEmailVerified == true
        ) {
            scope.launch { runManualSync() }
        }
    }

    suspend fun syncRemoteResetEpoch(): Long = withContext(Dispatchers.IO) {
        val localEpoch = getActiveResetEpoch()
        return@withContext try {
            val snap = firestore.collection(SYNC_META_COLLECTION)
                .document("reset_epoch")
                .get(Source.SERVER)
                .await()
            val remoteEpoch = snap.getLong("epoch") ?: 0L
            if (remoteEpoch > localEpoch) {
                setActiveResetEpoch(remoteEpoch)
                remoteEpoch
            } else {
                localEpoch
            }
        } catch (_: Exception) {
            localEpoch
        }
    }

    suspend fun publishResetEpochToCloud(mtUid: String, newEpoch: Long) = withContext(Dispatchers.IO) {
        firestore.collection(SYNC_META_COLLECTION)
            .document("reset_epoch")
            .set(
                mapOf(
                    "epoch" to newEpoch.coerceAtLeast(0L),
                    "updatedAt" to FieldValue.serverTimestamp(),
                    "updatedByUid" to mtUid
                )
            )
            .await()
    }

    fun startLiveRelayListeners() {
        stopLiveRelayListeners()
        val user = firebaseAuth.currentUser ?: return
        if (!user.isEmailVerified) return

        val isAdmin = authRepository.isVerifiedAdmin.value
        val recipientKey = if (isAdmin) MT_ADMIN_RECIPIENT else user.uid

        incomingRelayListener = firestore.collection(SYNC_RELAY_COLLECTION)
            .whereEqualTo("recipientUid", recipientKey)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    Log.w(TAG, "Relay listener error: ${err.message}")
                    return@addSnapshotListener
                }
                if (snap == null || snap.metadata.isFromCache) return@addSnapshotListener
                if (!snap.isEmpty) {
                    scope.launch { pullAndAckIncomingRelayEvents() }
                }
            }

        outgoingAckListener = firestore.collection(SYNC_RELAY_COLLECTION)
            .whereEqualTo("senderUid", user.uid)
            .whereEqualTo("deliveryStatus", "ACK_SAVED")
            .addSnapshotListener { snap, _ ->
                if (snap == null || snap.metadata.isFromCache) return@addSnapshotListener
                for (doc in snap.documents) {
                    scope.launch {
                        runCatching {
                            firestore.collection(SYNC_RELAY_COLLECTION).document(doc.id).delete().await()
                            syncDao.deleteOutboxItem(doc.id)
                        }
                    }
                }
            }
    }

    fun stopLiveRelayListeners() {
        incomingRelayListener?.remove()
        incomingRelayListener = null
        outgoingAckListener?.remove()
        outgoingAckListener = null
    }

    suspend fun runManualSync(): ClientSyncReport = withContext(Dispatchers.IO) {
        val user = firebaseAuth.currentUser
        if (user == null || !user.isEmailVerified) {
            val pending = syncDao.getPendingOutbox().size
            val report = ClientSyncReport(
                lastSyncedAtMillis = syncDao.getSetting(KEY_LAST_SYNCED_AT)?.toLongOrNull(),
                pendingCount = pending,
                isOnline = networkMonitorRepository.isCurrentlyConnected(),
                latestStatus = SyncRelayLifecycleStatus.LOCAL_SAVED,
                lastError = "يرجى تسجيل الدخول بحساب مفعّل للمزامنة"
            )
            _syncReport.value = report
            return@withContext report
        }

        if (!networkMonitorRepository.isCurrentlyConnected()) {
            val pending = syncDao.getPendingOutbox().size
            val report = ClientSyncReport(
                lastSyncedAtMillis = syncDao.getSetting(KEY_LAST_SYNCED_AT)?.toLongOrNull(),
                failedCount = pending,
                pendingCount = pending,
                isOnline = false,
                latestStatus = if (pending > 0) SyncRelayLifecycleStatus.LOCAL_SAVED else SyncRelayLifecycleStatus.FAILED,
                lastError = "لا يوجد اتصال بالشبكة حالياً — التغييرات محفوظة محلياً وستُرسل فور عودة الاتصال."
            )
            _syncReport.value = report
            return@withContext report
        }

        _syncReport.value = _syncReport.value.copy(
            isOnline = true,
            latestStatus = SyncRelayLifecycleStatus.SENDING,
            lastError = null
        )

        var pendingCloudDeleteRetryFailures = 0
        var remoteTombstonesPulled = 0
        if (authRepository.isVerifiedAdmin.value) {
            val retryReport = processPendingWinnerCloudDeletions(user.uid)
            pendingCloudDeleteRetryFailures = retryReport.failedIdsCount
            remoteTombstonesPulled = pullRemoteWinnerTombstones()
        }

        val (sentCount, pushFailed, lastError) = pushPendingOutboxInternal(user.uid)
        val (receivedCount, pullFailed) = pullAndAckIncomingRelayEvents()
        val remaining = syncDao.getPendingOutbox().size
        val totalFailed = pushFailed + pullFailed + pendingCloudDeleteRetryFailures
        val now = System.currentTimeMillis()
        if (totalFailed == 0) {
            syncDao.setSetting(NitroLocalSettingEntity(KEY_LAST_SYNCED_AT, now.toString()))
        }

        val totalReceived = receivedCount + remoteTombstonesPulled
        val finalStatus = when {
            totalFailed > 0 -> SyncRelayLifecycleStatus.FAILED
            totalReceived > 0 || sentCount > 0 || remaining == 0 -> SyncRelayLifecycleStatus.SYNCED
            else -> SyncRelayLifecycleStatus.LOCAL_SAVED
        }

        val report = ClientSyncReport(
            lastSyncedAtMillis = syncDao.getSetting(KEY_LAST_SYNCED_AT)?.toLongOrNull(),
            sentCount = sentCount,
            receivedCount = totalReceived,
            failedCount = totalFailed,
            pendingCount = remaining,
            isOnline = true,
            latestStatus = finalStatus,
            lastError = lastError
        )
        _syncReport.value = report
        report
    }

    private suspend fun pushPendingOutboxInternal(senderUid: String): Triple<Int, Int, String?> =
        pushMutex.withLock {
            val pending = syncDao.getPendingOutbox()
            if (pending.isEmpty()) return@withLock Triple(0, 0, null)

            val deviceId = NitroKeystoreManager.getOrCreateDeviceId(appContext)
            val activeEpoch = syncRemoteResetEpoch()
            val ttlHours = getRelayTtlHours()

            var sentCount = 0
            var failedCount = 0
            var lastError: String? = null

            for (item in pending) {
                val seq = nextSequenceNumber()
                val safeId = item.eventId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(120)
                val expiresAt = Timestamp(java.util.Date(System.currentTimeMillis() + ttlHours * 3_600_000L))
                try {
                    firestore.collection(SYNC_RELAY_COLLECTION)
                        .document(safeId)
                        .set(
                            mapOf(
                                "eventId" to safeId,
                                "senderUid" to senderUid,
                                "senderDeviceId" to deviceId,
                                "recipientUid" to item.recipientUid,
                                "recipientDeviceId" to "",
                                "eventType" to item.eventType,
                                "entityId" to item.entityId,
                                "schemaVersion" to 1,
                                "sequenceNumber" to seq,
                                "resetEpoch" to activeEpoch,
                                "payload" to item.payloadJson,
                                "createdAt" to FieldValue.serverTimestamp(),
                                "expiresAt" to expiresAt,
                                "deliveryStatus" to "SENT_TO_RELAY",
                                "acknowledgedAt" to null,
                                "acknowledgedByUid" to null
                            )
                        )
                        .await()
                    syncDao.markOutboxSynced(item.eventId)
                    sentCount++
                    _syncReport.value = _syncReport.value.copy(
                        latestStatus = SyncRelayLifecycleStatus.SENT_TO_FIRESTORE
                    )
                } catch (e: Exception) {
                    val msg = e.message ?: "تعذر الإرسال إلى وسيط المزامنة"
                    syncDao.markOutboxFailed(item.eventId, msg)
                    failedCount++
                    lastError = msg
                    _syncReport.value = _syncReport.value.copy(
                        latestStatus = SyncRelayLifecycleStatus.FAILED,
                        lastError = msg
                    )
                }
            }
            Triple(sentCount, failedCount, lastError)
        }

    private fun compactRelayJson(payload: JSONObject, maxBytes: Int = 32_000): String {
        val rawStr = payload.toString()
        if (rawStr.toByteArray(StandardCharsets.UTF_8).size <= maxBytes) return rawStr
        val clone = JSONObject(rawStr)
        clone.remove("avatarData")
        val dailyArr = clone.optJSONArray("dailyRecords")
        if (dailyArr != null && dailyArr.length() > 14) {
            val trimmed = JSONArray()
            for (i in (dailyArr.length() - 14) until dailyArr.length()) {
                trimmed.put(dailyArr.get(i))
            }
            clone.put("dailyRecords", trimmed)
        }
        clone.put("_truncated", true)
        var out = clone.toString()
        if (out.toByteArray(StandardCharsets.UTF_8).size <= maxBytes) return out

        clone.remove("dailyRecords")
        val keys = mutableListOf<String>()
        clone.keys().forEach { keys.add(it) }
        for (k in keys) {
            val v = clone.opt(k)
            if (v is String && v.length > 1024) {
                clone.put(k, v.take(1024))
            } else if (k == "message" && v is JSONObject) {
                val msgText = v.optString("text")
                if (msgText.length > 2048) v.put("text", msgText.take(2048))
            }
        }
        out = clone.toString()
        if (out.toByteArray(StandardCharsets.UTF_8).size <= maxBytes) return out

        val minimal = JSONObject().apply { put("_truncated", true) }
        for (idKey in listOf("uid", "id", "threadUid", "winId", "action", "date", "voucherCode")) {
            if (clone.has(idKey)) {
                minimal.put(idKey, clone.optString(idKey).take(128))
            }
        }
        return minimal.toString()
    }

    suspend fun pullAndAckIncomingRelayEvents(): Pair<Int, Int> = withContext(Dispatchers.IO) {
        pullMutex.withLock {
            val user = firebaseAuth.currentUser ?: return@withLock (0 to 0)
            if (!user.isEmailVerified) return@withLock (0 to 0)

        val isAdmin = authRepository.isVerifiedAdmin.value
        val recipientKey = if (isAdmin) MT_ADMIN_RECIPIENT else user.uid
        val activeEpoch = syncRemoteResetEpoch()
        val processedSet = syncDao.getProcessedEventIds().toMutableSet()

        val snap = try {
            firestore.collection(SYNC_RELAY_COLLECTION)
                .whereEqualTo("recipientUid", recipientKey)
                .get(Source.SERVER)
                .await()
        } catch (_: Exception) {
            return@withLock (0 to 1)
        }

        if (snap.metadata.isFromCache && snap.isEmpty) return@withLock (0 to 0)

        var received = 0
        var failed = 0
        val localDeviceId = NitroKeystoreManager.getOrCreateDeviceId(appContext)

        for (doc in snap.documents) {
            val senderUid = doc.getString("senderUid").orEmpty()
            val senderDeviceId = doc.getString("senderDeviceId").orEmpty()
            if (senderUid == user.uid && senderDeviceId == localDeviceId) continue

            val eventType = runCatching {
                SyncRelayEventType.valueOf(doc.getString("eventType") ?: "CUSTOMER_UPSERT")
            }.getOrDefault(SyncRelayEventType.CUSTOMER_UPSERT)

            val createdMs = doc.getTimestamp("createdAt")?.toDate()?.time ?: System.currentTimeMillis()
            val expiresMs = doc.getTimestamp("expiresAt")?.toDate()?.time ?: (createdMs + 86_400_000L)

            val env = SyncRelayEnvelope(
                eventId = doc.getString("eventId") ?: doc.id,
                senderUid = senderUid,
                senderDeviceId = senderDeviceId,
                recipientUid = doc.getString("recipientUid") ?: recipientKey,
                eventType = eventType,
                entityId = doc.getString("entityId") ?: doc.id,
                schemaVersion = (doc.getLong("schemaVersion") ?: 1L).toInt(),
                sequenceNumber = doc.getLong("sequenceNumber") ?: 0L,
                resetEpoch = doc.getLong("resetEpoch") ?: 0L,
                payloadJson = doc.getString("payload") ?: "{}",
                createdAtMillis = createdMs,
                expiresAtMillis = expiresMs,
                deliveryStatus = doc.getString("deliveryStatus") ?: "SENT_TO_RELAY"
            )

            _syncReport.value = _syncReport.value.copy(
                latestStatus = SyncRelayLifecycleStatus.RECEIVED_BY_TARGET
            )

            val decision = HybridSyncMath.shouldAcceptIncomingRelayEvent(
                event = env,
                activeResetEpoch = activeEpoch,
                processedEventIds = processedSet
            )

            if (!decision.accept) {
                runCatching {
                    firestore.collection(SYNC_RELAY_COLLECTION).document(env.eventId).delete().await()
                }
                continue
            }

            try {
                applyIncomingEnvelopeLocally(env, user.uid)
                syncDao.recordProcessedEvent(
                    ProcessedSyncEventEntity(env.eventId, System.currentTimeMillis())
                )
                processedSet.add(env.eventId)
                _syncReport.value = _syncReport.value.copy(
                    latestStatus = SyncRelayLifecycleStatus.SAVED_LOCALLY_AT_TARGET
                )

                runCatching {
                    firestore.collection(SYNC_RELAY_COLLECTION)
                        .document(env.eventId)
                        .update(
                            mapOf(
                                "deliveryStatus" to "ACK_SAVED",
                                "acknowledgedAt" to FieldValue.serverTimestamp(),
                                "acknowledgedByUid" to user.uid
                            )
                        )
                        .await()
                }
                firestore.collection(SYNC_RELAY_COLLECTION)
                    .document(env.eventId)
                    .delete()
                    .await()
                received++
            } catch (e: JSONException) {
                // Quarantine poison-pill corrupt JSON payload so future sync passes never wedge
                Log.w(TAG, "Quarantining malformed sync_relay payload ${env.eventId}: ${e.message}")
                runCatching {
                    syncDao.recordProcessedEvent(
                        ProcessedSyncEventEntity(env.eventId, System.currentTimeMillis())
                    )
                    processedSet.add(env.eventId)
                    firestore.collection(SYNC_RELAY_COLLECTION)
                        .document(env.eventId)
                        .delete()
                        .await()
                }
            } catch (e: Exception) {
                Log.w(TAG, "Failed to apply incoming event ${env.eventId}: ${e.message}")
                failed++
            }
        }

        if (received > 0) {
            _syncReport.value = _syncReport.value.copy(
                latestStatus = SyncRelayLifecycleStatus.SYNCED,
                receivedCount = received
            )
        }
        received to failed
        }
    }

    private suspend fun applyIncomingEnvelopeLocally(env: SyncRelayEnvelope, currentUserUid: String) {
        val json = JSONObject(env.payloadJson)
        val now = System.currentTimeMillis()
        when (env.eventType) {
            SyncRelayEventType.CUSTOMER_UPSERT -> {
                val uid = json.optString("uid").ifBlank { env.senderUid }
                if (uid.isBlank()) return
                val existing = syncDao.getLocalCustomer(uid)
                val fullName = json.optString("fullName", existing?.fullName.orEmpty())
                val activeVoucher = json.optString("activeVoucher", existing?.activeVoucher.orEmpty())
                val bytesUsedTotal = json.optLong("bytesUsedTotal", existing?.bytesUsedTotal ?: 0L)
                val remainBytesTotal = json.optLong("remainBytesTotal", existing?.remainBytesTotal ?: 0L)
                syncDao.upsertLocalCustomer(
                    LocalCustomerEntity(
                        uid = uid,
                        fullName = fullName,
                        email = json.optString("email", existing?.email.orEmpty()),
                        phone = json.optString("phone", existing?.phone.orEmpty()),
                        avatarData = json.optString("avatarData", existing?.avatarData.orEmpty()),
                        role = json.optString("role", existing?.role ?: "user"),
                        isDeleted = json.optBoolean("isDeleted", existing?.isDeleted ?: false),
                        remainingAttempts = json.optInt("remainingAttempts", existing?.remainingAttempts ?: 3),
                        totalAttempts = json.optInt("totalAttempts", existing?.totalAttempts ?: 3),
                        activeVoucher = activeVoucher,
                        bytesUsedTotal = bytesUsedTotal,
                        remainBytesTotal = remainBytesTotal,
                        usedVouchersCount = json.optInt("usedVouchersCount", existing?.usedVouchersCount ?: 0),
                        createdAtMillis = json.optLong("createdAtMillis", existing?.createdAtMillis ?: now),
                        lastSyncedAtMillis = now,
                        syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                    )
                )
                if (activeVoucher.isNotBlank() && activeVoucher != "—") {
                    upsertCustomerVoucherUsageInternal(
                        uid = uid,
                        customerName = fullName,
                        rawVoucherCode = activeVoucher,
                        status = UsedVoucherStatus.ACTIVE.name,
                        bytesUsed = bytesUsedTotal,
                        remainBytes = remainBytesTotal,
                        lastUsedAtMillis = now
                    )
                }
            }

            SyncRelayEventType.DAILY_USAGE_DELTA -> {
                val date = json.optString("date")
                if (date.isBlank()) return
                val voucherCode = json.optString("voucherCode")
                val bytesUsed = json.optLong("bytesUsed", 0L).coerceAtLeast(0L)
                val secondsUsed = json.optLong("secondsUsed", 0L).coerceAtLeast(0L)
                val dl = json.optLong("downloadBytes", bytesUsed)
                val ul = json.optLong("uploadBytes", 0L)
                val remainBytes = json.optLong("remainBytes", 0L)
                val local = dailyUsageDao.getByDate(date)
                dailyUsageDao.upsert(
                    DailyUsageEntity(
                        date = date,
                        voucherCode = voucherCode.ifBlank { local?.voucherCode.orEmpty() },
                        bytesUsed = maxOf(local?.bytesUsed ?: 0L, bytesUsed),
                        secondsUsed = maxOf(local?.secondsUsed ?: 0L, secondsUsed),
                        downloadBytes = maxOf(local?.downloadBytes ?: 0L, dl),
                        uploadBytes = maxOf(local?.uploadBytes ?: 0L, ul),
                        remainBytes = json.optLong("remainBytes", local?.remainBytes ?: 0L),
                        timeLeftSeconds = json.optLong("timeLeftSeconds", local?.timeLeftSeconds ?: 0L),
                        mac = json.optString("mac", local?.mac.orEmpty()),
                        updatedAtMillis = now
                    )
                )
                val customerUid = json.optString("uid").ifBlank { env.senderUid }
                val resolvedVoucher = voucherCode.ifBlank { local?.voucherCode.orEmpty() }
                if (customerUid.isNotBlank() && resolvedVoucher.isNotBlank()) {
                    val custName = json.optString("customerName")
                        .ifBlank { syncDao.getLocalCustomer(customerUid)?.fullName.orEmpty() }
                    val hasDataQuota = if (json.has("hasDataQuota")) {
                        json.optBoolean("hasDataQuota", remainBytes > 0L)
                    } else {
                        remainBytes > 0L
                    }
                    upsertCustomerVoucherUsageInternal(
                        uid = customerUid,
                        customerName = custName,
                        rawVoucherCode = resolvedVoucher,
                        status = if (hasDataQuota && remainBytes == 0L && bytesUsed > 0L) UsedVoucherStatus.EXHAUSTED.name else UsedVoucherStatus.ACTIVE.name,
                        dateKey = date,
                        bytesUsed = bytesUsed,
                        secondsUsed = secondsUsed,
                        downloadBytes = dl,
                        uploadBytes = ul,
                        remainBytes = remainBytes,
                        lastUsedAtMillis = now
                    )
                }
            }

            SyncRelayEventType.VOUCHER_LOGIN_RECORDED -> {
                val customerUid = json.optString("uid").ifBlank { env.senderUid }
                val customerName = json.optString("customerName")
                    .ifBlank { syncDao.getLocalCustomer(customerUid)?.fullName.orEmpty() }
                val vObj = json.optJSONObject("voucher")
                if (vObj != null) {
                    val code = vObj.optString("voucherCode")
                    if (code.isNotBlank()) {
                        val pkg = vObj.optString("packageName", "باقة نيترو")
                        val spd = vObj.optString("speedProfile", "افتراضي")
                        val st = vObj.optString("status", "ACTIVE")
                        val firstMs = vObj.optLong("firstLoginAtMillis", now)
                        val lastMs = vObj.optLong("lastUsedAtMillis", now)
                        val totalB = vObj.optLong("totalBytesUsed", 0L)
                        val dlB = vObj.optLong("downloadBytesUsed", 0L)
                        val ulB = vObj.optLong("uploadBytesUsed", 0L)
                        val remB = vObj.optLong("remainBytes", 0L)
                        val sessCount = vObj.optInt("sessionsCount", 1)

                        syncDao.upsertUsedVoucher(
                            UsedVoucherEntity(
                                id = vObj.optString("id").ifBlank { "uv_$code" },
                                voucherCode = code,
                                maskedCode = vObj.optString("maskedCode").ifBlank {
                                    HybridSyncMath.maskUsedVoucherCode(code)
                                },
                                packageName = pkg,
                                speedProfile = spd,
                                status = st,
                                firstLoginAtMillis = firstMs,
                                lastUsedAtMillis = lastMs,
                                totalBytesUsed = totalB,
                                downloadBytesUsed = dlB,
                                uploadBytesUsed = ulB,
                                remainBytes = remB,
                                sessionsCount = sessCount
                            )
                        )
                        if (customerUid.isNotBlank()) {
                            upsertCustomerVoucherUsageInternal(
                                uid = customerUid,
                                customerName = customerName,
                                rawVoucherCode = code,
                                packageName = pkg,
                                speedProfile = spd,
                                status = st,
                                bytesUsed = totalB,
                                downloadBytes = dlB,
                                uploadBytes = ulB,
                                remainBytes = remB,
                                sessionsCount = sessCount,
                                firstLoginAtMillis = firstMs,
                                lastUsedAtMillis = lastMs
                            )
                        }
                    }
                }
                val sObj = json.optJSONObject("session")
                if (sObj != null) {
                    val sid = sObj.optString("sessionId")
                    if (sid.isNotBlank()) {
                        syncDao.upsertUsedVoucherSession(
                            UsedVoucherSessionEntity(
                                sessionId = sid,
                                voucherCode = sObj.optString("voucherCode"),
                                speedProfile = sObj.optString("speedProfile", "افتراضي"),
                                loginAtMillis = sObj.optLong("loginAtMillis", now),
                                endedAtMillis = if (sObj.isNull("endedAtMillis")) null else sObj.optLong("endedAtMillis"),
                                bytesUsed = sObj.optLong("bytesUsed", 0L),
                                downloadBytes = sObj.optLong("downloadBytes", 0L),
                                uploadBytes = sObj.optLong("uploadBytes", 0L),
                                durationSeconds = sObj.optLong("durationSeconds", 0L)
                            )
                        )
                    }
                }
            }

            SyncRelayEventType.WHEEL_WIN,
            SyncRelayEventType.NITRO_CARD_WIN -> {
                val id = json.optString("id").ifBlank { env.entityId }.trim()
                if (id.isBlank() || syncDao.getWinnerTombstone(id) != null) return
                val winnerUid = json.optString("uid", env.senderUid)
                val userName = json.optString("userName", "مشترك نيترو")
                val userPhone = json.optString("userPhone")
                val sourceVoucher = json.optString("sourceVoucher")
                val sourceProfile = json.optString("sourceProfile")
                var resolvedMasked = json.optString("prizeCodeMasked", "••••")
                var resolvedPrizeProfile = json.optString("prizeProfile", "هدية نيترو")
                val defaultGameType = if (env.eventType == SyncRelayEventType.NITRO_CARD_WIN) "NITRO_CARDS" else "WHEEL"
                val gameTypeRaw = json.optString("gameTypeRaw", defaultGameType).ifBlank { defaultGameType }
                val wonAtMillis = json.optLong("wonAtMillis", now)
                var resolvedStatus = json.optString("deliveryStatus", "DELIVERED")

                if (authRepository.isVerifiedAdmin.value &&
                    (resolvedStatus == "PENDING_ASSIGNMENT" || resolvedStatus == "OUT_OF_STOCK")
                ) {
                    val prize = syncDao.getNextAvailablePrize()
                    if (prize != null) {
                        val plainCode = runCatching {
                            NitroKeystoreManager.decryptPrizeCode(prize.codeEncrypted)
                        }.getOrDefault("")
                        if (plainCode.isNotBlank()) {
                            syncDao.upsertPrizeVoucher(
                                prize.copy(
                                    status = "ASSIGNED",
                                    assignedToUid = winnerUid,
                                    assignedToName = userName.take(120),
                                    assignedAtMillis = now
                                )
                            )
                            resolvedStatus = "ASSIGNED"
                            resolvedMasked = prize.maskedCode
                            resolvedPrizeProfile = prize.speedProfile
                            enqueueSyncEvent(
                                eventType = SyncRelayEventType.PRIZE_ASSIGNMENT,
                                entityId = "pa_$id",
                                recipientUid = winnerUid,
                                payload = JSONObject().apply {
                                    put("uid", winnerUid)
                                    put("winId", id)
                                    put("cardId", json.optString("cardId", id))
                                    put("roundId", json.optString("roundId", "round_sync"))
                                    put("prizeId", prize.id)
                                    put("sourceGame", gameTypeRaw)
                                    put("freeVoucher", plainCode)
                                    put("prizeProfile", prize.speedProfile)
                                    put("maskedPrizeCode", prize.maskedCode)
                                }
                            )
                        }
                    }
                }

                syncDao.upsertWheelWinner(
                    WheelWinnerEntity(
                        id = id,
                        uid = winnerUid,
                        userName = userName,
                        userPhone = userPhone,
                        sourceVoucher = sourceVoucher,
                        sourceProfile = sourceProfile,
                        prizeCodeMasked = resolvedMasked,
                        prizeProfile = resolvedPrizeProfile,
                        gameTypeRaw = gameTypeRaw,
                        wonAtMillis = wonAtMillis,
                        deliveryStatus = resolvedStatus
                    )
                )
            }

            SyncRelayEventType.PRIZE_ASSIGNMENT,
            SyncRelayEventType.MY_PRIZE_DELIVERED -> {
                val winId = json.optString("winId")
                val targetWinId = winId.ifBlank { env.entityId }.trim()
                if (targetWinId.isNotEmpty() && syncDao.getWinnerTombstone(targetWinId) != null) {
                    return
                }
                val freeVoucher = json.optString("freeVoucher")
                    .ifBlank { json.optString("prizeCode") }
                    .trim()
                val prizeProfile = json.optString("prizeProfile", "هدية نيترو")
                val maskedPrizeCode = json.optString("maskedPrizeCode", "••••")
                val cardId = json.optString("cardId").ifBlank { targetWinId }
                val roundId = json.optString("roundId").ifBlank { "round_delivery" }
                val prizeId = json.optString("prizeId").ifBlank { targetWinId }
                val sourceGame = json.optString("sourceGame", "NITRO_CARDS").ifBlank { "NITRO_CARDS" }
                if (freeVoucher.isBlank()) return
                voucherVaultRepository.saveVoucher(
                    rawCode = freeVoucher,
                    source = VaultVoucherSource.GIFT_WIN,
                    status = VaultVoucherStatus.ACTIVE,
                    isGift = true,
                    speedProfile = prizeProfile,
                    remainBytes = 0L,
                    timeLeft = prizeProfile,
                    notes = "هدية بطائق نيترو مرسلة من الإدارة MT"
                )
                val deliveryId = "gift_${cardId.ifBlank { targetWinId }}"
                syncDao.upsertUserMyPrize(
                    UserMyPrizeEntity(
                        prizeDeliveryId = deliveryId,
                        uid = currentUserUid,
                        cardId = cardId,
                        roundId = roundId,
                        prizeId = prizeId,
                        prizeProfile = prizeProfile,
                        prizeCode = freeVoucher,
                        maskedCode = maskedPrizeCode.ifBlank {
                            HybridSyncMath.maskUsedVoucherCode(freeVoucher)
                        },
                        sourceGame = sourceGame,
                        status = "DELIVERED",
                        awardedAtMillis = env.createdAtMillis,
                        deliveredAtMillis = now,
                        fulfilledFromBackorder = env.eventType == SyncRelayEventType.MY_PRIZE_DELIVERED
                    )
                )
                val existing = syncDao.getWheelWinners().firstOrNull { it.id == targetWinId }
                val profile = authRepository.currentUserProfile.value
                syncDao.upsertWheelWinner(
                    existing?.copy(
                        prizeCodeMasked = maskedPrizeCode.ifBlank {
                            HybridSyncMath.maskUsedVoucherCode(freeVoucher)
                        },
                        prizeProfile = prizeProfile,
                        deliveryStatus = "DELIVERED"
                    ) ?: WheelWinnerEntity(
                        id = targetWinId,
                        uid = currentUserUid,
                        userName = profile?.fullName?.ifBlank { null } ?: "مشترك نيترو",
                        userPhone = profile?.phone.orEmpty(),
                        sourceVoucher = "",
                        sourceProfile = prizeProfile,
                        prizeCodeMasked = maskedPrizeCode.ifBlank {
                            HybridSyncMath.maskUsedVoucherCode(freeVoucher)
                        },
                        prizeProfile = prizeProfile,
                        gameTypeRaw = sourceGame,
                        wonAtMillis = env.createdAtMillis,
                        deliveryStatus = "DELIVERED"
                    )
                )
            }

            SyncRelayEventType.WINNER_TOMBSTONE -> {
                val winId = json.optString("winId").ifBlank { env.entityId }.trim()
                if (winId.isBlank()) return
                val deletedAt = json.optLong("deletedAtMillis", env.createdAtMillis)
                val deletedBy = json.optString("deletedByUid", env.senderUid)
                applyIncomingWinnerTombstones(
                    listOf(
                        WinnerTombstoneEntity(
                            winId = winId,
                            deletedAtMillis = deletedAt,
                            deletedByUid = deletedBy,
                            cloudDeleteStatus = WinnerCloudDeleteStatus.DONE.name,
                            attempts = 1,
                            lastAttemptMillis = now,
                            lastError = null
                        )
                    )
                )
            }

            SyncRelayEventType.SUPPORT_MESSAGE -> {
                val threadUid = json.optString("threadUid").ifBlank { env.senderUid }
                val userName = json.optString("userName", "مشترك نيترو")
                val userPhone = json.optString("userPhone")
                val mObj = json.optJSONObject("message") ?: return
                val msgId = mObj.optString("id")
                val text = mObj.optString("text")
                if (msgId.isBlank() || text.isBlank()) return
                val isAdminMsg = mObj.optBoolean("isAdmin", false)
                val ts = mObj.optLong("timestampMillis", now)
                syncDao.upsertSupportMessage(
                    LocalSupportMessageEntity(
                        id = msgId,
                        threadUid = threadUid,
                        senderId = mObj.optString("senderId", env.senderUid),
                        isAdmin = isAdminMsg,
                        text = text,
                        timestampMillis = ts,
                        deliveryStatus = "DELIVERED",
                        syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                    )
                )
                val existingThread = syncDao.getSupportThread(threadUid)
                val unread = if (!isAdminMsg && currentUserUid != threadUid) {
                    (existingThread?.unreadByAdmin ?: 0) + 1
                } else {
                    existingThread?.unreadByAdmin ?: 0
                }
                syncDao.upsertSupportThread(
                    LocalSupportThreadEntity(
                        uid = threadUid,
                        userName = userName.ifBlank { existingThread?.userName ?: "مشترك نيترو" },
                        userPhone = userPhone.ifBlank { existingThread?.userPhone.orEmpty() },
                        lastMessage = text,
                        lastMessageAtMillis = maxOf(existingThread?.lastMessageAtMillis ?: 0L, ts),
                        unreadByAdmin = unread
                    )
                )
            }

            SyncRelayEventType.SUPPORT_READ_RECEIPT -> {
                val threadUid = json.optString("threadUid").ifBlank { env.entityId }
                syncDao.markIncomingMessagesRead(threadUid)
                syncDao.markThreadRead(threadUid)
            }

            SyncRelayEventType.ATTEMPTS_ADJUSTED -> {
                val targetUid = json.optString("uid").ifBlank { currentUserUid }
                val nextAttempts = json.optInt("remainingAttempts", 3).coerceIn(0, 999)
                val existing = syncDao.getLocalCustomer(targetUid)
                if (existing != null) {
                    syncDao.upsertLocalCustomer(
                        existing.copy(
                            remainingAttempts = nextAttempts,
                            lastSyncedAtMillis = now,
                            syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                        )
                    )
                }
            }

            SyncRelayEventType.TOMBSTONE -> {
                val targetUid = json.optString("uid").ifBlank { env.entityId }
                val action = json.optString("action", "DELETE")
                val actorUid = json.optString("actorUid", env.senderUid)
                syncDao.upsertTombstone(
                    CustomerTombstoneEntity(
                        uid = targetUid,
                        action = action,
                        actorUid = actorUid,
                        timestampMillis = now
                    )
                )
                val existing = syncDao.getLocalCustomer(targetUid)
                if (existing != null) {
                    syncDao.upsertLocalCustomer(
                        existing.copy(
                            isDeleted = action.equals("DELETE", ignoreCase = true),
                            lastSyncedAtMillis = now,
                            syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                        )
                    )
                }
            }

            else -> Unit
        }
    }

    suspend fun fetchRelayMonitorSummary(): RelayMonitorSummary = withContext(Dispatchers.IO) {
        val ttlHours = getRelayTtlHours()
        val lastCleanup = syncDao.getSetting(KEY_LAST_RELAY_CLEANUP_AT)?.toLongOrNull()
        val failedOutbox = syncDao.getAllOutbox().count { !it.synced && it.attempts > 0 }
        if (!authRepository.isVerifiedAdmin.value) {
            return@withContext RelayMonitorSummary(
                failedCount = failedOutbox,
                lastCleanupAtMillis = lastCleanup,
                ttlHours = ttlHours
            )
        }
        return@withContext try {
            val snap = firestore.collection(SYNC_RELAY_COLLECTION).get(Source.SERVER).await()
            val now = System.currentTimeMillis()
            var estBytes = 0L
            var pending = 0
            var acked = 0
            var expired = 0
            for (d in snap.documents) {
                val payload = d.getString("payload").orEmpty()
                estBytes += payload.toByteArray(StandardCharsets.UTF_8).size.toLong() + 256L
                val exp = d.getTimestamp("expiresAt")?.toDate()?.time ?: 0L
                if (exp in 1..now) expired++
                if (d.getString("deliveryStatus") == "ACK_SAVED") acked++ else pending++
            }
            RelayMonitorSummary(
                docCount = snap.size(),
                estimatedBytes = estBytes,
                pendingCount = pending,
                ackedCount = acked,
                failedCount = failedOutbox,
                expiredCount = expired,
                lastCleanupAtMillis = lastCleanup,
                ttlHours = ttlHours
            )
        } catch (_: Exception) {
            RelayMonitorSummary(
                failedCount = failedOutbox,
                lastCleanupAtMillis = lastCleanup,
                ttlHours = ttlHours
            )
        }
    }

    suspend fun cleanupAckedAndExpiredRelayDocs(currentDbSizeBytes: Long): Pair<Int, Long> =
        withContext(Dispatchers.IO) {
            val now = System.currentTimeMillis()
            var deletedCount = 0
            var freedBytes = 0L
            if (authRepository.isVerifiedAdmin.value) {
                runCatching {
                    val snap = firestore.collection(SYNC_RELAY_COLLECTION).get(Source.SERVER).await()
                    for (d in snap.documents) {
                        val exp = d.getTimestamp("expiresAt")?.toDate()?.time ?: 0L
                        val status = d.getString("deliveryStatus").orEmpty()
                        if (status == "ACK_SAVED" || (exp in 1..now)) {
                            val size = d.getString("payload").orEmpty().length.toLong() + 256L
                            firestore.collection(SYNC_RELAY_COLLECTION).document(d.id).delete().await()
                            freedBytes += size
                            deletedCount++
                        }
                    }
                }
            }
            for (item in syncDao.getAllOutbox().filter { it.synced }) {
                syncDao.deleteOutboxItem(item.eventId)
            }
            syncDao.setSetting(NitroLocalSettingEntity(KEY_LAST_RELAY_CLEANUP_AT, now.toString()))
            syncDao.insertDbOpLog(
                DbOperationLogEntity(
                    id = "op_relay_${now}",
                    operationType = "relay_cleanup",
                    reason = "تنظيف وثائق sync_relay المستلمة والمنتهية",
                    sizeBeforeBytes = currentDbSizeBytes,
                    sizeAfterBytes = currentDbSizeBytes,
                    freedBytes = freedBytes,
                    deletedRecordsCount = deletedCount,
                    details = "حُذف $deletedCount مستند مؤقت من Firestore sync_relay (~$freedBytes بايت).",
                    timestampMillis = now
                )
            )
            deletedCount to freedBytes
        }

    // --- Winner Tombstones & Retryable Cloud Deletion ---

    suspend fun applyIncomingWinnerTombstones(incoming: List<WinnerTombstoneEntity>) =
        withContext(Dispatchers.IO) {
            if (incoming.isEmpty()) return@withContext
            val existing = syncDao.getWinnerTombstones().map { it.toDomain() }
            val merged = HybridSyncMath.mergeWinnerTombstones(
                existing = existing,
                incoming = incoming.map { it.toDomain() }
            )
            syncDao.upsertWinnerTombstones(
                merged.map {
                    WinnerTombstoneEntity(
                        winId = it.winId,
                        deletedAtMillis = it.deletedAtMillis,
                        deletedByUid = it.deletedByUid,
                        cloudDeleteStatus = it.cloudDeleteStatus.name,
                        attempts = it.attempts,
                        lastAttemptMillis = it.lastAttemptMillis,
                        lastError = it.lastError
                    )
                }
            )
            val deadIds = merged.map { it.winId }.distinct()
            deadIds.chunked(250).forEach { chunk ->
                syncDao.deleteWheelWinnersByIds(chunk)
                syncDao.deletePendingWinnerSyncEvents(
                    entityIds = chunk,
                    prefixedEntityIds = chunk.map { "pa_$it" }
                )
            }
        }

    suspend fun updateWinnerTombstoneCloudState(
        winId: String,
        status: WinnerCloudDeleteStatus,
        deletedByUid: String,
        incrementAttempt: Boolean,
        lastError: String? = null
    ) = withContext(Dispatchers.IO) {
        val cleanId = winId.trim()
        if (cleanId.isEmpty()) return@withContext
        val now = System.currentTimeMillis()
        val prev = syncDao.getWinnerTombstone(cleanId)
        val nextStatus = if (prev?.cloudDeleteStatus == WinnerCloudDeleteStatus.DONE.name) {
            WinnerCloudDeleteStatus.DONE
        } else {
            status
        }
        syncDao.upsertWinnerTombstone(
            WinnerTombstoneEntity(
                winId = cleanId,
                deletedAtMillis = prev?.deletedAtMillis ?: now,
                deletedByUid = prev?.deletedByUid?.ifBlank { null } ?: deletedByUid.ifBlank { "mt-admin" },
                cloudDeleteStatus = nextStatus.name,
                attempts = (prev?.attempts ?: 0) + if (incrementAttempt) 1 else 0,
                lastAttemptMillis = now,
                lastError = if (nextStatus == WinnerCloudDeleteStatus.DONE) null else lastError
            )
        )
    }

    suspend fun pullRemoteWinnerTombstones(): Int = withContext(Dispatchers.IO) {
        if (!networkMonitorRepository.isCurrentlyConnected()) return@withContext 0
        if (!authRepository.isVerifiedAdmin.value) return@withContext 0
        return@withContext try {
            val snap = firestore.collection(WINNER_TOMBSTONES_COLLECTION)
                .get(Source.SERVER)
                .await()
            if (snap.metadata.isFromCache && snap.isEmpty) return@withContext 0
            val incoming = snap.documents.mapNotNull { doc ->
                val winId = (doc.getString("win_id") ?: doc.id).trim()
                if (winId.isEmpty()) return@mapNotNull null
                val deletedAtMs = doc.getLong("deleted_at_millis")
                    ?: doc.getTimestamp("deleted_at")?.toDate()?.time
                    ?: System.currentTimeMillis()
                WinnerTombstoneEntity(
                    winId = winId,
                    deletedAtMillis = deletedAtMs,
                    deletedByUid = doc.getString("deleted_by_uid") ?: "mt-admin",
                    cloudDeleteStatus = WinnerCloudDeleteStatus.DONE.name,
                    attempts = 1,
                    lastAttemptMillis = System.currentTimeMillis(),
                    lastError = null
                )
            }
            if (incoming.isEmpty()) return@withContext 0
            applyIncomingWinnerTombstones(incoming)
            incoming.size
        } catch (_: Exception) {
            0
        }
    }

    suspend fun deleteCloudWheelWinnersByIds(
        winIds: List<String>,
        actorUid: String? = null
    ): CloudWinnerDeleteReport = withContext(Dispatchers.IO) {
        val uniqueIds = winIds.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val isOnline = networkMonitorRepository.isCurrentlyConnected()
        val resolvedActorUid = firebaseAuth.currentUser?.uid ?: actorUid ?: "mt-admin"

        if (uniqueIds.isEmpty()) {
            return@withContext CloudWinnerDeleteReport(0, 0, 0, 0, isOnline)
        }

        if (!isOnline) {
            for (winId in uniqueIds) {
                updateWinnerTombstoneCloudState(
                    winId = winId,
                    status = WinnerCloudDeleteStatus.PENDING,
                    deletedByUid = resolvedActorUid,
                    incrementAttempt = false,
                    lastError = "غير متصل بالإنترنت — بانتظار المزامنة"
                )
            }
            return@withContext CloudWinnerDeleteReport(
                deletedDocsCount = 0,
                confirmedIdsCount = 0,
                pendingIdsCount = uniqueIds.size,
                failedIdsCount = 0,
                isOnline = false
            )
        }

        var deletedDocsCount = 0
        var confirmedIdsCount = 0
        var failedIdsCount = 0

        val idSet = uniqueIds.toSet()
        val paIdToWinId = uniqueIds.associateBy { "pa_$it" }
        val relayDocsByWinId = HashMap<String, MutableList<String>>()
        var relayFetchFailed = false

        try {
            val relayDocs = firestore.collection(SYNC_RELAY_COLLECTION).get(Source.SERVER).await().documents
            for (d in relayDocs) {
                val evType = d.getString("eventType").orEmpty()
                if (evType != "WHEEL_WIN" && evType != "NITRO_CARD_WIN" && evType != "PRIZE_ASSIGNMENT") continue
                val entityId = d.getString("entityId").orEmpty()
                val matchedWinId = when {
                    entityId in idSet -> entityId
                    entityId in paIdToWinId -> paIdToWinId[entityId]
                    else -> runCatching {
                        val payloadObj = JSONObject(d.getString("payload").orEmpty())
                        val pId = payloadObj.optString("id")
                        val pWinId = payloadObj.optString("winId")
                        when {
                            pId in idSet -> pId
                            pWinId in idSet -> pWinId
                            else -> null
                        }
                    }.getOrNull()
                }
                if (matchedWinId != null) {
                    relayDocsByWinId.getOrPut(matchedWinId) { mutableListOf() }.add(d.id)
                }
            }
        } catch (_: Exception) {
            relayFetchFailed = true
        }

        for (winId in uniqueIds) {
            var winError: String? = null

            for (coll in listOf("game_winners", "public_winners")) {
                val res = runCatching {
                    firestore.collection(coll).document(winId).delete().await()
                }
                if (res.isSuccess) {
                    deletedDocsCount++
                } else {
                    winError = winError ?: (res.exceptionOrNull()?.localizedMessage ?: "تعذر حذف سجل الفائز سحابياً")
                }
            }

            val tombRes = runCatching {
                firestore.collection(WINNER_TOMBSTONES_COLLECTION)
                    .document(winId)
                    .set(
                        mapOf(
                            "win_id" to winId,
                            "deleted_by_uid" to resolvedActorUid,
                            "deleted_at" to FieldValue.serverTimestamp(),
                            "deleted_at_millis" to System.currentTimeMillis()
                        )
                    )
                    .await()
            }
            if (tombRes.isFailure) {
                winError = winError ?: (tombRes.exceptionOrNull()?.localizedMessage ?: "تعذر تسجيل Tombstone سحابياً")
            }

            val relayIds = relayDocsByWinId[winId].orEmpty()
            for (relayDocId in relayIds) {
                val rRes = runCatching {
                    firestore.collection(SYNC_RELAY_COLLECTION).document(relayDocId).delete().await()
                }
                if (rRes.isSuccess) {
                    deletedDocsCount++
                } else {
                    winError = winError ?: (rRes.exceptionOrNull()?.localizedMessage ?: "تعذر تنظيف وسيط المزامنة لهذا الفائز")
                }
            }

            if (relayFetchFailed && winError == null) {
                winError = "تعذر فحص sync_relay لتنظيف الأحداث المؤقتة المرتبطة"
            }

            if (winError == null) {
                confirmedIdsCount++
                updateWinnerTombstoneCloudState(
                    winId = winId,
                    status = WinnerCloudDeleteStatus.DONE,
                    deletedByUid = resolvedActorUid,
                    incrementAttempt = true,
                    lastError = null
                )
            } else {
                failedIdsCount++
                updateWinnerTombstoneCloudState(
                    winId = winId,
                    status = WinnerCloudDeleteStatus.FAILED,
                    deletedByUid = resolvedActorUid,
                    incrementAttempt = true,
                    lastError = winError
                )
            }
        }

        CloudWinnerDeleteReport(
            deletedDocsCount = deletedDocsCount,
            confirmedIdsCount = confirmedIdsCount,
            pendingIdsCount = 0,
            failedIdsCount = failedIdsCount,
            isOnline = true
        )
    }

    suspend fun processPendingWinnerCloudDeletions(actorUid: String? = null): CloudWinnerDeleteReport =
        withContext(Dispatchers.IO) {
            val pending = syncDao.getPendingWinnerCloudDeleteTombstones()
            val isOnline = networkMonitorRepository.isCurrentlyConnected()
            if (pending.isEmpty()) {
                return@withContext CloudWinnerDeleteReport(0, 0, 0, 0, isOnline)
            }
            deleteCloudWheelWinnersByIds(pending.map { it.winId }, actorUid)
        }

    /**
     * Generates an offline `NITRO-SYNC-V1` JSON bundle for manual local LAN/clipboard exchange without internet.
     */
    suspend fun exportOfflineSyncBundle(): String = withContext(Dispatchers.IO) {
        val customers = syncDao.getLocalCustomers()
        val tombstones = syncDao.getWinnerTombstones()
        val tombIds = tombstones.map { it.winId }.toSet()
        val winners = syncDao.getWheelWinners().filter { it.id !in tombIds }
        val threads = syncDao.getSupportThreads()
        JSONObject().apply {
            put("format", "NITRO-SYNC-V1")
            put("exportedAtMillis", System.currentTimeMillis())
            put("deviceId", NitroKeystoreManager.getOrCreateDeviceId(appContext))
            put("customersCount", customers.size)
            put("customers", JSONArray().apply {
                customers.forEach { c ->
                    put(
                        JSONObject().apply {
                            put("uid", c.uid)
                            put("fullName", c.fullName)
                            put("email", c.email)
                            put("phone", c.phone)
                            put("isDeleted", c.isDeleted)
                            put("remainingAttempts", c.remainingAttempts)
                            put("activeVoucher", c.activeVoucher)
                            put("bytesUsedTotal", c.bytesUsedTotal)
                            put("remainBytesTotal", c.remainBytesTotal)
                        }
                    )
                }
            })
            put("winnerTombstones", JSONArray().apply {
                tombstones.forEach { t ->
                    put(
                        JSONObject().apply {
                            put("winId", t.winId)
                            put("deletedAtMillis", t.deletedAtMillis)
                            put("deletedByUid", t.deletedByUid)
                            put("cloudDeleteStatus", t.cloudDeleteStatus)
                            put("attempts", t.attempts)
                            if (t.lastAttemptMillis != null) put("lastAttemptMillis", t.lastAttemptMillis)
                            if (t.lastError != null) put("lastError", t.lastError)
                        }
                    )
                }
            })
            put("winners", JSONArray().apply {
                winners.forEach { w ->
                    put(
                        JSONObject().apply {
                            put("id", w.id)
                            put("uid", w.uid)
                            put("userName", w.userName)
                            put("userPhone", w.userPhone)
                            put("sourceVoucher", w.sourceVoucher)
                            put("prizeCodeMasked", w.prizeCodeMasked)
                            put("prizeProfile", w.prizeProfile)
                            put("wonAtMillis", w.wonAtMillis)
                        }
                    )
                }
            })
            put("threadsCount", threads.size)
        }.toString(2)
    }

    suspend fun importOfflineSyncBundle(rawJson: String): Result<Int> = withContext(Dispatchers.IO) {
        return@withContext try {
            val root = JSONObject(rawJson)
            if (root.optString("format") != "NITRO-SYNC-V1") {
                return@withContext Result.failure(IllegalArgumentException("صيغة حزمة المزامنة غير صالحة (المتوقع NITRO-SYNC-V1)"))
            }
            var imported = 0
            val now = System.currentTimeMillis()
            val custArr = root.optJSONArray("customers") ?: JSONArray()
            for (i in 0 until custArr.length()) {
                val c = custArr.getJSONObject(i)
                val uid = c.optString("uid")
                if (uid.isBlank()) continue
                val existing = syncDao.getLocalCustomer(uid)
                val activeVoucher = c.optString("activeVoucher", existing?.activeVoucher.orEmpty())
                val fullName = c.optString("fullName", existing?.fullName.orEmpty())
                val bytesTotal = maxOf(existing?.bytesUsedTotal ?: 0L, c.optLong("bytesUsedTotal", 0L))
                val remainTotal = c.optLong("remainBytesTotal", existing?.remainBytesTotal ?: 0L)
                syncDao.upsertLocalCustomer(
                    LocalCustomerEntity(
                        uid = uid,
                        fullName = fullName,
                        email = c.optString("email", existing?.email.orEmpty()),
                        phone = c.optString("phone", existing?.phone.orEmpty()),
                        avatarData = existing?.avatarData.orEmpty(),
                        role = existing?.role ?: "user",
                        isDeleted = c.optBoolean("isDeleted", false),
                        remainingAttempts = c.optInt("remainingAttempts", existing?.remainingAttempts ?: 3),
                        totalAttempts = existing?.totalAttempts ?: 3,
                        activeVoucher = activeVoucher,
                        bytesUsedTotal = bytesTotal,
                        remainBytesTotal = remainTotal,
                        usedVouchersCount = existing?.usedVouchersCount ?: 0,
                        createdAtMillis = existing?.createdAtMillis ?: now,
                        lastSyncedAtMillis = now,
                        syncStatus = SyncRelayLifecycleStatus.SYNCED.name
                    )
                )
                if (activeVoucher.isNotBlank() && activeVoucher != "—") {
                    upsertCustomerVoucherUsageInternal(
                        uid = uid,
                        customerName = fullName,
                        rawVoucherCode = activeVoucher,
                        status = UsedVoucherStatus.ACTIVE.name,
                        bytesUsed = bytesTotal,
                        remainBytes = remainTotal,
                        lastUsedAtMillis = now
                    )
                }
                imported++
            }
            val tombArr = root.optJSONArray("winnerTombstones") ?: JSONArray()
            val incomingTombstones = mutableListOf<WinnerTombstoneEntity>()
            for (i in 0 until tombArr.length()) {
                val t = tombArr.getJSONObject(i)
                val winId = t.optString("winId").trim()
                if (winId.isEmpty()) continue
                incomingTombstones += WinnerTombstoneEntity(
                    winId = winId,
                    deletedAtMillis = t.optLong("deletedAtMillis", now),
                    deletedByUid = t.optString("deletedByUid", "mt-admin"),
                    cloudDeleteStatus = t.optString("cloudDeleteStatus", WinnerCloudDeleteStatus.PENDING.name),
                    attempts = t.optInt("attempts", 0),
                    lastAttemptMillis = if (t.has("lastAttemptMillis")) t.optLong("lastAttemptMillis") else null,
                    lastError = if (t.isNull("lastError")) null else t.optString("lastError")
                )
            }
            if (incomingTombstones.isNotEmpty()) {
                applyIncomingWinnerTombstones(incomingTombstones)
            }
            val winArr = root.optJSONArray("winners") ?: JSONArray()
            for (i in 0 until winArr.length()) {
                val w = winArr.getJSONObject(i)
                val id = w.optString("id").trim()
                if (id.isBlank() || syncDao.getWinnerTombstone(id) != null) continue
                syncDao.upsertWheelWinner(
                    WheelWinnerEntity(
                        id = id,
                        uid = w.optString("uid"),
                        userName = w.optString("userName"),
                        userPhone = w.optString("userPhone"),
                        sourceVoucher = w.optString("sourceVoucher"),
                        sourceProfile = w.optString("prizeProfile"),
                        prizeCodeMasked = w.optString("prizeCodeMasked", "••••"),
                        prizeProfile = w.optString("prizeProfile", "هدية نيترو"),
                        gameTypeRaw = "WHEEL",
                        wonAtMillis = w.optLong("wonAtMillis", now),
                        deliveryStatus = "DELIVERED"
                    )
                )
                imported++
            }
            Result.success(imported)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private suspend fun upsertCustomerVoucherUsageInternal(
        uid: String,
        customerName: String = "",
        rawVoucherCode: String,
        packageName: String = "",
        speedProfile: String = "",
        status: String = UsedVoucherStatus.ACTIVE.name,
        dateKey: String? = null,
        bytesUsed: Long = 0L,
        secondsUsed: Long = 0L,
        downloadBytes: Long = 0L,
        uploadBytes: Long = 0L,
        remainBytes: Long = 0L,
        sessionsCount: Int? = null,
        firstLoginAtMillis: Long? = null,
        lastUsedAtMillis: Long = System.currentTimeMillis()
    ) {
        val cleanCode = HotspotLogic.normalizeCardInput(
            rawVoucherCode,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim().uppercase()
        if (uid.isBlank() || cleanCode.isEmpty() || cleanCode == "—") return

        val key = "${uid}__$cleanCode"
        val existing = syncDao.getCustomerVoucherUsage(key)
        val mergedDaily = HybridSyncMath.mergeDailyBreakdownJson(
            existingJson = existing?.dailyBreakdownJson.orEmpty(),
            dateKey = dateKey,
            bytesUsed = bytesUsed,
            secondsUsed = secondsUsed,
            downloadBytes = downloadBytes,
            uploadBytes = uploadBytes
        )
        val hasDaily = mergedDaily.json != "{}"
        val nextBytes = if (hasDaily) maxOf(existing?.bytesUsed ?: 0L, mergedDaily.bytesUsed, bytesUsed) else maxOf(existing?.bytesUsed ?: 0L, bytesUsed)
        val nextSecs = if (hasDaily) maxOf(existing?.secondsUsed ?: 0L, mergedDaily.secondsUsed, secondsUsed) else maxOf(existing?.secondsUsed ?: 0L, secondsUsed)
        val nextDl = if (hasDaily) maxOf(existing?.downloadBytes ?: 0L, mergedDaily.downloadBytes, downloadBytes) else maxOf(existing?.downloadBytes ?: 0L, downloadBytes)
        val nextUl = if (hasDaily) maxOf(existing?.uploadBytes ?: 0L, mergedDaily.uploadBytes, uploadBytes) else maxOf(existing?.uploadBytes ?: 0L, uploadBytes)

        syncDao.upsertCustomerVoucherUsage(
            CustomerVoucherUsageEntity(
                id = key,
                uid = uid,
                customerName = customerName.ifBlank { existing?.customerName.orEmpty() },
                voucherCode = cleanCode,
                maskedCode = existing?.maskedCode?.ifBlank { null } ?: HybridSyncMath.maskUsedVoucherCode(cleanCode),
                packageName = packageName.ifBlank { existing?.packageName?.ifBlank { null } ?: "باقة نيترو" },
                speedProfile = speedProfile.ifBlank { existing?.speedProfile?.ifBlank { null } ?: "—" },
                status = status,
                bytesUsed = nextBytes,
                downloadBytes = nextDl,
                uploadBytes = nextUl,
                secondsUsed = nextSecs,
                remainBytes = remainBytes,
                sessionsCount = maxOf(existing?.sessionsCount ?: 1, sessionsCount ?: 1),
                firstLoginAtMillis = existing?.firstLoginAtMillis?.takeIf { it > 0L } ?: (firstLoginAtMillis ?: lastUsedAtMillis),
                lastUsedAtMillis = maxOf(existing?.lastUsedAtMillis ?: 0L, lastUsedAtMillis),
                dailyBreakdownJson = mergedDaily.json
            )
        )
    }

    private suspend fun refreshReportFromLocal(
        status: SyncRelayLifecycleStatus = SyncRelayLifecycleStatus.LOCAL_SAVED
    ) {
        val pending = syncDao.getPendingOutbox().size
        val lastSynced = syncDao.getSetting(KEY_LAST_SYNCED_AT)?.toLongOrNull()
        _syncReport.value = _syncReport.value.copy(
            lastSyncedAtMillis = lastSynced,
            pendingCount = pending,
            isOnline = networkMonitorRepository.isCurrentlyConnected(),
            latestStatus = if (pending == 0 && lastSynced != null) SyncRelayLifecycleStatus.SYNCED else status
        )
    }

    companion object {
        private const val TAG = "NitroHybridSyncRepo"
        const val MT_ADMIN_RECIPIENT = "MT_ADMIN"
        private const val SYNC_RELAY_COLLECTION = "sync_relay"
        private const val SYNC_META_COLLECTION = "sync_meta"
        private const val WINNER_TOMBSTONES_COLLECTION = "winner_tombstones"
        private const val KEY_RESET_EPOCH = "reset_epoch"
        private const val KEY_RELAY_TTL_HOURS = "relay_ttl_hours"
        private const val KEY_SYNC_SEQ = "sync_sequence"
        private const val KEY_LAST_SYNCED_AT = "last_synced_at"
        private const val KEY_LAST_RELAY_CLEANUP_AT = "last_relay_cleanup_at"
    }
}
