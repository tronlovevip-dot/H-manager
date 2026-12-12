package com.nitro.hotspot.ui.screens.analytics

import android.app.DatePickerDialog
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.BookmarkAdd
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.CompareArrows
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.DataUsage
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.HourglassBottom
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Storage
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.nitro.hotspot.data.model.DailyUsagePoint
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.data.model.UsageComparisonMode
import com.nitro.hotspot.data.model.UsagePeriodFilter
import com.nitro.hotspot.data.model.UsedVoucherRecord
import com.nitro.hotspot.data.model.UsedVoucherSessionRecord
import com.nitro.hotspot.data.model.UsedVoucherStatus
import com.nitro.hotspot.ui.components.CyberGlassCard
import com.nitro.hotspot.ui.components.CyberSubCard
import com.nitro.hotspot.ui.components.GlassDockContainer
import com.nitro.hotspot.ui.components.NitroAmbientBackground
import com.nitro.hotspot.ui.components.NitroCyberEmblem
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.ui.theme.NitroPalette
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.UsageAnalyticsMath
import com.nitro.hotspot.viewmodel.UsageAnalyticsViewModel
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

@Composable
fun UsageAnalyticsScreen(
    viewModel: UsageAnalyticsViewModel,
    onOpenVault: () -> Unit,
    onBack: () -> Unit
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val colors = LocalNitroColors.current

    fun pickYmd(initialYmd: String, onPicked: (String) -> Unit) {
        val cal = Calendar.getInstance()
        runCatching {
            val parts = initialYmd.split("-")
            if (parts.size == 3) {
                cal.set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt())
            }
        }
        DatePickerDialog(
            context,
            { _, y, m, d ->
                val ymd = String.format(Locale.US, "%04d-%02d-%02d", y, m + 1, d)
                onPicked(ymd)
            },
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH),
            cal.get(Calendar.DAY_OF_MONTH)
        ).show()
    }

    NitroAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            // Pure black #000000 header with dead-center emblem
            Surface(
                color = NitroPalette.PureBlack,
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(horizontal = 12.dp, vertical = 6.dp)
                ) {
                    Text(
                        text = "تحليلات الاستهلاك",
                        color = Color(0xFFF0F7FF),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Black,
                        modifier = Modifier.align(Alignment.CenterStart)
                    )

                    NitroCyberEmblem(
                        siteName = state.siteName,
                        modifier = Modifier.align(Alignment.Center),
                        width = 114.dp,
                        height = 46.dp
                    )

                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = Color(0x14FFFFFF),
                        border = BorderStroke(1.dp, NitroPalette.NeonCyan.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .align(Alignment.CenterEnd)
                            .defaultMinSize(minHeight = 42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onBack()
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 11.dp, vertical = 9.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "رجوع",
                                color = NitroPalette.NeonCyan,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Icon(
                                imageVector = Icons.Rounded.ArrowBack,
                                contentDescription = "رجوع",
                                tint = NitroPalette.NeonCyan,
                                modifier = Modifier.size(15.dp)
                            )
                        }
                    }
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f),
                contentAlignment = Alignment.TopCenter
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = 580.dp)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .navigationBarsPadding()
                        .padding(horizontal = 14.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    if (!state.feedbackMessage.isNullOrBlank()) {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.cyan.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.45f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { viewModel.dismissFeedback() }
                        ) {
                            Text(
                                text = state.feedbackMessage.orEmpty(),
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                            )
                        }
                    }

                    // Router Status & Refresh Card
                    CyberGlassCard(cornerRadius = 20.dp, contentPadding = 14.dp) {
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
                                    color = (if (state.routerReachable) colors.emerald else colors.gold)
                                        .copy(alpha = 0.16f),
                                    border = BorderStroke(
                                        1.dp,
                                        (if (state.routerReachable) colors.emerald else colors.gold)
                                            .copy(alpha = 0.45f)
                                    ),
                                    modifier = Modifier.size(42.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Rounded.Router,
                                            contentDescription = null,
                                            tint = if (state.routerReachable) colors.emerald else colors.gold,
                                            modifier = Modifier.size(21.dp)
                                        )
                                    }
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(8.dp)
                                                .background(
                                                    if (state.routerReachable) colors.emerald else colors.gold,
                                                    CircleShape
                                                )
                                        )
                                        Text(
                                            text = if (state.routerReachable) {
                                                "متصل بالراوتر 10.0.0.1"
                                            } else {
                                                "التتبع المحلي والمزامنة الفورية"
                                            },
                                            color = colors.textPrimary,
                                            fontSize = 12.5.sp,
                                            fontWeight = FontWeight.ExtraBold
                                        )
                                    }
                                    Text(
                                        text = if (state.activeVoucherCode.isNotBlank()) {
                                            "الكرت النشط: ${state.activeVoucherCode}"
                                        } else {
                                            "بانتظار تسجيل الدخول بكرت شبكة"
                                        },
                                        color = colors.cyan,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = colors.subCardFill,
                                    border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.40f)),
                                    modifier = Modifier
                                        .defaultMinSize(minWidth = 42.dp, minHeight = 42.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable(enabled = !state.isRefreshing) {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            viewModel.refreshNow()
                                        }
                                ) {
                                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(9.dp)) {
                                        if (state.isRefreshing) {
                                            CircularProgressIndicator(
                                                color = colors.cyan,
                                                strokeWidth = 2.dp,
                                                modifier = Modifier.size(18.dp)
                                            )
                                        } else {
                                            Icon(
                                                imageVector = Icons.Rounded.Refresh,
                                                contentDescription = "تحديث",
                                                tint = colors.cyan,
                                                modifier = Modifier.size(19.dp)
                                            )
                                        }
                                    }
                                }

                                if (state.activeVoucherCode.isNotBlank()) {
                                    Surface(
                                        shape = RoundedCornerShape(12.dp),
                                        color = colors.gold.copy(alpha = 0.16f),
                                        border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.45f)),
                                        modifier = Modifier
                                            .defaultMinSize(minWidth = 42.dp, minHeight = 42.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .clickable {
                                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.SUCCESS)
                                                viewModel.saveActiveVoucherToVault()
                                            }
                                    ) {
                                        Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(9.dp)) {
                                            Icon(
                                                imageVector = Icons.Rounded.BookmarkAdd,
                                                contentDescription = "حفظ الكرت في الخزنة",
                                                tint = colors.gold,
                                                modifier = Modifier.size(19.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        if (!state.liveStatus?.mac.isNullOrBlank()) {
                            Spacer(modifier = Modifier.height(8.dp))
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text(
                                    text = "MAC: ${state.liveStatus?.mac.orEmpty()}",
                                    color = colors.textMuted,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace
                                )
                            }
                        }
                    }

                    // Main Analytics Dock with Interactive Period Tabs
                    GlassDockContainer(cornerRadius = 26.dp, contentPadding = 16.dp) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            UsagePeriodFilter.entries.forEach { period ->
                                val selected = state.selectedPeriod == period
                                val bgColor by animateColorAsState(
                                    targetValue = if (selected) colors.cyan.copy(alpha = 0.22f) else colors.subCardFill,
                                    label = "period_tab_bg"
                                )
                                val borderColor by animateColorAsState(
                                    targetValue = if (selected) colors.cyan else colors.subCardBorder,
                                    label = "period_tab_border"
                                )
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = bgColor,
                                    border = BorderStroke(1.2.dp, borderColor),
                                    modifier = Modifier
                                        .weight(1f)
                                        .defaultMinSize(minHeight = 44.dp)
                                        .clip(RoundedCornerShape(14.dp))
                                        .clickable {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            viewModel.selectPeriod(period)
                                        }
                                ) {
                                    Box(
                                        contentAlignment = Alignment.Center,
                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 10.dp)
                                    ) {
                                        Text(
                                            text = period.label,
                                            color = if (selected) colors.cyan else colors.textSecondary,
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.ExtraBold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            textAlign = TextAlign.Center
                                        )
                                    }
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(14.dp))

                        // 2x2 KPI Grid
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            AnalyticsKpiTile(
                                title = "البيانات المستهلكة",
                                value = HotspotLogic.toArabicBytes(state.consumedBytes),
                                icon = Icons.Rounded.DataUsage,
                                accent = colors.cyan,
                                modifier = Modifier.weight(1f)
                            )
                            AnalyticsKpiTile(
                                title = "الرصيد المتبقي",
                                value = if (state.remainingBytes > 0L) HotspotLogic.toArabicBytes(state.remainingBytes) else "—",
                                icon = Icons.Rounded.Storage,
                                accent = colors.emerald,
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            AnalyticsKpiTile(
                                title = "الوقت المستهلك",
                                value = UsageAnalyticsMath.formatCompactArabicDuration(state.consumedSeconds),
                                icon = Icons.Rounded.Schedule,
                                accent = colors.gold,
                                modifier = Modifier.weight(1f)
                            )
                            AnalyticsKpiTile(
                                title = "الوقت المتبقي",
                                value = if (state.remainingTimeSeconds > 0L) {
                                    UsageAnalyticsMath.formatCompactArabicDuration(state.remainingTimeSeconds)
                                } else {
                                    "غير محدد"
                                },
                                icon = Icons.Rounded.HourglassBottom,
                                accent = NitroPalette.VioletShield,
                                modifier = Modifier.weight(1f)
                            )
                        }

                        Spacer(modifier = Modifier.height(14.dp))
                        HorizontalDivider(color = colors.divider)
                        Spacer(modifier = Modifier.height(12.dp))

                        // Daily Breakdown History
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "سجل الاستهلاك التفصيلي (${state.periodRecords.size} يوم)",
                                color = colors.textPrimary,
                                fontSize = 13.5.sp,
                                fontWeight = FontWeight.Black
                            )
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.CloudDone,
                                    contentDescription = null,
                                    tint = if (state.lastSyncMillis > 0L) colors.emerald else colors.textMuted,
                                    modifier = Modifier.size(15.dp)
                                )
                                Text(
                                    text = if (state.lastSyncMillis > 0L) "مُزامن" else "محلي",
                                    color = if (state.lastSyncMillis > 0L) colors.emerald else colors.textMuted,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }

                        Spacer(modifier = Modifier.height(10.dp))

                        if (state.periodRecords.isEmpty()) {
                            CyberSubCard(
                                cornerRadius = 14.dp,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "لا توجد سجلات استهلاك مسجّلة لهذه الفترة بعد.",
                                    color = colors.textMuted,
                                    fontSize = 12.sp,
                                    textAlign = TextAlign.Center,
                                    lineHeight = 18.sp,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(16.dp)
                                )
                            }
                        } else {
                            val maxBytes = state.periodRecords.maxOf { it.bytesUsed }.coerceAtLeast(1L)
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                state.periodRecords.reversed().forEach { record ->
                                    DailyUsageRowCard(
                                        record = record,
                                        fraction = (record.bytesUsed.toFloat() / maxBytes.toFloat())
                                            .coerceIn(0.05f, 1f)
                                    )
                                }
                            }
                        }
                    }

                    // 4-Mode Period Comparison Card
                    PeriodComparisonCard(
                        state = state,
                        onSelectMode = viewModel::selectComparisonMode,
                        onPickDayA = { pickYmd(state.comparisonDayA) { viewModel.updateComparisonDays(it, state.comparisonDayB) } },
                        onPickDayB = { pickYmd(state.comparisonDayB) { viewModel.updateComparisonDays(state.comparisonDayA, it) } },
                        onPickCustomStartA = { pickYmd(state.comparisonCustomStartA) { viewModel.updateComparisonCustomRanges(it, state.comparisonCustomEndA, state.comparisonCustomStartB, state.comparisonCustomEndB) } },
                        onPickCustomEndA = { pickYmd(state.comparisonCustomEndA) { viewModel.updateComparisonCustomRanges(state.comparisonCustomStartA, it, state.comparisonCustomStartB, state.comparisonCustomEndB) } },
                        onPickCustomStartB = { pickYmd(state.comparisonCustomStartB) { viewModel.updateComparisonCustomRanges(state.comparisonCustomStartA, state.comparisonCustomEndA, it, state.comparisonCustomEndB) } },
                        onPickCustomEndB = { pickYmd(state.comparisonCustomEndB) { viewModel.updateComparisonCustomRanges(state.comparisonCustomStartA, state.comparisonCustomEndA, state.comparisonCustomStartB, it) } }
                    )

                    // Integrated Used Vouchers Locker
                    UsedVouchersLockerSection(
                        vouchers = state.usedVouchers,
                        sessions = state.usedVoucherSessions,
                        searchQuery = state.voucherSearchQuery,
                        revealedIds = state.revealedVoucherIds,
                        expandedVoucherCode = state.expandedVoucherCode,
                        onSearchQueryChange = viewModel::onVoucherSearchQueryChange,
                        onToggleReveal = viewModel::toggleVoucherReveal,
                        onToggleExpand = viewModel::toggleVoucherExpand
                    )

                    // Quick Jump to Gift / Saved Vault
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = colors.gold.copy(alpha = 0.14f),
                        border = BorderStroke(1.2.dp, colors.gold.copy(alpha = 0.45f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .defaultMinSize(minHeight = 48.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .clickable {
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                onOpenVault()
                            }
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 13.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.BookmarkAdd,
                                contentDescription = null,
                                tint = colors.gold,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "فتح خزنة الكروت وكروت الهدايا WIN",
                                color = colors.gold,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Black
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PeriodComparisonCard(
    state: UsageAnalyticsUiState,
    onSelectMode: (UsageComparisonMode) -> Unit,
    onPickDayA: () -> Unit,
    onPickDayB: () -> Unit,
    onPickCustomStartA: () -> Unit,
    onPickCustomEndA: () -> Unit,
    onPickCustomStartB: () -> Unit,
    onPickCustomEndB: () -> Unit
) {
    val colors = LocalNitroColors.current
    val cmp = state.comparisonResult

    GlassDockContainer(cornerRadius = 24.dp, contentPadding = 16.dp) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(Icons.Rounded.CompareArrows, contentDescription = null, tint = colors.gold, modifier = Modifier.size(20.dp))
            Text("مقارنة الفترات", color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Black)
        }

        Spacer(modifier = Modifier.height(10.dp))

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            UsageComparisonMode.entries.forEach { mode ->
                val selected = state.comparisonMode == mode
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (selected) colors.gold.copy(alpha = 0.20f) else colors.subCardFill,
                    border = BorderStroke(1.dp, if (selected) colors.gold else colors.subCardBorder),
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { onSelectMode(mode) }
                ) {
                    Text(
                        text = mode.label,
                        color = if (selected) colors.gold else colors.textSecondary,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                    )
                }
            }
        }

        if (state.comparisonMode == UsageComparisonMode.DAY_VS_DAY) {
            Spacer(modifier = Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DateChipButton("اليوم الأول: ${state.comparisonDayA}", colors.cyan, onPickDayA, Modifier.weight(1f))
                DateChipButton("اليوم الثاني: ${state.comparisonDayB}", colors.gold, onPickDayB, Modifier.weight(1f))
            }
        } else if (state.comparisonMode == UsageComparisonMode.CUSTOM) {
            Spacer(modifier = Modifier.height(8.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                DateChipButton("من A: ${state.comparisonCustomStartA}", colors.cyan, onPickCustomStartA, Modifier.weight(1f))
                DateChipButton("إلى A: ${state.comparisonCustomEndA}", colors.cyan, onPickCustomEndA, Modifier.weight(1f))
            }
            Spacer(modifier = Modifier.height(6.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                DateChipButton("من B: ${state.comparisonCustomStartB}", colors.gold, onPickCustomStartB, Modifier.weight(1f))
                DateChipButton("إلى B: ${state.comparisonCustomEndB}", colors.gold, onPickCustomEndB, Modifier.weight(1f))
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        CyberGlassCard(cornerRadius = 16.dp, contentPadding = 12.dp) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(cmp.labelA, color = colors.cyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Text(HotspotLogic.toArabicBytes(cmp.bytesA), color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Black)
                }
                Box(modifier = Modifier.fillMaxWidth().height(7.dp).clip(CircleShape).background(colors.trackBg)) {
                    Box(modifier = Modifier.fillMaxWidth((cmp.ratioBarA / 100f).coerceIn(0.04f, 1f)).fillMaxHeight().background(colors.cyan, CircleShape))
                }
                Text(
                    text = "تنزيل: ${HotspotLogic.toArabicBytes(cmp.downloadBytesA)} • رفع: ${HotspotLogic.toArabicBytes(cmp.uploadBytesA)} • مدة: ${UsageAnalyticsMath.formatCompactArabicDuration(cmp.secondsA)}",
                    color = colors.textMuted,
                    fontSize = 10.sp
                )

                HorizontalDivider(color = colors.divider)

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(cmp.labelB, color = colors.gold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Text(HotspotLogic.toArabicBytes(cmp.bytesB), color = colors.textPrimary, fontSize = 12.sp, fontWeight = FontWeight.Black)
                }
                Box(modifier = Modifier.fillMaxWidth().height(7.dp).clip(CircleShape).background(colors.trackBg)) {
                    Box(modifier = Modifier.fillMaxWidth((cmp.ratioBarB / 100f).coerceIn(0.04f, 1f)).fillMaxHeight().background(colors.gold, CircleShape))
                }
                Text(
                    text = "تنزيل: ${HotspotLogic.toArabicBytes(cmp.downloadBytesB)} • رفع: ${HotspotLogic.toArabicBytes(cmp.uploadBytesB)} • مدة: ${UsageAnalyticsMath.formatCompactArabicDuration(cmp.secondsB)}",
                    color = colors.textMuted,
                    fontSize = 10.sp
                )

                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = (if (cmp.isSavingBytes) colors.emerald else colors.gold).copy(alpha = 0.14f),
                    border = BorderStroke(1.dp, (if (cmp.isSavingBytes) colors.emerald else colors.gold).copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = cmp.summaryTextAr,
                        color = if (cmp.isSavingBytes) colors.emerald else colors.gold,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.ExtraBold,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(8.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun DateChipButton(
    label: String,
    accent: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = accent.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, accent.copy(alpha = 0.45f)),
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            color = accent,
            fontSize = 10.sp,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 7.dp)
        )
    }
}

@Composable
private fun UsedVouchersLockerSection(
    vouchers: List<UsedVoucherRecord>,
    sessions: List<UsedVoucherSessionRecord>,
    searchQuery: String,
    revealedIds: Set<String>,
    expandedVoucherCode: String?,
    onSearchQueryChange: (String) -> Unit,
    onToggleReveal: (String) -> Unit,
    onToggleExpand: (String) -> Unit
) {
    val colors = LocalNitroColors.current
    val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)
    val q = searchQuery.trim().lowercase()
    val filtered = vouchers.filter {
        q.isEmpty() || it.voucherCode.lowercase().contains(q) || it.speedProfile.lowercase().contains(q)
    }

    GlassDockContainer(cornerRadius = 24.dp, contentPadding = 16.dp) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Rounded.CreditCard, contentDescription = null, tint = colors.cyan, modifier = Modifier.size(20.dp))
                Text("كروتي المستخدمة (${vouchers.size})", color = colors.textPrimary, fontSize = 14.sp, fontWeight = FontWeight.Black)
            }
            Text("مسجّلة بعد الدخول الناجح", color = colors.textMuted, fontSize = 10.sp)
        }

        Spacer(modifier = Modifier.height(8.dp))

        OutlinedTextField(
            value = searchQuery,
            onValueChange = onSearchQueryChange,
            placeholder = { Text("ابحث برقم الكرت أو السرعة...", fontSize = 11.5.sp) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = colors.cyan,
                unfocusedBorderColor = colors.subCardBorder,
                focusedTextColor = colors.textPrimary,
                unfocusedTextColor = colors.textPrimary
            )
        )

        Spacer(modifier = Modifier.height(10.dp))

        if (filtered.isEmpty()) {
            CyberSubCard(cornerRadius = 14.dp, modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "لا توجد كروت مستخدمة مسجّلة حتى الآن. يتم تسجيل كل كرت تلقائياً عند نجاح الدخول على الشبكة.",
                    color = colors.textMuted,
                    fontSize = 11.5.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(14.dp)
                )
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                filtered.forEach { voucher ->
                    val revealed = voucher.id in revealedIds
                    val expanded = expandedVoucherCode == voucher.voucherCode
                    val statusColor = when (voucher.status) {
                        UsedVoucherStatus.ACTIVE -> colors.emerald
                        UsedVoucherStatus.EXHAUSTED -> colors.danger
                        UsedVoucherStatus.ENDED -> colors.gold
                    }
                    val cardSessions = sessions.filter { it.voucherCode == voucher.voucherCode }

                    CyberGlassCard(
                        cornerRadius = 16.dp,
                        borderColor = statusColor.copy(alpha = 0.42f),
                        contentPadding = 12.dp
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                        Text(
                                            text = if (revealed) voucher.voucherCode else voucher.maskedCode,
                                            color = colors.textPrimary,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Black,
                                            fontFamily = FontFamily.Monospace
                                        )
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(8.dp),
                                        color = colors.subCardFill,
                                        modifier = Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)).clickable { onToggleReveal(voucher.id) }
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                imageVector = if (revealed) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                                contentDescription = if (revealed) "إخفاء" else "إظهار",
                                                tint = colors.cyan,
                                                modifier = Modifier.size(16.dp)
                                            )
                                        }
                                    }
                                }

                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    color = statusColor.copy(alpha = 0.16f),
                                    border = BorderStroke(1.dp, statusColor.copy(alpha = 0.45f))
                                ) {
                                    Text(
                                        text = voucher.status.labelAr,
                                        color = statusColor,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Black,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    )
                                }
                            }

                            Text(
                                text = "السرعة: ${voucher.speedProfile} • الاستهلاك: ${HotspotLogic.toArabicBytes(voucher.totalBytesUsed)} (${voucher.sessionsCount} جلسات)",
                                color = colors.textSecondary,
                                fontSize = 11.sp
                            )
                            Text(
                                text = "تنزيل: ${HotspotLogic.toArabicBytes(voucher.downloadBytesUsed)} • رفع: ${HotspotLogic.toArabicBytes(voucher.uploadBytesUsed)} • متبقي: ${HotspotLogic.toArabicBytes(voucher.remainBytes)}",
                                color = colors.textMuted,
                                fontSize = 10.sp
                            )

                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { onToggleExpand(voucher.voucherCode) }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "آخر اتصال: ${fmt.format(Date(voucher.lastUsedAtMillis))}",
                                    color = colors.cyan,
                                    fontSize = 10.sp
                                )
                                Icon(
                                    imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                                    contentDescription = null,
                                    tint = colors.cyan,
                                    modifier = Modifier.size(16.dp)
                                )
                            }

                            if (expanded && cardSessions.isNotEmpty()) {
                                HorizontalDivider(color = colors.divider)
                                cardSessions.forEach { sess ->
                                    Text(
                                        text = "• ${fmt.format(Date(sess.loginAtMillis))} — ${sess.speedProfile} — ${HotspotLogic.toArabicBytes(sess.bytesUsed)}",
                                        color = colors.textMuted,
                                        fontSize = 10.sp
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

@Composable
private fun AnalyticsKpiTile(
    title: String,
    value: String,
    icon: ImageVector,
    accent: Color,
    modifier: Modifier = Modifier
) {
    val colors = LocalNitroColors.current
    CyberGlassCard(
        modifier = modifier,
        cornerRadius = 18.dp,
        borderColor = accent.copy(alpha = 0.35f),
        contentPadding = 12.dp
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(17.dp)
            )
            Text(
                text = title,
                color = colors.textMuted,
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = value,
            color = colors.textPrimary,
            fontSize = 14.sp,
            fontWeight = FontWeight.Black,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun DailyUsageRowCard(
    record: DailyUsagePoint,
    fraction: Float
) {
    val colors = LocalNitroColors.current
    CyberSubCard(cornerRadius = 14.dp, modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = record.date,
                            color = colors.cyan,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace
                        )
                        if (record.voucherCode.isNotBlank()) {
                            Text(
                                text = "• ${record.voucherCode}",
                                color = colors.gold,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace
                            )
                        }
                    }
                }
                Text(
                    text = HotspotLogic.toArabicBytes(record.bytesUsed),
                    color = colors.textPrimary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.ExtraBold
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(CircleShape)
                    .background(colors.trackBg)
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(fraction)
                        .fillMaxHeight()
                        .clip(CircleShape)
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(colors.cyan, colors.emerald)
                            )
                        )
                )
            }

            Text(
                text = "المدة: ${UsageAnalyticsMath.formatCompactArabicDuration(record.secondsUsed)}",
                color = colors.textMuted,
                fontSize = 11.sp
            )
        }
    }
}
