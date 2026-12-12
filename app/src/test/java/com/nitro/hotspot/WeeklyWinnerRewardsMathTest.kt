package com.nitro.hotspot

import com.nitro.hotspot.utils.WeeklyArchiveStatus
import com.nitro.hotspot.utils.WeeklyPrizeCodeRecord
import com.nitro.hotspot.utils.WeeklyPrizeCodeStatus
import com.nitro.hotspot.utils.WeeklyTopConsumerArchiveRecord
import com.nitro.hotspot.utils.WeeklyWinnerEntry
import com.nitro.hotspot.utils.WeeklyWinnerRewardConfig
import com.nitro.hotspot.utils.WeeklyWinnerRewardsMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WeeklyWinnerRewardsMathTest {

    private fun sampleArchive(
        weekId: String = "2026-12-05",
        winners: List<WeeklyWinnerEntry> = listOf(
            WeeklyWinnerEntry(
                uid = "u_ali",
                customerName = "علي محمد",
                phone = "777111222",
                avatarData = "",
                primaryVoucherCode = "SECRET-CARD-999",
                primaryMaskedCode = "SE••••99",
                totalBytes = 5_368_709_120L,
                downloadBytes = 4_000_000_000L,
                uploadBytes = 1_368_709_120L,
                hasDownloadUploadBreakdown = true,
                contributionPercent = 45.0,
                lastActivityAtMillis = 1_796_000_000_000L
            )
        )
    ): WeeklyTopConsumerArchiveRecord = WeeklyTopConsumerArchiveRecord(
        weekId = weekId,
        startYmd = weekId,
        endYmd = "2026-12-11",
        status = WeeklyArchiveStatus.FINALIZED,
        totalWeeklyBytes = 12_000_000_000L,
        totalWeeklyDownloadBytes = 9_000_000_000L,
        totalWeeklyUploadBytes = 3_000_000_000L,
        activeConsumersCount = 5,
        isJointTie = winners.size > 1,
        winners = winners,
        top10 = emptyList(),
        finalizedAtMillis = 1_796_100_000_000L,
        finalizedByUid = "admin_mt",
        lastComputedAtMillis = 1_796_100_000_000L
    )

    @Test
    fun parseBulkWeeklyPrizeCodes_normalizesArabicDigitsAndDeduplicates() {
        val parsed = WeeklyWinnerRewardsMath.parseBulkWeeklyPrizeCodes(
            rawText = "  ٨٨٤٤٢٢١١ \n88442211\nNITRO-5GB\n12\n9933-1100",
            existingCodes = setOf("NITRO-5GB")
        )
        assertEquals(listOf("88442211", "9933-1100"), parsed.validCodes)
        assertEquals(2, parsed.duplicateCount)
        assertEquals(listOf("12"), parsed.invalidLines)
    }

    @Test
    fun buildPublicWeeklyWinnerShowcase_stripsPiiAndHonorsVisibilityToggle() {
        val visible = WeeklyWinnerRewardsMath.buildPublicWeeklyWinnerShowcase(
            latestFinalizedArchive = sampleArchive(),
            isVisible = true,
            actorUid = "admin_mt"
        )
        assertTrue(WeeklyWinnerRewardsMath.shouldDisplayWeeklyWinnerOnHome(visible))
        assertEquals(1, visible.winners.size)
        assertEquals("علي محمد", visible.winners.first().customerName)
        assertFalse(
            WeeklyWinnerRewardsMath.serializeShowcaseToJson(visible).contains("SECRET-CARD-999")
        )

        val hidden = visible.copy(isVisible = false)
        assertFalse(WeeklyWinnerRewardsMath.shouldDisplayWeeklyWinnerOnHome(hidden))
    }

    @Test
    fun planWeeklyWinnerPrizeAllocations_fifoIdempotentAndJointTieSafe() {
        val w1 = WeeklyWinnerEntry(
            uid = "u_1",
            customerName = "أحمد",
            phone = "771",
            primaryVoucherCode = "V1",
            primaryMaskedCode = "V1",
            totalBytes = 4_000_000_000L,
            downloadBytes = 0L,
            uploadBytes = 0L,
            hasDownloadUploadBreakdown = false,
            contributionPercent = 50.0,
            lastActivityAtMillis = 100L
        )
        val w2 = w1.copy(uid = "u_2", customerName = "سالم")
        val archive = sampleArchive(winners = listOf(w1, w2))
        val cfg = WeeklyWinnerRewardConfig(autoSendEnabled = true, giftLabel = "كرت 5 جيجا")
        val codes = listOf(
            WeeklyPrizeCodeRecord(
                id = "c2",
                code = "SECOND-CODE",
                codeHash = "h2",
                maskedCode = "SE••••DE",
                label = "كرت 5 جيجا",
                status = WeeklyPrizeCodeStatus.AVAILABLE,
                createdAtMillis = 2000L
            ),
            WeeklyPrizeCodeRecord(
                id = "c1",
                code = "FIRST-CODE",
                codeHash = "h1",
                maskedCode = "FI••••DE",
                label = "كرت 5 جيجا",
                status = WeeklyPrizeCodeStatus.AVAILABLE,
                createdAtMillis = 1000L
            )
        )

        val plan1 = WeeklyWinnerRewardsMath.planWeeklyWinnerPrizeAllocations(
            archive = archive,
            existingDeliveries = emptyList(),
            prizeCodes = codes,
            rewardConfig = cfg,
            actorUid = "admin_mt"
        )
        assertEquals(2, plan1.allocations.size)
        assertEquals("FIRST-CODE", plan1.allocations[0].deliveryRecord.prizeCode)
        assertEquals("SECOND-CODE", plan1.allocations[1].deliveryRecord.prizeCode)
        assertTrue(plan1.allocations[0].chatMessageText.contains("FIRST-CODE"))

        // Re-running with existing deliveries produces zero duplicate sends
        val plan2 = WeeklyWinnerRewardsMath.planWeeklyWinnerPrizeAllocations(
            archive = archive,
            existingDeliveries = plan1.allocations.map { it.deliveryRecord },
            prizeCodes = codes,
            rewardConfig = cfg,
            actorUid = "admin_mt"
        )
        assertEquals(0, plan2.allocations.size)
        assertEquals(listOf("u_1", "u_2"), plan2.alreadyDeliveredUids)
    }
}
