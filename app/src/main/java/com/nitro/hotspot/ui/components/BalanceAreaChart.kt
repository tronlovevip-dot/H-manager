package com.nitro.hotspot.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.TrendingDown
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic
import kotlin.math.abs

@Composable
fun BalanceAreaChartCard(
    bytesIn: Long,
    bytesOut: Long,
    remainBytesTotal: Long,
    balanceSeries: List<Int>,
    compact: Boolean = false,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    var activePointIndex by remember { mutableStateOf<Int?>(null) }

    val usageStats = HotspotLogic.calculateUsageStats(bytesIn + bytesOut, remainBytesTotal)
    val breakdown = HotspotLogic.calculateBalanceBreakdown(bytesIn, bytesOut, remainBytesTotal)
    val tierColor = Color(breakdown.accentColorHex)

    val animatedSweep by animateFloatAsState(
        targetValue = usageStats.sweepFraction * 360f,
        animationSpec = tween(durationMillis = 550),
        label = "radial_sweep"
    )

    CyberGlassCard(
        modifier = modifier,
        cornerRadius = 20.dp,
        contentPadding = if (compact) 11.dp else 16.dp
    ) {
        if (compact) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    modifier = Modifier.size(62.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Canvas(modifier = Modifier.matchParentSize()) {
                        val strokePx = 9f
                        drawCircle(
                            color = colors.trackBg,
                            style = Stroke(width = strokePx)
                        )
                        drawArc(
                            brush = Brush.sweepGradient(
                                colors = listOf(tierColor, colors.cyan, tierColor)
                            ),
                            startAngle = -90f,
                            sweepAngle = animatedSweep,
                            useCenter = false,
                            style = Stroke(width = strokePx, cap = StrokeCap.Round)
                        )
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = "${usageStats.percentage}%",
                            color = colors.textPrimary,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Black,
                            fontFamily = FontFamily.Monospace
                        )
                        Text(
                            text = "متبقي",
                            color = colors.textMuted,
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                Text(
                    text = "الرصيد · ${breakdown.tierLabel}",
                    color = tierColor,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.ExtraBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = HotspotLogic.toArabicBytes(remainBytesTotal),
                    color = colors.textPrimary,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // Radial Progress Ring
                Box(
                    modifier = Modifier.size(78.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Canvas(modifier = Modifier.matchParentSize()) {
                        val strokePx = 11f
                        drawCircle(
                            color = colors.trackBg,
                            style = Stroke(width = strokePx)
                        )
                        drawArc(
                            brush = Brush.sweepGradient(
                                colors = listOf(tierColor, colors.cyan, tierColor)
                            ),
                            startAngle = -90f,
                            sweepAngle = animatedSweep,
                            useCenter = false,
                            style = Stroke(width = strokePx, cap = StrokeCap.Round)
                        )
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = "${usageStats.percentage}%",
                            color = colors.textPrimary,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Black,
                            fontFamily = FontFamily.Monospace
                        )
                        Text(
                            text = "متبقي",
                            color = colors.textMuted,
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "الرصيد المتبقي",
                            color = colors.textMuted,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(text = "·", color = colors.textMuted, fontSize = 12.sp)
                        Text(
                            text = breakdown.tierLabel,
                            color = tierColor,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.ExtraBold
                        )
                    }
                    Text(
                        text = HotspotLogic.toArabicBytes(remainBytesTotal),
                        color = colors.textPrimary,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Black,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "من إجمالي ${HotspotLogic.toArabicBytes(breakdown.totalBytes)}",
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(if (compact) 8.dp else 14.dp))

        // Dynamic Area Spline Chart
        CyberSubCard(
            cornerRadius = 14.dp,
            borderColor = colors.cyan.copy(alpha = 0.22f),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(if (compact) 8.dp else 12.dp),
                verticalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 8.dp)
            ) {
                val safeSeries = if (balanceSeries.isEmpty()) listOf(usageStats.percentage) else balanceSeries
                val inspectedIdx = (activePointIndex ?: safeSeries.lastIndex).coerceIn(0, safeSeries.lastIndex)
                val inspectedVal = safeSeries[inspectedIdx]

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.TrendingDown,
                            contentDescription = null,
                            tint = colors.cyan,
                            modifier = Modifier.size(if (compact) 13.dp else 16.dp)
                        )
                        Text(
                            text = if (compact) "الاستهلاك" else "مؤشر الرصيد الديناميكي",
                            color = colors.textSecondary,
                            fontSize = if (compact) 9.5.sp else 11.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Text(
                        text = "$inspectedVal%",
                        color = colors.cyan,
                        fontSize = if (compact) 10.5.sp else 12.sp,
                        fontWeight = FontWeight.ExtraBold,
                        fontFamily = FontFamily.Monospace
                    )
                }

                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(if (compact) 58.dp else 92.dp)
                        .pointerInput(balanceSeries) {
                            detectTapGestures { offset ->
                                val model = HotspotLogic.buildBalanceAreaChart(
                                    rawValues = balanceSeries,
                                    width = size.width.toFloat(),
                                    height = size.height.toFloat(),
                                    padX = 18f,
                                    padY = 18f
                                )
                                var closestIdx = model.points.lastIndex
                                var bestDist = Float.MAX_VALUE
                                model.points.forEachIndexed { idx, pt ->
                                    val d = abs(pt.x - offset.x)
                                    if (d < bestDist) {
                                        bestDist = d
                                        closestIdx = idx
                                    }
                                }
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                activePointIndex = closestIdx
                            }
                        }
                ) {
                    val w = size.width
                    val h = size.height
                    val chart = HotspotLogic.buildBalanceAreaChart(
                        rawValues = balanceSeries,
                        width = w,
                        height = h,
                        padX = 18f,
                        padY = 18f
                    )

                    // Grid Lines
                    val dashEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 10f), 0f)
                    chart.gridLineYs.forEach { gy ->
                        drawLine(
                            color = colors.textMuted.copy(alpha = 0.22f),
                            start = Offset(14f, gy),
                            end = Offset(w - 14f, gy),
                            strokeWidth = 1.5f,
                            pathEffect = dashEffect
                        )
                    }

                    val pts = chart.points
                    if (pts.size >= 2) {
                        val linePath = Path().apply {
                            moveTo(pts.first().x, pts.first().y)
                            for (i in 0 until pts.size - 1) {
                                val p0 = pts[i]
                                val p1 = pts[i + 1]
                                val cx = (p0.x + p1.x) / 2f
                                cubicTo(cx, p0.y, cx, p1.y, p1.x, p1.y)
                            }
                        }
                        val areaPath = Path().apply {
                            addPath(linePath)
                            lineTo(pts.last().x, h - 8f)
                            lineTo(pts.first().x, h - 8f)
                            close()
                        }

                        drawPath(
                            path = areaPath,
                            brush = Brush.verticalGradient(
                                colors = listOf(
                                    tierColor.copy(alpha = 0.34f),
                                    tierColor.copy(alpha = 0.02f)
                                )
                            )
                        )
                        drawPath(
                            path = linePath,
                            brush = Brush.horizontalGradient(listOf(colors.cyan, tierColor)),
                            style = Stroke(width = 4.5f, cap = StrokeCap.Round)
                        )

                        pts.forEachIndexed { idx, pt ->
                            val isActive = idx == (activePointIndex ?: pts.lastIndex)
                            if (idx == pts.lastIndex) {
                                drawCircle(
                                    color = tierColor.copy(alpha = 0.25f),
                                    radius = 14f,
                                    center = Offset(pt.x, pt.y)
                                )
                            }
                            drawCircle(
                                color = if (isActive) tierColor else colors.cyan,
                                radius = if (isActive) 8f else 5f,
                                center = Offset(pt.x, pt.y)
                            )
                        }
                    }
                }

                // Segmented composition bar (Remaining / Download / Upload)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(8.dp)
                        .clip(CircleShape)
                        .background(colors.trackBg)
                ) {
                    if (breakdown.remainingPercent > 0) {
                        Box(
                            modifier = Modifier
                                .weight(breakdown.remainingPercent.toFloat())
                                .height(8.dp)
                                .background(colors.cyan)
                        )
                    }
                    if (breakdown.downloadPercent > 0) {
                        Box(
                            modifier = Modifier
                                .weight(breakdown.downloadPercent.toFloat())
                                .height(8.dp)
                                .background(Color(0xFF0EA5E9))
                        )
                    }
                    if (breakdown.uploadPercent > 0) {
                        Box(
                            modifier = Modifier
                                .weight(breakdown.uploadPercent.toFloat())
                                .height(8.dp)
                                .background(colors.gold)
                        )
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(if (compact) 8.dp else 12.dp))
        HorizontalDivider(color = colors.divider)
        Spacer(modifier = Modifier.height(if (compact) 6.dp else 10.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceEvenly
        ) {
            StatTripleCell(
                label = "المتبقي",
                value = "${breakdown.remainingPercent}%",
                valueColor = colors.emerald,
                compact = compact,
                modifier = Modifier.weight(1f)
            )
            StatTripleCell(
                label = "التحميل",
                value = HotspotLogic.toArabicBytes(bytesOut),
                valueColor = colors.cyan,
                compact = compact,
                modifier = Modifier.weight(1f)
            )
            StatTripleCell(
                label = "الرفع",
                value = HotspotLogic.toArabicBytes(bytesIn),
                valueColor = colors.gold,
                compact = compact,
                modifier = Modifier.weight(1f)
            )
        }
    }
}

@Composable
private fun StatTripleCell(
    label: String,
    value: String,
    valueColor: Color,
    compact: Boolean = false,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    Column(
        modifier = modifier.padding(horizontal = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        Text(
            text = label,
            color = colors.textMuted,
            fontSize = if (compact) 9.sp else 11.sp,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1
        )
        Text(
            text = value,
            color = valueColor,
            fontSize = if (compact) 9.5.sp else 12.sp,
            fontWeight = FontWeight.ExtraBold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}
