package com.nitro.hotspot.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey
import com.nitro.hotspot.data.model.DailyUsagePoint

@Entity(tableName = "daily_usage")
data class DailyUsageEntity(
    @PrimaryKey
    @ColumnInfo(name = "date")
    val date: String,
    @ColumnInfo(name = "voucher_code")
    val voucherCode: String,
    @ColumnInfo(name = "bytes_used")
    val bytesUsed: Long,
    @ColumnInfo(name = "seconds_used")
    val secondsUsed: Long,
    @ColumnInfo(name = "download_bytes")
    val downloadBytes: Long = bytesUsed,
    @ColumnInfo(name = "upload_bytes")
    val uploadBytes: Long = 0L,
    @ColumnInfo(name = "remain_bytes")
    val remainBytes: Long = 0L,
    @ColumnInfo(name = "time_left_seconds")
    val timeLeftSeconds: Long = 0L,
    @ColumnInfo(name = "mac")
    val mac: String = "",
    @ColumnInfo(name = "updated_at_millis")
    val updatedAtMillis: Long = System.currentTimeMillis()
) {
    fun toDomain(): DailyUsagePoint {
        return DailyUsagePoint(
            date = date,
            voucherCode = voucherCode,
            bytesUsed = bytesUsed,
            secondsUsed = secondsUsed,
            remainBytes = remainBytes,
            timeLeftSeconds = timeLeftSeconds,
            downloadBytes = downloadBytes,
            uploadBytes = uploadBytes
        )
    }
}
