package com.nitro.hotspot.data.model

const val MT_SUPER_ADMIN_EMAIL = "strangerperson621@gmail.com"
const val MT_SUPER_ADMIN_DISPLAY_NAME = "MT"

fun isMtSuperAdminEmail(email: String?): Boolean {
    return email?.trim()?.lowercase() == MT_SUPER_ADMIN_EMAIL
}

enum class AuthSessionState {
    LOADING,
    UNAUTHENTICATED,
    UNVERIFIED,
    VERIFIED
}

enum class AuthErrorField {
    FULL_NAME,
    EMAIL,
    PHONE,
    PASSWORD,
    GENERAL
}

sealed class AuthActionResult {
    data class Success(val message: String? = null) : AuthActionResult()
    data class Failure(
        val message: String,
        val field: AuthErrorField = AuthErrorField.GENERAL
    ) : AuthActionResult()
}

enum class AuthMode {
    LOGIN,
    REGISTER,
    FORGOT_PASSWORD
}

data class UserProfile(
    val uid: String = "",
    val fullName: String = "",
    val email: String = "",
    val phone: String = "",
    val avatarData: String = "",
    val role: String = "user",
    val isDeleted: Boolean = false,
    val remainingGameAttempts: Int? = null,
    val createdAtMillis: Long = 0L,
    val updatedAtMillis: Long = 0L,
    val emailVerified: Boolean = false,
    val deviceHash: String = ""
) {
    val isAdminRole: Boolean
        get() = role == "admin" && isMtSuperAdminEmail(email)
}

data class AdminChatThread(
    val uid: String = "",
    val userName: String = "",
    val userPhone: String = "",
    val lastMessage: String = "",
    val updatedAtMillis: Long = 0L,
    val unreadByAdmin: Long = 0L
)

data class AdminGameWinnerRecord(
    val id: String = "",
    val uid: String = "",
    val userName: String = "",
    val userPhone: String = "",
    val sourceVoucher: String = "",
    val sourceProfile: String = "",
    val freeVoucher: String = "",
    val prizeProfile: String = "",
    val gameType: String = "WHEEL",
    val wonAtMillis: Long = 0L,
    val deliveryStatus: String = "ASSIGNED"
)
