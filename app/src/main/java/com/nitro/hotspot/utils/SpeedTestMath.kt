package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.SpeedGaugeGeometry
import com.nitro.hotspot.data.model.SpeedGaugeTick
import com.nitro.hotspot.data.model.SpeedQualityRating
import com.nitro.hotspot.data.model.SpeedQualityTier
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

object SpeedTestMath {

    fun calculateMbps(bytes: Long, durationMs: Long): Double {
        if (bytes <= 0L || durationMs <= 0L) return 0.0
        val mbps = (bytes.toDouble() * 8.0) / (durationMs.toDouble() * 1000.0)
        return (mbps * 100.0).roundToInt() / 100.0
    }

    fun calculateJitterMs(latenciesMs: List<Double>): Double {
        val valid = latenciesMs.filter { it.isFinite() && it >= 0.0 }
        if (valid.size < 2) return 0.0
        var totalDiff = 0.0
        for (i in 1 until valid.size) {
            totalDiff += abs(valid[i] - valid[i - 1])
        }
        val avg = totalDiff / (valid.size - 1).toDouble()
        return (avg * 10.0).roundToInt() / 10.0
    }

    fun formatMbpsDisplay(mbps: Double?): String {
        if (mbps == null || !mbps.isFinite() || mbps < 0.0) return "0.0"
        return when {
            mbps >= 100.0 -> mbps.roundToInt().toString()
            mbps >= 10.0 -> String.format(Locale.US, "%.1f", mbps)
            else -> String.format(Locale.US, "%.2f", mbps)
        }
    }

    fun mapMbpsToGaugeRatio(mbps: Double, maxScaleMbps: Double = 100.0): Float {
        if (!mbps.isFinite() || mbps <= 0.0 || maxScaleMbps <= 0.0) return 0f
        val clamped = min(mbps, maxScaleMbps)
        val ratio = log10(1.0 + clamped * 0.99) / log10(1.0 + maxScaleMbps * 0.99)
        return ratio.toFloat().coerceIn(0f, 1f)
    }

    private fun polarToCartesian(cx: Float, cy: Float, r: Float, angleDeg: Float): Pair<Float, Float> {
        val rad = ((angleDeg - 90f) * PI / 180.0)
        val x = cx + (r * cos(rad)).toFloat()
        val y = cy + (r * sin(rad)).toFloat()
        return x to y
    }

    fun describeSpeedGaugeArc(
        mbps: Double,
        maxScaleMbps: Double = 100.0,
        cx: Float = 120f,
        cy: Float = 114f,
        radius: Float = 88f
    ): SpeedGaugeGeometry {
        val startAngle = -120f
        val sweepAngle = 240f
        val ratio = mapMbpsToGaugeRatio(mbps, maxScaleMbps)
        val currentAngle = startAngle + sweepAngle * ratio
        val (tipX, tipY) = polarToCartesian(cx, cy, radius, currentAngle)

        val scaleMarks = listOf(0, 2, 5, 10, 25, 50, 100)
        val ticks = scaleMarks.map { mark ->
            val tickRatio = mapMbpsToGaugeRatio(mark.toDouble(), maxScaleMbps)
            val ang = startAngle + sweepAngle * tickRatio
            val inner = polarToCartesian(cx, cy, radius - 10f, ang)
            val outer = polarToCartesian(cx, cy, radius - 4f, ang)
            val labelPt = polarToCartesian(cx, cy, radius - 19f, ang)
            SpeedGaugeTick(
                value = mark,
                x1 = inner.first,
                y1 = inner.second,
                x2 = outer.first,
                y2 = outer.second,
                labelX = labelPt.first,
                labelY = labelPt.second
            )
        }

        return SpeedGaugeGeometry(
            radius = radius,
            cx = cx,
            cy = cy,
            startAngle = startAngle,
            sweepAngle = sweepAngle,
            progressRatio = ratio,
            tipX = tipX,
            tipY = tipY,
            ticks = ticks
        )
    }

    fun classifySpeedQuality(downloadMbps: Double, pingMs: Int?): SpeedQualityRating {
        return when {
            downloadMbps >= 30.0 && (pingMs == null || pingMs <= 60) ->
                SpeedQualityRating("فائق السرعة", SpeedQualityTier.ULTRA, 0xFF00F0FFL)
            downloadMbps >= 12.0 && (pingMs == null || pingMs <= 90) ->
                SpeedQualityRating("ممتاز", SpeedQualityTier.EXCELLENT, 0xFF10B981L)
            downloadMbps >= 4.0 ->
                SpeedQualityRating("جيد", SpeedQualityTier.GOOD, 0xFF0EA5E9L)
            downloadMbps >= 1.2 ->
                SpeedQualityRating("متوسط", SpeedQualityTier.FAIR, 0xFFF59E0BL)
            else ->
                SpeedQualityRating("ضعيف", SpeedQualityTier.SLOW, 0xFFEF4444L)
        }
    }
}
