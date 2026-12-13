package com.nitro.hotspot.ui.components

import android.graphics.Paint
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.SpeedTestPhase
import com.nitro.hotspot.data.model.SpeedTestProgress
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.SpeedTestMath
import kotlin.math.max
import kotlin.math.roundToInt

enum class SpeedPanelDisplayMode {
    FULL,
    GAUGE_ONLY,
    CONTROLS_ONLY
}

@Composable
fun RealSpeedGaugePanel(
    state: SpeedTestProgress,
    planName: String?,
    onStartOrStop: () -> Unit,
    displayMode: SpeedPanelDisplayMode = SpeedPanelDisplayMode.FULL,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val isRunning = state.phase == SpeedTestPhase.PING ||
        state.phase == SpeedTestPhase.DOWNLOAD ||
        state.phase == SpeedTestPhase.UPLOAD

    val displayedMbps = when (state.phase) {
        SpeedTestPhase.COMPLETE -> state.downloadMbps ?: 0.0
        SpeedTestPhase.UPLOAD -> state.uploadMbps ?: state.liveMbps
        SpeedTestPhase.DOWNLOAD -> state.liveMbps
        else -> state.downloadMbps ?: 0.0
    }

    val targetRatio = SpeedTestMath.mapMbpsToGaugeRatio(displayedMbps, 100.0)
    val animatedRatio by animateFloatAsState(
        targetValue = targetRatio,
        animationSpec = tween(durationMillis = 220),
        label = "gauge_ratio"
    )
    val isCompactGauge = displayMode == SpeedPanelDisplayMode.GAUGE_ONLY
    val showGauge = displayMode == SpeedPanelDisplayMode.FULL || displayMode == SpeedPanelDisplayMode.GAUGE_ONLY
    val showControls = displayMode == SpeedPanelDisplayMode.FULL || displayMode == SpeedPanelDisplayMode.CONTROLS_ONLY

    val phaseLabel = when (state.phase) {
        SpeedTestPhase.PING -> "قياس الاستجابة..."
        SpeedTestPhase.DOWNLOAD -> "فحص التحميل..."
        SpeedTestPhase.UPLOAD -> "فحص الرفع..."
        SpeedTestPhase.COMPLETE -> "اكتمل الفحص"
        SpeedTestPhase.ERROR -> "تعذر الفحص"
        SpeedTestPhase.IDLE -> "جاهز للفحص"
    }
    val phaseColor = when {
        isRunning -> colors.cyan
        state.phase == SpeedTestPhase.COMPLETE -> colors.emerald
        state.phase == SpeedTestPhase.ERROR -> colors.danger
        else -> colors.textMuted
    }

    CyberGlassCard(
        modifier = modifier,
        cornerRadius = 20.dp,
        contentPadding = if (isCompactGauge) 11.dp else 16.dp
    ) {
        // Header row
        if (isCompactGauge) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Speed,
                        contentDescription = null,
                        tint = colors.cyan,
                        modifier = Modifier.size(15.dp)
                    )
                    Text(
                        text = "سرعة الاتصال",
                        color = colors.textPrimary,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Text(
                    text = phaseLabel,
                    color = phaseColor,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Speed,
                            contentDescription = null,
                            tint = colors.cyan,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = if (displayMode == SpeedPanelDisplayMode.CONTROLS_ONLY) {
                                "أداة فحص السرعة والنتيجة"
                            } else {
                                "فحص سرعة الإنترنت"
                            },
                            color = colors.textPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                    val sub = buildString {
                        append(state.serverLabel)
                        if (!planName.isNullOrBlank()) {
                            append(" · ")
                            append(planName)
                        }
                    }
                    Text(
                        text = sub,
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                Text(
                    text = phaseLabel,
                    color = phaseColor,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        if (showGauge) {
            Spacer(modifier = Modifier.height(if (isCompactGauge) 6.dp else 10.dp))

            // Logarithmic Speedometer Arc Gauge
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(if (isCompactGauge) 118.dp else 174.dp),
                contentAlignment = Alignment.Center
            ) {
                val labelTextPaint = remember(colors.textMuted, isCompactGauge) {
                    Paint().apply {
                        isAntiAlias = true
                        textAlign = Paint.Align.CENTER
                        textSize = if (isCompactGauge) 16f else 24f
                        color = colors.textMuted.toArgb()
                        typeface = android.graphics.Typeface.MONOSPACE
                    }
                }

                Canvas(
                    modifier = Modifier
                        .width(if (isCompactGauge) 156.dp else 240.dp)
                        .height(if (isCompactGauge) 112.dp else 166.dp)
                ) {
                    val scaleX = size.width / 240f
                    val scaleY = size.height / 165f
                    val cx = 120f * scaleX
                    val cy = 114f * scaleY
                    val radius = 88f * minOf(scaleX, scaleY)
                    val arcSize = Size(radius * 2f, radius * 2f)
                    val topLeft = Offset(cx - radius, cy - radius)
                    val strokePx = if (isCompactGauge) 16f else 24f

                    val geometry = SpeedTestMath.describeSpeedGaugeArc(
                        mbps = displayedMbps,
                        maxScaleMbps = 100.0,
                        cx = cx,
                        cy = cy,
                        radius = radius
                    )

                    drawArc(
                        color = colors.trackBg,
                        startAngle = 150f,
                        sweepAngle = 240f,
                        useCenter = false,
                        topLeft = topLeft,
                        size = arcSize,
                        style = Stroke(width = strokePx, cap = StrokeCap.Round)
                    )

                    val arcBrush = if (state.phase == SpeedTestPhase.UPLOAD) {
                        Brush.horizontalGradient(listOf(colors.gold, NitroPalette.PinkUpload))
                    } else {
                        Brush.horizontalGradient(
                            listOf(NitroPalette.SkyAccent, colors.cyan, colors.emerald)
                        )
                    }

                    if (animatedRatio > 0.005f) {
                        drawArc(
                            brush = arcBrush,
                            startAngle = 150f,
                            sweepAngle = 240f * animatedRatio,
                            useCenter = false,
                            topLeft = topLeft,
                            size = arcSize,
                            style = Stroke(width = strokePx, cap = StrokeCap.Round)
                        )
                    }

                    // Ticks & Numeric Scale Marks
                    geometry.ticks.forEach { tick ->
                        drawLine(
                            color = colors.textMuted.copy(alpha = 0.65f),
                            start = Offset(tick.x1, tick.y1),
                            end = Offset(tick.x2, tick.y2),
                            strokeWidth = if (isCompactGauge) 2f else 3f,
                            cap = StrokeCap.Round
                        )
                        drawContext.canvas.nativeCanvas.drawText(
                            tick.value.toString(),
                            tick.labelX,
                            tick.labelY + (if (isCompactGauge) 5f else 8f),
                            labelTextPaint
                        )
                    }

                    if (displayedMbps > 0.0) {
                        val tipColor = if (state.phase == SpeedTestPhase.UPLOAD) {
                            NitroPalette.PinkUpload
                        } else {
                            colors.cyan
                        }
                        drawCircle(
                            color = tipColor.copy(alpha = 0.25f),
                            radius = if (isCompactGauge) 11f else 16f,
                            center = Offset(geometry.tipX, geometry.tipY)
                        )
                        drawCircle(
                            color = tipColor,
                            radius = if (isCompactGauge) 5.5f else 8f,
                            center = Offset(geometry.tipX, geometry.tipY)
                        )
                    }
                }

                Column(
                    modifier = Modifier.padding(top = if (isCompactGauge) 22.dp else 34.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Text(
                            text = if (state.phase == SpeedTestPhase.IDLE && state.downloadMbps == null) {
                                "0.0"
                            } else {
                                SpeedTestMath.formatMbpsDisplay(displayedMbps)
                            },
                            color = colors.textPrimary,
                            fontSize = if (isCompactGauge) 18.sp else 28.sp,
                            fontWeight = FontWeight.Black,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                    Text(
                        text = "Mbps",
                        color = colors.cyan,
                        fontSize = if (isCompactGauge) 9.sp else 11.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                    if (state.quality != null && state.phase == SpeedTestPhase.COMPLETE) {
                        Text(
                            text = state.quality.label,
                            color = Color(state.quality.accentHex),
                            fontSize = if (isCompactGauge) 9.5.sp else 11.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            maxLines = 1
                        )
                    }
                }
            }

            // 18-bar sample visualizer
            val maxSample = max(1.0, state.samples.maxOrNull() ?: 1.0)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(if (isCompactGauge) 20.dp else 28.dp)
                    .padding(horizontal = if (isCompactGauge) 2.dp else 8.dp),
                horizontalArrangement = Arrangement.spacedBy(if (isCompactGauge) 2.dp else 3.dp),
                verticalAlignment = Alignment.Bottom
            ) {
                for (idx in 0 until 18) {
                    val sample = state.samples.getOrNull(idx)
                    val fraction = when {
                        sample != null -> ((sample / maxSample).toFloat()).coerceIn(0.18f, 1.0f)
                        isRunning -> 0.18f
                        else -> 0.12f
                    }
                    val barColor = when {
                        sample != null && state.phase == SpeedTestPhase.UPLOAD -> NitroPalette.PinkUpload
                        sample != null -> colors.cyan
                        else -> colors.textMuted.copy(alpha = 0.25f)
                    }
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(((if (isCompactGauge) 18f else 26f) * fraction).dp)
                            .clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp))
                            .background(barColor)
                    )
                }
            }

            if (isCompactGauge) {
                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = state.pingMs?.let { "Ping: ${it}ms" } ?: "Ping: --",
                        color = colors.emerald,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = state.uploadMbps?.let { "↑ ${SpeedTestMath.formatMbpsDisplay(it)}" } ?: "↑ --",
                        color = colors.gold,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }

        if (showControls) {
            if (isRunning) {
                Spacer(modifier = Modifier.height(10.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(CircleShape)
                        .background(colors.trackBg)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth((state.progressPercent / 100f).coerceIn(0.05f, 1f))
                            .height(6.dp)
                            .background(Brush.horizontalGradient(listOf(NitroPalette.SkyAccent, colors.cyan)))
                    )
                }
            }

            if (!state.errorMessage.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    text = state.errorMessage,
                    color = colors.danger,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                )
            }

            Spacer(modifier = Modifier.height(10.dp))
            HorizontalDivider(color = colors.divider)
            Spacer(modifier = Modifier.height(10.dp))

            // Download / Upload / Ping Stats Tiles
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                SpeedMetricBox(
                    label = "التحميل",
                    icon = Icons.Rounded.ArrowDownward,
                    value = state.downloadMbps?.let { "${SpeedTestMath.formatMbpsDisplay(it)} Mbps" } ?: "--",
                    accent = colors.cyan,
                    subNote = null,
                    modifier = Modifier.weight(1f)
                )
                SpeedMetricBox(
                    label = "الرفع",
                    icon = Icons.Rounded.ArrowUpward,
                    value = state.uploadMbps?.let { "${SpeedTestMath.formatMbpsDisplay(it)} Mbps" } ?: "--",
                    accent = colors.gold,
                    subNote = null,
                    modifier = Modifier.weight(1f)
                )
                SpeedMetricBox(
                    label = "الاستجابة",
                    icon = Icons.Rounded.Wifi,
                    value = state.pingMs?.let { "$it ms" } ?: "--",
                    accent = colors.emerald,
                    subNote = state.jitterMs?.let { "تذبذب ${it.roundToInt()} ms" },
                    modifier = Modifier.weight(1f)
                )
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Start / Stop / Restart Button
            val ctaBg = if (isRunning) colors.danger.copy(alpha = 0.16f) else colors.cyan.copy(alpha = 0.18f)
            val ctaBorder = if (isRunning) colors.danger.copy(alpha = 0.55f) else colors.cyan.copy(alpha = 0.65f)
            val ctaContent = if (isRunning) colors.danger else colors.textPrimary

            Surface(
                shape = RoundedCornerShape(14.dp),
                color = ctaBg,
                border = BorderStroke(1.2.dp, ctaBorder),
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = 48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .clickable {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                        onStartOrStop()
                    }
            ) {
                Row(
                    modifier = Modifier.padding(vertical = 12.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = when {
                            isRunning -> Icons.Rounded.Stop
                            state.phase == SpeedTestPhase.COMPLETE -> Icons.Rounded.Refresh
                            else -> Icons.Rounded.PlayArrow
                        },
                        contentDescription = null,
                        tint = ctaContent,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = when {
                            isRunning -> "إيقاف الفحص"
                            state.phase == SpeedTestPhase.COMPLETE -> "إعادة الفحص"
                            else -> "بدء فحص السرعة"
                        },
                        color = ctaContent,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.ExtraBold
                    )
                }
            }
        }
    }
}

@Composable
private fun SpeedMetricBox(
    label: String,
    icon: ImageVector,
    value: String,
    accent: Color,
    subNote: String?,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    CyberSubCard(cornerRadius = 12.dp, modifier = modifier) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 6.dp, vertical = 9.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(3.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(13.dp)
                )
                Text(
                    text = label,
                    color = colors.textMuted,
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Text(
                    text = value,
                    color = accent,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Black,
                    fontFamily = FontFamily.Monospace,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            if (!subNote.isNullOrBlank()) {
                Text(
                    text = subNote,
                    color = colors.textMuted,
                    fontSize = 9.5.sp,
                    maxLines = 1
                )
            }
        }
    }
}
