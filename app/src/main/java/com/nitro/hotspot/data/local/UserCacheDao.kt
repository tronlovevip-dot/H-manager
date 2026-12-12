package com.nitro.hotspot.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface UserCacheDao {
    @Query("SELECT * FROM user_cache WHERE uid = :uid LIMIT 1")
    fun observeUser(uid: String): Flow<UserCacheEntity?>

    @Query("SELECT * FROM user_cache WHERE uid = :uid LIMIT 1")
    suspend fun getUser(uid: String): UserCacheEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertUser(entity: UserCacheEntity)

    @Query("DELETE FROM user_cache WHERE uid = :uid")
    suspend fun deleteUser(uid: String)

    @Query("DELETE FROM user_cache")
    suspend fun clearAll()
}
