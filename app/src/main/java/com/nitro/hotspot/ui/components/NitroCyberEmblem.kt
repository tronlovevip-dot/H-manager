package com.nitro.hotspot.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.ui.theme.NitroPalette

private data class PlexusEdge(
    val x1: Float,
    val y1: Float,
    val x2: Float,
    val y2: Float,
    val isGold: Boolean = false
)

private val plexusNodes = listOf(
    Offset(0.10f, 0.28f),
    Offset(0.24f, 0.14f),
    Offset(0.42f, 0.22f),
    Offset(0.60f, 0.14f),
    Offset(0.78f, 0.20f),
    Offset(0.90f, 0.34f),
    Offset(0.86f, 0.72f),
    Offset(0.66f, 0.86f),
    Offset(0.48f, 0.78f),
    Offset(0.28f, 0.86f),
    Offset(0.14f, 0.68f),
    Offset(0.50f, 0.48f)
)

private val plexusEdges = listOf(
    PlexusEdge(0.10f, 0.28f, 0.24f, 0.14f),
    PlexusEdge(0.24f, 0.14f, 0.42f, 0.22f),
    PlexusEdge(0.42f, 0.22f, 0.60f, 0.14f, isGold = true),
    PlexusEdge(0.60f, 0.14f, 0.78f, 0.20f),
    PlexusEdge(0.78f, 0.20f, 0.90f, 0.34f, isGold = true),
    PlexusEdge(0.90f, 0.34f, 0.86f, 0.72f),
    PlexusEdge(0.86f, 0.72f, 0.66f, 0.86f, isGold = true),
    PlexusEdge(0.66f, 0.86f, 0.48f, 0.78f),
    PlexusEdge(0.48f, 0.78f, 0.28f, 0.86f),
    PlexusEdge(0.28f, 0.86f, 0.14f, 0.68f, isGold = true),
    PlexusEdge(0.14f, 0.68f, 0.10f, 0.28f),
    PlexusEdge(0.24f, 0.14f, 0.50f, 0.48f, isGold = true),
    PlexusEdge(0.60f, 0.14f, 0.50f, 0.48f),
    PlexusEdge(0.14f, 0.68f, 0.50f, 0.48f),
    PlexusEdge(0.86f, 0.72f, 0.50f, 0.48f, isGold = true)
)

/**
 * Frameless animated cyber-plexus emblem seamlessly rendered directly on pure black (#000000)
 * without any card background, border, or outer box padding.
 */
@Composable
fun NitroCyberEmblem(
    siteName: String,
    modifier: Modifier = Modifier,
    width: Dp = 134.dp,
    height: Dp = 56.dp
) {
    val transition = rememberInfiniteTransition(label = "nitro_emblem")
    val pulse by transition.animateFloat(
        initialValue = 0.55f,
        targetValue = 1.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 2200, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "emblem_pulse"
    )
    val sweep by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 3200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "emblem_sweep"
    )

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Box(
            modifier = modifier
                .width(width)
                .height(height)
                .semantics { contentDescription = "شعار $siteName 5G-NET" },
            contentAlignment = Alignment.Center
        ) {
            Canvas(modifier = Modifier.matchParentSize()) {
                val w = size.width
                val h = size.height

                // Ambient glow aura blending directly onto pure #000000 canvas
                drawCircle(
                    brush = Brush.radialGradient(
                        colors = listOf(
                            NitroPalette.NeonCyan.copy(alpha = 0.20f * pulse),
                            Color.Transparent
                        ),
                        center = Offset(w * 0.46f, h * 0.48f),
                        radius = w * 0.52f
                    ),
                    radius = w * 0.52f,
                    center = Offset(w * 0.46f, h * 0.48f)
                )

                // Wireframe plexus lattice
                plexusEdges.forEach { edge ->
                    val baseColor = if (edge.isGold) NitroPalette.NitroGold else NitroPalette.NeonCyan
                    drawLine(
                        color = baseColor.copy(alpha = 0.34f + 0.24f * pulse),
                        start = Offset(edge.x1 * w, edge.y1 * h),
                        end = Offset(edge.x2 * w, edge.y2 * h),
                        strokeWidth = 1.6f,
                        cap = StrokeCap.Round
                    )
                }

                // Wing chevron arc framing the wordmark
                val arcPath = Path().apply {
                    moveTo(w * 0.14f, h * 0.36f)
                    lineTo(w * 0.50f, h * 0.12f)
                    lineTo(w * 0.86f, h * 0.36f)
                }
                drawPath(
                    path = arcPath,
                    brush = Brush.horizontalGradient(
                        colors = listOf(
                            NitroPalette.NeonCyan.copy(alpha = 0.7f),
                            NitroPalette.NitroGold.copy(alpha = 0.9f),
                            NitroPalette.NeonCyan.copy(alpha = 0.7f)
                        )
                    ),
                    style = Stroke(width = 2.1f, cap = StrokeCap.Round)
                )

                // Nodes with animated energy highlight
                plexusNodes.forEachIndexed { idx, node ->
                    val nodePhase = ((sweep * plexusNodes.size - idx + plexusNodes.size) % plexusNodes.size)
                    val highlight = (1f - (nodePhase / 3f).coerceIn(0f, 1f))
                    val c = if (idx % 3 == 0) NitroPalette.NitroGold else NitroPalette.NeonCyan
                    drawCircle(
                        color = c.copy(alpha = 0.45f + 0.55f * highlight),
                        radius = 2.1f + highlight * 1.4f,
                        center = Offset(node.x * w, node.y * h)
                    )
                }
            }

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(2.dp)
                ) {
                    Text(
                        text = if (siteName.isBlank()) "NiTRO" else siteName,
                        color = Color(0xFFF5FAFF),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Black,
                        fontFamily = FontFamily.SansSerif,
                        letterSpacing = 1.4.sp
                    )
                }
                Text(
                    text = "5G-NET",
                    color = NitroPalette.NitroGold,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.ExtraBold,
                    fontFamily = FontFamily.Monospace,
                    letterSpacing = 2.0.sp
                )
            }
        }
    }
}
