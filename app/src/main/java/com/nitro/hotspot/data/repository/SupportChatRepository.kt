package com.nitro.hotspot.data.repository

import android.content.Context
import com.google.firebase.auth.FirebaseAuth
import com.nitro.hotspot.data.local.LocalSupportMessageEntity
import com.nitro.hotspot.data.local.LocalSupportThreadEntity
import com.nitro.hotspot.data.local.NitroLocalSyncDao
import com.nitro.hotspot.data.model.ChatMessage
import com.nitro.hotspot.data.model.SyncRelayEventType
import com.nitro.hotspot.data.model.SyncRelayLifecycleStatus
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Support Chat backed by Room Local DB and HybridSync temporary relay (`/sync_relay`).
 * Zero permanent writes to `/chats/{uid}/messages`.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class SupportChatRepository(
    context: Context,
    private val syncDao: NitroLocalSyncDao,
    private val authRepository: AuthRepository,
    private val hybridSyncRepository: HybridSyncRepository
) {
    @Suppress("unused")
    private val appContext = context.applicationContext
    private val firebaseAuth: FirebaseAuth by lazy { FirebaseAuth.getInstance() }

    private fun currentUidFlow(): Flow<String?> = callbackFlow {
        val listener = FirebaseAuth.AuthStateListener { auth ->
            val u = auth.currentUser
            trySend(if (u != null && u.isEmailVerified) u.uid else null)
        }
        firebaseAuth.addAuthStateListener(listener)
        val initial = firebaseAuth.currentUser
        trySend(if (initial != null && initial.isEmailVerified) initial.uid else null)
        awaitClose { firebaseAuth.removeAuthStateListener(listener) }
    }

    fun observeMessages(): Flow<List<ChatMessage>> {
        return currentUidFlow().flatMapLatest { uid ->
            if (uid == null) {
                flowOf(emptyList())
            } else {
                syncDao.observeSupportMessagesForThread(uid).map { list ->
                    list.map {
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
        }
    }

    suspend fun sendMessage(rawText: String): Result<Unit> = withContext(Dispatchers.IO) {
        val cleanText = rawText.trim().take(2000)
        if (cleanText.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("لا يمكن إرسال رسالة فارغة"))
        }

        val user = firebaseAuth.currentUser ?: return@withContext Result.failure(
            IllegalStateException("يجب تسجيل الدخول أولاً لإرسال رسالة")
        )
        if (!user.isEmailVerified) {
            return@withContext Result.failure(
                IllegalStateException("يرجى تفعيل البريد الإلكتروني أولاً")
            )
        }

        val profile = authRepository.currentUserProfile.value
        val resolvedName = (profile?.fullName?.ifBlank { null }
            ?: user.displayName?.ifBlank { null }
            ?: "مشترك نيترو").take(120)
        val resolvedPhone = profile?.phone.orEmpty().take(20)
        val now = System.currentTimeMillis()
        val msgId = "msg_${now}_${UUID.randomUUID().toString().take(8)}"

        syncDao.upsertSupportMessage(
            LocalSupportMessageEntity(
                id = msgId,
                threadUid = user.uid,
                senderId = user.uid,
                isAdmin = false,
                text = cleanText,
                timestampMillis = now,
                deliveryStatus = "SENT",
                syncStatus = SyncRelayLifecycleStatus.LOCAL_SAVED.name
            )
        )

        val existingThread = syncDao.getSupportThread(user.uid)
        syncDao.upsertSupportThread(
            LocalSupportThreadEntity(
                uid = user.uid,
                userName = resolvedName,
                userPhone = resolvedPhone,
                lastMessage = cleanText,
                lastMessageAtMillis = now,
                unreadByAdmin = (existingThread?.unreadByAdmin ?: 0) + 1
            )
        )

        val payload = JSONObject().apply {
            put("threadUid", user.uid)
            put("userName", resolvedName)
            put("userPhone", resolvedPhone)
            put("message", JSONObject().apply {
                put("id", msgId)
                put("senderId", user.uid)
                put("isAdmin", false)
                put("text", cleanText)
                put("timestampMillis", now)
            })
        }
        hybridSyncRepository.enqueueSyncEvent(
            eventType = SyncRelayEventType.SUPPORT_MESSAGE,
            entityId = msgId,
            recipientUid = HybridSyncRepository.MT_ADMIN_RECIPIENT,
            payload = payload
        )

        Result.success(Unit)
    }
}
