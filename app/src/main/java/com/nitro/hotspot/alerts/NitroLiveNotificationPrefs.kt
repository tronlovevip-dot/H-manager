package com.nitro.hotspot.alerts

import android.content.Context
import com.nitro.hotspot.widget.NitroBalanceWidgetProvider
import org.json.JSONObject

/**
 * Persistent storage for NITRO Smart Live Notification user settings and
 * lightweight last-known hotspot session context (survives app restart & reboot).
 */
object NitroLiveNotificationPrefs {

    private const val PREFS_NAME = "nitro_smart_live_notif_prefs_v1"

    private const val KEY_ENABLED = "enabled"
    private const val KEY_PING_ENABLED = "ping_enabled"
    private const val KEY_SHOW_BALANCE = "show_balance"
    private const val KEY_SHOW_TIME_LEFT = "show_time_left"
    private const val KEY_SHOW_VALIDITY = "show_validity"
    private const val KEY_GATEWAY_HOST = "gateway_host"

    private const val KEY_SESSION_ACTIVE = "session_active"
    private const val KEY_SESSION_VOUCHER = "session_voucher"
    private const val KEY_SESSION_REMAIN_BYTES = "session_remain_bytes"
    private const val KEY_SESSION_USED_BYTES = "session_used_bytes"
    private const val KEY_SESSION_HAS_QUOTA = "session_has_quota"
    private const val KEY_SESSION_TIME_LEFT_SEC = "session_time_left_sec"
    private const val KEY_SESSION_HAS_TIME = "session_has_time"
    private const val KEY_SESSION_TELEMETRY_KNOWN = "session_telemetry_known"
    private const val KEY_SESSION_VALIDITY_RAW = "session_validity_raw"
    private const val KEY_SESSION_EXPIRES_AT = "session_expires_at"
    private const val KEY_SESSION_SPEED_PROFILE = "session_speed_profile"
    private const val KEY_SESSION_UPDATED_AT = "session_updated_at"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun loadSettings(context: Context): SmartLiveNotificationSettings {
        val sp = prefs(context)
        return SmartLiveNotificationSettings(
            enabled = sp.getBoolean(KEY_ENABLED, true),
            pingEnabled = sp.getBoolean(KEY_PING_ENABLED, true),
            showBalance = sp.getBoolean(KEY_SHOW_BALANCE, true),
            showTimeLeft = sp.getBoolean(KEY_SHOW_TIME_LEFT, true),
            showValidity = sp.getBoolean(KEY_SHOW_VALIDITY, true),
            gatewayHost = NitroLiveNotificationMath.sanitizeGatewayHost(
                sp.getString(KEY_GATEWAY_HOST, NitroLiveNotificationMath.DEFAULT_GATEWAY_HOST)
            )
        )
    }

    fun saveSettings(
        context: Context,
        settings: SmartLiveNotificationSettings
    ): SmartLiveNotificationSettings {
        val clean = settings.copy(
            gatewayHost = NitroLiveNotificationMath.sanitizeGatewayHost(settings.gatewayHost)
        )
        prefs(context).edit()
            .putBoolean(KEY_ENABLED, clean.enabled)
            .putBoolean(KEY_PING_ENABLED, clean.pingEnabled)
            .putBoolean(KEY_SHOW_BALANCE, clean.showBalance)
            .putBoolean(KEY_SHOW_TIME_LEFT, clean.showTimeLeft)
            .putBoolean(KEY_SHOW_VALIDITY, clean.showValidity)
            .putString(KEY_GATEWAY_HOST, clean.gatewayHost)
            .apply()
        return clean
    }

    fun settingsToJson(settings: SmartLiveNotificationSettings): JSONObject {
        return JSONObject().apply {
            put("enabled", settings.enabled)
            put("pingEnabled", settings.pingEnabled)
            put("showBalance", settings.showBalance)
            put("showTimeLeft", settings.showTimeLeft)
            put("showValidity", settings.showValidity)
            put("gatewayHost", settings.gatewayHost)
        }
    }

    fun parseSettingsFromJson(
        rawJson: String,
        fallback: SmartLiveNotificationSettings
    ): SmartLiveNotificationSettings {
        return runCatching {
            val obj = JSONObject(rawJson)
            SmartLiveNotificationSettings(
                enabled = obj.optBoolean("enabled", fallback.enabled),
                pingEnabled = obj.optBoolean("pingEnabled", fallback.pingEnabled),
                showBalance = obj.optBoolean("showBalance", fallback.showBalance),
                showTimeLeft = obj.optBoolean("showTimeLeft", fallback.showTimeLeft),
                showValidity = obj.optBoolean("showValidity", fallback.showValidity),
                gatewayHost = NitroLiveNotificationMath.sanitizeGatewayHost(
                    obj.optString("gatewayHost", fallback.gatewayHost)
                )
            )
        }.getOrDefault(fallback)
    }

    fun persistActiveSession(
        context: Context,
        voucherCode: String,
        remainBytes: Long?,
        usedBytes: Long? = null,
        hasDataQuota: Boolean,
        timeLeftSeconds: Long?,
        hasTimeLimit: Boolean,
        telemetryKnown: Boolean = remainBytes != null || hasDataQuota || timeLeftSeconds != null || hasTimeLimit,
        validityRaw: String?,
        expiresAtMillis: Long?,
        speedProfile: String = ""
    ) {
        val now = System.currentTimeMillis()
        val cleanVoucher = NitroLiveNotificationMath.sanitizeVoucherCode(voucherCode)
        val cleanSpeed = NitroLiveNotificationMath.sanitizeSpeedProfile(speedProfile)
        prefs(context).edit()
            .putBoolean(KEY_SESSION_ACTIVE, true)
            .putString(KEY_SESSION_VOUCHER, cleanVoucher)
            .putLong(KEY_SESSION_REMAIN_BYTES, remainBytes ?: -1L)
            .putLong(KEY_SESSION_USED_BYTES, usedBytes ?: -1L)
            .putBoolean(KEY_SESSION_HAS_QUOTA, hasDataQuota)
            .putLong(KEY_SESSION_TIME_LEFT_SEC, timeLeftSeconds ?: -1L)
            .putBoolean(KEY_SESSION_HAS_TIME, hasTimeLimit)
            .putBoolean(KEY_SESSION_TELEMETRY_KNOWN, telemetryKnown)
            .putString(KEY_SESSION_VALIDITY_RAW, validityRaw?.trim().orEmpty())
            .putLong(KEY_SESSION_EXPIRES_AT, expiresAtMillis ?: 0L)
            .putString(KEY_SESSION_SPEED_PROFILE, cleanSpeed)
            .putLong(KEY_SESSION_UPDATED_AT, now)
            .apply()
        NitroBalanceWidgetProvider.requestRefreshAll(context)
    }

    fun clearActiveSession(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_SESSION_ACTIVE, false)
            .remove(KEY_SESSION_VOUCHER)
            .remove(KEY_SESSION_REMAIN_BYTES)
            .remove(KEY_SESSION_USED_BYTES)
            .remove(KEY_SESSION_HAS_QUOTA)
            .remove(KEY_SESSION_TIME_LEFT_SEC)
            .remove(KEY_SESSION_HAS_TIME)
            .remove(KEY_SESSION_TELEMETRY_KNOWN)
            .remove(KEY_SESSION_VALIDITY_RAW)
            .remove(KEY_SESSION_EXPIRES_AT)
            .remove(KEY_SESSION_SPEED_PROFILE)
            .remove(KEY_SESSION_UPDATED_AT)
            .apply()
        NitroBalanceWidgetProvider.requestRefreshAll(context)
    }

    fun touchPersistedSessionTimestamp(context: Context) {
        val sp = prefs(context)
        if (!sp.getBoolean(KEY_SESSION_ACTIVE, false)) return
        sp.edit().putLong(KEY_SESSION_UPDATED_AT, System.currentTimeMillis()).apply()
    }

    fun hasPersistedActiveSession(context: Context): Boolean {
        val sp = prefs(context)
        if (!sp.getBoolean(KEY_SESSION_ACTIVE, false)) return false
        val updatedAt = sp.getLong(KEY_SESSION_UPDATED_AT, 0L)
        // Treat very stale (> 14 days) persisted markers as inactive until verified with MikroTik
        return updatedAt > 0L && (System.currentTimeMillis() - updatedAt) <= 14L * 24L * 60L * 60L * 1000L
    }

    fun loadActiveSession(context: Context): LiveTelemetrySnapshot? =
        loadPersistedSessionSnapshot(context)

    fun loadPersistedSessionSnapshot(context: Context): LiveTelemetrySnapshot? {
        val sp = prefs(context)
        if (!hasPersistedActiveSession(context)) return null
        val remainRaw = sp.getLong(KEY_SESSION_REMAIN_BYTES, -1L)
        val usedRaw = sp.getLong(KEY_SESSION_USED_BYTES, -1L)
        val timeRaw = sp.getLong(KEY_SESSION_TIME_LEFT_SEC, -1L)
        val expiresRaw = sp.getLong(KEY_SESSION_EXPIRES_AT, 0L)
        val validityRaw = sp.getString(KEY_SESSION_VALIDITY_RAW, "")?.trim().orEmpty()
        val speedProfile = NitroLiveNotificationMath.sanitizeSpeedProfile(
            sp.getString(KEY_SESSION_SPEED_PROFILE, "")
        )
        val updatedAt = sp.getLong(KEY_SESSION_UPDATED_AT, System.currentTimeMillis())
        val hasQuota = sp.getBoolean(KEY_SESSION_HAS_QUOTA, false)
        val hasTime = sp.getBoolean(KEY_SESSION_HAS_TIME, false)
        val telemetryKnown = sp.getBoolean(
            KEY_SESSION_TELEMETRY_KNOWN,
            remainRaw >= 0L || hasQuota || timeRaw >= 0L || hasTime
        )

        // Adjust remaining session time by elapsed wall time if available
        val elapsedSec = ((System.currentTimeMillis() - updatedAt) / 1000L).coerceAtLeast(0L)
        val adjustedTimeLeft = if (timeRaw >= 0L) (timeRaw - elapsedSec).coerceAtLeast(0L) else null

        return LiveTelemetrySnapshot(
            wifiConnected = false,
            hotspotLoggedIn = true,
            voucherCode = NitroLiveNotificationMath.sanitizeVoucherCode(
                sp.getString(KEY_SESSION_VOUCHER, "")
            ),
            remainBytes = if (remainRaw >= 0L) remainRaw else null,
            usedBytes = if (usedRaw >= 0L) usedRaw else null,
            hasDataQuota = hasQuota,
            timeLeftSeconds = adjustedTimeLeft,
            hasTimeLimit = hasTime,
            telemetryKnown = telemetryKnown,
            validityRaw = validityRaw.ifEmpty { null },
            expiresAtMillis = if (expiresRaw > 0L) expiresRaw else null,
            speedProfile = speedProfile,
            pingMs = null,
            consecutivePingFailures = 0,
            isChecking = true,
            lastPingAtMillis = null,
            lastTelemetrySyncAtMillis = updatedAt,
            lastUpdatedAtMillis = System.currentTimeMillis()
        )
    }
}
