package com.nitro.hotspot.utils

data class AuthFieldValidation(
    val valid: Boolean,
    val normalized: String = "",
    val error: String? = null
)

object AuthValidator {

    private val yemenMobileRegex = Regex("^77\\d{7}$")
    private val emailRegex = Regex("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")

    /**
     * Converts Arabic-Indic / Persian numerals to ASCII digits and strips whitespace/formatting.
     */
    fun toAsciiDigits(raw: String): String {
        val out = StringBuilder(raw.length)
        for (ch in raw) {
            when (ch) {
                in '٠'..'٩' -> out.append(('0'.code + (ch.code - '٠'.code)).toChar())
                in '۰'..'۹' -> out.append(('0'.code + (ch.code - '۰'.code)).toChar())
                else -> out.append(ch)
            }
        }
        return out.toString()
    }

    /**
     * Normalizes Yemen Mobile numbers such as +967771234567, 00967771234567, 967 77 123 4567
     * into canonical 9-digit format 77xxxxxxx.
     */
    fun normalizeYemenMobile(raw: String): String {
        val ascii = toAsciiDigits(raw).trim()
        val digitsOnly = ascii.filter { it.isDigit() }
        return when {
            digitsOnly.startsWith("00967") -> digitsOnly.removePrefix("00967")
            digitsOnly.startsWith("967") -> digitsOnly.removePrefix("967")
            else -> digitsOnly
        }
    }

    fun validateYemenMobile(raw: String): AuthFieldValidation {
        val normalized = normalizeYemenMobile(raw)
        if (normalized.isEmpty()) {
            return AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "يرجى إدخال رقم هاتف يمن موبايل"
            )
        }
        if (!normalized.startsWith("77")) {
            return AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "يُسمح فقط بأرقام يمن موبايل التي تبدأ بـ 77 (مثال: 771234567)"
            )
        }
        if (!yemenMobileRegex.matches(normalized)) {
            return AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "رقم يمن موبايل يجب أن يتكون من 9 أرقام بالضبط يبدأ بـ 77"
            )
        }
        return AuthFieldValidation(valid = true, normalized = normalized, error = null)
    }

    fun normalizeFullName(raw: String): String {
        return raw.trim().replace(Regex("\\s+"), " ")
    }

    fun validateFullName(raw: String): AuthFieldValidation {
        val normalized = normalizeFullName(raw)
        return when {
            normalized.isEmpty() -> AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "يرجى إدخال الاسم الكامل"
            )
            normalized.length < 2 -> AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "الاسم الكامل قصير جداً، أدخل حرفين على الأقل"
            )
            normalized.length > 120 -> AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "الاسم الكامل يجب ألا يتجاوز 120 حرفاً"
            )
            else -> AuthFieldValidation(valid = true, normalized = normalized, error = null)
        }
    }

    fun validateEmail(raw: String): AuthFieldValidation {
        val normalized = raw.trim().lowercase()
        return when {
            normalized.isEmpty() -> AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "يرجى إدخال البريد الإلكتروني"
            )
            normalized.length > 200 || !emailRegex.matches(normalized) -> AuthFieldValidation(
                valid = false,
                normalized = normalized,
                error = "صيغة البريد الإلكتروني غير صحيحة"
            )
            else -> AuthFieldValidation(valid = true, normalized = normalized, error = null)
        }
    }

    fun validatePassword(raw: String): AuthFieldValidation {
        return when {
            raw.isEmpty() -> AuthFieldValidation(
                valid = false,
                normalized = raw,
                error = "يرجى إدخال كلمة المرور"
            )
            raw.length < 6 -> AuthFieldValidation(
                valid = false,
                normalized = raw,
                error = "كلمة المرور يجب أن لا تقل عن 6 أحرف أو أرقام"
            )
            else -> AuthFieldValidation(valid = true, normalized = raw, error = null)
        }
    }
}
