package com.nitro.hotspot.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Android
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CellTower
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.CyberCellPhase
import com.nitro.hotspot.utils.CyberSignatureMath
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * Logo-Free Ultra-Advanced Cybernetic Engineer Signature for the Home Footer.
 * Synchronizes kinetic floating typography, plasma gradient flow, periodic + tap-triggered
 * quantum cipher decode sweep, 4-corner reticle, chromatic RGB micro-glitch echoes,
 * radial plasma wavefront bloom, ionized sparks, laser scan beam, and inward-pulsing wings.
 */
private const val DEFAULT_SIGNATURE_NAME = "Eng.MT / م. محمد طه"
private const val DEFAULT_SIGNATURE_ROLE = "مصمم التطبيق / مبرمج الشبكات"

private fun normalizeSignatureName(raw: String): String {
    val trimmed = raw.trim()
    return if (trimmed.isEmpty() || trimmed.equals("MOHAMMED TAHA", ignoreCase = true)) {
        DEFAULT_SIGNATURE_NAME
    } else {
        trimmed
    }
}

private fun containsArabic(text: String): Boolean =
    text.any { it in '\u0600'..'\u06FF' }

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CyberEngineerSignature(
    developerName: String,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val cleanName = remember(developerName) {
        normalizeSignatureName(developerName)
    }
    val (latinPart, arabicPart) = remember(cleanName) {
        val slashIdx = cleanName.indexOf('/')
        if (slashIdx > 0 && containsArabic(cleanName.substring(slashIdx + 1))) {
            val left = cleanName.substring(0, slashIdx).trim()
            val right = cleanName.substring(slashIdx + 1).trim()
            if (left.isNotEmpty() && !containsArabic(left) && right.isNotEmpty()) {
                left to right
            } else {
                "" to cleanName
            }
        } else if (containsArabic(cleanName)) {
            "" to cleanName
        } else {
            cleanName to ""
        }
    }

    var sweepProgress by remember { mutableFloatStateOf(-1f) }
    var stepTick by remember { mutableIntStateOf(0) }
    var manualTrigger by remember { mutableIntStateOf(0) }

    LaunchedEffect(cleanName, manualTrigger) {
        val isOverdrive = manualTrigger > 0
        val sweepDurationMs = if (isOverdrive) 680L else 1080L
        val frameStepMs = 36L
        if (!isOverdrive) {
            delay(260L)
        }
        while (true) {
            val steps = (sweepDurationMs / frameStepMs).toInt().coerceAtLeast(1)
            for (s in 0..steps) {
                val p = s.toFloat() / steps.toFloat()
                val eased = if (p < 0.5f) 2f * p * p else 1f - (-2f * p + 2f) * (-2f * p + 2f) / 2f
                sweepProgress = eased
                stepTick += 1
                delay(frameStepMs)
            }
            sweepProgress = -1f
            delay(2800L)
        }
    }

    val infiniteTransition = rememberInfiniteTransition(label = "cyberSignature")
    val plasmaShift by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 4200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "plasmaShift"
    )
    val kineticPhase by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = (2.0 * PI).toFloat(),
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2800, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "kineticPhase"
    )
    val tracePacket by infiniteTransition.animateFloat(
        initialValue = -0.35f,
        targetValue = 1.35f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2300, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "tracePacket"
    )
    val glitchPhase by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 3400, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "glitchPhase"
    )

    val decodeTarget = latinPart.ifEmpty { cleanName }
    val frame = remember(decodeTarget, sweepProgress, stepTick) {
        CyberSignatureMath.computeCyberDecodeFrame(decodeTarget, sweepProgress, stepTick)
    }

    val isGlitchBurst = glitchPhase in 0.82f..0.89f || glitchPhase in 0.93f..0.965f
    val cyanColor = if (colors.isDark) Color(0xFF22D3EE) else Color(0xFF0284C7)
    val violetColor = if (colors.isDark) Color(0xFFC084FC) else Color(0xFF7C3AED)
    val hotColor = if (colors.isDark) Color(0xFFFFFFFF) else Color(0xFF1E1B4B)
    val baseInkStart = if (colors.isDark) Color(0xFFE2E8F0) else Color(0xFF0F172A)

    val plasmaBrush = Brush.linearGradient(
        colors = listOf(baseInkStart, cyanColor, hotColor, violetColor, cyanColor, baseInkStart),
        start = Offset(x = -260f + plasmaShift * 520f, y = 0f),
        end = Offset(x = 120f + plasmaShift * 520f, y = 42f)
    )
    val isArabicEnergized = frame.isSweeping && frame.beamProgress in 0.42f..0.96f

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(top = 4.dp)
            .semantics { contentDescription = "$cleanName — $DEFAULT_SIGNATURE_ROLE" }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = { manualTrigger += 1 }
            ),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                // Left animated signal conduit wing
                Box(
                    modifier = Modifier
                        .width(26.dp)
                        .padding(end = 6.dp)
                        .drawBehind {
                            drawLine(
                                brush = Brush.horizontalGradient(listOf(Color.Transparent, cyanColor.copy(alpha = 0.45f))),
                                start = Offset(0f, size.height / 2f),
                                end = Offset(size.width, size.height / 2f),
                                strokeWidth = 1.dp.toPx()
                            )
                        }
                )

                Box(
                    modifier = Modifier
                        .drawWithContent {
                            // Ambient radial hologram aura
                            drawRect(
                                brush = Brush.radialGradient(
                                    colors = listOf(
                                        cyanColor.copy(alpha = if (colors.isDark) 0.16f else 0.10f),
                                        violetColor.copy(alpha = if (colors.isDark) 0.08f else 0.05f),
                                        Color.Transparent
                                    ),
                                    center = Offset(size.width / 2f, size.height / 2f),
                                    radius = size.width * 0.65f
                                )
                            )

                            // Moving plasma bloom tracking the laser head
                            if (frame.isSweeping) {
                                val beamX = (size.width * frame.beamProgress).coerceIn(0f, size.width)
                                drawCircle(
                                    brush = Brush.radialGradient(
                                        colors = listOf(
                                            cyanColor.copy(alpha = if (colors.isDark) 0.48f else 0.28f),
                                            violetColor.copy(alpha = if (colors.isDark) 0.22f else 0.12f),
                                            Color.Transparent
                                        ),
                                        center = Offset(beamX, size.height / 2f),
                                        radius = 28.dp.toPx()
                                    ),
                                    radius = 28.dp.toPx(),
                                    center = Offset(beamX, size.height / 2f)
                                )
                            }

                            drawContent()

                            // 4-Corner Tactical Reticle Lock (Cyan TL/BR + Violet TR/BL)
                            val bracketLen = 6.5.dp.toPx()
                            val stroke = 1.4.dp.toPx()
                            val cyanBracket = cyanColor.copy(alpha = 0.68f)
                            val violetBracket = violetColor.copy(alpha = 0.62f)
                            drawLine(cyanBracket, Offset(0f, 0f), Offset(bracketLen, 0f), stroke)
                            drawLine(cyanBracket, Offset(0f, 0f), Offset(0f, bracketLen), stroke)
                            drawLine(violetBracket, Offset(size.width - bracketLen, 0f), Offset(size.width, 0f), stroke)
                            drawLine(violetBracket, Offset(size.width, 0f), Offset(size.width, bracketLen), stroke)
                            drawLine(violetBracket, Offset(0f, size.height - 2.dp.toPx()), Offset(bracketLen, size.height - 2.dp.toPx()), stroke)
                            drawLine(violetBracket, Offset(0f, size.height - 2.dp.toPx() - bracketLen), Offset(0f, size.height - 2.dp.toPx()), stroke)
                            drawLine(cyanBracket, Offset(size.width - bracketLen, size.height - 2.dp.toPx()), Offset(size.width, size.height - 2.dp.toPx()), stroke)
                            drawLine(cyanBracket, Offset(size.width, size.height - 2.dp.toPx() - bracketLen), Offset(size.width, size.height - 2.dp.toPx()), stroke)

                            // Bottom neural signal trace + traveling energy packet
                            val traceY = size.height
                            drawLine(
                                color = cyanColor.copy(alpha = 0.20f),
                                start = Offset(4.dp.toPx(), traceY),
                                end = Offset(size.width - 4.dp.toPx(), traceY),
                                strokeWidth = 1.4.dp.toPx()
                            )
                            val packetCenter = size.width * tracePacket
                            val packetHalf = size.width * 0.24f
                            drawLine(
                                brush = Brush.horizontalGradient(
                                    colors = listOf(Color.Transparent, cyanColor, violetColor, Color.Transparent),
                                    startX = packetCenter - packetHalf,
                                    endX = packetCenter + packetHalf
                                ),
                                start = Offset((packetCenter - packetHalf).coerceAtLeast(0f), traceY),
                                end = Offset((packetCenter + packetHalf).coerceAtMost(size.width), traceY),
                                strokeWidth = 1.6.dp.toPx()
                            )

                            // Ionized cyber sparks trailing the laser wavefront
                            frame.sparks.forEach { spark ->
                                val sx = size.width * (spark.leftPct / 100f)
                                val sy = (size.height / 2f) + spark.offsetY.dp.toPx()
                                val sz = spark.sizeDp.dp.toPx()
                                drawRect(
                                    color = cyanColor.copy(alpha = spark.opacity),
                                    topLeft = Offset(sx - sz / 2f, sy - sz / 2f),
                                    size = Size(sz, sz)
                                )
                            }

                            // Vertical plasma laser beam locked to the cipher decode wavefront
                            if (frame.isSweeping) {
                                val beamX = (size.width * frame.beamProgress).coerceIn(0f, size.width)
                                drawLine(
                                    brush = Brush.verticalGradient(
                                        colors = listOf(Color.Transparent, cyanColor, hotColor, violetColor, Color.Transparent)
                                    ),
                                    start = Offset(beamX, 0f),
                                    end = Offset(beamX, size.height - 1.dp.toPx()),
                                    strokeWidth = 2.dp.toPx()
                                )
                            }
                        }
                        .padding(horizontal = 10.dp, vertical = 5.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (latinPart.isNotEmpty()) {
                            frame.cells.forEachIndexed { idx, cell ->
                                if (cell.isSpace) {
                                    Text(
                                        text = " ",
                                        style = TextStyle(fontSize = 12.5.sp, fontFamily = FontFamily.Monospace)
                                    )
                                } else {
                                    val floatPx = (sin(kineticPhase - idx * 0.45f) * 2.4f).roundToInt()
                                    Box(
                                        modifier = Modifier.offset { IntOffset(0, floatPx) },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        if (isGlitchBurst) {
                                            Text(
                                                text = cell.displayChar.toString(),
                                                style = TextStyle(
                                                    color = cyanColor.copy(alpha = 0.65f),
                                                    fontSize = 12.5.sp,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    fontFamily = FontFamily.Monospace
                                                ),
                                                modifier = Modifier.offset(x = (-1.6).dp)
                                            )
                                            Text(
                                                text = cell.displayChar.toString(),
                                                style = TextStyle(
                                                    color = violetColor.copy(alpha = 0.60f),
                                                    fontSize = 12.5.sp,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    fontFamily = FontFamily.Monospace
                                                ),
                                                modifier = Modifier.offset(x = 1.6.dp)
                                            )
                                        }

                                        val glyphStyle = when (cell.phase) {
                                            CyberCellPhase.DECODING -> TextStyle(
                                                color = cyanColor,
                                                fontSize = 12.5.sp,
                                                fontWeight = FontWeight.ExtraBold,
                                                fontFamily = FontFamily.Monospace
                                            )
                                            CyberCellPhase.ENERGIZED -> TextStyle(
                                                color = hotColor,
                                                fontSize = 12.5.sp,
                                                fontWeight = FontWeight.Black,
                                                fontFamily = FontFamily.Monospace
                                            )
                                            CyberCellPhase.SETTLED -> TextStyle(
                                                brush = plasmaBrush,
                                                fontSize = 12.5.sp,
                                                fontWeight = FontWeight.ExtraBold,
                                                fontFamily = FontFamily.Monospace
                                            )
                                        }

                                        Text(
                                            text = cell.displayChar.toString(),
                                            style = glyphStyle,
                                            modifier = Modifier.padding(horizontal = 0.6.dp)
                                        )
                                    }
                                }
                            }
                        }

                        if (latinPart.isNotEmpty() && arabicPart.isNotEmpty()) {
                            Text(
                                text = " / ",
                                style = TextStyle(
                                    color = cyanColor.copy(alpha = 0.72f),
                                    fontSize = 12.5.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            )
                        }

                        if (arabicPart.isNotEmpty()) {
                            val arabicFloatPx = (sin(kineticPhase) * 1.6f).roundToInt()
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                                Text(
                                    text = arabicPart,
                                    style = if (isArabicEnergized) {
                                        TextStyle(
                                            color = hotColor,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.ExtraBold
                                        )
                                    } else {
                                        TextStyle(
                                            brush = plasmaBrush,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.ExtraBold
                                        )
                                    },
                                    modifier = Modifier.offset { IntOffset(0, arabicFloatPx) }
                                )
                            }
                        }
                    }
                }

                // Right animated signal conduit wing
                Box(
                    modifier = Modifier
                        .width(26.dp)
                        .padding(start = 6.dp)
                        .drawBehind {
                            drawLine(
                                brush = Brush.horizontalGradient(listOf(cyanColor.copy(alpha = 0.45f), Color.Transparent)),
                                start = Offset(0f, size.height / 2f),
                                end = Offset(size.width, size.height / 2f),
                                strokeWidth = 1.dp.toPx()
                            )
                        }
                )
            }
        }

        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
            Text(
                text = DEFAULT_SIGNATURE_ROLE,
                color = colors.textMuted,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium
            )
        }

        val techItems = remember(colors.isDark) {
            listOf(
                Triple("HTML", Icons.Rounded.Code, if (colors.isDark) Color(0xFFFB923C) else Color(0xFFEA580C)),
                Triple("Kotlin", Icons.Rounded.Bolt, if (colors.isDark) Color(0xFFC084FC) else Color(0xFF7C3AED)),
                Triple("Network", Icons.Rounded.CellTower, if (colors.isDark) Color(0xFF38BDF8) else Color(0xFF0284C7)),
                Triple("Android", Icons.Rounded.Android, if (colors.isDark) Color(0xFF4ADE80) else Color(0xFF16A34A)),
                Triple("Python", Icons.Rounded.Terminal, if (colors.isDark) Color(0xFFFACC15) else Color(0xFFCA8A04)),
                Triple("MikroTik", Icons.Rounded.Router, if (colors.isDark) Color(0xFF22D3EE) else Color(0xFF0891B2)),
                Triple("Graphics", Icons.Rounded.AutoAwesome, if (colors.isDark) Color(0xFFF472B6) else Color(0xFFDB2777)),
                Triple("3D CGI", Icons.Rounded.Layers, if (colors.isDark) Color(0xFF818CF8) else Color(0xFF4F46E5)),
                Triple("Montage", Icons.Rounded.Movie, if (colors.isDark) Color(0xFFFB7185) else Color(0xFFE11D48))
            )
        }

        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            FlowRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 1.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                techItems.forEach { (label, icon, tint) ->
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        Icon(
                            imageVector = icon,
                            contentDescription = null,
                            tint = tint.copy(alpha = 0.90f),
                            modifier = Modifier.size(11.dp)
                        )
                        Text(
                            text = label,
                            color = colors.textMuted.copy(alpha = 0.88f),
                            fontSize = 9.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }
    }
}
