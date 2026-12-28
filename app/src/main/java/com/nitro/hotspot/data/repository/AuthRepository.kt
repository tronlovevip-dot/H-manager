package com.nitro.hotspot.data.repository

import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.Timestamp
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.UserProfileChangeRequest
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.Source
import com.nitro.hotspot.R
import com.nitro.hotspot.data.local.LocalCustomerEntity
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.local.UserCacheDao
import com.nitro.hotspot.data.local.UserCacheEntity
import com.nitro.hotspot.data.model.AuthActionResult
import com.nitro.hotspot.data.model.AuthErrorField
import com.nitro.hotspot.data.model.AuthSessionState
import com.nitro.hotspot.data.model.MT_SUPER_ADMIN_DISPLAY_NAME
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.SyncRelayLifecycleStatus
import com.nitro.hotspot.data.model.UserProfile
import com.nitro.hotspot.data.model.isMtSuperAdminEmail
import com.nitro.hotspot.security.NitroKeystoreManager
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.AuthValidator
import com.nitro.hotspot.utils.DeviceRegistrySnapshot
import com.nitro.hotspot.utils.WelcomeGiftAndDeviceGuardMath
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

enum class FirestoreOperationType {
    CREATE,
    UPDATE,
    DELETE,
    LIST,
    GET,
    WRITE
}

class AuthRepository(
    context: Context,
    private val userCacheDao: UserCacheDao,
    private val syncDao: NitroLocalSyncDao? = null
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

    private var userDocListener: ListenerRegistration? = null
    @Volatile
    private var handlingAdminDeletion = false
    @Volatile
    private var hybridSyncProvider: (() -> HybridSyncRepository)? = null

    private val hybridSyncRepository: HybridSyncRepository?
        get() = hybridSyncProvider?.invoke()

    private val _sessionState = MutableStateFlow(AuthSessionState.LOADING)
    val sessionState: StateFlow<AuthSessionState> = _sessionState.asStateFlow()

    private val _currentUserProfile = MutableStateFlow<UserProfile?>(null)
    val currentUserProfile: StateFlow<UserProfile?> = _currentUserProfile.asStateFlow()

    private val _currentEmail = MutableStateFlow("")
    val currentEmail: StateFlow<String> = _currentEmail.asStateFlow()

    private val _adminDeletionNotice = MutableStateFlow<String?>(null)
    val adminDeletionNotice: StateFlow<String?> = _adminDeletionNotice.asStateFlow()

    private val _isVerifiedAdmin = MutableStateFlow(false)
    val isVerifiedAdmin: StateFlow<Boolean> = _isVerifiedAdmin.asStateFlow()

    private val _adminBindingSummary =
        MutableStateFlow<Pair<Boolean, String>?>(null)
    val adminBindingSummary: StateFlow<Pair<Boolean, String>?> =
        _adminBindingSummary.asStateFlow()

    private val authStateListener = FirebaseAuth.AuthStateListener { auth ->
        onFirebaseAuthChanged(auth.currentUser)
    }

    init {
        firebaseAuth.setLanguageCode("ar")
        firebaseAuth.addAuthStateListener(authStateListener)
        onFirebaseAuthChanged(firebaseAuth.currentUser)
    }

    fun attachHybridSync(repo: HybridSyncRepository) {
        hybridSyncProvider = { repo }
    }

    fun attachHybridSyncLazy(provider: () -> HybridSyncRepository) {
        hybridSyncProvider = provider
    }

    fun clearAdminDeletionNotice() {
        _adminDeletionNotice.value = null
    }

    suspend fun register(
        fullNameRaw: String,
        emailRaw: String,
        phoneRaw: String,
        passwordRaw: String
    ): AuthActionResult {
        val nameCheck = AuthValidator.validateFullName(fullNameRaw)
        if (!nameCheck.valid) {
            return AuthActionResult.Failure(
                message = nameCheck.error.orEmpty(),
                field = AuthErrorField.FULL_NAME
            )
        }

        val emailCheck = AuthValidator.validateEmail(emailRaw)
        if (!emailCheck.valid) {
            return AuthActionResult.Failure(
                message = emailCheck.error.orEmpty(),
                field = AuthErrorField.EMAIL
            )
        }
        if (emailCheck.normalized.endsWith("@nitro.local")) {
            return AuthActionResult.Failure(
                message = "يرجى إدخال بريد إلكتروني حقيقي وليس بريداً مؤقتاً (@nitro.local).",
                field = AuthErrorField.EMAIL
            )
        }

        val phoneCheck = AuthValidator.validateYemenMobile(phoneRaw)
        if (!phoneCheck.valid) {
            return AuthActionResult.Failure(
                message = phoneCheck.error.orEmpty(),
                field = AuthErrorField.PHONE
            )
        }

        val passwordCheck = AuthValidator.validatePassword(passwordRaw)
        if (!passwordCheck.valid) {
            return AuthActionResult.Failure(
                message = passwordCheck.error.orEmpty(),
                field = AuthErrorField.PASSWORD
            )
        }

        val cleanName = nameCheck.normalized
        val cleanEmail = emailCheck.normalized
        val cleanPhone = phoneCheck.normalized

        val nameIndexId = buildUniquenessDocId("name", cleanName)
        val phoneIndexId = buildUniquenessDocId("phone", cleanPhone)
        val deviceHash = AndroidSystemBridge.getStableDeviceHash(appContext)
        var existingDeviceRegistry: DeviceRegistrySnapshot? = null

        try {
            val deviceSnap = firestore.collection(DEVICE_REGISTRY_COLLECTION)
                .document(deviceHash)
                .get(Source.SERVER)
                .await()

            if (deviceSnap.exists()) {
                existingDeviceRegistry = DeviceRegistrySnapshot(
                    deviceHash = deviceHash,
                    activeUid = deviceSnap.getString("active_uid")?.takeIf { it.isNotBlank() },
                    status = if (deviceSnap.getString("status") == "RELEASED") "RELEASED" else "ACTIVE",
                    welcomeGiftClaimed = deviceSnap.getBoolean("welcome_gift_claimed") == true,
                    lastDeletedUid = deviceSnap.getString("last_deleted_uid")?.takeIf { it.isNotBlank() }
                )
            }

            val deviceGate = WelcomeGiftAndDeviceGuardMath.evaluateDeviceRegistrationGate(
                registry = existingDeviceRegistry
            )
            if (!deviceGate.allowed) {
                return AuthActionResult.Failure(
                    message = deviceGate.reasonAr,
                    field = AuthErrorField.GENERAL
                )
            }

            val duplicateNameDoc = firestore.collection(UNIQUENESS_COLLECTION)
                .document(nameIndexId)
                .get(Source.SERVER)
                .await()

            if (duplicateNameDoc.exists()) {
                return AuthActionResult.Failure(
                    message = "الاسم الكامل ($cleanName) مسجّل مسبقاً، يرجى اختيار اسم آخر",
                    field = AuthErrorField.FULL_NAME
                )
            }

            val duplicatePhoneDoc = firestore.collection(UNIQUENESS_COLLECTION)
                .document(phoneIndexId)
                .get(Source.SERVER)
                .await()

            if (duplicatePhoneDoc.exists()) {
                return AuthActionResult.Failure(
                    message = "رقم الهاتف ($cleanPhone) مسجّل مسبقاً في حساب آخر",
                    field = AuthErrorField.PHONE
                )
            }
        } catch (e: Exception) {
            logFirestoreError(e, FirestoreOperationType.GET, "$UNIQUENESS_COLLECTION/$nameIndexId")
            return AuthActionResult.Failure(
                message = mapFirestoreExceptionToArabic(e),
                field = AuthErrorField.GENERAL
            )
        }

        val cleanPassword = passwordCheck.normalized.trim()
        val createdUser: FirebaseUser = try {
            val authResult = firebaseAuth
                .createUserWithEmailAndPassword(cleanEmail, cleanPassword)
                .await()
            authResult.user ?: return AuthActionResult.Failure(
                message = "تعذر إنشاء الحساب حالياً، يرجى المحاولة مجدداً"
            )
        } catch (e: FirebaseAuthUserCollisionException) {
            return AuthActionResult.Failure(
                message = "البريد الإلكتروني مسجّل مسبقاً بحساب آخر",
                field = AuthErrorField.EMAIL
            )
        } catch (e: FirebaseAuthWeakPasswordException) {
            return AuthActionResult.Failure(
                message = "كلمة المرور ضعيفة، يجب أن تحتوي على 6 أحرف على الأقل",
                field = AuthErrorField.PASSWORD
            )
        } catch (e: FirebaseAuthInvalidCredentialsException) {
            return AuthActionResult.Failure(
                message = "صيغة البريد الإلكتروني غير صالحة",
                field = AuthErrorField.EMAIL
            )
        } catch (e: Exception) {
            return AuthActionResult.Failure(message = mapAuthExceptionToArabic(e))
        }

        try {
            val profileReq = UserProfileChangeRequest.Builder()
                .setDisplayName(cleanName)
                .build()
            createdUser.updateProfile(profileReq).await()
            runCatching { createdUser.getIdToken(true).await() }

            val payload = hashMapOf(
                "uid" to createdUser.uid,
                "full_name" to cleanName,
                "email" to cleanEmail,
                "phone" to cleanPhone,
                "avatar_data" to "",
                "role" to "user",
                "is_deleted" to false,
                "remaining_game_attempts" to 3,
                "device_hash" to deviceHash,
                "created_at" to FieldValue.serverTimestamp(),
                "updated_at" to FieldValue.serverTimestamp()
            )
            val batch = firestore.batch()
            val userRef = firestore.collection(USERS_COLLECTION).document(createdUser.uid)
            batch.set(userRef, payload)
            batch.set(
                firestore.collection(UNIQUENESS_COLLECTION).document(nameIndexId),
                hashMapOf(
                    "kind" to "NAME",
                    "hash" to nameIndexId.removePrefix("name_"),
                    "uid" to createdUser.uid,
                    "updated_at" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                firestore.collection(UNIQUENESS_COLLECTION).document(phoneIndexId),
                hashMapOf(
                    "kind" to "PHONE",
                    "hash" to phoneIndexId.removePrefix("phone_"),
                    "uid" to createdUser.uid,
                    "updated_at" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                firestore.collection(DEVICE_REGISTRY_COLLECTION).document(deviceHash),
                hashMapOf(
                    "device_hash" to deviceHash,
                    "active_uid" to createdUser.uid,
                    "status" to "ACTIVE",
                    "welcome_gift_claimed" to (existingDeviceRegistry?.welcomeGiftClaimed == true),
                    "last_deleted_uid" to (existingDeviceRegistry?.lastDeletedUid ?: ""),
                    "updated_at" to FieldValue.serverTimestamp()
                )
            )
            batch.commit().await()

            val nowMillis = System.currentTimeMillis()
            val domainProfile = UserProfile(
                uid = createdUser.uid,
                fullName = cleanName,
                email = cleanEmail,
                phone = cleanPhone,
                avatarData = "",
                role = "user",
                isDeleted = false,
                createdAtMillis = nowMillis,
                updatedAtMillis = nowMillis,
                deviceHash = deviceHash
            )
            _currentUserProfile.value = domainProfile
            _currentEmail.value = cleanEmail
            userCacheDao.upsertUser(
                UserCacheEntity.fromDomain(
                    profile = domainProfile,
                    emailVerified = false
                )
            )
            mirrorCustomerLocallyAndRelay(domainProfile, emailVerified = false)
        } catch (e: Exception) {
            logFirestoreError(e, FirestoreOperationType.CREATE, "$USERS_COLLECTION/${createdUser.uid}")
            try {
                createdUser.delete().await()
            } catch (_: Exception) {
                firebaseAuth.signOut()
            }
            return AuthActionResult.Failure(
                message = mapFirestoreExceptionToArabic(e),
                field = AuthErrorField.GENERAL
            )
        }

        val welcomeDelivered = runCatching {
            claimAndDeliverWelcomeGiftViaSupportChat(
                uid = createdUser.uid,
                userName = cleanName,
                userPhone = cleanPhone,
                deviceHash = deviceHash,
                alreadyClaimedOnDevice = existingDeviceRegistry?.welcomeGiftClaimed == true
            )
        }.getOrDefault(false)

        _sessionState.value = AuthSessionState.UNVERIFIED
        return try {
            sendVerificationEmailWithFallback(createdUser)
            AuthActionResult.Success(
                message = if (welcomeDelivered) {
                    "تم إنشاء الحساب وإرسال رابط التفعيل إلى ($cleanEmail)، كما تم إرسال كود هديتك الترحيبية تلقائياً إلى رسائل الدعم. إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، تحقق من مجلد الرسائل غير المرغوب فيها (Spam / Junk)."
                } else {
                    "تم إنشاء الحساب وإرسال رابط التفعيل إلى ($cleanEmail). إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، تحقق من مجلد الرسائل غير المرغوب فيها (Spam / Junk)."
                }
            )
        } catch (_: Exception) {
            AuthActionResult.Success(
                message = if (welcomeDelivered) {
                    "تم إنشاء الحساب وإرسال كود هديتك الترحيبية إلى رسائل الدعم، يرجى الضغط على «إعادة إرسال الرابط» إذا لم تصلك رسالة التفعيل."
                } else {
                    "تم إنشاء الحساب، يرجى الضغط على «إعادة إرسال الرابط» إذا لم تصلك رسالة التفعيل."
                }
            )
        }
    }

    private suspend fun claimAndDeliverWelcomeGiftViaSupportChat(
        uid: String,
        userName: String,
        userPhone: String,
        deviceHash: String,
        alreadyClaimedOnDevice: Boolean
    ): Boolean {
        val deliveryRef = firestore.collection(WELCOME_PRIZE_DELIVERIES_COLLECTION).document(uid)
        val existingDelivery = runCatching { deliveryRef.get(Source.SERVER).await() }.getOrNull()
        if (existingDelivery != null && existingDelivery.exists()) {
            return existingDelivery.getString("status") == "DELIVERED"
        }

        val chatRef = firestore.collection(CHATS_COLLECTION).document(uid)
        val welcomeMsgId = "welcome_$uid"
        val msgRef = chatRef.collection("messages").document(welcomeMsgId)
        val deviceRef = firestore.collection(DEVICE_REGISTRY_COLLECTION).document(deviceHash)

        if (!alreadyClaimedOnDevice) {
            val candidates = runCatching {
                firestore.collection(WELCOME_PRIZE_POOL_COLLECTION)
                    .whereEqualTo("status", "AVAILABLE")
                    .limit(5)
                    .get(Source.SERVER)
                    .await()
                    .documents
            }.getOrDefault(emptyList())

            var hadCandidateFailure = false
            for (cand in candidates) {
                val candRef = firestore.collection(WELCOME_PRIZE_POOL_COLLECTION).document(cand.id)
                val claimed = runCatching {
                    firestore.runTransaction { tx ->
                        val delSnap = tx.get(deliveryRef)
                        if (delSnap.exists()) return@runTransaction false
                        val deviceSnap = tx.get(deviceRef)
                        if (deviceSnap.exists() && deviceSnap.getBoolean("welcome_gift_claimed") == true) {
                            return@runTransaction false
                        }
                        val poolSnap = tx.get(candRef)
                        if (!poolSnap.exists() || poolSnap.getString("status") != "AVAILABLE") {
                            return@runTransaction false
                        }
                        val chatSnap = tx.get(chatRef)
                        val existingUnread = (chatSnap.getLong("unread_by_admin") ?: 0L).coerceAtLeast(0L)
                        val code = poolSnap.getString("code")?.trim().orEmpty()
                        if (code.length < 4 || code.length > 64) return@runTransaction false
                        val profile = (poolSnap.getString("prize_profile")
                            ?.takeIf { it.isNotBlank() }
                            ?: "هدية ترحيب مستخدم جديد · نيترو").take(120)
                        val masked = (poolSnap.getString("masked_code") ?: "****").take(64)
                        val nowMs = System.currentTimeMillis()
                        val msgText = WelcomeGiftAndDeviceGuardMath.buildWelcomeSupportMessageText(
                            userName = userName,
                            prizeCode = code,
                            prizeProfile = profile,
                            alreadyClaimedOnDevice = false
                        )

                        tx.update(
                            candRef,
                            mapOf(
                                "status" to "DELIVERED",
                                "assigned_to_uid" to uid,
                                "assigned_to_name" to userName.take(120),
                                "delivered_at_millis" to nowMs,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                        tx.set(
                            deliveryRef,
                            hashMapOf(
                                "uid" to uid,
                                "prize_pool_id" to cand.id,
                                "masked_code" to masked,
                                "prize_profile" to profile,
                                "status" to "DELIVERED",
                                "device_hash" to deviceHash,
                                "delivered_at" to FieldValue.serverTimestamp()
                            )
                        )
                        if (deviceSnap.exists()) {
                            tx.update(
                                deviceRef,
                                mapOf(
                                    "welcome_gift_claimed" to true,
                                    "updated_at" to FieldValue.serverTimestamp()
                                )
                            )
                        }
                        tx.set(
                            chatRef,
                            hashMapOf(
                                "uid" to uid,
                                "user_name" to userName.ifBlank { "مشترك نيترو" }.take(120),
                                "user_phone" to userPhone.take(20),
                                "last_message" to msgText.take(200),
                                "updated_at" to FieldValue.serverTimestamp(),
                                "unread_by_admin" to existingUnread
                            ),
                            SetOptions.merge()
                        )
                        tx.set(
                            msgRef,
                            hashMapOf(
                                "sender_id" to "system_welcome",
                                "is_admin" to true,
                                "text" to msgText,
                                "timestamp" to FieldValue.serverTimestamp()
                            )
                        )
                        true
                    }.await()
                }.onFailure {
                    hadCandidateFailure = true
                }.getOrDefault(false)

                if (claimed) return true
            }
            if (candidates.isNotEmpty() && hadCandidateFailure) {
                return false
            }
        }

        // Stock empty or device already claimed welcome gift previously: send clean welcome support message
        val fallbackText = WelcomeGiftAndDeviceGuardMath.buildWelcomeSupportMessageText(
            userName = userName,
            prizeCode = null,
            prizeProfile = null,
            alreadyClaimedOnDevice = alreadyClaimedOnDevice
        )
        runCatching {
            val existingChatSnap = runCatching { chatRef.get(Source.SERVER).await() }
                .getOrElse { runCatching { chatRef.get().await() }.getOrNull() }
            val existingUnread = (existingChatSnap?.getLong("unread_by_admin") ?: 0L).coerceAtLeast(0L)
            val batch = firestore.batch()
            batch.set(
                deliveryRef,
                hashMapOf(
                    "uid" to uid,
                    "prize_pool_id" to "",
                    "masked_code" to "",
                    "prize_profile" to "",
                    "status" to if (alreadyClaimedOnDevice) "SKIPPED_ALREADY_CLAIMED" else "OUT_OF_STOCK",
                    "device_hash" to deviceHash,
                    "delivered_at" to FieldValue.serverTimestamp()
                )
            )
            batch.set(
                chatRef,
                hashMapOf(
                    "uid" to uid,
                    "user_name" to userName.ifBlank { "مشترك نيترو" }.take(120),
                    "user_phone" to userPhone.take(20),
                    "last_message" to fallbackText.take(200),
                    "updated_at" to FieldValue.serverTimestamp(),
                    "unread_by_admin" to existingUnread
                ),
                SetOptions.merge()
            )
            batch.set(
                msgRef,
                hashMapOf(
                    "sender_id" to "system_welcome",
                    "is_admin" to true,
                    "text" to fallbackText,
                    "timestamp" to FieldValue.serverTimestamp()
                )
            )
            batch.commit().await()
        }
        return false
    }

    suspend fun login(emailRaw: String, passwordRaw: String): AuthActionResult {
        val emailCheck = AuthValidator.validateEmail(emailRaw)
        if (!emailCheck.valid) {
            return AuthActionResult.Failure(
                message = emailCheck.error.orEmpty(),
                field = AuthErrorField.EMAIL
            )
        }
        val cleanPassword = passwordRaw.trim()
        if (cleanPassword.isEmpty()) {
            return AuthActionResult.Failure(
                message = "يرجى إدخال كلمة المرور",
                field = AuthErrorField.PASSWORD
            )
        }

        _adminDeletionNotice.value = null
        val cleanEmail = emailCheck.normalized

        val user = try {
            val res = firebaseAuth.signInWithEmailAndPassword(cleanEmail, cleanPassword).await()
            res.user ?: return AuthActionResult.Failure("تعذر تسجيل الدخول حالياً")
        } catch (e: Exception) {
            return AuthActionResult.Failure(
                message = mapAuthExceptionToArabic(e),
                field = when (e) {
                    is FirebaseAuthInvalidUserException -> AuthErrorField.EMAIL
                    is FirebaseAuthInvalidCredentialsException -> AuthErrorField.GENERAL
                    else -> AuthErrorField.GENERAL
                }
            )
        }

        runCatching { user.reload().await() }

        try {
            val doc = firestore.collection(USERS_COLLECTION)
                .document(user.uid)
                .get()
                .await()
            if (doc.exists() && doc.getBoolean("is_deleted") == true) {
                executeAdminAccountDeletion(user)
                return AuthActionResult.Failure(
                    message = "تم حذف هذا الحساب من قِبل الإدارة.",
                    field = AuthErrorField.GENERAL
                )
            }
            if (doc.exists()) {
                val parsed = parseUserProfile(doc)
                val normalized = if (isMtSuperAdminEmail(parsed.email)) {
                    parsed.copy(fullName = MT_SUPER_ADMIN_DISPLAY_NAME, role = "admin")
                } else {
                    parsed
                }
                _currentUserProfile.value = normalized
                userCacheDao.upsertUser(
                    UserCacheEntity.fromDomain(
                        profile = normalized,
                        emailVerified = user.isEmailVerified
                    )
                )
                mirrorCustomerLocallyAndRelay(normalized, emailVerified = user.isEmailVerified)
                scope.launch { backfillUniquenessIndex(normalized) }
            }
        } catch (e: Exception) {
            logFirestoreError(e, FirestoreOperationType.GET, "$USERS_COLLECTION/${user.uid}")
        }

        _currentEmail.value = user.email.orEmpty().ifBlank { cleanEmail }
        _isVerifiedAdmin.value = if (user.isEmailVerified) {
            verifyUserIsCloudAdmin(user)
        } else {
            false
        }
        _sessionState.value = if (user.isEmailVerified) {
            AuthSessionState.VERIFIED
        } else {
            AuthSessionState.UNVERIFIED
        }

        return AuthActionResult.Success()
    }

    suspend fun updateUserProfileDetails(
        fullNameRaw: String,
        phoneRaw: String,
        avatarData: String
    ): AuthActionResult = withContext(Dispatchers.IO) {
        val user = firebaseAuth.currentUser
            ?: return@withContext AuthActionResult.Failure("يرجى تسجيل الدخول أولاً")

        val isMt = isMtSuperAdminEmail(user.email)
        val cleanName = if (isMt) {
            MT_SUPER_ADMIN_DISPLAY_NAME
        } else {
            val nameCheck = AuthValidator.validateFullName(fullNameRaw)
            if (!nameCheck.valid) {
                return@withContext AuthActionResult.Failure(
                    message = nameCheck.error.orEmpty(),
                    field = AuthErrorField.FULL_NAME
                )
            }
            nameCheck.normalized
        }

        val phoneCheck = AuthValidator.validateYemenMobile(phoneRaw)
        if (!phoneCheck.valid) {
            return@withContext AuthActionResult.Failure(
                message = phoneCheck.error.orEmpty(),
                field = AuthErrorField.PHONE
            )
        }
        val cleanPhone = phoneCheck.normalized
        val safeAvatar = avatarData.trim().take(12_000)
        val nameIndexId = buildUniquenessDocId("name", cleanName)
        val phoneIndexId = buildUniquenessDocId("phone", cleanPhone)

        try {
            if (!isMt) {
                val dupNameSnap = firestore.collection(UNIQUENESS_COLLECTION)
                    .document(nameIndexId)
                    .get(Source.SERVER)
                    .await()
                if (dupNameSnap.exists() && dupNameSnap.getString("uid") != user.uid) {
                    return@withContext AuthActionResult.Failure(
                        message = "الاسم الكامل ($cleanName) مستخدم بحساب آخر",
                        field = AuthErrorField.FULL_NAME
                    )
                }
            }

            val dupPhoneSnap = firestore.collection(UNIQUENESS_COLLECTION)
                .document(phoneIndexId)
                .get(Source.SERVER)
                .await()
            if (dupPhoneSnap.exists() && dupPhoneSnap.getString("uid") != user.uid) {
                return@withContext AuthActionResult.Failure(
                    message = "رقم الهاتف ($cleanPhone) مستخدم بحساب آخر",
                    field = AuthErrorField.PHONE
                )
            }

            val req = UserProfileChangeRequest.Builder().setDisplayName(cleanName).build()
            runCatching { user.updateProfile(req).await() }

            val userRef = firestore.collection(USERS_COLLECTION).document(user.uid)
            val currentDoc = userRef.get(Source.SERVER).await()
            val prevName = _currentUserProfile.value?.fullName
                ?: currentDoc.getString("full_name").orEmpty()
            val prevPhone = _currentUserProfile.value?.phone
                ?: currentDoc.getString("phone").orEmpty()

            if (currentDoc.exists()) {
                val updates = hashMapOf<String, Any>(
                    "full_name" to cleanName,
                    "phone" to cleanPhone,
                    "avatar_data" to safeAvatar,
                    "updated_at" to FieldValue.serverTimestamp()
                )
                userRef.update(updates).await()
            } else {
                val created = hashMapOf<String, Any>(
                    "uid" to user.uid,
                    "full_name" to cleanName,
                    "email" to (user.email ?: _currentEmail.value),
                    "phone" to cleanPhone,
                    "avatar_data" to safeAvatar,
                    "role" to if (isMt) "admin" else "user",
                    "is_deleted" to false,
                    "remaining_game_attempts" to 3,
                    "device_hash" to AndroidSystemBridge.getStableDeviceHash(appContext),
                    "created_at" to FieldValue.serverTimestamp(),
                    "updated_at" to FieldValue.serverTimestamp()
                )
                userRef.set(created).await()
            }

            runCatching {
                val idxBatch = firestore.batch()
                var hasIdxWrites = false
                if (!isMt) {
                    val prevNameIdxId = prevName.takeIf { it.isNotBlank() }?.let { buildUniquenessDocId("name", it) }
                    if (prevNameIdxId != null && prevNameIdxId != nameIndexId) {
                        val oldSnap = runCatching {
                            firestore.collection(UNIQUENESS_COLLECTION).document(prevNameIdxId).get(Source.SERVER).await()
                        }.getOrNull()
                        if (oldSnap?.exists() == true && oldSnap.getString("uid") == user.uid) {
                            idxBatch.delete(firestore.collection(UNIQUENESS_COLLECTION).document(prevNameIdxId))
                            hasIdxWrites = true
                        }
                    }
                    val curNameSnap = runCatching {
                        firestore.collection(UNIQUENESS_COLLECTION).document(nameIndexId).get(Source.SERVER).await()
                    }.getOrNull()
                    if (curNameSnap?.exists() != true) {
                        idxBatch.set(
                            firestore.collection(UNIQUENESS_COLLECTION).document(nameIndexId),
                            hashMapOf(
                                "kind" to "NAME",
                                "hash" to nameIndexId.removePrefix("name_"),
                                "uid" to user.uid,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        )
                        hasIdxWrites = true
                    }
                }

                val prevPhoneIdxId = prevPhone.takeIf { it.isNotBlank() }?.let { buildUniquenessDocId("phone", it) }
                if (prevPhoneIdxId != null && prevPhoneIdxId != phoneIndexId) {
                    val oldPhoneSnap = runCatching {
                        firestore.collection(UNIQUENESS_COLLECTION).document(prevPhoneIdxId).get(Source.SERVER).await()
                    }.getOrNull()
                    if (oldPhoneSnap?.exists() == true && oldPhoneSnap.getString("uid") == user.uid) {
                        idxBatch.delete(firestore.collection(UNIQUENESS_COLLECTION).document(prevPhoneIdxId))
                        hasIdxWrites = true
                    }
                }
                if (!dupPhoneSnap.exists()) {
                    idxBatch.set(
                        firestore.collection(UNIQUENESS_COLLECTION).document(phoneIndexId),
                        hashMapOf(
                            "kind" to "PHONE",
                            "hash" to phoneIndexId.removePrefix("phone_"),
                            "uid" to user.uid,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    )
                    hasIdxWrites = true
                }
                if (hasIdxWrites) {
                    idxBatch.commit().await()
                }
            }

            val existing = _currentUserProfile.value
            val now = System.currentTimeMillis()
            val updatedProfile = (existing ?: UserProfile(uid = user.uid)).copy(
                uid = user.uid,
                fullName = cleanName,
                email = user.email ?: existing?.email.orEmpty(),
                phone = cleanPhone,
                avatarData = safeAvatar,
                role = if (isMt) "admin" else (existing?.role ?: "user"),
                updatedAtMillis = now,
                emailVerified = user.isEmailVerified
            )
            _currentUserProfile.value = updatedProfile
            userCacheDao.upsertUser(UserCacheEntity.fromDomain(updatedProfile, user.isEmailVerified))
            mirrorCustomerLocallyAndRelay(updatedProfile, user.isEmailVerified)
            AuthActionResult.Success("تم حفظ تعديلات الملف الشخصي بنجاح")
        } catch (e: Exception) {
            AuthActionResult.Failure(mapFirestoreExceptionToArabic(e), AuthErrorField.GENERAL)
        }
    }

    suspend fun changePassword(
        currentPassword: String,
        newPassword: String
    ): AuthActionResult = withContext(Dispatchers.IO) {
        val user = firebaseAuth.currentUser
            ?: return@withContext AuthActionResult.Failure("لا توجد جلسة نشطة")
        val email = user.email?.trim().orEmpty()
        if (email.isBlank()) {
            return@withContext AuthActionResult.Failure("البريد الإلكتروني غير متوفر")
        }
        if (currentPassword.isBlank()) {
            return@withContext AuthActionResult.Failure(
                message = "يرجى إدخال كلمة المرور الحالية",
                field = AuthErrorField.PASSWORD
            )
        }
        val pwCheck = AuthValidator.validatePassword(newPassword)
        if (!pwCheck.valid) {
            return@withContext AuthActionResult.Failure(
                message = pwCheck.error.orEmpty(),
                field = AuthErrorField.PASSWORD
            )
        }

        return@withContext try {
            val cred = EmailAuthProvider.getCredential(email, currentPassword)
            user.reauthenticate(cred).await()
            user.updatePassword(newPassword).await()
            AuthActionResult.Success("تم تحديث كلمة المرور بنجاح")
        } catch (e: Exception) {
            AuthActionResult.Failure(
                message = mapAuthExceptionToArabic(e),
                field = AuthErrorField.PASSWORD
            )
        }
    }

    suspend fun checkEmailVerification(): AuthActionResult {
        val user = firebaseAuth.currentUser ?: run {
            _sessionState.value = AuthSessionState.UNAUTHENTICATED
            return AuthActionResult.Failure("لا توجد جلسة نشطة، يرجى تسجيل الدخول مجدداً")
        }

        return try {
            user.reload().await()
            val refreshed = firebaseAuth.currentUser
            if (refreshed != null && refreshed.isEmailVerified) {
                // Force-refresh ID token so Firestore security rules immediately observe email_verified == true
                runCatching { refreshed.getIdToken(true).await() }
                val cached = userCacheDao.getUser(refreshed.uid)
                if (cached != null) {
                    userCacheDao.upsertUser(cached.copy(emailVerified = true))
                    mirrorCustomerLocallyAndRelay(cached.toDomain(), emailVerified = true)
                }
                _isVerifiedAdmin.value = verifyUserIsCloudAdmin(refreshed)
                _sessionState.value = AuthSessionState.VERIFIED
                hybridSyncRepository?.startLiveRelayListeners()
                scope.launch {
                    runCatching { hybridSyncRepository?.runManualSync() }
                }
                AuthActionResult.Success("تم تفعيل بريدك الإلكتروني بنجاح!")
            } else {
                _sessionState.value = AuthSessionState.UNVERIFIED
                AuthActionResult.Failure(
                    "لم يتم تأكيد البريد الإلكتروني بعد. افتح بريدك واضغط على رابط التفعيل ثم أعد المحاولة."
                )
            }
        } catch (e: Exception) {
            AuthActionResult.Failure(mapAuthExceptionToArabic(e))
        }
    }

    private suspend fun sendVerificationEmailWithFallback(user: FirebaseUser) {
        firebaseAuth.setLanguageCode("ar")
        val continueBaseUrl = com.nitro.hotspot.BuildConfig.NITRO_PUBLIC_APP_URL
            .trim()
            .trimEnd('/')
            .takeIf { it.startsWith("https://", ignoreCase = true) && !it.contains(".run.app", ignoreCase = true) }
            ?: "https://nitronet.tronlovevip.workers.dev"
        val actionCodeSettings = com.google.firebase.auth.ActionCodeSettings.newBuilder()
            .setUrl("$continueBaseUrl?emailVerified=1")
            .setHandleCodeInApp(false)
            .build()
        try {
            user.sendEmailVerification(actionCodeSettings).await()
        } catch (continueErr: Exception) {
            val errCode = (continueErr as? com.google.firebase.auth.FirebaseAuthException)?.errorCode.orEmpty()
            if (errCode.contains("CONTINUE_URI", ignoreCase = true) ||
                continueErr.message.orEmpty().contains("continue-uri", ignoreCase = true)
            ) {
                user.sendEmailVerification().await()
            } else {
                throw continueErr
            }
        }
    }

    suspend fun resendVerificationEmail(): AuthActionResult {
        val user = firebaseAuth.currentUser ?: return AuthActionResult.Failure(
            "انتهت الجلسة الحالية، يرجى تسجيل الدخول مجدداً"
        )
        return try {
            runCatching { user.reload().await() }
            val refreshed = firebaseAuth.currentUser ?: user
            if (refreshed.isEmailVerified) {
                runCatching { refreshed.getIdToken(true).await() }
                val cached = userCacheDao.getUser(refreshed.uid)
                if (cached != null) {
                    userCacheDao.upsertUser(cached.copy(emailVerified = true))
                    mirrorCustomerLocallyAndRelay(cached.toDomain(), emailVerified = true)
                }
                _isVerifiedAdmin.value = verifyUserIsCloudAdmin(refreshed)
                _sessionState.value = AuthSessionState.VERIFIED
                return AuthActionResult.Success("تم تفعيل بريدك الإلكتروني بالفعل!")
            }
            sendVerificationEmailWithFallback(refreshed)
            AuthActionResult.Success(
                "تم إعادة إرسال رابط التفعيل إلى (${refreshed.email.orEmpty()}). إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، تحقق من مجلد الرسائل غير المرغوب فيها (Spam / Junk)."
            )
        } catch (e: Exception) {
            AuthActionResult.Failure(mapAuthExceptionToArabic(e))
        }
    }

    suspend fun sendPasswordResetEmail(emailRaw: String): AuthActionResult {
        val trimmedEmail = emailRaw.trim()
        val emailCheck = AuthValidator.validateEmail(trimmedEmail)
        if (!emailCheck.valid) {
            return AuthActionResult.Failure(
                message = emailCheck.error.orEmpty(),
                field = AuthErrorField.EMAIL
            )
        }

        return try {
            firebaseAuth.setLanguageCode("ar")
            val continueUrl = com.nitro.hotspot.BuildConfig.NITRO_PUBLIC_APP_URL
                .trim()
                .takeIf { it.startsWith("https://", ignoreCase = true) && !it.contains(".run.app", ignoreCase = true) }
                ?: "https://nitronet.tronlovevip.workers.dev"
            val actionCodeSettings = com.google.firebase.auth.ActionCodeSettings.newBuilder()
                .setUrl(continueUrl)
                .setHandleCodeInApp(false)
                .build()
            try {
                firebaseAuth.sendPasswordResetEmail(trimmedEmail, actionCodeSettings).await()
            } catch (continueErr: Exception) {
                val errCode = (continueErr as? com.google.firebase.auth.FirebaseAuthException)?.errorCode.orEmpty()
                if (errCode.contains("CONTINUE_URI", ignoreCase = true) ||
                    continueErr.message.orEmpty().contains("continue-uri", ignoreCase = true)
                ) {
                    firebaseAuth.sendPasswordResetEmail(trimmedEmail).await()
                } else {
                    throw continueErr
                }
            }
            AuthActionResult.Success(
                "تم إرسال رابط إعادة تعيين كلمة المرور إلى ($trimmedEmail). إذا لم تجد الرسالة في صندوق الوارد خلال دقيقة، يرجى فحص مجلد الرسائل غير المرغوب فيها (Spam / Junk)."
            )
        } catch (e: Exception) {
            AuthActionResult.Failure(
                message = mapPasswordResetExceptionToArabic(e),
                field = AuthErrorField.EMAIL
            )
        }
    }

    suspend fun signOut() {
        clearUserDocListener()
        NitroKeystoreManager.clearAdminBinding(appContext)
        _adminBindingSummary.value = null
        userCacheDao.clearAll()
        _currentUserProfile.value = null
        _currentEmail.value = ""
        _isVerifiedAdmin.value = false
        firebaseAuth.signOut()
        _sessionState.value = AuthSessionState.UNAUTHENTICATED
    }

    private fun onFirebaseAuthChanged(user: FirebaseUser?) {
        if (user == null) {
            clearUserDocListener()
            _currentUserProfile.value = null
            _currentEmail.value = ""
            _isVerifiedAdmin.value = false
            _adminBindingSummary.value = null
            _sessionState.value = AuthSessionState.UNAUTHENTICATED
            return
        }

        _currentEmail.value = user.email.orEmpty()
        _sessionState.value = if (user.isEmailVerified) {
            AuthSessionState.VERIFIED
        } else {
            AuthSessionState.UNVERIFIED
        }

        scope.launch {
            _isVerifiedAdmin.value = if (user.isEmailVerified) {
                verifyUserIsCloudAdmin(user)
            } else {
                false
            }
            val cached = userCacheDao.getUser(user.uid)
            if (cached != null && _currentUserProfile.value == null) {
                val dom = cached.toDomain()
                _currentUserProfile.value = dom
                mirrorCustomerLocallyAndRelay(dom, user.isEmailVerified)
            }
        }

        attachUserDocListener(user)
    }

    suspend fun verifyUserIsCloudAdmin(user: FirebaseUser): Boolean {
        if (!user.isEmailVerified) return false
        val cleanEmail = user.email?.trim()?.lowercase().orEmpty()
        if (!isMtSuperAdminEmail(cleanEmail)) {
            _adminBindingSummary.value = null
            return false
        }

        val hasAdminClaim = runCatching {
            val tokenResult = user.getIdToken(false).await()
            val claims = tokenResult.claims
            (claims["admin"] == true) || (claims["role"] == "admin")
        }.getOrDefault(false)

        var hasAdminDoc = runCatching {
            val snap = firestore.collection(ADMINS_COLLECTION)
                .document(user.uid)
                .get()
                .await()
            snap.exists()
        }.getOrDefault(false)

        if (!hasAdminDoc) {
            hasAdminDoc = runCatching {
                firestore.collection(ADMINS_COLLECTION)
                    .document(user.uid)
                    .set(
                        mapOf(
                            "email" to cleanEmail,
                            "tag" to MT_SUPER_ADMIN_DISPLAY_NAME,
                            "created_at" to FieldValue.serverTimestamp()
                        )
                    )
                    .await()
                true
            }.getOrDefault(false)
        }

        // Verified MT Super Admin email is authorized by firestore.rules (isVerifiedMtOperatorEmail());
        // never demote admin to a customer when reopening the app offline or during transient cache misses.
        val verified = runCatching {
            NitroKeystoreManager.bindAndVerifyAdminDevice(
                context = appContext,
                uid = user.uid,
                verifiedEmail = cleanEmail
            )
        }.getOrDefault(false)

        if (hasAdminClaim || hasAdminDoc) {
            runCatching {
                val userDocRef = firestore.collection(USERS_COLLECTION).document(user.uid)
                val userSnap = userDocRef.get().await()
                if (userSnap.exists()) {
                    val role = userSnap.getString("role")
                    val fullName = userSnap.getString("full_name")
                    if (role != "admin" || fullName != MT_SUPER_ADMIN_DISPLAY_NAME) {
                        userDocRef.update(
                            mapOf(
                                "role" to "admin",
                                "full_name" to MT_SUPER_ADMIN_DISPLAY_NAME,
                                "updated_at" to FieldValue.serverTimestamp()
                            )
                        ).await()
                    }
                }
            }
        }

        _adminBindingSummary.value = if (verified) {
            NitroKeystoreManager.getAdminDeviceBindingSummary(appContext)
        } else {
            null
        }
        return verified || hasAdminClaim || hasAdminDoc || (user.isEmailVerified && isMtSuperAdminEmail(cleanEmail))
    }

    private fun attachUserDocListener(user: FirebaseUser) {
        clearUserDocListener()
        val path = "$USERS_COLLECTION/${user.uid}"
        userDocListener = firestore.collection(USERS_COLLECTION)
            .document(user.uid)
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    logFirestoreError(error, FirestoreOperationType.GET, path)
                    return@addSnapshotListener
                }
                if (snapshot == null || !snapshot.exists()) return@addSnapshotListener

                val parsed = parseUserProfile(snapshot)
                val profile = if (isMtSuperAdminEmail(parsed.email)) {
                    parsed.copy(fullName = MT_SUPER_ADMIN_DISPLAY_NAME, role = "admin")
                } else {
                    parsed
                }
                _currentUserProfile.value = profile

                scope.launch {
                    if (profile.isDeleted) {
                        executeAdminAccountDeletion(user)
                    } else {
                        userCacheDao.upsertUser(
                            UserCacheEntity.fromDomain(
                                profile = profile,
                                emailVerified = user.isEmailVerified
                            )
                        )
                        mirrorCustomerLocallyAndRelay(profile, user.isEmailVerified)
                    }
                }
            }
    }

    private suspend fun mirrorCustomerLocallyAndRelay(
        profile: UserProfile,
        emailVerified: Boolean
    ) {
        if (isMtSuperAdminEmail(profile.email) || profile.role.equals("admin", ignoreCase = true)) {
            return
        }
        val dao = syncDao ?: return
        val existing = dao.getLocalCustomer(profile.uid)
        val now = System.currentTimeMillis()
        dao.upsertLocalCustomer(
            LocalCustomerEntity(
                uid = profile.uid,
                fullName = profile.fullName,
                email = profile.email,
                phone = profile.phone,
                avatarData = profile.avatarData,
                role = profile.role,
                isDeleted = profile.isDeleted,
                remainingAttempts = profile.remainingGameAttempts ?: existing?.remainingAttempts ?: 3,
                totalAttempts = existing?.totalAttempts ?: 3,
                activeVoucher = existing?.activeVoucher.orEmpty(),
                bytesUsedTotal = existing?.bytesUsedTotal ?: 0L,
                remainBytesTotal = existing?.remainBytesTotal ?: 0L,
                usedVouchersCount = existing?.usedVouchersCount ?: 0,
                createdAtMillis = if (profile.createdAtMillis > 0L) profile.createdAtMillis else (existing?.createdAtMillis ?: now),
                lastSyncedAtMillis = now,
                syncStatus = SyncRelayLifecycleStatus.LOCAL_SAVED.name
            )
        )
        if (emailVerified && !isMtSuperAdminEmail(profile.email)) {
            val payload = JSONObject().apply {
                put("uid", profile.uid)
                put("fullName", profile.fullName)
                put("email", profile.email)
                put("phone", profile.phone)
                put("avatarData", profile.avatarData.take(12_000))
                put("role", profile.role)
                put("isDeleted", profile.isDeleted)
                put("remainingAttempts", profile.remainingGameAttempts ?: existing?.remainingAttempts ?: 3)
                put("createdAtMillis", profile.createdAtMillis)
            }
            hybridSyncRepository?.enqueueSyncEvent(
                eventType = SyncRelayEventType.CUSTOMER_UPSERT,
                entityId = profile.uid,
                recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
                payload = payload
            )
        }
    }

    private suspend fun executeAdminAccountDeletion(user: FirebaseUser) {
        if (handlingAdminDeletion) return
        handlingAdminDeletion = true
        try {
            clearUserDocListener()
            NitroKeystoreManager.clearAdminBinding(appContext)
            _adminBindingSummary.value = null
            userCacheDao.deleteUser(user.uid)
            runCatching { user.delete().await() }
            firebaseAuth.signOut()
            _currentUserProfile.value = null
            _currentEmail.value = ""
            _isVerifiedAdmin.value = false
            _adminDeletionNotice.value =
                "تم حذف حسابك وإلغاء صلاحية الوصول من قِبل الإدارة."
            _sessionState.value = AuthSessionState.UNAUTHENTICATED
        } finally {
            handlingAdminDeletion = false
        }
    }

    private fun clearUserDocListener() {
        userDocListener?.remove()
        userDocListener = null
    }

    private fun parseUserProfile(snapshot: DocumentSnapshot): UserProfile {
        val createdTs = snapshot.get("created_at") as? Timestamp
        val updatedTs = snapshot.get("updated_at") as? Timestamp
        return UserProfile(
            uid = snapshot.getString("uid") ?: snapshot.id,
            fullName = snapshot.getString("full_name").orEmpty(),
            email = snapshot.getString("email").orEmpty(),
            phone = snapshot.getString("phone").orEmpty(),
            avatarData = snapshot.getString("avatar_data").orEmpty(),
            role = snapshot.getString("role") ?: "user",
            isDeleted = snapshot.getBoolean("is_deleted") ?: false,
            remainingGameAttempts = snapshot.getLong("remaining_game_attempts")?.toInt(),
            createdAtMillis = createdTs?.toDate()?.time ?: 0L,
            updatedAtMillis = updatedTs?.toDate()?.time ?: 0L,
            deviceHash = snapshot.getString("device_hash").orEmpty()
        )
    }

    private fun mapPasswordResetExceptionToArabic(error: Exception): String {
        if (error is FirebaseAuthException) {
            when (error.errorCode) {
                "ERROR_USER_NOT_FOUND" ->
                    return "هذا البريد الإلكتروني غير مسجل لدينا"
                "ERROR_INVALID_EMAIL", "ERROR_MISSING_EMAIL" ->
                    return "صيغة البريد الإلكتروني غير صحيحة"
                "ERROR_TOO_MANY_REQUESTS" ->
                    return "تم إرسال محاولات كثيرة، يرجى الانتظار قليلاً"
                "ERROR_USER_DISABLED" ->
                    return "تم تعطيل هذا الحساب، يرجى التواصل مع الدعم الفني"
                "ERROR_OPERATION_NOT_ALLOWED" ->
                    return "خدمة استعادة كلمة المرور عبر البريد غير مفعّلة في إعدادات Firebase"
            }
        }
        return when (error) {
            is FirebaseAuthInvalidUserException ->
                "هذا البريد الإلكتروني غير مسجل لدينا"
            is FirebaseAuthInvalidCredentialsException ->
                "صيغة البريد الإلكتروني غير صحيحة"
            is FirebaseTooManyRequestsException ->
                "تم إرسال محاولات كثيرة، يرجى الانتظار قليلاً"
            is FirebaseNetworkException ->
                "تعذر الاتصال بالإنترنت لإرسال الرابط"
            else -> error.localizedMessage?.takeIf { it.isNotBlank() }
                ?.let { "تعذر إرسال رابط استعادة كلمة المرور: $it" }
                ?: "تعذر إرسال رابط استعادة كلمة المرور، يرجى المحاولة لاحقاً"
        }
    }

    private fun mapAuthExceptionToArabic(error: Exception): String {
        Log.e(TAG, "FirebaseAuth failure: ${error.message}", error)
        if (error is FirebaseAuthException && error.errorCode == "ERROR_ARGUMENT_ERROR") {
            return "تعذر إتمام المصادقة بسبب نقص أو عدم صلاحية بيانات الدخول، يرجى المحاولة مرة أخرى"
        }
        return when (error) {
            is FirebaseAuthInvalidUserException ->
                "لا يوجد حساب مسجّل بهذا البريد الإلكتروني"
            is FirebaseAuthInvalidCredentialsException ->
                "بيانات الدخول غير صحيحة، تأكد من البريد الإلكتروني وكلمة المرور"
            is FirebaseAuthUserCollisionException ->
                "البريد الإلكتروني مستخدم مسبقاً بحساب آخر"
            is FirebaseAuthWeakPasswordException ->
                "كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل"
            is FirebaseTooManyRequestsException ->
                "تم إرسال طلبات كثيرة خلال وقت قصير، يرجى الانتظار قليلاً ثم المحاولة"
            is FirebaseNetworkException ->
                "تعذر الاتصال بالخادم، تحقق من اتصال الإنترنت وحاول مجدداً"
            else -> error.localizedMessage?.takeIf { it.isNotBlank() }
                ?.let { "تعذر إتمام العملية: $it" }
                ?: "حدث خطأ غير متوقع، يرجى المحاولة لاحقاً"
        }
    }

    private fun mapFirestoreExceptionToArabic(error: Exception): String {
        if (error is FirebaseFirestoreException) {
            return when (error.code) {
                FirebaseFirestoreException.Code.UNAVAILABLE ->
                    "خدمة التحقق غير متوفرة حالياً، تأكد من اتصال الإنترنت"
                FirebaseFirestoreException.Code.PERMISSION_DENIED ->
                    "تم رفض الوصول وفق قواعد الأمان، تأكد من صحة البيانات أو إعادة المحاولة"
                FirebaseFirestoreException.Code.DEADLINE_EXCEEDED ->
                    "انتهت مهلة الاتصال بقاعدة البيانات، حاول مجدداً"
                else -> "خطأ في قاعدة البيانات (${error.code.name})"
            }
        }
        return "تعذر الاتصال بقاعدة البيانات، تحقق من الإنترنت"
    }

    private fun logFirestoreError(
        error: Exception,
        operationType: FirestoreOperationType,
        path: String
    ) {
        val uid = firebaseAuth.currentUser?.uid ?: "unauthenticated"
        val emailVerified = firebaseAuth.currentUser?.isEmailVerified ?: false
        Log.e(
            TAG,
            "FirestoreError op=${operationType.name} path=$path uid=$uid emailVerified=$emailVerified msg=${error.message}",
            error
        )
    }

    private suspend fun backfillUniquenessIndex(profile: UserProfile) {
        if (profile.uid.isBlank()) return
        val isMt = isMtSuperAdminEmail(profile.email)
        if (!isMt && profile.fullName.isNotBlank()) {
            val nameIdxId = buildUniquenessDocId("name", profile.fullName)
            runCatching {
                val ref = firestore.collection(UNIQUENESS_COLLECTION).document(nameIdxId)
                if (!ref.get(Source.SERVER).await().exists()) {
                    ref.set(
                        hashMapOf(
                            "kind" to "NAME",
                            "hash" to nameIdxId.removePrefix("name_"),
                            "uid" to profile.uid,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    ).await()
                }
            }
        }
        if (profile.phone.isNotBlank()) {
            val phoneIdxId = buildUniquenessDocId("phone", profile.phone)
            runCatching {
                val ref = firestore.collection(UNIQUENESS_COLLECTION).document(phoneIdxId)
                if (!ref.get(Source.SERVER).await().exists()) {
                    ref.set(
                        hashMapOf(
                            "kind" to "PHONE",
                            "hash" to phoneIdxId.removePrefix("phone_"),
                            "uid" to profile.uid,
                            "updated_at" to FieldValue.serverTimestamp()
                        )
                    ).await()
                }
            }
        }
    }

    private fun buildUniquenessDocId(kind: String, normalizedValue: String): String {
        val canonical = if (kind.equals("name", ignoreCase = true)) {
            normalizedValue.trim().replace(Regex("\\s+"), " ").lowercase()
        } else {
            normalizedValue.trim().lowercase()
        }
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(canonical.toByteArray(StandardCharsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }
        return "${kind.lowercase()}_$hex"
    }

    companion object {
        private const val TAG = "NitroAuthRepository"
        private const val USERS_COLLECTION = "users"
        private const val ADMINS_COLLECTION = "admins"
        private const val UNIQUENESS_COLLECTION = "uniqueness_index"
        private const val DEVICE_REGISTRY_COLLECTION = "device_registry"
        private const val WELCOME_PRIZE_POOL_COLLECTION = "welcome_prize_pool"
        private const val WELCOME_PRIZE_DELIVERIES_COLLECTION = "welcome_prize_deliveries"
        private const val CHATS_COLLECTION = "chats"
    }
}
