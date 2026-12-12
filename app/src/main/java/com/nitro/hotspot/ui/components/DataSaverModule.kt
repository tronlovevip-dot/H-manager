package com.nitro.hotspot.ui.components

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SyncDisabled
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge

@Composable
fun DataSaverModule(
    enabled: Boolean,
    onToggle: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current

    val buttonFill by animateColorAsState(
        targetValue = if (enabled) colors.cyan.copy(alpha = 0.18f) else colors.subCardFill,
        label = "data_saver_fill"
    )
    val buttonBorder by animateColorAsState(
        targetValue = if (enabled) colors.cyan else colors.subCardBorder,
        label = "data_saver_border"
    )
    val iconTint by animateColorAsState(
        targetValue = if (enabled) colors.cyan else colors.textSecondary,
        label = "data_saver_icon"
    )

    CyberGlassCard(
        modifier = modifier,
        cornerRadius = 18.dp,
        contentPadding = 14.dp
    ) {
        Column(
            modifier = Modifier.align(Alignment.CenterHorizontally),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = buttonFill,
                border = BorderStroke(1.3.dp, buttonBorder),
                shadowElevation = if (enabled) 8.dp else 1.dp,
                modifier = Modifier
                    .defaultMinSize(minWidth = 76.dp, minHeight = 62.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(role = Role.Switch) {
                        val next = !enabled
                        AndroidSystemBridge.triggerHaptic(
                            context,
                            if (next) HapticStyle.SUCCESS else HapticStyle.LIGHT
                        )
                        onToggle(next)
                    }
                    .semantics {
                        stateDescription = if (enabled) "مفعل" else "غير مفعل"
                    }
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 18.dp, vertical = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    AnimatedContent(
                        targetState = enabled,
                        transitionSpec = {
                            (fadeIn() + scaleIn(
                                initialScale = 0.78f,
                                animationSpec = spring(stiffness = Spring.StiffnessMedium)
                            )) togetherWith fadeOut()
                        },
                        label = "shield_icon_switch"
                    ) { isEnabled ->
                        Icon(
                            imageVector = if (isEnabled) Icons.Rounded.Shield else Icons.Rounded.SyncDisabled,
                            contentDescription = null,
                            tint = iconTint,
                            modifier = Modifier.size(25.dp)
                        )
                    }

                    Box(
                        modifier = Modifier
                            .width(26.dp)
                            .height(4.dp)
                            .background(
                                color = if (enabled) colors.cyan else colors.textMuted.copy(alpha = 0.35f),
                                shape = CircleShape
                            )
                    )
                }
            }

            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = "إيقاف التحديثات",
                    color = colors.textPrimary,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.ExtraBold
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "تحديثات جوجل",
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        text = "·",
                        color = colors.textMuted,
                        fontSize = 11.sp
                    )
                    Text(
                        text = if (enabled) "مُفعل" else "غير مُفعل",
                        color = if (enabled) colors.cyan else colors.textMuted,
                        fontSize = 11.sp,
                        fontWeight = if (enabled) FontWeight.ExtraBold else FontWeight.SemiBold
                    )
                }
            }
        }
    }
}
