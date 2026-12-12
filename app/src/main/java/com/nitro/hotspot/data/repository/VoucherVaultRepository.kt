package com.nitro.hotspot.data.repository

import android.content.Context
import android.content.SharedPreferences
import com.nitro.hotspot.data.local.VoucherVaultDao
import com.nitro.hotspot.data.local.VoucherVaultEntity
import com.nitro.hotspot.data.model.VaultVoucher
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.NormalizeInputOptions
import com.nitro.hotspot.utils.UsageAnalyticsMath
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext

/**
 * Local-first Voucher Vault backed strictly by Room SQLite.
 * Zero permanent Firestore reads/writes for customer voucher records.
 */
class VoucherVaultRepository(
    context: Context,
    private val voucherVaultDao: VoucherVaultDao
) {
    private val appContext = context.applicationContext
    private val autoSavedWinPrefs: SharedPreferences =
        appContext.getSharedPreferences("nitro_win_vault_prefs", Context.MODE_PRIVATE)

    val vouchersFlow: Flow<List<VaultVoucher>> =
        voucherVaultDao.observeAll().map { entities -> entities.map { it.toDomain() } }

    suspend fun saveVoucher(
        rawCode: String,
        source: VaultVoucherSource = VaultVoucherSource.CONNECTED,
        status: VaultVoucherStatus = VaultVoucherStatus.SAVED,
        isGift: Boolean = false,
        speedProfile: String = "",
        remainBytes: Long = 0L,
        timeLeft: String = "",
        notes: String = ""
    ): Result<VaultVoucher> = withContext(Dispatchers.IO) {
        val normalizedCode = HotspotLogic.normalizeCardInput(
            rawCode,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim()

        if (normalizedCode.length < 3) {
            return@withContext Result.failure(
                IllegalArgumentException("رقم الكرت يجب أن لا يقل عن 3 أحرف أو أرقام")
            )
        }

        val resolvedGift = isGift ||
            source == VaultVoucherSource.GIFT_WIN ||
            UsageAnalyticsMath.isWinGiftVoucher(normalizedCode)

        val resolvedSource = if (resolvedGift && source == VaultVoucherSource.MANUAL) {
            VaultVoucherSource.GIFT_WIN
        } else if (UsageAnalyticsMath.isWinGiftVoucher(normalizedCode)) {
            VaultVoucherSource.GIFT_WIN
        } else {
            source
        }

        val resolvedNotes = if (resolvedGift && notes.isBlank()) {
            "كرت هدية WIN محفوظ محلياً"
        } else {
            notes.take(200)
        }

        val docId = UsageAnalyticsMath.sanitizeVoucherDocId(normalizedCode)
        val nowMillis = System.currentTimeMillis()
        val existingLocal = voucherVaultDao.getById(docId)

        val domainVoucher = VaultVoucher(
            id = docId,
            voucherCode = normalizedCode,
            source = resolvedSource,
            status = status,
            isGift = resolvedGift,
            speedProfile = speedProfile.take(64),
            remainBytes = remainBytes.coerceAtLeast(0L),
            timeLeft = timeLeft.take(64),
            notes = resolvedNotes,
            savedAtMillis = existingLocal?.savedAtMillis ?: nowMillis,
            updatedAtMillis = nowMillis
        )

        voucherVaultDao.upsert(VoucherVaultEntity.fromDomain(domainVoucher))
        Result.success(domainVoucher)
    }

    suspend fun autoSaveIfWinVoucher(
        rawText: String,
        speedProfile: String = "",
        remainBytes: Long = 0L,
        timeLeft: String = ""
    ): List<VaultVoucher> {
        val winCodes = UsageAnalyticsMath.extractWinVoucherCodes(rawText)
        if (winCodes.isEmpty()) return emptyList()

        val saved = mutableListOf<VaultVoucher>()
        for (winCode in winCodes) {
            val key = "win_$winCode"
            if (!autoSavedWinPrefs.getBoolean(key, false)) {
                val res = saveVoucher(
                    rawCode = winCode,
                    source = VaultVoucherSource.GIFT_WIN,
                    status = VaultVoucherStatus.ACTIVE,
                    isGift = true,
                    speedProfile = speedProfile,
                    remainBytes = remainBytes,
                    timeLeft = timeLeft,
                    notes = "تم حفظ كرت الهدية WIN تلقائياً"
                )
                res.getOrNull()?.let {
                    saved.add(it)
                    autoSavedWinPrefs.edit().putBoolean(key, true).apply()
                }
            }
        }
        return saved
    }

    suspend fun updateVoucherStatus(
        voucherId: String,
        newStatus: VaultVoucherStatus
    ) = withContext(Dispatchers.IO) {
        val local = voucherVaultDao.getById(voucherId) ?: return@withContext
        val updated = local.copy(
            status = newStatus.name,
            updatedAtMillis = System.currentTimeMillis()
        )
        voucherVaultDao.upsert(updated)
    }

    suspend fun deleteVoucher(voucherId: String) = withContext(Dispatchers.IO) {
        voucherVaultDao.deleteById(voucherId)
    }
}
