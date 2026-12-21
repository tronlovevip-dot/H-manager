package com.nitro.hotspot.data.repository

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import com.google.firebase.FirebaseApp
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdDailyStatRecord
import com.nitro.hotspot.data.model.AdPlacement
import com.nitro.hotspot.data.model.AdRequirementMode
import com.nitro.hotspot.data.model.AdRewardClaimResult
import com.nitro.hotspot.data.model.AdType
import com.nitro.hotspot.utils.AdSystemMath
import java.io.ByteArrayOutputStream
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout

class AdRepository(
    context: Context,
    private val syncDao: NitroLocalSyncDao
) {
    private val appContext = context.applicationContext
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
    private val storage: FirebaseStorage by lazy {
        val bucket = appContext.getString(R.string.nitro_firebase_storage_bucket).trim()
            .ifEmpty { "${appContext.getString(R.string.nitro_firebase_project_id).trim()}.firebasestorage.app" }
        val bucketUrl = if (bucket.startsWith("gs://")) bucket else "gs://$bucket"
        FirebaseStorage.getInstance(bucketUrl)
    }

    fun observeAdminAds(): Flow<List<AdCampaign>> = callbackFlow {
        val reg = firestore.collection("ads")
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    trySend(emptyList())
                    return@addSnapshotListener
                }
                val list = snap?.documents.orEmpty()
                    .mapNotNull(::mapAdDoc)
                    .sortedWith(
                        compareBy<AdCampaign> { it.isArchived }
                            .thenBy { it.priorityOrder }
                            .thenByDescending { it.updatedAtMillis }
                    )
                trySend(list)
            }
        awaitClose { reg.remove() }
    }

    fun observeClientEligibleAds(): Flow<List<AdCampaign>> = callbackFlow {
        val reg = firestore.collection("ads")
            .whereEqualTo("is_enabled", true)
            .whereEqualTo("is_archived", false)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    trySend(emptyList())
                    return@addSnapshotListener
                }
                val list = snap?.documents.orEmpty()
                    .mapNotNull(::mapAdDoc)
                    .sortedBy { it.priorityOrder }
                trySend(list)
            }
        awaitClose { reg.remove() }
    }

    fun observeAdDailyStats(): Flow<List<AdDailyStatRecord>> = callbackFlow {
        val reg = firestore.collection("ad_daily_stats")
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    trySend(emptyList())
                    return@addSnapshotListener
                }
                val rows = snap?.documents.orEmpty().mapNotNull(::mapStatDoc)
                trySend(rows)
            }
        awaitClose { reg.remove() }
    }

    fun observeUserDailyAdCaps(uid: String): Flow<Map<String, Int>> = callbackFlow {
        if (uid.isBlank()) {
            trySend(emptyMap())
            close()
            return@callbackFlow
        }
        val reg = firestore.collection("ad_reward_daily_caps")
            .whereEqualTo("uid", uid)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    trySend(emptyMap())
                    return@addSnapshotListener
                }
                val todayYmd = AdSystemMath.formatAdenYmd()
                val counts = mutableMapOf<String, Int>()
                snap?.documents.orEmpty().forEach { doc ->
                    val dateYmd = doc.getString("date_ymd").orEmpty()
                    val adId = doc.getString("ad_id").orEmpty()
                    if (dateYmd == todayYmd && adId.isNotEmpty()) {
                        val cnt = (doc.getLong("claims_count") ?: 0L).toInt().coerceAtLeast(0)
                        counts[adId] = (counts[adId] ?: 0) + cnt
                    }
                }
                trySend(counts)
            }
        awaitClose { reg.remove() }
    }

    suspend fun fetchAdDailyStatsOnce(): List<AdDailyStatRecord> = withContext(Dispatchers.IO) {
        runCatching {
            firestore.collection("ad_daily_stats").get().await()
                .documents.mapNotNull(::mapStatDoc)
        }.getOrDefault(emptyList())
    }

    suspend fun saveAdCampaign(
        existingAd: AdCampaign?,
        title: String,
        adType: AdType,
        textContent: String,
        requirementMode: AdRequirementMode,
        rewardAttempts: Int,
        showInWheel: Boolean,
        showInOverlay: Boolean,
        wheelDurationSeconds: Int,
        overlayDurationSeconds: Int,
        maxDailyClaimsPerUser: Int = 1,
        priorityOrder: Int,
        isEnabled: Boolean,
        mediaUri: Uri?,
        onUploadProgress: (Int) -> Unit = {}
    ): Result<AdCampaign> = withContext(Dispatchers.IO) {
        runCatching {
            val uid = firebaseAuth.currentUser?.uid
                ?: throw IllegalStateException("يجب تسجيل الدخول بحساب الإدارة أولاً")
            val cleanTitle = title.trim().take(120)
            require(cleanTitle.length >= 2) { "أدخل اسم إعلان لا يقل عن حرفين" }
            require(showInWheel || showInOverlay) { "اختر مكان عرض واحد على الأقل" }
            if (adType == AdType.TEXT) {
                require(textContent.trim().isNotEmpty()) { "أدخل نص الإعلان" }
            }

            val adId = (existingAd?.id?.ifBlank { null }
                ?: "ad_${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(5)}")
                .replace(Regex("[^a-zA-Z0-9_-]"), "_")
                .take(72)

            var mediaUrl = existingAd?.mediaUrl.orEmpty()
            var storagePath = existingAd?.storagePath.orEmpty()
            var mimeType = existingAd?.mimeType ?: "text/plain"
            var fileSizeBytes = existingAd?.fileSizeBytes ?: 0L
            val previousStoragePath = existingAd?.storagePath.orEmpty()

            if (adType == AdType.TEXT) {
                mediaUrl = ""
                storagePath = ""
                mimeType = "text/plain"
                fileSizeBytes = textContent.trim().toByteArray().size.toLong()
            } else if (mediaUri != null) {
                val (fileName, resolvedSize, resolvedMime) = inspectMediaUri(mediaUri, adType)
                require(resolvedSize <= AdSystemMath.MAX_AD_MEDIA_BYTES) {
                    "حجم الملف يتجاوز 150 ميجابايت"
                }
                val cleanName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_").take(80)
                val nextPath = "ads/$adId/${System.currentTimeMillis()}_$cleanName"
                val ref = storage.reference.child(nextPath)
                val metadata = StorageMetadata.Builder()
                    .setContentType(resolvedMime)
                    .setCacheControl("public, max-age=604800")
                    .build()

                val storageResult = runCatching {
                    withTimeout(300_000L) {
                        val uploadTask = ref.putFile(mediaUri, metadata)
                        uploadTask.addOnProgressListener { snap ->
                            if (snap.totalByteCount > 0L) {
                                val pct = ((snap.bytesTransferred * 90L) / snap.totalByteCount).toInt()
                                onUploadProgress(pct.coerceIn(0, 90))
                            }
                        }
                        uploadTask.await()
                        ref.downloadUrl.await().toString()
                    }
                }
                if (storageResult.isSuccess) {
                    mediaUrl = storageResult.getOrThrow()
                    storagePath = nextPath
                    mimeType = resolvedMime
                    fileSizeBytes = resolvedSize
                    onUploadProgress(95)
                } else if (adType == AdType.IMAGE) {
                    onUploadProgress(65)
                    val (inlineDataUrl, compressedBytes) = compressImageUriToDataUrl(mediaUri)
                    mediaUrl = inlineDataUrl
                    storagePath = "firestore_inline/$adId"
                    mimeType = "image/jpeg"
                    fileSizeBytes = compressedBytes
                    onUploadProgress(95)
                } else {
                    throw (storageResult.exceptionOrNull() ?: IllegalStateException("تعذر رفع الفيديو إلى السحابة"))
                }
            } else if (mediaUrl.isBlank() || storagePath.isBlank()) {
                throw IllegalStateException(
                    if (adType == AdType.IMAGE) "يرجى اختيار صورة الإعلان أولاً" else "يرجى اختيار فيديو الإعلان أولاً"
                )
            }

            val wheelSecs = AdSystemMath.clampDuration(wheelDurationSeconds)
            val overlaySecs = AdSystemMath.clampDuration(overlayDurationSeconds)
            val safeRewards = if (requirementMode == AdRequirementMode.MANDATORY) {
                AdSystemMath.clampRewardAttempts(rewardAttempts)
            } else {
                0
            }
            val safeDailyCap = if (requirementMode == AdRequirementMode.MANDATORY) {
                AdSystemMath.clampMaxDailyClaims(maxDailyClaimsPerUser)
            } else {
                0
            }
            val safePriority = priorityOrder.coerceIn(0, 10000)
            val archived = existingAd?.isArchived ?: false
            val finalEnabled = if (archived) false else isEnabled
            val safeText = if (adType == AdType.TEXT) textContent.trim().take(4000) else textContent.trim().take(1000)

            val docData = hashMapOf<String, Any>(
                "id" to adId,
                "title" to cleanTitle,
                "ad_type" to adType.name,
                "text_content" to safeText,
                "media_url" to mediaUrl,
                "storage_path" to storagePath,
                "mime_type" to mimeType,
                "file_size_bytes" to fileSizeBytes,
                "is_enabled" to finalEnabled,
                "is_archived" to archived,
                "requirement_mode" to requirementMode.name,
                "reward_attempts" to safeRewards,
                "max_daily_claims_per_user" to safeDailyCap,
                "show_in_wheel" to showInWheel,
                "show_in_overlay" to showInOverlay,
                "wheel_duration_seconds" to wheelSecs,
                "overlay_duration_seconds" to overlaySecs,
                "priority_order" to safePriority,
                "updated_at" to FieldValue.serverTimestamp()
            )
            if (existingAd == null) {
                docData["created_by_uid"] = uid
                docData["created_at"] = FieldValue.serverTimestamp()
                firestore.collection("ads").document(adId).set(docData).await()
            } else {
                firestore.collection("ads").document(adId).set(docData, SetOptions.merge()).await()
            }

            if (previousStoragePath.isNotBlank() &&
                !previousStoragePath.startsWith("firestore_inline/") &&
                previousStoragePath != storagePath
            ) {
                runCatching { storage.reference.child(previousStoragePath).delete().await() }
            }

            val now = System.currentTimeMillis()
            AdCampaign(
                id = adId,
                title = cleanTitle,
                adType = adType,
                textContent = safeText,
                mediaUrl = mediaUrl,
                storagePath = storagePath,
                mimeType = mimeType,
                fileSizeBytes = fileSizeBytes,
                isEnabled = finalEnabled,
                isArchived = archived,
                requirementMode = requirementMode,
                rewardAttempts = safeRewards,
                showInWheel = showInWheel,
                showInOverlay = showInOverlay,
                wheelDurationSeconds = wheelSecs,
                overlayDurationSeconds = overlaySecs,
                maxDailyClaimsPerUser = if (safeDailyCap > 0) safeDailyCap else 1,
                priorityOrder = safePriority,
                createdByUid = existingAd?.createdByUid?.ifBlank { null } ?: uid,
                createdAtMillis = existingAd?.createdAtMillis ?: now,
                updatedAtMillis = now
            )
        }
    }

    suspend fun toggleAdEnabled(ad: AdCampaign, isEnabled: Boolean): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(!(ad.isArchived && isEnabled)) { "قم بإلغاء أرشفة الإعلان أولاً قبل تفعيله" }
                firestore.collection("ads").document(ad.id)
                    .set(
                        mapOf(
                            "is_enabled" to isEnabled,
                            "updated_at" to FieldValue.serverTimestamp()
                        ),
                        SetOptions.merge()
                    )
                    .await()
                Unit
            }
        }

    suspend fun setAdArchived(ad: AdCampaign, archived: Boolean): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                firestore.collection("ads").document(ad.id)
                    .set(
                        mapOf(
                            "is_archived" to archived,
                            "is_enabled" to if (archived) false else ad.isEnabled,
                            "updated_at" to FieldValue.serverTimestamp()
                        ),
                        SetOptions.merge()
                    )
                    .await()
                Unit
            }
        }

    suspend fun deleteAdCampaign(ad: AdCampaign): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            if (ad.storagePath.isNotBlank() && !ad.storagePath.startsWith("firestore_inline/")) {
                runCatching { storage.reference.child(ad.storagePath).delete().await() }
            }
            firestore.collection("ads").document(ad.id).delete().await()
            Unit
        }
    }

    suspend fun recordStatEvent(
        ad: AdCampaign,
        viewsDelta: Long = 0L,
        completedDelta: Long = 0L,
        skippedDelta: Long = 0L,
        actualDownloadDelta: Long = 0L,
        downloadedBytesDelta: Long = 0L,
        attemptsGrantedDelta: Long = 0L
    ) = withContext(Dispatchers.IO) {
        if (firebaseAuth.currentUser?.uid == null) return@withContext
        val dateYmd = AdSystemMath.formatAdenYmd()
        val statId = AdSystemMath.buildDailyStatId(dateYmd, ad.id)
        runCatching {
            firestore.collection("ad_daily_stats").document(statId)
                .set(
                    mapOf(
                        "stat_id" to statId,
                        "date_ymd" to dateYmd,
                        "ad_id" to ad.id,
                        "ad_title" to ad.title.take(120),
                        "ad_type" to ad.adType.name,
                        "views_count" to FieldValue.increment(viewsDelta.coerceIn(0L, 1L)),
                        "completed_views" to FieldValue.increment(completedDelta.coerceIn(0L, 1L)),
                        "skipped_views" to FieldValue.increment(skippedDelta.coerceIn(0L, 1L)),
                        "actual_download_count" to FieldValue.increment(actualDownloadDelta.coerceIn(0L, 1L)),
                        "downloaded_bytes" to FieldValue.increment(
                            downloadedBytesDelta.coerceIn(0L, AdSystemMath.MAX_AD_MEDIA_BYTES)
                        ),
                        "attempts_granted" to FieldValue.increment(attemptsGrantedDelta.coerceIn(0L, 50L)),
                        "updated_at" to FieldValue.serverTimestamp()
                    ),
                    SetOptions.merge()
                )
                .await()
        }
    }

    suspend fun startAdWatchSession(
        ad: AdCampaign,
        sessionId: String,
        placement: AdPlacement,
        voucherCode: String = ""
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val uid = firebaseAuth.currentUser?.uid
                ?: throw IllegalStateException("يجب تسجيل الدخول لحسابك أولاً")
            val cleanSession = sessionId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(96)
            require(cleanSession.length >= 4) { "معرّف جلسة المشاهدة غير صالح" }
            val sessionDocId = AdSystemMath.buildRewardClaimId(uid, cleanSession)
            val dateYmd = AdSystemMath.formatAdenYmd()
            val normalizedKey = AdSystemMath.normalizeVoucherCardKey(voucherCode)
            val voucherHash = com.nitro.hotspot.security.NitroKeystoreManager
                .sha256Hex(normalizedKey)
                .lowercase()
                .take(16)
            val maskedVoucher = AdSystemMath.maskVoucherForAdRecord(voucherCode)
            val requiredSeconds = AdSystemMath.clampDuration(ad.durationFor(placement))
            val minVerifySeconds = if (ad.adType == AdType.VIDEO) {
                minOf(requiredSeconds, maxOf(3, kotlin.math.ceil(requiredSeconds * 0.4).toInt()))
            } else {
                maxOf(2, requiredSeconds - 1)
            }
            val sessionRef = firestore.collection("ad_watch_sessions").document(sessionDocId)
            firestore.runTransaction { tx ->
                val existing = tx.get(sessionRef)
                if (!existing.exists()) {
                    tx.set(
                        sessionRef,
                        mapOf(
                            "session_doc_id" to sessionDocId,
                            "uid" to uid,
                            "ad_id" to ad.id,
                            "session_id" to cleanSession,
                            "placement" to placement.wireValue,
                            "voucher_hash" to voucherHash,
                            "masked_voucher" to maskedVoucher,
                            "date_ymd" to dateYmd,
                            "required_seconds" to requiredSeconds,
                            "min_verify_seconds" to minVerifySeconds,
                            "status" to "STARTED",
                            "started_at" to FieldValue.serverTimestamp()
                        )
                    )
                }
                Unit
            }.await()
            Unit
        }
    }

    suspend fun claimMandatoryAdReward(
        ad: AdCampaign,
        sessionId: String,
        placement: AdPlacement,
        watchedSeconds: Int,
        requiredSeconds: Int,
        mediaCompleted: Boolean,
        voucherCode: String = ""
    ): Result<AdRewardClaimResult> = withContext(Dispatchers.IO) {
        runCatching {
            val uid = firebaseAuth.currentUser?.uid
                ?: throw IllegalStateException("يجب تسجيل الدخول لحسابك أولاً")
            if (ad.requirementMode != AdRequirementMode.MANDATORY || ad.rewardAttempts <= 0) {
                return@runCatching AdRewardClaimResult(
                    claimed = false,
                    alreadyClaimed = false,
                    grantedAttempts = 0,
                    nextRemainingAttempts = 0,
                    messageAr = "هذا الإعلان اختياري ولا يمنح نقاط نيترو."
                )
            }
            if (!mediaCompleted) {
                return@runCatching AdRewardClaimResult(
                    claimed = false,
                    alreadyClaimed = false,
                    grantedAttempts = 0,
                    nextRemainingAttempts = 0,
                    messageAr = "لم تكتمل مدة مشاهدة الإعلان."
                )
            }

            val cleanSession = sessionId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(96)
            val claimId = AdSystemMath.buildRewardClaimId(uid, cleanSession)
            val dateYmd = AdSystemMath.formatAdenYmd()
            val normalizedKey = AdSystemMath.normalizeVoucherCardKey(voucherCode)
            val voucherHash = com.nitro.hotspot.security.NitroKeystoreManager
                .sha256Hex(normalizedKey)
                .lowercase()
                .take(16)
            val maskedVoucher = AdSystemMath.maskVoucherForAdRecord(voucherCode)
            val capId = AdSystemMath.buildDailyCapId(uid, dateYmd, voucherHash, ad.id)
            val safeRequiredSeconds = AdSystemMath.clampDuration(
                if (requiredSeconds > 0) requiredSeconds else ad.durationFor(placement)
            )
            val sessionRef = firestore.collection("ad_watch_sessions").document(claimId)
            val claimRef = firestore.collection("ad_reward_claims").document(claimId)
            val capRef = firestore.collection("ad_reward_daily_caps").document(capId)
            val adRef = firestore.collection("ads").document(ad.id)
            val userRef = firestore.collection("users").document(uid)

            val txResult = firestore.runTransaction { tx ->
                val claimSnap = tx.get(claimRef)
                val sessionSnap = tx.get(sessionRef)
                val userSnap = tx.get(userRef)
                val adSnap = tx.get(adRef)
                val capSnap = tx.get(capRef)
                val currentAttempts = (userSnap.getLong("remaining_game_attempts") ?: 0L)
                    .toInt()
                    .coerceAtLeast(0)

                if (claimSnap.exists()) {
                    return@runTransaction AdRewardClaimResult(
                        claimed = false,
                        alreadyClaimed = true,
                        dailyLimitReached = false,
                        grantedAttempts = 0,
                        nextRemainingAttempts = currentAttempts,
                        messageAr = "تم استلام مكافأة هذه الجلسة مسبقاً."
                    )
                }

                if (!sessionSnap.exists() ||
                    sessionSnap.getString("status") != "STARTED" ||
                    sessionSnap.getString("uid") != uid ||
                    sessionSnap.getString("ad_id") != ad.id ||
                    sessionSnap.getString("voucher_hash") != voucherHash
                ) {
                    throw IllegalStateException("لا توجد جلسة مشاهدة موثقة من الخادم لهذا الإعلان.")
                }

                if (!adSnap.exists() ||
                    adSnap.getBoolean("is_enabled") != true ||
                    adSnap.getBoolean("is_archived") == true ||
                    adSnap.getString("requirement_mode") != "MANDATORY"
                ) {
                    throw IllegalStateException("هذا الإعلان غير مؤهل للمكافأة حالياً.")
                }

                val effectiveDailyCap = AdSystemMath.clampMaxDailyClaims(
                    (adSnap.getLong("max_daily_claims_per_user") ?: 1L).toInt()
                )
                val currentDailyClaims = if (capSnap.exists()) {
                    (capSnap.getLong("claims_count") ?: 0L).toInt().coerceAtLeast(0)
                } else {
                    0
                }
                if (currentDailyClaims >= effectiveDailyCap) {
                    return@runTransaction AdRewardClaimResult(
                        claimed = false,
                        alreadyClaimed = false,
                        dailyLimitReached = true,
                        grantedAttempts = 0,
                        nextRemainingAttempts = currentAttempts,
                        messageAr = "وصلت للحد اليومي المسموح لهذا الإعلان، سيتجدد غداً."
                    )
                }

                val grantCount = (adSnap.getLong("reward_attempts") ?: 0L)
                    .toInt()
                    .coerceIn(1, AdSystemMath.MAX_REWARD_ATTEMPTS)
                val nextAttempts = (currentAttempts + grantCount).coerceAtMost(999)

                tx.update(
                    sessionRef,
                    mapOf(
                        "status" to "COMPLETED",
                        "completed_at" to FieldValue.serverTimestamp()
                    )
                )

                tx.set(
                    capRef,
                    mapOf(
                        "cap_id" to capId,
                        "uid" to uid,
                        "ad_id" to ad.id,
                        "date_ymd" to dateYmd,
                        "voucher_hash" to voucherHash,
                        "masked_voucher" to maskedVoucher,
                        "claims_count" to (currentDailyClaims + 1),
                        "max_daily_claims" to effectiveDailyCap,
                        "last_claim_id" to claimId,
                        "updated_at" to FieldValue.serverTimestamp()
                    )
                )

                tx.set(
                    claimRef,
                    mapOf(
                        "claim_id" to claimId,
                        "uid" to uid,
                        "ad_id" to ad.id,
                        "date_ymd" to dateYmd,
                        "daily_cap_id" to capId,
                        "voucher_hash" to voucherHash,
                        "masked_voucher" to maskedVoucher,
                        "session_id" to cleanSession,
                        "placement" to placement.wireValue,
                        "granted_attempts" to grantCount,
                        "status" to "CLAIMED",
                        "watched_seconds" to if (ad.adType == AdType.VIDEO) {
                            watchedSeconds.coerceAtLeast(1)
                        } else {
                            watchedSeconds.coerceAtLeast(safeRequiredSeconds)
                        },
                        "required_seconds" to safeRequiredSeconds,
                        "media_completed" to true,
                        "claimed_at" to FieldValue.serverTimestamp()
                    )
                )

                if (userSnap.exists()) {
                    tx.update(
                        userRef,
                        mapOf(
                            "remaining_game_attempts" to nextAttempts,
                            "last_reward_claim_id" to claimId,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                }

                AdRewardClaimResult(
                    claimed = true,
                    alreadyClaimed = false,
                    dailyLimitReached = false,
                    grantedAttempts = grantCount,
                    nextRemainingAttempts = nextAttempts,
                    messageAr = "اكتملت مشاهدة الإعلان! حصلت على $grantCount نقطة نيترو إضافية"
                )
            }.await()

            if (txResult.claimed) {
                syncDao.getLocalCustomer(uid)?.let { localCustomer ->
                    syncDao.upsertLocalCustomer(
                        localCustomer.copy(
                            remainingAttempts = txResult.nextRemainingAttempts,
                            totalAttempts = maxOf(localCustomer.totalAttempts, txResult.nextRemainingAttempts),
                            lastSyncedAtMillis = System.currentTimeMillis()
                        )
                    )
                }
                recordStatEvent(
                    ad = ad,
                    completedDelta = 1L,
                    attemptsGrantedDelta = txResult.grantedAttempts.toLong()
                )
            }

            txResult
        }
    }

    private fun inspectMediaUri(uri: Uri, adType: AdType): Triple<String, Long, String> {
        val resolver = appContext.contentResolver
        val mime = resolver.getType(uri) ?: if (adType == AdType.IMAGE) "image/jpeg" else "video/mp4"
        var name = if (adType == AdType.IMAGE) "ad_image.jpg" else "ad_video.mp4"
        var size = 0L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0 && !cursor.isNull(nameIdx)) name = cursor.getString(nameIdx)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) size = cursor.getLong(sizeIdx)
                }
            }
        if (size <= 0L) {
            size = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length.coerceAtLeast(0L) } ?: 0L
        }
        return Triple(name, size, mime)
    }

    private fun compressImageUriToDataUrl(uri: Uri): Pair<String, Long> {
        val resolver = appContext.contentResolver
        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, boundsOpts)
        }
        val rawMaxDim = maxOf(boundsOpts.outWidth, boundsOpts.outHeight).coerceAtLeast(1)
        var sampleSize = 1
        while (rawMaxDim / (sampleSize * 2) >= 1024) {
            sampleSize *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val decoded = resolver.openInputStream(uri)?.use { stream ->
            BitmapFactory.decodeStream(stream, null, decodeOpts)
        } ?: throw IllegalStateException("تعذر قراءة ملف الصورة المختار")

        val dimensions = listOf(1280, 960, 720, 540, 400)
        val qualities = listOf(84, 72, 58, 45, 34)
        for (maxDim in dimensions) {
            val longest = maxOf(decoded.width, decoded.height).coerceAtLeast(1)
            val scaled = if (longest > maxDim) {
                val ratio = maxDim.toFloat() / longest.toFloat()
                Bitmap.createScaledBitmap(
                    decoded,
                    (decoded.width * ratio).toInt().coerceAtLeast(1),
                    (decoded.height * ratio).toInt().coerceAtLeast(1),
                    true
                )
            } else {
                decoded
            }
            for (q in qualities) {
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, q, out)
                val jpegBytes = out.toByteArray()
                val base64 = Base64.encodeToString(jpegBytes, Base64.NO_WRAP)
                val dataUrl = "data:image/jpeg;base64,$base64"
                if (dataUrl.length <= 680_000) {
                    if (scaled !== decoded) scaled.recycle()
                    decoded.recycle()
                    return dataUrl to jpegBytes.size.toLong()
                }
            }
            if (scaled !== decoded) scaled.recycle()
        }
        decoded.recycle()
        throw IllegalStateException("حجم الصورة كبير جداً بعد الضغط، اختر صورة أصغر")
    }

    private fun mapAdDoc(doc: DocumentSnapshot): AdCampaign? {
        if (!doc.exists()) return null
        val type = runCatching {
            AdType.valueOf(doc.getString("ad_type") ?: "TEXT")
        }.getOrDefault(AdType.TEXT)
        val mode = runCatching {
            AdRequirementMode.valueOf(doc.getString("requirement_mode") ?: "OPTIONAL")
        }.getOrDefault(AdRequirementMode.OPTIONAL)
        return AdCampaign(
            id = doc.id,
            title = doc.getString("title").orEmpty(),
            adType = type,
            textContent = doc.getString("text_content").orEmpty(),
            mediaUrl = doc.getString("media_url").orEmpty(),
            storagePath = doc.getString("storage_path").orEmpty(),
            mimeType = doc.getString("mime_type") ?: "text/plain",
            fileSizeBytes = (doc.getLong("file_size_bytes") ?: 0L).coerceAtLeast(0L),
            isEnabled = doc.getBoolean("is_enabled") ?: false,
            isArchived = doc.getBoolean("is_archived") ?: false,
            requirementMode = mode,
            rewardAttempts = AdSystemMath.clampRewardAttempts((doc.getLong("reward_attempts") ?: 0L).toInt()),
            showInWheel = doc.getBoolean("show_in_wheel") ?: false,
            showInOverlay = doc.getBoolean("show_in_overlay") ?: false,
            wheelDurationSeconds = AdSystemMath.clampDuration((doc.getLong("wheel_duration_seconds") ?: 10L).toInt()),
            overlayDurationSeconds = AdSystemMath.clampDuration((doc.getLong("overlay_duration_seconds") ?: 15L).toInt()),
            maxDailyClaimsPerUser = AdSystemMath.clampMaxDailyClaims((doc.getLong("max_daily_claims_per_user") ?: 1L).toInt()),
            priorityOrder = (doc.getLong("priority_order") ?: 1L).toInt().coerceAtLeast(0),
            createdByUid = doc.getString("created_by_uid").orEmpty(),
            createdAtMillis = doc.getTimestamp("created_at")?.toDate()?.time ?: System.currentTimeMillis(),
            updatedAtMillis = doc.getTimestamp("updated_at")?.toDate()?.time ?: System.currentTimeMillis()
        )
    }

    private fun mapStatDoc(doc: DocumentSnapshot): AdDailyStatRecord? {
        if (!doc.exists()) return null
        val type = runCatching {
            AdType.valueOf(doc.getString("ad_type") ?: "TEXT")
        }.getOrDefault(AdType.TEXT)
        return AdDailyStatRecord(
            statId = doc.getString("stat_id") ?: doc.id,
            dateYmd = doc.getString("date_ymd") ?: AdSystemMath.formatAdenYmd(),
            adId = doc.getString("ad_id").orEmpty(),
            adTitle = doc.getString("ad_title") ?: "إعلان",
            adType = type,
            viewsCount = (doc.getLong("views_count") ?: 0L).coerceAtLeast(0L),
            completedViews = (doc.getLong("completed_views") ?: 0L).coerceAtLeast(0L),
            skippedViews = (doc.getLong("skipped_views") ?: 0L).coerceAtLeast(0L),
            actualDownloadCount = (doc.getLong("actual_download_count") ?: 0L).coerceAtLeast(0L),
            downloadedBytes = (doc.getLong("downloaded_bytes") ?: 0L).coerceAtLeast(0L),
            attemptsGranted = (doc.getLong("attempts_granted") ?: 0L).coerceAtLeast(0L),
            updatedAtMillis = doc.getTimestamp("updated_at")?.toDate()?.time ?: System.currentTimeMillis()
        )
    }

}
