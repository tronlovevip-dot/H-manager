package com.nitro.hotspot.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AdminPanelSettings
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Smartphone
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.ThemeMode
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic

@Composable
fun HeaderStatusBar(
    siteName: String,
    networkBannerTitle: String,
    isOnline: Boolean,
    themeMode: ThemeMode,
    onToggleTheme: () -> Unit,
    onOpenApps: (() -> Unit)? = null,
    onOpenAdminMenu: (() -> Unit)? = null,
    adminMenuContent: (@Composable () -> Unit)? = null,
    onOpenSubscriberMenu: (() -> Unit)? = null,
    subscriberMenuContent: (@Composable () -> Unit)? = null,
    customerGreetingName: String? = null,
    isVoucherLoggedIn: Boolean = false,
    onVoucherLogout: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val statusDisplay = HotspotLogic.getConnectionStatusDisplay(isOnline)
    val transition = rememberInfiniteTransition(label = "header_status")

    val sonarScale by transition.animateFloat(
        initialValue = 1.0f,
        targetValue = 2.3f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1500, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "sonar_scale"
    )
    val sonarAlpha by transition.animateFloat(
        initialValue = 0.72f,
        targetValue = 0.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1500, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "sonar_alpha"
    )
    val offlineBlink by transition.animateFloat(
        initialValue = 1.0f,
        targetValue = 0.42f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 650, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse
        ),
        label = "offline_blink"
    )

    val badgeFill by animateColorAsState(
        targetValue = if (isOnline) Color(0x2610B981) else Color(0x36EF4444),
        label = "badge_fill"
    )
    val badgeBorder by animateColorAsState(
        targetValue = if (isOnline) Color(0x7534D399) else Color(0xB8EF4444),
        label = "badge_border"
    )
    val badgeTextColor by animateColorAsState(
        targetValue = if (isOnline) Color(0xFF6EE7B7) else Color(0xFFFCA5A5),
        label = "badge_text"
    )

    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(NitroPalette.PureBlack)
            .statusBarsPadding()
            .padding(horizontal = 10.dp, vertical = 6.dp)
    ) {
        // Start (Right in RTL): Live Connectivity Indicator + Network Banner Subtitle
        Column(
            modifier = Modifier
                .align(Alignment.CenterStart)
                .padding(end = 4.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
            horizontalAlignment = Alignment.Start
        ) {
            Surface(
                shape = CircleShape,
                color = badgeFill,
                border = BorderStroke(1.dp, badgeBorder),
                modifier = Modifier
                    .alpha(if (isOnline) 1f else offlineBlink)
                    .semantics { contentDescription = statusDisplay.ariaLabel }
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Box(
                        modifier = Modifier.size(10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        val dotColor = if (isOnline) NitroPalette.EmeraldOnline else NitroPalette.RoseOffline
                        Box(
                            modifier = Modifier
                                .size(9.dp)
                                .scale(sonarScale)
                                .alpha(sonarAlpha)
                                .background(dotColor, CircleShape)
                        )
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .background(dotColor, CircleShape)
                        )
                    }
                    Text(
                        text = if (isOnline) statusDisplay.compactLabel else statusDisplay.label,
                        color = badgeTextColor,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.ExtraBold,
                        maxLines = 1
                    )
                }
            }

            val greetingLabel = customerGreetingName?.trim()?.takeIf { it.isNotEmpty() }?.let { "مرحباً، $it" }
            Text(
                text = greetingLabel ?: networkBannerTitle,
                color = if (greetingLabel != null) NitroPalette.NeonCyan else NitroPalette.NitroGold.copy(alpha = 0.88f),
                fontSize = if (greetingLabel != null) 10.sp else 9.5.sp,
                fontWeight = if (greetingLabel != null) FontWeight.ExtraBold else FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }

        // Exact Dead Center: Frameless animated NITRO emblem on pure #000000
        NitroCyberEmblem(
            siteName = siteName,
            modifier = Modifier.align(Alignment.Center),
            width = 122.dp,
            height = 50.dp
        )

        // End (Left in RTL): Action buttons (>= 48dp accessible targets)
        Row(
            modifier = Modifier.align(Alignment.CenterEnd),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            if (onOpenAdminMenu != null) {
                Box {
                    Surface(
                        shape = CircleShape,
                        color = Color(0x26F5B041),
                        border = BorderStroke(1.dp, Color(0x70F5B041)),
                        modifier = Modifier
                            .defaultMinSize(minWidth = 46.dp, minHeight = 46.dp)
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onOpenAdminMenu()
                            }
                            .semantics { contentDescription = "قائمة الإدارة العليا MT" }
                    ) {
                        Box(
                            modifier = Modifier.padding(10.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.AdminPanelSettings,
                                contentDescription = null,
                                tint = NitroPalette.NitroGold,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                    adminMenuContent?.invoke()
                }
            } else if (onOpenSubscriberMenu != null) {
                if (isVoucherLoggedIn && onVoucherLogout != null) {
                    Surface(
                        shape = CircleShape,
                        color = Color(0x24EF4444),
                        border = BorderStroke(1.dp, Color(0x70EF4444)),
                        modifier = Modifier
                            .defaultMinSize(minWidth = 44.dp, minHeight = 44.dp)
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                                onVoucherLogout()
                            }
                            .semantics { contentDescription = "خروج من الكرت" }
                    ) {
                        Box(
                            modifier = Modifier.padding(9.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Logout,
                                contentDescription = "خروج من الكرت",
                                tint = Color(0xFFFCA5A5),
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
                Box {
                    Surface(
                        shape = CircleShape,
                        color = Color(0x14FFFFFF),
                        border = BorderStroke(1.dp, Color(0x3800F0FF)),
                        modifier = Modifier
                            .defaultMinSize(minWidth = 44.dp, minHeight = 44.dp)
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onOpenSubscriberMenu()
                            }
                            .semantics { contentDescription = "القائمة المنسدلة" }
                    ) {
                        Box(
                            modifier = Modifier.padding(9.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Layers,
                                contentDescription = null,
                                tint = NitroPalette.NeonCyan,
                                modifier = Modifier.size(19.dp)
                            )
                        }
                    }
                    subscriberMenuContent?.invoke()
                }
            } else if (isVoucherLoggedIn && onVoucherLogout != null) {
                Surface(
                    shape = CircleShape,
                    color = Color(0x24EF4444),
                    border = BorderStroke(1.dp, Color(0x70EF4444)),
                    modifier = Modifier
                        .defaultMinSize(minWidth = 46.dp, minHeight = 46.dp)
                        .clickable {
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.MEDIUM)
                            onVoucherLogout()
                        }
                        .semantics { contentDescription = "خروج من الكرت" }
                ) {
                    Box(
                        modifier = Modifier.padding(10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Logout,
                            contentDescription = "خروج من الكرت",
                            tint = Color(0xFFFCA5A5),
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
            } else if (onOpenApps != null) {
                Surface(
                    shape = CircleShape,
                    color = Color(0x14FFFFFF),
                    border = BorderStroke(1.dp, Color(0x2E00F0FF)),
                    modifier = Modifier
                        .defaultMinSize(minWidth = 46.dp, minHeight = 46.dp)
                        .clickable {
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                            onOpenApps()
                        }
                        .semantics { contentDescription = "تطبيقات الشبكة" }
                ) {
                    Box(
                        modifier = Modifier.padding(10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Smartphone,
                            contentDescription = null,
                            tint = NitroPalette.NeonCyan,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
            }

            Surface(
                shape = CircleShape,
                color = Color(0x14FFFFFF),
                border = BorderStroke(1.dp, Color(0x30F5B041)),
                modifier = Modifier
                    .defaultMinSize(minWidth = 46.dp, minHeight = 46.dp)
                    .clickable {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                        onToggleTheme()
                    }
                    .semantics {
                        contentDescription = if (themeMode == ThemeMode.DARK) {
                            "تبديل إلى الوضع النهاري"
                        } else {
                            "تبديل إلى الوضع الليلي"
                        }
                    }
            ) {
                Box(
                    modifier = Modifier.padding(10.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = if (themeMode == ThemeMode.DARK) {
                            Icons.Rounded.LightMode
                        } else {
                            Icons.Rounded.DarkMode
                        },
                        contentDescription = null,
                        tint = NitroPalette.NitroGold,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }
    }
}
