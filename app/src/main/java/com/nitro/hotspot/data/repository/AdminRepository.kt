package com.nitro.hotspot.data.repository

import android.content.Context
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.CustomerTombstoneEntity
import com.nitro.hotspot.data.local.DbOperationLogEntity
import com.nitro.hotspot.data.local.LocalSupportMessageEntity
import com.nitro.hotspot.data.local.LocalSupportThreadEntity
import com.nitro.hotspot.data.local.NitroLocalSettingEntity
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.local.PrizeVoucherEntity
import com.nitro.hotspot.data.local.WinnerTombstoneEntity
import com.nitro.hotspot.data.model.AdminChatThread
import com.nitro.hotspot.data.model.AdminGameWinnerRecord
import com.nitro.hotspot.data.model.ChatMessage
import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.SyncRelayLifecycleStatus
import com.nitro.hotspot.data.model.UserProfile
import com.nitro.hotspot.data.model.WinnerCloudDeleteStatus
import com.nitro.hotspot.data.model.WinnerDualDeleteResult
import com.nitro.hotspot.data.model.isMtSuperAdminEmail
import com.nitro.hotspot.security.NitroKeystoreManager
import com.nitro.hotspot.utils.AdminControlHubMath
import com.nitro.hotspot.utils.AdminNotificationLogEntry
import com.nitro.hotspot.utils.AdminSectionAlertsMath
import com.nitro.hotspot.utils.DropdownContentMath
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.PortalDropdownContentConfig
import com.nitro.hotspot.utils.TopConsumersMath
import com.nitro.hotspot.utils.WeeklyPrizeCodeRecord
import com.nitro.hotspot.utils.WeeklyPrizeCodeStatus
import com.nitro.hotspot.utils.WeeklyTopConsumerArchiveRecord
import com.nitro.hotspot.utils.WeeklyWinnerDeliveryRecord
import com.nitro.hotspot.utils.WeeklyWinnerRewardConfig
import com.nitro.hotspot.utils.WeeklyWinnerRewardsMath
import com.nitro.hotspot.utils.WeeklyWinnerShowcaseConfig
import com.nitro.hotspot.utils.WheelControlMath
import com.nitro.hotspot.utils.WheelGovernanceConfig
import com.nitro.hotspot.utils.WelcomeGiftAndDeviceGuardMath
import com.nitro.hotspot.viewmodel.AdminDashboardTab
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * MT Super Admin Repository backed strictly by MT's Room Local Master Database
 * and temporary HybridSync relay (`/sync_relay`) for cross-device customer/support synchronization.
 */
class AdminRepository(
    context: Context,
    private val syncDao: NitroLocalSyncDao,
    private val authRepository: AuthRepository,
    private val hybridSyncRepository: HybridSyncRepository
) {
    private val appContext = context.applicationContext
    private val adminPrefs by lazy {
        appContext.getSharedPreferences(ADMIN_PREFS_NAME, Context.MODE_PRIVATE)
    }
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

    private fun requireVerifiedAdminUid(): String? {
        if (!authRepository.isVerifiedAdmin.value) return null
        val user = firebaseAuth.currentUser ?: return null
        if (!user.isEmailVerified || !isMtSuperAdminEmail(user.email)) return null
        return user.uid
    }

    fun currentVerifiedAdminUid(): String? = requireVerifiedAdminUid()

    fun observeAllUsers(): Flow<List<UserProfile>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return syncDao.observeLocalCustomers().map { rows ->
            rows.map { c ->
                UserProfile(
                    uid = c.uid,
                    fullName = c.fullName,
                    email = c.email,
                    phone = c.phone,
                    avatarData = c.avatarData,
                    role = c.role,
                    isDeleted = c.isDeleted,
                    remainingGameAttempts = c.remainingAttempts,
                    createdAtMillis = c.createdAtMillis,
                    updatedAtMillis = c.lastSyncedAtMillis,
                    emailVerified = true
                )
            }
        }
    }

    fun observeLocalCustomers(): Flow<List<LocalCustomerRecord>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return syncDao.observeLocalCustomers().map { rows -> rows.map { it.toDomain() } }
    }

    fun observeTombstones(): Flow<List<CustomerTombstoneEntity>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return syncDao.observeTombstones()
    }

    fun observeChatThreads(): Flow<List<AdminChatThread>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return syncDao.observeSupportThreads().map { rows ->
            rows.map {
                AdminChatThread(
                    uid = it.uid,
                    userName = it.userName,
                    userPhone = it.userPhone,
                    lastMessage = it.lastMessage,
                    updatedAtMillis = it.lastMessageAtMillis,
                    unreadByAdmin = it.unreadByAdmin.toLong()
                )
            }
        }
    }

    fun observeThreadMessages(userUid: String): Flow<List<ChatMessage>> {
        if (requireVerifiedAdminUid() == null || userUid.isBlank()) return flowOf(emptyList())
        return syncDao.observeSupportMessages(userUid).map { rows ->
            rows.map {
                ChatMessage(
                    id = it.id,
                    senderId = it.senderId,
                    isAdmin = it.isAdmin,
                    text = it.text,
                    timestampMillis = it.timestampMillis
                )
            }
        }
    }

    fun observeGameWinners(): Flow<List<AdminGameWinnerRecord>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return combine(
            syncDao.observeWheelWinners(),
            syncDao.observeWinnerTombstones()
        ) { rows, tombstones ->
            val tombIds = tombstones.map { it.winId }.toSet()
            val domainWinners = rows.map { w ->
                AdminGameWinnerRecord(
                    id = w.id,
                    uid = w.uid,
                    userName = w.userName,
                    userPhone = w.userPhone,
                    sourceVoucher = w.sourceVoucher,
                    sourceProfile = w.sourceProfile,
                    freeVoucher = w.prizeCodeMasked,
                    prizeProfile = w.prizeProfile,
                    gameType = w.gameTypeRaw,
                    wonAtMillis = w.wonAtMillis,
                    deliveryStatus = w.deliveryStatus
                )
            }
            HybridSyncMath.dedupeWinnersById(domainWinners, tombIds)
        }
    }

    suspend fun updateWinnerDeliveryStatus(winId: String, nextStatus: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            if (requireVerifiedAdminUid() == null) {
                return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            }
            val cleanWinId = winId.trim()
            if (cleanWinId.isEmpty() || syncDao.getWinnerTombstone(cleanWinId) != null) {
                return@withContext Result.failure(IllegalArgumentException("لا يمكن تعديل سجل فائز محذوف"))
            }
            val cleanStatus = nextStatus.trim().uppercase()
            if (cleanStatus !in setOf("ASSIGNED", "DELIVERED", "REDEEMED", "OUT_OF_STOCK", "PENDING_ASSIGNMENT")) {
                return@withContext Result.failure(IllegalArgumentException("حالة تسليم غير صالحة"))
            }
            val existing = syncDao.getWheelWinnerById(cleanWinId)
                ?: return@withContext Result.failure(IllegalArgumentException("سجل الفائز غير موجود"))
            syncDao.upsertWheelWinner(existing.copy(deliveryStatus = cleanStatus))
            if (cleanStatus == "DELIVERED" || cleanStatus == "REDEEMED") {
                val matchingPrize = syncDao.getPrizeVouchers().firstOrNull {
                    it.assignedToUid == existing.uid &&
                        it.maskedCode == existing.prizeCodeMasked &&
                        (it.status == "ASSIGNED" || it.status == "DELIVERED")
                }
                if (matchingPrize != null) {
                    syncDao.upsertPrizeVoucher(matchingPrize.copy(status = cleanStatus))
                }
            }
            Result.success(Unit)
        }

    suspend fun deleteWheelWinners(winIds: List<String>): Result<WinnerDualDeleteResult> =
        withContext(Dispatchers.IO) {
            val adminUid = requireVerifiedAdminUid()
                ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            val cleanIds = winIds.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
            if (cleanIds.isEmpty()) {
                return@withContext Result.success(
                    HybridSyncMath.evaluateWinnerDualDeleteResult(
                        requestedCount = 0,
                        localDeletedOk = true,
                        localDeletedCount = 0,
                        isOnline = true,
                        cloudConfirmedIdsCount = 0,
                        cloudPendingIdsCount = 0,
                        cloudFailedIdsCount = 0
                    )
                )
            }

            val now = System.currentTimeMillis()
            val idSet = cleanIds.toSet()
            val existingAll = syncDao.getWheelWinners()
            val matched = existingAll.filter { it.id in idSet }
            val existingTombstones = syncDao.getWinnerTombstones().associateBy { it.winId }

            // 1. Locally persist durable Tombstones + delete winners & pending winner events
            val localStep = runCatching {
                val tombEntities = cleanIds.map { winId ->
                    val prev = existingTombstones[winId]
                    val keepDone = prev?.cloudDeleteStatus == WinnerCloudDeleteStatus.DONE.name
                    WinnerTombstoneEntity(
                        winId = winId,
                        deletedAtMillis = prev?.deletedAtMillis ?: now,
                        deletedByUid = prev?.deletedByUid?.ifBlank { null } ?: adminUid,
                        cloudDeleteStatus = if (keepDone) {
                            WinnerCloudDeleteStatus.DONE.name
                        } else {
                            WinnerCloudDeleteStatus.PENDING.name
                        },
                        attempts = prev?.attempts ?: 0,
                        lastAttemptMillis = prev?.lastAttemptMillis,
                        lastError = if (keepDone) null else prev?.lastError
                    )
                }
                syncDao.upsertWinnerTombstones(tombEntities)

                cleanIds.chunked(250).forEach { chunk ->
                    syncDao.deleteWheelWinnersByIds(chunk)
                    syncDao.deletePendingWinnerSyncEvents(
                        entityIds = chunk,
                        prefixedEntityIds = chunk.map { "pa_$it" }
                    )
                }

                // Propagate cross-device WINNER_TOMBSTONE relay only for newly tombstoned IDs
                cleanIds.filter { it !in existingTombstones }.forEach { winId ->
                    hybridSyncRepository.enqueueSyncEvent(
                        eventType = SyncRelayEventType.WINNER_TOMBSTONE,
                        entityId = winId,
                        recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
                        payload = JSONObject().apply {
                            put("winId", winId)
                            put("deletedAtMillis", now)
                            put("deletedByUid", adminUid)
                        }
                    )
                }
            }

            val localDeletedOk = localStep.isSuccess
            val localDeletedCount = if (localDeletedOk) matched.size else 0

            // 2. Execute cloud permanent removal + Firestore /winner_tombstones/{winId} marker
            val cloudReport = hybridSyncRepository.deleteCloudWheelWinnersByIds(
                winIds = cleanIds,
                actorUid = adminUid
            )

            val dualResult = HybridSyncMath.evaluateWinnerDualDeleteResult(
                requestedCount = cleanIds.size,
                localDeletedOk = localDeletedOk,
                localDeletedCount = localDeletedCount,
                isOnline = cloudReport.isOnline,
                cloudConfirmedIdsCount = cloudReport.confirmedIdsCount,
                cloudPendingIdsCount = cloudReport.pendingIdsCount,
                cloudFailedIdsCount = cloudReport.failedIdsCount
            )

            runCatching {
                syncDao.insertDbOpLog(
                    DbOperationLogEntity(
                        id = "op_del_win_$now",
                        operationType = "delete_data",
                        reason = "حذف ${cleanIds.size} سجل فائز ببطائق نيترو (${dualResult.outcome.name})",
                        sizeBeforeBytes = 0L,
                        sizeAfterBytes = 0L,
                        freedBytes = matched.size * 320L,
                        deletedRecordsCount = if (localDeletedOk) cleanIds.size else 0,
                        details = dualResult.messageAr +
                            " [محلي: ${matched.size}، سحابة مؤكدة: ${cloudReport.confirmedIdsCount}/${cleanIds.size}، وثائق سحابية: ${cloudReport.deletedDocsCount}، معلق: ${cloudReport.pendingIdsCount}، فشل: ${cloudReport.failedIdsCount}]",
                        timestampMillis = now
                    )
                )
            }

            Result.success(dualResult)
        }

    fun observePrizeVouchers(): Flow<List<PrizeVoucherRecord>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return syncDao.observePrizeVouchers().map { rows -> rows.map { it.toDomain() } }
    }

    fun observeCustomerVoucherUsages(): Flow<List<CustomerVoucherUsageRecord>> {
        if (requireVerifiedAdminUid() == null) return flowOf(emptyList())
        return syncDao.observeCustomerVoucherUsages().map { rows -> rows.map { it.toDomain() } }
    }

    suspend fun addPrizeVoucher(
        plainCodeRaw: String,
        speedProfile: String,
        notes: String = "",
        prizeCategory: String = WelcomeGiftAndDeviceGuardMath.CATEGORY_GAME_PRIZE
    ): Result<PrizeVoucherRecord> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        val cleanCode = plainCodeRaw.trim().replace(" ", "")
        if (cleanCode.length < 4 || cleanCode.length > 64) {
            return@withContext Result.failure(IllegalArgumentException("رقم كرت الجائزة يجب أن يكون بين 4 و64 رمزاً"))
        }
        val hash = NitroKeystoreManager.sha256Hex(cleanCode)
        if (syncDao.getPrizeByHash(hash) != null) {
            return@withContext Result.failure(IllegalStateException("هذا الكرت موجود مسبقاً في مخزون الجوائز (تطابق بصمة SHA-256)"))
        }

        val normalizedCategory = WelcomeGiftAndDeviceGuardMath.normalizePrizeCategory(prizeCategory)
        val encrypted = NitroKeystoreManager.encryptPrizeCode(cleanCode)
        val masked = HybridSyncMath.maskUsedVoucherCode(cleanCode).take(64)
        val now = System.currentTimeMillis()
        val id = "prz_${now}_${UUID.randomUUID().toString().take(8)}"
        val resolvedProfile = speedProfile.ifBlank {
            WelcomeGiftAndDeviceGuardMath.defaultProfileForCategory(normalizedCategory)
        }.take(64)
        val entity = PrizeVoucherEntity(
            id = id,
            codeEncrypted = encrypted,
            codeHash = hash,
            maskedCode = masked,
            speedProfile = resolvedProfile,
            status = "AVAILABLE",
            createdAtMillis = now,
            notes = notes.take(200),
            prizeCategory = normalizedCategory
        )
        syncDao.upsertPrizeVoucher(entity)

        if (normalizedCategory == WelcomeGiftAndDeviceGuardMath.CATEGORY_NEW_USER_WELCOME) {
            runCatching {
                firestore.collection("welcome_prize_pool").document(id)
                    .set(
                        hashMapOf(
                            "id" to id,
                            "code" to cleanCode,
                            "masked_code" to masked,
                            "code_hash" to hash,
                            "prize_profile" to resolvedProfile,
                            "status" to "AVAILABLE",
                            "assigned_to_uid" to "",
                            "assigned_to_name" to "",
                            "created_by_uid" to adminUid,
                            "created_at_millis" to now,
                            "delivered_at_millis" to 0L,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
            }
        }
        Result.success(entity.toDomain())
    }

    suspend fun updatePrizeStatus(prizeId: String, newStatus: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            if (requireVerifiedAdminUid() == null) {
                return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            }
            val existing = syncDao.getPrizeVouchers().firstOrNull { it.id == prizeId }
                ?: return@withContext Result.failure(IllegalArgumentException("الكرت غير موجود"))
            syncDao.upsertPrizeVoucher(existing.copy(status = newStatus))
            if (existing.prizeCategory == WelcomeGiftAndDeviceGuardMath.CATEGORY_NEW_USER_WELCOME) {
                val cloudStatus = when (newStatus) {
                    "AVAILABLE" -> "AVAILABLE"
                    "DELIVERED", "REDEEMED" -> "DELIVERED"
                    else -> "DISABLED"
                }
                runCatching {
                    firestore.collection("welcome_prize_pool").document(prizeId)
                        .update(
                            mapOf(
                                "status" to cloudStatus,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                        .await()
                }
            }
            Result.success(Unit)
        }

    suspend fun deletePrizeVoucher(prizeId: String): Result<Unit> =
        deletePrizeVouchers(listOf(prizeId)).map { Unit }

    suspend fun deletePrizeVouchers(prizeIds: List<String>): Result<Int> = withContext(Dispatchers.IO) {
        if (requireVerifiedAdminUid() == null) {
            return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        }
        val cleanIds = prizeIds.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        if (cleanIds.isEmpty()) {
            return@withContext Result.success(0)
        }
        val existingAll = syncDao.getPrizeVouchers()
        val idSet = cleanIds.toSet()
        val matched = existingAll.filter { it.id in idSet }
        val welcomeIds = matched
            .filter { it.prizeCategory == WelcomeGiftAndDeviceGuardMath.CATEGORY_NEW_USER_WELCOME }
            .map { it.id }
        val distributedCount = matched.count { it.status == "ASSIGNED" || it.status == "DELIVERED" || it.status == "REDEEMED" }

        cleanIds.chunked(250).forEach { chunk ->
            syncDao.deletePrizesByIds(chunk)
        }
        welcomeIds.forEach { wId ->
            runCatching {
                firestore.collection("welcome_prize_pool").document(wId).delete().await()
            }
        }
        val now = System.currentTimeMillis()
        syncDao.insertDbOpLog(
            DbOperationLogEntity(
                id = "op_del_prz_$now",
                operationType = "delete_data",
                reason = "حذف ${matched.size} كرت جائزة من المخزون",
                sizeBeforeBytes = 0L,
                sizeAfterBytes = 0L,
                freedBytes = matched.size * 256L,
                deletedRecordsCount = matched.size,
                details = "حذف ${matched.size} كرت (منها $distributedCount مصروف لفائزين) مع بقاء سجل الفائزين التاريخي محفوظاً.",
                timestampMillis = now
            )
        )
        Result.success(matched.size)
    }

    suspend fun ensureSupportThreadForCustomer(user: UserProfile): Result<AdminChatThread> =
        withContext(Dispatchers.IO) {
            if (requireVerifiedAdminUid() == null) {
                return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            }
            val existing = syncDao.getSupportThread(user.uid)
            if (existing != null) {
                return@withContext Result.success(
                    AdminChatThread(
                        uid = existing.uid,
                        userName = existing.userName,
                        userPhone = existing.userPhone,
                        lastMessage = existing.lastMessage,
                        updatedAtMillis = existing.lastMessageAtMillis,
                        unreadByAdmin = existing.unreadByAdmin.toLong()
                    )
                )
            }
            val now = System.currentTimeMillis()
            val entity = LocalSupportThreadEntity(
                uid = user.uid,
                userName = user.fullName.ifBlank { "مشترك نيترو" }.take(120),
                userPhone = user.phone.take(20),
                lastMessage = "",
                lastMessageAtMillis = now,
                unreadByAdmin = 0
            )
            syncDao.upsertSupportThread(entity)
            Result.success(
                AdminChatThread(
                    uid = entity.uid,
                    userName = entity.userName,
                    userPhone = entity.userPhone,
                    lastMessage = entity.lastMessage,
                    updatedAtMillis = entity.lastMessageAtMillis,
                    unreadByAdmin = 0L
                )
            )
        }

    suspend fun sendAdminReply(
        userUid: String,
        userName: String,
        userPhone: String,
        rawText: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        val cleanText = rawText.trim().take(2000)
        if (cleanText.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("لا يمكن إرسال رسالة فارغة"))
        }

        val now = System.currentTimeMillis()
        val msgId = "adm_${now}_${UUID.randomUUID().toString().take(8)}"
        syncDao.upsertSupportMessage(
            LocalSupportMessageEntity(
                id = msgId,
                threadUid = userUid,
                senderId = adminUid,
                isAdmin = true,
                text = cleanText,
                timestampMillis = now,
                deliveryStatus = "SENT",
                syncStatus = SyncRelayLifecycleStatus.LOCAL_SAVED.name
            )
        )
        syncDao.upsertSupportThread(
            LocalSupportThreadEntity(
                uid = userUid,
                userName = userName.ifBlank { "مشترك نيترو" }.take(120),
                userPhone = userPhone.take(20),
                lastMessage = cleanText,
                lastMessageAtMillis = now,
                unreadByAdmin = 0
            )
        )

        val payload = JSONObject().apply {
            put("threadUid", userUid)
            put("userName", userName.ifBlank { "مشترك نيترو" }.take(120))
            put("userPhone", userPhone.take(20))
            put("message", JSONObject().apply {
                put("id", msgId)
                put("senderId", adminUid)
                put("isAdmin", true)
                put("text", cleanText)
                put("timestampMillis", now)
            })
        }
        hybridSyncRepository.enqueueSyncEvent(
            eventType = SyncRelayEventType.SUPPORT_MESSAGE,
            entityId = msgId,
            recipientUid = userUid,
            payload = payload
        )
        hybridSyncRepository.enqueueSyncEvent(
            eventType = SyncRelayEventType.SUPPORT_READ_RECEIPT,
            entityId = "read_$userUid",
            recipientUid = userUid,
            payload = JSONObject().apply { put("threadUid", userUid) }
        )
        Result.success(Unit)
    }

    suspend fun setUserSoftDeleted(uid: String, deleted: Boolean): Result<Unit> =
        withContext(Dispatchers.IO) {
            val adminUid = requireVerifiedAdminUid()
                ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            val now = System.currentTimeMillis()
            val existing = syncDao.getLocalCustomer(uid)
            if (existing != null) {
                syncDao.upsertLocalCustomer(
                    existing.copy(
                        isDeleted = deleted,
                        lastSyncedAtMillis = now
                    )
                )
            }
            val action = if (deleted) "DELETE" else "RESTORE"
            syncDao.upsertTombstone(
                CustomerTombstoneEntity(
                    uid = uid,
                    action = action,
                    actorUid = adminUid,
                    timestampMillis = now
                )
            )
            hybridSyncRepository.enqueueSyncEvent(
                eventType = SyncRelayEventType.TOMBSTONE,
                entityId = uid,
                recipientUid = uid,
                payload = JSONObject().apply {
                    put("uid", uid)
                    put("action", action)
                    put("actorUid", adminUid)
                }
            )
            runCatching {
                firestore.collection("users").document(uid)
                    .update(
                        mapOf(
                            "is_deleted" to deleted,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
            }
            Result.success(Unit)
        }

    /**
     * Permanently deletes a customer from local Room + Firestore (`users/{uid}`,
     * subcollections, `uniqueness_index` name/phone entries) and releases their
     * `device_registry/{deviceHash}` entry (`status = "RELEASED"`, `active_uid = ""`)
     * so re-registration on the same device is allowed without multi-account flags.
     */
    suspend fun permanentlyDeleteCustomer(user: UserProfile): Result<Unit> =
        withContext(Dispatchers.IO) {
            val adminUid = requireVerifiedAdminUid()
                ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            val uid = user.uid.trim()
            if (uid.isEmpty()) {
                return@withContext Result.failure(IllegalArgumentException("معرف العميل غير صالح"))
            }
            val now = System.currentTimeMillis()
            val localRow = syncDao.getLocalCustomer(uid)
            var resolvedName = user.fullName.ifBlank { localRow?.fullName.orEmpty() }.trim()
            var resolvedPhone = user.phone.ifBlank { localRow?.phone.orEmpty() }.trim()
            var resolvedDeviceHash = user.deviceHash.ifBlank { localRow?.deviceHash.orEmpty() }.trim().lowercase()

            // 1. Inspect cloud users/{uid} before deletion to ensure exact uniqueness/device cleanup
            val userRef = firestore.collection("users").document(uid)
            runCatching {
                val userSnap = userRef.get().await()
                if (userSnap.exists()) {
                    if (resolvedName.isBlank()) resolvedName = userSnap.getString("full_name").orEmpty().trim()
                    if (resolvedPhone.isBlank()) resolvedPhone = userSnap.getString("phone").orEmpty().trim()
                    if (resolvedDeviceHash.isBlank()) resolvedDeviceHash = userSnap.getString("device_hash").orEmpty().trim().lowercase()
                }
            }

            // 2. Delete user subcollections & root document
            runCatching {
                for (sub in listOf("daily_usage", "vouchers", "wifi_devices", "app_usage_inbox", "support_inbox")) {
                    runCatching {
                        val subDocs = userRef.collection(sub).get().await().documents
                        subDocs.chunked(300).forEach { chunk ->
                            val b = firestore.batch()
                            chunk.forEach { b.delete(it.reference) }
                            b.commit().await()
                        }
                    }
                }
                userRef.delete().await()
            }

            // 3. Free uniqueness_index entries owned by this UID
            if (resolvedName.isNotBlank()) {
                runCatching {
                    val canonicalName = resolvedName.trim().replace(Regex("\\s+"), " ").lowercase()
                    val nameHash = NitroKeystoreManager.sha256Hex(canonicalName)
                    val nameRef = firestore.collection("uniqueness_index").document("name_$nameHash")
                    val snap = nameRef.get().await()
                    if (snap.exists() && snap.getString("uid") == uid) {
                        nameRef.delete().await()
                    }
                }
            }
            if (resolvedPhone.isNotBlank()) {
                runCatching {
                    val phoneHash = NitroKeystoreManager.sha256Hex(resolvedPhone.lowercase())
                    val phoneRef = firestore.collection("uniqueness_index").document("phone_$phoneHash")
                    val snap = phoneRef.get().await()
                    if (snap.exists() && snap.getString("uid") == uid) {
                        phoneRef.delete().await()
                    }
                }
            }

            // 4. Release device_registry so clean re-registration on the same device is never blocked
            var releasedAny = false
            if (resolvedDeviceHash.length == 64) {
                runCatching {
                    val devRef = firestore.collection("device_registry").document(resolvedDeviceHash)
                    val devSnap = devRef.get().await()
                    val alreadyClaimed = devSnap.getBoolean("welcome_gift_claimed") == true
                    val patch = WelcomeGiftAndDeviceGuardMath.buildReleasedDeviceRegistryMap(
                        deviceHash = resolvedDeviceHash,
                        deletedUid = uid,
                        existingWelcomeGiftClaimed = alreadyClaimed
                    ).toMutableMap()
                    patch["updated_at"] = FieldValue.serverTimestamp()
                    devRef.set(patch, SetOptions.merge()).await()
                    releasedAny = true
                }
            }
            if (!releasedAny) {
                runCatching {
                    val matches = firestore.collection("device_registry")
                        .whereEqualTo("active_uid", uid)
                        .get()
                        .await()
                        .documents
                    for (docSnap in matches) {
                        val alreadyClaimed = docSnap.getBoolean("welcome_gift_claimed") == true
                        val patch = WelcomeGiftAndDeviceGuardMath.buildReleasedDeviceRegistryMap(
                            deviceHash = docSnap.id,
                            deletedUid = uid,
                            existingWelcomeGiftClaimed = alreadyClaimed
                        ).toMutableMap()
                        patch["updated_at"] = FieldValue.serverTimestamp()
                        docSnap.reference.set(patch, SetOptions.merge()).await()
                    }
                }
            }

            // 5. Remove locally and record tombstone
            syncDao.deleteLocalCustomerByUid(uid)
            syncDao.upsertTombstone(
                CustomerTombstoneEntity(
                    uid = uid,
                    action = "DELETE_PERMANENT",
                    actorUid = adminUid,
                    timestampMillis = now
                )
            )
            hybridSyncRepository.enqueueSyncEvent(
                eventType = SyncRelayEventType.TOMBSTONE,
                entityId = uid,
                recipientUid = uid,
                payload = JSONObject().apply {
                    put("uid", uid)
                    put("action", "DELETE_PERMANENT")
                    put("actorUid", adminUid)
                }
            )
            Result.success(Unit)
        }

    suspend fun updateUserGameAttempts(uid: String, attempts: Int): Result<Unit> =
        withContext(Dispatchers.IO) {
            if (requireVerifiedAdminUid() == null) {
                return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            }
            val safe = attempts.coerceIn(0, 999)
            val now = System.currentTimeMillis()
            val existing = syncDao.getLocalCustomer(uid)
            if (existing != null) {
                syncDao.upsertLocalCustomer(
                    existing.copy(
                        remainingAttempts = safe,
                        totalAttempts = maxOf(existing.totalAttempts, safe),
                        lastSyncedAtMillis = now
                    )
                )
            }
            hybridSyncRepository.enqueueSyncEvent(
                eventType = SyncRelayEventType.ATTEMPTS_ADJUSTED,
                entityId = uid,
                recipientUid = uid,
                payload = JSONObject().apply {
                    put("uid", uid)
                    put("remainingAttempts", safe)
                }
            )
            runCatching {
                firestore.collection("users").document(uid)
                    .update(
                        mapOf(
                            "remaining_game_attempts" to safe,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
            }
            Result.success(Unit)
        }

    fun observeWheelGovernance(): Flow<WheelGovernanceConfig?> = callbackFlow {
        val cachedJson = runCatching { syncDao.getSetting(KEY_WHEEL_GOVERNANCE_CACHE) }.getOrNull()
        val cachedConfig = cachedJson?.let { WheelControlMath.fromConfigJson(it) }
        trySend(cachedConfig)

        val reg = firestore.collection(APP_SETTINGS_COLLECTION)
            .document(WHEEL_GOVERNANCE_DOC_ID)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    return@addSnapshotListener
                }
                if (snap == null || !snap.exists()) {
                    trySend(null)
                    return@addSnapshotListener
                }
                val rawJson = snap.getString("config_json").orEmpty()
                val updatedBy = snap.getString("updated_by_uid").orEmpty()
                val updatedAt = snap.getTimestamp("updated_at")?.toDate()?.time
                    ?: System.currentTimeMillis()
                val parsed = WheelControlMath.fromConfigJson(
                    rawJson = rawJson,
                    updatedByUid = updatedBy,
                    updatedAtMillis = updatedAt
                )
                trySend(parsed)
            }
        awaitClose { reg.remove() }
    }

    suspend fun saveWheelGovernanceConfig(
        config: WheelGovernanceConfig
    ): Result<WheelGovernanceConfig> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))

        val check = WheelControlMath.validateWheelGovernanceConfig(config)
        if (!check.valid) {
            return@withContext Result.failure(
                IllegalArgumentException(check.errorsAr.firstOrNull() ?: "إعدادات بطائق نيترو غير صالحة")
            )
        }

        val now = System.currentTimeMillis()
        val normalized = config.copy(
            updatedByUid = adminUid,
            updatedAtMillis = now
        )
        val payloadJson = WheelControlMath.toConfigJson(normalized)

        syncDao.setSetting(NitroLocalSettingEntity(KEY_WHEEL_GOVERNANCE_CACHE, payloadJson))

        runCatching {
            firestore.collection(APP_SETTINGS_COLLECTION)
                .document(WHEEL_GOVERNANCE_DOC_ID)
                .set(
                    mapOf(
                        "setting_id" to WHEEL_GOVERNANCE_DOC_ID,
                        "config_json" to payloadJson,
                        "total_win_probability" to check.totalWinProbability,
                        "odds_mode" to normalized.oddsMode.name,
                        "updated_by_uid" to adminUid,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                )
                .await()
        }.onFailure { err ->
            return@withContext Result.failure(err)
        }

        Result.success(normalized)
    }

    suspend fun savePortalDropdownContent(
        content: PortalDropdownContentConfig,
        fallback: PortalDropdownContentConfig
    ): Result<PortalDropdownContentConfig> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))

        val sanitized = DropdownContentMath.sanitize(
            draft = content.copy(updatedByUid = adminUid),
            fallback = fallback
        )
        val validation = DropdownContentMath.validate(sanitized)
        if (!validation.valid) {
            return@withContext Result.failure(
                IllegalArgumentException(validation.errorAr ?: "بيانات القائمة المنسدلة غير صالحة")
            )
        }

        val contentJson = DropdownContentMath.serializeContentJson(sanitized)
        val now = System.currentTimeMillis()
        val normalized = sanitized.copy(
            updatedByUid = adminUid,
            updatedAtMillis = now
        )

        syncDao.setSetting(NitroLocalSettingEntity(KEY_PORTAL_CONTENT_CACHE, contentJson))

        runCatching {
            firestore.collection(APP_SETTINGS_COLLECTION)
                .document(PORTAL_CONTENT_DOC_ID)
                .set(
                    mapOf(
                        "setting_id" to PORTAL_CONTENT_DOC_ID,
                        "content_json" to contentJson,
                        "packages_count" to normalized.packages.size,
                        "sales_points_count" to normalized.salesPoints.size,
                        "notes_count" to normalized.notes.size,
                        "updated_by_uid" to adminUid,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                )
                .await()
        }.onFailure { err ->
            return@withContext Result.failure(err)
        }

        Result.success(normalized)
    }

    fun loadLocalPinnedAdminTabs(uid: String): List<AdminDashboardTab> {
        if (uid.isBlank()) return emptyList()
        return runCatching {
            val raw = adminPrefs.getString("$KEY_PINNED_TABS_PREFIX$uid", null) ?: return emptyList()
            val arr = JSONArray(raw)
            val ids = (0 until arr.length()).mapNotNull { idx -> arr.optString(idx) }
            AdminControlHubMath.sanitizePinnedTabs(ids, AdminControlHubMath.MAX_PINNED_SECTIONS)
        }.getOrDefault(emptyList())
    }

    fun persistLocalPinnedAdminTabs(
        uid: String,
        tabs: List<AdminDashboardTab>
    ): List<AdminDashboardTab> {
        val clean = AdminControlHubMath.sanitizePinnedTabList(
            tabs,
            AdminControlHubMath.MAX_PINNED_SECTIONS
        )
        if (uid.isNotBlank()) {
            val arr = JSONArray()
            clean.forEach { tab -> arr.put(AdminControlHubMath.tabToWireId(tab)) }
            adminPrefs.edit().putString("$KEY_PINNED_TABS_PREFIX$uid", arr.toString()).apply()
        }
        return clean
    }

    fun loadLocalSectionUnseenCounts(uid: String): Map<AdminDashboardTab, Int> {
        if (uid.isBlank()) return AdminSectionAlertsMath.emptyUnseenCounts()
        return runCatching {
            val raw = adminPrefs.getString("$KEY_UNSEEN_COUNTS_PREFIX$uid", null)
                ?: return AdminSectionAlertsMath.emptyUnseenCounts()
            val obj = JSONObject(raw)
            val parsed = mutableMapOf<String, Int>()
            obj.keys().forEach { key ->
                parsed[key] = obj.optInt(key, 0)
            }
            AdminSectionAlertsMath.sanitizeUnseenCounts(parsed)
        }.getOrDefault(AdminSectionAlertsMath.emptyUnseenCounts())
    }

    fun persistLocalSectionUnseenCounts(uid: String, counts: Map<AdminDashboardTab, Int>) {
        if (uid.isBlank()) return
        val obj = JSONObject()
        counts.forEach { (tab, value) ->
            val sanitizedValue = if (tab == AdminDashboardTab.DATABASE) 0 else value.coerceAtLeast(0)
            obj.put(AdminControlHubMath.tabToWireId(tab), sanitizedValue)
        }
        adminPrefs.edit().putString("$KEY_UNSEEN_COUNTS_PREFIX$uid", obj.toString()).apply()
    }

    fun loadLocalNotificationLog(uid: String): List<AdminNotificationLogEntry> {
        if (uid.isBlank()) return emptyList()
        return runCatching {
            val raw = adminPrefs.getString("$KEY_NOTIFICATIONS_LOG_PREFIX$uid", null)
                ?: return emptyList()
            val arr = JSONArray(raw)
            val list = mutableListOf<AdminNotificationLogEntry>()
            val seen = HashSet<String>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id", "").trim()
                val tab = AdminControlHubMath.wireIdToTab(obj.optString("tab", "")) ?: continue
                if (tab == AdminDashboardTab.DATABASE) continue
                val headline = obj.optString("headline", "").trim()
                if (id.isBlank() || headline.isBlank() || !seen.add(id)) continue
                val meta = AdminControlHubMath.sectionMeta(tab)
                list.add(
                    AdminNotificationLogEntry(
                        id = id,
                        tab = tab,
                        sectionTitle = obj.optString("sectionTitle", meta.shortTitle).ifBlank { meta.shortTitle },
                        headline = headline,
                        summary = obj.optString("summary", ""),
                        deltaCount = obj.optInt("deltaCount", 1).coerceAtLeast(1),
                        createdAtMillis = obj.optLong("createdAtMillis", 0L).coerceAtLeast(0L),
                        isRead = obj.optBoolean("isRead", false)
                    )
                )
            }
            list.sortedByDescending { it.createdAtMillis }.take(AdminSectionAlertsMath.MAX_LOG_ENTRIES)
        }.getOrDefault(emptyList())
    }

    fun persistLocalNotificationLog(uid: String, entries: List<AdminNotificationLogEntry>) {
        if (uid.isBlank()) return
        val arr = JSONArray()
        entries
            .filter { it.tab != AdminDashboardTab.DATABASE }
            .take(AdminSectionAlertsMath.MAX_LOG_ENTRIES)
            .forEach { entry ->
                arr.put(
                    JSONObject().apply {
                        put("id", entry.id)
                        put("tab", AdminControlHubMath.tabToWireId(entry.tab))
                        put("sectionTitle", entry.sectionTitle)
                        put("headline", entry.headline)
                        put("summary", entry.summary)
                        put("deltaCount", entry.deltaCount.coerceAtLeast(1))
                        put("createdAtMillis", entry.createdAtMillis)
                        put("isRead", entry.isRead)
                    }
                )
            }
        adminPrefs.edit().putString("$KEY_NOTIFICATIONS_LOG_PREFIX$uid", arr.toString()).apply()
    }

    fun observePinnedAdminTabs(): Flow<List<AdminDashboardTab>> = callbackFlow {
        val adminUid = requireVerifiedAdminUid()
        if (adminUid == null) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        trySend(loadLocalPinnedAdminTabs(adminUid))

        val reg = firestore.collection(ADMIN_PREFERENCES_COLLECTION)
            .document(adminUid)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null || !snap.exists()) return@addSnapshotListener
                val rawList = (snap.get("pinned_sections") as? List<*>)
                    ?.mapNotNull { it as? String }
                    ?: emptyList()
                val clean = AdminControlHubMath.sanitizePinnedTabs(
                    rawList,
                    AdminControlHubMath.MAX_PINNED_SECTIONS
                )
                persistLocalPinnedAdminTabs(adminUid, clean)
                trySend(clean)
            }
        awaitClose { reg.remove() }
    }

    suspend fun savePinnedAdminTabs(tabs: List<AdminDashboardTab>): Result<List<AdminDashboardTab>> =
        withContext(Dispatchers.IO) {
            val adminUid = requireVerifiedAdminUid()
                ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            val clean = persistLocalPinnedAdminTabs(adminUid, tabs)
            val wireIds = clean.map { AdminControlHubMath.tabToWireId(it) }
            runCatching {
                firestore.collection(ADMIN_PREFERENCES_COLLECTION)
                    .document(adminUid)
                    .set(
                        mapOf(
                            "uid" to adminUid,
                            "pinned_sections" to wireIds,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
            }
            Result.success(clean)
        }

    // ─── Weekly Top 10 Consumers & Automatic Weekly Winner Archive (Local Room + Firestore) ───

    suspend fun loadLocalWeeklyTopConsumerArchives(): List<WeeklyTopConsumerArchiveRecord> =
        withContext(Dispatchers.IO) {
            val raw = syncDao.getSetting(KEY_WEEKLY_TOP_CONSUMERS_CACHE).orEmpty()
            TopConsumersMath.deserializeArchiveListFromJson(raw)
        }

    private suspend fun saveLocalWeeklyTopConsumerArchives(
        archives: List<WeeklyTopConsumerArchiveRecord>
    ) = withContext(Dispatchers.IO) {
        syncDao.setSetting(
            NitroLocalSettingEntity(
                key = KEY_WEEKLY_TOP_CONSUMERS_CACHE,
                value = TopConsumersMath.serializeArchiveListToJson(archives)
            )
        )
    }

    fun observeWeeklyTopConsumerArchives(): Flow<List<WeeklyTopConsumerArchiveRecord>> = callbackFlow {
        if (requireVerifiedAdminUid() == null) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        val initialLocal = loadLocalWeeklyTopConsumerArchives()
        trySend(initialLocal)

        val reg = firestore.collection(WEEKLY_TOP_CONSUMERS_COLLECTION)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null) return@addSnapshotListener
                val remote = snap.documents.mapNotNull { docSnap ->
                    val payload = docSnap.getString("snapshot_json")
                        ?.takeIf { it.isNotBlank() }
                        ?: docSnap.getString("payload_json").orEmpty()
                    TopConsumersMath.deserializeArchiveFromJson(payload)
                }
                val merged = TopConsumersMath.mergeWeeklyArchives(initialLocal, remote)
                trySend(merged)
            }
        awaitClose { reg.remove() }
    }

    suspend fun fetchWeeklyTopConsumerArchivesOnce(): List<WeeklyTopConsumerArchiveRecord> =
        withContext(Dispatchers.IO) {
            val local = loadLocalWeeklyTopConsumerArchives()
            if (requireVerifiedAdminUid() == null) return@withContext local
            val remote = runCatching {
                val snap = firestore.collection(WEEKLY_TOP_CONSUMERS_COLLECTION).get().await()
                snap.documents.mapNotNull { docSnap ->
                    val payload = docSnap.getString("snapshot_json")
                        ?.takeIf { it.isNotBlank() }
                        ?: docSnap.getString("payload_json").orEmpty()
                    TopConsumersMath.deserializeArchiveFromJson(payload)
                }
            }.getOrDefault(emptyList())
            val merged = TopConsumersMath.mergeWeeklyArchives(local, remote)
            saveLocalWeeklyTopConsumerArchives(merged)
            merged
        }

    suspend fun persistWeeklyArchiveToCloud(record: WeeklyTopConsumerArchiveRecord): Result<Unit> =
        withContext(Dispatchers.IO) {
            val adminUid = requireVerifiedAdminUid()
                ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
            val payloadJson = TopConsumersMath.serializeArchiveToJson(record)
            val win = TopConsumersMath.getAdenWeekWindowForWeekId(record.weekId)
            val startAtMillis = win?.startMillis
                ?: TopConsumersMath.parseYmdToAdenStartMillis(record.startYmd)
                ?: 0L
            val endAtMillis = win?.endMillis
                ?: ((TopConsumersMath.parseYmdToAdenStartMillis(record.endYmd) ?: 0L) + 86_399_999L)
            val hasSeparateDlUl = (record.totalWeeklyDownloadBytes + record.totalWeeklyUploadBytes) > 0L
            runCatching {
                firestore.collection(WEEKLY_TOP_CONSUMERS_COLLECTION)
                    .document(record.weekId)
                    .set(
                        mapOf(
                            "week_id" to record.weekId,
                            "start_ymd" to record.startYmd,
                            "end_ymd" to record.endYmd,
                            "start_at_millis" to startAtMillis,
                            "end_at_millis" to endAtMillis,
                            "status" to "FINALIZED",
                            "total_weekly_bytes" to record.totalWeeklyBytes,
                            "total_weekly_dl_bytes" to record.totalWeeklyDownloadBytes,
                            "total_weekly_ul_bytes" to record.totalWeeklyUploadBytes,
                            "has_separate_dl_ul" to hasSeparateDlUl,
                            "active_consumers_count" to record.activeConsumersCount,
                            "is_joint_tie" to record.isJointTie,
                            "winner_uids" to record.winners.map { it.uid },
                            "correction_count" to record.correctionCount,
                            "finalized_at_millis" to record.finalizedAtMillis,
                            "snapshot_json" to payloadJson,
                            "updated_by_uid" to adminUid,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
                Unit
            }
        }

    suspend fun autoFinalizeEndedWeeksIfNeeded(
        customers: List<LocalCustomerRecord>,
        voucherUsages: List<CustomerVoucherUsageRecord>,
        existingArchives: List<WeeklyTopConsumerArchiveRecord>,
        nowMillis: Long = System.currentTimeMillis()
    ): Pair<List<WeeklyTopConsumerArchiveRecord>, List<WeeklyTopConsumerArchiveRecord>> =
        withContext(Dispatchers.IO) {
            val adminUid = requireVerifiedAdminUid() ?: return@withContext (emptyList<WeeklyTopConsumerArchiveRecord>() to existingArchives)
            val endedWindows = TopConsumersMath.listEndedWeekWindowsWithData(voucherUsages, nowMillis)
            if (endedWindows.isEmpty()) return@withContext (emptyList<WeeklyTopConsumerArchiveRecord>() to existingArchives)

            val localNow = loadLocalWeeklyTopConsumerArchives()
            val mergedBefore = TopConsumersMath.mergeWeeklyArchives(localNow, existingArchives)
            val existingById = mergedBefore.associateBy { it.weekId }

            val newlyFinalized = mutableListOf<WeeklyTopConsumerArchiveRecord>()
            for (win in endedWindows) {
                if (existingById.containsKey(win.weekId)) continue
                val remoteExists = runCatching {
                    firestore.collection(WEEKLY_TOP_CONSUMERS_COLLECTION)
                        .document(win.weekId)
                        .get()
                        .await()
                        .exists()
                }.getOrDefault(false)
                if (remoteExists) continue

                val computation = TopConsumersMath.computeWeeklyTopConsumers(
                    customers = customers,
                    voucherUsages = voucherUsages,
                    window = win,
                    nowMillis = nowMillis
                )
                if (computation.totalWeeklyBytes <= 0L || computation.top10.isEmpty()) continue

                val archive = TopConsumersMath.buildWeeklyArchiveRecord(
                    computation = computation,
                    actorUid = adminUid,
                    nowMillis = nowMillis
                )
                persistWeeklyArchiveToCloud(archive)
                newlyFinalized.add(archive)
            }

            val mergedAfter = TopConsumersMath.mergeWeeklyArchives(mergedBefore, newlyFinalized)
            saveLocalWeeklyTopConsumerArchives(mergedAfter)
            newlyFinalized to mergedAfter
        }

    suspend fun commitAuditedWeeklyArchiveCorrection(
        archive: WeeklyTopConsumerArchiveRecord,
        customers: List<LocalCustomerRecord>,
        voucherUsages: List<CustomerVoucherUsageRecord>,
        reason: String,
        nowMillis: Long = System.currentTimeMillis()
    ): Result<List<WeeklyTopConsumerArchiveRecord>> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        runCatching {
            val disc = TopConsumersMath.detectFinalizedArchiveDiscrepancy(
                archive = archive,
                customers = customers,
                voucherUsages = voucherUsages,
                nowMillis = nowMillis
            )
            val corrected = TopConsumersMath.applyAuditedArchiveCorrection(
                archive = archive,
                liveComputation = disc.liveComputation,
                reason = reason,
                actorUid = adminUid,
                nowMillis = nowMillis
            )
            val localNow = loadLocalWeeklyTopConsumerArchives()
            val merged = TopConsumersMath.mergeWeeklyArchives(localNow, listOf(corrected))
            saveLocalWeeklyTopConsumerArchives(merged)
            persistWeeklyArchiveToCloud(corrected).getOrThrow()
            merged
        }
    }

    // ─── Home Weekly Winner Showcase & Automatic Prize Code Box ───

    fun observeWeeklyWinnerShowcase(): Flow<WeeklyWinnerShowcaseConfig> = callbackFlow {
        val cached = runCatching {
            WeeklyWinnerRewardsMath.deserializeShowcaseFromJson(
                syncDao.getSetting(KEY_WEEKLY_SHOWCASE_CACHE).orEmpty()
            )
        }.getOrDefault(WeeklyWinnerRewardsMath.defaultShowcase())
        trySend(cached)

        val reg = firestore.collection(APP_SETTINGS_COLLECTION)
            .document(WEEKLY_SHOWCASE_DOC_ID)
            .addSnapshotListener { snap, err ->
                if (err != null) return@addSnapshotListener
                if (snap == null || !snap.exists()) {
                    trySend(WeeklyWinnerRewardsMath.defaultShowcase())
                    return@addSnapshotListener
                }
                val parsed = WeeklyWinnerShowcaseConfig(
                    isVisible = snap.getBoolean("is_visible") != false,
                    weekId = snap.getString("week_id").orEmpty(),
                    startYmd = snap.getString("start_ymd").orEmpty(),
                    endYmd = snap.getString("end_ymd").orEmpty(),
                    isJointTie = snap.getBoolean("is_joint_tie") == true,
                    winners = WeeklyWinnerRewardsMath.deserializePublicWinnersJson(
                        snap.getString("winners_json").orEmpty()
                    ),
                    updatedAtMillis = snap.getTimestamp("updated_at")?.toDate()?.time
                        ?: System.currentTimeMillis(),
                    updatedByUid = snap.getString("updated_by_uid").orEmpty()
                )
                trySend(parsed)
            }
        awaitClose { reg.remove() }
    }

    suspend fun saveWeeklyWinnerShowcase(
        latestFinalizedArchive: WeeklyTopConsumerArchiveRecord?,
        isVisible: Boolean
    ): Result<WeeklyWinnerShowcaseConfig> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        val next = WeeklyWinnerRewardsMath.buildPublicWeeklyWinnerShowcase(
            latestFinalizedArchive = latestFinalizedArchive,
            isVisible = isVisible,
            actorUid = adminUid,
            nowMillis = System.currentTimeMillis()
        )
        runCatching {
            syncDao.setSetting(
                NitroLocalSettingEntity(
                    key = KEY_WEEKLY_SHOWCASE_CACHE,
                    value = WeeklyWinnerRewardsMath.serializeShowcaseToJson(next)
                )
            )
            firestore.collection(APP_SETTINGS_COLLECTION)
                .document(WEEKLY_SHOWCASE_DOC_ID)
                .set(
                    mapOf(
                        "setting_id" to WEEKLY_SHOWCASE_DOC_ID,
                        "is_visible" to next.isVisible,
                        "week_id" to next.weekId,
                        "start_ymd" to next.startYmd,
                        "end_ymd" to next.endYmd,
                        "is_joint_tie" to next.isJointTie,
                        "winners_json" to WeeklyWinnerRewardsMath.serializePublicWinnersJson(next.winners),
                        "updated_by_uid" to adminUid,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                )
                .await()
            next
        }
    }

    fun observeWeeklyWinnerRewardConfig(): Flow<WeeklyWinnerRewardConfig> = callbackFlow {
        if (requireVerifiedAdminUid() == null) {
            trySend(WeeklyWinnerRewardsMath.defaultRewardConfig())
            close()
            return@callbackFlow
        }
        val cached = runCatching {
            WeeklyWinnerRewardsMath.deserializeRewardConfigFromJson(
                syncDao.getSetting(KEY_WEEKLY_REWARD_CONFIG_CACHE).orEmpty()
            )
        }.getOrDefault(WeeklyWinnerRewardsMath.defaultRewardConfig())
        trySend(cached)

        val reg = firestore.collection(APP_SETTINGS_COLLECTION)
            .document(WEEKLY_REWARD_CONFIG_DOC_ID)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null || !snap.exists()) return@addSnapshotListener
                val cfg = WeeklyWinnerRewardConfig(
                    autoSendEnabled = snap.getBoolean("auto_send_enabled") == true,
                    giftLabel = snap.getString("gift_label")
                        ?.trim()
                        ?.ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL }
                        ?: WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL,
                    messageTemplate = snap.getString("message_template")
                        ?.trim()
                        ?.ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_CONGRATS_TEMPLATE }
                        ?: WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
                    updatedAtMillis = snap.getTimestamp("updated_at")?.toDate()?.time
                        ?: System.currentTimeMillis(),
                    updatedByUid = snap.getString("updated_by_uid").orEmpty()
                )
                trySend(cfg)
            }
        awaitClose { reg.remove() }
    }

    suspend fun saveWeeklyWinnerRewardConfig(
        autoSendEnabled: Boolean,
        giftLabel: String,
        messageTemplate: String
    ): Result<WeeklyWinnerRewardConfig> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        val now = System.currentTimeMillis()
        val cfg = WeeklyWinnerRewardConfig(
            autoSendEnabled = autoSendEnabled,
            giftLabel = giftLabel.trim().ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL }.take(120),
            messageTemplate = messageTemplate.trim().ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_CONGRATS_TEMPLATE }.take(500),
            updatedAtMillis = now,
            updatedByUid = adminUid
        )
        runCatching {
            syncDao.setSetting(
                NitroLocalSettingEntity(
                    key = KEY_WEEKLY_REWARD_CONFIG_CACHE,
                    value = WeeklyWinnerRewardsMath.serializeRewardConfigToJson(cfg)
                )
            )
            firestore.collection(APP_SETTINGS_COLLECTION)
                .document(WEEKLY_REWARD_CONFIG_DOC_ID)
                .set(
                    mapOf(
                        "setting_id" to WEEKLY_REWARD_CONFIG_DOC_ID,
                        "auto_send_enabled" to cfg.autoSendEnabled,
                        "gift_label" to cfg.giftLabel,
                        "message_template" to cfg.messageTemplate,
                        "updated_by_uid" to adminUid,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                )
                .await()
            cfg
        }
    }

    fun observeWeeklyPrizeCodes(): Flow<List<WeeklyPrizeCodeRecord>> = callbackFlow {
        if (requireVerifiedAdminUid() == null) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        val reg = firestore.collection(WEEKLY_PRIZE_CODES_COLLECTION)
            .orderBy("created_at_millis", Query.Direction.DESCENDING)
            .limit(300)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null) return@addSnapshotListener
                val rows = snap.documents.mapNotNull { d ->
                    val id = d.getString("id") ?: return@mapNotNull null
                    val code = d.getString("code") ?: return@mapNotNull null
                    val status = when (d.getString("status")) {
                        "SENT" -> WeeklyPrizeCodeStatus.SENT
                        "DISABLED" -> WeeklyPrizeCodeStatus.DISABLED
                        else -> WeeklyPrizeCodeStatus.AVAILABLE
                    }
                    WeeklyPrizeCodeRecord(
                        id = id,
                        code = code,
                        codeHash = d.getString("code_hash").orEmpty(),
                        maskedCode = d.getString("masked_code")
                            ?.takeIf { it.isNotBlank() }
                            ?: WeeklyWinnerRewardsMath.maskWeeklyPrizeCode(code),
                        label = d.getString("label").orEmpty(),
                        status = status,
                        assignedWeekId = d.getString("assigned_week_id")?.takeIf { it.isNotBlank() },
                        assignedWinnerUid = d.getString("assigned_winner_uid")?.takeIf { it.isNotBlank() },
                        assignedWinnerName = d.getString("assigned_winner_name")?.takeIf { it.isNotBlank() },
                        sentAtMillis = d.getLong("sent_at_millis")?.takeIf { it > 0L },
                        createdAtMillis = d.getLong("created_at_millis") ?: 0L,
                        createdByUid = d.getString("created_by_uid").orEmpty()
                    )
                }
                trySend(rows)
            }
        awaitClose { reg.remove() }
    }

    suspend fun addBulkWeeklyPrizeCodes(
        rawText: String,
        label: String,
        existingCodes: List<WeeklyPrizeCodeRecord>
    ): Result<Triple<Int, Int, List<String>>> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        val parsed = WeeklyWinnerRewardsMath.parseBulkWeeklyPrizeCodes(
            rawText = rawText,
            existingCodes = existingCodes.map { it.code }.toSet()
        )
        val cleanLabel = label.trim().ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL }.take(120)
        var addedCount = 0
        var duplicateCount = parsed.duplicateCount
        val baseNow = System.currentTimeMillis()

        runCatching {
            parsed.validCodes.forEachIndexed { idx, code ->
                val hash = WeeklyWinnerRewardsMath.sha256Hex(code)
                val id = "wpc_${hash.take(24)}"
                val docRef = firestore.collection(WEEKLY_PRIZE_CODES_COLLECTION).document(id)
                val existing = docRef.get().await()
                if (existing.exists()) {
                    duplicateCount += 1
                    return@forEachIndexed
                }
                docRef.set(
                    mapOf(
                        "id" to id,
                        "code" to code,
                        "code_hash" to hash,
                        "masked_code" to WeeklyWinnerRewardsMath.maskWeeklyPrizeCode(code),
                        "label" to cleanLabel,
                        "status" to "AVAILABLE",
                        "assigned_week_id" to "",
                        "assigned_winner_uid" to "",
                        "assigned_winner_name" to "",
                        "sent_at_millis" to 0L,
                        "created_at_millis" to (baseNow + idx),
                        "created_by_uid" to adminUid,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                ).await()
                addedCount += 1
            }
            Triple(addedCount, duplicateCount, parsed.invalidLines)
        }
    }

    suspend fun deleteWeeklyPrizeCode(codeId: String): Result<Unit> = withContext(Dispatchers.IO) {
        if (requireVerifiedAdminUid() == null) {
            return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        }
        runCatching {
            firestore.collection(WEEKLY_PRIZE_CODES_COLLECTION).document(codeId).delete().await()
            Unit
        }
    }

    private fun parseDeliveryDoc(d: com.google.firebase.firestore.DocumentSnapshot): WeeklyWinnerDeliveryRecord? {
        val deliveryId = d.getString("delivery_id") ?: return null
        val prizeCode = d.getString("prize_code") ?: return null
        return WeeklyWinnerDeliveryRecord(
            deliveryId = deliveryId,
            weekId = d.getString("week_id").orEmpty(),
            startYmd = d.getString("start_ymd").orEmpty(),
            endYmd = d.getString("end_ymd").orEmpty(),
            winnerUid = d.getString("winner_uid").orEmpty(),
            winnerName = d.getString("winner_name").orEmpty(),
            prizeCode = prizeCode,
            maskedCode = d.getString("masked_code")
                ?.takeIf { it.isNotBlank() }
                ?: WeeklyWinnerRewardsMath.maskWeeklyPrizeCode(prizeCode),
            giftLabel = d.getString("gift_label")
                ?.takeIf { it.isNotBlank() }
                ?: WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL,
            sentAtMillis = d.getLong("sent_at_millis") ?: 0L,
            sentByUid = d.getString("sent_by_uid").orEmpty(),
            acknowledgedAtMillis = d.getLong("acknowledged_at_millis")?.takeIf { it > 0L }
        )
    }

    fun observeAdminWeeklyWinnerDeliveries(): Flow<List<WeeklyWinnerDeliveryRecord>> = callbackFlow {
        if (requireVerifiedAdminUid() == null) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        val reg = firestore.collection(WEEKLY_WINNER_DELIVERIES_COLLECTION)
            .orderBy("sent_at_millis", Query.Direction.DESCENDING)
            .limit(200)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null) return@addSnapshotListener
                trySend(snap.documents.mapNotNull { parseDeliveryDoc(it) })
            }
        awaitClose { reg.remove() }
    }

    fun observeUserWeeklyWinnerDeliveries(uid: String?): Flow<List<WeeklyWinnerDeliveryRecord>> = callbackFlow {
        if (uid.isNullOrBlank()) {
            trySend(emptyList())
            close()
            return@callbackFlow
        }
        val reg = firestore.collection(WEEKLY_WINNER_DELIVERIES_COLLECTION)
            .whereEqualTo("winner_uid", uid)
            .limit(20)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null) return@addSnapshotListener
                val rows = snap.documents.mapNotNull { parseDeliveryDoc(it) }
                    .sortedByDescending { it.sentAtMillis }
                trySend(rows)
            }
        awaitClose { reg.remove() }
    }

    suspend fun acknowledgeWeeklyWinnerDelivery(deliveryId: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                firestore.collection(WEEKLY_WINNER_DELIVERIES_COLLECTION)
                    .document(deliveryId)
                    .update(
                        mapOf(
                            "acknowledged_at_millis" to System.currentTimeMillis(),
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
                Unit
            }
        }

    suspend fun executeWeeklyWinnerPrizeDeliveries(
        archive: WeeklyTopConsumerArchiveRecord,
        existingDeliveries: List<WeeklyWinnerDeliveryRecord>,
        prizeCodes: List<WeeklyPrizeCodeRecord>,
        rewardConfig: WeeklyWinnerRewardConfig,
        customers: List<LocalCustomerRecord>,
        ignoreAutoSendFlag: Boolean = false
    ): Result<Pair<Int, Int>> = withContext(Dispatchers.IO) {
        val adminUid = requireVerifiedAdminUid()
            ?: return@withContext Result.failure(SecurityException("صلاحية الإدارة MT مطلوبة"))
        val plan = WeeklyWinnerRewardsMath.planWeeklyWinnerPrizeAllocations(
            archive = archive,
            existingDeliveries = existingDeliveries,
            prizeCodes = prizeCodes,
            rewardConfig = rewardConfig,
            actorUid = adminUid,
            nowMillis = System.currentTimeMillis(),
            ignoreAutoSendFlag = ignoreAutoSendFlag
        )
        val customersByUid = customers.associateBy { it.uid }
        var sentCount = 0

        runCatching {
            for (item in plan.allocations) {
                val deliveryRef = firestore.collection(WEEKLY_WINNER_DELIVERIES_COLLECTION)
                    .document(item.deliveryRecord.deliveryId)
                if (deliveryRef.get().await().exists()) continue

                firestore.collection(WEEKLY_PRIZE_CODES_COLLECTION)
                    .document(item.updatedPrizeCodeRecord.id)
                    .set(
                        mapOf(
                            "id" to item.updatedPrizeCodeRecord.id,
                            "code" to item.updatedPrizeCodeRecord.code,
                            "code_hash" to item.updatedPrizeCodeRecord.codeHash,
                            "masked_code" to item.updatedPrizeCodeRecord.maskedCode,
                            "label" to item.updatedPrizeCodeRecord.label,
                            "status" to "SENT",
                            "assigned_week_id" to archive.weekId,
                            "assigned_winner_uid" to item.winner.uid,
                            "assigned_winner_name" to item.winner.customerName,
                            "sent_at_millis" to (item.updatedPrizeCodeRecord.sentAtMillis ?: System.currentTimeMillis()),
                            "created_at_millis" to item.updatedPrizeCodeRecord.createdAtMillis,
                            "created_by_uid" to item.updatedPrizeCodeRecord.createdByUid.ifBlank { adminUid },
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()

                deliveryRef.set(
                    mapOf(
                        "delivery_id" to item.deliveryRecord.deliveryId,
                        "week_id" to item.deliveryRecord.weekId,
                        "start_ymd" to item.deliveryRecord.startYmd,
                        "end_ymd" to item.deliveryRecord.endYmd,
                        "winner_uid" to item.deliveryRecord.winnerUid,
                        "winner_name" to item.deliveryRecord.winnerName,
                        "prize_code" to item.deliveryRecord.prizeCode,
                        "masked_code" to item.deliveryRecord.maskedCode,
                        "gift_label" to item.deliveryRecord.giftLabel,
                        "sent_at_millis" to item.deliveryRecord.sentAtMillis,
                        "sent_by_uid" to adminUid,
                        "acknowledged_at_millis" to 0L,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                ).await()

                val cust = customersByUid[item.winner.uid]
                sendAdminReply(
                    userUid = item.winner.uid,
                    userName = item.winner.customerName,
                    userPhone = cust?.phone.orEmpty(),
                    rawText = item.chatMessageText
                )
                sentCount += 1
            }
            sentCount to plan.outOfStockWinners.size
        }
    }

    companion object {
        private const val ADMIN_PREFS_NAME = "nitro_admin_preferences_prefs"
        private const val ADMIN_PREFERENCES_COLLECTION = "admin_preferences"
        private const val WEEKLY_TOP_CONSUMERS_COLLECTION = "weekly_top_consumers"
        private const val WEEKLY_PRIZE_CODES_COLLECTION = "weekly_prize_codes"
        private const val WEEKLY_WINNER_DELIVERIES_COLLECTION = "weekly_winner_deliveries"
        private const val WEEKLY_SHOWCASE_DOC_ID = "weekly_winner_showcase"
        private const val WEEKLY_REWARD_CONFIG_DOC_ID = "weekly_winner_reward_config"
        private const val KEY_WEEKLY_TOP_CONSUMERS_CACHE = "weekly_top_consumers_archives_json"
        private const val KEY_WEEKLY_SHOWCASE_CACHE = "weekly_winner_showcase_json"
        private const val KEY_WEEKLY_REWARD_CONFIG_CACHE = "weekly_winner_reward_config_json"
        private const val KEY_PINNED_TABS_PREFIX = "pinned_tabs_"
        private const val KEY_UNSEEN_COUNTS_PREFIX = "unseen_counts_"
        private const val KEY_NOTIFICATIONS_LOG_PREFIX = "notifications_log_"
        private const val APP_SETTINGS_COLLECTION = "app_settings"
        private const val WHEEL_GOVERNANCE_DOC_ID = "wheel_governance"
        private const val KEY_WHEEL_GOVERNANCE_CACHE = "wheel_governance_config_json"
        private const val PORTAL_CONTENT_DOC_ID = "portal_content"
        private const val KEY_PORTAL_CONTENT_CACHE = "portal_content_json"
    }
}
