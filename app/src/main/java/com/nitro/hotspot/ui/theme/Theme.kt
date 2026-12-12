package com.nitro.hotspot.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import com.nitro.hotspot.data.model.ThemeMode

private val DarkScheme = darkColorScheme(
    primary = NitroPalette.NeonCyan,
    onPrimary = NitroPalette.PureBlack,
    secondary = NitroPalette.NitroGold,
    onSecondary = NitroPalette.PureBlack,
    background = NitroPalette.ObsidianVoid,
    onBackground = Color(0xFFF4F8FF),
    surface = NitroPalette.DeepSlate,
    onSurface = Color(0xFFF4F8FF),
    error = NitroPalette.RoseSoft,
    onError = NitroPalette.PureBlack
)

private val LightScheme = lightColorScheme(
    primary = NitroPalette.SkyAccent,
    onPrimary = Color.White,
    secondary = NitroPalette.DeepAmber,
    onSecondary = Color.White,
    background = NitroPalette.LightCanvas,
    onBackground = Color(0xFF0F172A),
    surface = NitroPalette.LightCard,
    onSurface = Color(0xFF0F172A),
    error = NitroPalette.RoseOffline,
    onError = Color.White
)

@Composable
fun NitroTheme(
    themeMode: ThemeMode = ThemeMode.DARK,
    content: @Composable () -> Unit
) {
    val tokens = if (themeMode == ThemeMode.DARK) DarkNitroColors else LightNitroColors
    val colorScheme = if (themeMode == ThemeMode.DARK) DarkScheme else LightScheme

    CompositionLocalProvider(
        LocalNitroColors provides tokens,
        LocalLayoutDirection provides LayoutDirection.Rtl
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = NitroTypography,
            content = content
        )
    }
}
