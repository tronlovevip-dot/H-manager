package com.nitro.hotspot.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Eco
import androidx.compose.material.icons.rounded.ManageAccounts
import androidx.compose.material.icons.rounded.RocketLaunch
import androidx.compose.material.icons.rounded.ShowChart
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.SpeedOption
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge

@Composable
fun SpeedSelectorGrid(
    speedOptions: List<SpeedOption>,
    selectedSpeedValue: String,
    onSelectSpeed: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val visibleSpeeds = speedOptions.filter { it.visible }
    val selectedObj = visibleSpeeds.firstOrNull { it.value == selectedSpeedValue } ?: visibleSpeeds.firstOrNull()

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.Speed,
                    contentDescription = null,
                    tint = colors.cyan,
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = "اختار سرعة الإنترنت",
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            if (selectedObj != null) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = colors.cyan,
                        modifier = Modifier.size(14.dp)
                    )
                    Text(
                        text = selectedObj.name,
                        color = colors.gold,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
            val columns = if (maxWidth >= 420.dp) 3 else 2
            val rows = visibleSpeeds.chunked(columns)

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                rows.forEach { rowItems ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        rowItems.forEach { opt ->
                            val isActive = opt.value == selectedSpeedValue
                            SpeedTierCard(
                                option = opt,
                                active = isActive,
                                onClick = {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onSelectSpeed(opt.value)
                                },
                                modifier = Modifier.weight(1f)
                            )
                        }
                        repeat(columns - rowItems.size) {
                            Box(modifier = Modifier.weight(1f))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SpeedTierCard(
    option: SpeedOption,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val borderWidth by animateDpAsState(
        targetValue = if (active) 1.7.dp else 1.dp,
        animationSpec = spring(stiffness = Spring.StiffnessMedium),
        label = "speed_border_width"
    )
    val borderColor by animateColorAsState(
        targetValue = if (active) colors.cyan else colors.pillBorder,
        label = "speed_border_color"
    )
    val iconTint by animateColorAsState(
        targetValue = if (active) colors.cyan else colors.textMuted,
        label = "speed_icon_tint"
    )

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = if (active) colors.cyan.copy(alpha = 0.14f) else colors.pillFill,
        border = BorderStroke(borderWidth, borderColor),
        shadowElevation = if (active) 6.dp else 1.dp,
        modifier = modifier
            .defaultMinSize(minHeight = 54.dp)
            .clip(RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .semantics { selected = active }
    ) {
        Box(
            modifier = Modifier
                .background(
                    if (active) {
                        Brush.linearGradient(
                            colors = listOf(
                                colors.cyan.copy(alpha = 0.12f),
                                colors.gold.copy(alpha = 0.08f)
                            )
                        )
                    } else {
                        Brush.linearGradient(listOf(Color.Transparent, Color.Transparent))
                    }
                )
                .padding(horizontal = 10.dp, vertical = 10.dp),
            contentAlignment = Alignment.CenterStart
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(
                    imageVector = speedIconFor(option.name, option.value),
                    contentDescription = null,
                    tint = iconTint,
                    modifier = Modifier.size(17.dp)
                )
                Text(
                    text = option.name,
                    color = if (active) colors.textPrimary else colors.textSecondary,
                    fontSize = 11.sp,
                    fontWeight = if (active) FontWeight.ExtraBold else FontWeight.Bold,
                    lineHeight = 14.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

private fun speedIconFor(name: String, value: String): ImageVector {
    val lower = "$name $value".lowercase()
    return when {
        "manager" in lower || "إدارة" in lower || "أدارة" in lower -> Icons.Rounded.ManageAccounts
        "eco" in lower || "512" in lower || "اقتصادي" in lower -> Icons.Rounded.Eco
        "slow" in lower || "1m-2m" in lower || "بطي" in lower -> Icons.Rounded.Speed
        "normal" in lower || "2m-4m" in lower || "متوسط" in lower -> Icons.Rounded.ShowChart
        "high" in lower || "4m-8m" in lower || "عالي" in lower -> Icons.Rounded.RocketLaunch
        else -> Icons.Rounded.Bolt
    }
}
