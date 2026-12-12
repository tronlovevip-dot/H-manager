package com.nitro.hotspot.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.NetworkMonitorRepository
import com.nitro.hotspot.data.repository.SupportChatRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.chat.SupportChatUiState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class SupportChatViewModel(
    private val supportChatRepository: SupportChatRepository,
    private val hotspotRepository: HotspotRepository,
    private val networkMonitorRepository: NetworkMonitorRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        SupportChatUiState(
            siteName = hotspotRepository.config.value.siteName,
            isOnline = networkMonitorRepository.isCurrentlyConnected()
        )
    )
    val uiState: StateFlow<SupportChatUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            supportChatRepository.observeMessages().collect { list ->
                _uiState.update { it.copy(messages = list) }
            }
        }
        viewModelScope.launch {
            networkMonitorRepository.isOnlineFlow.collect { online ->
                _uiState.update { it.copy(isOnline = online) }
            }
        }
    }

    fun onMessageInputChange(raw: String) {
        _uiState.update { it.copy(messageInput = raw.take(2000), errorMessage = null) }
    }

    fun sendMessage(overrideText: String? = null) {
        val snapshot = _uiState.value
        if (snapshot.isSending) return
        val textToSend = (overrideText ?: snapshot.messageInput).trim()
        if (textToSend.isEmpty()) return

        viewModelScope.launch {
            _uiState.update { it.copy(isSending = true, errorMessage = null) }
            val result = supportChatRepository.sendMessage(textToSend)
            if (result.isSuccess) {
                _uiState.update {
                    it.copy(
                        isSending = false,
                        messageInput = if (overrideText == null) "" else it.messageInput
                    )
                }
            } else {
                _uiState.update {
                    it.copy(
                        isSending = false,
                        errorMessage = result.exceptionOrNull()?.message ?: "تعذر إرسال الرسالة"
                    )
                }
            }
        }
    }

    fun dismissError() {
        _uiState.update { it.copy(errorMessage = null) }
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return SupportChatViewModel(
                        supportChatRepository = container.supportChatRepository,
                        hotspotRepository = container.hotspotRepository,
                        networkMonitorRepository = container.networkMonitorRepository
                    ) as T
                }
            }
        }
    }
}
