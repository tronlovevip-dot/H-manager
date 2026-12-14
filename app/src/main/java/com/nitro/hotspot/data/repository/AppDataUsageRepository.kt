package com.nitro.hotspot.data.repository

import android.app.usage.NetworkStats
import android.app.usage.NetworkStatsManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.os.Build
import android.os.Process
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.graphics.drawable.toBitmap
import com.nitro.hotspot.data.local.BlockedAppDao
import com.nitro.hotspot.data.local.UsageSessionDao
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.data.model.AppWifiUsageItem
import com.nitro.hotspot.data.model.CustomDateRange
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.AppIntelligenceMath
import java.util.Calendar
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class AppUsageQueryResult(
    val permissionGranted: Boolean,
    val items: List<AppWifiUsageItem> = emptyList(),
    val totalWifiBytes: Long = 0L,
    val totalMobileBytes: Long = 0L,
    val totalRxBytes: Long = 0L,
    val totalTxBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val lastUpdatedMillis: Long = System.currentTimeMillis(),
    val isSystemEstimate: Boolean = true,
    val estimateNotice: String = "قد تتأخر إحصائيات نظام أندرويد بضع دقائق نتيجة تجميع الحزم على مستوى النظام (OS Batching).",
    val errorMessage: String? = null
)

private data class UidNetworkBreakdown(
    val wifiRx: Long = 0L,
    val wifiTx: Long = 0L,
    val mobileRx: Long = 0L,
    val mobileTx: Long = 0L
) {
    val totalRx: Long get() = wifiRx + mobileRx
    val totalTx: Long get() = wifiTx + mobileTx
    val totalBytes: Long get() = wifiRx + wifiTx + mobileRx + mobileTx
}

class AppDataUsageRepository(
    context: Context,
    private val usageSessionDao: UsageSessionDao? = null,
    private val blockedAppDao: BlockedAppDao? = null
) {

    private val appContext = context.applicationContext
    private val packageManager = appContext.packageManager
    private val networkStatsManager =
        appContext.getSystemService(Context.NETWORK_STATS_SERVICE) as? NetworkStatsManager

    private val iconCache = ConcurrentHashMap<String, ImageBitmap>()

    fun hasUsageAccess(): Boolean {
        return AndroidSystemBridge.hasUsageStatsPermission(appContext)
    }

    suspend fun loadWifiUsageByApp(
        period: AppUsagePeriod,
        customRange: CustomDateRange? = null
    ): AppUsageQueryResult = withContext(Dispatchers.IO) {
        val nowMillis = System.currentTimeMillis()
        if (!hasUsageAccess()) {
            return@withContext AppUsageQueryResult(
                permissionGranted = false,
                lastUpdatedMillis = nowMillis
            )
        }

        val statsManager = networkStatsManager ?: return@withContext AppUsageQueryResult(
            permissionGranted = true,
            lastUpdatedMillis = nowMillis,
            errorMessage = "خدمة إحصائيات الشبكة غير متوفرة على هذا الجهاز"
        )

        val (startTime, endTime) = resolveWindowBounds(period, customRange, nowMillis)
        val (prevStart, prevEnd) = AppIntelligenceMath.resolvePreviousWindowBounds(startTime, endTime)

        val currentTraffic = try {
            queryCombinedUidTraffic(statsManager, startTime, endTime)
        } catch (_: SecurityException) {
            return@withContext AppUsageQueryResult(
                permissionGranted = false,
                lastUpdatedMillis = nowMillis,
                errorMessage = "صلاحية الوصول إلى الاستخدام مطلوبة لعرض استهلاك التطبيقات"
            )
        } catch (e: Exception) {
            return@withContext AppUsageQueryResult(
                permissionGranted = true,
                lastUpdatedMillis = nowMillis,
                errorMessage = "تعذر قراءة بيانات الشبكة: ${e.message ?: "خطأ غير معروف"}"
            )
        }

        val previousTraffic = runCatching {
            queryCombinedUidTraffic(statsManager, prevStart, prevEnd)
        }.getOrDefault(emptyMap())

        val backgroundDataSaverEnabled = AndroidSystemBridge.getRestrictBackgroundStatusCompat(appContext) ==
            ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
        val blockedPackages = runCatching {
            blockedAppDao?.getBlockedPackageNames()?.toSet().orEmpty()
        }.getOrDefault(emptySet())

        val installedByUid = buildInstalledAppsByUid()
        val rawRows = currentTraffic.mapNotNull { (uid, traffic) ->
            val total = traffic.totalBytes
            if (total <= 0L) return@mapNotNull null
            val resolved = resolveUidDisplay(uid, installedByUid[uid].orEmpty())
            val prevTotal = previousTraffic[uid]?.totalBytes ?: 0L
            val growth = AppIntelligenceMath.computeGrowthPercent(total, prevTotal)
            AppWifiUsageItem(
                uid = uid,
                packageName = resolved.packageName,
                appName = resolved.displayName,
                rxBytes = traffic.totalRx,
                txBytes = traffic.totalTx,
                totalBytes = total,
                percentOfTotal = 0f,
                icon = resolved.icon,
                wifiRxBytes = traffic.wifiRx,
                wifiTxBytes = traffic.wifiTx,
                mobileRxBytes = traffic.mobileRx,
                mobileTxBytes = traffic.mobileTx,
                previousPeriodBytes = prevTotal,
                growthPercent = growth,
                isBlocked = blockedPackages.contains(resolved.packageName),
                isBackgroundRestricted = backgroundDataSaverEnabled,
                isSystemApp = resolved.isSystemApp,
                lastUpdatedMillis = nowMillis
            )
        }

        val grandTotal = rawRows.sumOf { it.totalBytes }.coerceAtLeast(1L)
        val sortedWithPct = rawRows
            .sortedByDescending { it.totalBytes }
            .map { item ->
                item.copy(
                    percentOfTotal = ((item.totalBytes.toDouble() / grandTotal.toDouble()) * 100.0)
                        .toFloat()
                        .coerceIn(0f, 100f)
                )
            }

        AppUsageQueryResult(
            permissionGranted = true,
            items = sortedWithPct,
            totalWifiBytes = rawRows.sumOf { it.wifiTotalBytes },
            totalMobileBytes = rawRows.sumOf { it.mobileTotalBytes },
            totalRxBytes = rawRows.sumOf { it.rxBytes },
            totalTxBytes = rawRows.sumOf { it.txBytes },
            totalBytes = rawRows.sumOf { it.totalBytes },
            lastUpdatedMillis = nowMillis,
            isSystemEstimate = true
        )
    }

    private fun queryCombinedUidTraffic(
        statsManager: NetworkStatsManager,
        startTime: Long,
        endTime: Long
    ): Map<Int, UidNetworkBreakdown> {
        val map = mutableMapOf<Int, UidNetworkBreakdown>()

        // 1) Wi-Fi (always propagated; throws SecurityException if permission missing)
        @Suppress("DEPRECATION")
        val wifiStats = statsManager.querySummary(
            ConnectivityManager.TYPE_WIFI,
            null,
            startTime,
            endTime
        )
        try {
            val bucket = NetworkStats.Bucket()
            while (wifiStats.hasNextBucket()) {
                wifiStats.getNextBucket(bucket)
                val rx = bucket.rxBytes.coerceAtLeast(0L)
                val tx = bucket.txBytes.coerceAtLeast(0L)
                if (rx == 0L && tx == 0L) continue
                val prev = map[bucket.uid] ?: UidNetworkBreakdown()
                map[bucket.uid] = prev.copy(
                    wifiRx = prev.wifiRx + rx,
                    wifiTx = prev.wifiTx + tx
                )
            }
        } finally {
            runCatching { wifiStats.close() }
        }

        // 2) Cellular / Mobile Data (best-effort across Wi-Fi-only or subscriber-restricted devices)
        runCatching {
            @Suppress("DEPRECATION")
            val mobileStats = statsManager.querySummary(
                ConnectivityManager.TYPE_MOBILE,
                null,
                startTime,
                endTime
            )
            try {
                val bucket = NetworkStats.Bucket()
                while (mobileStats.hasNextBucket()) {
                    mobileStats.getNextBucket(bucket)
                    val rx = bucket.rxBytes.coerceAtLeast(0L)
                    val tx = bucket.txBytes.coerceAtLeast(0L)
                    if (rx == 0L && tx == 0L) continue
                    val prev = map[bucket.uid] ?: UidNetworkBreakdown()
                    map[bucket.uid] = prev.copy(
                        mobileRx = prev.mobileRx + rx,
                        mobileTx = prev.mobileTx + tx
                    )
                }
            } finally {
                runCatching { mobileStats.close() }
            }
        }

        return map
    }

    private suspend fun resolveWindowBounds(
        period: AppUsagePeriod,
        customRange: CustomDateRange?,
        nowMillis: Long
    ): Pair<Long, Long> {
        val cal = Calendar.getInstance().apply { timeInMillis = nowMillis }
        return when (period) {
            AppUsagePeriod.TODAY -> {
                cal.set(Calendar.HOUR_OF_DAY, 0)
                cal.set(Calendar.MINUTE, 0)
                cal.set(Calendar.SECOND, 0)
                cal.set(Calendar.MILLISECOND, 0)
                cal.timeInMillis to nowMillis
            }
            AppUsagePeriod.WEEK -> (nowMillis - 7L * 24L * 60L * 60L * 1000L) to nowMillis
            AppUsagePeriod.MONTH -> (nowMillis - 30L * 24L * 60L * 60L * 1000L) to nowMillis
            AppUsagePeriod.CURRENT_SESSION -> {
                val active = runCatching { usageSessionDao?.getActiveSession() }.getOrNull()
                val sessionStart = active?.startTimeMillis ?: (nowMillis - 15L * 60L * 1000L)
                sessionStart.coerceAtMost(nowMillis) to nowMillis
            }
            AppUsagePeriod.CUSTOM -> {
                AppIntelligenceMath.normalizeCustomRangeBounds(
                    startMillis = customRange?.startMillis,
                    endMillis = customRange?.endMillis,
                    nowMillis = nowMillis
                )
            }
        }
    }

    private fun buildInstalledAppsByUid(): Map<Int, List<ApplicationInfo>> {
        val apps = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.getInstalledApplications(
                PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            packageManager.getInstalledApplications(PackageManager.GET_META_DATA)
        }
        return apps.groupBy { it.uid }
    }

    private data class ResolvedAppInfo(
        val packageName: String,
        val displayName: String,
        val icon: ImageBitmap?,
        val isSystemApp: Boolean
    )

    private fun resolveUidDisplay(
        uid: Int,
        candidates: List<ApplicationInfo>
    ): ResolvedAppInfo {
        if (uid == NetworkStats.Bucket.UID_TETHERING) {
            return ResolvedAppInfo(
                packageName = "android.tethering",
                displayName = "نقطة الاتصال (Hotspot)",
                icon = null,
                isSystemApp = true
            )
        }
        if (uid == NetworkStats.Bucket.UID_REMOVED) {
            return ResolvedAppInfo(
                packageName = "android.removed",
                displayName = "تطبيقات محذوفة",
                icon = null,
                isSystemApp = true
            )
        }
        if (uid == Process.SYSTEM_UID || uid == 0) {
            return ResolvedAppInfo(
                packageName = "android",
                displayName = "نظام أندرويد والخدمات",
                icon = loadAppIcon("android", candidates.firstOrNull()),
                isSystemApp = true
            )
        }

        val preferred = candidates.firstOrNull {
            (it.flags and ApplicationInfo.FLAG_SYSTEM) == 0
        } ?: candidates.firstOrNull()

        if (preferred != null) {
            val isSys = (preferred.flags and ApplicationInfo.FLAG_SYSTEM) != 0
            val label = runCatching {
                packageManager.getApplicationLabel(preferred).toString()
            }.getOrDefault(preferred.packageName)
            return ResolvedAppInfo(
                packageName = preferred.packageName,
                displayName = label,
                icon = loadAppIcon(preferred.packageName, preferred),
                isSystemApp = isSys
            )
        }

        val packagesForUid = runCatching { packageManager.getPackagesForUid(uid) }.getOrNull()
        val fallbackPkg = packagesForUid?.firstOrNull() ?: "uid.$uid"
        return ResolvedAppInfo(
            packageName = fallbackPkg,
            displayName = if (packagesForUid?.isNotEmpty() == true) fallbackPkg else "خدمات النظام ($uid)",
            icon = null,
            isSystemApp = true
        )
    }

    private fun loadAppIcon(packageName: String, info: ApplicationInfo?): ImageBitmap? {
        iconCache[packageName]?.let { return it }
        if (info == null) return null
        return runCatching {
            val drawable = packageManager.getApplicationIcon(info)
            drawable.toBitmap(width = 96, height = 96).asImageBitmap().also {
                iconCache[packageName] = it
            }
        }.getOrNull()
    }
}
