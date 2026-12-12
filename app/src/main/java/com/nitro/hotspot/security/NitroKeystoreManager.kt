package com.nitro.hotspot.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.charset.StandardCharsets
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

/**
 * Hardware-backed AndroidKeyStore cryptography & device trust binding for NITRO Hotspot Studio:
 * 1) ECDSA P-256 device identity binding for Super Admin (MT) verification.
 * 2) AES-GCM-256 local encryption for prize voucher codes stored in Room.
 * 3) PBKDF2WithHmacSHA256 + AES/GCM/NoPadding (.nitrobak) encrypted backup/restore.
 */
object NitroKeystoreManager {

    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val ADMIN_EC_ALIAS = "nitro_mt_admin_ec_v1"
    private const val PRIZE_AES_ALIAS = "nitro_mt_prize_aes_v1"
    private const val PREFS_NAME = "nitro_secure_trust_prefs"
    private const val KEY_DEVICE_ID = "device_id"
    private const val KEY_BOUND_MT_UID = "bound_mt_uid"
    private const val KEY_BOUND_MT_EMAIL = "bound_mt_email"
    private const val KEY_BOUND_MT_FINGERPRINT = "bound_mt_pubkey_sha256"

    private const val PBKDF2_ITERATIONS = 120_000
    private const val PBKDF2_KEY_BITS = 256
    private const val BACKUP_VERSION = 1

    fun getOrCreateDeviceId(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getString(KEY_DEVICE_ID, null)
        if (!existing.isNullOrBlank()) return existing
        val generated = "android_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        prefs.edit().putString(KEY_DEVICE_ID, generated).apply()
        return generated
    }

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(input.trim().uppercase().toByteArray(StandardCharsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    /**
     * Ensures the AndroidKeyStore ECDSA P-256 keypair exists and binds this device
     * to the verified Super Admin UID + email (`strangerperson621@gmail.com`).
     */
    fun bindAndVerifyAdminDevice(
        context: Context,
        uid: String,
        verifiedEmail: String
    ): Boolean {
        val cleanEmail = verifiedEmail.trim().lowercase()
        if (uid.isBlank() || cleanEmail != "strangerperson621@gmail.com") return false

        return try {
            val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            if (!ks.containsAlias(ADMIN_EC_ALIAS)) {
                val kpg = KeyPairGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_EC,
                    ANDROID_KEYSTORE
                )
                kpg.initialize(
                    KeyGenParameterSpec.Builder(
                        ADMIN_EC_ALIAS,
                        KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY
                    )
                        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                        .setDigests(KeyProperties.DIGEST_SHA256)
                        .build()
                )
                kpg.generateKeyPair()
            }

            val privateKey = ks.getKey(ADMIN_EC_ALIAS, null) as? java.security.PrivateKey
                ?: return false
            val cert = ks.getCertificate(ADMIN_EC_ALIAS) ?: return false
            val pubKeyFingerprint = sha256Hex(
                Base64.encodeToString(cert.publicKey.encoded, Base64.NO_WRAP)
            )

            // Sign and verify live challenge using AndroidKeyStore keypair
            val challenge = "NITRO_MT_TRUST|$uid|$cleanEmail|${getOrCreateDeviceId(context)}"
                .toByteArray(StandardCharsets.UTF_8)
            val sig = Signature.getInstance("SHA256withECDSA").apply {
                initSign(privateKey)
                update(challenge)
            }.sign()

            val verified = Signature.getInstance("SHA256withECDSA").apply {
                initVerify(cert.publicKey)
                update(challenge)
            }.verify(sig)

            if (!verified) return false

            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val prevUid = prefs.getString(KEY_BOUND_MT_UID, null)
            val prevFp = prefs.getString(KEY_BOUND_MT_FINGERPRINT, null)
            if (prevUid != null && prevUid != uid) {
                // Re-bind cleanly only after Firebase verified email + cloud claim/doc check passed
                prefs.edit()
                    .putString(KEY_BOUND_MT_UID, uid)
                    .putString(KEY_BOUND_MT_EMAIL, cleanEmail)
                    .putString(KEY_BOUND_MT_FINGERPRINT, pubKeyFingerprint)
                    .apply()
            } else if (prevUid == null || prevFp != pubKeyFingerprint) {
                prefs.edit()
                    .putString(KEY_BOUND_MT_UID, uid)
                    .putString(KEY_BOUND_MT_EMAIL, cleanEmail)
                    .putString(KEY_BOUND_MT_FINGERPRINT, pubKeyFingerprint)
                    .apply()
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    fun getAdminDeviceBindingSummary(context: Context): Pair<Boolean, String> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val fp = prefs.getString(KEY_BOUND_MT_FINGERPRINT, null).orEmpty()
        val hasKey = try {
            val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            ks.containsAlias(ADMIN_EC_ALIAS)
        } catch (_: Exception) {
            false
        }
        return (hasKey && fp.isNotBlank()) to fp.take(16)
    }

    fun clearAdminBinding(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(KEY_BOUND_MT_UID)
            .remove(KEY_BOUND_MT_EMAIL)
            .apply()
    }

    private fun getOrCreatePrizeAesKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(PRIZE_AES_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        kg.init(
            KeyGenParameterSpec.Builder(
                PRIZE_AES_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return kg.generateKey()
    }

    fun encryptPrizeCode(plainCode: String): String {
        val clean = plainCode.trim()
        if (clean.isEmpty()) return ""
        val key = getOrCreatePrizeAesKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(clean.toByteArray(StandardCharsets.UTF_8))
        val combined = ByteArray(1 + iv.size + ciphertext.size)
        combined[0] = iv.size.toByte()
        System.arraycopy(iv, 0, combined, 1, iv.size)
        System.arraycopy(ciphertext, 0, combined, 1 + iv.size, ciphertext.size)
        return "ks1:" + Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    fun decryptPrizeCode(encoded: String): String {
        if (encoded.isBlank()) return ""
        if (!encoded.startsWith("ks1:")) return encoded
        val combined = Base64.decode(encoded.removePrefix("ks1:"), Base64.NO_WRAP)
        val ivLen = combined[0].toInt() and 0xFF
        val iv = combined.copyOfRange(1, 1 + ivLen)
        val ciphertext = combined.copyOfRange(1 + ivLen, combined.size)
        val key = getOrCreatePrizeAesKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        val plain = cipher.doFinal(ciphertext)
        return String(plain, StandardCharsets.UTF_8)
    }

    fun encryptNitroBackup(plainJson: String, password: String): String {
        require(password.length >= 6) { "كلمة مرور النسخة الاحتياطية يجب أن تكون 6 أحرف على الأقل." }
        val rng = SecureRandom()
        val salt = ByteArray(16).also { rng.nextBytes(it) }
        val iv = ByteArray(12).also { rng.nextBytes(it) }
        val key = derivePbkdf2AesKey(password, salt)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        val ciphertext = cipher.doFinal(plainJson.toByteArray(StandardCharsets.UTF_8))

        return JSONObject().apply {
            put("format", "NITROBAK")
            put("version", BACKUP_VERSION)
            put("kdf", "PBKDF2WithHmacSHA256")
            put("iterations", PBKDF2_ITERATIONS)
            put("cipher", "AES-256-GCM")
            put("saltB64", Base64.encodeToString(salt, Base64.NO_WRAP))
            put("ivB64", Base64.encodeToString(iv, Base64.NO_WRAP))
            put("ciphertextB64", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
            put("createdAtMillis", System.currentTimeMillis())
        }.toString(2)
    }

    fun decryptNitroBackup(envelopeJson: String, password: String): String {
        require(password.isNotBlank()) { "أدخل كلمة مرور فك التشفير." }
        val obj = JSONObject(envelopeJson)
        require(obj.optString("format") == "NITROBAK") { "صيغة ملف .nitrobak غير صالحة." }
        val iterations = obj.optInt("iterations", PBKDF2_ITERATIONS)
        val salt = Base64.decode(obj.getString("saltB64"), Base64.NO_WRAP)
        val iv = Base64.decode(obj.getString("ivB64"), Base64.NO_WRAP)
        val ciphertext = Base64.decode(obj.getString("ciphertextB64"), Base64.NO_WRAP)

        val key = derivePbkdf2AesKey(password, salt, iterations)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        val plain = cipher.doFinal(ciphertext)
        return String(plain, StandardCharsets.UTF_8)
    }

    private fun derivePbkdf2AesKey(
        password: String,
        salt: ByteArray,
        iterations: Int = PBKDF2_ITERATIONS
    ): SecretKeySpec {
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val spec = PBEKeySpec(password.toCharArray(), salt, iterations, PBKDF2_KEY_BITS)
        val bytes = factory.generateSecret(spec).encoded
        return SecretKeySpec(bytes, "AES")
    }
}
