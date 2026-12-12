package com.nitro.hotspot.utils

import kotlin.math.max
import kotlin.math.roundToInt

object AppIntelligenceMath {

    fun computeGrowthPercent(currentBytes: Long, previousBytes: Long): Float? {
        val safeCurrent = max(0L, currentBytes)
        val safePrevious = max(0L, previousBytes)
        if (safePrevious <= 0L) {
            return if (safeCurrent > 0L) 100f else 0f
        }
        val delta = ((safeCurrent - safePrevious).toDouble() / safePrevious.toDouble()) * 100.0
        return ((delta * 10.0).roundToInt() / 10.0).toFloat()
    }

    fun resolvePreviousWindowBounds(startMillis: Long, endMillis: Long): Pair<Long, Long> {
        val duration = (endMillis - startMillis).coerceAtLeast(60_000L)
        val prevEnd = startMillis
        val prevStart = (prevEnd - duration).coerceAtLeast(0L)
        return prevStart to prevEnd
    }

    fun normalizeCustomRangeBounds(
        startMillis: Long?,
        endMillis: Long?,
        nowMillis: Long
    ): Pair<Long, Long> {
        val safeEnd = (endMillis ?: nowMillis).coerceAtMost(nowMillis)
        val safeStart = (startMillis ?: (safeEnd - 24L * 60L * 60L * 1000L))
            .coerceAtLeast(0L)
            .coerceAtMost(safeEnd)
        return safeStart to safeEnd
    }

    fun parsePackageCsv(csv: String): Set<String> {
        return csv.split(',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .toSet()
    }

    fun toPackageCsv(packages: Collection<String>): String {
        return packages.asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .joinToString(",")
    }
}
