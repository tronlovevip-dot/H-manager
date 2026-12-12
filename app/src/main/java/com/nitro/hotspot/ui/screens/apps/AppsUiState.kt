package com.nitro.hotspot.ui.screens.apps

import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.repository.DefaultHotspotConfig

data class AppsUiState(
    val config: HotspotConfig = DefaultHotspotConfig.config,
    val downloadingAppId: String? = null
)
