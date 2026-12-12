package com.nitro.hotspot.ui.screens.profile

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.foundation.layout.heightIn
import com.nitro.hotspot.data.model.GiftBoxPrizeStatus
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.LuckGameType
import com.nitro.hotspot.data.model.UserMyPrizeRecord
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.LuckGameLogic
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
internal fun GiftBoxModalDialog(
    gifts: List<UserMyPrizeRecord>,
    onRefresh: () -> Unit,
    onSoftDelete: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val timeFmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }
    val visibleGifts = remember(gifts) { LuckGameLogic.filterVisibleCustomerGifts(gifts) }
    var expandedGiftId by remember { mutableStateOf<String?>(null) }
    var copiedGiftId by remember { mutableStateOf<String?>(null) }
    var copyWarningMsg by remember { mutableStateOf<String?>(null) }
    var pendingDeleteGift by remember { mutableStateOf<UserMyPrizeRecord?>(null) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xD9050814))
                .clickable { onDismiss() }
                .padding(16.dp),
            contentAlignment = Alignment.Center
        ) {
            GlassDockContainer(
                cornerRadius = 26.dp,
                contentPadding = 16.dp,
                modifier = Modifier
                    .widthIn(max = 520.dp)
                    .fillMaxWidth()
                    .clickable(enabled = false) {}
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.CardGiftcard,
                            contentDescription = null,
                            tint = colors.gold,
                            modifier = Modifier.size(22.dp)
                        )
                        Column {
                            Text(
                                text = "صندوق الهدايا | الهدايا",
                                color = colors.textPrimary,
                                fontSize = 15.5.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "عدد الهدايا المحفوظة: ${visibleGifts.size}",
                                color = colors.gold,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Surface(
                            shape = CircleShape,
                            color = colors.subCardFill,
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .clickable {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onRefresh()
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Rounded.Refresh, contentDescription = "تحديث", tint = colors.cyan, modifier = Modifier.size(18.dp))
                            }
                        }
                        Surface(
                            shape = CircleShape,
                            color = colors.subCardFill,
                            modifier = Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .clickable(onClick = onDismiss)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(Icons.Rounded.Close, contentDescription = "إغلاق", tint = colors.textMuted, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }

                if (!copyWarningMsg.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = colors.gold.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.48f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { copyWarningMsg = null }
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = colors.gold, modifier = Modifier.size(17.dp))
                            Text(copyWarningMsg.orEmpty(), color = colors.gold, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                if (visibleGifts.isEmpty()) {
                    CyberSubCard(cornerRadius = 16.dp, modifier = Modifier.fillMaxWidth()) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Rounded.CardGiftcard, contentDescription = null, tint = colors.textMuted, modifier = Modifier.size(30.dp))
                            Text(
                                text = "صندوق الهدايا فارغ حالياً",
                                color = colors.textPrimary,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "عند فوزك في لعبة بطائق نيترو سيُحفظ كود الجائزة هنا تلقائياً لترجع إليه في أي وقت.",
                                color = colors.textMuted,
                                fontSize = 11.sp,
                                textAlign = TextAlign.Center
                            )
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 430.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        visibleGifts.forEach { gift ->
                            val statusMeta = LuckGameLogic.resolveGiftBoxStatus(gift)
                            val statusColor = when (statusMeta.codeStatus) {
                                GiftBoxPrizeStatus.AVAILABLE -> colors.emerald
                                GiftBoxPrizeStatus.USED -> colors.cyan
                                GiftBoxPrizeStatus.EXPIRED -> colors.danger
                            }
                            val isExpanded = expandedGiftId == gift.prizeDeliveryId
                            val isCopied = copiedGiftId == gift.prizeDeliveryId

                            CyberSubCard(
                                cornerRadius = 16.dp,
                                borderColor = statusColor.copy(alpha = 0.45f),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = gift.prizeProfile.ifBlank { "جائزة نيترو" },
                                            color = colors.textPrimary,
                                            fontSize = 13.5.sp,
                                            fontWeight = FontWeight.Black,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = statusColor.copy(alpha = 0.16f),
                                            border = BorderStroke(1.dp, statusColor.copy(alpha = 0.45f))
                                        ) {
                                            Text(
                                                text = statusMeta.labelAr,
                                                color = statusColor,
                                                fontSize = 10.sp,
                                                fontWeight = FontWeight.Bold,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                            )
                                        }
                                    }

                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = Color.Black.copy(alpha = 0.25f),
                                        border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.42f)),
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(
                                                text = gift.prizeCode,
                                                color = colors.gold,
                                                fontSize = 16.sp,
                                                fontWeight = FontWeight.Black,
                                                fontFamily = FontFamily.Monospace,
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                                            )
                                        }
                                    }

                                    Text(
                                        text = "تاريخ الفوز: ${timeFmt.format(Date(gift.awardedAtMillis))}",
                                        color = colors.textMuted,
                                        fontSize = 10.5.sp
                                    )

                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = colors.cyan.copy(alpha = 0.15f),
                                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                                            modifier = Modifier
                                                .weight(1.2f)
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable {
                                                    val ok = AndroidSystemBridge.copyToClipboard(context, "NITRO Gift Code", gift.prizeCode)
                                                    if (ok) {
                                                        copiedGiftId = gift.prizeDeliveryId
                                                        copyWarningMsg = if (!statusMeta.canCopyNormally) statusMeta.hintAr else null
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                                    }
                                                }
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                                                horizontalArrangement = Arrangement.Center,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(
                                                    imageVector = if (isCopied) Icons.Rounded.CheckCircle else Icons.Rounded.ContentCopy,
                                                    contentDescription = null,
                                                    tint = colors.cyan,
                                                    modifier = Modifier.size(14.dp)
                                                )
                                                Spacer(Modifier.width(4.dp))
                                                Text(if (isCopied) "تم النسخ" else "نسخ الكود", color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Black)
                                            }
                                        }

                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = colors.subCardFill,
                                            border = BorderStroke(1.dp, colors.subCardBorder),
                                            modifier = Modifier
                                                .weight(1f)
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable {
                                                    expandedGiftId = if (isExpanded) null else gift.prizeDeliveryId
                                                }
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                                                horizontalArrangement = Arrangement.Center,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(
                                                    imageVector = if (isExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                                    contentDescription = null,
                                                    tint = colors.textSecondary,
                                                    modifier = Modifier.size(15.dp)
                                                )
                                                Spacer(Modifier.width(3.dp))
                                                Text("التفاصيل", color = colors.textSecondary, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }

                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = colors.danger.copy(alpha = 0.14f),
                                            border = BorderStroke(1.dp, colors.danger.copy(alpha = 0.45f)),
                                            modifier = Modifier
                                                .weight(0.8f)
                                                .clip(RoundedCornerShape(10.dp))
                                                .clickable { pendingDeleteGift = gift }
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                                                horizontalArrangement = Arrangement.Center,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(Icons.Rounded.DeleteOutline, contentDescription = null, tint = colors.danger, modifier = Modifier.size(14.dp))
                                                Spacer(Modifier.width(3.dp))
                                                Text("حذف", color = colors.danger, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }

                                    if (isExpanded) {
                                        HorizontalDivider(color = colors.divider)
                                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                            Text(
                                                text = "مصدر الجائزة: ${LuckGameType.displayHistoryLabel(gift.sourceGame)}",
                                                color = colors.textSecondary,
                                                fontSize = 10.5.sp
                                            )
                                            if (gift.cardId.isNotBlank()) {
                                                Text("معرف البطاقة: ${gift.cardId}", color = colors.textMuted, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                                            }
                                            if (gift.roundId.isNotBlank()) {
                                                Text("معرف الجولة: ${gift.roundId}", color = colors.textMuted, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                                            }
                                            Text(statusMeta.hintAr, color = statusColor, fontSize = 10.5.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val toDelete = pendingDeleteGift
    if (toDelete != null) {
        AlertDialog(
            onDismissRequest = { pendingDeleteGift = null },
            title = { Text("إخفاء الهدية من حسابك", fontWeight = FontWeight.Black) },
            text = {
                Text(
                    text = LuckGameLogic.GIFT_BOX_SOFT_DELETE_NOTICE_AR,
                    fontSize = 12.5.sp
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onSoftDelete(toDelete.prizeDeliveryId)
                        pendingDeleteGift = null
                    }
                ) {
                    Text("إخفاء الآن", color = colors.danger, fontWeight = FontWeight.Black)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteGift = null }) {
                    Text("إلغاء", color = colors.textMuted)
                }
            }
        )
    }
}
