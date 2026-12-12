package com.nitro.hotspot.data.repository

import com.nitro.hotspot.data.local.UsageSessionAppSnapshotEntity
import com.nitro.hotspot.data.local.UsageSessionDao
import com.nitro.hotspot.data.local.UsageSessionEntity
import com.nitro.hotspot.data.model.AppUsagePeriod
import com.nitro.hotspot.data.model.UsageSessionSummary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext

class UsageSessionRepository(
    private val usageSessionDao: UsageSessionDao,
    private val appDataUsageRepository: AppDataUsageRepository
) {

    fun observeRecentSessions(limit: Int = 25): Flow<List<UsageSessionSummary>> {
        return usageSessionDao.observeRecentSessions(limit).map { entities ->
            entities.map { entity ->
                UsageSessionSummary(
                    id = entity.id,
                    voucherCode = entity.voucherCode,
                    speedProfile = entity.speedProfile,
                    startTimeMillis = entity.startTimeMillis,
                    endTimeMillis = entity.endTimeMillis,
                    totalRxBytes = entity.totalRxBytes,
                    totalTxBytes = entity.totalTxBytes,
                    wifiBytes = entity.wifiBytes,
                    mobileBytes = entity.mobileBytes,
                    isActive = entity.isActive
                )
            }
        }
    }

    suspend fun getRecentSessionsWithTopApp(limit: Int = 25): List<UsageSessionSummary> =
        withContext(Dispatchers.IO) {
            usageSessionDao.getRecentSessions(limit).map { entity ->
                val snapshots = usageSessionDao.getSnapshotsForSession(entity.id)
                val topApp = snapshots.maxByOrNull { it.totalBytes }?.appName.orEmpty()
                UsageSessionSummary(
                    id = entity.id,
                    voucherCode = entity.voucherCode,
                    speedProfile = entity.speedProfile,
                    startTimeMillis = entity.startTimeMillis,
                    endTimeMillis = entity.endTimeMillis,
                    totalRxBytes = entity.totalRxBytes,
                    totalTxBytes = entity.totalTxBytes,
                    wifiBytes = entity.wifiBytes,
                    mobileBytes = entity.mobileBytes,
                    isActive = entity.isActive,
                    topAppName = topApp
                )
            }
        }

    suspend fun getSnapshotsForSession(sessionId: Long): List<UsageSessionAppSnapshotEntity> =
        withContext(Dispatchers.IO) {
            usageSessionDao.getSnapshotsForSession(sessionId)
        }

    suspend fun startSession(voucherCode: String, speedProfile: String): Long =
        withContext(Dispatchers.IO) {
            val now = System.currentTimeMillis()
            usageSessionDao.deactivateAllActiveSessions(now)
            usageSessionDao.insertSession(
                UsageSessionEntity(
                    voucherCode = voucherCode.trim(),
                    speedProfile = speedProfile.trim(),
                    startTimeMillis = now,
                    endTimeMillis = null,
                    isActive = true
                )
            )
        }

    suspend fun captureActiveSessionSnapshots(): Long = withContext(Dispatchers.IO) {
        val active = usageSessionDao.getActiveSession() ?: return@withContext -1L
        val query = appDataUsageRepository.loadWifiUsageByApp(AppUsagePeriod.CURRENT_SESSION)
        if (!query.permissionGranted) return@withContext active.id

        val now = System.currentTimeMillis()
        val snapshots = query.items.take(60).map { item ->
            UsageSessionAppSnapshotEntity(
                sessionId = active.id,
                uid = item.uid,
                packageName = item.packageName,
                appName = item.appName,
                wifiRxBytes = item.wifiRxBytes,
                wifiTxBytes = item.wifiTxBytes,
                mobileRxBytes = item.mobileRxBytes,
                mobileTxBytes = item.mobileTxBytes,
                capturedAtMillis = now
            )
        }
        usageSessionDao.clearAppSnapshotsForSession(active.id)
        if (snapshots.isNotEmpty()) {
            usageSessionDao.insertAppSnapshots(snapshots)
        }
        usageSessionDao.updateSessionTotals(
            sessionId = active.id,
            rxBytes = query.totalRxBytes,
            txBytes = query.totalTxBytes,
            wifiBytes = query.totalWifiBytes,
            mobileBytes = query.totalMobileBytes
        )
        active.id
    }

    suspend fun endActiveSession() = withContext(Dispatchers.IO) {
        val active = usageSessionDao.getActiveSession() ?: return@withContext
        val query = runCatching {
            appDataUsageRepository.loadWifiUsageByApp(AppUsagePeriod.CURRENT_SESSION)
        }.getOrNull()

        val now = System.currentTimeMillis()
        if (query != null && query.permissionGranted) {
            val snapshots = query.items.take(60).map { item ->
                UsageSessionAppSnapshotEntity(
                    sessionId = active.id,
                    uid = item.uid,
                    packageName = item.packageName,
                    appName = item.appName,
                    wifiRxBytes = item.wifiRxBytes,
                    wifiTxBytes = item.wifiTxBytes,
                    mobileRxBytes = item.mobileRxBytes,
                    mobileTxBytes = item.mobileTxBytes,
                    capturedAtMillis = now
                )
            }
            usageSessionDao.clearAppSnapshotsForSession(active.id)
            if (snapshots.isNotEmpty()) {
                usageSessionDao.insertAppSnapshots(snapshots)
            }
            usageSessionDao.closeSession(
                sessionId = active.id,
                endMillis = now,
                rxBytes = query.totalRxBytes,
                txBytes = query.totalTxBytes,
                wifiBytes = query.totalWifiBytes,
                mobileBytes = query.totalMobileBytes
            )
        } else {
            usageSessionDao.closeSession(
                sessionId = active.id,
                endMillis = now,
                rxBytes = active.totalRxBytes,
                txBytes = active.totalTxBytes,
                wifiBytes = active.wifiBytes,
                mobileBytes = active.mobileBytes
            )
        }
    }
}
