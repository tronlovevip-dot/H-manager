package com.nitro.hotspot.ui.components

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.TopConsumersMath
import com.nitro.hotspot.utils.WeeklyWinnerDeliveryRecord
import com.nitro.hotspot.utils.WeeklyWinnerRewardsMath
import com.nitro.hotspot.utils.WeeklyWinnerShowcaseConfig

private val WeeklyGoldAccent = Color(0xFFF59E0B)

/**
 * Compact celebratory Home screen banner positioned directly below the
 * "Stop Google Updates" (`DataSaverModule`) button.
 * Displays ONLY public winner display name, formatted weekly consumption, and week range.
 */
@Composable
fun WeeklyWinnerHomeBanner(
    showcase: WeeklyWinnerShowcaseConfig,
    modifier: Modifier = Modifier
) {
    if (!WeeklyWinnerRewardsMath.shouldDisplayWeeklyWinnerOnHome(showcase)) return
    val colors = LocalNitroColors.current
    val isJointTie = showcase.isJointTie || showcase.winners.size > 1
    val winnerNames = showcase.winners.joinToString(" • ") { it.customerName }
    val topBytes = showcase.winners.firstOrNull()?.totalBytes ?: 0L
    val weekLabel = if (showcase.startYmd.isNotBlank() && showcase.endYmd.isNotBlank()) {
        TopConsumersMath.formatWeekLabelAr(showcase.startYmd, showcase.endYmd)
    } else {
        showcase.weekId
    }

    CyberGlassCard(
        modifier = modifier.fillMaxWidth(),
        cornerRadius = 18.dp,
        borderColor = WeeklyGoldAccent.copy(alpha = 0.45f),
        contentPadding = 12.dp
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = WeeklyGoldAccent.copy(alpha = 0.16f),
                border = BorderStroke(1.dp, WeeklyGoldAccent.copy(alpha = 0.42f)),
                modifier = Modifier.size(40.dp)
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Rounded.EmojiEvents,
                        contentDescription = null,
                        tint = WeeklyGoldAccent,
                        modifier = Modifier.size(22.dp)
                    )
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
            ) {
                Text(
                    text = "${if (isJointTie) "فائزا الأسبوع المشتركان" else "الفائز الأسبوعي"} · $weekLabel",
                    color = WeeklyGoldAccent,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = winnerNames,
                    color = colors.textPrimary,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "الأعلى استهلاكاً ·",
                        color = colors.textMuted,
                        fontSize = 11.sp
                    )
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Text(
                            text = TopConsumersMath.formatDataVolumeMbGb(topBytes),
                            color = WeeklyGoldAccent,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.ExtraBold,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }
        }
    }
}

/**
 * Private celebratory card rendered ONLY for the winning verified subscriber
 * when an automatic weekly prize code has been delivered to their account.
 */
@Composable
fun WinnerPrizeNoticeCard(
    delivery: WeeklyWinnerDeliveryRecord,
    onUsePrizeCode: (String) -> Unit,
    onAcknowledge: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var copied by remember(delivery.deliveryId) { mutableStateOf(false) }

    val weekLabel = if (delivery.startYmd.isNotBlank() && delivery.endYmd.isNotBlank()) {
        TopConsumersMath.formatWeekLabelAr(delivery.startYmd, delivery.endYmd)
    } else {
        delivery.weekId
    }

    CyberGlassCard(
        modifier = modifier.fillMaxWidth(),
        cornerRadius = 18.dp,
        borderColor = colors.emerald.copy(alpha = 0.50f),
        contentPadding = 14.dp
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.emerald.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, colors.emerald.copy(alpha = 0.42f)),
                        modifier = Modifier.size(40.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = Icons.Rounded.CardGiftcard,
                                contentDescription = null,
                                tint = colors.emerald,
                                modifier = Modifier.size(21.dp)
                            )
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "تهانينا! فزت بجائزة الفائز الأسبوعي",
                            color = colors.emerald,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Black,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            text = "${delivery.giftLabel} · $weekLabel",
                            color = colors.textMuted,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
                IconButton(
                    onClick = { onAcknowledge(delivery.deliveryId) },
                    modifier = Modifier.size(38.dp)
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = "تم الاستلام وإغلاق الإشعار",
                        tint = colors.textMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.subCardFill,
                border = BorderStroke(1.dp, colors.subCardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "كود الجائزة",
                        color = colors.textMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold
                    )
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Text(
                            text = delivery.prizeCode,
                            color = colors.emerald,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Black,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(delivery.prizeCode))
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                        copied = true
                    },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, colors.subCardBorder),
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 44.dp)
                ) {
                    Icon(
                        imageVector = if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                        contentDescription = null,
                        tint = if (copied) colors.emerald else colors.textPrimary,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = if (copied) "تم النسخ" else "نسخ الكود",
                        color = colors.textPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }

                Button(
                    onClick = {
                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                        onUsePrizeCode(delivery.prizeCode)
                    },
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.emerald,
                        contentColor = Color(0xFF04140D)
                    ),
                    modifier = Modifier
                        .weight(1f)
                        .defaultMinSize(minHeight = 44.dp)
                ) {
                    Text(
                        text = "استخدام الكرت الآن",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Black
                    )
                }
            }
        }
    }
}
