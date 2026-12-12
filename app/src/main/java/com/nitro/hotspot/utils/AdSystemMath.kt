package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.AdAnalyticsPeriod
import com.nitro.hotspot.data.model.AdAnalyticsSummary
import com.nitro.hotspot.data.model.AdCampaign
import com.nitro.hotspot.data.model.AdDailyStatRecord
import com.nitro.hotspot.data.model.AdPlacement
import com.nitro.hotspot.data.model.AdRequirementMode
import com.nitro.hotspot.data.model.AdType
import com.nitro.hotspot.data.model.PerAdAnalyticsRow
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

object AdSystemMath {
    const val MAX_AD_MEDIA_BYTES = 150L * 1024L * 1024L
    const val MIN_DURATION_SECONDS = 3
    const val MAX_DURATION_SECONDS = 300
    const val MAX_REWARD_ATTEMPTS = 50
    const val MAX_DAILY_CLAIMS = 50

    fun formatAdBytes(bytes: Long): String {
        val safe = bytes.coerceAtLeast(0L).toDouble()
        if (safe < 1024.0) return "${safe.toLong()} B"
        val kb = safe / 1024.0
        if (kb < 1024.0) return String.format(Locale.US, if (kb >= 100.0) "%.0f KB" else "%.1f KB", kb)
        val mb = kb / 1024.0
        if (mb < 1024.0) return String.format(Locale.US, if (mb >= 100.0) "%.1f MB" else "%.2f MB", mb)
        val gb = mb / 1024.0
        return String.format(Locale.US, "%.2f GB", gb)
    }

    fun clampDuration(seconds: Int): Int =
        seconds.coerceIn(MIN_DURATION_SECONDS, MAX_DURATION_SECONDS)

    fun clampRewardAttempts(attempts: Int): Int =
        attempts.coerceIn(0, MAX_REWARD_ATTEMPTS)

    fun clampMaxDailyClaims(claims: Int): Int =
        claims.coerceIn(1, MAX_DAILY_CLAIMS)

    fun isEligibleForPlacement(
        ad: AdCampaign,
        placement: AdPlacement,
        todayClaimCounts: Map<String, Int> = emptyMap()
    ): Boolean {
        if (!ad.isEnabled || ad.isArchived) return false
        if (ad.adType == AdType.TEXT && ad.textContent.isBlank()) return false
        if ((ad.adType == AdType.IMAGE || ad.adType == AdType.VIDEO) && ad.mediaUrl.isBlank()) {
            return false
        }
        val matchesPlacement = if (placement == AdPlacement.WHEEL) ad.showInWheel else ad.showInOverlay
        if (!matchesPlacement) return false

        if (ad.requirementMode == AdRequirementMode.MANDATORY && ad.rewardAttempts > 0) {
            val dailyCap = clampMaxDailyClaims(ad.maxDailyClaimsPerUser)
            val usedToday = todayClaimCounts[ad.id] ?: 0
            if (usedToday >= dailyCap) return false
        }
        return true
    }

    fun getEligibleAdsForPlacement(
        ads: List<AdCampaign>,
        placement: AdPlacement,
        todayClaimCounts: Map<String, Int> = emptyMap()
    ): List<AdCampaign> = ads
        .filter { isEligibleForPlacement(it, placement, todayClaimCounts) }
        .sortedWith(
            compareBy<AdCampaign> { it.priorityOrder }
                .thenByDescending { it.updatedAtMillis }
                .thenBy { it.id }
        )

    fun pickNextRotatedAd(
        eligibleAds: List<AdCampaign>,
        rotationIndex: Int
    ): Pair<AdCampaign?, Int> {
        if (eligibleAds.isEmpty()) return null to 0
        val idx = ((rotationIndex % eligibleAds.size) + eligibleAds.size) % eligibleAds.size
        return eligibleAds[idx] to ((idx + 1) % eligibleAds.size)
    }

    fun formatUtcYmd(timestampMillis: Long = System.currentTimeMillis()): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        return fmt.format(Date(timestampMillis))
    }

    fun formatAdenYmd(timestampMillis: Long = System.currentTimeMillis()): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("GMT+03:00")
        }
        return fmt.format(Date(timestampMillis))
    }

    fun normalizeVoucherCardKey(rawVoucher: String?): String {
        val trimmed = (rawVoucher ?: "")
            .trim()
            .replace(Regex("\\s+"), "")
            .uppercase(Locale.US)
        if (trimmed.isEmpty() || trimmed == "—") {
            return "ACCOUNT_DEFAULT"
        }
        return trimmed.take(64)
    }

    fun maskVoucherForAdRecord(rawVoucher: String?): String {
        val key = normalizeVoucherCardKey(rawVoucher)
        if (key == "ACCOUNT_DEFAULT") return "DEFAULT"
        if (key.length <= 4) return "****"
        return "${key.take(2)}***${key.takeLast(2)}"
    }

    fun buildDailyStatId(dateYmd: String, adId: String): String {
        val compactDate = dateYmd.replace("-", "")
        val cleanAdId = adId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(110)
        return "${compactDate}_$cleanAdId"
    }

    fun buildRewardClaimId(uid: String, sessionId: String): String {
        val cleanUid = uid.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        val cleanSession = sessionId.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return "${cleanUid}_$cleanSession".take(128)
    }

    fun buildDailyCapId(uid: String, dateYmd: String, adId: String): String {
        val cleanUid = uid.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(40)
        val cleanAdId = adId.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(72)
        return "${cleanUid}_${dateYmd}_$cleanAdId".take(128)
    }

    fun buildDailyCapId(
        uid: String,
        dateYmd: String,
        voucherHash: String,
        adId: String
    ): String {
        val cleanUid = uid.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        val cleanHash = voucherHash
            .replace(Regex("[^a-f0-9]"), "")
            .lowercase(Locale.US)
            .take(16)
            .ifEmpty { "0000000000000000" }
        val cleanAdId = adId.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return "${cleanUid}_${dateYmd}_${cleanHash}_$cleanAdId".take(128)
    }

    fun isDateYmdInPeriod(
        dateYmd: String,
        period: AdAnalyticsPeriod,
        nowMillis: Long = System.currentTimeMillis()
    ): Boolean {
        if (!Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(dateYmd)) return false
        if (period == AdAnalyticsPeriod.ALL_TIME) return true
        val today = formatAdenYmd(nowMillis)
        return when (period) {
            AdAnalyticsPeriod.TODAY -> dateYmd == today
            AdAnalyticsPeriod.THIS_MONTH -> dateYmd.take(7) == today.take(7)
            AdAnalyticsPeriod.LAST_7_DAYS -> {
                val start = formatAdenYmd(nowMillis - 6L * 86_400_000L)
                dateYmd in start..today
            }
            AdAnalyticsPeriod.LAST_30_DAYS -> {
                val start = formatAdenYmd(nowMillis - 29L * 86_400_000L)
                dateYmd in start..today
            }
            AdAnalyticsPeriod.ALL_TIME -> true
        }
    }

    fun aggregateAnalytics(
        ads: List<AdCampaign>,
        stats: List<AdDailyStatRecord>,
        period: AdAnalyticsPeriod,
        nowMillis: Long = System.currentTimeMillis()
    ): AdAnalyticsSummary {
        val adMap = ads.associateBy { it.id }
        var storageBytes = 0L
        var imgBytes = 0L
        var vidBytes = 0L
        var activeCount = 0
        var archivedCount = 0

        val rowMap = linkedMapOf<String, PerAdAnalyticsRow>()
        for (ad in ads) {
            val size = ad.fileSizeBytes.coerceAtLeast(0L)
            storageBytes += size
            if (ad.adType == AdType.IMAGE) imgBytes += size
            if (ad.adType == AdType.VIDEO) vidBytes += size
            if (ad.isArchived) archivedCount++ else if (ad.isEnabled) activeCount++

            rowMap[ad.id] = PerAdAnalyticsRow(
                adId = ad.id,
                adTitle = ad.title,
                adType = ad.adType,
                fileSizeBytes = size,
                viewsCount = 0L,
                downloadedBytes = 0L,
                actualDownloadCount = 0L,
                completedViews = 0L,
                skippedViews = 0L,
                attemptsGranted = 0L,
                isEnabled = ad.isEnabled,
                isArchived = ad.isArchived
            )
        }

        var downloadedTransfer = 0L
        var totalViews = 0L
        var completedViews = 0L
        var skippedViews = 0L
        var attemptsGranted = 0L
        var latestUpdate = 0L

        for (stat in stats) {
            if (stat.updatedAtMillis > latestUpdate) latestUpdate = stat.updatedAtMillis
            if (!isDateYmdInPeriod(stat.dateYmd, period, nowMillis)) continue

            val ad = adMap[stat.adId]
            val prev = rowMap[stat.adId] ?: PerAdAnalyticsRow(
                adId = stat.adId,
                adTitle = ad?.title ?: stat.adTitle,
                adType = ad?.adType ?: stat.adType,
                fileSizeBytes = ad?.fileSizeBytes ?: 0L,
                viewsCount = 0L,
                downloadedBytes = 0L,
                actualDownloadCount = 0L,
                completedViews = 0L,
                skippedViews = 0L,
                attemptsGranted = 0L,
                isEnabled = ad?.isEnabled ?: false,
                isArchived = ad?.isArchived ?: true
            )

            val v = stat.viewsCount.coerceAtLeast(0L)
            val c = stat.completedViews.coerceAtLeast(0L)
            val sk = stat.skippedViews.coerceAtLeast(0L)
            val dlCnt = stat.actualDownloadCount.coerceAtLeast(0L)
            val dlB = stat.downloadedBytes.coerceAtLeast(0L)
            val att = stat.attemptsGranted.coerceAtLeast(0L)

            rowMap[stat.adId] = prev.copy(
                viewsCount = prev.viewsCount + v,
                completedViews = prev.completedViews + c,
                skippedViews = prev.skippedViews + sk,
                actualDownloadCount = prev.actualDownloadCount + dlCnt,
                downloadedBytes = prev.downloadedBytes + dlB,
                attemptsGranted = prev.attemptsGranted + att
            )

            downloadedTransfer += dlB
            totalViews += v
            completedViews += c
            skippedViews += sk
            attemptsGranted += att
        }

        val sortedRows = rowMap.values.sortedWith(
            compareByDescending<PerAdAnalyticsRow> { it.viewsCount }
                .thenByDescending { it.downloadedBytes }
        )

        return AdAnalyticsSummary(
            period = period,
            storageUsedBytes = storageBytes,
            imageStorageBytes = imgBytes,
            videoStorageBytes = vidBytes,
            downloadedTransferBytes = downloadedTransfer,
            totalViews = totalViews,
            activeAdsCount = activeCount,
            archivedAdsCount = archivedCount,
            totalCompletedViews = completedViews,
            totalSkippedViews = skippedViews,
            totalAttemptsGranted = attemptsGranted,
            perAdRows = sortedRows,
            lastUpdatedMillis = if (latestUpdate > 0L) latestUpdate else nowMillis
        )
    }
}
