package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import kotlin.math.max
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

data class WeeklyWindow(
    val weekId: String,
    val startYmd: String,
    val endYmd: String,
    val startMillis: Long,
    val endMillis: Long,
    val labelAr: String
)

data class WeeklyConsumerVoucherDetail(
    val voucherCode: String,
    val maskedCode: String,
    val packageName: String,
    val bytesUsed: Long,
    val downloadBytes: Long,
    val uploadBytes: Long,
    val lastUsedAtMillis: Long
)

data class WeeklyConsumerDailyDetail(
    val dateYmd: String,
    val bytesUsed: Long,
    val downloadBytes: Long,
    val uploadBytes: Long
)

data class WeeklyConsumerRankEntry(
    val rank: Int,
    val uid: String,
    val customerName: String,
    val phone: String,
    val avatarData: String = "",
    val primaryVoucherCode: String,
    val primaryMaskedCode: String,
    val linkedVouchersCount: Int,
    val totalBytes: Long,
    val downloadBytes: Long,
    val uploadBytes: Long,
    val hasDownloadUploadBreakdown: Boolean,
    val contributionPercent: Double,
    val lastActivityAtMillis: Long,
    val vouchers: List<WeeklyConsumerVoucherDetail> = emptyList(),
    val dailyBreakdown: List<WeeklyConsumerDailyDetail> = emptyList()
)

data class WeeklyWinnerEntry(
    val uid: String,
    val customerName: String,
    val phone: String,
    val avatarData: String = "",
    val primaryVoucherCode: String,
    val primaryMaskedCode: String,
    val totalBytes: Long,
    val downloadBytes: Long,
    val uploadBytes: Long,
    val hasDownloadUploadBreakdown: Boolean,
    val contributionPercent: Double,
    val lastActivityAtMillis: Long
)

enum class WeeklyArchiveStatus {
    PROVISIONAL,
    FINALIZED
}

data class WeeklyArchiveCorrectionEntry(
    val id: String,
    val correctedAtMillis: Long,
    val correctedByUid: String,
    val reason: String,
    val previousWinnerSummary: String,
    val previousTotalBytes: Long,
    val nextWinnerSummary: String,
    val nextTotalBytes: Long
)

data class WeeklyTopConsumerArchiveRecord(
    val weekId: String,
    val startYmd: String,
    val endYmd: String,
    val status: WeeklyArchiveStatus,
    val totalWeeklyBytes: Long,
    val totalWeeklyDownloadBytes: Long,
    val totalWeeklyUploadBytes: Long,
    val activeConsumersCount: Int,
    val isJointTie: Boolean,
    val winners: List<WeeklyWinnerEntry>,
    val top10: List<WeeklyConsumerRankEntry>,
    val finalizedAtMillis: Long,
    val finalizedByUid: String,
    val lastComputedAtMillis: Long,
    val correctionCount: Int = 0,
    val correctionLogs: List<WeeklyArchiveCorrectionEntry> = emptyList()
)

data class WeeklyComputationResult(
    val window: WeeklyWindow,
    val isEnded: Boolean,
    val totalWeeklyBytes: Long,
    val totalWeeklyDownloadBytes: Long,
    val totalWeeklyUploadBytes: Long,
    val activeConsumersCount: Int,
    val top10: List<WeeklyConsumerRankEntry>,
    val winners: List<WeeklyWinnerEntry>,
    val isJointTie: Boolean
)

data class ArchiveDiscrepancySummary(
    val hasDiscrepancy: Boolean,
    val liveTotalWeeklyBytes: Long,
    val archivedTotalWeeklyBytes: Long,
    val bytesDelta: Long,
    val winnersChanged: Boolean,
    val liveComputation: WeeklyComputationResult
)

/**
 * Pure deterministic Weekly Top 10 Consumers & Automatic Weekly Winner engine.
 * 1:1 parity with Web `topConsumersLogic.ts`:
 * - Canonical timezone: Asia/Aden (UTC+3, no DST)
 * - Canonical week window: Saturday 00:00:00.000 -> Friday 23:59:59.999 (`weekId = startYmd`)
 * - Strict identity by `uid` (merges multiple cards per customer, NEVER merges distinct UIDs by name)
 * - Deduplicates `(uid, normalizedVoucherCode, dateYmd)` via monotonic `maxOf`
 * - Zero lottery / random tie-breaks: exact #1 ties record all tied customers as joint winners
 */
object TopConsumersMath {

    private const val ADEN_OFFSET_MS = 3L * 60L * 60L * 1000L
    private const val DAY_MS = 24L * 60L * 60L * 1000L
    private const val ONE_MB = 1024.0 * 1024.0
    private const val ONE_GB = 1024.0 * 1024.0 * 1024.0
    private val YMD_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")

    private val AR_MONTHS = listOf(
        "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
        "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
    )

    private fun utcCalendar(millis: Long): Calendar =
        Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            timeInMillis = millis
        }

    fun formatAdenYmd(timestampMillis: Long): String {
        val cal = utcCalendar(timestampMillis + ADEN_OFFSET_MS)
        val y = cal.get(Calendar.YEAR)
        val m = cal.get(Calendar.MONTH) + 1
        val d = cal.get(Calendar.DAY_OF_MONTH)
        return String.format(Locale.US, "%04d-%02d-%02d", y, m, d)
    }

    fun parseYmdToAdenStartMillis(ymd: String): Long? {
        val clean = ymd.trim()
        if (!YMD_REGEX.matches(clean)) return null
        val parts = clean.split("-")
        val y = parts[0].toIntOrNull() ?: return null
        val m = parts[1].toIntOrNull() ?: return null
        val d = parts[2].toIntOrNull() ?: return null
        if (m !in 1..12 || d !in 1..31) return null
        val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            clear()
            set(y, m - 1, d, 0, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return cal.timeInMillis - ADEN_OFFSET_MS
    }

    fun addDaysToYmd(ymd: String, deltaDays: Int): String {
        val start = parseYmdToAdenStartMillis(ymd) ?: return ymd
        return formatAdenYmd(start + deltaDays.toLong() * DAY_MS)
    }

    fun formatWeekLabelAr(startYmd: String, endYmd: String): String {
        val sp = startYmd.split("-")
        val ep = endYmd.split("-")
        if (sp.size != 3 || ep.size != 3) return "$startYmd — $endYmd"
        val sm = (sp[1].toIntOrNull() ?: 1) - 1
        val sd = sp[2].toIntOrNull() ?: 1
        val em = (ep[1].toIntOrNull() ?: 1) - 1
        val ed = ep[2].toIntOrNull() ?: 1
        val ey = ep[0]
        val smName = AR_MONTHS.getOrElse(sm) { sp[1] }
        val emName = AR_MONTHS.getOrElse(em) { ep[1] }
        return if (sm == em && sp[0] == ep[0]) {
            "$sd – $ed $emName $ey"
        } else {
            "$sd $smName – $ed $emName $ey"
        }
    }

    fun getAdenWeekWindowForTimestamp(timestampMillis: Long): WeeklyWindow {
        val adenCal = utcCalendar(timestampMillis + ADEN_OFFSET_MS)
        // Calendar.DAY_OF_WEEK: SUNDAY=1 .. SATURDAY=7
        val dow = adenCal.get(Calendar.DAY_OF_WEEK)
        // Offset back to Saturday (7 -> 0, 1 -> 1, 2 -> 2, ..., 6 -> 6)
        val daysSinceSaturday = if (dow == Calendar.SATURDAY) 0 else dow
        val todayYmd = formatAdenYmd(timestampMillis)
        val startYmd = addDaysToYmd(todayYmd, -daysSinceSaturday)
        val endYmd = addDaysToYmd(startYmd, 6)
        val startMillis = parseYmdToAdenStartMillis(startYmd) ?: 0L
        val endMillis = startMillis + 7L * DAY_MS - 1L
        return WeeklyWindow(
            weekId = startYmd,
            startYmd = startYmd,
            endYmd = endYmd,
            startMillis = startMillis,
            endMillis = endMillis,
            labelAr = formatWeekLabelAr(startYmd, endYmd)
        )
    }

    fun getAdenWeekWindowForWeekId(weekId: String): WeeklyWindow? {
        val start = parseYmdToAdenStartMillis(weekId) ?: return null
        return getAdenWeekWindowForTimestamp(start + 12L * 60L * 60L * 1000L)
    }

    fun isWeekWindowEnded(window: WeeklyWindow, nowMillis: Long = System.currentTimeMillis()): Boolean {
        val currentWindow = getAdenWeekWindowForTimestamp(nowMillis)
        return window.endYmd < currentWindow.startYmd
    }

    /**
     * Auto-formats byte volume strictly in MB or GB per specification.
     */
    fun formatDataVolumeMbGb(bytes: Long): String {
        val safe = max(0L, bytes)
        if (safe == 0L) return "0 MB"
        val mb = safe.toDouble() / ONE_MB
        if (mb >= 1024.0) {
            val gb = safe.toDouble() / ONE_GB
            return String.format(Locale.US, "%.2f GB", gb)
        }
        val clampedMb = max(0.01, mb)
        val fmt = if (clampedMb >= 100.0) "%.1f MB" else "%.2f MB"
        return String.format(Locale.US, fmt, clampedMb)
    }

    private fun normalizeVoucherCode(raw: String): String =
        raw.trim().replace(Regex("\\s+"), "").uppercase(Locale.US)

    private data class DailyBucket(
        var bytesUsed: Long = 0L,
        var downloadBytes: Long = 0L,
        var uploadBytes: Long = 0L,
        var packageName: String = "غير محددة",
        var maskedCode: String = "—",
        var lastUsedAtMillis: Long = 0L
    )

    private data class CustomerAccumulator(
        val uid: String,
        val customerName: String,
        val phone: String,
        val avatarData: String,
        var lastActivityAtMillis: Long,
        val buckets: MutableMap<String, DailyBucket> = mutableMapOf()
    )

    private fun parseDailyBreakdownJson(raw: String): Map<String, Triple<Long, Long, Long>> {
        if (raw.isBlank() || raw == "{}") return emptyMap()
        return runCatching {
            val obj = JSONObject(raw)
            val result = mutableMapOf<String, Triple<Long, Long, Long>>()
            val keys = obj.keys()
            while (keys.hasNext()) {
                val dateKey = keys.next()
                if (!YMD_REGEX.matches(dateKey)) continue
                val entry = obj.optJSONObject(dateKey) ?: continue
                val dl = max(0L, entry.optLong("dl", 0L))
                val ul = max(0L, entry.optLong("ul", 0L))
                val bytes = max(max(0L, entry.optLong("bytesUsed", 0L)), dl + ul)
                if (bytes > 0L) {
                    result[dateKey] = Triple(bytes, dl, ul)
                }
            }
            result
        }.getOrDefault(emptyMap())
    }

    fun computeWeeklyTopConsumers(
        customers: List<LocalCustomerRecord>,
        voucherUsages: List<CustomerVoucherUsageRecord>,
        window: WeeklyWindow,
        nowMillis: Long = System.currentTimeMillis()
    ): WeeklyComputationResult {
        val customersByUid = mutableMapOf<String, LocalCustomerRecord>()
        val excludedUids = mutableSetOf<String>()

        for (c in customers) {
            if (c.uid.isBlank()) continue
            customersByUid[c.uid] = c
            if (c.isDeleted || c.role.equals("admin", ignoreCase = true)) {
                excludedUids.add(c.uid)
            }
        }

        val accByUid = mutableMapOf<String, CustomerAccumulator>()

        fun getOrCreateAcc(uid: String, fallbackName: String): CustomerAccumulator? {
            if (uid.isBlank() || uid in excludedUids) return null
            accByUid[uid]?.let { return it }
            val cust = customersByUid[uid]
            val acc = CustomerAccumulator(
                uid = uid,
                customerName = cust?.fullName?.trim()?.ifBlank { null }
                    ?: fallbackName.trim().ifBlank { "مشترك نيترو" },
                phone = cust?.phone?.trim().orEmpty(),
                avatarData = cust?.avatarData?.trim().orEmpty(),
                lastActivityAtMillis = cust?.lastSyncedAtMillis ?: 0L
            )
            accByUid[uid] = acc
            return acc
        }

        fun mergeBucket(
            acc: CustomerAccumulator,
            voucherCodeRaw: String,
            maskedCodeRaw: String,
            packageName: String,
            dateYmd: String,
            bytesUsed: Long,
            downloadBytes: Long,
            uploadBytes: Long,
            activityMillis: Long
        ) {
            if (dateYmd < window.startYmd || dateYmd > window.endYmd) return
            val safeDl = max(0L, downloadBytes)
            val safeUl = max(0L, uploadBytes)
            val safeBytes = max(max(0L, bytesUsed), safeDl + safeUl)
            if (safeBytes <= 0L) return

            val normCode = normalizeVoucherCode(voucherCodeRaw).ifBlank { "GENERAL" }
            val key = "$normCode|$dateYmd"
            val existing = acc.buckets[key]
            val cleanMasked = maskedCodeRaw.trim().ifBlank {
                if (normCode == "GENERAL") "—" else HybridSyncMath.maskUsedVoucherCode(normCode)
            }
            if (existing == null) {
                acc.buckets[key] = DailyBucket(
                    bytesUsed = safeBytes,
                    downloadBytes = safeDl,
                    uploadBytes = safeUl,
                    packageName = packageName.trim().ifBlank { "غير محددة" },
                    maskedCode = cleanMasked,
                    lastUsedAtMillis = max(0L, activityMillis)
                )
            } else {
                existing.bytesUsed = max(existing.bytesUsed, safeBytes)
                existing.downloadBytes = max(existing.downloadBytes, safeDl)
                existing.uploadBytes = max(existing.uploadBytes, safeUl)
                if (existing.packageName == "غير محددة" && packageName.isNotBlank()) {
                    existing.packageName = packageName.trim()
                }
                if (activityMillis > existing.lastUsedAtMillis) {
                    existing.lastUsedAtMillis = activityMillis
                }
            }
            if (activityMillis > acc.lastActivityAtMillis) {
                acc.lastActivityAtMillis = activityMillis
            }
        }

        for (usage in voucherUsages) {
            val acc = getOrCreateAcc(usage.uid, usage.customerName) ?: continue
            val normCode = normalizeVoucherCode(usage.voucherCode)
            val breakdown = parseDailyBreakdownJson(usage.dailyBreakdownJson)

            if (breakdown.isNotEmpty()) {
                for ((dateYmd, triple) in breakdown) {
                    val dayAnchor = parseYmdToAdenStartMillis(dateYmd) ?: 0L
                    val lastAct = if (usage.lastUsedAtMillis in window.startMillis..window.endMillis) {
                        usage.lastUsedAtMillis
                    } else {
                        dayAnchor
                    }
                    mergeBucket(
                        acc = acc,
                        voucherCodeRaw = normCode,
                        maskedCodeRaw = usage.maskedCode,
                        packageName = usage.packageName,
                        dateYmd = dateYmd,
                        bytesUsed = triple.first,
                        downloadBytes = triple.second,
                        uploadBytes = triple.third,
                        activityMillis = lastAct
                    )
                }
            } else if (usage.bytesUsed > 0L) {
                val startedBeforeWeek =
                    usage.firstLoginAtMillis > 0L && usage.firstLoginAtMillis < window.startMillis
                val ts = when {
                    usage.lastUsedAtMillis > 0L -> usage.lastUsedAtMillis
                    usage.firstLoginAtMillis > 0L -> usage.firstLoginAtMillis
                    else -> 0L
                }
                if (!startedBeforeWeek && ts in window.startMillis..window.endMillis) {
                    val dateYmd = formatAdenYmd(ts)
                    mergeBucket(
                        acc = acc,
                        voucherCodeRaw = normCode,
                        maskedCodeRaw = usage.maskedCode,
                        packageName = usage.packageName,
                        dateYmd = dateYmd,
                        bytesUsed = usage.bytesUsed,
                        downloadBytes = usage.downloadBytes,
                        uploadBytes = usage.uploadBytes,
                        activityMillis = ts
                    )
                }
            }
        }

        data class RawRanked(
            val uid: String,
            val customerName: String,
            val phone: String,
            val avatarData: String,
            val primaryVoucherCode: String,
            val primaryMaskedCode: String,
            val linkedVouchersCount: Int,
            val totalBytes: Long,
            val downloadBytes: Long,
            val uploadBytes: Long,
            val hasDownloadUploadBreakdown: Boolean,
            val lastActivityAtMillis: Long,
            val vouchers: List<WeeklyConsumerVoucherDetail>,
            val dailyBreakdown: List<WeeklyConsumerDailyDetail>
        )

        val rawList = mutableListOf<RawRanked>()
        var grandTotalBytes = 0L
        var grandTotalDl = 0L
        var grandTotalUl = 0L

        for (acc in accByUid.values) {
            if (acc.buckets.isEmpty()) continue
            var customerTotalBytes = 0L
            var customerDl = 0L
            var customerUl = 0L

            val voucherMap = mutableMapOf<String, WeeklyConsumerVoucherDetail>()
            val dailyMap = mutableMapOf<String, WeeklyConsumerDailyDetail>()

            for ((key, bucket) in acc.buckets) {
                val sep = key.indexOf('|')
                val code = if (sep > 0) key.substring(0, sep) else "GENERAL"
                val dateYmd = if (sep > 0) key.substring(sep + 1) else ""

                customerTotalBytes += bucket.bytesUsed
                customerDl += bucket.downloadBytes
                customerUl += bucket.uploadBytes

                val vPrev = voucherMap[code]
                voucherMap[code] = if (vPrev == null) {
                    WeeklyConsumerVoucherDetail(
                        voucherCode = if (code == "GENERAL") "" else code,
                        maskedCode = bucket.maskedCode,
                        packageName = bucket.packageName,
                        bytesUsed = bucket.bytesUsed,
                        downloadBytes = bucket.downloadBytes,
                        uploadBytes = bucket.uploadBytes,
                        lastUsedAtMillis = bucket.lastUsedAtMillis
                    )
                } else {
                    vPrev.copy(
                        bytesUsed = vPrev.bytesUsed + bucket.bytesUsed,
                        downloadBytes = vPrev.downloadBytes + bucket.downloadBytes,
                        uploadBytes = vPrev.uploadBytes + bucket.uploadBytes,
                        lastUsedAtMillis = max(vPrev.lastUsedAtMillis, bucket.lastUsedAtMillis)
                    )
                }

                if (dateYmd.isNotEmpty()) {
                    val dPrev = dailyMap[dateYmd]
                    dailyMap[dateYmd] = if (dPrev == null) {
                        WeeklyConsumerDailyDetail(
                            dateYmd = dateYmd,
                            bytesUsed = bucket.bytesUsed,
                            downloadBytes = bucket.downloadBytes,
                            uploadBytes = bucket.uploadBytes
                        )
                    } else {
                        dPrev.copy(
                            bytesUsed = dPrev.bytesUsed + bucket.bytesUsed,
                            downloadBytes = dPrev.downloadBytes + bucket.downloadBytes,
                            uploadBytes = dPrev.uploadBytes + bucket.uploadBytes
                        )
                    }
                }
            }

            if (customerTotalBytes <= 0L) continue
            grandTotalBytes += customerTotalBytes
            grandTotalDl += customerDl
            grandTotalUl += customerUl

            val vouchersSorted = voucherMap.values
                .sortedWith(compareByDescending<WeeklyConsumerVoucherDetail> { it.bytesUsed }.thenBy { it.voucherCode })
            val primaryVoucher = vouchersSorted.firstOrNull { it.voucherCode.isNotBlank() }
                ?: vouchersSorted.firstOrNull()
            val linkedCount = vouchersSorted.count { it.voucherCode.isNotBlank() }
            val dailySorted = dailyMap.values.sortedBy { it.dateYmd }

            rawList.add(
                RawRanked(
                    uid = acc.uid,
                    customerName = acc.customerName,
                    phone = acc.phone,
                    avatarData = acc.avatarData,
                    primaryVoucherCode = primaryVoucher?.voucherCode
                        ?: customersByUid[acc.uid]?.activeVoucher?.trim().orEmpty(),
                    primaryMaskedCode = primaryVoucher?.maskedCode
                        ?: customersByUid[acc.uid]?.activeVoucher?.takeIf { it.isNotBlank() }
                            ?.let { HybridSyncMath.maskUsedVoucherCode(it) }
                        ?: "—",
                    linkedVouchersCount = max(linkedCount, if (primaryVoucher?.voucherCode?.isNotBlank() == true) 1 else 0),
                    totalBytes = customerTotalBytes,
                    downloadBytes = customerDl,
                    uploadBytes = customerUl,
                    hasDownloadUploadBreakdown = (customerDl + customerUl) > 0L,
                    lastActivityAtMillis = acc.lastActivityAtMillis,
                    vouchers = vouchersSorted,
                    dailyBreakdown = dailySorted
                )
            )
        }

        rawList.sortWith(
            compareByDescending<RawRanked> { it.totalBytes }
                .thenByDescending { it.lastActivityAtMillis }
                .thenBy { it.uid }
        )

        val top10 = mutableListOf<WeeklyConsumerRankEntry>()
        var currentRank = 0
        var prevBytes = -1L
        for (i in 0 until minOf(rawList.size, 10)) {
            val item = rawList[i]
            if (item.totalBytes != prevBytes) {
                currentRank = i + 1
                prevBytes = item.totalBytes
            }
            val pct = if (grandTotalBytes > 0L) {
                ((item.totalBytes.toDouble() / grandTotalBytes.toDouble()) * 1000.0).roundToInt() / 10.0
            } else {
                0.0
            }
            top10.add(
                WeeklyConsumerRankEntry(
                    rank = currentRank,
                    uid = item.uid,
                    customerName = item.customerName,
                    phone = item.phone,
                    avatarData = item.avatarData,
                    primaryVoucherCode = item.primaryVoucherCode,
                    primaryMaskedCode = item.primaryMaskedCode,
                    linkedVouchersCount = item.linkedVouchersCount,
                    totalBytes = item.totalBytes,
                    downloadBytes = item.downloadBytes,
                    uploadBytes = item.uploadBytes,
                    hasDownloadUploadBreakdown = item.hasDownloadUploadBreakdown,
                    contributionPercent = pct,
                    lastActivityAtMillis = item.lastActivityAtMillis,
                    vouchers = item.vouchers,
                    dailyBreakdown = item.dailyBreakdown
                )
            )
        }

        val topScore = rawList.firstOrNull()?.totalBytes ?: 0L
        val winners = if (topScore > 0L) {
            rawList.filter { it.totalBytes == topScore }.map { w ->
                val pct = if (grandTotalBytes > 0L) {
                    ((w.totalBytes.toDouble() / grandTotalBytes.toDouble()) * 1000.0).roundToInt() / 10.0
                } else {
                    0.0
                }
                WeeklyWinnerEntry(
                    uid = w.uid,
                    customerName = w.customerName,
                    phone = w.phone,
                    avatarData = w.avatarData,
                    primaryVoucherCode = w.primaryVoucherCode,
                    primaryMaskedCode = w.primaryMaskedCode,
                    totalBytes = w.totalBytes,
                    downloadBytes = w.downloadBytes,
                    uploadBytes = w.uploadBytes,
                    hasDownloadUploadBreakdown = w.hasDownloadUploadBreakdown,
                    contributionPercent = pct,
                    lastActivityAtMillis = w.lastActivityAtMillis
                )
            }
        } else {
            emptyList()
        }

        return WeeklyComputationResult(
            window = window,
            isEnded = isWeekWindowEnded(window, nowMillis),
            totalWeeklyBytes = grandTotalBytes,
            totalWeeklyDownloadBytes = grandTotalDl,
            totalWeeklyUploadBytes = grandTotalUl,
            activeConsumersCount = rawList.size,
            top10 = top10,
            winners = winners,
            isJointTie = winners.size > 1
        )
    }

    fun listEndedWeekWindowsWithData(
        voucherUsages: List<CustomerVoucherUsageRecord>,
        nowMillis: Long = System.currentTimeMillis()
    ): List<WeeklyWindow> {
        val currentWeek = getAdenWeekWindowForTimestamp(nowMillis)
        val windowsById = mutableMapOf<String, WeeklyWindow>()

        fun considerDateYmd(ymd: String) {
            if (!YMD_REGEX.matches(ymd)) return
            val ts = parseYmdToAdenStartMillis(ymd) ?: return
            val win = getAdenWeekWindowForTimestamp(ts + 12L * 60L * 60L * 1000L)
            if (win.endYmd < currentWeek.startYmd) {
                windowsById[win.weekId] = win
            }
        }

        for (usage in voucherUsages) {
            val breakdown = parseDailyBreakdownJson(usage.dailyBreakdownJson)
            if (breakdown.isNotEmpty()) {
                for ((dateYmd, triple) in breakdown) {
                    if (triple.first > 0L) considerDateYmd(dateYmd)
                }
            } else if (usage.bytesUsed > 0L) {
                val ts = if (usage.lastUsedAtMillis > 0L) usage.lastUsedAtMillis else usage.firstLoginAtMillis
                if (ts > 0L) considerDateYmd(formatAdenYmd(ts))
            }
        }

        return windowsById.values.sortedByDescending { it.weekId }
    }

    fun buildWeeklyArchiveRecord(
        computation: WeeklyComputationResult,
        actorUid: String,
        nowMillis: Long = System.currentTimeMillis()
    ): WeeklyTopConsumerArchiveRecord = WeeklyTopConsumerArchiveRecord(
        weekId = computation.window.weekId,
        startYmd = computation.window.startYmd,
        endYmd = computation.window.endYmd,
        status = WeeklyArchiveStatus.FINALIZED,
        totalWeeklyBytes = computation.totalWeeklyBytes,
        totalWeeklyDownloadBytes = computation.totalWeeklyDownloadBytes,
        totalWeeklyUploadBytes = computation.totalWeeklyUploadBytes,
        activeConsumersCount = computation.activeConsumersCount,
        isJointTie = computation.isJointTie,
        winners = computation.winners,
        top10 = computation.top10,
        finalizedAtMillis = nowMillis,
        finalizedByUid = actorUid.ifBlank { "system_auto" },
        lastComputedAtMillis = nowMillis,
        correctionCount = 0,
        correctionLogs = emptyList()
    )

    fun detectFinalizedArchiveDiscrepancy(
        archive: WeeklyTopConsumerArchiveRecord,
        customers: List<LocalCustomerRecord>,
        voucherUsages: List<CustomerVoucherUsageRecord>,
        nowMillis: Long = System.currentTimeMillis()
    ): ArchiveDiscrepancySummary {
        val window = getAdenWeekWindowForWeekId(archive.weekId)
            ?: WeeklyWindow(
                weekId = archive.weekId,
                startYmd = archive.startYmd,
                endYmd = archive.endYmd,
                startMillis = parseYmdToAdenStartMillis(archive.startYmd) ?: 0L,
                endMillis = (parseYmdToAdenStartMillis(archive.endYmd) ?: 0L) + DAY_MS - 1L,
                labelAr = formatWeekLabelAr(archive.startYmd, archive.endYmd)
            )
        val live = computeWeeklyTopConsumers(customers, voucherUsages, window, nowMillis)
        val archivedUids = archive.winners.map { it.uid }.sorted().joinToString(",")
        val liveUids = live.winners.map { it.uid }.sorted().joinToString(",")
        val winnersChanged = archivedUids != liveUids
        val bytesDelta = live.totalWeeklyBytes - archive.totalWeeklyBytes
        val hasDiscrepancy = bytesDelta != 0L || winnersChanged
        return ArchiveDiscrepancySummary(
            hasDiscrepancy = hasDiscrepancy,
            liveTotalWeeklyBytes = live.totalWeeklyBytes,
            archivedTotalWeeklyBytes = archive.totalWeeklyBytes,
            bytesDelta = bytesDelta,
            winnersChanged = winnersChanged,
            liveComputation = live
        )
    }

    fun applyAuditedArchiveCorrection(
        archive: WeeklyTopConsumerArchiveRecord,
        liveComputation: WeeklyComputationResult,
        reason: String,
        actorUid: String,
        nowMillis: Long = System.currentTimeMillis()
    ): WeeklyTopConsumerArchiveRecord {
        val cleanReason = reason.trim()
        require(cleanReason.length >= 6) {
            "يجب إدخال سبب واضح وموثّق للتصحيح (6 أحرف على الأقل)."
        }
        val prevSummary = archive.winners.joinToString(" + ") { it.customerName }.ifBlank { "بدون فائز" }
        val nextSummary = liveComputation.winners.joinToString(" + ") { it.customerName }.ifBlank { "بدون فائز" }
        val entry = WeeklyArchiveCorrectionEntry(
            id = "corr_${archive.weekId}_${archive.correctionCount + 1}_$nowMillis",
            correctedAtMillis = nowMillis,
            correctedByUid = actorUid.ifBlank { "mt_admin" },
            reason = cleanReason,
            previousWinnerSummary = prevSummary,
            previousTotalBytes = archive.totalWeeklyBytes,
            nextWinnerSummary = nextSummary,
            nextTotalBytes = liveComputation.totalWeeklyBytes
        )
        return archive.copy(
            totalWeeklyBytes = liveComputation.totalWeeklyBytes,
            totalWeeklyDownloadBytes = liveComputation.totalWeeklyDownloadBytes,
            totalWeeklyUploadBytes = liveComputation.totalWeeklyUploadBytes,
            activeConsumersCount = liveComputation.activeConsumersCount,
            isJointTie = liveComputation.isJointTie,
            winners = liveComputation.winners,
            top10 = liveComputation.top10,
            lastComputedAtMillis = nowMillis,
            correctionCount = archive.correctionCount + 1,
            correctionLogs = archive.correctionLogs + entry
        )
    }

    fun mergeWeeklyArchives(
        local: List<WeeklyTopConsumerArchiveRecord>,
        remote: List<WeeklyTopConsumerArchiveRecord>
    ): List<WeeklyTopConsumerArchiveRecord> {
        val byWeekId = mutableMapOf<String, WeeklyTopConsumerArchiveRecord>()
        for (rec in local + remote) {
            if (!YMD_REGEX.matches(rec.weekId)) continue
            val existing = byWeekId[rec.weekId]
            if (existing == null) {
                byWeekId[rec.weekId] = rec
                continue
            }
            if (rec.correctionCount > existing.correctionCount) {
                byWeekId[rec.weekId] = rec
            } else if (
                rec.correctionCount == existing.correctionCount &&
                rec.finalizedAtMillis < existing.finalizedAtMillis &&
                rec.finalizedAtMillis > 0L
            ) {
                byWeekId[rec.weekId] = rec
            }
        }
        return byWeekId.values.sortedByDescending { it.weekId }
    }

    // ─── Compact JSON Serialization (Room cache & Firestore payload parity) ───

    fun serializeArchiveToJson(record: WeeklyTopConsumerArchiveRecord): String {
        val obj = JSONObject()
        obj.put("weekId", record.weekId)
        obj.put("startYmd", record.startYmd)
        obj.put("endYmd", record.endYmd)
        obj.put("status", record.status.name)
        obj.put("totalWeeklyBytes", record.totalWeeklyBytes)
        obj.put("totalWeeklyDownloadBytes", record.totalWeeklyDownloadBytes)
        obj.put("totalWeeklyUploadBytes", record.totalWeeklyUploadBytes)
        obj.put("activeConsumersCount", record.activeConsumersCount)
        obj.put("isJointTie", record.isJointTie)
        obj.put("finalizedAtMillis", record.finalizedAtMillis)
        obj.put("finalizedByUid", record.finalizedByUid)
        obj.put("lastComputedAtMillis", record.lastComputedAtMillis)
        obj.put("correctionCount", record.correctionCount)

        val winnersArr = JSONArray()
        for (w in record.winners) {
            winnersArr.put(
                JSONObject().apply {
                    put("uid", w.uid)
                    put("customerName", w.customerName)
                    put("phone", w.phone)
                    put("avatarData", if (w.avatarData.length <= 24000) w.avatarData else "")
                    put("primaryVoucherCode", w.primaryVoucherCode)
                    put("primaryMaskedCode", w.primaryMaskedCode)
                    put("totalBytes", w.totalBytes)
                    put("downloadBytes", w.downloadBytes)
                    put("uploadBytes", w.uploadBytes)
                    put("hasDownloadUploadBreakdown", w.hasDownloadUploadBreakdown)
                    put("contributionPercent", w.contributionPercent)
                    put("lastActivityAtMillis", w.lastActivityAtMillis)
                }
            )
        }
        obj.put("winners", winnersArr)

        val top10Arr = JSONArray()
        for (t in record.top10) {
            val vArr = JSONArray()
            for (v in t.vouchers) {
                vArr.put(
                    JSONObject().apply {
                        put("voucherCode", v.voucherCode)
                        put("maskedCode", v.maskedCode)
                        put("packageName", v.packageName)
                        put("bytesUsed", v.bytesUsed)
                        put("downloadBytes", v.downloadBytes)
                        put("uploadBytes", v.uploadBytes)
                        put("lastUsedAtMillis", v.lastUsedAtMillis)
                    }
                )
            }
            val dArr = JSONArray()
            for (d in t.dailyBreakdown) {
                dArr.put(
                    JSONObject().apply {
                        put("dateYmd", d.dateYmd)
                        put("bytesUsed", d.bytesUsed)
                        put("downloadBytes", d.downloadBytes)
                        put("uploadBytes", d.uploadBytes)
                    }
                )
            }
            top10Arr.put(
                JSONObject().apply {
                    put("rank", t.rank)
                    put("uid", t.uid)
                    put("customerName", t.customerName)
                    put("phone", t.phone)
                    put("avatarData", "")
                    put("primaryVoucherCode", t.primaryVoucherCode)
                    put("primaryMaskedCode", t.primaryMaskedCode)
                    put("linkedVouchersCount", t.linkedVouchersCount)
                    put("totalBytes", t.totalBytes)
                    put("downloadBytes", t.downloadBytes)
                    put("uploadBytes", t.uploadBytes)
                    put("hasDownloadUploadBreakdown", t.hasDownloadUploadBreakdown)
                    put("contributionPercent", t.contributionPercent)
                    put("lastActivityAtMillis", t.lastActivityAtMillis)
                    put("vouchers", vArr)
                    put("dailyBreakdown", dArr)
                }
            )
        }
        obj.put("top10", top10Arr)

        val corrArr = JSONArray()
        for (c in record.correctionLogs) {
            corrArr.put(
                JSONObject().apply {
                    put("id", c.id)
                    put("correctedAtMillis", c.correctedAtMillis)
                    put("correctedByUid", c.correctedByUid)
                    put("reason", c.reason)
                    put("previousWinnerSummary", c.previousWinnerSummary)
                    put("previousTotalBytes", c.previousTotalBytes)
                    put("nextWinnerSummary", c.nextWinnerSummary)
                    put("nextTotalBytes", c.nextTotalBytes)
                }
            )
        }
        obj.put("correctionLogs", corrArr)
        return obj.toString()
    }

    fun deserializeArchiveFromJson(raw: String): WeeklyTopConsumerArchiveRecord? {
        if (raw.isBlank()) return null
        return runCatching {
            val obj = JSONObject(raw)
            val weekId = obj.optString("weekId").trim()
            if (!YMD_REGEX.matches(weekId)) return null

            val winners = mutableListOf<WeeklyWinnerEntry>()
            val wArr = obj.optJSONArray("winners") ?: JSONArray()
            for (i in 0 until wArr.length()) {
                val w = wArr.optJSONObject(i) ?: continue
                winners.add(
                    WeeklyWinnerEntry(
                        uid = w.optString("uid"),
                        customerName = w.optString("customerName"),
                        phone = w.optString("phone"),
                        avatarData = w.optString("avatarData"),
                        primaryVoucherCode = w.optString("primaryVoucherCode"),
                        primaryMaskedCode = w.optString("primaryMaskedCode", "—"),
                        totalBytes = max(0L, w.optLong("totalBytes", 0L)),
                        downloadBytes = max(0L, w.optLong("downloadBytes", 0L)),
                        uploadBytes = max(0L, w.optLong("uploadBytes", 0L)),
                        hasDownloadUploadBreakdown = w.optBoolean("hasDownloadUploadBreakdown", false),
                        contributionPercent = w.optDouble("contributionPercent", 0.0),
                        lastActivityAtMillis = max(0L, w.optLong("lastActivityAtMillis", 0L))
                    )
                )
            }

            val top10 = mutableListOf<WeeklyConsumerRankEntry>()
            val tArr = obj.optJSONArray("top10") ?: JSONArray()
            for (i in 0 until tArr.length()) {
                val t = tArr.optJSONObject(i) ?: continue
                val vouchers = mutableListOf<WeeklyConsumerVoucherDetail>()
                val vArr = t.optJSONArray("vouchers") ?: JSONArray()
                for (j in 0 until vArr.length()) {
                    val v = vArr.optJSONObject(j) ?: continue
                    vouchers.add(
                        WeeklyConsumerVoucherDetail(
                            voucherCode = v.optString("voucherCode"),
                            maskedCode = v.optString("maskedCode", "—"),
                            packageName = v.optString("packageName", "غير محددة"),
                            bytesUsed = max(0L, v.optLong("bytesUsed", 0L)),
                            downloadBytes = max(0L, v.optLong("downloadBytes", 0L)),
                            uploadBytes = max(0L, v.optLong("uploadBytes", 0L)),
                            lastUsedAtMillis = max(0L, v.optLong("lastUsedAtMillis", 0L))
                        )
                    )
                }
                val dailies = mutableListOf<WeeklyConsumerDailyDetail>()
                val dArr = t.optJSONArray("dailyBreakdown") ?: JSONArray()
                for (j in 0 until dArr.length()) {
                    val d = dArr.optJSONObject(j) ?: continue
                    dailies.add(
                        WeeklyConsumerDailyDetail(
                            dateYmd = d.optString("dateYmd"),
                            bytesUsed = max(0L, d.optLong("bytesUsed", 0L)),
                            downloadBytes = max(0L, d.optLong("downloadBytes", 0L)),
                            uploadBytes = max(0L, d.optLong("uploadBytes", 0L))
                        )
                    )
                }
                top10.add(
                    WeeklyConsumerRankEntry(
                        rank = t.optInt("rank", i + 1),
                        uid = t.optString("uid"),
                        customerName = t.optString("customerName"),
                        phone = t.optString("phone"),
                        avatarData = t.optString("avatarData"),
                        primaryVoucherCode = t.optString("primaryVoucherCode"),
                        primaryMaskedCode = t.optString("primaryMaskedCode", "—"),
                        linkedVouchersCount = t.optInt("linkedVouchersCount", 0),
                        totalBytes = max(0L, t.optLong("totalBytes", 0L)),
                        downloadBytes = max(0L, t.optLong("downloadBytes", 0L)),
                        uploadBytes = max(0L, t.optLong("uploadBytes", 0L)),
                        hasDownloadUploadBreakdown = t.optBoolean("hasDownloadUploadBreakdown", false),
                        contributionPercent = t.optDouble("contributionPercent", 0.0),
                        lastActivityAtMillis = max(0L, t.optLong("lastActivityAtMillis", 0L)),
                        vouchers = vouchers,
                        dailyBreakdown = dailies
                    )
                )
            }

            val corrLogs = mutableListOf<WeeklyArchiveCorrectionEntry>()
            val cArr = obj.optJSONArray("correctionLogs") ?: JSONArray()
            for (i in 0 until cArr.length()) {
                val c = cArr.optJSONObject(i) ?: continue
                corrLogs.add(
                    WeeklyArchiveCorrectionEntry(
                        id = c.optString("id"),
                        correctedAtMillis = max(0L, c.optLong("correctedAtMillis", 0L)),
                        correctedByUid = c.optString("correctedByUid"),
                        reason = c.optString("reason"),
                        previousWinnerSummary = c.optString("previousWinnerSummary"),
                        previousTotalBytes = max(0L, c.optLong("previousTotalBytes", 0L)),
                        nextWinnerSummary = c.optString("nextWinnerSummary"),
                        nextTotalBytes = max(0L, c.optLong("nextTotalBytes", 0L))
                    )
                )
            }

            WeeklyTopConsumerArchiveRecord(
                weekId = weekId,
                startYmd = obj.optString("startYmd", weekId),
                endYmd = obj.optString("endYmd", addDaysToYmd(weekId, 6)),
                status = WeeklyArchiveStatus.FINALIZED,
                totalWeeklyBytes = max(0L, obj.optLong("totalWeeklyBytes", 0L)),
                totalWeeklyDownloadBytes = max(0L, obj.optLong("totalWeeklyDownloadBytes", 0L)),
                totalWeeklyUploadBytes = max(0L, obj.optLong("totalWeeklyUploadBytes", 0L)),
                activeConsumersCount = max(0, obj.optInt("activeConsumersCount", top10.size)),
                isJointTie = obj.optBoolean("isJointTie", winners.size > 1),
                winners = winners,
                top10 = top10,
                finalizedAtMillis = max(0L, obj.optLong("finalizedAtMillis", 0L)),
                finalizedByUid = obj.optString("finalizedByUid", "system_auto"),
                lastComputedAtMillis = max(0L, obj.optLong("lastComputedAtMillis", 0L)),
                correctionCount = max(0, obj.optInt("correctionCount", corrLogs.size)),
                correctionLogs = corrLogs
            )
        }.getOrNull()
    }

    fun serializeArchiveListToJson(records: List<WeeklyTopConsumerArchiveRecord>): String {
        val arr = JSONArray()
        for (rec in records.sortedByDescending { it.weekId }) {
            arr.put(JSONObject(serializeArchiveToJson(rec)))
        }
        return arr.toString()
    }

    fun deserializeArchiveListFromJson(raw: String): List<WeeklyTopConsumerArchiveRecord> {
        if (raw.isBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            val list = mutableListOf<WeeklyTopConsumerArchiveRecord>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                deserializeArchiveFromJson(obj.toString())?.let { list.add(it) }
            }
            list.sortedByDescending { it.weekId }
        }.getOrDefault(emptyList())
    }
}
