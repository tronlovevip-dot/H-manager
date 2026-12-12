package com.nitro.hotspot.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey
import com.nitro.hotspot.data.model.VaultVoucher
import com.nitro.hotspot.data.model.VaultVoucherSource
import com.nitro.hotspot.data.model.VaultVoucherStatus

@Entity(tableName = "voucher_vault")
data class VoucherVaultEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "voucher_code")
    val voucherCode: String,
    @ColumnInfo(name = "source")
    val source: String,
    @ColumnInfo(name = "status")
    val status: String,
    @ColumnInfo(name = "is_gift")
    val isGift: Boolean = false,
    @ColumnInfo(name = "speed_profile")
    val speedProfile: String,
    @ColumnInfo(name = "remain_bytes")
    val remainBytes: Long,
    @ColumnInfo(name = "time_left")
    val timeLeft: String,
    @ColumnInfo(name = "notes")
    val notes: String,
    @ColumnInfo(name = "saved_at_millis")
    val savedAtMillis: Long,
    @ColumnInfo(name = "updated_at_millis")
    val updatedAtMillis: Long
) {
    fun toDomain(): VaultVoucher {
        return VaultVoucher(
            id = id,
            voucherCode = voucherCode,
            source = runCatching { VaultVoucherSource.valueOf(source) }
                .getOrDefault(VaultVoucherSource.MANUAL),
            status = runCatching { VaultVoucherStatus.valueOf(status) }
                .getOrDefault(VaultVoucherStatus.SAVED),
            isGift = isGift,
            speedProfile = speedProfile,
            remainBytes = remainBytes,
            timeLeft = timeLeft,
            notes = notes,
            savedAtMillis = savedAtMillis,
            updatedAtMillis = updatedAtMillis
        )
    }

    companion object {
        fun fromDomain(item: VaultVoucher): VoucherVaultEntity {
            return VoucherVaultEntity(
                id = item.id,
                voucherCode = item.voucherCode,
                source = item.source.name,
                status = item.status.name,
                isGift = item.isGift || item.isGiftWin,
                speedProfile = item.speedProfile,
                remainBytes = item.remainBytes,
                timeLeft = item.timeLeft,
                notes = item.notes,
                savedAtMillis = item.savedAtMillis,
                updatedAtMillis = item.updatedAtMillis
            )
        }
    }
}
