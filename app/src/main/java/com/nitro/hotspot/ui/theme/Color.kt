package com.nitro.hotspot.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

object NitroPalette {
    val ObsidianVoid = Color(0xFF070B14)
    val PureBlack = Color(0xFF000000)
    val DeepSlate = Color(0xFF0C1426)
    val MidnightCard = Color(0xFF10192D)

    val NeonCyan = Color(0xFF00F0FF)
    val SkyAccent = Color(0xFF0284C7)
    val NitroGold = Color(0xFFF5B041)
    val DeepAmber = Color(0xFFD97706)

    val EmeraldOnline = Color(0xFF10B981)
    val EmeraldBright = Color(0xFF34D399)
    val RoseOffline = Color(0xFFEF4444)
    val RoseSoft = Color(0xFFF87171)
    val VioletShield = Color(0xFFA78BFA)
    val PinkUpload = Color(0xFFEC4899)

    val LightCanvas = Color(0xFFEEF5FC)
    val LightSurface = Color(0xFFF8FBFF)
    val LightCard = Color(0xFFFFFFFF)
}

@Immutable
data class NitroColorTokens(
    val isDark: Boolean,
    val background: Color,
    val headerBlack: Color,
    val glassDockFill: Color,
    val glassDockBorder: Color,
    val cyberCardFill: Color,
    val cyberCardBorder: Color,
    val subCardFill: Color,
    val subCardBorder: Color,
    val pillFill: Color,
    val pillBorder: Color,
    val textPrimary: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val cyan: Color,
    val gold: Color,
    val emerald: Color,
    val danger: Color,
    val divider: Color,
    val trackBg: Color
)

val DarkNitroColors = NitroColorTokens(
    isDark = true,
    background = NitroPalette.ObsidianVoid,
    headerBlack = NitroPalette.PureBlack,
    glassDockFill = Color(0xCF0D1526),
    glassDockBorder = Color(0x3D00F0FF),
    cyberCardFill = Color(0x9E0F192E),
    cyberCardBorder = Color(0x2E00F0FF),
    subCardFill = Color(0x7815223B),
    subCardBorder = Color(0x26FFFFFF),
    pillFill = Color(0x88111B30),
    pillBorder = Color(0x2BFFFFFF),
    textPrimary = Color(0xFFF4F8FF),
    textSecondary = Color(0xFFCBD5E1),
    textMuted = Color(0xFF8FA3C4),
    cyan = NitroPalette.NeonCyan,
    gold = NitroPalette.NitroGold,
    emerald = NitroPalette.EmeraldBright,
    danger = NitroPalette.RoseSoft,
    divider = Color(0x2400F0FF),
    trackBg = Color(0xFF1A253C)
)

val LightNitroColors = NitroColorTokens(
    isDark = false,
    background = NitroPalette.LightCanvas,
    headerBlack = NitroPalette.PureBlack,
    glassDockFill = Color(0xECFFFFFF),
    glassDockBorder = Color(0x400284C7),
    cyberCardFill = Color(0xE8F8FBFF),
    cyberCardBorder = Color(0x2B0284C7),
    subCardFill = Color(0xD8EFF6FF),
    subCardBorder = Color(0x260F172A),
    pillFill = Color(0xE0FFFFFF),
    pillBorder = Color(0x290284C7),
    textPrimary = Color(0xFF0F172A),
    textSecondary = Color(0xFF334155),
    textMuted = Color(0xFF64748B),
    cyan = NitroPalette.SkyAccent,
    gold = NitroPalette.DeepAmber,
    emerald = NitroPalette.EmeraldOnline,
    danger = NitroPalette.RoseOffline,
    divider = Color(0x240284C7),
    trackBg = Color(0xFFDCE7F5)
)

val LocalNitroColors = staticCompositionLocalOf { DarkNitroColors }
