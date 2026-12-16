package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.AdminGameWinnerRecord
import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.WheelWinnerDeliveryFilter
import com.nitro.hotspot.data.model.WheelWinnerStatusCounts
import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.LegacyMigrationCounts
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.data.model.MultiUseVoucherGroup
import com.nitro.hotspot.data.model.MultiUseVoucherParticipant
import com.nitro.hotspot.data.model.PrizeDeleteSummary
import com.nitro.hotspot.data.model.PrizeVoucherRecord
import com.nitro.hotspot.data.model.SyncRelayEnvelope
import com.nitro.hotspot.data.model.UsageComparisonMode
import com.nitro.hotspot.data.model.UsageComparisonResult
import com.nitro.hotspot.data.model.UsedVoucherRecord
import com.nitro.hotspot.data.model.UsedVoucherSessionRecord
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.data.model.WinnerCloudDeleteStatus
import com.nitro.hotspot.data.model.WinnerDualDeleteOutcome
import com.nitro.hotspot.data.model.WinnerDualDeleteResult
import com.nitro.hotspot.data.model.WinnerTombstoneRecord
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import org.json.JSONObject

/**
 * Pure Kotlin JVM-testable logic matching Web `hybridSyncLogic.ts` & `usageReorgLogic.ts`:
 * - 900 MB local DB cap & oldest-25% eligible cleanup plan (preserving protected entities)
 * - Sync relay idempotency, resetEpoch barrier, and TTL expiry checks
 * - Reset phrase guard & legacy migration integrity verification
 * - 4-mode Usage comparison & verified-login voucher deduplication by sessionId
 */
object HybridSyncMath {

    const val LOCAL_DB_MAX_BYTES: Long = 900L * 1024L * 1024L // 900 MB
    const val CLEANUP_TARGET_FRACTION: Double = 0.25
    const val DEFAULT_RELAY_TTL_HOURS: Int = 24
    const val RESET_CONFIRMATION_PHRASE: String = "RESET NITRO DATABASE"

    data class DbCapEvaluation(
        val totalBytes: Long,
        val maxBytes: Long,
        val percentUsed: Float,
        val nearLimit: Boolean,
        val overLimit: Boolean,
        val cleanupTargetBytes: Long
    )

    data class RelayAcceptanceDecision(
        val accept: Boolean,
        val reason: String? = null // "duplicate", "stale_epoch", "expired"
    )

    data class CleanupCandidateItem(
        val bucket: Bucket,
        val key: String,
        val sortMillis: Long,
        val estimatedBytes: Long,
        val usageBytes: Long,
        val usageSeconds: Long,
        val dateLabel: String,
        val voucherCode: String = ""
    ) {
        enum class Bucket { DAILY, SESSION, VOUCHER }
    }

    data class EligibleCleanupPlan(
        val dailyDatesToDelete: List<String>,
        val sessionIdsToDelete: List<String>,
        val usedVoucherIdsToDelete: List<String>,
        val estimatedFreedBytes: Long,
        val deletedRecordsCount: Int,
        val aggregatedTotalBytes: Long,
        val aggregatedTotalSeconds: Long,
        val aggregatedVouchersCount: Int,
        val aggregatedPeriodLabel: String
    )

    data class ResetValidationResult(
        val valid: Boolean,
        val error: String? = null
    )

    data class MigrationIntegrityCheck(
        val matched: Boolean,
        val mismatches: List<String>
    )

    data class VerifiedVoucherLoginOutcome(
        val updatedVouchers: List<UsedVoucherRecord>,
        val updatedSessions: List<UsedVoucherSessionRecord>,
        val recordedVoucher: UsedVoucherRecord,
        val recordedSession: UsedVoucherSessionRecord,
        val isDuplicateSession: Boolean
    )

    fun computeDbCapEvaluation(
        totalBytes: Long,
        maxBytes: Long = LOCAL_DB_MAX_BYTES
    ): DbCapEvaluation {
        val safeTotal = max(0L, totalBytes)
        val safeMax = max(1L, maxBytes)
        val rawPct = (safeTotal.toDouble() / safeMax.toDouble()) * 100.0
        val percentUsed = min(100f, ((rawPct * 10.0).roundToInt() / 10.0).toFloat())
        val overLimit = safeTotal >= safeMax
        val nearLimit = safeTotal >= (safeMax * 0.85).toLong()
        val cleanupTargetBytes = ceil(safeTotal * CLEANUP_TARGET_FRACTION).toLong()

        return DbCapEvaluation(
            totalBytes = safeTotal,
            maxBytes = safeMax,
            percentUsed = percentUsed,
            nearLimit = nearLimit,
            overLimit = overLimit,
            cleanupTargetBytes = cleanupTargetBytes
        )
    }

    fun shouldAcceptIncomingRelayEvent(
        event: SyncRelayEnvelope,
        activeResetEpoch: Long,
        processedEventIds: Set<String>,
        nowMillis: Long = System.currentTimeMillis()
    ): RelayAcceptanceDecision {
        if (event.eventId in processedEventIds) {
            return RelayAcceptanceDecision(accept = false, reason = "duplicate")
        }
        if (event.resetEpoch < activeResetEpoch) {
            return RelayAcceptanceDecision(accept = false, reason = "stale_epoch")
        }
        if (event.expiresAtMillis > 0L && event.expiresAtMillis <= nowMillis) {
            return RelayAcceptanceDecision(accept = false, reason = "expired")
        }
        return RelayAcceptanceDecision(accept = true)
    }

    fun buildOldest25PercentCleanupPlan(
        totalDbBytes: Long,
        activeVoucherCode: String?,
        dailyUsage: List<DailyUsagePoint>,
        usedVouchers: List<UsedVoucherRecord>,
        voucherSessions: List<UsedVoucherSessionRecord>,
        forceAtLeastOneIfEligible: Boolean = false
    ): EligibleCleanupPlan {
        val targetFreedBytes = ceil(max(0L, totalDbBytes) * CLEANUP_TARGET_FRACTION).toLong()
        val protectedVoucherCodes = buildSet {
            val activeClean = activeVoucherCode?.trim()?.uppercase(Locale.ROOT).orEmpty()
            if (activeClean.isNotEmpty()) add(activeClean)
            for (v in usedVouchers) {
                if (v.status == UsedVoucherStatus.ACTIVE) {
                    val codeUpper = v.voucherCode.trim().uppercase(Locale.ROOT)
                    if (codeUpper.isNotEmpty()) add(codeUpper)
                }
            }
            for (sess in voucherSessions) {
                if (sess.endedAtMillis == null) {
                    val codeUpper = sess.voucherCode.trim().uppercase(Locale.ROOT)
                    if (codeUpper.isNotEmpty()) add(codeUpper)
                }
            }
        }
        val candidates = mutableListOf<CleanupCandidateItem>()

        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }

        for (row in dailyUsage) {
            val codeUpper = row.voucherCode.trim().uppercase(Locale.ROOT)
            if (codeUpper.isNotEmpty() && codeUpper in protectedVoucherCodes) {
                continue // Never delete daily usage of active voucher / open session
            }
            val sortMs = runCatching { sdf.parse(row.date)?.time ?: 0L }.getOrDefault(0L)
            candidates += CleanupCandidateItem(
                bucket = CleanupCandidateItem.Bucket.DAILY,
                key = row.date,
                sortMillis = sortMs,
                estimatedBytes = 256L + row.voucherCode.length * 2L,
                usageBytes = max(0L, row.bytesUsed),
                usageSeconds = max(0L, row.secondsUsed),
                dateLabel = row.date,
                voucherCode = codeUpper
            )
        }

        for (sess in voucherSessions) {
            val codeUpper = sess.voucherCode.trim().uppercase(Locale.ROOT)
            if (sess.endedAtMillis == null || (codeUpper.isNotEmpty() && codeUpper in protectedVoucherCodes)) {
                continue // Never delete active session or sessions of active voucher
            }
            candidates += CleanupCandidateItem(
                bucket = CleanupCandidateItem.Bucket.SESSION,
                key = sess.sessionId,
                sortMillis = sess.loginAtMillis,
                estimatedBytes = 256L,
                usageBytes = max(0L, sess.bytesUsed),
                usageSeconds = max(0L, sess.durationSeconds),
                dateLabel = sdf.format(Date(sess.loginAtMillis)),
                voucherCode = codeUpper
            )
        }

        for (v in usedVouchers) {
            val codeUpper = v.voucherCode.trim().uppercase(Locale.ROOT)
            if (v.status == UsedVoucherStatus.ACTIVE || (codeUpper.isNotEmpty() && codeUpper in protectedVoucherCodes)) {
                continue // Never delete currently active voucher
            }
            val sortMs = if (v.lastUsedAtMillis > 0L) v.lastUsedAtMillis else v.firstLoginAtMillis
            candidates += CleanupCandidateItem(
                bucket = CleanupCandidateItem.Bucket.VOUCHER,
                key = v.id,
                sortMillis = sortMs,
                estimatedBytes = 320L,
                usageBytes = max(0L, v.totalBytesUsed),
                usageSeconds = 0L,
                dateLabel = sdf.format(Date(sortMs)),
                voucherCode = codeUpper
            )
        }

        candidates.sortBy { it.sortMillis }

        val dailyDates = mutableListOf<String>()
        val sessionIds = mutableListOf<String>()
        val voucherIds = mutableListOf<String>()
        var freedBytes = 0L
        var aggVouchers = 0
        var oldestDate = ""
        var newestDate = ""

        val dailyBytesByVoucher = linkedMapOf<String, Long>()
        val voucherBytesByVoucher = linkedMapOf<String, Long>()
        val sessionBytesByVoucher = linkedMapOf<String, Long>()
        val dailySecondsByVoucher = linkedMapOf<String, Long>()
        val sessionSecondsByVoucher = linkedMapOf<String, Long>()
        val affectedVoucherKeys = linkedSetOf<String>()

        for (item in candidates) {
            val reached = freedBytes >= targetFreedBytes
            if (reached) {
                val pickedAny = dailyDates.isNotEmpty() || sessionIds.isNotEmpty() || voucherIds.isNotEmpty()
                if (!forceAtLeastOneIfEligible || pickedAny) break
            }
            val groupKey = item.voucherCode.ifBlank { "__anon_${item.bucket.name}_${item.key}" }
            affectedVoucherKeys += groupKey
            when (item.bucket) {
                CleanupCandidateItem.Bucket.DAILY -> {
                    dailyDates += item.key
                    dailyBytesByVoucher[groupKey] = (dailyBytesByVoucher[groupKey] ?: 0L) + item.usageBytes
                    dailySecondsByVoucher[groupKey] = (dailySecondsByVoucher[groupKey] ?: 0L) + item.usageSeconds
                }
                CleanupCandidateItem.Bucket.SESSION -> {
                    sessionIds += item.key
                    sessionBytesByVoucher[groupKey] = (sessionBytesByVoucher[groupKey] ?: 0L) + item.usageBytes
                    sessionSecondsByVoucher[groupKey] = (sessionSecondsByVoucher[groupKey] ?: 0L) + item.usageSeconds
                }
                CleanupCandidateItem.Bucket.VOUCHER -> {
                    voucherIds += item.key
                    aggVouchers += 1
                    voucherBytesByVoucher[groupKey] = max(voucherBytesByVoucher[groupKey] ?: 0L, item.usageBytes)
                }
            }
            freedBytes += item.estimatedBytes
            if (oldestDate.isEmpty()) oldestDate = item.dateLabel
            newestDate = item.dateLabel
        }

        val aggBytes = affectedVoucherKeys.sumOf { key ->
            maxOf(
                dailyBytesByVoucher[key] ?: 0L,
                voucherBytesByVoucher[key] ?: 0L,
                sessionBytesByVoucher[key] ?: 0L
            )
        }
        val aggSeconds = affectedVoucherKeys.sumOf { key ->
            maxOf(
                dailySecondsByVoucher[key] ?: 0L,
                sessionSecondsByVoucher[key] ?: 0L
            )
        }

        val count = dailyDates.size + sessionIds.size + voucherIds.size
        val label = if (oldestDate.isNotEmpty() && newestDate.isNotEmpty()) {
            "$oldestDate → $newestDate"
        } else {
            "ملخص تاريخي"
        }

        return EligibleCleanupPlan(
            dailyDatesToDelete = dailyDates,
            sessionIdsToDelete = sessionIds,
            usedVoucherIdsToDelete = voucherIds,
            estimatedFreedBytes = freedBytes,
            deletedRecordsCount = count,
            aggregatedTotalBytes = aggBytes,
            aggregatedTotalSeconds = aggSeconds,
            aggregatedVouchersCount = aggVouchers,
            aggregatedPeriodLabel = label
        )
    }

    fun validateResetConfirmation(
        typedPhrase: String,
        reauthVerified: Boolean,
        warningAcknowledged: Boolean
    ): ResetValidationResult {
        if (!warningAcknowledged) {
            return ResetValidationResult(false, "يجب الإقرار بفهم مخاطر تصفير قاعدة البيانات أولاً.")
        }
        if (!reauthVerified) {
            return ResetValidationResult(false, "يجب إعادة التحقق من حساب المدير MT قبل التصفير.")
        }
        if (typedPhrase.trim() != RESET_CONFIRMATION_PHRASE) {
            return ResetValidationResult(
                false,
                "اكتب عبارة التأكيد الدقيقة ($RESET_CONFIRMATION_PHRASE) للمتابعة."
            )
        }
        return ResetValidationResult(true)
    }

    fun verifyLegacyMigrationIntegrity(
        pre: LegacyMigrationCounts,
        postLocal: LegacyMigrationCounts
    ): MigrationIntegrityCheck {
        val mismatches = mutableListOf<String>()
        if (postLocal.users < pre.users) {
            mismatches += "عدد العملاء (${postLocal.users} < ${pre.users})"
        }
        if (postLocal.gameWinners < pre.gameWinners) {
            mismatches += "الفائزون (${postLocal.gameWinners} < ${pre.gameWinners})"
        }
        if (postLocal.chatThreads < pre.chatThreads) {
            mismatches += "محادثات الدعم (${postLocal.chatThreads} < ${pre.chatThreads})"
        }
        if (postLocal.chatMessages < pre.chatMessages) {
            mismatches += "رسائل الدعم (${postLocal.chatMessages} < ${pre.chatMessages})"
        }
        return MigrationIntegrityCheck(matched = mismatches.isEmpty(), mismatches = mismatches)
    }

    fun maskUsedVoucherCode(code: String): String {
        val clean = code.trim()
        if (clean.isEmpty()) return "••••"
        if (clean.length <= 4) return "•••• $clean"
        return "•••• ${clean.takeLast(4)}"
    }

    fun recordVerifiedLoginVoucher(
        existingVouchers: List<UsedVoucherRecord>,
        existingSessions: List<UsedVoucherSessionRecord>,
        voucherCode: String,
        speedProfile: String,
        packageName: String = "",
        sessionId: String,
        bytesIn: Long = 0L,
        bytesOut: Long = 0L,
        remainBytes: Long = 0L,
        nowMillis: Long = System.currentTimeMillis(),
        hasDataQuota: Boolean? = null
    ): VerifiedVoucherLoginOutcome {
        val cleanCode = HotspotLogic.normalizeCardInput(
            voucherCode,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim()

        val dupSession = existingSessions.firstOrNull { it.sessionId == sessionId }
        val existingVoucher = existingVouchers.firstOrNull { it.voucherCode == cleanCode }

        if (dupSession != null && existingVoucher != null) {
            return VerifiedVoucherLoginOutcome(
                updatedVouchers = existingVouchers,
                updatedSessions = existingSessions,
                recordedVoucher = existingVoucher,
                recordedSession = dupSession,
                isDuplicateSession = true
            )
        }

        val dl = max(0L, bytesOut)
        val ul = max(0L, bytesIn)
        val total = dl + ul
        val safeRemain = max(0L, remainBytes)
        val resolvedHasQuota = if (safeRemain > 0L) true else (hasDataQuota ?: false)

        val nextSession = UsedVoucherSessionRecord(
            sessionId = sessionId,
            voucherCode = cleanCode,
            speedProfile = speedProfile.ifBlank { "افتراضي" },
            loginAtMillis = nowMillis,
            endedAtMillis = null,
            bytesUsed = total,
            downloadBytes = dl,
            uploadBytes = ul,
            durationSeconds = 0L
        )

        val status = if (resolvedHasQuota && safeRemain == 0L && total > 0L) {
            UsedVoucherStatus.EXHAUSTED
        } else {
            UsedVoucherStatus.ACTIVE
        }

        val nextVoucher = if (existingVoucher != null) {
            existingVoucher.copy(
                speedProfile = speedProfile.ifBlank { existingVoucher.speedProfile },
                packageName = packageName.ifBlank { existingVoucher.packageName },
                status = status,
                lastUsedAtMillis = max(existingVoucher.lastUsedAtMillis, nowMillis),
                totalBytesUsed = max(existingVoucher.totalBytesUsed, total),
                downloadBytesUsed = max(existingVoucher.downloadBytesUsed, dl),
                uploadBytesUsed = max(existingVoucher.uploadBytesUsed, ul),
                remainBytes = safeRemain,
                sessionsCount = existingVoucher.sessionsCount + if (dupSession == null) 1 else 0
            )
        } else {
            UsedVoucherRecord(
                id = "uv_${UsageAnalyticsMath.sanitizeVoucherDocId(cleanCode)}",
                voucherCode = cleanCode,
                maskedCode = maskUsedVoucherCode(cleanCode),
                packageName = packageName.ifBlank { speedProfile.ifBlank { "باقة نيترو" } },
                speedProfile = speedProfile.ifBlank { "افتراضي" },
                status = status,
                firstLoginAtMillis = nowMillis,
                lastUsedAtMillis = nowMillis,
                totalBytesUsed = total,
                downloadBytesUsed = dl,
                uploadBytesUsed = ul,
                remainBytes = safeRemain,
                sessionsCount = 1
            )
        }

        val updatedVouchers = listOf(nextVoucher) + existingVouchers
            .filter { it.voucherCode != cleanCode }
            .map { if (it.status == UsedVoucherStatus.ACTIVE) it.copy(status = UsedVoucherStatus.ENDED) else it }

        val updatedSessions = if (dupSession != null) {
            existingSessions
        } else {
            listOf(nextSession) + existingSessions
        }

        return VerifiedVoucherLoginOutcome(
            updatedVouchers = updatedVouchers,
            updatedSessions = updatedSessions,
            recordedVoucher = nextVoucher,
            recordedSession = nextSession,
            isDuplicateSession = dupSession != null
        )
    }

    fun computeUnifiedUsageComparison(
        records: List<DailyUsagePoint>,
        mode: UsageComparisonMode,
        dayA: String? = null,
        dayB: String? = null,
        monthA: String? = null,
        monthB: String? = null,
        customRangeA: Pair<String, String>? = null,
        customRangeB: Pair<String, String>? = null,
        nowMillis: Long = System.currentTimeMillis()
    ): UsageComparisonResult {
        val cal = Calendar.getInstance().apply { timeInMillis = nowMillis }
        val ymFmt = SimpleDateFormat("yyyy-MM", Locale.US)

        val (groupA, groupB, labelA, labelB) = when (mode) {
            UsageComparisonMode.DAY_VS_DAY -> {
                val dA = dayA?.takeIf { it.isNotBlank() } ?: UsageAnalyticsMath.formatDateYmd(nowMillis)
                val dB = dayB?.takeIf { it.isNotBlank() } ?: UsageAnalyticsMath.dateYmdDaysAgo(1, nowMillis)
                Quadruple(
                    records.filter { it.date == dA },
                    records.filter { it.date == dB },
                    dA,
                    dB
                )
            }
            UsageComparisonMode.WEEK_VS_WEEK -> {
                val startA = UsageAnalyticsMath.dateYmdDaysAgo(6, nowMillis)
                val endA = UsageAnalyticsMath.formatDateYmd(nowMillis)
                val startB = UsageAnalyticsMath.dateYmdDaysAgo(13, nowMillis)
                val endB = UsageAnalyticsMath.dateYmdDaysAgo(7, nowMillis)
                Quadruple(
                    records.filter { it.date in startA..endA },
                    records.filter { it.date in startB..endB },
                    "$startA → $endA",
                    "$startB → $endB"
                )
            }
            UsageComparisonMode.MONTH_VS_MONTH -> {
                val curYm = ymFmt.format(cal.time)
                val prevCal = Calendar.getInstance().apply {
                    timeInMillis = nowMillis
                    add(Calendar.MONTH, -1)
                }
                val prevYm = ymFmt.format(prevCal.time)
                val mA = monthA?.takeIf { it.isNotBlank() } ?: curYm
                val mB = monthB?.takeIf { it.isNotBlank() } ?: prevYm
                Quadruple(
                    records.filter { it.date.startsWith(mA) },
                    records.filter { it.date.startsWith(mB) },
                    "شهر $mA",
                    "شهر $mB"
                )
            }
            UsageComparisonMode.CUSTOM -> {
                val sA = customRangeA?.first?.takeIf { it.isNotBlank() } ?: UsageAnalyticsMath.dateYmdDaysAgo(6, nowMillis)
                val eA = customRangeA?.second?.takeIf { it.isNotBlank() } ?: UsageAnalyticsMath.formatDateYmd(nowMillis)
                val sB = customRangeB?.first?.takeIf { it.isNotBlank() } ?: UsageAnalyticsMath.dateYmdDaysAgo(13, nowMillis)
                val eB = customRangeB?.second?.takeIf { it.isNotBlank() } ?: UsageAnalyticsMath.dateYmdDaysAgo(7, nowMillis)
                val minA = minOf(sA, eA)
                val maxA = maxOf(sA, eA)
                val minB = minOf(sB, eB)
                val maxB = maxOf(sB, eB)
                Quadruple(
                    records.filter { it.date in minA..maxA },
                    records.filter { it.date in minB..maxB },
                    "$minA → $maxA",
                    "$minB → $maxB"
                )
            }
        }

        val bytesA = groupA.sumOf { max(0L, it.bytesUsed) }
        val bytesB = groupB.sumOf { max(0L, it.bytesUsed) }
        val dlA = groupA.sumOf { max(0L, it.downloadBytes) }
        val dlB = groupB.sumOf { max(0L, it.downloadBytes) }
        val ulA = groupA.sumOf { max(0L, it.uploadBytes) }
        val ulB = groupB.sumOf { max(0L, it.uploadBytes) }
        val secA = groupA.sumOf { max(0L, it.secondsUsed) }
        val secB = groupB.sumOf { max(0L, it.secondsUsed) }

        val deltaBytes = bytesA - bytesB
        val deltaPercent: Int? = when {
            bytesB > 0L -> ((deltaBytes.toDouble() / bytesB.toDouble()) * 100.0).roundToInt()
            bytesA > 0L -> 100
            else -> null
        }
        val maxVal = max(1L, max(bytesA, bytesB))
        val ratioA = if (bytesA == 0L) 4 else max(8, ((bytesA.toDouble() / maxVal) * 100.0).roundToInt())
        val ratioB = if (bytesB == 0L) 4 else max(8, ((bytesB.toDouble() / maxVal) * 100.0).roundToInt())

        val summary = when {
            bytesA == 0L && bytesB == 0L -> "لا توجد بيانات استهلاك مسجلة في الفترتين المختارتين"
            deltaBytes == 0L -> "استهلاك متطابق في البيانات بين الفترتين"
            deltaBytes < 0L -> "انخفاض الاستهلاك بنسبة ${abs(deltaPercent ?: 0)}% مقارنة بالفترة الثانية"
            else -> "ارتفاع الاستهلاك بنسبة +${deltaPercent ?: 0}% مقارنة بالفترة الثانية"
        }

        return UsageComparisonResult(
            mode = mode,
            labelA = labelA,
            labelB = labelB,
            bytesA = bytesA,
            bytesB = bytesB,
            downloadBytesA = dlA,
            downloadBytesB = dlB,
            uploadBytesA = ulA,
            uploadBytesB = ulB,
            secondsA = secA,
            secondsB = secB,
            deltaBytes = deltaBytes,
            deltaPercent = deltaPercent,
            deltaSeconds = secA - secB,
            ratioBarA = ratioA,
            ratioBarB = ratioB,
            isSavingBytes = deltaBytes <= 0L,
            summaryTextAr = summary
        )
    }

    private fun normalizeVoucherLookupKey(rawCode: String): String {
        return HotspotLogic.normalizeCardInput(
            rawCode,
            NormalizeInputOptions(removeWhiteSpaces = true, toArabicNumbers = true)
        ).trim().uppercase()
    }

    private fun roundToOneDecimal(value: Double): Double {
        return ((value * 10.0).roundToInt()) / 10.0
    }

    fun formatSecondsToArabicDuration(secondsInput: Long): String {
        val totalSec = max(0L, secondsInput)
        if (totalSec == 0L) return "0 د"
        val days = totalSec / 86400L
        val hours = (totalSec % 86400L) / 3600L
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        val parts = mutableListOf<String>()
        if (days > 0L) parts += "${days} ي"
        if (hours > 0L) parts += "${hours} س"
        if (mins > 0L) parts += "${mins} د"
        if (parts.isEmpty() && secs > 0L) parts += "${secs} ث"
        return parts.joinToString(" ")
    }

    fun buildCustomerVouchersSummary(
        customer: LocalCustomerRecord,
        customerVouchers: List<CustomerVoucherUsageRecord>
    ): List<CustomerVoucherUsageRecord> {
        val byCode = linkedMapOf<String, CustomerVoucherUsageRecord>()

        for (item in customerVouchers) {
            if (item.uid != customer.uid) continue
            val code = normalizeVoucherLookupKey(item.voucherCode)
            if (code.isEmpty() || code == "—") continue
            val prev = byCode[code]
            if (prev == null) {
                byCode[code] = item.copy(
                    voucherCode = code,
                    maskedCode = item.maskedCode.ifBlank { maskUsedVoucherCode(code) }
                )
            } else {
                byCode[code] = prev.copy(
                    packageName = item.packageName.ifBlank { prev.packageName },
                    speedProfile = item.speedProfile.ifBlank { prev.speedProfile },
                    status = if (item.status == UsedVoucherStatus.ACTIVE || prev.status == UsedVoucherStatus.ACTIVE) {
                        UsedVoucherStatus.ACTIVE
                    } else {
                        item.status
                    },
                    bytesUsed = max(prev.bytesUsed, item.bytesUsed),
                    downloadBytes = max(prev.downloadBytes, item.downloadBytes),
                    uploadBytes = max(prev.uploadBytes, item.uploadBytes),
                    secondsUsed = max(prev.secondsUsed, item.secondsUsed),
                    remainBytes = item.remainBytes,
                    sessionsCount = max(prev.sessionsCount, item.sessionsCount),
                    firstLoginAtMillis = when {
                        prev.firstLoginAtMillis > 0L && item.firstLoginAtMillis > 0L ->
                            min(prev.firstLoginAtMillis, item.firstLoginAtMillis)
                        prev.firstLoginAtMillis > 0L -> prev.firstLoginAtMillis
                        else -> item.firstLoginAtMillis
                    },
                    lastUsedAtMillis = max(prev.lastUsedAtMillis, item.lastUsedAtMillis)
                )
            }
        }

        val activeCode = normalizeVoucherLookupKey(customer.activeVoucher)
        if (activeCode.isNotEmpty() && activeCode != "—" && !byCode.containsKey(activeCode)) {
            val ts = max(customer.lastSyncedAtMillis, customer.createdAtMillis)
            byCode[activeCode] = CustomerVoucherUsageRecord(
                id = "${customer.uid}__$activeCode",
                uid = customer.uid,
                customerName = customer.fullName,
                voucherCode = activeCode,
                maskedCode = maskUsedVoucherCode(activeCode),
                packageName = "الكرت النشط",
                speedProfile = "—",
                status = UsedVoucherStatus.ACTIVE,
                bytesUsed = max(0L, customer.bytesUsedTotal),
                downloadBytes = 0L,
                uploadBytes = 0L,
                secondsUsed = 0L,
                remainBytes = max(0L, customer.remainBytesTotal),
                sessionsCount = max(1, customer.usedVouchersCount),
                firstLoginAtMillis = if (customer.createdAtMillis > 0L) customer.createdAtMillis else ts,
                lastUsedAtMillis = ts
            )
        }

        return byCode.values.sortedWith(
            compareByDescending<CustomerVoucherUsageRecord> { it.status == UsedVoucherStatus.ACTIVE }
                .thenByDescending { it.lastUsedAtMillis }
        )
    }

    fun computeMultiUseVouchers(
        customers: List<LocalCustomerRecord>,
        customerVouchers: List<CustomerVoucherUsageRecord>,
        searchQuery: String = ""
    ): List<MultiUseVoucherGroup> {
        val activeCustomers = customers.filter { !it.isDeleted }
        data class MutableGroup(
            var packageName: String,
            val maskedCode: String,
            val byUid: LinkedHashMap<String, MultiUseVoucherParticipant> = linkedMapOf()
        )
        val byVoucher = linkedMapOf<String, MutableGroup>()

        for (cust in activeCustomers) {
            val vouchers = buildCustomerVouchersSummary(cust, customerVouchers)
            for (v in vouchers) {
                val code = normalizeVoucherLookupKey(v.voucherCode)
                if (code.isEmpty() || code == "—") continue
                val group = byVoucher.getOrPut(code) {
                    val pkg = when {
                        v.packageName.isNotBlank() && v.packageName != "غير محددة" -> v.packageName
                        v.speedProfile.isNotBlank() && v.speedProfile != "—" -> v.speedProfile
                        else -> "غير محددة"
                    }
                    MutableGroup(
                        packageName = pkg,
                        maskedCode = v.maskedCode.ifBlank { maskUsedVoucherCode(code) }
                    )
                }
                if ((group.packageName == "غير محددة" || group.packageName == "الكرت النشط") &&
                    v.packageName.isNotBlank() &&
                    v.packageName != "غير محددة"
                ) {
                    group.packageName = v.packageName
                }

                val prev = group.byUid[cust.uid]
                group.byUid[cust.uid] = MultiUseVoucherParticipant(
                    uid = cust.uid,
                    customerName = cust.fullName.ifBlank { v.customerName.ifBlank { "مشترك" } },
                    phone = cust.phone,
                    bytesUsed = max(prev?.bytesUsed ?: 0L, max(0L, v.bytesUsed)),
                    secondsUsed = max(prev?.secondsUsed ?: 0L, max(0L, v.secondsUsed)),
                    bytesPercent = 0.0,
                    secondsPercent = 0.0,
                    sessionsCount = max(prev?.sessionsCount ?: 0, max(0, v.sessionsCount)),
                    lastUsedAtMillis = max(prev?.lastUsedAtMillis ?: 0L, v.lastUsedAtMillis)
                )
            }
        }

        val q = searchQuery.trim().lowercase()
        val result = mutableListOf<MultiUseVoucherGroup>()

        for ((voucherCode, group) in byVoucher) {
            if (group.byUid.size < 2) continue
            val rawParticipants = group.byUid.values.toList()
            val totalBytes = rawParticipants.sumOf { it.bytesUsed }
            val totalSeconds = rawParticipants.sumOf { it.secondsUsed }

            val participants = rawParticipants.map { p ->
                p.copy(
                    bytesPercent = if (totalBytes > 0L) {
                        roundToOneDecimal((p.bytesUsed.toDouble() / totalBytes.toDouble()) * 100.0)
                    } else {
                        0.0
                    },
                    secondsPercent = if (totalSeconds > 0L) {
                        roundToOneDecimal((p.secondsUsed.toDouble() / totalSeconds.toDouble()) * 100.0)
                    } else {
                        0.0
                    }
                )
            }.sortedWith(
                compareByDescending<MultiUseVoucherParticipant> { it.bytesUsed }
                    .thenByDescending { it.secondsUsed }
            )

            if (q.isNotEmpty()) {
                val matchesVoucher = voucherCode.lowercase().contains(q) ||
                    group.maskedCode.lowercase().contains(q) ||
                    group.packageName.lowercase().contains(q)
                val matchesParticipant = participants.any {
                    it.customerName.lowercase().contains(q) ||
                        it.phone.lowercase().contains(q) ||
                        it.uid.lowercase().contains(q)
                }
                if (!matchesVoucher && !matchesParticipant) continue
            }

            result += MultiUseVoucherGroup(
                voucherCode = voucherCode,
                maskedCode = group.maskedCode,
                packageName = group.packageName,
                totalBytesUsed = totalBytes,
                totalSecondsUsed = totalSeconds,
                participantsCount = participants.size,
                participants = participants
            )
        }

        return result.sortedWith(
            compareByDescending<MultiUseVoucherGroup> { it.participantsCount }
                .thenByDescending { it.totalBytesUsed }
        )
    }

    fun summarizePrizeDeletionTargets(
        prizes: List<PrizeVoucherRecord>,
        targetIds: Collection<String>
    ): PrizeDeleteSummary {
        val idSet = targetIds.toSet()
        val matched = prizes.filter { it.id in idSet }
        var availableOrDisabled = 0
        var distributed = 0
        for (p in matched) {
            if (p.status == "AVAILABLE" || p.status == "DISABLED" || p.status == "RESERVED") {
                availableOrDisabled += 1
            } else {
                distributed += 1
            }
        }
        return PrizeDeleteSummary(
            total = matched.size,
            availableOrDisabled = availableOrDisabled,
            distributed = distributed,
            ids = matched.map { it.id }
        )
    }

    data class MergedDailyBreakdown(
        val json: String,
        val bytesUsed: Long,
        val secondsUsed: Long,
        val downloadBytes: Long,
        val uploadBytes: Long
    )

    fun mergeDailyBreakdownJson(
        existingJson: String,
        dateKey: String?,
        bytesUsed: Long,
        secondsUsed: Long,
        downloadBytes: Long,
        uploadBytes: Long
    ): MergedDailyBreakdown {
        val root = runCatching {
            if (existingJson.isBlank()) JSONObject() else JSONObject(existingJson)
        }.getOrElse { JSONObject() }

        if (!dateKey.isNullOrBlank()) {
            val prev = root.optJSONObject(dateKey)
            val nextBytes = max(prev?.optLong("bytesUsed", 0L) ?: 0L, max(0L, bytesUsed))
            val nextSecs = max(prev?.optLong("secondsUsed", 0L) ?: 0L, max(0L, secondsUsed))
            val nextDl = max(prev?.optLong("dl", 0L) ?: 0L, max(0L, downloadBytes))
            val nextUl = max(prev?.optLong("ul", 0L) ?: 0L, max(0L, uploadBytes))
            root.put(
                dateKey,
                JSONObject().apply {
                    put("bytesUsed", nextBytes)
                    put("secondsUsed", nextSecs)
                    put("dl", nextDl)
                    put("ul", nextUl)
                }
            )
        }

        var sumBytes = 0L
        var sumSecs = 0L
        var sumDl = 0L
        var sumUl = 0L
        val keys = root.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val entry = root.optJSONObject(k) ?: continue
            sumBytes += max(0L, entry.optLong("bytesUsed", 0L))
            sumSecs += max(0L, entry.optLong("secondsUsed", 0L))
            sumDl += max(0L, entry.optLong("dl", 0L))
            sumUl += max(0L, entry.optLong("ul", 0L))
        }

        return MergedDailyBreakdown(
            json = root.toString(),
            bytesUsed = sumBytes,
            secondsUsed = sumSecs,
            downloadBytes = sumDl,
            uploadBytes = sumUl
        )
    }

    data class WheelWinnerSummaryItem(
        val winner: AdminGameWinnerRecord,
        val priorWinsCount: Int
    )

    fun normalizeWinnerDeliveryStatus(winner: AdminGameWinnerRecord): String {
        val raw = winner.deliveryStatus.trim().uppercase()
        return when (raw) {
            "ASSIGNED", "DELIVERED", "REDEEMED", "OUT_OF_STOCK", "PENDING_ASSIGNMENT" -> raw
            else -> if (winner.freeVoucher.isNotBlank()) "ASSIGNED" else "OUT_OF_STOCK"
        }
    }

    fun winnerDeliveryStatusArabicLabel(statusRaw: String): String {
        return when (statusRaw.trim().uppercase()) {
            "ASSIGNED" -> "مخصص"
            "DELIVERED" -> "تم التسليم"
            "REDEEMED" -> "تم التفعيل"
            "OUT_OF_STOCK" -> "نفذ المخزون"
            "PENDING_ASSIGNMENT" -> "قيد التخصيص"
            else -> "مخصص"
        }
    }

    private val YMD_REGEX = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$")

    fun parseLocalYmdStartMillis(
        ymd: String,
        timeZone: TimeZone = TimeZone.getDefault()
    ): Long? {
        val m = YMD_REGEX.matchEntire(ymd.trim()) ?: return null
        val year = m.groupValues[1].toIntOrNull() ?: return null
        val month = m.groupValues[2].toIntOrNull() ?: return null
        val day = m.groupValues[3].toIntOrNull() ?: return null
        if (month !in 1..12 || day !in 1..31) return null

        val cal = Calendar.getInstance(timeZone).apply {
            isLenient = false
            clear()
            set(year, month - 1, day, 0, 0, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return runCatching { cal.timeInMillis }.getOrNull()
    }

    fun parseLocalYmdEndMillis(
        ymd: String,
        timeZone: TimeZone = TimeZone.getDefault()
    ): Long? {
        val m = YMD_REGEX.matchEntire(ymd.trim()) ?: return null
        val year = m.groupValues[1].toIntOrNull() ?: return null
        val month = m.groupValues[2].toIntOrNull() ?: return null
        val day = m.groupValues[3].toIntOrNull() ?: return null
        if (month !in 1..12 || day !in 1..31) return null

        val cal = Calendar.getInstance(timeZone).apply {
            isLenient = false
            clear()
            set(year, month - 1, day, 23, 59, 59)
            set(Calendar.MILLISECOND, 999)
        }
        return runCatching { cal.timeInMillis }.getOrNull()
    }

    fun mergeWinnerTombstones(
        existing: List<WinnerTombstoneRecord>,
        incoming: List<WinnerTombstoneRecord>
    ): List<WinnerTombstoneRecord> {
        val map = LinkedHashMap<String, WinnerTombstoneRecord>()
        fun ingest(list: List<WinnerTombstoneRecord>) {
            for (item in list) {
                val id = item.winId.trim()
                if (id.isEmpty()) continue
                val prev = map[id]
                if (prev == null) {
                    map[id] = item.copy(winId = id)
                    continue
                }
                val nextStatus = when {
                    prev.cloudDeleteStatus == WinnerCloudDeleteStatus.DONE ||
                        item.cloudDeleteStatus == WinnerCloudDeleteStatus.DONE -> WinnerCloudDeleteStatus.DONE
                    item.cloudDeleteStatus == WinnerCloudDeleteStatus.FAILED &&
                        prev.cloudDeleteStatus == WinnerCloudDeleteStatus.PENDING -> WinnerCloudDeleteStatus.FAILED
                    else -> item.cloudDeleteStatus
                }
                val maxAttempt = maxOf(prev.lastAttemptMillis ?: 0L, item.lastAttemptMillis ?: 0L)
                map[id] = WinnerTombstoneRecord(
                    winId = id,
                    deletedAtMillis = max(prev.deletedAtMillis, item.deletedAtMillis),
                    deletedByUid = item.deletedByUid.ifBlank { prev.deletedByUid },
                    cloudDeleteStatus = nextStatus,
                    attempts = max(prev.attempts, item.attempts),
                    lastAttemptMillis = if (maxAttempt > 0L) maxAttempt else null,
                    lastError = if (nextStatus == WinnerCloudDeleteStatus.DONE) null else (item.lastError ?: prev.lastError)
                )
            }
        }
        ingest(existing)
        ingest(incoming)
        return map.values.sortedByDescending { it.deletedAtMillis }
    }

    fun dedupeWinnersById(
        winners: List<AdminGameWinnerRecord>,
        tombstoneIds: Set<String> = emptySet()
    ): List<AdminGameWinnerRecord> {
        val cleanDead = tombstoneIds.map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        val map = LinkedHashMap<String, AdminGameWinnerRecord>()
        for (w in winners) {
            val id = w.id.trim()
            if (id.isEmpty() || id in cleanDead) continue
            val prev = map[id]
            if (prev == null) {
                map[id] = w.copy(id = id)
                continue
            }
            map[id] = prev.copy(
                uid = w.uid.ifBlank { prev.uid },
                userName = w.userName.ifBlank { prev.userName },
                userPhone = w.userPhone.ifBlank { prev.userPhone },
                sourceVoucher = w.sourceVoucher.ifBlank { prev.sourceVoucher },
                sourceProfile = w.sourceProfile.ifBlank { prev.sourceProfile },
                freeVoucher = w.freeVoucher.ifBlank { prev.freeVoucher },
                prizeProfile = w.prizeProfile.ifBlank { prev.prizeProfile },
                deliveryStatus = w.deliveryStatus.ifBlank { prev.deliveryStatus },
                wonAtMillis = max(prev.wonAtMillis, w.wonAtMillis)
            )
        }
        return map.values.sortedWith(
            compareByDescending<AdminGameWinnerRecord> { it.wonAtMillis }.thenBy { it.id }
        )
    }

    fun filterWheelOnlyWinners(
        winners: List<AdminGameWinnerRecord>,
        searchQuery: String = "",
        fromDateYmd: String = "",
        toDateYmd: String = "",
        statusFilter: WheelWinnerDeliveryFilter = WheelWinnerDeliveryFilter.ALL,
        tombstoneIds: Set<String> = emptySet(),
        timeZone: TimeZone = TimeZone.getDefault()
    ): List<WheelWinnerSummaryItem> {
        val wheelOnly = dedupeWinnersById(winners, tombstoneIds)
            .filter {
                it.gameType.equals("WHEEL", ignoreCase = true) ||
                    it.gameType.equals("NITRO_CARDS", ignoreCase = true)
            }

        val totalByIdentity = HashMap<String, Int>()
        for (w in wheelOnly) {
            val key = w.uid.ifBlank { w.userName.ifBlank { w.id } }
            totalByIdentity[key] = (totalByIdentity[key] ?: 0) + 1
        }

        val q = searchQuery.trim().lowercase(Locale.ROOT)
        val fromStartMs = parseLocalYmdStartMillis(fromDateYmd, timeZone)
        val toEndMs = parseLocalYmdEndMillis(toDateYmd, timeZone)

        return wheelOnly.filter { w ->
            if (fromStartMs != null && w.wonAtMillis < fromStartMs) return@filter false
            if (toEndMs != null && w.wonAtMillis > toEndMs) return@filter false

            if (statusFilter != WheelWinnerDeliveryFilter.ALL &&
                normalizeWinnerDeliveryStatus(w) != statusFilter.name
            ) {
                return@filter false
            }

            if (q.isEmpty()) return@filter true
            w.userName.lowercase(Locale.ROOT).contains(q) ||
                w.uid.lowercase(Locale.ROOT).contains(q) ||
                w.userPhone.lowercase(Locale.ROOT).contains(q) ||
                w.freeVoucher.lowercase(Locale.ROOT).contains(q) ||
                w.prizeProfile.lowercase(Locale.ROOT).contains(q)
        }.map { w ->
            val key = w.uid.ifBlank { w.userName.ifBlank { w.id } }
            val total = totalByIdentity[key] ?: 1
            WheelWinnerSummaryItem(
                winner = w,
                priorWinsCount = max(0, total - 1)
            )
        }
    }

    fun computeWheelWinnerStatusCounts(
        winners: List<AdminGameWinnerRecord>,
        searchQuery: String = "",
        fromDateYmd: String = "",
        toDateYmd: String = "",
        tombstoneIds: Set<String> = emptySet(),
        timeZone: TimeZone = TimeZone.getDefault()
    ): WheelWinnerStatusCounts {
        val base = filterWheelOnlyWinners(
            winners = winners,
            searchQuery = searchQuery,
            fromDateYmd = fromDateYmd,
            toDateYmd = toDateYmd,
            statusFilter = WheelWinnerDeliveryFilter.ALL,
            tombstoneIds = tombstoneIds,
            timeZone = timeZone
        )
        var assigned = 0
        var delivered = 0
        var redeemed = 0
        var outOfStock = 0
        var pending = 0
        for (item in base) {
            when (normalizeWinnerDeliveryStatus(item.winner)) {
                "ASSIGNED" -> assigned += 1
                "DELIVERED" -> delivered += 1
                "REDEEMED" -> redeemed += 1
                "OUT_OF_STOCK" -> outOfStock += 1
                "PENDING_ASSIGNMENT" -> pending += 1
            }
        }
        return WheelWinnerStatusCounts(
            all = base.size,
            assigned = assigned,
            delivered = delivered,
            redeemed = redeemed,
            outOfStock = outOfStock,
            pendingAssignment = pending
        )
    }

    fun reconcileVisibleWinnerSelection(
        selectedIds: Set<String>,
        visibleIds: List<String>
    ): Set<String> {
        if (selectedIds.isEmpty() || visibleIds.isEmpty()) return emptySet()
        val visibleSet = visibleIds.toSet()
        return selectedIds.filter { it in visibleSet }.toSet()
    }

    fun evaluateWinnerDualDeleteResult(
        requestedCount: Int,
        localDeletedOk: Boolean,
        localDeletedCount: Int,
        isOnline: Boolean,
        cloudConfirmedIdsCount: Int,
        cloudPendingIdsCount: Int,
        cloudFailedIdsCount: Int
    ): WinnerDualDeleteResult {
        val requested = max(0, requestedCount)
        val pendingOrFailed = max(0, cloudPendingIdsCount) + max(0, cloudFailedIdsCount)

        val outcome: WinnerDualDeleteOutcome
        val messageAr: String
        when {
            !localDeletedOk && cloudConfirmedIdsCount > 0 -> {
                outcome = WinnerDualDeleteOutcome.CLOUD_DONE_LOCAL_FAILED
                messageAr =
                    "تم حذف $cloudConfirmedIdsCount سجل من السحابة، لكن تعذر تحديث القاعدة المحلية حالياً. أعد المحاولة لإتمام الحذف محلياً."
            }
            !localDeletedOk -> {
                outcome = WinnerDualDeleteOutcome.FAILED
                messageAr = "تعذر إتمام حذف السجلات المحددة محلياً وسحابياً. لم يتم تأكيد الحذف النهائي."
            }
            isOnline && pendingOrFailed == 0 && cloudConfirmedIdsCount >= requested -> {
                outcome = WinnerDualDeleteOutcome.BOTH_CONFIRMED
                messageAr =
                    "تم حذف $requested سجل فائز نهائياً من القاعدة المحلية والسحابة معاً."
            }
            else -> {
                outcome = WinnerDualDeleteOutcome.LOCAL_DONE_CLOUD_PENDING
                val pendingTotal = max(pendingOrFailed, max(0, requested - cloudConfirmedIdsCount))
                messageAr = if (isOnline) {
                    "تم حذف $requested سجل محلياً مع وضع Tombstone لمنع عودتها، وبقي $pendingTotal سجل بانتظار تأكيد الحذف السحابي وستُعاد محاولته تلقائياً."
                } else {
                    "تم حذف $requested سجل محلياً (غير متصل بالإنترنت). تم إدراج الحذف السحابي لإعادة المحاولة تلقائياً فور عودة الاتصال."
                }
            }
        }

        return WinnerDualDeleteResult(
            outcome = outcome,
            requestedCount = requested,
            localDeletedCount = localDeletedCount,
            cloudConfirmedIdsCount = cloudConfirmedIdsCount,
            cloudPendingIdsCount = cloudPendingIdsCount,
            cloudFailedIdsCount = cloudFailedIdsCount,
            messageAr = messageAr
        )
    }

    private data class Quadruple<A, B, C, D>(val first: A, val second: B, val third: C, val fourth: D)
}
