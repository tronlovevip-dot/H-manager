package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TopConsumersMathTest {

    private val mb = 1024L * 1024L
    private val gb = 1024L * 1024L * 1024L

    private fun makeCustomer(
        uid: String,
        fullName: String,
        role: String = "user",
        isDeleted: Boolean = false
    ) = LocalCustomerRecord(
        uid = uid,
        fullName = fullName,
        email = "$uid@nitro.test",
        phone = "770000000",
        role = role,
        isDeleted = isDeleted,
        lastSyncedAtMillis = 1_776_000_000_000L
    )

    private fun makeUsage(
        uid: String,
        voucherCode: String,
        dailyMap: Map<String, Triple<Long, Long, Long>>,
        lastUsedAtMillis: Long = 1_776_000_000_000L
    ): CustomerVoucherUsageRecord {
        val entries = dailyMap.entries.joinToString(",") { (ymd, t) ->
            "\"$ymd\":{\"bytesUsed\":${t.first},\"secondsUsed\":600,\"dl\":${t.second},\"ul\":${t.third}}"
        }
        val total = dailyMap.values.sumOf { it.first }
        val dl = dailyMap.values.sumOf { it.second }
        val ul = dailyMap.values.sumOf { it.third }
        return CustomerVoucherUsageRecord(
            id = "${uid}__$voucherCode",
            uid = uid,
            voucherCode = voucherCode,
            maskedCode = HybridSyncMath.maskUsedVoucherCode(voucherCode),
            bytesUsed = total,
            downloadBytes = dl,
            uploadBytes = ul,
            lastUsedAtMillis = lastUsedAtMillis,
            dailyBreakdownJson = "{$entries}"
        )
    }

    @Test
    fun formatDataVolumeMbGb_formatsMbAndGb() {
        assertEquals("0 MB", TopConsumersMath.formatDataVolumeMbGb(0L))
        assertEquals("0.50 MB", TopConsumersMath.formatDataVolumeMbGb(512L * 1024L))
        assertEquals("250.0 MB", TopConsumersMath.formatDataVolumeMbGb(250L * mb))
        assertEquals("1.00 GB", TopConsumersMath.formatDataVolumeMbGb(1L * gb))
        assertEquals("2.50 GB", TopConsumersMath.formatDataVolumeMbGb((2.5 * gb).toLong()))
    }

    @Test
    fun adenWeekBoundaries_rolloverSaturdayMidnight() {
        val friEnd = TopConsumersMath.parseYmdToAdenStartMillis("2026-04-17")!! + (23 * 3600 + 59 * 60) * 1000L
        val satStart = TopConsumersMath.parseYmdToAdenStartMillis("2026-04-18")!! + 60_000L
        val w1 = TopConsumersMath.getAdenWeekWindowForTimestamp(friEnd)
        val w2 = TopConsumersMath.getAdenWeekWindowForTimestamp(satStart)
        assertEquals("2026-04-11", w1.startYmd)
        assertEquals("2026-04-17", w1.endYmd)
        assertEquals("2026-04-18", w2.startYmd)
        assertEquals("2026-04-24", w2.endYmd)
        assertTrue(TopConsumersMath.isWeekWindowEnded(w1, satStart))
        assertFalse(TopConsumersMath.isWeekWindowEnded(w2, satStart))
    }

    @Test
    fun top10Ranking_aggregatesMultiCard_separatesSameNameUids_andExcludesAdminDeleted() {
        val window = TopConsumersMath.getAdenWeekWindowForWeekId("2026-04-11")!!
        val customers = listOf(
            makeCustomer("u1", "أحمد صالح"),
            makeCustomer("u2", "أحمد صالح"), // identical name, distinct UID
            makeCustomer("u_admin", "MT", role = "admin"),
            makeCustomer("u_del", "محذوف", isDeleted = true)
        )
        val usages = listOf(
            makeUsage("u1", "CARD-1", mapOf("2026-04-12" to Triple(600 * mb, 500 * mb, 100 * mb))),
            makeUsage("u1", "CARD-2", mapOf("2026-04-13" to Triple(900 * mb, 700 * mb, 200 * mb))),
            // Cross-week record outside 2026-04-11..17 must be excluded
            makeUsage("u1", "CARD-3", mapOf("2026-04-18" to Triple(5 * gb, 4 * gb, 1 * gb))),
            makeUsage("u2", "CARD-9", mapOf("2026-04-14" to Triple(400 * mb, 300 * mb, 100 * mb))),
            makeUsage("u_admin", "ADMIN-1", mapOf("2026-04-12" to Triple(9 * gb, 8 * gb, 1 * gb))),
            makeUsage("u_del", "DEL-1", mapOf("2026-04-12" to Triple(8 * gb, 7 * gb, 1 * gb)))
        )

        val result = TopConsumersMath.computeWeeklyTopConsumers(customers, usages, window)
        assertEquals(2, result.activeConsumersCount)
        assertEquals(2, result.top10.size)
        assertEquals("u1", result.top10[0].uid)
        assertEquals(1500 * mb, result.top10[0].totalBytes)
        assertEquals(2, result.top10[0].linkedVouchersCount)
        assertEquals("u2", result.top10[1].uid)
        assertEquals(400 * mb, result.top10[1].totalBytes)
        assertEquals(1, result.winners.size)
        assertEquals("u1", result.winners[0].uid)
        assertFalse(result.isJointTie)
    }

    @Test
    fun exactFirstPlaceTie_recordsJointWinners_andArchiveSupportsAuditedCorrection() {
        val window = TopConsumersMath.getAdenWeekWindowForWeekId("2026-04-11")!!
        val customers = listOf(
            makeCustomer("a", "سالم"),
            makeCustomer("b", "ماجد")
        )
        val usages = listOf(
            makeUsage("a", "CA1", mapOf("2026-04-12" to Triple(2 * gb, 1500 * mb, 548 * mb))),
            makeUsage("b", "CB1", mapOf("2026-04-14" to Triple(2 * gb, 1600 * mb, 448 * mb)))
        )

        val comp = TopConsumersMath.computeWeeklyTopConsumers(customers, usages, window)
        assertTrue(comp.isJointTie)
        assertEquals(2, comp.winners.size)
        assertEquals(1, comp.top10[0].rank)
        assertEquals(1, comp.top10[1].rank)

        val archive = TopConsumersMath.buildWeeklyArchiveRecord(comp, "mt_uid", 1_776_500_000_000L)
        val merged = TopConsumersMath.mergeWeeklyArchives(
            listOf(archive),
            listOf(archive.copy(finalizedAtMillis = 1_776_600_000_000L))
        )
        assertEquals(1, merged.size)
        assertEquals(1_776_500_000_000L, merged[0].finalizedAtMillis)

        // Late offline data arrives for customer b
        val lateUsages = usages + makeUsage("b", "CB2", mapOf("2026-04-15" to Triple(500 * mb, 400 * mb, 100 * mb)))
        val disc = TopConsumersMath.detectFinalizedArchiveDiscrepancy(archive, customers, lateUsages)
        assertTrue(disc.hasDiscrepancy)
        assertTrue(disc.winnersChanged)

        val corrected = TopConsumersMath.applyAuditedArchiveCorrection(
            archive = archive,
            liveComputation = disc.liveComputation,
            reason = "وصول سجلات مزامنة متأخرة من كرت CB2",
            actorUid = "mt_uid"
        )
        assertEquals(1, corrected.correctionCount)
        assertEquals(1, corrected.winners.size)
        assertEquals("b", corrected.winners[0].uid)
        assertFalse(corrected.isJointTie)

        // Round-trip JSON serialization
        val json = TopConsumersMath.serializeArchiveListToJson(listOf(corrected))
        val parsed = TopConsumersMath.deserializeArchiveListFromJson(json)
        assertEquals(1, parsed.size)
        assertEquals("b", parsed[0].winners[0].uid)
        assertEquals(1, parsed[0].correctionCount)
    }
}
