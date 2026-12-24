package com.nitro.hotspot.data.repository

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.NitroLocalSettingEntity
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.local.UserMyPrizeEntity
import com.nitro.hotspot.data.local.WheelWinnerEntity
import com.nitro.hotspot.data.model.LuckGamePlayResponse
import com.nitro.hotspot.data.model.LuckGameStatusResponse
import com.nitro.hotspot.data.model.LuckGameType
import com.nitro.hotspot.data.model.NitroCardOutcome
import com.nitro.hotspot.data.model.NitroScratchCardSlot
import com.nitro.hotspot.data.model.NitroScratchRoundState
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.UserMyPrizeRecord
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.security.NitroKeystoreManager
import com.nitro.hotspot.utils.HybridSyncMath
import com.nitro.hotspot.utils.LuckGameLogic
import com.nitro.hotspot.utils.WheelControlMath
import com.nitro.hotspot.utils.WheelGovernanceConfig
import android.util.Base64
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class LuckGameRepository(
    context: Context,
    private val voucherVaultRepository: VoucherVaultRepository,
    private val authRepository: AuthRepository,
    private val syncDao: NitroLocalSyncDao,
    private val hybridSyncRepository: HybridSyncRepository,
    private val hotspotRepository: HotspotRepository
) {
    private val appContext = context.applicationContext
    private val revealMutex = Mutex()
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

    private fun isAppsScriptConfigured(): Boolean =
        APPS_SCRIPT_URL.startsWith("https://") && !APPS_SCRIPT_URL.contains("YOUR_SCRIPT_ID")

    fun observeWheelGovernance(): Flow<WheelGovernanceConfig> = callbackFlow {
        val packages = hotspotRepository.config.value.packages
        val fallback = runCatching {
            syncDao.getSetting(KEY_WHEEL_GOVERNANCE_CACHE)?.let {
                WheelControlMath.fromConfigJson(it)
            }
        }.getOrNull() ?: WheelControlMath.createDefaultWheelGovernanceConfig(packages = packages)
        trySend(fallback)

        val reg = firestore.collection(APP_SETTINGS_COLLECTION)
            .document(WHEEL_GOVERNANCE_DOC_ID)
            .addSnapshotListener { snap, err ->
                if (err != null || snap == null || !snap.exists()) return@addSnapshotListener
                val rawJson = snap.getString("config_json").orEmpty()
                val updatedBy = snap.getString("updated_by_uid").orEmpty()
                val updatedAt = snap.getTimestamp("updated_at")?.toDate()?.time
                    ?: System.currentTimeMillis()
                val parsed = WheelControlMath.fromConfigJson(rawJson, updatedBy, updatedAt)
                if (parsed != null) {
                    trySend(parsed)
                }
            }
        awaitClose { reg.remove() }
    }

    private suspend fun fetchWheelGovernance(): WheelGovernanceConfig {
        val packages = hotspotRepository.config.value.packages
        val remote = runCatching {
            val snap = firestore.collection(APP_SETTINGS_COLLECTION)
                .document(WHEEL_GOVERNANCE_DOC_ID)
                .get()
                .await()
            if (snap.exists()) {
                val rawJson = snap.getString("config_json").orEmpty()
                val updatedBy = snap.getString("updated_by_uid").orEmpty()
                val updatedAt = snap.getTimestamp("updated_at")?.toDate()?.time
                    ?: System.currentTimeMillis()
                WheelControlMath.fromConfigJson(rawJson, updatedBy, updatedAt)?.also { cfg ->
                    syncDao.setSetting(
                        NitroLocalSettingEntity(
                            KEY_WHEEL_GOVERNANCE_CACHE,
                            WheelControlMath.toConfigJson(cfg)
                        )
                    )
                }
            } else {
                null
            }
        }.getOrNull()

        val cached = remote ?: runCatching {
            syncDao.getSetting(KEY_WHEEL_GOVERNANCE_CACHE)?.let {
                WheelControlMath.fromConfigJson(it)
            }
        }.getOrNull()

        return cached ?: WheelControlMath.createDefaultWheelGovernanceConfig(packages = packages)
    }

    fun observeCustomerGifts(uid: String): Flow<List<UserMyPrizeRecord>> {
        val cleanUid = uid.trim()
        return syncDao.observeUserMyPrizesForUid(cleanUid).map { rows ->
            LuckGameLogic.filterVisibleCustomerGifts(
                records = rows.map { it.toDomain() },
                targetUid = cleanUid
            )
        }
    }

    suspend fun syncCustomerGiftsFromCloud(uid: String): Int = withContext(Dispatchers.IO) {
        val cleanUid = uid.trim()
        val user = firebaseAuth.currentUser
        if (cleanUid.isBlank() || user == null || !user.isEmailVerified || user.uid != cleanUid) {
            return@withContext 0
        }
        return@withContext runCatching {
            val snap = firestore.collection(USER_MY_PRIZES_COLLECTION)
                .whereEqualTo("uid", cleanUid)
                .get()
                .await()
            val entities = snap.documents.mapNotNull { doc ->
                val prizeCode = doc.getString("prize_code")?.trim().orEmpty()
                val prizeDeliveryId = (doc.getString("prize_delivery_id") ?: doc.id).trim()
                if (prizeDeliveryId.isBlank() || prizeCode.isBlank()) return@mapNotNull null
                val hiddenByCustomer = doc.getBoolean("hidden_by_customer") == true
                val awardedAt = doc.getLong("awarded_at_millis")
                    ?: doc.getTimestamp("delivered_at")?.toDate()?.time
                    ?: System.currentTimeMillis()
                val deliveredAt = doc.getLong("delivered_at_millis") ?: awardedAt
                UserMyPrizeEntity(
                    prizeDeliveryId = prizeDeliveryId,
                    uid = cleanUid,
                    cardId = doc.getString("card_id").orEmpty().ifBlank { prizeDeliveryId },
                    roundId = doc.getString("round_id").orEmpty().ifBlank { "round_cloud" },
                    prizeId = doc.getString("prize_id").orEmpty(),
                    prizeProfile = doc.getString("prize_profile").orEmpty().ifBlank { "هدية نيترو" },
                    prizeCode = prizeCode,
                    maskedCode = doc.getString("masked_code").orEmpty()
                        .ifBlank { HybridSyncMath.maskUsedVoucherCode(prizeCode) },
                    sourceGame = doc.getString("source_game").orEmpty().ifBlank { "NITRO_CARDS" },
                    status = doc.getString("status").orEmpty().ifBlank { "DELIVERED" },
                    awardedAtMillis = awardedAt,
                    deliveredAtMillis = deliveredAt,
                    acknowledgedAtMillis = doc.getLong("acknowledged_at_millis"),
                    expiresAtMillis = doc.getLong("expires_at_millis"),
                    fulfilledFromBackorder = doc.getBoolean("fulfilled_from_backorder") == true,
                    hiddenByCustomer = hiddenByCustomer,
                    hiddenAtMillis = doc.getLong("hidden_at_millis")
                )
            }
            if (entities.isNotEmpty()) {
                syncDao.upsertUserMyPrizes(entities)
            }
            entities.size
        }.getOrDefault(0)
    }

    suspend fun softDeleteCustomerGift(
        uid: String,
        prizeDeliveryId: String
    ): Result<Unit> = withContext(Dispatchers.IO) {
        val cleanUid = uid.trim()
        val cleanId = prizeDeliveryId.trim()
        if (cleanUid.isBlank() || cleanId.isBlank()) {
            return@withContext Result.failure(IllegalArgumentException("بيانات الهدية غير صالحة"))
        }
        val now = System.currentTimeMillis()
        syncDao.markCustomerGiftHidden(cleanUid, cleanId, now)

        val user = firebaseAuth.currentUser
        if (user != null && user.isEmailVerified && user.uid == cleanUid) {
            runCatching {
                firestore.collection(USER_MY_PRIZES_COLLECTION)
                    .document(cleanId)
                    .update(
                        mapOf(
                            "hidden_by_customer" to true,
                            "hidden_at_millis" to now
                        )
                    )
                    .await()
            }
        }
        Result.success(Unit)
    }

    suspend fun getOrCreateActiveRound(
        uid: String,
        forceNew: Boolean = false
    ): Result<NitroScratchRoundState> = withContext(Dispatchers.IO) {
        revealMutex.withLock {
            val scopeUid = uid.trim().ifBlank { firebaseAuth.currentUser?.uid.orEmpty() }
                .ifBlank { "local_guest" }
            val settingKey = "${KEY_ACTIVE_NITRO_ROUND_PREFIX}$scopeUid"

            if (!forceNew) {
                val savedJson = syncDao.getSetting(settingKey)
                val existing = savedJson?.let { deserializeRoundState(it) }
                if (existing != null && !existing.isCompleted) {
                    return@withLock Result.success(existing)
                }
            }

            val governance = fetchWheelGovernance()
            if (!governance.gameEnabled) {
                return@withLock Result.failure(
                    IllegalStateException("لعبة بطائق نيترو متوقفة حالياً من الإدارة")
                )
            }

            val now = System.currentTimeMillis()
            val roundId = "rnd_${java.lang.Long.toString(now, 36)}_${randomHexBytes(4)}"
            val cards = mutableListOf<NitroScratchCardSlot>()
            val sealedArray = JSONArray()
            val cardIdsArray = JSONArray()

            for (idx in 0 until LuckGameLogic.NITRO_CARDS_COUNT) {
                val cardId = "nc_${roundId}_${idx}_${randomHexBytes(4)}"
                val rolled = WheelControlMath.rollOutcome(governance.prizeOddsRules)
                cards.add(
                    NitroScratchCardSlot(
                        cardId = cardId,
                        cardIndex = idx,
                        revealed = false,
                        outcome = NitroCardOutcome.UNREVEALED
                    )
                )
                cardIdsArray.put(cardId)
                sealedArray.put(
                    JSONObject().apply {
                        put("cardId", cardId)
                        put("cardIndex", idx)
                        put("roundId", roundId)
                        put("uid", scopeUid)
                        put("createdAtMillis", now + idx)
                        put("isWinner", rolled.isWinner)
                        put("prizeRuleId", if (rolled.isWinner) "kotlin_rule_$idx" else JSONObject.NULL)
                        put(
                            "prizeProfile",
                            if (rolled.isWinner && !rolled.wonPrizeProfile.isNullOrBlank()) {
                                rolled.wonPrizeProfile
                            } else {
                                JSONObject.NULL
                            }
                        )
                        put("rollBasisPoints", rolled.rollBps)
                    }
                )
            }

            val sealedJson = sealedArray.toString()
            val user = firebaseAuth.currentUser
            if (user != null && user.isEmailVerified && user.uid == scopeUid) {
                val projectId = runCatching {
                    FirebaseApp.getInstance().options.projectId.orEmpty()
                }.getOrDefault("").ifBlank { "speedy-surf-98spf" }
                val sealedCipher = runCatching {
                    sealCardOutcomesAesGcm(
                        uid = scopeUid,
                        roundId = roundId,
                        projectId = projectId,
                        sealedJson = sealedJson
                    )
                }.getOrElse { err ->
                    Log.e(TAG, "Failed to seal round cipher: ${err.message}", err)
                    return@withLock Result.failure(
                        IllegalStateException("تعذر تشفير مجموعة البطاقات الجديدة")
                    )
                }

                val userRef = firestore.collection("users").document(scopeUid)
                val roundDocId = "${scopeUid}_${roundId}"
                val roundRef = firestore.collection(NITRO_CARD_ROUNDS_COLLECTION).document(roundDocId)

                val syncRes = runCatching {
                    firestore.runTransaction { tx ->
                        val userSnap = tx.get(userRef)
                        if (!userSnap.exists() || userSnap.getBoolean("is_deleted") == true) {
                            throw IllegalStateException("حساب المشترك غير متاح حالياً")
                        }
                        val remainingAttempts = (userSnap.getLong("remaining_game_attempts")?.toInt() ?: 3)
                            .coerceAtLeast(0)
                        if (remainingAttempts < 1) {
                            throw IllegalStateException("نفذت محاولاتك حالياً. يمكنك الحصول على محاولات إضافية لمتابعة اللعب في بطائق نيترو.")
                        }
                        tx.set(
                            roundRef,
                            mapOf(
                                "round_id" to roundId,
                                "uid" to scopeUid,
                                "status" to "ACTIVE",
                                "total_cards" to LuckGameLogic.NITRO_CARDS_COUNT,
                                "revealed_count" to 0,
                                "card_ids_json" to cardIdsArray.toString(),
                                "revealed_card_ids_json" to "[]",
                                "sealed_outcomes_cipher" to sealedCipher,
                                "created_at_millis" to now,
                                "completed_at_millis" to null,
                                "created_at" to FieldValue.serverTimestamp(),
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                        tx.update(
                            userRef,
                            mapOf(
                                "active_nitro_round_id" to roundId,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                    }.await()
                }
                if (syncRes.isFailure) {
                    val cause = syncRes.exceptionOrNull()
                    val msg = if (cause is IllegalStateException && !cause.message.isNullOrBlank()) {
                        cause.message!!
                    } else {
                        "تعذر إنشاء مجموعة بطائق جديدة على الخادم، تحقق من الاتصال وحاول مجدداً"
                    }
                    return@withLock Result.failure(IllegalStateException(msg))
                }
            }

            val newRound = NitroScratchRoundState(
                roundId = roundId,
                uid = scopeUid,
                cards = cards,
                sealedOutcomesJson = sealedJson,
                revealedCount = 0,
                createdAtMillis = now,
                completedAtMillis = null
            )

            syncDao.setSetting(
                NitroLocalSettingEntity(settingKey, serializeRoundState(newRound))
            )
            Result.success(newRound)
        }
    }

    suspend fun revealNitroCard(
        roundId: String,
        cardId: String,
        cardIndex: Int,
        voucher: String,
        mac: String,
        sourceProfile: String
    ): Result<LuckGamePlayResponse> = withContext(Dispatchers.IO) {
        revealMutex.withLock {
            val cleanVoucher = voucher.trim()
            if (cleanVoucher.isEmpty()) {
                return@withLock Result.failure(
                    IllegalArgumentException("لا يوجد كرت نشط للعب")
                )
            }

            val governance = fetchWheelGovernance()
            if (!governance.gameEnabled) {
                return@withLock Result.failure(
                    IllegalStateException("تم إيقاف لعبة بطائق نيترو مؤقتاً من الإدارة")
                )
            }

            val user = firebaseAuth.currentUser
            val uid = user?.uid
            val isVerifiedUser = uid != null && user.isEmailVerified
            if (uid != null && !isVerifiedUser) {
                return@withLock Result.failure(
                    IllegalStateException("يجب تفعيل البريد الإلكتروني أولاً قبل اللعب")
                )
            }

            val scopeUid = uid ?: "local_guest"
            val settingKey = "${KEY_ACTIVE_NITRO_ROUND_PREFIX}$scopeUid"
            val currentRound = syncDao.getSetting(settingKey)?.let { deserializeRoundState(it) }
                ?: return@withLock Result.failure(
                    IllegalStateException("لا توجد جولة بطاقات نشطة حالياً")
                )

            if (currentRound.roundId != roundId) {
                return@withLock Result.failure(
                    IllegalStateException("الجولة المطلوبة لم تعد نشطة — أعد تحميل البطاقات")
                )
            }

            val targetSlot = currentRound.cards.firstOrNull { it.cardId == cardId }
                ?: return@withLock Result.failure(
                    IllegalArgumentException("البطاقة غير موجودة في هذه المجموعة")
                )

            if (targetSlot.revealed) {
                val remainingNow = (authRepository.currentUserProfile.value?.remainingGameAttempts
                    ?: uid?.let { syncDao.getLocalCustomer(it)?.remainingAttempts }
                    ?: 0).coerceAtLeast(0)
                return@withLock Result.success(
                    LuckGamePlayResponse(
                        isWinner = targetSlot.outcome != NitroCardOutcome.LOSS,
                        freeVoucher = targetSlot.prizeCode,
                        prizeProfile = targetSlot.prizeProfile,
                        remainingAttempts = remainingNow,
                        message = targetSlot.statusMessageAr.ifBlank { "تم كشف هذه البطاقة مسبقاً" },
                        outcome = targetSlot.outcome,
                        cardId = cardId,
                        roundId = roundId
                    )
                )
            }

            if (isAppsScriptConfigured()) {
                val parsed = try {
                    val payload = LuckGameLogic.buildPlaySpinPayload(
                        secret = GAME_API_SECRET,
                        voucher = cleanVoucher,
                        mac = mac.ifBlank { "00:00:00:00:00:00" }
                    )
                    val rawResponse = postJsonFollowingRedirects(APPS_SCRIPT_URL, payload)
                    LuckGameLogic.parsePlaySpinResponse(rawResponse)
                        ?: return@withLock Result.failure(
                            IllegalStateException("تعذر قراءة نتيجة البطاقة من الخادم")
                        )
                } catch (e: Exception) {
                    Log.e(TAG, "reveal_nitro_card remote failed: ${e.message}", e)
                    return@withLock Result.failure(
                        IllegalStateException("تعذر الاتصال بخادم الجوائز، حاول مجدداً")
                    )
                }

                if (parsed.isWinner && parsed.freeVoucher.isNotBlank()) {
                    persistWinnerReward(
                        sourceVoucher = cleanVoucher,
                        sourceProfile = sourceProfile,
                        freeVoucher = parsed.freeVoucher,
                        prizeProfile = parsed.prizeProfile,
                        cardId = cardId,
                        roundId = roundId,
                        prizeId = cardId,
                        gameType = LuckGameType.NITRO_CARDS,
                        deliveryStatus = "DELIVERED"
                    )
                }
                val finalResponse = parsed.copy(cardId = cardId, roundId = roundId)
                updateRoundWithReveal(settingKey, currentRound, cardId, finalResponse)
                return@withLock Result.success(finalResponse)
            }

            val sealedOutcome = extractSealedOutcome(currentRound.sealedOutcomesJson, cardId)
                ?: WheelControlMath.rollOutcome(governance.prizeOddsRules).let { r ->
                    SealedCardOutcome(r.isWinner, r.wonPrizeProfile.orEmpty())
                }

            val isWinner = sealedOutcome.isWinner
            val wonPrizeProfile = sealedOutcome.prizeProfile.ifBlank { null }
            val resolvedDefaultPrize = wonPrizeProfile ?: WheelControlMath.DEFAULT_PRIZE_PROFILE_LABEL
            val preAssignedPrize = if (isWinner && authRepository.isVerifiedAdmin.value) {
                pickLocalAvailablePrize(wonPrizeProfile)
            } else {
                null
            }
            // Initial transaction always writes LOSS or PENDING_STOCK with null prize_code
            // so firestore.rules nitro_card_records create rule is satisfied alongside
            // the backorder/stockout alert created below. Verified admins upgrade to WIN
            // with the decrypted prize code in a follow-up admin update.
            val initialOutcome = if (!isWinner) "LOSS" else "PENDING_STOCK"
            val initialMessage = when (initialOutcome) {
                "LOSS" -> "حظاً أوفر في المحاولة القادمة!"
                else -> "مبروك الفوز! تم إرسال طلب الكرت للإدارة MT وسيصلك تلقائياً فور التخصيص."
            }

            val nextRemaining: Int
            val nowMillis = System.currentTimeMillis()
            if (isVerifiedUser && uid != null) {
                val userRef = firestore.collection("users").document(uid)
                val roundDocId = "${uid}_${roundId}"
                val roundRef = firestore.collection(NITRO_CARD_ROUNDS_COLLECTION).document(roundDocId)
                val cardRecordRef = firestore.collection(NITRO_CARD_RECORDS_COLLECTION).document(cardId)

                val txResult = runCatching {
                    firestore.runTransaction { tx ->
                        val userSnap = tx.get(userRef)
                        if (!userSnap.exists() || userSnap.getBoolean("is_deleted") == true) {
                            throw IllegalStateException("حساب العميل غير متاح أو تم إغلاقه")
                        }
                        val roundSnap = tx.get(roundRef)
                        if (!roundSnap.exists() || roundSnap.getString("uid") != uid) {
                            throw IllegalStateException("الجولة المطلوبة غير موجودة على الخادم — أعد تحميل البطاقات")
                        }
                        if (roundSnap.getString("status") == "COMPLETED") {
                            throw IllegalStateException("تم كشف جميع بطاقات هذه الجولة مسبقاً")
                        }
                        val existingCardSnap = tx.get(cardRecordRef)
                        if (existingCardSnap.exists()) {
                            throw IllegalStateException("تم كشف هذه البطاقة مسبقاً")
                        }
                        val currentAttempts = (userSnap.getLong("remaining_game_attempts")?.toInt() ?: 3)
                            .coerceAtLeast(0)
                        if (currentAttempts <= 0) {
                            throw IllegalStateException("لا توجد محاولات متاحة حالياً — شاهد إعلاناً للحصول على محاولات إضافية")
                        }
                        val prevRevealedRaw = roundSnap.getString("revealed_card_ids_json").orEmpty()
                        val revealedIds = parseJsonStringList(prevRevealedRaw)
                        if (revealedIds.contains(cardId)) {
                            throw IllegalStateException("تم كشف هذه البطاقة مسبقاً")
                        }
                        val prevRevealedCount = (roundSnap.getLong("revealed_count")?.toInt() ?: revealedIds.size)
                            .coerceAtLeast(0)
                        if (prevRevealedCount >= LuckGameLogic.NITRO_CARDS_COUNT) {
                            throw IllegalStateException("تم كشف جميع بطاقات هذه الجولة مسبقاً")
                        }
                        val nextRevealedIds = revealedIds + cardId
                        val nextRevealedCount = prevRevealedCount + 1
                        val isNowCompleted = nextRevealedCount >= LuckGameLogic.NITRO_CARDS_COUNT
                        val nextRevealedJson = JSONArray(nextRevealedIds).toString()

                        val updatedRemaining = (currentAttempts - 1).coerceAtLeast(0)
                        val recordCreatedAtMillis = currentRound.createdAtMillis.takeIf { it > 0L } ?: nowMillis
                        tx.set(
                            cardRecordRef,
                            mapOf(
                                "card_id" to cardId,
                                "card_index" to cardIndex.coerceIn(0, 5),
                                "round_id" to roundId,
                                "uid" to uid,
                                "created_at_millis" to recordCreatedAtMillis,
                                "revealed_at_millis" to nowMillis,
                                "outcome" to initialOutcome,
                                "is_winner" to isWinner,
                                "prize_id" to null,
                                "prize_profile" to if (isWinner) resolvedDefaultPrize.take(120) else null,
                                "prize_code" to null,
                                "masked_prize_code" to null,
                                "attempt_consumed" to true,
                                "reveal_request_id" to "rev_$cardId",
                                "status_message_ar" to initialMessage.take(300),
                                "revealed_at" to FieldValue.serverTimestamp()
                            )
                        )
                        tx.update(
                            roundRef,
                            mapOf(
                                "status" to if (isNowCompleted) "COMPLETED" else "ACTIVE",
                                "revealed_count" to nextRevealedCount,
                                "revealed_card_ids_json" to nextRevealedJson,
                                "completed_at_millis" to if (isNowCompleted) nowMillis else null,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                        tx.update(
                            userRef,
                            mapOf(
                                "remaining_game_attempts" to updatedRemaining,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                        if (isWinner) {
                            val userName = userSnap.getString("full_name")?.trim()
                                ?.takeIf { it.isNotEmpty() }?.take(120)
                                ?: "مشترك نيترو"
                            val userPhone = userSnap.getString("phone")?.trim().orEmpty().take(32)
                            val prizeProfileSafe = resolvedDefaultPrize.take(120)
                            val backorderRef = firestore.collection(NITRO_PRIZE_BACKORDERS_COLLECTION).document(cardId)
                            tx.set(
                                backorderRef,
                                mapOf(
                                    "backorder_id" to cardId,
                                    "card_id" to cardId,
                                    "round_id" to roundId,
                                    "uid" to uid,
                                    "user_name" to userName,
                                    "user_phone" to userPhone,
                                    "prize_profile" to prizeProfileSafe,
                                    "status" to "PENDING_STOCK",
                                    "created_at_millis" to nowMillis,
                                    "fulfilled_at_millis" to null,
                                    "fulfilled_prize_id" to null,
                                    "fulfilled_masked_code" to null,
                                    "customer_notified_at_millis" to null,
                                    "created_at" to FieldValue.serverTimestamp()
                                )
                            )
                            val alertId = "stockout_$cardId"
                            val alertRef = firestore.collection(ADMIN_ALERTS_COLLECTION).document(alertId)
                            val alertMsg = "تنبيه نفاد مخزون الجوائز: ربح العميل ($userName) جائزة ($prizeProfileSafe) في بطائق نيترو ولا توجد أكواد متاحة حالياً. عدد الجوائز المعلقة بانتظار التزويد: 1."
                            tx.set(
                                alertRef,
                                mapOf(
                                    "alert_id" to alertId,
                                    "type" to "PRIZE_STOCK_DEPLETED",
                                    "severity" to "HIGH",
                                    "triggered_by_uid" to uid,
                                    "triggered_by_card_id" to cardId,
                                    "triggered_by_round_id" to roundId,
                                    "pending_backorders_count" to 1,
                                    "message_ar" to alertMsg.take(400),
                                    "created_at_millis" to nowMillis,
                                    "resolved_at_millis" to null,
                                    "resolved" to false,
                                    "created_at" to FieldValue.serverTimestamp()
                                )
                            )
                        }
                        updatedRemaining
                    }.await()
                }
                if (txResult.isFailure) {
                    val cause = txResult.exceptionOrNull()
                    val msg = if (cause is IllegalStateException && !cause.message.isNullOrBlank()) {
                        cause.message!!
                    } else {
                        "تعذر خصم المحاولة من الخادم، تحقق من الاتصال وحاول مجدداً"
                    }
                    return@withLock Result.failure(IllegalStateException(msg))
                }
                nextRemaining = txResult.getOrThrow()
                syncDao.getLocalCustomer(uid)?.let { cust ->
                    syncDao.upsertLocalCustomer(cust.copy(remainingAttempts = nextRemaining))
                }
            } else {
                val localAttempts = (authRepository.currentUserProfile.value?.remainingGameAttempts ?: 0)
                    .coerceAtLeast(0)
                if (localAttempts <= 0) {
                    return@withLock Result.failure(
                        IllegalStateException("لا توجد محاولات متاحة حالياً — شاهد إعلاناً للحصول على محاولات إضافية")
                    )
                }
                nextRemaining = (localAttempts - 1).coerceAtLeast(0)
            }

            val prevPlay = syncDao.getSetting(KEY_LUCK_WHEEL_SPIN_COUNT)?.toIntOrNull() ?: 0
            syncDao.setSetting(NitroLocalSettingEntity(KEY_LUCK_WHEEL_SPIN_COUNT, (prevPlay + 1).toString()))

            if (!isWinner) {
                val loseResponse = LuckGamePlayResponse(
                    isWinner = false,
                    freeVoucher = "",
                    prizeProfile = "",
                    remainingAttempts = nextRemaining,
                    message = "حظاً أوفر في المحاولة القادمة!",
                    outcome = NitroCardOutcome.LOSS,
                    cardId = cardId,
                    roundId = roundId
                )
                updateRoundWithReveal(settingKey, currentRound, cardId, loseResponse)
                return@withLock Result.success(loseResponse)
            }

            if (preAssignedPrize != null) {
                val plainCode = runCatching {
                    NitroKeystoreManager.decryptPrizeCode(preAssignedPrize.codeEncrypted)
                }.getOrDefault("")
                if (plainCode.isNotBlank()) {
                    val profile = authRepository.currentUserProfile.value
                    val resolvedName = profile?.fullName?.ifBlank { null }
                        ?: user?.displayName?.ifBlank { null }
                        ?: "مشترك نيترو"
                    syncDao.upsertPrizeVoucher(
                        preAssignedPrize.copy(
                            status = "ASSIGNED",
                            assignedToUid = uid,
                            assignedToName = resolvedName.take(120),
                            assignedAtMillis = nowMillis
                        )
                    )
                    if (isVerifiedUser && uid != null && authRepository.isVerifiedAdmin.value) {
                        val safePrizeCode = plainCode.trim().take(64)
                        val safeMasked = HybridSyncMath.maskUsedVoucherCode(safePrizeCode).ifBlank { "••••" }.take(64)
                        val safePrizeProfile = preAssignedPrize.speedProfile.trim().ifBlank { resolvedDefaultPrize }.take(120)
                        runCatching {
                            firestore.collection(NITRO_CARD_RECORDS_COLLECTION)
                                .document(cardId)
                                .update(
                                    mapOf(
                                        "outcome" to "WIN",
                                        "prize_id" to preAssignedPrize.id,
                                        "prize_profile" to safePrizeProfile,
                                        "prize_code" to safePrizeCode,
                                        "masked_prize_code" to safeMasked,
                                        "status_message_ar" to "مبروك! ربحت كرت هدية مجاني"
                                    )
                                ).await()
                            firestore.collection(NITRO_PRIZE_BACKORDERS_COLLECTION)
                                .document(cardId)
                                .update(
                                    mapOf(
                                        "status" to "FULFILLED",
                                        "fulfilled_at_millis" to nowMillis,
                                        "fulfilled_prize_id" to preAssignedPrize.id,
                                        "fulfilled_masked_code" to safeMasked,
                                        "customer_notified_at_millis" to nowMillis
                                    )
                                ).await()
                            firestore.collection(ADMIN_ALERTS_COLLECTION)
                                .document("stockout_$cardId")
                                .update(
                                    mapOf(
                                        "resolved" to true,
                                        "resolved_at_millis" to nowMillis
                                    )
                                ).await()
                        }.onFailure { err ->
                            Log.w(TAG, "Admin post-reveal WIN upgrade skipped: ${err.message}")
                        }
                    }
                    persistWinnerReward(
                        sourceVoucher = cleanVoucher,
                        sourceProfile = sourceProfile,
                        freeVoucher = plainCode,
                        prizeProfile = preAssignedPrize.speedProfile,
                        cardId = cardId,
                        roundId = roundId,
                        prizeId = preAssignedPrize.id,
                        gameType = LuckGameType.NITRO_CARDS,
                        deliveryStatus = "DELIVERED"
                    )
                    val winResponse = LuckGamePlayResponse(
                        isWinner = true,
                        freeVoucher = plainCode,
                        prizeProfile = preAssignedPrize.speedProfile,
                        remainingAttempts = nextRemaining,
                        message = "مبروك! ربحت كرت هدية مجاني",
                        outcome = NitroCardOutcome.WIN,
                        cardId = cardId,
                        roundId = roundId
                    )
                    updateRoundWithReveal(settingKey, currentRound, cardId, winResponse)
                    return@withLock Result.success(winResponse)
                }
            }

            recordPendingWinnerRelay(
                sourceVoucher = cleanVoucher,
                sourceProfile = sourceProfile,
                prizeProfile = resolvedDefaultPrize,
                cardId = cardId,
                roundId = roundId
            )
            val pendingResponse = LuckGamePlayResponse(
                isWinner = true,
                freeVoucher = "",
                prizeProfile = resolvedDefaultPrize,
                remainingAttempts = nextRemaining,
                message = "مبروك الفوز! تم إرسال طلب الكرت للإدارة MT وسيصلك تلقائياً فور التخصيص.",
                outcome = NitroCardOutcome.PENDING_STOCK,
                cardId = cardId,
                roundId = roundId
            )
            updateRoundWithReveal(settingKey, currentRound, cardId, pendingResponse)
            Result.success(pendingResponse)
        }
    }

    private suspend fun pickLocalAvailablePrize(
        wonPrizeProfile: String?
    ): com.nitro.hotspot.data.local.PrizeVoucherEntity? {
        val allAvailable = syncDao.getPrizeVouchers().filter {
            it.status == "AVAILABLE" && it.prizeCategory != "NEW_USER_WELCOME"
        }
        if (allAvailable.isEmpty()) return null
        if (!wonPrizeProfile.isNullOrBlank()) {
            val targetNorm = wonPrizeProfile.trim().lowercase()
            return allAvailable.firstOrNull {
                it.speedProfile.trim().lowercase() == targetNorm ||
                    targetNorm.contains(it.speedProfile.trim().lowercase())
            } ?: syncDao.getNextAvailablePrize()
        }
        return syncDao.getNextAvailablePrize()
    }

    suspend fun claimFirstLoginCardAttempts(
        voucher: String,
        totalCardBytes: Long,
        speedProfile: String,
        totalCardSeconds: Long = 0L
    ): Int = withContext(Dispatchers.IO) {
        val cleanCode = voucher.trim()
        val user = firebaseAuth.currentUser
        if (cleanCode.length < 3 || user == null || !user.isEmailVerified) {
            return@withContext 0
        }
        val profile = authRepository.currentUserProfile.value
        if (profile?.role == "admin") return@withContext 0

        val governance = fetchWheelGovernance()
        val tiers = governance.cardTierRules.ifEmpty {
            WheelControlMath.buildDynamicCardTiersFromPortal(
                packages = hotspotRepository.config.value.packages
            )
        }
        val matched = WheelControlMath.matchCardTierBySessionUsage(
            totalCardBytes = totalCardBytes,
            speedProfile = speedProfile,
            cardTiers = tiers,
            totalCardSeconds = totalCardSeconds,
            allowUnmatchedFallback = false
        ) ?: return@withContext 0

        if (!matched.enabled || matched.initialAttempts <= 0) {
            return@withContext 0
        }

        val voucherHash = NitroKeystoreManager.sha256Hex(cleanCode).lowercase().take(16)
        val grantRef = firestore.collection(CARD_GRANTS_COLLECTION).document(voucherHash)
        val userRef = firestore.collection("users").document(user.uid)
        val granted = matched.initialAttempts.coerceIn(1, 50)
        val masked = HybridSyncMath.maskUsedVoucherCode(cleanCode).ifBlank { "****" }.take(64)

        val nextAttemptsOrNull = runCatching {
            firestore.runTransaction { tx ->
                val grantSnap = tx.get(grantRef)
                if (grantSnap.exists()) {
                    return@runTransaction null
                }
                val userSnap = tx.get(userRef)
                if (!userSnap.exists()) {
                    return@runTransaction null
                }
                val prevAttempts = (userSnap.getLong("remaining_game_attempts")?.toInt()
                    ?: profile?.remainingGameAttempts
                    ?: 3).coerceAtLeast(0)
                val updatedAttempts = (prevAttempts + granted).coerceIn(0, 999)

                tx.set(
                    grantRef,
                    mapOf(
                        "voucher_hash" to voucherHash,
                        "masked_voucher" to masked,
                        "uid" to user.uid,
                        "tier_id" to matched.tierId.take(128),
                        "tier_label" to matched.label.take(120),
                        "granted_attempts" to granted,
                        "granted_at" to FieldValue.serverTimestamp()
                    )
                )
                tx.update(
                    userRef,
                    mapOf(
                        "remaining_game_attempts" to updatedAttempts,
                        "last_card_grant_id" to voucherHash,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                )
                updatedAttempts
            }.await()
        }.getOrNull() ?: return@withContext 0

        syncDao.getLocalCustomer(user.uid)?.let { cust ->
            syncDao.upsertLocalCustomer(
                cust.copy(
                    remainingAttempts = nextAttemptsOrNull,
                    totalAttempts = maxOf(cust.totalAttempts, nextAttemptsOrNull)
                )
            )
        }
        granted
    }

    suspend fun checkStatus(voucher: String): Result<LuckGameStatusResponse> =
        withContext(Dispatchers.IO) {
            val cleanVoucher = voucher.trim()
            if (cleanVoucher.isEmpty()) {
                return@withContext Result.failure(
                    IllegalArgumentException("يرجى الاتصال بكرت شبكة أو إدخال رقم الكرت أولاً")
                )
            }

            if (!isAppsScriptConfigured()) {
                val governance = fetchWheelGovernance()
                val uid = firebaseAuth.currentUser?.uid
                val attempts = (
                    authRepository.currentUserProfile.value?.remainingGameAttempts
                        ?: uid?.let { syncDao.getLocalCustomer(it)?.remainingAttempts }
                        ?: 0
                    ).coerceAtLeast(0)
                return@withContext Result.success(
                    LuckGameStatusResponse(
                        eligible = governance.gameEnabled && attempts > 0,
                        profile = "بطائق نيترو",
                        totalAttempts = maxOf(attempts, 3),
                        remainingAttempts = attempts,
                        message = when {
                            !governance.gameEnabled -> "لعبة بطائق نيترو متوقفة مؤقتاً من الإدارة"
                            attempts > 0 -> "لديك $attempts محاولات متاحة للعب"
                            else -> "نفذت المحاولات — شاهد إعلاناً للحصول على محاولات إضافية"
                        },
                        gameEnabled = governance.gameEnabled,
                        revealThresholdPercent = governance.revealThresholdPercent
                    )
                )
            }

            try {
                val payload = LuckGameLogic.buildCheckStatusPayload(
                    secret = GAME_API_SECRET,
                    voucher = cleanVoucher
                )
                val rawResponse = postJsonFollowingRedirects(APPS_SCRIPT_URL, payload)
                val parsed = LuckGameLogic.parseCheckStatusResponse(rawResponse)
                    ?: return@withContext Result.failure(
                        IllegalStateException("استجابة غير صالحة من خادم الألعاب")
                    )
                Result.success(parsed)
            } catch (e: Exception) {
                Log.e(TAG, "check_status failed: ${e.message}", e)
                Result.failure(
                    IllegalStateException("تعذر الاتصال بخادم الألعاب، تأكد من توفر الإنترنت")
                )
            }
        }

    private suspend fun recordPendingWinnerRelay(
        sourceVoucher: String,
        sourceProfile: String,
        prizeProfile: String,
        cardId: String,
        roundId: String
    ) {
        val user = firebaseAuth.currentUser ?: return
        val profile = authRepository.currentUserProfile.value
        val resolvedName = profile?.fullName?.ifBlank { null }
            ?: user.displayName?.ifBlank { null }
            ?: "مشترك نيترو"
        val resolvedPhone = profile?.phone.orEmpty()
        val now = System.currentTimeMillis()
        val winnerId = "win_${cardId.ifBlank { now.toString() }}"
        val resolvedPrizeProfile = prizeProfile.ifBlank { sourceProfile.ifBlank { "هدية نيترو" } }

        syncDao.upsertWheelWinner(
            WheelWinnerEntity(
                id = winnerId,
                uid = user.uid,
                userName = resolvedName.take(120),
                userPhone = resolvedPhone.take(20),
                sourceVoucher = sourceVoucher.take(64),
                sourceProfile = sourceProfile.ifBlank { "default" }.take(64),
                prizeCodeMasked = "بانتظار التخصيص",
                prizeProfile = resolvedPrizeProfile.take(64),
                gameTypeRaw = LuckGameType.NITRO_CARDS.name,
                wonAtMillis = now,
                deliveryStatus = "PENDING_ASSIGNMENT"
            )
        )

        if (user.isEmailVerified) {
            val payload = JSONObject().apply {
                put("id", winnerId)
                put("uid", user.uid)
                put("cardId", cardId)
                put("roundId", roundId)
                put("userName", resolvedName.take(120))
                put("userPhone", resolvedPhone.take(20))
                put("sourceVoucher", sourceVoucher.take(64))
                put("sourceProfile", sourceProfile.ifBlank { "default" }.take(64))
                put("prizeCodeMasked", "بانتظار التخصيص")
                put("prizeProfile", resolvedPrizeProfile.take(64))
                put("gameTypeRaw", LuckGameType.NITRO_CARDS.name)
                put("wonAtMillis", now)
                put("deliveryStatus", "PENDING_ASSIGNMENT")
            }
            hybridSyncRepository.enqueueSyncEvent(
                eventType = SyncRelayEventType.NITRO_CARD_WIN,
                entityId = winnerId,
                recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
                payload = payload
            )
        }
    }

    private suspend fun persistWinnerReward(
        sourceVoucher: String,
        sourceProfile: String,
        freeVoucher: String,
        prizeProfile: String,
        cardId: String,
        roundId: String,
        prizeId: String,
        gameType: LuckGameType,
        deliveryStatus: String = "DELIVERED"
    ) {
        val resolvedPrizeProfile = prizeProfile.ifBlank { sourceProfile.ifBlank { "هدية نيترو" } }

        // 1) Save reward into user's local Room Voucher Vault
        voucherVaultRepository.saveVoucher(
            rawCode = freeVoucher,
            source = VaultVoucherSource.GIFT_WIN,
            status = VaultVoucherStatus.ACTIVE,
            isGift = true,
            speedProfile = resolvedPrizeProfile,
            remainBytes = 0L,
            timeLeft = resolvedPrizeProfile,
            notes = "جائزة ${gameType.arabicTitle} - باقة $resolvedPrizeProfile"
        )

        // 2) Record in Customer Gift Box (user_my_prizes) + Admin winners + relay
        val user = firebaseAuth.currentUser ?: return
        val profile = authRepository.currentUserProfile.value
        val resolvedName = profile?.fullName?.ifBlank { null }
            ?: user.displayName?.ifBlank { null }
            ?: "مشترك نيترو"
        val resolvedPhone = profile?.phone.orEmpty()
        val now = System.currentTimeMillis()
        val winnerId = "win_${cardId.ifBlank { now.toString() }}"
        val masked = HybridSyncMath.maskUsedVoucherCode(freeVoucher)
        val deliveryId = "gift_${cardId.ifBlank { winnerId }}"

        syncDao.upsertUserMyPrize(
            UserMyPrizeEntity(
                prizeDeliveryId = deliveryId,
                uid = user.uid,
                cardId = cardId.ifBlank { winnerId },
                roundId = roundId.ifBlank { "round_local" },
                prizeId = prizeId.ifBlank { winnerId },
                prizeProfile = resolvedPrizeProfile.take(120),
                prizeCode = freeVoucher.trim().take(64),
                maskedCode = masked,
                sourceGame = gameType.name,
                status = "DELIVERED",
                awardedAtMillis = now,
                deliveredAtMillis = now,
                fulfilledFromBackorder = false,
                hiddenByCustomer = false
            )
        )

        syncDao.upsertWheelWinner(
            WheelWinnerEntity(
                id = winnerId,
                uid = user.uid,
                userName = resolvedName.take(120),
                userPhone = resolvedPhone.take(20),
                sourceVoucher = sourceVoucher.take(64),
                sourceProfile = sourceProfile.ifBlank { "default" }.take(64),
                prizeCodeMasked = masked,
                prizeProfile = resolvedPrizeProfile.take(64),
                gameTypeRaw = gameType.name,
                wonAtMillis = now,
                deliveryStatus = deliveryStatus
            )
        )

        if (user.isEmailVerified) {
            val payload = JSONObject().apply {
                put("id", winnerId)
                put("uid", user.uid)
                put("cardId", cardId)
                put("roundId", roundId)
                put("userName", resolvedName.take(120))
                put("userPhone", resolvedPhone.take(20))
                put("sourceVoucher", sourceVoucher.take(64))
                put("sourceProfile", sourceProfile.ifBlank { "default" }.take(64))
                put("prizeCodeMasked", masked)
                put("prizeProfile", resolvedPrizeProfile.take(64))
                put("gameTypeRaw", gameType.name)
                put("wonAtMillis", now)
                put("deliveryStatus", deliveryStatus)
            }
            hybridSyncRepository.enqueueSyncEvent(
                eventType = SyncRelayEventType.NITRO_CARD_WIN,
                entityId = winnerId,
                recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
                payload = payload
            )
        }
    }

    private suspend fun updateRoundWithReveal(
        settingKey: String,
        round: NitroScratchRoundState,
        cardId: String,
        response: LuckGamePlayResponse
    ) {
        val now = System.currentTimeMillis()
        val updatedCards = round.cards.map { slot ->
            if (slot.cardId == cardId) {
                slot.copy(
                    revealed = true,
                    outcome = response.outcome,
                    prizeCode = response.freeVoucher,
                    prizeProfile = response.prizeProfile,
                    statusMessageAr = response.message,
                    revealedAtMillis = now
                )
            } else {
                slot
            }
        }
        val revCount = updatedCards.count { it.revealed }
        val updatedRound = round.copy(
            cards = updatedCards,
            revealedCount = revCount,
            completedAtMillis = if (revCount >= LuckGameLogic.NITRO_CARDS_COUNT) now else null
        )
        syncDao.setSetting(NitroLocalSettingEntity(settingKey, serializeRoundState(updatedRound)))
    }

    private data class SealedCardOutcome(
        val isWinner: Boolean,
        val prizeProfile: String
    )

    private fun extractSealedOutcome(sealedJson: String, cardId: String): SealedCardOutcome? {
        if (sealedJson.isBlank()) return null
        return runCatching {
            val arr = JSONArray(sealedJson)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                if (obj.optString("cardId") == cardId) {
                    val rawProfile = if (obj.isNull("prizeProfile")) {
                        obj.optString("wonPrizeProfile", "")
                    } else {
                        obj.optString("prizeProfile", obj.optString("wonPrizeProfile", ""))
                    }
                    return@runCatching SealedCardOutcome(
                        isWinner = obj.optBoolean("isWinner", false),
                        prizeProfile = rawProfile
                    )
                }
            }
            null
        }.getOrNull()
    }

    private fun parseJsonStringList(raw: String): List<String> {
        if (raw.isBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val v = arr.optString(i, "").trim()
                    if (v.isNotEmpty()) add(v)
                }
            }
        }.getOrDefault(emptyList())
    }

    private fun randomHexBytes(byteLen: Int): String {
        val bytes = ByteArray(byteLen)
        SecureRandom().nextBytes(bytes)
        val sb = StringBuilder(byteLen * 2)
        for (b in bytes) {
            sb.append(String.format("%02x", b))
        }
        return sb.toString()
    }

    private fun sealCardOutcomesAesGcm(
        uid: String,
        roundId: String,
        projectId: String,
        sealedJson: String
    ): String {
        val iv = ByteArray(12)
        SecureRandom().nextBytes(iv)
        val keySeed = "$projectId:$uid:$roundId:nitro_cards_direct_v1"
            .toByteArray(StandardCharsets.UTF_8)
        val keyBytes = MessageDigest.getInstance("SHA-256").digest(keySeed)
        val secretKey = SecretKeySpec(keyBytes, "AES")
        val aad = "$uid:$roundId:nitro_cards_v1".toByteArray(StandardCharsets.UTF_8)
        val plaintext = sealedJson.toByteArray(StandardCharsets.UTF_8)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
        cipher.updateAAD(aad)
        val combined = cipher.doFinal(plaintext)
        val ciphertext = combined.copyOfRange(0, combined.size - 16)
        val authTag = combined.copyOfRange(combined.size - 16, combined.size)

        val flags = Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        return listOf(
            "v1",
            Base64.encodeToString(iv, flags),
            Base64.encodeToString(authTag, flags),
            Base64.encodeToString(ciphertext, flags)
        ).joinToString(".")
    }

    private fun serializeRoundState(round: NitroScratchRoundState): String {
        return JSONObject().apply {
            put("roundId", round.roundId)
            put("uid", round.uid)
            put("revealedCount", round.revealedCount)
            put("createdAtMillis", round.createdAtMillis)
            if (round.completedAtMillis != null) put("completedAtMillis", round.completedAtMillis)
            put("sealedOutcomesJson", round.sealedOutcomesJson)
            put(
                "cards",
                JSONArray().apply {
                    round.cards.forEach { slot ->
                        put(
                            JSONObject().apply {
                                put("cardId", slot.cardId)
                                put("cardIndex", slot.cardIndex)
                                put("revealed", slot.revealed)
                                put("outcome", slot.outcome.name)
                                put("prizeCode", slot.prizeCode)
                                put("prizeProfile", slot.prizeProfile)
                                put("statusMessageAr", slot.statusMessageAr)
                                if (slot.revealedAtMillis != null) {
                                    put("revealedAtMillis", slot.revealedAtMillis)
                                }
                            }
                        )
                    }
                }
            )
        }.toString()
    }

    private fun deserializeRoundState(raw: String): NitroScratchRoundState? {
        if (raw.isBlank()) return null
        return runCatching {
            val obj = JSONObject(raw)
            val roundId = obj.optString("roundId").trim()
            val uid = obj.optString("uid").trim()
            if (roundId.isBlank() || uid.isBlank()) return@runCatching null
            val arr = obj.optJSONArray("cards") ?: return@runCatching null
            val cards = buildList {
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val cardId = item.optString("cardId").trim()
                    if (cardId.isBlank()) continue
                    val outcome = runCatching {
                        NitroCardOutcome.valueOf(item.optString("outcome", "UNREVEALED"))
                    }.getOrDefault(NitroCardOutcome.UNREVEALED)
                    add(
                        NitroScratchCardSlot(
                            cardId = cardId,
                            cardIndex = item.optInt("cardIndex", i),
                            revealed = item.optBoolean("revealed", false),
                            outcome = outcome,
                            prizeCode = item.optString("prizeCode", ""),
                            prizeProfile = item.optString("prizeProfile", ""),
                            statusMessageAr = item.optString("statusMessageAr", ""),
                            revealedAtMillis = if (item.has("revealedAtMillis") && !item.isNull("revealedAtMillis")) {
                                item.optLong("revealedAtMillis")
                            } else {
                                null
                            }
                        )
                    )
                }
            }
            if (cards.size != LuckGameLogic.NITRO_CARDS_COUNT) return@runCatching null
            NitroScratchRoundState(
                roundId = roundId,
                uid = uid,
                cards = cards,
                sealedOutcomesJson = obj.optString("sealedOutcomesJson", ""),
                revealedCount = obj.optInt("revealedCount", cards.count { it.revealed }),
                createdAtMillis = obj.optLong("createdAtMillis", System.currentTimeMillis()),
                completedAtMillis = if (obj.has("completedAtMillis") && !obj.isNull("completedAtMillis")) {
                    obj.optLong("completedAtMillis")
                } else {
                    null
                }
            )
        }.getOrNull()
    }

    private fun postJsonFollowingRedirects(initialUrl: String, jsonBody: String): String {
        var currentUrl = URL(initialUrl)
        var method = "POST"
        var redirects = 0

        while (redirects <= MAX_REDIRECTS) {
            val conn = (currentUrl.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                requestMethod = method
                connectTimeout = 8_000
                readTimeout = 12_000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "NITRO-5G-NET-Android/1.0")
                if (method == "POST") {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }
            }

            try {
                if (method == "POST") {
                    OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use { writer ->
                        writer.write(jsonBody)
                        writer.flush()
                    }
                }

                val code = conn.responseCode
                if (code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 ||
                    code == 308
                ) {
                    val location = conn.getHeaderField("Location")
                        ?: throw IllegalStateException("Redirect ($code) missing Location header")
                    currentUrl = URL(currentUrl, location)
                    if (code != 307 && code != 308) {
                        method = "GET"
                    }
                    redirects++
                    continue
                }

                val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
                val body = BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { reader ->
                    reader.readText()
                }
                if (code !in 200..299) {
                    throw IllegalStateException("HTTP $code: $body")
                }
                return body
            } finally {
                conn.disconnect()
            }
        }

        throw IllegalStateException("Too many HTTP redirects from Apps Script endpoint")
    }

    companion object {
        private const val TAG = "NitroLuckGameRepo"
        private const val APPS_SCRIPT_URL = "https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec"
        private const val GAME_API_SECRET = "NITRO_APP_2026_KEY"
        private const val KEY_LUCK_WHEEL_SPIN_COUNT = "luck_wheel_spin_count"
        private const val KEY_WHEEL_GOVERNANCE_CACHE = "wheel_governance_config_json"
        private const val KEY_ACTIVE_NITRO_ROUND_PREFIX = "nitro_cards_active_round_"
        private const val APP_SETTINGS_COLLECTION = "app_settings"
        private const val WHEEL_GOVERNANCE_DOC_ID = "wheel_governance"
        private const val NITRO_CARD_ROUNDS_COLLECTION = "nitro_card_rounds"
        private const val NITRO_CARD_RECORDS_COLLECTION = "nitro_card_records"
        private const val NITRO_PRIZE_BACKORDERS_COLLECTION = "nitro_prize_backorders"
        private const val ADMIN_ALERTS_COLLECTION = "admin_alerts"
        private const val USER_MY_PRIZES_COLLECTION = "user_my_prizes"
        private const val CARD_GRANTS_COLLECTION = "card_first_login_grants"
        private const val MAX_REDIRECTS = 6
    }
}
