package com.nitro.hotspot.data.local

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey
import com.nitro.hotspot.data.model.UserProfile

@Entity(tableName = "user_cache")
data class UserCacheEntity(
    @PrimaryKey
    @ColumnInfo(name = "uid")
    val uid: String,
    @ColumnInfo(name = "full_name")
    val fullName: String,
    @ColumnInfo(name = "email")
    val email: String,
    @ColumnInfo(name = "phone")
    val phone: String,
    @ColumnInfo(name = "avatar_data")
    val avatarData: String = "",
    @ColumnInfo(name = "role")
    val role: String,
    @ColumnInfo(name = "is_deleted")
    val isDeleted: Boolean,
    @ColumnInfo(name = "remaining_attempts")
    val remainingAttempts: Int = 3,
    @ColumnInfo(name = "email_verified")
    val emailVerified: Boolean,
    @ColumnInfo(name = "created_at_millis")
    val createdAtMillis: Long,
    @ColumnInfo(name = "updated_at_millis")
    val updatedAtMillis: Long
) {
    fun toDomain(): UserProfile {
        return UserProfile(
            uid = uid,
            fullName = fullName,
            email = email,
            phone = phone,
            avatarData = avatarData,
            role = role,
            isDeleted = isDeleted,
            remainingGameAttempts = remainingAttempts,
            createdAtMillis = createdAtMillis,
            updatedAtMillis = updatedAtMillis,
            emailVerified = emailVerified
        )
    }

    companion object {
        fun fromDomain(profile: UserProfile, emailVerified: Boolean): UserCacheEntity {
            return UserCacheEntity(
                uid = profile.uid,
                fullName = profile.fullName,
                email = profile.email,
                phone = profile.phone,
                avatarData = profile.avatarData,
                role = profile.role,
                isDeleted = profile.isDeleted,
                remainingAttempts = profile.remainingGameAttempts ?: 3,
                emailVerified = emailVerified,
                createdAtMillis = profile.createdAtMillis,
                updatedAtMillis = profile.updatedAtMillis
            )
        }
    }
}
