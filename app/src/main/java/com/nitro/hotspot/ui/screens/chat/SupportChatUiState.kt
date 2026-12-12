package com.nitro.hotspot.ui.screens.chat

import com.nitro.hotspot.data.model.ChatMessage

data class SupportChatUiState(
    val siteName: String = "NiTRO",
    val isOnline: Boolean = true,
    val messages: List<ChatMessage> = emptyList(),
    val messageInput: String = "",
    val isSending: Boolean = false,
    val errorMessage: String? = null
)
