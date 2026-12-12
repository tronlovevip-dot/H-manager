package com.nitro.hotspot.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.apps.AppsUiState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class AppsViewModel(
    private val hotspotRepository: HotspotRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        AppsUiState(config = hotspotRepository.config.value)
    )
    val uiState: StateFlow<AppsUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            hotspotRepository.config.collect { cfg ->
                _uiState.update { it.copy(config = cfg) }
            }
        }
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return AppsViewModel(container.hotspotRepository) as T
                }
            }
        }
    }
}
