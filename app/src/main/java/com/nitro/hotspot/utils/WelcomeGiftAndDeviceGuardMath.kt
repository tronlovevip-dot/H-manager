package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.PrizeVoucherRecord

enum class PrizePoolCategory(val raw: String, val labelAr: String) {
    GAME_PRIZE("GAME_PRIZE", "جوائز اللعبة"),
    NEW_USER_WELCOME("NEW_USER_WELCOME", "جوائز المستخدمين الجدد")
}

data class DeviceRegistrySnapshot(
    val deviceHash: String,
    val activeUid: String? = null,
    val status: String = "ACTIVE", // ACTIVE | RELEASED
    val welcomeGiftClaimed: Boolean = false,
    val lastDeletedUid: String? = null
)

data class DeviceRegistrationGateResult(
    val allowed: Boolean,
    val isMultiAccount: Boolean,
    val reasonAr: String
)

data class PrizePoolCounts(
    val total: Int,
    val gameTotal: Int,
    val gameAvailable: Int,
    val welcomeTotal: Int,
    val welcomeAvailable: Int
)

object WelcomeGiftAndDeviceGuardMath {

    const val CATEGORY_GAME_PRIZE = "GAME_PRIZE"
    const val CATEGORY_NEW_USER_WELCOME = "NEW_USER_WELCOME"

    fun normalizePrizeCategory(raw: String?): String {
        return if (raw?.trim() == CATEGORY_NEW_USER_WELCOME) {
            CATEGORY_NEW_USER_WELCOME
        } else {
            CATEGORY_GAME_PRIZE
        }
    }

    fun prizeCategoryArabicLabel(raw: String?): String {
        return if (normalizePrizeCategory(raw) == CATEGORY_NEW_USER_WELCOME) {
            PrizePoolCategory.NEW_USER_WELCOME.labelAr
        } else {
            PrizePoolCategory.GAME_PRIZE.labelAr
        }
    }

    fun defaultProfileForCategory(raw: String?): String {
        return if (normalizePrizeCategory(raw) == CATEGORY_NEW_USER_WELCOME) {
            "هدية ترحيب مستخدم جديد · نيترو"
        } else {
            "نيترو هدية 1 جيجا · 4M"
        }
    }

    fun countByCategory(prizes: List<PrizeVoucherRecord>): PrizePoolCounts {
        var gameTotal = 0
        var gameAvailable = 0
        var welcomeTotal = 0
        var welcomeAvailable = 0
        for (p in prizes) {
            val isWelcome = normalizePrizeCategory(p.prizeCategory) == CATEGORY_NEW_USER_WELCOME
            if (isWelcome) {
                welcomeTotal += 1
                if (p.status == "AVAILABLE") welcomeAvailable += 1
            } else {
                gameTotal += 1
                if (p.status == "AVAILABLE") gameAvailable += 1
            }
        }
        return PrizePoolCounts(
            total = prizes.size,
            gameTotal = gameTotal,
            gameAvailable = gameAvailable,
            welcomeTotal = welcomeTotal,
            welcomeAvailable = welcomeAvailable
        )
    }

    /**
     * Evaluates whether a device fingerprint may register a new account.
     * - Unknown device (null) -> allowed, not multi-account.
     * - Permanently deleted customer (status == "RELEASED" or blank activeUid) ->
     *   explicitly ALLOWED and NOT flagged as multi-account.
     * - Active account bound to a different UID -> BLOCKED and flagged as multi-account.
     */
    fun evaluateDeviceRegistrationGate(
        registry: DeviceRegistrySnapshot?,
        incomingUid: String? = null
    ): DeviceRegistrationGateResult {
        if (registry == null) {
            return DeviceRegistrationGateResult(
                allowed = true,
                isMultiAccount = false,
                reasonAr = "جهاز جديد — مسموح بإنشاء الحساب."
            )
        }
        val activeUid = registry.activeUid?.trim().orEmpty()
        if (registry.status == "RELEASED" || activeUid.isEmpty()) {
            return DeviceRegistrationGateResult(
                allowed = true,
                isMultiAccount = false,
                reasonAr = "تم تحرير معرف الجهاز مسبقاً بعد حذف الحساب — مسموح بإعادة التسجيل دون قيود."
            )
        }
        if (!incomingUid.isNullOrBlank() && activeUid == incomingUid.trim()) {
            return DeviceRegistrationGateResult(
                allowed = true,
                isMultiAccount = false,
                reasonAr = "الجهاز مرتبط بالفعل بهذا الحساب."
            )
        }
        return DeviceRegistrationGateResult(
            allowed = false,
            isMultiAccount = true,
            reasonAr = "عذراً، هذا الجهاز مرتبط مسبقاً بحساب مشترك نشط. لا يُسمح بإنشاء حسابات متعددة من نفس الجهاز."
        )
    }

    fun buildReleasedDeviceRegistryMap(
        deviceHash: String,
        deletedUid: String,
        existingWelcomeGiftClaimed: Boolean = true
    ): Map<String, Any> {
        return hashMapOf(
            "device_hash" to deviceHash.trim().lowercase(),
            "active_uid" to "",
            "status" to "RELEASED",
            "welcome_gift_claimed" to existingWelcomeGiftClaimed,
            "last_deleted_uid" to deletedUid.trim()
        )
    }

    fun buildWelcomeSupportMessageText(
        userName: String,
        prizeCode: String?,
        prizeProfile: String?,
        alreadyClaimedOnDevice: Boolean = false
    ): String {
        val cleanName = userName.trim().ifBlank { "عميلنا العزيز" }
        val cleanCode = prizeCode?.trim().orEmpty()
        val cleanProfile = prizeProfile?.trim().orEmpty().ifBlank { "هدية ترحيب مستخدم جديد · نيترو" }

        if (cleanCode.isNotEmpty()) {
            return "أهلاً بك يا $cleanName في شبكة نيترو!\n" +
                "تم تفعيل هديتك الترحيبية التلقائية للمستخدمين الجدد:\n" +
                "كود الجائزة: $cleanCode\n" +
                "الفئة: $cleanProfile\n" +
                "يمكنك نسخ الكود واستخدامه مباشرة للدخول إلى الشبكة. نتمنى لك تجربة رائعة."
        }
        if (alreadyClaimedOnDevice) {
            return "أهلاً بعودتك يا $cleanName إلى شبكة نيترو!\n" +
                "تم إنشاء حسابك بنجاح، ويسعدنا خدمتك دائماً عبر رسائل الدعم."
        }
        return "أهلاً بك يا $cleanName في شبكة نيترو!\n" +
            "تم تسجيل حسابك بنجاح. مخزون أكواد هدايا المستخدمين الجدد قيد التحديث حالياً، وسيتابع فريق الدعم تزويدك بهديتك قريباً."
    }
}
