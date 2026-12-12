package com.nitro.hotspot.plugins

import android.app.AppOpsManager
import android.app.usage.NetworkStats
import android.app.usage.NetworkStatsManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * Capacitor Native Android Plugin (`WifiUsage`) for reading 100% real per-app Wi-Fi data usage
 * directly from Android's official [NetworkStatsManager] (`ConnectivityManager.TYPE_WIFI`).
 *
 * Required Manifest Permission:
 * ```xml
 * <uses-permission
 *     android:name="android.permission.PACKAGE_USAGE_STATS"
 *     tools:ignore="ProtectedPermissions" />
 * ```
 *
 * Optional (Android 11+ to resolve all installed app labels & icons):
 * ```xml
 * <uses-permission
 *     android:name="android.permission.QUERY_ALL_PACKAGES"
 *     tools:ignore="QueryAllPackagesPermission" />
 * ```
 *
 * Register inside Capacitor's `MainActivity.kt` before `super.onCreate(savedInstanceState)`:
 * ```kotlin
 * registerPlugin(WifiUsagePlugin::class.java)
 * ```
 */
@CapacitorPlugin(name = "WifiUsage")
class WifiUsagePlugin : Plugin() {

    private val workerExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    companion object {
        private const val ICON_SIZE_PX = 64
        private const val ICON_PNG_QUALITY = 85
        private const val MAX_RETURNED_APPS = 150
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        workerExecutor.shutdownNow()
    }

    /**
     * Checks whether the user has granted Android's "Usage Access" (`OPSTR_GET_USAGE_STATS`)
     * permission to this application via [AppOpsManager].
     */
    @PluginMethod
    fun checkPermission(call: PluginCall) {
        val granted = hasUsageAccessPermission(context)
        val result = JSObject().apply {
            put("granted", granted)
        }
        call.resolve(result)
    }

    /**
     * Opens Android's official Usage Access settings screen (`Settings.ACTION_USAGE_ACCESS_SETTINGS`)
     * so the user can grant permission to this app.
     */
    @PluginMethod
    fun requestPermission(call: PluginCall) {
        val ctx = context
        val activity = activity

        try {
            val packageTargetedIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    data = Uri.parse("package:${ctx.packageName}")
                }
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }

            try {
                if (activity != null) {
                    activity.startActivity(packageTargetedIntent)
                } else {
                    ctx.startActivity(packageTargetedIntent)
                }
            } catch (_: Exception) {
                // Fallback for OEM ROMs that reject the package URI on ACTION_USAGE_ACCESS_SETTINGS
                val genericIntent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                if (activity != null) {
                    activity.startActivity(genericIntent)
                } else {
                    ctx.startActivity(genericIntent)
                }
            }

            call.resolve(JSObject().apply { put("opened", true) })
        } catch (ex: Exception) {
            call.reject("تعذر فتح إعدادات الوصول إلى بيانات الاستخدام: ${ex.message}", ex)
        }
    }

    /**
     * Reads REAL per-app Wi-Fi-only (`ConnectivityManager.TYPE_WIFI`) download/upload bytes
     * between `startTime` and `endTime` (epoch milliseconds), resolves app names and Base64 icons
     * via [PackageManager], and sorts descending by total consumption.
     */
    @PluginMethod
    fun getWifiUsageStats(call: PluginCall) {
        val nowMillis = System.currentTimeMillis()
        val endTime = call.getLong("endTime") ?: nowMillis
        val defaultStart = endTime - (24L * 60L * 60L * 1000L)
        val startTime = call.getLong("startTime") ?: defaultStart

        if (startTime < 0L || endTime <= 0L || startTime > endTime) {
            call.reject("النطاق الزمني المطلوب غير صالح (startTime يجب أن يكون أصغر من endTime).")
            return
        }

        if (!hasUsageAccessPermission(context)) {
            call.resolve(
                JSObject().apply {
                    put("granted", false)
                    put("startTime", startTime)
                    put("endTime", endTime)
                    put("totalRxBytes", 0L)
                    put("totalTxBytes", 0L)
                    put("totalBytes", 0L)
                    put("fetchedAtMillis", System.currentTimeMillis())
                    put("apps", JSArray())
                }
            )
            return
        }

        workerExecutor.execute {
            try {
                val payload = queryRealWifiUsageStats(context, startTime, endTime)
                call.resolve(payload)
            } catch (sec: SecurityException) {
                call.resolve(
                    JSObject().apply {
                        put("granted", false)
                        put("startTime", startTime)
                        put("endTime", endTime)
                        put("totalRxBytes", 0L)
                        put("totalTxBytes", 0L)
                        put("totalBytes", 0L)
                        put("fetchedAtMillis", System.currentTimeMillis())
                        put("apps", JSArray())
                        put("errorMessage", "لم يتم منح إذن الوصول إلى إحصائيات الاستخدام.")
                    }
                )
            } catch (ex: Exception) {
                call.reject(
                    "تعذر قراءة استهلاك الواي فاي من نظام أندرويد: ${ex.message ?: "خطأ غير متوقع"}",
                    ex
                )
            }
        }
    }

    private fun hasUsageAccessPermission(ctx: Context): Boolean {
        val appOps = ctx.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                ctx.packageName
            )
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                ctx.packageName
            )
        }

        if (mode == AppOpsManager.MODE_ALLOWED) {
            return true
        }

        // Some Android OEMs return MODE_DEFAULT even when PACKAGE_USAGE_STATS is granted
        if (mode == AppOpsManager.MODE_DEFAULT) {
            val directGrant = ctx.checkCallingOrSelfPermission(
                android.Manifest.permission.PACKAGE_USAGE_STATS
            ) == PackageManager.PERMISSION_GRANTED
            if (directGrant) return true

            return try {
                val usageStatsManager =
                    ctx.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
                val end = System.currentTimeMillis()
                val start = end - 60_000L
                val stats = usageStatsManager?.queryUsageStats(
                    UsageStatsManager.INTERVAL_DAILY,
                    start,
                    end
                )
                !stats.isNullOrEmpty()
            } catch (_: Exception) {
                false
            }
        }

        return false
    }

    private data class UidByteTotals(
        var rxBytes: Long = 0L,
        var txBytes: Long = 0L
    ) {
        val totalBytes: Long get() = rxBytes + txBytes
    }

    private data class ResolvedAppMeta(
        val appName: String,
        val packageName: String,
        val iconBase64: String?
    )

    private fun queryRealWifiUsageStats(
        ctx: Context,
        startTime: Long,
        endTime: Long
    ): JSObject {
        val networkStatsManager =
            ctx.getSystemService(Context.NETWORK_STATS_SERVICE) as? NetworkStatsManager
                ?: throw IllegalStateException("خدمة NetworkStatsManager غير متوفرة على هذا الجهاز.")

        val uidTotalsMap = HashMap<Int, UidByteTotals>()

        @Suppress("DEPRECATION")
        val networkStats = networkStatsManager.querySummary(
            ConnectivityManager.TYPE_WIFI,
            null,
            startTime,
            endTime
        )

        try {
            val bucket = NetworkStats.Bucket()
            while (networkStats.hasNextBucket()) {
                networkStats.getNextBucket(bucket)
                val uid = bucket.uid
                val rx = bucket.rxBytes.coerceAtLeast(0L)
                val tx = bucket.txBytes.coerceAtLeast(0L)
                if (rx == 0L && tx == 0L) continue

                val entry = uidTotalsMap.getOrPut(uid) { UidByteTotals() }
                entry.rxBytes += rx
                entry.txBytes += tx
            }
        } finally {
            networkStats.close()
        }

        val sortedEntries = uidTotalsMap.entries
            .filter { it.value.totalBytes > 0L }
            .sortedByDescending { it.value.totalBytes }
            .take(MAX_RETURNED_APPS)

        var grandRxBytes = 0L
        var grandTxBytes = 0L
        for (entry in sortedEntries) {
            grandRxBytes += entry.value.rxBytes
            grandTxBytes += entry.value.txBytes
        }
        val grandTotalBytes = grandRxBytes + grandTxBytes

        val packageManager = ctx.packageManager
        val iconCache = HashMap<String, String?>()
        val appsJson = JSArray()

        for ((uid, totals) in sortedEntries) {
            val meta = resolveUidAppMetadata(packageManager, uid, iconCache)
            val percent = if (grandTotalBytes > 0L) {
                ((totals.totalBytes.toDouble() / grandTotalBytes.toDouble()) * 1000.0)
                    .roundToInt() / 10.0
            } else {
                0.0
            }

            val row = JSObject().apply {
                put("uid", uid)
                put("appName", meta.appName)
                put("packageName", meta.packageName)
                put("iconBase64", meta.iconBase64)
                put("rxBytes", totals.rxBytes)
                put("txBytes", totals.txBytes)
                put("totalBytes", totals.totalBytes)
                put("percentOfTotal", percent)
            }
            appsJson.put(row)
        }

        return JSObject().apply {
            put("granted", true)
            put("startTime", startTime)
            put("endTime", endTime)
            put("totalRxBytes", grandRxBytes)
            put("totalTxBytes", grandTxBytes)
            put("totalBytes", grandTotalBytes)
            put("fetchedAtMillis", System.currentTimeMillis())
            put("apps", appsJson)
        }
    }

    private fun resolveUidAppMetadata(
        pm: PackageManager,
        uid: Int,
        iconCache: MutableMap<String, String?>
    ): ResolvedAppMeta {
        // Handle Android well-known special NetworkStats UIDs cleanly
        if (uid == NetworkStats.Bucket.UID_REMOVED) {
            return ResolvedAppMeta(
                appName = "تطبيقات محذوفة",
                packageName = "android.uid.removed",
                iconBase64 = null
            )
        }
        if (uid == NetworkStats.Bucket.UID_TETHERING) {
            return ResolvedAppMeta(
                appName = "نقطة الاتصال ومشاركة الإنترنت",
                packageName = "android.uid.tethering",
                iconBase64 = null
            )
        }
        if (uid == Process.SYSTEM_UID || uid == 0) {
            return ResolvedAppMeta(
                appName = "نظام أندرويد",
                packageName = "android.system",
                iconBase64 = null
            )
        }

        val packages = try {
            pm.getPackagesForUid(uid)
        } catch (_: Exception) {
            null
        }

        if (packages.isNullOrEmpty()) {
            val fallbackName = try {
                pm.getNameForUid(uid)
            } catch (_: Exception) {
                null
            }
            return ResolvedAppMeta(
                appName = if (!fallbackName.isNullOrBlank()) fallbackName else "خدمات النظام (UID $uid)",
                packageName = fallbackName ?: "android.uid.$uid",
                iconBase64 = null
            )
        }

        // Prefer the first launchable package when multiple packages share a UID
        val primaryPkg = packages.firstOrNull { pkg ->
            try {
                pm.getLaunchIntentForPackage(pkg) != null
            } catch (_: Exception) {
                false
            }
        } ?: packages.first()

        val appInfo = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getApplicationInfo(primaryPkg, PackageManager.ApplicationInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getApplicationInfo(primaryPkg, 0)
            }
        } catch (_: Exception) {
            null
        }

        val label = try {
            if (appInfo != null) {
                pm.getApplicationLabel(appInfo).toString().trim().ifEmpty { primaryPkg }
            } else {
                primaryPkg
            }
        } catch (_: Exception) {
            primaryPkg
        }

        val iconBase64 = iconCache.getOrPut(primaryPkg) {
            try {
                val drawable = if (appInfo != null) {
                    pm.getApplicationIcon(appInfo)
                } else {
                    pm.getApplicationIcon(primaryPkg)
                }
                drawableToBase64Png(drawable)
            } catch (_: Exception) {
                null
            }
        }

        return ResolvedAppMeta(
            appName = label,
            packageName = primaryPkg,
            iconBase64 = iconBase64
        )
    }

    private fun drawableToBase64Png(drawable: Drawable): String? {
        return try {
            val bitmap = if (
                drawable is BitmapDrawable &&
                drawable.bitmap != null &&
                drawable.bitmap.width > 0 &&
                drawable.bitmap.height > 0
            ) {
                Bitmap.createScaledBitmap(drawable.bitmap, ICON_SIZE_PX, ICON_SIZE_PX, true)
            } else {
                val created = Bitmap.createBitmap(ICON_SIZE_PX, ICON_SIZE_PX, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(created)
                drawable.setBounds(0, 0, canvas.width, canvas.height)
                drawable.draw(canvas)
                created
            }

            val output = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, ICON_PNG_QUALITY, output)
            val bytes = output.toByteArray()
            if (!bitmap.isRecycled && (drawable !is BitmapDrawable || bitmap != drawable.bitmap)) {
                bitmap.recycle()
            }
            if (bytes.isEmpty()) null else Base64.encodeToString(bytes, Base64.NO_WRAP)
        } catch (_: Exception) {
            null
        }
    }
}
