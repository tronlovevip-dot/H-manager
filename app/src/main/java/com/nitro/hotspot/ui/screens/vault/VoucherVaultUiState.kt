package com.nitro.hotspot.ui.screens.vault

import com.nitro.hotspot.data.model.VaultVoucher

data class VoucherVaultUiState(
    val siteName: String = "NiTRO",
    val vouchers: List<VaultVoucher> = emptyList(),
    val activeConnectedVoucher: String = "",
    val manualVoucherInput: String = "",
    val manualNoteInput: String = "",
    val isSaving: Boolean = false,
    val feedbackMessage: String? = null,
    val errorMessage: String? = null
)
