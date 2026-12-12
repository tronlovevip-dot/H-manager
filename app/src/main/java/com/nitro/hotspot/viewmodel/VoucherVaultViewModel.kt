package com.nitro.hotspot.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.data.repository.VoucherVaultRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.ui.screens.vault.VoucherVaultUiState
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.NormalizeInputOptions
import com.nitro.hotspot.utils.UsageAnalyticsMath
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class VoucherVaultViewModel(
    private val voucherVaultRepository: VoucherVaultRepository,
    private val mikrotikUsageRepository: MikrotikUsageRepository,
    private val hotspotRepository: HotspotRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        VoucherVaultUiState(siteName = hotspotRepository.config.value.siteName)
    )
    val uiState: StateFlow<VoucherVaultUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            voucherVaultRepository.vouchersFlow.collect { items ->
                _uiState.update { it.copy(vouchers = items) }
            }
        }
        viewModelScope.launch {
            mikrotikUsageRepository.liveRouterStatus.collect { live ->
                _uiState.update {
                    it.copy(activeConnectedVoucher = live?.username.orEmpty())
                }
            }
        }
    }

    fun onManualVoucherChange(raw: String) {
        val normalized = HotspotLogic.normalizeCardInput(
            raw,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        )
        _uiState.update { it.copy(manualVoucherInput = normalized, errorMessage = null) }
    }

    fun onManualNoteChange(raw: String) {
        _uiState.update { it.copy(manualNoteInput = raw.take(200)) }
    }

    fun saveConnectedVoucher() {
        val live = mikrotikUsageRepository.liveRouterStatus.value
        val code = live?.username?.trim().orEmpty()
        if (code.isEmpty()) {
            _uiState.update { it.copy(errorMessage = "لا يوجد كرت متصل حالياً لحفظه") }
            return
        }
        saveCode(
            code = code,
            source = if (UsageAnalyticsMath.isWinGiftVoucher(code)) {
                VaultVoucherSource.GIFT_WIN
            } else {
                VaultVoucherSource.CONNECTED
            },
            status = VaultVoucherStatus.ACTIVE,
            remainBytes = live?.remainBytes ?: 0L,
            timeLeft = UsageAnalyticsMath.formatCompactArabicDuration(live?.timeLeftSeconds ?: 0L),
            notes = "محفوظ من الجلسة النشطة"
        )
    }

    fun saveManualVoucher() {
        val code = _uiState.value.manualVoucherInput.trim()
        val note = _uiState.value.manualNoteInput.trim()
        val isWin = UsageAnalyticsMath.isWinGiftVoucher(code)
        saveCode(
            code = code,
            source = if (isWin) VaultVoucherSource.GIFT_WIN else VaultVoucherSource.MANUAL,
            status = VaultVoucherStatus.SAVED,
            remainBytes = 0L,
            timeLeft = "",
            notes = note,
            clearInputs = true
        )
    }

    fun cycleStatus(voucherId: String, currentStatus: VaultVoucherStatus) {
        val next = when (currentStatus) {
            VaultVoucherStatus.ACTIVE -> VaultVoucherStatus.SAVED
            VaultVoucherStatus.SAVED -> VaultVoucherStatus.EXHAUSTED
            VaultVoucherStatus.EXHAUSTED -> VaultVoucherStatus.ACTIVE
        }
        viewModelScope.launch {
            voucherVaultRepository.updateVoucherStatus(voucherId, next)
        }
    }

    fun deleteVoucher(voucherId: String) {
        viewModelScope.launch {
            voucherVaultRepository.deleteVoucher(voucherId)
            _uiState.update { it.copy(feedbackMessage = "تم حذف الكرت من الخزنة") }
        }
    }

    fun notifyCopied(code: String) {
        _uiState.update { it.copy(feedbackMessage = "تم نسخ رقم الكرت ($code) إلى الحافظة") }
    }

    fun dismissBanner() {
        _uiState.update { it.copy(feedbackMessage = null, errorMessage = null) }
    }

    private fun saveCode(
        code: String,
        source: VaultVoucherSource,
        status: VaultVoucherStatus,
        remainBytes: Long,
        timeLeft: String,
        notes: String,
        clearInputs: Boolean = false
    ) {
        if (code.length < 3) {
            _uiState.update { it.copy(errorMessage = "أدخل رقم كرت صالح لا يقل عن 3 خانات") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isSaving = true, errorMessage = null, feedbackMessage = null) }
            val result = voucherVaultRepository.saveVoucher(
                rawCode = code,
                source = source,
                status = status,
                remainBytes = remainBytes,
                timeLeft = timeLeft,
                notes = notes
            )
            if (result.isSuccess) {
                val saved = result.getOrNull()
                _uiState.update {
                    it.copy(
                        isSaving = false,
                        manualVoucherInput = if (clearInputs) "" else it.manualVoucherInput,
                        manualNoteInput = if (clearInputs) "" else it.manualNoteInput,
                        feedbackMessage = if (saved?.isGiftWin == true) {
                            "تم حفظ كرت الهدية (${saved.voucherCode}) بنجاح!"
                        } else {
                            "تم حفظ الكرت ($code) في الخزنة السحابية"
                        }
                    )
                }
            } else {
                _uiState.update {
                    it.copy(
                        isSaving = false,
                        errorMessage = result.exceptionOrNull()?.message ?: "تعذر حفظ الكرت"
                    )
                }
            }
        }
    }

    companion object {
        fun provideFactory(container: AppContainer): ViewModelProvider.Factory {
            return object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                    return VoucherVaultViewModel(
                        voucherVaultRepository = container.voucherVaultRepository,
                        mikrotikUsageRepository = container.mikrotikUsageRepository,
                        hotspotRepository = container.hotspotRepository
                    ) as T
                }
            }
        }
    }
}
