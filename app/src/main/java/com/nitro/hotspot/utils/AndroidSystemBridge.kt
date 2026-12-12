package com.nitro.hotspot.utils

import android.Manifest
import android.app.AppOpsManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Process
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.nitro.hotspot.data.model.HapticStyle

object AndroidSystemBridge {

    fun triggerHaptic(context: Context, style: HapticStyle = HapticStyle.LIGHT) {
        val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }

        if (vibrator == null || !vibrator.hasVibrator()) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val effect = when (style) {
                HapticStyle.LIGHT -> VibrationEffect.createOneShot(14L, 90)
                HapticStyle.MEDIUM -> VibrationEffect.createOneShot(24L, 140)
                HapticStyle.SUCCESS -> VibrationEffect.createWaveform(
                    longArrayOf(0L, 16L, 45L, 28L),
                    intArrayOf(0, 120, 0, 180),
                    -1
                )
                HapticStyle.ERROR -> VibrationEffect.createWaveform(
                    longArrayOf(0L, 35L, 40L, 35L, 40L, 50L),
                    intArrayOf(0, 180, 0, 180, 0, 220),
                    -1
                )
            }
            vibrator.vibrate(effect)
        } else {
            val durationMs = when (style) {
                HapticStyle.LIGHT -> 14L
                HapticStyle.MEDIUM -> 24L
                HapticStyle.SUCCESS -> 36L
                HapticStyle.ERROR -> 65L
            }
            @Suppress("DEPRECATION")
            vibrator.vibrate(durationMs)
        }
    }

    fun copyToClipboard(context: Context, label: String, text: String): Boolean {
        return try {
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            clipboard?.setPrimaryClip(ClipData.newPlainText(label, text))
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openExternalUrl(context: Context, url: String) {
        val safeUrl = url.trim()
        if (safeUrl.isEmpty()) return
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(safeUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    fun openWhatsApp(context: Context, phoneNumber: String) {
        val digits = phoneNumber.replace(Regex("[^0-9+]"), "")
        openExternalUrl(context, "https://wa.me/${digits.removePrefix("+")}")
    }

    fun openDialer(context: Context, phoneNumber: String) {
        try {
            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phoneNumber")).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    fun openSmsErrorReport(context: Context, smsNumber: String, messageBody: String) {
        try {
            val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$smsNumber")).apply {
                putExtra("sms_body", messageBody)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    fun reportCaptivePortalValidated(context: Context): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val network = cm?.activeNetwork ?: return false
            cm.reportNetworkConnectivity(network, true)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun hasUsageStatsPermission(context: Context): Boolean {
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
                ?: return false
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            }
            mode == AppOpsManager.MODE_ALLOWED
        } catch (_: Exception) {
            false
        }
    }

    fun hasPostNotificationsPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun getRestrictBackgroundStatusCompat(context: Context): Int {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                cm.restrictBackgroundStatus
            } else {
                ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED
            }
        } catch (_: Exception) {
            ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED
        }
    }

    fun isThirdPartyVpnActive(context: Context, ownVpnRunning: Boolean): Boolean {
        if (ownVpnRunning) return false
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            @Suppress("DEPRECATION")
            cm.allNetworks.any { network ->
                val caps = cm.getNetworkCapabilities(network) ?: return@any false
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
            }
        } catch (_: Exception) {
            false
        }
    }

    fun openUsageAccessSettings(context: Context) {
        try {
            val packageIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (packageIntent.resolveActivity(context.packageManager) != null) {
                context.startActivity(packageIntent)
                return
            }
        } catch (_: Exception) {
        }
        try {
            val fallbackIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallbackIntent)
        } catch (_: Exception) {
        }
    }

    fun openAppDetailsSettings(context: Context, packageName: String) {
        val cleanPkg = packageName.trim()
        if (cleanPkg.isEmpty()) return
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", cleanPkg, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_MANAGE_ALL_APPLICATIONS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallback)
            } catch (_: Exception) {
            }
        }
    }

    fun openAppNotificationSettings(context: Context) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.fromParts("package", context.packageName, null)
                }
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    /**
     * Generates a stable, privacy-preserving 64-char SHA-256 device hash
     * derived from Settings.Secure.ANDROID_ID + a persistent local anchor.
     */
    fun getStableDeviceHash(context: Context): String {
        val prefs = context.applicationContext.getSharedPreferences(
            "nitro_device_guard_prefs",
            Context.MODE_PRIVATE
        )
        val androidId = runCatching {
            Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ANDROID_ID
            )?.trim().orEmpty()
        }.getOrDefault("")

        var anchor = prefs.getString("device_anchor_v1", null).orEmpty()
        if (anchor.isBlank()) {
            anchor = java.util.UUID.randomUUID().toString()
            prefs.edit().putString("device_anchor_v1", anchor).apply()
        }

        val rawIdentity = if (androidId.isNotBlank()) {
            "nitro_android_v1|$androidId|${Build.BOARD}|${Build.BRAND}|${Build.MODEL}"
        } else {
            "nitro_android_fallback_v1|$anchor|${Build.BOARD}|${Build.BRAND}|${Build.MODEL}"
        }

        val digest = java.security.MessageDigest.getInstance("SHA-256")
            .digest(rawIdentity.toByteArray(java.nio.charset.StandardCharsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}

