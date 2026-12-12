package com.nitro.hotspot.data.model

enum class SpeedTestPhase {
    IDLE,
    PING,
    DOWNLOAD,
    UPLOAD,
    COMPLETE,
    ERROR
}

enum class SpeedQualityTier {
    ULTRA,
    EXCELLENT,
    GOOD,
    FAIR,
    SLOW
}

data class SpeedQualityRating(
    val label: String,
    val tier: SpeedQualityTier,
    val accentHex: Long
)

data class SpeedTestProgress(
    val phase: SpeedTestPhase = SpeedTestPhase.IDLE,
    val progressPercent: Int = 0,
    val liveMbps: Double = 0.0,
    val pingMs: Int? = null,
    val jitterMs: Double? = null,
    val downloadMbps: Double? = null,
    val uploadMbps: Double? = null,
    val samples: List<Double> = emptyList(),
    val serverLabel: String = "فحص الاتصال المباشر",
    val quality: SpeedQualityRating? = null,
    val errorMessage: String? = null
)

data class SpeedGaugeTick(
    val value: Int,
    val x1: Float,
    val y1: Float,
    val x2: Float,
    val y2: Float,
    val labelX: Float,
    val labelY: Float
)

data class SpeedGaugeGeometry(
    val radius: Float,
    val cx: Float,
    val cy: Float,
    val startAngle: Float,
    val sweepAngle: Float,
    val progressRatio: Float,
    val tipX: Float,
    val tipY: Float,
    val ticks: List<SpeedGaugeTick>
)
