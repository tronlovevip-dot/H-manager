package com.nitro.hotspot.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface DailyUsageDao {
    @Query("SELECT * FROM daily_usage WHERE date >= :fromDate ORDER BY date ASC")
    fun observeUsageSince(fromDate: String): Flow<List<DailyUsageEntity>>

    @Query("SELECT * FROM daily_usage ORDER BY date DESC")
    fun observeAllUsage(): Flow<List<DailyUsageEntity>>

    @Query("SELECT * FROM daily_usage ORDER BY date ASC")
    suspend fun getAllUsageOldestFirst(): List<DailyUsageEntity>

    @Query("SELECT COUNT(*) FROM daily_usage")
    suspend fun countUsage(): Int

    @Query("SELECT * FROM daily_usage WHERE date = :date LIMIT 1")
    suspend fun getByDate(date: String): DailyUsageEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: DailyUsageEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<DailyUsageEntity>)

    @Query("DELETE FROM daily_usage WHERE date IN (:dates)")
    suspend fun deleteByDates(dates: List<String>)

    @Query("DELETE FROM daily_usage")
    suspend fun clearAll()
}
