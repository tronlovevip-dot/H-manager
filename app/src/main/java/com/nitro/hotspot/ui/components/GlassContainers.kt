package com.nitro.hotspot.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.nitro.hotspot.ui.theme.LocalNitroColors

@Composable
fun NitroAmbientBackground(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit
) {
    val colors = LocalNitroColors.current
    val cyanGlow = if (colors.isDark) Color(0x1C00F0FF) else Color(0x1A0284C7)
    val goldGlow = if (colors.isDark) Color(0x16F5B041) else Color(0x14D97706)

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(colors.background)
            .background(
                Brush.radialGradient(
                    colors = listOf(cyanGlow, Color.Transparent),
                    center = Offset(220f, 340f),
                    radius = 780f
                )
            )
            .background(
                Brush.radialGradient(
                    colors = listOf(goldGlow, Color.Transparent),
                    center = Offset(900f, 1300f),
                    radius = 720f
                )
            ),
        content = content
    )
}

@Composable
fun GlassDockContainer(
    modifier: Modifier = Modifier,
    cornerRadius: Dp = 26.dp,
    contentPadding: Dp = 18.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    val colors = LocalNitroColors.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(cornerRadius),
        color = colors.glassDockFill,
        border = BorderStroke(1.2.dp, colors.glassDockBorder),
        shadowElevation = if (colors.isDark) 14.dp else 8.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            Color.White.copy(alpha = if (colors.isDark) 0.05f else 0.35f),
                            Color.Transparent
                        )
                    )
                )
                .padding(contentPadding),
            content = content
        )
    }
}

@Composable
fun CyberGlassCard(
    modifier: Modifier = Modifier,
    cornerRadius: Dp = 20.dp,
    borderColor: Color? = null,
    contentPadding: Dp = 14.dp,
    content: @Composable ColumnScope.() -> Unit
) {
    val colors = LocalNitroColors.current
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(cornerRadius),
        color = colors.cyberCardFill,
        border = BorderStroke(1.dp, borderColor ?: colors.cyberCardBorder),
        shadowElevation = if (colors.isDark) 6.dp else 3.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.linearGradient(
                        colors = listOf(
                            Color.White.copy(alpha = if (colors.isDark) 0.045f else 0.45f),
                            Color.Transparent
                        )
                    )
                )
                .padding(contentPadding),
            content = content
        )
    }
}

@Composable
fun CyberSubCard(
    modifier: Modifier = Modifier,
    cornerRadius: Dp = 14.dp,
    borderColor: Color? = null,
    content: @Composable BoxScope.() -> Unit
) {
    val colors = LocalNitroColors.current
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(cornerRadius),
        color = colors.subCardFill,
        border = BorderStroke(1.dp, borderColor ?: colors.subCardBorder)
    ) {
        Box(content = content)
    }
}
