package com.nitro.hotspot.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface VoucherVaultDao {
    @Query("SELECT * FROM voucher_vault ORDER BY updated_at_millis DESC")
    fun observeAll(): Flow<List<VoucherVaultEntity>>

    @Query("SELECT * FROM voucher_vault WHERE id = :id LIMIT 1")
    suspend fun getById(id: String): VoucherVaultEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: VoucherVaultEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<VoucherVaultEntity>)

    @Query("DELETE FROM voucher_vault WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM voucher_vault")
    suspend fun clearAll()
}
