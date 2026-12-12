package com.nitro.hotspot.data.model

data class ChatMessage(
    val id: String,
    val senderId: String,
    val isAdmin: Boolean,
    val text: String,
    val timestampMillis: Long
)

data class SupportChatThreadSummary(
    val uid: String = "",
    val userName: String = "",
    val userPhone: String = "",
    val lastMessage: String = "",
    val unreadByAdmin: Int = 0,
    val updatedAtMillis: Long = 0L
)
