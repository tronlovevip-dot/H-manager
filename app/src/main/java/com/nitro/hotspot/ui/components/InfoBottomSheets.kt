package com.nitro.hotspot.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.LocalOffer
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.InfoSheetKind
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NitroInfoBottomSheet(
    activeSheet: InfoSheetKind?,
    config: HotspotConfig,
    onDismiss: () -> Unit
) {
    if (activeSheet == null) return

    val context = LocalContext.current
    val colors = LocalNitroColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var salesQuery by remember(activeSheet) { mutableStateOf("") }
    var copiedPoint by remember(activeSheet) { mutableStateOf<String?>(null) }

    LaunchedEffect(copiedPoint) {
        if (copiedPoint != null) {
            delay(1800)
            copiedPoint = null
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = colors.glassDockFill,
        contentColor = colors.textPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
                .padding(bottom = 26.dp)
                .heightIn(max = 560.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Sheet Header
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
                        color = colors.cyan.copy(alpha = 0.14f),
                        border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.42f)),
                        modifier = Modifier.size(42.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = when (activeSheet) {
                                    InfoSheetKind.PRICE -> Icons.Rounded.Sell
                                    InfoSheetKind.SELL_POINT -> Icons.Rounded.LocationOn
                                    InfoSheetKind.INFO -> Icons.Rounded.Info
                                },
                                contentDescription = null,
                                tint = if (activeSheet == InfoSheetKind.INFO) colors.cyan else colors.gold,
                                modifier = Modifier.size(21.dp)
                            )
                        }
                    }

                    Column {
                        Text(
                            text = when (activeSheet) {
                                InfoSheetKind.PRICE -> "أسعار الكروت"
                                InfoSheetKind.SELL_POINT -> "أماكن البيع"
                                InfoSheetKind.INFO -> "معلومات الشبكة"
                            },
                            color = colors.textPrimary,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Black
                        )
                        Text(
                            text = when (activeSheet) {
                                InfoSheetKind.PRICE -> "اختر الباقة المناسبة لاستخدامك"
                                InfoSheetKind.SELL_POINT -> "${config.salesPoints.size} نقطة بيع متاحة"
                                InfoSheetKind.INFO -> config.networkBannerTitle
                            },
                            color = colors.textMuted,
                            fontSize = 11.5.sp
                        )
                    }
                }

                CyberSubCard(
                    cornerRadius = 12.dp,
                    modifier = Modifier
                        .size(46.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .clickable {
                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                            onDismiss()
                        }
                ) {
                    Box(
                        modifier = Modifier.matchParentSize(),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "إغلاق النافذة",
                            tint = colors.cyan
                        )
                    }
                }
            }

            HorizontalDivider(color = colors.divider)

            when (activeSheet) {
                InfoSheetKind.PRICE -> {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        itemsIndexed(config.packages) { _, pkg ->
                            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 13.dp) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(
                                        modifier = Modifier.weight(1f),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Text(
                                            text = pkg.title,
                                            color = colors.textPrimary,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.ExtraBold
                                        )
                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Schedule,
                                                contentDescription = null,
                                                tint = colors.gold,
                                                modifier = Modifier.size(14.dp)
                                            )
                                            Text(
                                                text = pkg.time,
                                                color = colors.textMuted,
                                                fontSize = 11.5.sp
                                            )
                                            Text(text = "·", color = colors.textMuted, fontSize = 11.5.sp)
                                            Text(
                                                text = pkg.size,
                                                color = colors.textMuted,
                                                fontSize = 11.5.sp
                                            )
                                        }
                                    }

                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            text = pkg.price,
                                            color = colors.gold,
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                        Text(
                                            text = pkg.speed,
                                            color = colors.cyan,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                    }
                                }
                            }
                        }

                        if (config.offers.isNotBlank()) {
                            item {
                                Surface(
                                    shape = RoundedCornerShape(16.dp),
                                    color = colors.gold.copy(alpha = 0.13f),
                                    border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.40f))
                                ) {
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(14.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.LocalOffer,
                                                contentDescription = null,
                                                tint = colors.gold,
                                                modifier = Modifier.size(15.dp)
                                            )
                                            Text(
                                                text = "عروض خاصة",
                                                color = colors.gold,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.ExtraBold
                                            )
                                        }
                                        Text(
                                            text = config.offers,
                                            color = colors.textSecondary,
                                            fontSize = 12.sp,
                                            textAlign = TextAlign.Center,
                                            lineHeight = 18.sp
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                InfoSheetKind.SELL_POINT -> {
                    val filtered = config.salesPoints.filter {
                        salesQuery.isBlank() || it.contains(salesQuery.trim(), ignoreCase = true)
                    }

                    OutlinedTextField(
                        value = salesQuery,
                        onValueChange = { salesQuery = it },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        placeholder = {
                            Text(
                                text = "ابحث عن اسم البقالة أو المنطقة...",
                                fontSize = 13.sp
                            )
                        },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Rounded.Search,
                                contentDescription = null,
                                tint = colors.textMuted
                            )
                        },
                        shape = RoundedCornerShape(14.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = colors.cyan,
                            unfocusedBorderColor = colors.subCardBorder,
                            focusedTextColor = colors.textPrimary,
                            unfocusedTextColor = colors.textPrimary
                        )
                    )

                    CyberSubCard(
                        cornerRadius = 16.dp,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (filtered.isEmpty()) {
                            Text(
                                text = "لا توجد نقاط بيع مطابقة للبحث",
                                color = colors.textMuted,
                                fontSize = 12.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(24.dp)
                            )
                        } else {
                            LazyColumn(modifier = Modifier.fillMaxWidth()) {
                                itemsIndexed(filtered) { idx, point ->
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .defaultMinSize(minHeight = 50.dp)
                                            .clickable {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                AndroidSystemBridge.copyToClipboard(context, "نقطة بيع نيترو", point)
                                                copiedPoint = point
                                            }
                                            .padding(horizontal = 14.dp, vertical = 12.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = point.replace("\t", " "),
                                            color = colors.textPrimary,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            modifier = Modifier.weight(1f)
                                        )
                                        if (copiedPoint == point) {
                                            Row(
                                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Icon(
                                                    imageVector = Icons.Rounded.Check,
                                                    contentDescription = null,
                                                    tint = colors.cyan,
                                                    modifier = Modifier.size(15.dp)
                                                )
                                                Text(
                                                    text = "تم النسخ",
                                                    color = colors.cyan,
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold
                                                )
                                            }
                                        }
                                    }
                                    if (idx < filtered.lastIndex) {
                                        HorizontalDivider(color = colors.divider)
                                    }
                                }
                            }
                        }
                    }
                }

                InfoSheetKind.INFO -> {
                    LazyColumn(
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        item {
                            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 14.dp) {
                                Text(
                                    text = "نبذة عن ${config.networkBannerTitle}",
                                    color = colors.cyan,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = config.textSlider,
                                    color = colors.textSecondary,
                                    fontSize = 12.5.sp,
                                    lineHeight = 19.sp
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    CyberSubCard(
                                        cornerRadius = 12.dp,
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(12.dp),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Wifi,
                                                contentDescription = null,
                                                tint = colors.cyan,
                                                modifier = Modifier.size(20.dp)
                                            )
                                            Text(
                                                text = "سرعة فائقة 5G",
                                                color = colors.textPrimary,
                                                fontSize = 11.5.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                    CyberSubCard(
                                        cornerRadius = 12.dp,
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(12.dp),
                                            horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Shield,
                                                contentDescription = null,
                                                tint = colors.gold,
                                                modifier = Modifier.size(20.dp)
                                            )
                                            Text(
                                                text = "حماية كاملة",
                                                color = colors.textPrimary,
                                                fontSize = 11.5.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        item {
                            CyberGlassCard(cornerRadius = 16.dp, contentPadding = 14.dp) {
                                Text(
                                    text = "ملاحظات مهمة",
                                    color = colors.gold,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    config.notes.forEach { note ->
                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalAlignment = Alignment.Top
                                        ) {
                                            Text(
                                                text = "·",
                                                color = colors.cyan,
                                                fontSize = 14.sp,
                                                fontWeight = FontWeight.Black
                                            )
                                            Text(
                                                text = note,
                                                color = colors.textSecondary,
                                                fontSize = 12.sp,
                                                lineHeight = 18.sp
                                            )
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
}
