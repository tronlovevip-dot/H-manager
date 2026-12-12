package com.nitro.hotspot.ui.screens.admin

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.rounded.WorkspacePremium
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.nitro.hotspot.data.model.CustomerVoucherUsageRecord
import com.nitro.hotspot.data.model.LocalCustomerRecord
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.TopConsumersMath
import com.nitro.hotspot.utils.WeeklyConsumerRankEntry
import com.nitro.hotspot.utils.WeeklyPrizeCodeRecord
import com.nitro.hotspot.utils.WeeklyPrizeCodeStatus
import com.nitro.hotspot.utils.WeeklyTopConsumerArchiveRecord
import com.nitro.hotspot.utils.WeeklyWinnerDeliveryRecord
import com.nitro.hotspot.utils.WeeklyWinnerEntry
import com.nitro.hotspot.utils.WeeklyWinnerRewardConfig
import com.nitro.hotspot.utils.WeeklyWinnerRewardsMath
import com.nitro.hotspot.utils.WeeklyWinnerShowcaseConfig
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val GoldAccent = Color(0xFFF59E0B)
private val SilverAccent = Color(0xFF94A3B8)
private val BronzeAccent = Color(0xFFEA580C)

@Composable
internal fun AdminTopConsumersTab(
    customers: List<LocalCustomerRecord>,
    voucherUsages: List<CustomerVoucherUsageRecord>,
    weeklyArchives: List<WeeklyTopConsumerArchiveRecord>,
    lastUpdatedAtMillis: Long,
    isBusy: Boolean,
    dateFmt: SimpleDateFormat,
    onRefresh: () -> Unit,
    onApplyAuditedCorrection: (weekId: String, reason: String) -> Unit,
    weeklyShowcase: WeeklyWinnerShowcaseConfig = WeeklyWinnerRewardsMath.defaultShowcase(),
    weeklyRewardConfig: WeeklyWinnerRewardConfig = WeeklyWinnerRewardsMath.defaultRewardConfig(),
    weeklyPrizeCodes: List<WeeklyPrizeCodeRecord> = emptyList(),
    weeklyDeliveries: List<WeeklyWinnerDeliveryRecord> = emptyList(),
    onToggleHomeWinnerVisibility: (Boolean) -> Unit = {},
    onSaveWeeklyRewardConfig: (Boolean, String, String) -> Unit = { _, _, _ -> },
    onAddBulkWeeklyPrizeCodes: (String, String) -> Unit = { _, _ -> },
    onDeleteWeeklyPrizeCode: (String) -> Unit = {},
    onSendWeeklyPrizeNow: (WeeklyTopConsumerArchiveRecord) -> Unit = {},
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    val currentWindow = remember(lastUpdatedAtMillis) {
        TopConsumersMath.getAdenWeekWindowForTimestamp(System.currentTimeMillis())
    }
    var selectedWeekId by remember(currentWindow.weekId) { mutableStateOf(currentWindow.weekId) }
    var maskCodes by remember { mutableStateOf(true) }
    var expandedUid by remember(selectedWeekId) { mutableStateOf<String?>(null) }
    var showCorrectionDialog by remember { mutableStateOf(false) }
    var correctionReason by remember { mutableStateOf("") }

    val sortedArchives = remember(weeklyArchives) {
        weeklyArchives.sortedByDescending { it.weekId }
    }
    val selectedArchive = remember(selectedWeekId, sortedArchives) {
        sortedArchives.firstOrNull { it.weekId == selectedWeekId }
    }
    val isCurrentOpenWeek = selectedWeekId == currentWindow.weekId && selectedArchive == null

    val liveCurrentWeek = remember(customers, voucherUsages, currentWindow, lastUpdatedAtMillis) {
        TopConsumersMath.computeWeeklyTopConsumers(
            customers = customers,
            voucherUsages = voucherUsages,
            window = currentWindow
        )
    }

    val discrepancy = remember(selectedArchive, customers, voucherUsages, lastUpdatedAtMillis) {
        selectedArchive?.let { arch ->
            TopConsumersMath.detectFinalizedArchiveDiscrepancy(
                archive = arch,
                customers = customers,
                voucherUsages = voucherUsages
            )
        }
    }

    val displayTop10: List<WeeklyConsumerRankEntry> = selectedArchive?.top10 ?: liveCurrentWeek.top10
    val displayWinners: List<WeeklyWinnerEntry> = selectedArchive?.winners ?: liveCurrentWeek.winners
    val displayTotalBytes: Long = selectedArchive?.totalWeeklyBytes ?: liveCurrentWeek.totalWeeklyBytes
    val displayDlBytes: Long = selectedArchive?.totalWeeklyDownloadBytes ?: liveCurrentWeek.totalWeeklyDownloadBytes
    val displayUlBytes: Long = selectedArchive?.totalWeeklyUploadBytes ?: liveCurrentWeek.totalWeeklyUploadBytes
    val displayActiveCount: Int = selectedArchive?.activeConsumersCount ?: liveCurrentWeek.activeConsumersCount
    val displayIsJointTie: Boolean = selectedArchive?.isJointTie ?: liveCurrentWeek.isJointTie
    val displayWeekLabel: String = if (selectedArchive != null) {
        TopConsumersMath.formatWeekLabelAr(selectedArchive.startYmd, selectedArchive.endYmd)
    } else {
        currentWindow.labelAr
    }
    val maxEntryBytes = remember(displayTop10) {
        (displayTop10.firstOrNull()?.totalBytes ?: 1L).coerceAtLeast(1L)
    }

    val timeFmt = remember { SimpleDateFormat("HH:mm", Locale.US) }

    LazyColumn(
        modifier = modifier,
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // 1. Header Control Bar: Week Selector + Refresh + Mask toggle
        item {
            CyberGlassCard(
                cornerRadius = 18.dp,
                borderColor = GoldAccent.copy(alpha = 0.35f),
                contentPadding = 12.dp
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "أفضل العملاء والفائز الأسبوعي",
                                color = colors.textPrimary,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = "آخر تحديث ${timeFmt.format(Date(lastUpdatedAtMillis))} • توقيت عدن (السبت ← الجمعة)",
                                color = colors.textMuted,
                                fontSize = 10.5.sp
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.subCardFill,
                                border = BorderStroke(1.dp, colors.subCardBorder)
                            ) {
                                IconButton(
                                    onClick = { maskCodes = !maskCodes },
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Icon(
                                        imageVector = if (maskCodes) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                        contentDescription = "إظهار أو إخفاء أرقام الكروت",
                                        tint = colors.textPrimary,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = colors.cyan.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.4f))
                            ) {
                                IconButton(
                                    onClick = onRefresh,
                                    enabled = !isBusy,
                                    modifier = Modifier.size(36.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Refresh,
                                        contentDescription = "تحديث البيانات",
                                        tint = colors.cyan,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }
                    }

                    // Horizontal Week Selector
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        WeekSelectorChip(
                            label = "الأسبوع الجاري (مؤقت)",
                            selected = isCurrentOpenWeek,
                            accent = colors.cyan,
                            onClick = { selectedWeekId = currentWindow.weekId }
                        )
                        sortedArchives.forEach { arch ->
                            WeekSelectorChip(
                                label = "${arch.startYmd} ← ${arch.endYmd}",
                                selected = selectedWeekId == arch.weekId,
                                accent = GoldAccent,
                                onClick = { selectedWeekId = arch.weekId }
                            )
                        }
                    }
                }
            }
        }

        // 2. Celebratory Weekly Winner Spotlight
        item {
            val isFinalized = selectedArchive != null
            val spotlightAccent = if (isFinalized) GoldAccent else colors.cyan
            CyberGlassCard(
                cornerRadius = 20.dp,
                borderColor = spotlightAccent.copy(alpha = 0.55f),
                contentPadding = 14.dp
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = spotlightAccent.copy(alpha = 0.16f),
                                border = BorderStroke(1.dp, spotlightAccent.copy(alpha = 0.45f)),
                                modifier = Modifier.size(38.dp)
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = if (isFinalized) Icons.Rounded.EmojiEvents else Icons.Rounded.WorkspacePremium,
                                        contentDescription = null,
                                        tint = spotlightAccent,
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                            Column {
                                Text(
                                    text = when {
                                        isFinalized && displayIsJointTie -> "فائزون مشتركون معتمدون"
                                        isFinalized -> "الفائز الأسبوعي المعتمد"
                                        displayIsJointTie -> "متصدرون مشتركون (ترتيب مؤقت)"
                                        else -> "المتصدر الحالي للأسبوع (ترتيب مؤقت)"
                                    },
                                    color = spotlightAccent,
                                    fontSize = 13.5.sp,
                                    fontWeight = FontWeight.Black
                                )
                                Text(
                                    text = displayWeekLabel,
                                    color = colors.textMuted,
                                    fontSize = 11.sp
                                )
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = spotlightAccent.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, spotlightAccent.copy(alpha = 0.35f))
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = if (isFinalized) Icons.Rounded.Lock else Icons.Rounded.CheckCircle,
                                    contentDescription = null,
                                    tint = spotlightAccent,
                                    modifier = Modifier.size(12.dp)
                                )
                                Text(
                                    text = if (isFinalized) "معتمد" else "مؤقت حي",
                                    color = spotlightAccent,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }

                    if (displayWinners.isEmpty()) {
                        Text(
                            text = "لا توجد سجلات استهلاك فعلية مسجّلة خلال هذا الأسبوع بعد. يتم احتساب الترتيب والفائز تلقائياً من السجلات الحقيقية فقط دون قرعة أو بيانات تجريبية.",
                            color = colors.textMuted,
                            fontSize = 12.sp,
                            lineHeight = 18.sp
                        )
                    } else {
                        displayWinners.forEach { winner ->
                            val cardDisplay = if (maskCodes) {
                                winner.primaryMaskedCode.ifBlank { "—" }
                            } else {
                                winner.primaryVoucherCode.ifBlank { winner.primaryMaskedCode.ifBlank { "—" } }
                            }
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = spotlightAccent.copy(alpha = 0.08f),
                                border = BorderStroke(1.dp, spotlightAccent.copy(alpha = 0.25f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(
                                        modifier = Modifier.weight(1f),
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(42.dp)
                                                .clip(CircleShape)
                                                .background(
                                                    Brush.linearGradient(
                                                        listOf(spotlightAccent, spotlightAccent.copy(alpha = 0.6f))
                                                    )
                                                ),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(
                                                text = winner.customerName.trim().take(1).ifBlank { "ن" },
                                                color = Color.White,
                                                fontSize = 17.sp,
                                                fontWeight = FontWeight.Black
                                            )
                                        }
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(
                                                text = winner.customerName,
                                                color = colors.textPrimary,
                                                fontSize = 14.5.sp,
                                                fontWeight = FontWeight.Black,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                            Text(
                                                text = "الكرت: $cardDisplay • المساهمة ${winner.contributionPercent}%",
                                                color = colors.textMuted,
                                                fontSize = 11.sp,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            text = TopConsumersMath.formatDataVolumeMbGb(winner.totalBytes),
                                            color = spotlightAccent,
                                            fontSize = 16.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        if (winner.hasDownloadUploadBreakdown) {
                                            Text(
                                                text = "↓${TopConsumersMath.formatDataVolumeMbGb(winner.downloadBytes)} • ↑${TopConsumersMath.formatDataVolumeMbGb(winner.uploadBytes)}",
                                                color = colors.textMuted,
                                                fontSize = 9.5.sp,
                                                fontFamily = FontFamily.Monospace
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (!isFinalized) {
                        Text(
                            text = "هذا الترتيب مؤقت وقابل للتحديث المباشر حتى نهاية يوم الجمعة (23:59 بتوقيت عدن)، وبعدها يُعتمد الفائز تلقائياً ويُحفظ في السجل التاريخي.",
                            color = colors.textMuted,
                            fontSize = 10.5.sp,
                            lineHeight = 15.sp
                        )
                    }
                }
            }
        }

        // 2B. Home Screen Display Toggle + Auto-Send Prize Toggle + Dedicated Prize Codes Box
        item {
            WeeklyWinnerRewardsAdminCard(
                latestFinalizedArchive = sortedArchives.firstOrNull { it.winners.isNotEmpty() },
                showcase = weeklyShowcase,
                rewardConfig = weeklyRewardConfig,
                prizeCodes = weeklyPrizeCodes,
                deliveries = weeklyDeliveries,
                onToggleHomeVisibility = onToggleHomeWinnerVisibility,
                onSaveRewardConfig = onSaveWeeklyRewardConfig,
                onAddBulkPrizeCodes = onAddBulkWeeklyPrizeCodes,
                onDeletePrizeCode = onDeleteWeeklyPrizeCode,
                onSendPrizeNow = onSendWeeklyPrizeNow
            )
        }

        // 3. Audited Discrepancy Notice (only for finalized weeks with late offline records)
        if (selectedArchive != null && discrepancy?.hasDiscrepancy == true) {
            item {
                CyberGlassCard(
                    cornerRadius = 16.dp,
                    borderColor = GoldAccent.copy(alpha = 0.6f),
                    contentPadding = 12.dp
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Warning,
                                contentDescription = null,
                                tint = GoldAccent,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = "تم رصد سجلات استهلاك متأخرة بعد اعتماد الأسبوع",
                                color = colors.textPrimary,
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Text(
                            text = "الفرق المكتشف: ${TopConsumersMath.formatDataVolumeMbGb(kotlin.math.abs(discrepancy.bytesDelta))} • لن تتغير النتائج المعتمدة تلقائياً إلا عبر تصحيح موثّق بسبب واضح.",
                            color = colors.textMuted,
                            fontSize = 11.sp,
                            lineHeight = 16.sp
                        )
                        OutlinedButton(
                            onClick = {
                                correctionReason = ""
                                showCorrectionDialog = true
                            },
                            border = BorderStroke(1.dp, GoldAccent),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = "إجراء تصحيح موثّق للأسبوع",
                                color = GoldAccent,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }
        }

        // 4. Weekly KPI Summary Strip
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                TopConsumersKpiTile(
                    label = "إجمالي الأسبوع",
                    value = TopConsumersMath.formatDataVolumeMbGb(displayTotalBytes),
                    accent = colors.cyan,
                    modifier = Modifier.weight(1f)
                )
                TopConsumersKpiTile(
                    label = "العملاء النشطون",
                    value = "$displayActiveCount",
                    accent = colors.emerald,
                    modifier = Modifier.weight(1f)
                )
                TopConsumersKpiTile(
                    label = "الأسابيع المؤرشفة",
                    value = "${sortedArchives.size}",
                    accent = GoldAccent,
                    modifier = Modifier.weight(1f)
                )
            }
            if ((displayDlBytes + displayUlBytes) > 0L) {
                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "إجمالي التنزيل: ${TopConsumersMath.formatDataVolumeMbGb(displayDlBytes)}",
                        color = colors.cyan,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace
                    )
                    Text(
                        text = "إجمالي التحميل: ${TopConsumersMath.formatDataVolumeMbGb(displayUlBytes)}",
                        color = colors.emerald,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }
        }

        // 5. Ranked Top 10 Consumers List with proportional comparison bars
        item {
            Text(
                text = "ترتيب أكثر 10 عملاء استهلاكاً (${displayTop10.size})",
                color = colors.textPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.Black,
                modifier = Modifier.padding(horizontal = 2.dp)
            )
        }

        if (displayTop10.isEmpty()) {
            item {
                CyberGlassCard(cornerRadius = 16.dp, contentPadding = 16.dp) {
                    Text(
                        text = "لا يوجد عملاء باستهلاك فعلي مسجّل في هذا الأسبوع.",
                        color = colors.textMuted,
                        fontSize = 12.sp
                    )
                }
            }
        } else {
            items(displayTop10, key = { "${selectedWeekId}_${it.uid}" }) { entry ->
                val isExpanded = expandedUid == entry.uid
                val rankColor = when (entry.rank) {
                    1 -> GoldAccent
                    2 -> SilverAccent
                    3 -> BronzeAccent
                    else -> colors.cyan
                }
                val barFraction = (entry.totalBytes.toFloat() / maxEntryBytes.toFloat()).coerceIn(0.05f, 1f)
                val shownCard = if (maskCodes) {
                    entry.primaryMaskedCode.ifBlank { "—" }
                } else {
                    entry.primaryVoucherCode.ifBlank { entry.primaryMaskedCode.ifBlank { "—" } }
                }

                CyberGlassCard(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { expandedUid = if (isExpanded) null else entry.uid },
                    cornerRadius = 16.dp,
                    borderColor = if (entry.rank <= 3) rankColor.copy(alpha = 0.50f) else colors.subCardBorder,
                    contentPadding = 12.dp
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                                    shape = RoundedCornerShape(10.dp),
                                    color = rankColor.copy(alpha = if (entry.rank <= 3) 0.18f else 0.10f),
                                    border = BorderStroke(1.dp, rankColor.copy(alpha = 0.45f)),
                                    modifier = Modifier.size(34.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(
                                            text = "#${entry.rank}",
                                            color = rankColor,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = entry.customerName,
                                        color = colors.textPrimary,
                                        fontSize = 13.5.sp,
                                        fontWeight = FontWeight.Black,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = buildString {
                                            append("كرت: $shownCard")
                                            if (entry.linkedVouchersCount > 1) {
                                                append(" (+${entry.linkedVouchersCount - 1})")
                                            }
                                            append(" • ${entry.contributionPercent}%")
                                        },
                                        color = colors.textMuted,
                                        fontSize = 10.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }

                            Row(
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(
                                        text = TopConsumersMath.formatDataVolumeMbGb(entry.totalBytes),
                                        color = if (entry.rank == 1) GoldAccent else colors.textPrimary,
                                        fontSize = 13.5.sp,
                                        fontWeight = FontWeight.Black,
                                        fontFamily = FontFamily.Monospace
                                    )
                                    if (entry.lastActivityAtMillis > 0L) {
                                        Text(
                                            text = dateFmt.format(Date(entry.lastActivityAtMillis)),
                                            color = colors.textMuted,
                                            fontSize = 9.5.sp
                                        )
                                    }
                                }
                                Icon(
                                    imageVector = if (isExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                    contentDescription = null,
                                    tint = colors.textMuted,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }

                        // Visual comparison progress bar
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(999.dp))
                                .background(colors.trackBg)
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(barFraction)
                                    .fillMaxHeight()
                                    .clip(RoundedCornerShape(999.dp))
                                    .background(rankColor)
                            )
                        }

                        if (entry.hasDownloadUploadBreakdown) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = "تنزيل: ${TopConsumersMath.formatDataVolumeMbGb(entry.downloadBytes)}",
                                    color = colors.cyan,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                                Text(
                                    text = "تحميل: ${TopConsumersMath.formatDataVolumeMbGb(entry.uploadBytes)}",
                                    color = colors.emerald,
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }

                        // Expandable voucher & daily details
                        if (isExpanded) {
                            HorizontalDivider(color = colors.divider)
                            if (entry.vouchers.isNotEmpty()) {
                                Text(
                                    text = "الكروت المرتبطة (${entry.vouchers.size}):",
                                    color = colors.textPrimary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                entry.vouchers.forEach { v ->
                                    val codeText = if (maskCodes) v.maskedCode else v.voucherCode.ifBlank { v.maskedCode }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = "$codeText (${v.packageName})",
                                            color = colors.textMuted,
                                            fontSize = 10.5.sp
                                        )
                                        Text(
                                            text = TopConsumersMath.formatDataVolumeMbGb(v.bytesUsed),
                                            color = colors.textPrimary,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                            }
                            if (entry.dailyBreakdown.isNotEmpty()) {
                                Text(
                                    text = "التوزيع اليومي:",
                                    color = colors.textPrimary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                entry.dailyBreakdown.forEach { d ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(
                                            text = d.dateYmd,
                                            color = colors.textMuted,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                        Text(
                                            text = TopConsumersMath.formatDataVolumeMbGb(d.bytesUsed),
                                            color = colors.cyan,
                                            fontSize = 10.5.sp,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // 6. Correction Audit Trail (if selected archived week has corrections)
        if (selectedArchive != null && selectedArchive.correctionLogs.isNotEmpty()) {
            item {
                CyberGlassCard(
                    cornerRadius = 16.dp,
                    borderColor = GoldAccent.copy(alpha = 0.35f),
                    contentPadding = 12.dp
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = "سجل التصحيحات الموثّقة (${selectedArchive.correctionLogs.size})",
                            color = GoldAccent,
                            fontSize = 12.5.sp,
                            fontWeight = FontWeight.Black
                        )
                        selectedArchive.correctionLogs.forEach { log ->
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    text = log.reason,
                                    color = colors.textPrimary,
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "${log.previousWinnerSummary} ← ${log.nextWinnerSummary} • ${dateFmt.format(Date(log.correctedAtMillis))}",
                                    color = colors.textMuted,
                                    fontSize = 10.sp
                                )
                            }
                        }
                    }
                }
            }
        }

        // 7. Historical Weekly Winners Archive
        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp, start = 2.dp, end = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.History,
                    contentDescription = null,
                    tint = GoldAccent,
                    modifier = Modifier.size(18.dp)
                )
                Text(
                    text = "سجل الفائزين في الأسابيع السابقة (${sortedArchives.size})",
                    color = colors.textPrimary,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Black
                )
            }
        }

        if (sortedArchives.isEmpty()) {
            item {
                CyberGlassCard(cornerRadius = 16.dp, contentPadding = 14.dp) {
                    Text(
                        text = "لا توجد أسابيع سابقة معتمدة في السجل التاريخي حتى الآن. عند انتهاء كل أسبوع يُحفظ الفائز وترتيب أفضل 10 تلقائياً.",
                        color = colors.textMuted,
                        fontSize = 11.5.sp,
                        lineHeight = 17.sp
                    )
                }
            }
        } else {
            items(sortedArchives, key = { "hist_${it.weekId}" }) { arch ->
                val isSelected = selectedWeekId == arch.weekId
                val winnerNames = arch.winners.joinToString(" + ") { it.customerName }.ifBlank { "بدون فائز" }
                val primaryCard = arch.winners.firstOrNull()?.let { w ->
                    if (maskCodes) w.primaryMaskedCode else w.primaryVoucherCode.ifBlank { w.primaryMaskedCode }
                } ?: "—"

                CyberGlassCard(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { selectedWeekId = arch.weekId },
                    cornerRadius = 16.dp,
                    borderColor = if (isSelected) GoldAccent else colors.subCardBorder,
                    contentPadding = 12.dp
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                text = winnerNames,
                                color = colors.textPrimary,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.Black,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${arch.startYmd} ← ${arch.endYmd} • كرت: $primaryCard",
                                color = colors.textMuted,
                                fontSize = 10.5.sp
                            )
                        }
                        Spacer(modifier = Modifier.width(8.dp))
                        Column(horizontalAlignment = Alignment.End) {
                            Text(
                                text = TopConsumersMath.formatDataVolumeMbGb(
                                    arch.winners.firstOrNull()?.totalBytes ?: arch.totalWeeklyBytes
                                ),
                                color = GoldAccent,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Black,
                                fontFamily = FontFamily.Monospace
                            )
                            Text(
                                text = if (isSelected) "معروض حالياً" else "عرض الترتيب",
                                color = colors.cyan,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }
    }

    if (showCorrectionDialog && selectedArchive != null) {
        AlertDialog(
            onDismissRequest = { showCorrectionDialog = false },
            title = {
                Text(
                    text = "تصحيح موثّق لأسبوع ${selectedArchive.weekId}",
                    fontWeight = FontWeight.Black,
                    fontSize = 15.sp
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "سيتم إعادة احتساب نتائج الأسبوع بناءً على السجلات المتأخرة مع حفظ سجل تدقيق كامل (القيمة السابقة، القيمة الجديدة، والسبب).",
                        fontSize = 12.sp
                    )
                    OutlinedTextField(
                        value = correctionReason,
                        onValueChange = { correctionReason = it },
                        label = { Text("سبب التصحيح الموثّق (6 أحرف على الأقل)") },
                        singleLine = false,
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val reason = correctionReason.trim()
                        if (reason.length >= 6) {
                            onApplyAuditedCorrection(selectedArchive.weekId, reason)
                            showCorrectionDialog = false
                        }
                    },
                    enabled = correctionReason.trim().length >= 6 && !isBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = GoldAccent)
                ) {
                    Text("اعتماد التصحيح", color = Color.Black, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showCorrectionDialog = false }) {
                    Text("إلغاء")
                }
            }
        )
    }
}

@Composable
private fun WeekSelectorChip(
    label: String,
    selected: Boolean,
    accent: Color,
    onClick: () -> Unit
) {
    val colors = LocalNitroColors.current
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = if (selected) accent.copy(alpha = 0.18f) else colors.subCardFill,
        border = BorderStroke(1.dp, if (selected) accent else colors.subCardBorder),
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            color = if (selected) accent else colors.textMuted,
            fontSize = 11.sp,
            fontWeight = if (selected) FontWeight.Black else FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
        )
    }
}

@Composable
private fun TopConsumersKpiTile(
    label: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    CyberGlassCard(
        modifier = modifier,
        cornerRadius = 14.dp,
        borderColor = accent.copy(alpha = 0.25f),
        contentPadding = 10.dp
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(
                text = label,
                color = colors.textMuted,
                fontSize = 10.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = value,
                color = accent,
                fontSize = 14.sp,
                fontWeight = FontWeight.Black,
                fontFamily = FontFamily.Monospace,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun WeeklyWinnerRewardsAdminCard(
    latestFinalizedArchive: WeeklyTopConsumerArchiveRecord?,
    showcase: WeeklyWinnerShowcaseConfig,
    rewardConfig: WeeklyWinnerRewardConfig,
    prizeCodes: List<WeeklyPrizeCodeRecord>,
    deliveries: List<WeeklyWinnerDeliveryRecord>,
    onToggleHomeVisibility: (Boolean) -> Unit,
    onSaveRewardConfig: (Boolean, String, String) -> Unit,
    onAddBulkPrizeCodes: (String, String) -> Unit,
    onDeletePrizeCode: (String) -> Unit,
    onSendPrizeNow: (WeeklyTopConsumerArchiveRecord) -> Unit
) {
    val colors = LocalNitroColors.current
    val clipboard = LocalClipboardManager.current
    var rawCodesInput by remember { mutableStateOf("") }
    var giftLabelInput by remember(rewardConfig.giftLabel) {
        mutableStateOf(rewardConfig.giftLabel.ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL })
    }
    var templateInput by remember(rewardConfig.messageTemplate) {
        mutableStateOf(rewardConfig.messageTemplate.ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_CONGRATS_TEMPLATE })
    }
    var showTemplateEditor by remember { mutableStateOf(false) }
    var selectedFilter by remember { mutableStateOf("AVAILABLE") }
    var revealCodes by remember { mutableStateOf(false) }

    val availableCount = remember(prizeCodes) {
        prizeCodes.count { it.status == WeeklyPrizeCodeStatus.AVAILABLE }
    }
    val sentCount = remember(prizeCodes) {
        prizeCodes.count { it.status == WeeklyPrizeCodeStatus.SENT }
    }
    val filteredCodes = remember(prizeCodes, selectedFilter) {
        when (selectedFilter) {
            "AVAILABLE" -> prizeCodes.filter { it.status == WeeklyPrizeCodeStatus.AVAILABLE }
            "SENT" -> prizeCodes.filter { it.status == WeeklyPrizeCodeStatus.SENT }
            else -> prizeCodes
        }
    }
    val deliveredIds = remember(deliveries) { deliveries.map { it.deliveryId }.toSet() }
    val pendingWinners = remember(latestFinalizedArchive, deliveredIds) {
        latestFinalizedArchive?.winners?.filter {
            WeeklyWinnerRewardsMath.buildWeeklyDeliveryId(latestFinalizedArchive.weekId, it.uid) !in deliveredIds
        }.orEmpty()
    }

    CyberGlassCard(
        cornerRadius = 18.dp,
        borderColor = GoldAccent.copy(alpha = 0.35f),
        contentPadding = 14.dp
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Rounded.CardGiftcard,
                    contentDescription = null,
                    tint = GoldAccent,
                    modifier = Modifier.size(20.dp)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "عرض الفائز بالرئيسية وصندوق أكواد الجوائز",
                        color = colors.textPrimary,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Black
                    )
                    Text(
                        text = "تحكّم بظهور اسم الفائز تحت زر إيقاف تحديثات جوجل وأتمتة إرسال الجوائز.",
                        color = colors.textMuted,
                        fontSize = 10.5.sp
                    )
                }
            }

            // Toggle 1: Show/Hide Weekly Winner on Home
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.subCardFill,
                border = BorderStroke(1.dp, colors.subCardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "عرض الفائز في الصفحة الرئيسية",
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = if (showcase.isVisible) {
                                latestFinalizedArchive?.winners?.joinToString(" • ") { it.customerName }
                                    ?.takeIf { it.isNotBlank() }
                                    ?.let { "ظاهر حالياً: $it" }
                                    ?: "مفعّل — سيظهر عند اعتماد أول أسبوع"
                            } else {
                                "مخفي عن الصفحة الرئيسية"
                            },
                            color = colors.textMuted,
                            fontSize = 10.5.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Switch(
                        checked = showcase.isVisible,
                        onCheckedChange = { onToggleHomeVisibility(it) }
                    )
                }
            }

            // Toggle 2: Auto-Send Weekly Prize Code
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = colors.subCardFill,
                border = BorderStroke(1.dp, colors.subCardBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "إرسال كود جائزة تلقائياً للفائز",
                            color = colors.textPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = if (rewardConfig.autoSendEnabled) {
                                "مفعّل · متاح $availableCount كود بالصندوق"
                            } else {
                                "متوقف — يمكنك التفعيل أو الإرسال يدوياً"
                            },
                            color = colors.textMuted,
                            fontSize = 10.5.sp
                        )
                    }
                    Switch(
                        checked = rewardConfig.autoSendEnabled,
                        onCheckedChange = { nextAuto ->
                            onSaveRewardConfig(nextAuto, giftLabelInput, templateInput)
                        }
                    )
                }
            }

            // Pending Undelivered Finalized Winner Bar
            if (latestFinalizedArchive != null && pendingWinners.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = GoldAccent.copy(alpha = 0.12f),
                    border = BorderStroke(1.dp, GoldAccent.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "فائز لم يستلم كود بعد: ${pendingWinners.joinToString(" • ") { it.customerName }}",
                            color = colors.textPrimary,
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold
                        )
                        Button(
                            onClick = { onSendPrizeNow(latestFinalizedArchive) },
                            enabled = availableCount > 0,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = GoldAccent,
                                contentColor = Color(0xFF140D02)
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Send,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "إرسال كود الجائزة الآن",
                                fontWeight = FontWeight.Black,
                                fontSize = 12.sp
                            )
                        }
                    }
                }
            }

            HorizontalDivider(color = colors.divider)

            // Dedicated Prize Codes Input Box
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "صندوق أكواد الجوائز",
                    color = colors.textPrimary,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Black
                )
                Text(
                    text = "متاح: $availableCount · مرسل: $sentCount",
                    color = colors.emerald,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold
                )
            }

            OutlinedTextField(
                value = rawCodesInput,
                onValueChange = { rawCodesInput = it },
                label = { Text("أدخل الأكواد (كود في كل سطر)", fontSize = 11.sp) },
                placeholder = { Text("88442211\n99331100", fontSize = 11.sp) },
                minLines = 3,
                maxLines = 5,
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = giftLabelInput,
                onValueChange = { giftLabelInput = it },
                label = { Text("وصف الجائزة / الباقة", fontSize = 11.sp) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )

            Button(
                onClick = {
                    onAddBulkPrizeCodes(rawCodesInput, giftLabelInput)
                    rawCodesInput = ""
                },
                enabled = rawCodesInput.isNotBlank(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = GoldAccent,
                    contentColor = Color(0xFF140D02)
                ),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(
                    imageVector = Icons.Rounded.Add,
                    contentDescription = null,
                    modifier = Modifier.size(17.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text("إضافة إلى الصندوق", fontWeight = FontWeight.Black, fontSize = 12.sp)
            }

            TextButton(
                onClick = { showTemplateEditor = !showTemplateEditor },
                contentPadding = PaddingValues(0.dp)
            ) {
                Text(
                    text = if (showTemplateEditor) "إخفاء نص التهنئة" else "تخصيص رسالة التهنئة المرسلة مع الكود",
                    color = colors.cyan,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            if (showTemplateEditor) {
                OutlinedTextField(
                    value = templateInput,
                    onValueChange = { templateInput = it },
                    label = { Text("نص التهنئة (يُستبدل {CODE} بالكود)", fontSize = 11.sp) },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedButton(
                    onClick = {
                        onSaveRewardConfig(rewardConfig.autoSendEnabled, giftLabelInput, templateInput)
                        showTemplateEditor = false
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("حفظ نص التهنئة", fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                }
            }

            // Filter Bar + Reveal Toggle
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    WeekSelectorChip(
                        label = "المتاحة ($availableCount)",
                        selected = selectedFilter == "AVAILABLE",
                        accent = colors.emerald,
                        onClick = { selectedFilter = "AVAILABLE" }
                    )
                    WeekSelectorChip(
                        label = "المرسلة ($sentCount)",
                        selected = selectedFilter == "SENT",
                        accent = GoldAccent,
                        onClick = { selectedFilter = "SENT" }
                    )
                    WeekSelectorChip(
                        label = "الكل (${prizeCodes.size})",
                        selected = selectedFilter == "ALL",
                        accent = colors.cyan,
                        onClick = { selectedFilter = "ALL" }
                    )
                }
                IconButton(
                    onClick = { revealCodes = !revealCodes },
                    modifier = Modifier.size(34.dp)
                ) {
                    Icon(
                        imageVector = if (revealCodes) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                        contentDescription = "كشف أو إخفاء الأكواد",
                        tint = colors.textMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            if (filteredCodes.isEmpty()) {
                Text(
                    text = if (selectedFilter == "AVAILABLE") {
                        "لا توجد أكواد متاحة في الصندوق حالياً — أضف أكواداً أعلاه لتفعيل الجائزة التلقائية."
                    } else {
                        "لا توجد أكواد ضمن هذه الفئة حالياً."
                    },
                    color = colors.textMuted,
                    fontSize = 11.sp
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    filteredCodes.take(25).forEach { rec ->
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = colors.subCardFill,
                            border = BorderStroke(1.dp, colors.subCardBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = if (revealCodes) rec.code else rec.maskedCode,
                                        color = colors.textPrimary,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Black,
                                        fontFamily = FontFamily.Monospace
                                    )
                                    Text(
                                        text = if (rec.status == WeeklyPrizeCodeStatus.SENT) {
                                            "أُرسل إلى ${rec.assignedWinnerName ?: "فائز"} (${rec.assignedWeekId ?: "—"})"
                                        } else {
                                            "${rec.label.ifBlank { WeeklyWinnerRewardsMath.DEFAULT_WEEKLY_GIFT_LABEL }} · متاح"
                                        },
                                        color = if (rec.status == WeeklyPrizeCodeStatus.SENT) GoldAccent else colors.emerald,
                                        fontSize = 10.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                    IconButton(
                                        onClick = { clipboard.setText(AnnotatedString(rec.code)) },
                                        modifier = Modifier.size(32.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.ContentCopy,
                                            contentDescription = "نسخ الكود",
                                            tint = colors.textMuted,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                    if (rec.status != WeeklyPrizeCodeStatus.SENT) {
                                        IconButton(
                                            onClick = { onDeletePrizeCode(rec.id) },
                                            modifier = Modifier.size(32.dp)
                                        ) {
                                            Icon(
                                                imageVector = Icons.Rounded.Delete,
                                                contentDescription = "حذف الكود",
                                                tint = colors.danger,
                                                modifier = Modifier.size(16.dp)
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

